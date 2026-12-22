// SPDX-License-Identifier: LicenseRef-MITNC-1.0
//! Internal SDK2 find action. All offsets refer to the same stamped document.
//! Replacing at most one range per leaf avoids any address rebasing in the draft.

use std::collections::BTreeSet;

use super::KwdjEndpoint;
use crate::convert::{diagnostic, stamp_check, stamp_out};
use editor_bridge::decode;
use editor_core::commands::CommandProvider;
use editor_core::document::{Document, Node, Primitive};
use editor_core::positions::{Affinity, Position, Selection, Utf16Offset};
use editor_core::transaction::Operation;
use editor_engine::NodeId;
use editor_engine::transaction::error_code;
use editor_engine::tree::TreeNode;
use editor_engine::{CommandEffect, DispatchOutcome, NodeRef, Transaction, TransactionLimits};
use editor_extensions::Recipes;
use editor_kwdj::KwdjSdkProfile;
use editor_protocol::{DiagnosticDto, HistoryHintDto, SdkReply, SdkResponse, StampDto};
use serde::Deserialize;

pub(super) const ID: &str = "org.klenwriter.kwdj/command/replace-ranges";

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
enum Payload {
    ReplaceRanges { edits: Vec<Edit> },
}

// An untagged struct variant rejects positional arrays that Serde also
// accepts for a plain named-field struct.
#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
enum Edit {
    Range {
        node: String,
        from: u32,
        to: u32,
        text: String,
        #[serde(default)]
        hard_breaks_before: u32,
    },
}

struct CheckedEdit<'a> {
    node: &'a TreeNode,
    next: Option<NodeId>,
    from: Utf16Offset,
    to: Utf16Offset,
    text: String,
}

impl CheckedEdit<'_> {
    fn position(&self, utf16: Utf16Offset) -> Position<NodeRef> {
        Position::Text {
            leaf: NodeRef::Existing(self.node.id()),
            utf16,
            affinity: Affinity::After,
        }
    }
}

