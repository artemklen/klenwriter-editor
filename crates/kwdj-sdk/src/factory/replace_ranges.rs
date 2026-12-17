// SPDX-License-Identifier: MIT OR Apache-2.0
//! Internal SDK2 find action. All offsets refer to the same stamped document.
//! Replacing at most one range per leaf avoids any address rebasing in the draft.

use std::collections::BTreeSet;

use super::KwdjEndpoint;
use crate::convert::{diagnostic, stamp_check, stamp_out};
use editor_bridge::decode;
use editor_core::commands::CommandProvider;
use editor_core::positions::Utf16Offset;
use editor_core::transaction::Operation;
use editor_engine::transaction::error_code;
use editor_engine::{DispatchOutcome, NodeRef, Transaction, TransactionLimits};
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
    },
}

impl KwdjEndpoint {
    fn apply_ranges(
        &mut self,
        stamp: &StampDto,
        hint: HistoryHintDto,
        payload: &str,
    ) -> Result<&'static str, DiagnosticDto> {
        let session = self.inner.session_mut()?;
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
        let mut operations = Vec::with_capacity(edits.len());
        for Edit::Range {
            node,
            from,
            to,
            text,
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
            operations.push(Operation::ReplaceText {
                leaf: NodeRef::Existing(leaf),
                from: Utf16Offset::new(from as usize),
                to: Utf16Offset::new(to as usize),
                inserted: text,
            });
        }

        // One dispatch enforces access, grapheme boundaries, work limits and
        // profile validation before publishing a single isolated history unit.
        let transaction = Transaction::new(key, session.revision(), operations);
        match session.dispatch(transaction) {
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