// A grapheme may span a change in marks. Splice touching sibling edits
// together so the engine validates just the two outer endpoints. Never
// bridge an unedited text leaf, atom or protected link. A hard break is
// included only after checking the exact intervening siblings below.
fn splice(run: &mut [CheckedEdit<'_>]) -> Operation<NodeRef> {
    if let [edit] = run {
        return Operation::ReplaceText {
            leaf: NodeRef::Existing(edit.node.id()),
            from: edit.from,
            to: edit.to,
            inserted: std::mem::take(&mut edit.text),
        };
    }
    let last = &run[run.len() - 1];
    let range = Selection {
        anchor: run[0].position(run[0].from),
        focus: last.position(last.to),
    };
    let children = run
        .iter_mut()
        .filter(|edit| !edit.text.is_empty())
        .map(|edit| Node {
            type_id: "org.klenwriter.kwdj/text".into(),
            primitive: Primitive::Text,
            attributes: Default::default(),
            marks: edit.node.marks().to_vec(),
            text: Some(std::mem::take(&mut edit.text)),
            children: Vec::new(),
        })
        .collect();
    Operation::ReplaceInlineFragment {
        range,
        fragment: Document { children },
    }
}

impl KwdjEndpoint {
    fn ranges_transaction(
        &self,
        stamp: &StampDto,
        hint: HistoryHintDto,
        payload: &str,
    ) -> Result<Transaction, DiagnosticDto> {
        let session = self.inner.session()?;
        stamp_check(stamp, session.stamp())?;
        if !matches!(hint, HistoryHintDto::Isolated {}) {
            return Err(diagnostic("sdk.invalid_dto", "history_hint"));
        }
        let Payload::ReplaceRanges { edits } = decode(payload)?;
        if edits.is_empty() {
            return Err(diagnostic("command.invalid_target", "command.edits"));
        }
        if edits.len() > TransactionLimits::default().operations {
            return Err(diagnostic("resource_limit_exceeded", "command.edits"));
        }
        let key = session.key();
        let mut touched = BTreeSet::new();
        let mut checked: Vec<CheckedEdit<'_>> = Vec::with_capacity(edits.len());
        for Edit::Range {
            node,
            from,
            to,
            text,
            hard_breaks_before,
        } in edits
        {
            let leaf = key
                .parse_node_token(&node)
                .map_err(|error| diagnostic(error.as_str(), "command.edits.node"))?;
            let node = session
                .node(key, leaf)
                .map_err(|_| diagnostic("command.invalid_target", "command.edits.node"))?;
            if from >= to
                || !touched.insert(leaf)
                || node.type_id() != Some("org.klenwriter.kwdj/text")
            {
                return Err(diagnostic("command.invalid_target", "command.edits"));
            }
            if node
                .marks()
                .iter()
                .any(|mark| mark.type_id == "org.klenwriter.kwdj/reference_link")
            {
                return Err(diagnostic("command.protected_text", "command.edits.node"));
            }
            if hard_breaks_before != 0 {
                // The left endpoint must touch the end of the preceding edit.
                // Its cached next sibling exists only when that leaf was
                // edited to its end. Never infer a join just from adjacency:
                // two independent hits on different lines retain the break.
                let invalid = || diagnostic("command.invalid_target", "command.edits");
                let previous = checked.last_mut().ok_or_else(invalid)?;
                let first = previous.next.ok_or_else(invalid)?;
                if from != 0 || previous.node.parent() != node.parent() {
                    return Err(invalid());
                }
                let siblings = session
                    .node(key, node.parent().ok_or_else(invalid)?)
                    .map_err(|_| invalid())?
                    .children();
                let end = siblings
                    .iter()
                    .position(|id| *id == leaf)
                    .ok_or_else(invalid)?;
                let start = end
                    .checked_sub(hard_breaks_before as usize)
                    .ok_or_else(invalid)?;
                if siblings[start] != first
                    || !siblings[start..end].iter().all(|id| {
                        session
                            .node(key, *id)
                            .is_ok_and(|n| n.type_id() == Some("org.klenwriter.kwdj/hard_break"))
                    })
                {
                    return Err(invalid());
                }
                previous.next = Some(leaf);
            }
            let next = if node
                .text()
                .is_some_and(|t| t.encode_utf16().count() == to as usize)
            {
                node.parent()
                    .and_then(|id| session.node(key, id).ok())
                    .and_then(|parent| parent.children().windows(2).find(|pair| pair[0] == leaf))
                    .map(|pair| pair[1])
            } else {
                None
            };
            checked.push(CheckedEdit {
                node,
                next,
                from: Utf16Offset::new(from as usize),
                to: Utf16Offset::new(to as usize),
                text,
            });
        }
        let operations = checked
            .chunk_by_mut(|a, b| b.from.get() == 0 && a.next == Some(b.node.id()))
            .map(splice)
            .collect();

        Ok(Transaction::new(key, session.revision(), operations))
    }

    pub(super) fn query_ranges(&mut self, stamp: &StampDto, payload: &str) -> String {
        let result = self
            .ranges_transaction(stamp, HistoryHintDto::Isolated {}, payload)
            .and_then(|transaction| {
                self.inner
                    .session()?
                    .query_transaction(transaction)
                    .map_err(|error| {
                        diagnostic(
                            error_code(&error, Recipes::<KwdjSdkProfile<'_>>::error_code),
                            "command.edits",
                        )
                    })
            });
        let value = match result {
            Ok(effect) => SdkReply::Availability {
                available: true,
                effect: Some(
                    match effect {
                        CommandEffect::Changed => "changed",
                        CommandEffect::Unchanged => "unchanged",
                    }
                    .into(),
                ),
                presentation: None,
                diagnostic: None,
            },
            Err(mut diagnostic) => {
                diagnostic.stamp = self
                    .inner
                    .session()
                    .ok()
                    .map(|s| Box::new(stamp_out(s.stamp())));
                SdkReply::Availability {
                    available: false,
                    effect: None,
                    presentation: None,
                    diagnostic: Some(diagnostic),
                }
            }
        };
        self.inner.encode_response(SdkResponse::Ok {
            value: Box::new(value),
        })
    }

    fn apply_ranges(
        &mut self,
        stamp: &StampDto,
        hint: HistoryHintDto,
        payload: &str,
    ) -> Result<&'static str, DiagnosticDto> {
        let transaction = self.ranges_transaction(stamp, hint, payload)?;
        match self.inner.session_mut()?.dispatch(transaction) {
            DispatchOutcome::Changed(_) => Ok("changed"),
            DispatchOutcome::Unchanged { .. } => Ok("unchanged"),
            DispatchOutcome::Refused { error, .. } => Err(diagnostic(
                error_code(&error, Recipes::<KwdjSdkProfile<'_>>::error_code),
                "command.edits",
            )),
        }
    }

    pub(super) fn replace_ranges(
        &mut self,
        stamp: &StampDto,
        hint: HistoryHintDto,
        payload: &str,
    ) -> String {
        let response = match self.apply_ranges(stamp, hint, payload) {
            Ok(effect) => {
                // A failure after dispatch cannot become a retryable refusal.
                let Ok(state) = self.inner.state() else {
                    return self.inner.transport_failure();
                };
                SdkResponse::Ok {
                    value: Box::new(SdkReply::Mutation {
                        effect: effect.into(),
                        state,
                        presentation: None,
                    }),
                }
            }
            Err(mut diagnostic) => {
                diagnostic.stamp = self
                    .inner
                    .session()
                    .ok()
                    .map(|s| Box::new(stamp_out(s.stamp())));
                SdkResponse::Refused { diagnostic }
            }
        };
        self.inner.encode_response(response)
    }
}
