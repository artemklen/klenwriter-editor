// SPDX-License-Identifier: LicenseRef-MITNC-1.0
//! KWDJ structural recipes preserve borrowed subtrees and propose bounded ops.

use std::mem::{size_of, size_of_val};

use editor_core::candidate::{BorrowedNode, CandidateRead};
use editor_core::commands::{
    ActiveState, CommandPresentation, CommandState, LocalRef, PlanBuilder, SelectionIntent,
    StoredMarksUpdate,
};
use editor_core::document::{Attribute, Attributes, Document, Node, Primitive};
use editor_core::positions::{Affinity, Edge, Position, Selection, Utf16Offset, utf16_to_utf8};
use editor_core::transaction::Operation;

use super::{
    BlockTarget, KWDJ_SLASH_CANDIDATES, KwdjIntent, LabeledContainerKind, ListKind, MediaUsage,
    inline, refusal,
};
use crate::{
    KwdjError, KwdjErrorCode, Profile,
    model::{CellAlign, MediaAlign, WarningKind},
};

const PREFIX: &str = "org.klenwriter.kwdj/";
const AUTHOR_NOTE: &str = "author_note";
fn invalid() -> KwdjError {
    refusal(KwdjErrorCode::CommandInvalidTarget)
}
fn unsupported() -> KwdjError {
    refusal(KwdjErrorCode::CommandUnsupportedContext)
}
fn lossy() -> KwdjError {
    refusal(KwdjErrorCode::CommandLossyTransform)
}
fn kind(value: &str) -> &str {
    value.strip_prefix(PREFIX).unwrap_or("")
}
fn unit<I>(plan: &mut PlanBuilder<'_, I>, amount: usize) -> Result<(), KwdjError> {
    plan.work()
        .charge_units(amount as u64)
        .map_err(KwdjError::operational)
}
fn bytes<I>(plan: &mut PlanBuilder<'_, I>, amount: usize) -> Result<(), KwdjError> {
    plan.work()
        .charge_bytes(amount as u64)
        .map_err(KwdjError::operational)
}
fn get<'a, V: CandidateRead>(
    view: &'a V,
    id: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<BorrowedNode<'a, V::Id>, KwdjError> {
    unit(plan, 1)?;
    let node = view.node(id).ok_or_else(invalid)?;
    bytes(plan, node.type_id.len())?;
    Ok(node)
}
fn index<V: CandidateRead>(
    view: &V,
    parent: V::Id,
    id: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<usize, KwdjError> {
    let children = view.children(parent).ok_or_else(invalid)?;
    unit(plan, children.len())?;
    children
        .iter()
        .position(|child| *child == id)
        .ok_or_else(invalid)
}
fn push<I>(plan: &mut PlanBuilder<'_, I>, op: Operation<LocalRef<I>>) -> Result<usize, KwdjError> {
    plan.push(op).map_err(KwdjError::operational)
}
fn copy_ref<I: Copy>(
    value: &LocalRef<I>,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<LocalRef<I>, KwdjError> {
    if let LocalRef::Created { path, .. } = value {
        unit(plan, path.len())?;
        bytes(plan, size_of_val(path.as_slice()))?;
    }
    Ok(value.clone())
}
fn created<I>(
    operation: usize,
    path: &[usize],
    plan: &mut PlanBuilder<'_, I>,
) -> Result<LocalRef<I>, KwdjError> {
    unit(plan, path.len())?;
    bytes(plan, size_of_val(path))?;
    Ok(LocalRef::Created {
        operation,
        path: path.to_vec(),
    })
}
fn qualified<I>(name: &str, plan: &mut PlanBuilder<'_, I>) -> Result<String, KwdjError> {
    bytes(plan, PREFIX.len().saturating_add(name.len()))?;
    Ok(format!("{PREFIX}{name}"))
}
fn key<I>(value: &str, plan: &mut PlanBuilder<'_, I>) -> Result<String, KwdjError> {
    plan.charged_copy_text(value)
        .map_err(KwdjError::operational)
}
fn attr<I>(
    plan: &mut PlanBuilder<'_, I>,
    node: LocalRef<I>,
    name: &str,
    value: Option<Attribute>,
) -> Result<(), KwdjError> {
    let key = key(name, plan)?;
    push(plan, Operation::SetAttribute { node, key, value })?;
    Ok(())
}
fn empty_node<I>(
    name: &str,
    primitive: Primitive,
    attributes: Attributes,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<Node, KwdjError> {
    unit(plan, 1)?;
    bytes(plan, size_of::<Node>())?;
    Ok(Node {
        type_id: qualified(name, plan)?,
        primitive,
        attributes,
        marks: Vec::new(),
        text: None,
        children: Vec::new(),
    })
}
fn fragment<I>(
    plan: &mut PlanBuilder<'_, I>,
    parent: LocalRef<I>,
    index: usize,
    node: Node,
) -> Result<usize, KwdjError> {
    unit(plan, 1)?;
    bytes(plan, size_of::<Node>())?;
    push(
        plan,
        Operation::InsertFragment {
            parent,
            index,
            fragment: Document {
                children: vec![node],
            },
        },
    )
}
fn copy_header<I>(
    node: BorrowedNode<'_, I>,
    as_paragraph: bool,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<Node, KwdjError> {
    let mut attributes = plan
        .charged_copy_attrs(node.attributes)
        .map_err(KwdjError::operational)?;
    if as_paragraph {
        attributes.remove("level");
    }
    empty_node(
        if as_paragraph {
            "paragraph"
        } else {
            kind(node.type_id)
        },
        node.primitive,
        attributes,
        plan,
    )
}
fn map_position<I>(position: Position<I>) -> Position<LocalRef<I>> {
    match position {
        Position::Text {
            leaf,
            utf16,
            affinity,
        } => Position::Text {
            leaf: LocalRef::Existing(leaf),
            utf16,
            affinity,
        },
        Position::Child {
            parent,
            index,
            affinity,
        } => Position::Child {
            parent: LocalRef::Existing(parent),
            index,
            affinity,
        },
        Position::Edge { node, side } => Position::Edge {
            node: LocalRef::Existing(node),
            side,
        },
    }
}
fn set_caret<I: Copy>(
    plan: &mut PlanBuilder<'_, I>,
    position: Position<LocalRef<I>>,
) -> Result<(), KwdjError> {
    let focus = match &position {
        Position::Text {
            leaf,
            utf16,
            affinity,
        } => Position::Text {
            leaf: copy_ref(leaf, plan)?,
            utf16: *utf16,
            affinity: *affinity,
        },
        Position::Child {
            parent,
            index,
            affinity,
        } => Position::Child {
            parent: copy_ref(parent, plan)?,
            index: *index,
            affinity: *affinity,
        },
        Position::Edge { node, side } => Position::Edge {
            node: copy_ref(node, plan)?,
            side: *side,
        },
    };
    plan.set_selection(SelectionIntent::MapFromUserResult(Some(Selection {
        anchor: position,
        focus,
    })))
    .map_err(KwdjError::operational)
}
fn selection<I: Copy>(state: CommandState<'_, I>) -> Result<Selection<I>, KwdjError> {
    state
        .selection
        .copied()
        .ok_or_else(|| refusal(KwdjErrorCode::CommandSelectionRequired))
}
fn caret_start<V: CandidateRead>(
    view: &V,
    block: LocalRef<V::Id>,
    tail: &[LocalRef<V::Id>],
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    if let Some(first) = tail.first() {
        let text = match first {
            LocalRef::Created { .. } => true,
            LocalRef::Existing(id) => get(view, *id, plan)?.primitive == Primitive::Text,
        };
        if text {
            let leaf = copy_ref(first, plan)?;
            return set_caret(
                plan,
                Position::Text {
                    leaf,
                    utf16: Utf16Offset::new(0),
                    affinity: Affinity::After,
                },
            );
        }
    }
    set_caret(
        plan,
        Position::Child {
            parent: block,
            index: 0,
            affinity: Affinity::After,
        },
    )
}

pub(super) struct CutInline<I> {
    pub block: I,
    pub tail: Vec<LocalRef<I>>,
    pub at_start: bool,
    pub at_end: bool,
    pub(super) deletion: Option<Selection<LocalRef<I>>>,
}

/// Make the surviving suffix addressable before one sealed range deletion.
/// Only the outside end is split; all selected old style boundaries are handled
/// atomically by ReplaceInlineRange, never by per-leaf scalar privileges.
pub(super) fn cut_inline_range<V: CandidateRead>(
    view: &V,
    range: Selection<V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CutInline<V::Id>, KwdjError> {
    let mut cut = prepare_inline_cut(view, range, plan)?;
    finish_inline_cut(&mut cut, plan)?;
    Ok(cut)
}

/// Address the suffix while the selected separator still protects its original
/// grapheme boundary. Recipes moving that suffix must finish deletion afterwards.
pub(super) fn prepare_inline_cut<V: CandidateRead>(
    view: &V,
    range: Selection<V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CutInline<V::Id>, KwdjError> {
    let ordered = inline::ordered_range(view, range, plan.work())?;
    let start = inline::text_point(view, ordered.start, plan.work())?;
    let end = inline::text_point(view, ordered.end, plan.work())?;
    if start.block != end.block {
        return Err(unsupported());
    }
    let block = get(view, start.block, plan)?;
    let mut tail = Vec::new();
    let mut following = end.index;
    if let Some(leaf) = end.leaf {
        let text = get(view, leaf, plan)?.text.ok_or_else(invalid)?;
        bytes(plan, text.len())?;
        let length = text.encode_utf16().count();
        if end.utf16.get() > 0 && end.utf16.get() < length {
            let split = push(
                plan,
                Operation::SplitText {
                    leaf: leaf.into(),
                    at: end.utf16,
                },
            )?;
            let right = created(split, &[0], plan)?;
            bytes(plan, size_of::<LocalRef<V::Id>>())?;
            tail.push(right);
            following = end.index + 1;
        } else if end.utf16.get() == length {
            following = end.index + 1;
        }
    }
    unit(plan, block.children.len().saturating_sub(following))?;
    bytes(
        plan,
        block
            .children
            .len()
            .saturating_sub(following)
            .saturating_mul(size_of::<LocalRef<V::Id>>()),
    )?;
    tail.extend(
        block.children[following..]
            .iter()
            .copied()
            .map(LocalRef::Existing),
    );
    let deletion = (!ordered.is_empty).then(|| Selection {
        anchor: map_position(ordered.start),
        focus: Position::Child {
            parent: start.block.into(),
            index: following,
            affinity: Affinity::Before,
        },
    });
    let at_start = start.index == 0 && start.utf16.get() == 0;
    Ok(CutInline {
        block: start.block,
        at_start,
        at_end: tail.is_empty(),
        tail,
        deletion,
    })
}

pub(super) fn finish_inline_cut<I>(
    cut: &mut CutInline<I>,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<(), KwdjError> {
    if let Some(range) = cut.deletion.take() {
        push(
            plan,
            Operation::ReplaceInlineRange {
                range,
                inserted: None,
            },
        )?;
    }
    Ok(())
}

fn move_tail<I: Copy>(
    plan: &mut PlanBuilder<'_, I>,
    tail: Vec<LocalRef<I>>,
    parent: LocalRef<I>,
) -> Result<(), KwdjError> {
    if !tail.is_empty() {
        push(
            plan,
            Operation::MoveInlineGroup {
                nodes: tail,
                parent,
                before_index: 0,
            },
        )?;
    }
    Ok(())
}
fn paragraph_attrs<I>(
    node: BorrowedNode<'_, I>,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<Attributes, KwdjError> {
    let mut attrs = plan
        .charged_copy_attrs(node.attributes)
        .map_err(KwdjError::operational)?;
    attrs.remove("level");
    Ok(attrs)
}
fn to_paragraph<I: Copy>(
    node: I,
    header: BorrowedNode<'_, I>,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<(), KwdjError> {
    if header.attributes.contains_key("level") {
        attr(plan, node.into(), "level", None)?;
    }
    let type_id = qualified("paragraph", plan)?;
    push(
        plan,
        Operation::Transform {
            node: node.into(),
            type_id,
            primitive: Primitive::TextBlock,
        },
    )?;
    Ok(())
}
fn list_kind(name: &str) -> bool {
    matches!(name, "bullet_list" | "ordered_list" | "task_list")
}
fn item_kind(name: &str) -> bool {
    matches!(name, "list_item" | "task_item")
}
fn new_item_attrs<I>(
    old: BorrowedNode<'_, I>,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<Attributes, KwdjError> {
    let mut attrs = plan
        .charged_copy_attrs(old.attributes)
        .map_err(KwdjError::operational)?;
    if kind(old.type_id) == "task_item" {
        let key = key("checked", plan)?;
        attrs.insert(key, Attribute::Boolean(false));
    }
    Ok(attrs)
}

fn outside_gap<V: CandidateRead>(
    view: &V,
    position: Position<V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<Option<(V::Id, usize)>, KwdjError> {
    match position {
        Position::Child { parent, index, .. } => {
            let children = view.children(parent).ok_or_else(invalid)?;
            if index > children.len() {
                return Err(invalid());
            }
            if parent != view.root() && get(view, parent, plan)?.primitive != Primitive::Container {
                return Ok(None);
            }
            Ok(Some((parent, index)))
        }
        Position::Edge { node, side } => {
            let header = get(view, node, plan)?;
            if !matches!(
                header.primitive,
                Primitive::Container | Primitive::BlockAtom
            ) {
                return Ok(None);
            }
            Ok(Some((
                header.parent,
                index(view, header.parent, node, plan)? + usize::from(side == Edge::After),
            )))
        }
        Position::Text { .. } => Ok(None),
    }
}
fn enter_gap<V: CandidateRead>(
    view: &V,
    parent: V::Id,
    index: usize,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let parent_kind = if parent == view.root() {
        ""
    } else {
        kind(get(view, parent, plan)?.type_id)
    };
    if matches!(parent_kind, "table" | "table_row") {
        return Err(refusal(KwdjErrorCode::CommandTableUnavailable));
    }
    if parent_kind == "verse" {
        return Err(refusal(KwdjErrorCode::CommandPoetryUnavailable));
    }
    let paragraph = empty_node("paragraph", Primitive::TextBlock, Attributes::new(), plan)?;
    let (node, path) = if list_kind(parent_kind) {
        let mut attrs = Attributes::new();
        let item = if parent_kind == "task_list" {
            let key = key("checked", plan)?;
            attrs.insert(key, Attribute::Boolean(false));
            "task_item"
        } else {
            "list_item"
        };
        let mut node = empty_node(item, Primitive::Container, attrs, plan)?;
        bytes(plan, size_of::<Node>())?;
        node.children.push(paragraph);
        (node, &[0usize, 0][..])
    } else {
        (paragraph, &[0usize][..])
    };
    let operation = fragment(plan, parent.into(), index, node)?;
    let parent = created(operation, path, plan)?;
    set_caret(
        plan,
        Position::Child {
            parent,
            index: 0,
            affinity: Affinity::After,
        },
    )?;
    plan.set_stored_marks(StoredMarksUpdate::Inherit)
        .map_err(KwdjError::operational)?;
    Ok(CommandPresentation::default())
}

fn enter<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let selected = selection(state)?;
    let ordered = inline::ordered_range(view, selected, plan.work())?;
    if ordered.is_empty
        && let Some((parent, index)) = outside_gap(view, selected.focus, plan)?
    {
        return enter_gap(view, parent, index, plan);
    }
    let start = inline::text_point(view, ordered.start, plan.work())?;
    let end = inline::text_point(view, ordered.end, plan.work())?;
    let header = get(view, start.block, plan)?;
    let block_kind = kind(header.type_id);
    if block_kind == "code_block" {
        if start.block != end.block {
            return cross_break(view, ordered.start, ordered.end, true, plan);
        }
        return inline::insert_text(view, state, "\n", plan);
    }
    if block_kind == "verse_line" {
        if !ordered.is_empty {
            return Err(refusal(KwdjErrorCode::CommandPoetryUnavailable));
        }
        if header.children.is_empty() {
            return enter_empty_verse_line(view, start.block, header.parent, plan);
        }
    }
    if !matches!(block_kind, "paragraph" | "heading" | "verse_line") {
        return Err(unsupported());
    }
    if start.block != end.block {
        return enter_cross_blocks(view, ordered.start, ordered.end, plan);
    }
    let mut cut = prepare_inline_cut(view, selected, plan)?;
    if block_kind == "heading" && cut.at_start && cut.at_end {
        finish_inline_cut(&mut cut, plan)?;
        to_paragraph(cut.block, header, plan)?;
        set_caret(
            plan,
            Position::Child {
                parent: cut.block.into(),
                index: 0,
                affinity: Affinity::After,
            },
        )?;
        plan.set_stored_marks(StoredMarksUpdate::Inherit)
            .map_err(KwdjError::operational)?;
        return Ok(CommandPresentation::default());
    }
    let parent = header.parent;
    let parent_header = if parent == view.root() {
        None
    } else {
        Some(get(view, parent, plan)?)
    };
    if let Some(item) = parent_header
        && item_kind(kind(item.type_id))
    {
        let block_index = index(view, parent, cut.block, plan)?;
        if item.children.len() == 1 && cut.at_start && cut.at_end {
            finish_inline_cut(&mut cut, plan)?;
            exit_empty_item(view, parent, cut.block, plan)?;
        } else {
            split_item(view, parent, item, block_index, header, cut, plan)?;
        }
    } else if block_kind == "heading" && cut.at_start {
        finish_inline_cut(&mut cut, plan)?;
        let at = index(view, parent, cut.block, plan)?;
        let attributes = paragraph_attrs(header, plan)?;
        let paragraph = empty_node("paragraph", Primitive::TextBlock, attributes, plan)?;
        fragment(plan, parent.into(), at, paragraph)?;
        caret_start(view, cut.block.into(), &cut.tail, plan)?;
    } else {
        let at = index(view, parent, cut.block, plan)? + 1;
        let target = if block_kind == "verse_line" && cut.at_end {
            empty_node("verse_line", Primitive::TextBlock, Attributes::new(), plan)?
        } else {
            copy_header(header, block_kind == "heading" && cut.at_end, plan)?
        };
        let inserted = fragment(plan, parent.into(), at, target)?;
        let next = created(inserted, &[0], plan)?;
        caret_start(view, copy_ref(&next, plan)?, &cut.tail, plan)?;
        move_tail(plan, std::mem::take(&mut cut.tail), next)?;
        finish_inline_cut(&mut cut, plan)?;
    }
    plan.set_stored_marks(StoredMarksUpdate::Inherit)
        .map_err(KwdjError::operational)?;
    Ok(CommandPresentation::default())
}

fn enter_empty_verse_line<V: CandidateRead>(
    view: &V,
    line: V::Id,
    verse_id: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let verse = get(view, verse_id, plan)?;
    let line_index = index(view, verse_id, line, plan)?;
    let next = verse.children.get(line_index + 1).copied();
    let mut following_line = None;
    let (insert_kind, parent, insert_at) = if line_index == 0 {
        ("verse_line", verse_id, 1)
    } else {
        let previous = verse.children[line_index - 1];
        if kind(get(view, previous, plan)?.type_id) == "stanza_break" {
            if next.is_some() {
                return Ok(CommandPresentation::default());
            }
            push(plan, Operation::Remove { node: line.into() })?;
            push(
                plan,
                Operation::Remove {
                    node: previous.into(),
                },
            )?;
            let verse_index = index(view, verse.parent, verse_id, plan)?;
            ("paragraph", verse.parent, verse_index + 1)
        } else {
            let mut attributes = Attributes::new();
            attributes.insert(key("blank_lines", plan)?, Attribute::Number(1u64.into()));
            let stanza = empty_node("stanza_break", Primitive::BlockAtom, attributes, plan)?;
            push(plan, Operation::Remove { node: line.into() })?;
            fragment(plan, verse_id.into(), line_index, stanza)?;
            if let Some(id) = next {
                let header = get(view, id, plan)?;
                if kind(header.type_id) == "verse_line" {
                    let first = header.children.first().copied().map(LocalRef::Existing);
                    following_line = Some((id.into(), first));
                }
            }
            ("verse_line", verse_id, line_index + 1)
        }
    };
    let (target, first) = if let Some(existing) = following_line {
        existing
    } else {
        let block = empty_node(insert_kind, Primitive::TextBlock, Attributes::new(), plan)?;
        let operation = fragment(plan, parent.into(), insert_at, block)?;
        (created(operation, &[0], plan)?, None)
    };
    caret_start(view, target, first.as_slice(), plan)?;
    plan.set_stored_marks(StoredMarksUpdate::Inherit)
        .map_err(KwdjError::operational)?;
    Ok(CommandPresentation::default())
}

fn split_item<V: CandidateRead>(
    view: &V,
    item_id: V::Id,
    item: BorrowedNode<'_, V::Id>,
    block_index: usize,
    header: BorrowedNode<'_, V::Id>,
    mut cut: CutInline<V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    let list = get(view, item.parent, plan)?;
    if !list_kind(kind(list.type_id)) {
        return Err(unsupported());
    }
    let at = index(view, item.parent, item_id, plan)? + 1;
    let attributes = new_item_attrs(item, plan)?;
    let mut next_item = empty_node(kind(item.type_id), Primitive::Container, attributes, plan)?;
    let next_block = copy_header(
        header,
        kind(header.type_id) == "heading" && cut.at_end,
        plan,
    )?;
    bytes(plan, size_of::<Node>())?;
    next_item.children.push(next_block);
    let inserted = fragment(plan, item.parent.into(), at, next_item)?;
    let next_block = created(inserted, &[0, 0], plan)?;
    caret_start(view, copy_ref(&next_block, plan)?, &cut.tail, plan)?;
    move_tail(plan, std::mem::take(&mut cut.tail), next_block)?;
    finish_inline_cut(&mut cut, plan)?;
    if kind(header.type_id) == "heading" && cut.at_start {
        to_paragraph(cut.block, header, plan)?;
    }
    unit(plan, item.children.len().saturating_sub(block_index + 1))?;
    for (offset, child) in item.children[block_index + 1..].iter().enumerate() {
        let parent = created(inserted, &[0], plan)?;
        push(
            plan,
            Operation::Move {
                node: (*child).into(),
                parent,
                before_index: offset + 1,
            },
        )?;
    }
    Ok(())
}

fn trailing_list<V: CandidateRead>(
    view: &V,
    list_id: V::Id,
    list: BorrowedNode<'_, V::Id>,
    from: usize,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<Node, KwdjError> {
    let mut attrs = plan
        .charged_copy_attrs(list.attributes)
        .map_err(KwdjError::operational)?;
    if kind(list.type_id) == "ordered_list" {
        let start = match attrs.get("start") {
            Some(Attribute::Number(value)) => value.as_u64().ok_or_else(invalid)?,
            None => 1,
            _ => return Err(invalid()),
        };
        let next = start
            .checked_add(
                u64::try_from(from).map_err(|_| refusal(KwdjErrorCode::CommandOrderedOverflow))?,
            )
            .ok_or_else(|| refusal(KwdjErrorCode::CommandOrderedOverflow))?;
        let key = key("start", plan)?;
        attrs.insert(key, Attribute::Number(next.into()));
    }
    // The metadata-only list receives its original owned item subtrees by moves.
    let _ = (view, list_id);
    empty_node(kind(list.type_id), Primitive::Container, attrs, plan)
}

fn exit_empty_item<V: CandidateRead>(
    view: &V,
    item_id: V::Id,
    paragraph: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    let item = get(view, item_id, plan)?;
    let list_id = item.parent;
    let list = get(view, list_id, plan)?;
    let item_index = index(view, list_id, item_id, plan)?;
    let outer = if list.parent == view.root() {
        None
    } else {
        Some(get(view, list.parent, plan)?)
    };
    if let Some(outer_item) = outer
        && item_kind(kind(outer_item.type_id))
    {
        lift_empty_item(
            view, item_id, paragraph, item, list_id, list, item_index, outer_item, plan,
        )?;
    } else {
        let parent = list.parent;
        let at = index(view, parent, list_id, plan)?;
        let place = at + usize::from(item_index > 0);
        push(
            plan,
            Operation::Move {
                node: paragraph.into(),
                parent: parent.into(),
                before_index: place,
            },
        )?;
        let trailing = item_index + 1;
        if trailing < list.children.len() {
            let tail = trailing_list(view, list_id, list, trailing, plan)?;
            let operation = fragment(plan, parent.into(), place + 1, tail)?;
            unit(plan, list.children.len() - trailing)?;
            for (offset, child) in list.children[trailing..].iter().enumerate() {
                let parent = created(operation, &[0], plan)?;
                push(
                    plan,
                    Operation::Move {
                        node: (*child).into(),
                        parent,
                        before_index: offset,
                    },
                )?;
            }
        }
        push(
            plan,
            Operation::Remove {
                node: item_id.into(),
            },
        )?;
        if item_index == 0 {
            push(
                plan,
                Operation::Remove {
                    node: list_id.into(),
                },
            )?;
        }
        set_caret(
            plan,
            Position::Child {
                parent: paragraph.into(),
                index: 0,
                affinity: Affinity::After,
            },
        )?;
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn lift_empty_item<V: CandidateRead>(
    view: &V,
    item_id: V::Id,
    paragraph: V::Id,
    item: BorrowedNode<'_, V::Id>,
    list_id: V::Id,
    list: BorrowedNode<'_, V::Id>,
    item_index: usize,
    outer_item: BorrowedNode<'_, V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    let outer_item_id = list.parent;
    let outer_list = get(view, outer_item.parent, plan)?;
    if !list_kind(kind(outer_list.type_id)) {
        return Err(unsupported());
    }
    let desired = if kind(outer_list.type_id) == "task_list" {
        "task_item"
    } else {
        "list_item"
    };
    if kind(item.type_id) != desired {
        if !item.attributes.is_empty() {
            return Err(lossy());
        }
        let type_id = qualified(desired, plan)?;
        push(
            plan,
            Operation::Transform {
                node: item_id.into(),
                type_id,
                primitive: Primitive::Container,
            },
        )?;
        if desired == "task_item" {
            attr(
                plan,
                item_id.into(),
                "checked",
                Some(Attribute::Boolean(false)),
            )?;
        }
    }
    let inner_index = index(view, outer_item_id, list_id, plan)?;
    let mut next_child = 1;
    if item_index + 1 < list.children.len() {
        let tail = trailing_list(view, list_id, list, item_index + 1, plan)?;
        let operation = fragment(plan, item_id.into(), 1, tail)?;
        unit(plan, list.children.len() - item_index - 1)?;
        for (offset, child) in list.children[item_index + 1..].iter().enumerate() {
            let parent = created(operation, &[0], plan)?;
            push(
                plan,
                Operation::Move {
                    node: (*child).into(),
                    parent,
                    before_index: offset,
                },
            )?;
        }
        next_child += 1;
    }
    unit(
        plan,
        outer_item.children.len().saturating_sub(inner_index + 1),
    )?;
    for child in &outer_item.children[inner_index + 1..] {
        push(
            plan,
            Operation::Move {
                node: (*child).into(),
                parent: item_id.into(),
                before_index: next_child,
            },
        )?;
        next_child += 1;
    }
    let at = index(view, outer_item.parent, outer_item_id, plan)? + 1;
    push(
        plan,
        Operation::Move {
            node: item_id.into(),
            parent: outer_item.parent.into(),
            before_index: at,
        },
    )?;
    if item_index == 0 {
        push(
            plan,
            Operation::Remove {
                node: list_id.into(),
            },
        )?;
        if inner_index == 0 {
            let paragraph = empty_node("paragraph", Primitive::TextBlock, Attributes::new(), plan)?;
            fragment(plan, outer_item_id.into(), 0, paragraph)?;
        }
    }
    set_caret(
        plan,
        Position::Child {
            parent: paragraph.into(),
            index: 0,
            affinity: Affinity::After,
        },
    )
}

fn enter_cross_blocks<V: CandidateRead>(
    view: &V,
    start: Position<V::Id>,
    end: Position<V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let a = inline::text_point(view, start, plan.work())?;
    let b = inline::text_point(view, end, plan.work())?;
    let left = get(view, a.block, plan)?;
    let right = get(view, b.block, plan)?;
    if left.parent != right.parent || !matches!(kind(right.type_id), "paragraph" | "heading") {
        return Err(unsupported());
    }
    let siblings = view.children(left.parent).ok_or_else(invalid)?;
    let from = index(view, left.parent, a.block, plan)?;
    let to = index(view, left.parent, b.block, plan)?;
    if from >= to {
        return Err(invalid());
    }
    push(
        plan,
        Operation::ReplaceInlineRange {
            range: Selection {
                anchor: map_position(start),
                focus: Position::Child {
                    parent: a.block.into(),
                    index: left.children.len(),
                    affinity: Affinity::Before,
                },
            },
            inserted: None,
        },
    )?;
    // A safe public split makes a surviving right suffix targetable after the
    // sealed prefix deletion; the whole original right block identity remains.
    let cut = cut_inline_range(
        view,
        Selection {
            anchor: Position::Child {
                parent: b.block,
                index: 0,
                affinity: Affinity::After,
            },
            focus: end,
        },
        plan,
    )?;
    unit(plan, to - from - 1)?;
    for child in &siblings[from + 1..to] {
        push(
            plan,
            Operation::Remove {
                node: (*child).into(),
            },
        )?;
    }
    caret_start(view, b.block.into(), &cut.tail, plan)?;
    plan.set_stored_marks(StoredMarksUpdate::Inherit)
        .map_err(KwdjError::operational)?;
    Ok(CommandPresentation::default())
}

/// Replace a compatible cross-block range with one line boundary. The sealed
/// left splice owns insertion admission against original endpoints; a group
/// move preserves the complete right suffix across its old style seams.
fn cross_break<V: CandidateRead>(
    view: &V,
    start: Position<V::Id>,
    end: Position<V::Id>,
    literal_lf: bool,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let a = inline::text_point(view, start, plan.work())?;
    let b = inline::text_point(view, end, plan.work())?;
    let left = get(view, a.block, plan)?;
    let right = get(view, b.block, plan)?;
    let left_attrs = plan
        .charged_copy_attrs(left.attributes)
        .map_err(KwdjError::operational)?;
    let right_attrs = plan
        .charged_copy_attrs(right.attributes)
        .map_err(KwdjError::operational)?;
    if left.parent != right.parent {
        return Err(unsupported());
    }
    if left.type_id != right.type_id || left_attrs != right_attrs {
        return Err(lossy());
    }
    let from = index(view, left.parent, a.block, plan)?;
    let to = index(view, left.parent, b.block, plan)?;
    if from >= to {
        return Err(invalid());
    }
    let right_cut = cut_inline_range(
        view,
        Selection {
            anchor: Position::Child {
                parent: b.block,
                index: 0,
                affinity: Affinity::After,
            },
            focus: end,
        },
        plan,
    )?;
    let mut node = empty_node(
        if literal_lf { "text" } else { "hard_break" },
        if literal_lf {
            Primitive::Text
        } else {
            Primitive::HardBreak
        },
        Attributes::new(),
        plan,
    )?;
    if literal_lf {
        node.text = Some(key("\n", plan)?);
    }
    let inserted = push(
        plan,
        Operation::ReplaceInlineRange {
            range: Selection {
                anchor: map_position(start),
                focus: Position::Child {
                    parent: a.block.into(),
                    index: left.children.len(),
                    affinity: Affinity::Before,
                },
            },
            inserted: Some(node),
        },
    )?;
    let before_index = a.index + usize::from(a.leaf.is_some() && a.utf16.get() > 0) + 1;
    if !right_cut.tail.is_empty() {
        push(
            plan,
            Operation::MoveInlineGroup {
                nodes: right_cut.tail,
                parent: a.block.into(),
                before_index,
            },
        )?;
    }
    let siblings = view.children(left.parent).ok_or_else(invalid)?;
    unit(plan, to - from)?;
    for id in &siblings[from + 1..=to] {
        push(plan, Operation::Remove { node: (*id).into() })?;
    }
    let node = created(inserted, &[0], plan)?;
    if literal_lf {
        set_caret(
            plan,
            Position::Text {
                leaf: node,
                utf16: Utf16Offset::new(1),
                affinity: Affinity::After,
            },
        )?;
    } else {
        set_caret(
            plan,
            Position::Edge {
                node,
                side: Edge::After,
            },
        )?;
    }
    plan.set_stored_marks(StoredMarksUpdate::Inherit)
        .map_err(KwdjError::operational)?;
    Ok(CommandPresentation::default())
}

fn target_node<I>(target: &BlockTarget, plan: &mut PlanBuilder<'_, I>) -> Result<Node, KwdjError> {
    let mut attrs = Attributes::new();
    let (name, primitive) = match target {
        BlockTarget::Paragraph => ("paragraph", Primitive::TextBlock),
        BlockTarget::Heading { level } if (1..=6).contains(level) => {
            let key = key("level", plan)?;
            attrs.insert(key, Attribute::Number((*level).into()));
            ("heading", Primitive::TextBlock)
        }
        BlockTarget::Heading { .. } => return Err(invalid()),
        BlockTarget::CodeBlock { language } => {
            if let Some(language) = language {
                let value = plan
                    .charged_copy_text(language)
                    .map_err(KwdjError::operational)?;
                let key = key("language", plan)?;
                attrs.insert(key, Attribute::String(value));
            }
            ("code_block", Primitive::TextBlock)
        }
        BlockTarget::Blockquote => ("blockquote", Primitive::Container),
        BlockTarget::BulletList => ("bullet_list", Primitive::Container),
        BlockTarget::OrderedList { start } if *start > 0 => {
            if *start != 1 {
                let key = key("start", plan)?;
                attrs.insert(key, Attribute::Number((*start).into()));
            }
            ("ordered_list", Primitive::Container)
        }
        BlockTarget::OrderedList { .. } => return Err(invalid()),
        BlockTarget::TaskList => ("task_list", Primitive::Container),
        BlockTarget::SceneBreak => ("scene_break", Primitive::BlockAtom),
        BlockTarget::Table => return Err(refusal(KwdjErrorCode::CommandTableUnavailable)),
        BlockTarget::Poetry => return Err(refusal(KwdjErrorCode::CommandPoetryUnavailable)),
        BlockTarget::Media => return Err(refusal(KwdjErrorCode::CommandHostRequired)),
    };
    let mut node = empty_node(name, primitive, attrs, plan)?;
    if name == "blockquote" {
        let child = empty_node("paragraph", Primitive::TextBlock, Attributes::new(), plan)?;
        bytes(plan, size_of::<Node>())?;
        node.children.push(child);
    } else if list_kind(name) {
        let item_name = if name == "task_list" {
            "task_item"
        } else {
            "list_item"
        };
        let mut attrs = Attributes::new();
        if item_name == "task_item" {
            let key = key("checked", plan)?;
            attrs.insert(key, Attribute::Boolean(false));
        }
        let mut item = empty_node(item_name, Primitive::Container, attrs, plan)?;
        let paragraph = empty_node("paragraph", Primitive::TextBlock, Attributes::new(), plan)?;
        bytes(plan, size_of::<Node>().saturating_mul(2))?;
        item.children.push(paragraph);
        node.children.push(item);
    }
    Ok(node)
}

fn selected_blocks<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<Vec<V::Id>, KwdjError> {
    let selected = selection(state)?;
    let range = inline::ordered_range(view, selected, plan.work())?;
    if range.blocks.is_empty() {
        let id = inline::text_point(view, selected.focus, plan.work())?.block;
        bytes(plan, size_of::<V::Id>())?;
        return Ok(vec![id]);
    }
    Ok(range.blocks)
}

fn root_owner<V: CandidateRead>(
    view: &V,
    position: Position<V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(V::Id, Option<usize>), KwdjError> {
    let at_gap = |index| {
        let roots = view.roots();
        let id = roots
            .get(index)
            .or_else(|| roots.last())
            .copied()
            .ok_or_else(invalid)?;
        Ok((id, Some(index)))
    };
    let (mut id, edge) = match position {
        Position::Text { leaf, .. } => (leaf, None),
        Position::Edge { node, side } => (node, Some(side)),
        Position::Child { parent, index, .. } if parent == view.root() => {
            unit(plan, 1)?;
            return at_gap(index);
        }
        Position::Child { parent, .. } => (parent, None),
    };
    for depth in 0..=crate::MAX_TREE_DEPTH {
        let node = get(view, id, plan)?;
        if node.parent == view.root() {
            // Text-block edges are inline positions. A structural root edge
            // coincides with the corresponding gap in the document.
            if let Some(side) = edge
                && depth == 0
                && node.primitive != Primitive::TextBlock
            {
                let index = index(view, view.root(), id, plan)?;
                return at_gap(index + usize::from(side == Edge::After));
            }
            return Ok((id, None));
        }
        id = node.parent;
    }
    Err(invalid())
}

fn move_verse_inline<I: Copy>(
    children: &[I],
    parent: LocalRef<I>,
    before_index: usize,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<(), KwdjError> {
    if !children.is_empty() {
        unit(plan, children.len())?;
        bytes(
            plan,
            children.len().saturating_mul(size_of::<LocalRef<I>>()),
        )?;
        push(
            plan,
            Operation::MoveInlineGroup {
                nodes: children.iter().copied().map(LocalRef::Existing).collect(),
                parent,
                before_index,
            },
        )?;
    }
    Ok(())
}

fn verse_from_paragraph<V: CandidateRead>(
    view: &V,
    source: BorrowedNode<'_, V::Id>,
    at: usize,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    if !source.attributes.is_empty() {
        return Err(lossy());
    }
    let mut lines = Vec::new();
    let mut start = 0;
    for (index, child) in source.children.iter().enumerate() {
        if get(view, *child, plan)?.primitive == Primitive::HardBreak {
            bytes(plan, size_of::<&[V::Id]>() * 2)?;
            lines.push(&source.children[start..index]);
            start = index + 1;
        }
    }
    bytes(plan, size_of::<&[V::Id]>() * 2)?;
    lines.push(&source.children[start..]);

    let mut verse = empty_node("verse", Primitive::Container, Attributes::new(), plan)?;
    bytes(plan, lines.len().saturating_mul(size_of::<Node>()))?;
    verse.children.reserve_exact(lines.len());
    for _ in &lines {
        verse.children.push(empty_node(
            "verse_line",
            Primitive::TextBlock,
            Attributes::new(),
            plan,
        )?);
    }
    let operation = fragment(plan, view.root().into(), at, verse)?;
    for (index, children) in lines.iter().enumerate() {
        let line = created(operation, &[0, index], plan)?;
        move_verse_inline(children, line, 0, plan)?;
    }
    let line = created(operation, &[0, 0], plan)?;
    let first = lines[0].first().copied().map(LocalRef::Existing);
    caret_start(view, line, first.as_slice(), plan)
}

fn paragraphs_from_verse<V: CandidateRead>(
    view: &V,
    source: BorrowedNode<'_, V::Id>,
    at: usize,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    bytes(plan, size_of::<Vec<&[V::Id]>>() * 2)?;
    let mut stanzas = vec![Vec::new()];
    for child in source.children {
        let node = get(view, *child, plan)?;
        let stanza = stanzas.last_mut().expect("initial stanza");
        match kind(node.type_id) {
            "verse_line" => {
                bytes(plan, size_of::<&[V::Id]>() * 2)?;
                stanza.push(node.children);
            }
            "stanza_break" => {
                if stanza.is_empty()
                    || !matches!(node.attributes.get("blank_lines"),
                        Some(Attribute::Number(value)) if value.as_u64() == Some(1))
                {
                    return Err(lossy());
                }
                bytes(plan, size_of::<Vec<&[V::Id]>>() * 2)?;
                stanzas.push(Vec::new());
            }
            _ => return Err(unsupported()),
        }
    }
    if stanzas.last().is_none_or(Vec::is_empty) {
        return Err(lossy());
    }
    for (index, stanza) in stanzas.iter().enumerate() {
        let mut paragraph = empty_node("paragraph", Primitive::TextBlock, Attributes::new(), plan)?;
        let separator_count = stanza.len() - 1;
        bytes(plan, separator_count.saturating_mul(size_of::<Node>()))?;
        paragraph.children.reserve_exact(separator_count);
        for _ in 0..separator_count {
            paragraph.children.push(empty_node(
                "hard_break",
                Primitive::HardBreak,
                Attributes::new(),
                plan,
            )?);
        }
        let operation = fragment(plan, view.root().into(), at + index, paragraph)?;
        // Each preinserted hard break remains between the original line groups.
        // Inserting from the end keeps each separator's earlier index stable.
        for (line, children) in stanza.iter().enumerate().rev() {
            let parent = created(operation, &[0], plan)?;
            move_verse_inline(children, parent, line, plan)?;
        }
        if index == 0 {
            let parent = created(operation, &[0], plan)?;
            let first = stanza[0].first().copied().map(LocalRef::Existing);
            caret_start(view, parent, first.as_slice(), plan)?;
        }
    }
    Ok(())
}

fn transform_verse<V: CandidateRead>(
    view: &V,
    id: V::Id,
    source: BorrowedNode<'_, V::Id>,
    target: &BlockTarget,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let source_kind = kind(source.type_id);
    if source_kind == "verse" && matches!(target, BlockTarget::Poetry) {
        return Ok(CommandPresentation {
            active: Some(ActiveState::On),
        });
    }
    let at = index(view, view.root(), id, plan)?;
    match (source_kind, target) {
        ("paragraph", BlockTarget::Poetry) => verse_from_paragraph(view, source, at, plan)?,
        ("verse", BlockTarget::Paragraph) => paragraphs_from_verse(view, source, at, plan)?,
        _ => return Err(unsupported()),
    }
    push(plan, Operation::Remove { node: id.into() })?;
    plan.set_stored_marks(StoredMarksUpdate::Inherit)
        .map_err(KwdjError::operational)?;
    Ok(CommandPresentation {
        active: Some(ActiveState::Off),
    })
}

fn transform<V: CandidateRead>(
    context: Profile,
    view: &V,
    state: CommandState<'_, V::Id>,
    target: &BlockTarget,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    if matches!(target, BlockTarget::Table | BlockTarget::Media) {
        target_node(target, plan)?;
        unreachable!();
    }
    let poetry_target = matches!(target, BlockTarget::Poetry);
    if poetry_target && context != Profile::Poetry {
        return Err(refusal(KwdjErrorCode::CommandPoetryUnavailable));
    }
    if context == Profile::Poetry && (poetry_target || state.selection.is_some()) {
        let selection = selection(state)?;
        let (anchor, anchor_gap) = root_owner(view, selection.anchor, plan)?;
        let (focus, focus_gap) = if selection.anchor == selection.focus {
            (anchor, anchor_gap)
        } else {
            root_owner(view, selection.focus, plan)?
        };
        let active = if anchor == focus {
            anchor
        } else {
            // The CMS uses the earlier endpoint's root owner for a selection.
            unit(plan, view.roots().len())?;
            view.roots()
                .iter()
                .copied()
                .find(|id| *id == anchor || *id == focus)
                .ok_or_else(invalid)?
        };
        let source = get(view, active, plan)?;
        if poetry_target || kind(source.type_id) == "verse" {
            return transform_verse(view, active, source, target, plan);
        }
        if anchor_gap.is_some()
            && anchor_gap == focus_gap
            && kind(source.type_id) == "paragraph"
            && matches!(target, BlockTarget::Paragraph)
        {
            return Ok(CommandPresentation {
                active: Some(ActiveState::On),
            });
        }
    }
    if matches!(target, BlockTarget::Blockquote) {
        return toggle_quote(view, state, plan);
    }
    let list = match target {
        BlockTarget::BulletList => Some(ListKind::Bullet),
        BlockTarget::OrderedList { start } => Some(ListKind::Ordered { start: *start }),
        BlockTarget::TaskList => Some(ListKind::Task),
        _ => None,
    };
    if let Some(kind) = list {
        return toggle_list(view, state, kind, plan);
    }
    let blocks = selected_blocks(view, state, plan)?;
    let mut matching = 0;
    let mut reset_typing = false;
    for id in &blocks {
        let node = get(view, *id, plan)?;
        let source = kind(node.type_id);
        match target {
            BlockTarget::Paragraph | BlockTarget::Heading { .. } => {
                if !matches!(source, "paragraph" | "heading" | "code_block") {
                    return Err(unsupported());
                }
                if source == "code_block" && !node.attributes.is_empty() {
                    return Err(lossy());
                }
                match target {
                    BlockTarget::Paragraph => {
                        matching += usize::from(source == "paragraph");
                        if source != "paragraph" {
                            to_paragraph(*id, node, plan)?;
                        }
                    }
                    BlockTarget::Heading { level } => {
                        if !(1..=6).contains(level) {
                            return Err(invalid());
                        }
                        matching += usize::from(
                            source == "heading"
                                && matches!(node.attributes.get("level"),Some(Attribute::Number(value)) if value.as_u64()==Some(u64::from(*level))),
                        );
                        attr(
                            plan,
                            (*id).into(),
                            "level",
                            Some(Attribute::Number((*level).into())),
                        )?;
                        let type_id = qualified("heading", plan)?;
                        push(
                            plan,
                            Operation::Transform {
                                node: (*id).into(),
                                type_id,
                                primitive: Primitive::TextBlock,
                            },
                        )?;
                    }
                    _ => unreachable!(),
                }
            }
            BlockTarget::CodeBlock { language } => {
                if !matches!(source, "paragraph" | "heading" | "code_block") {
                    return Err(unsupported());
                }
                unit(plan, node.attributes.len())?;
                if source != "code_block" && node.attributes.keys().any(|key| key != "level") {
                    return Err(lossy());
                }
                unit(plan, node.children.len())?;
                for (position, child) in node.children.iter().enumerate() {
                    let inline = get(view, *child, plan)?;
                    if !inline.marks.is_empty() {
                        return Err(lossy());
                    }
                    if inline.primitive == Primitive::HardBreak {
                        let mut text =
                            empty_node("text", Primitive::Text, Attributes::new(), plan)?;
                        text.text = Some(key("\n", plan)?);
                        fragment(plan, (*id).into(), position, text)?;
                        push(
                            plan,
                            Operation::Remove {
                                node: (*child).into(),
                            },
                        )?;
                    } else if inline.primitive != Primitive::Text {
                        return Err(lossy());
                    }
                }
                if source == "heading" {
                    attr(plan, (*id).into(), "level", None)?;
                }
                if let Some(language) = language {
                    reset_typing |= !matches!(node.attributes.get("language"),Some(Attribute::String(current)) if current==language);
                    let value = plan
                        .charged_copy_text(language)
                        .map_err(KwdjError::operational)?;
                    attr(
                        plan,
                        (*id).into(),
                        "language",
                        Some(Attribute::String(value)),
                    )?;
                }
                matching += usize::from(source == "code_block");
                reset_typing |= source != "code_block";
                let type_id = qualified("code_block", plan)?;
                push(
                    plan,
                    Operation::Transform {
                        node: (*id).into(),
                        type_id,
                        primitive: Primitive::TextBlock,
                    },
                )?;
            }
            BlockTarget::SceneBreak => {
                reset_typing = true;
                if !matches!(source, "paragraph" | "heading")
                    || !node.children.is_empty()
                    || !node.attributes.is_empty()
                {
                    return Err(lossy());
                }
                let type_id = qualified("scene_break", plan)?;
                push(
                    plan,
                    Operation::Transform {
                        node: (*id).into(),
                        type_id,
                        primitive: Primitive::BlockAtom,
                    },
                )?;
                set_caret(
                    plan,
                    Position::Edge {
                        node: (*id).into(),
                        side: Edge::After,
                    },
                )?;
            }
            _ => return Err(unsupported()),
        }
    }
    if reset_typing {
        plan.set_stored_marks(StoredMarksUpdate::Inherit)
            .map_err(KwdjError::operational)?;
    }
    let active = if matching == 0 {
        ActiveState::Off
    } else if matching == blocks.len() {
        ActiveState::On
    } else {
        ActiveState::Mixed
    };
    Ok(CommandPresentation {
        active: Some(active),
    })
}

fn unwrap_container<V: CandidateRead>(
    view: &V,
    container: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    let node = get(view, container, plan)?;
    let at = index(view, node.parent, container, plan)?;
    unit(plan, node.children.len())?;
    for (offset, child) in node.children.iter().enumerate() {
        push(
            plan,
            Operation::Move {
                node: (*child).into(),
                parent: node.parent.into(),
                before_index: at + offset,
            },
        )?;
    }
    push(
        plan,
        Operation::Remove {
            node: container.into(),
        },
    )?;
    Ok(())
}

fn wrap_blocks<I: Copy + Eq + Ord>(
    parent: I,
    at: usize,
    blocks: &[I],
    wrapper: Node,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<(), KwdjError> {
    let operation = fragment(plan, parent.into(), at, wrapper)?;
    for (offset, block) in blocks.iter().enumerate() {
        let parent = created(operation, &[0], plan)?;
        push(
            plan,
            Operation::Move {
                node: (*block).into(),
                parent,
                before_index: offset,
            },
        )?;
    }
    Ok(())
}

fn toggle_quote<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let blocks = selected_blocks(view, state, plan)?;
    let first = *blocks.first().ok_or_else(unsupported)?;
    let node = get(view, first, plan)?;
    let parent = node.parent;
    let at = require_contiguous_blocks(view, &blocks, parent, plan)?;
    if node.parent != view.root() && kind(get(view, node.parent, plan)?.type_id) == "blockquote" {
        unwrap_container(view, node.parent, plan)?;
        return Ok(CommandPresentation {
            active: Some(ActiveState::On),
        });
    }
    let quote = empty_node("blockquote", Primitive::Container, Attributes::new(), plan)?;
    wrap_blocks(parent, at, &blocks, quote, plan)?;
    Ok(CommandPresentation {
        active: Some(ActiveState::Off),
    })
}

fn require_contiguous_blocks<V: CandidateRead>(
    view: &V,
    blocks: &[V::Id],
    parent: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<usize, KwdjError> {
    let first = *blocks.first().ok_or_else(unsupported)?;
    let at = index(view, parent, first, plan)?;
    unit(plan, blocks.len())?;
    for (offset, block) in blocks.iter().enumerate() {
        let header = get(view, *block, plan)?;
        if header.parent != parent || index(view, parent, *block, plan)? != at + offset {
            return Err(unsupported());
        }
    }
    Ok(at)
}

/// Unwrap/convert may affect the whole containing list, but every selected block
/// must belong to that same list and form one contiguous direct-item span.
fn require_same_list<V: CandidateRead>(
    view: &V,
    blocks: &[V::Id],
    list: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    unit(plan, blocks.len())?;
    let mut previous = None;
    for block in blocks {
        let header = get(view, *block, plan)?;
        if header.parent == view.root() {
            return Err(unsupported());
        }
        let item = get(view, header.parent, plan)?;
        if !item_kind(kind(item.type_id)) || item.parent != list {
            return Err(unsupported());
        }
        let item_index = index(view, list, header.parent, plan)?;
        let block_index = index(view, header.parent, *block, plan)?;
        if let Some((old_item, old_block, old_length)) = previous {
            let adjacent = if item_index == old_item {
                block_index == old_block + 1
            } else {
                item_index == old_item + 1 && old_block + 1 == old_length && block_index == 0
            };
            if !adjacent {
                return Err(unsupported());
            }
        }
        previous = Some((item_index, block_index, item.children.len()));
    }
    Ok(())
}

fn list_target(kind: ListKind) -> BlockTarget {
    match kind {
        ListKind::Bullet => BlockTarget::BulletList,
        ListKind::Ordered { start } => BlockTarget::OrderedList { start },
        ListKind::Task => BlockTarget::TaskList,
    }
}
fn list_matches(name: &str, wanted: ListKind) -> bool {
    matches!(
        (name, wanted),
        ("bullet_list", ListKind::Bullet)
            | ("ordered_list", ListKind::Ordered { .. })
            | ("task_list", ListKind::Task)
    )
}
fn unwrap_list<V: CandidateRead>(
    view: &V,
    list_id: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    let list = get(view, list_id, plan)?;
    let mut at = index(view, list.parent, list_id, plan)?;
    unit(plan, list.children.len())?;
    for item in list.children {
        let item = get(view, *item, plan)?;
        unit(plan, item.children.len())?;
        for child in item.children {
            push(
                plan,
                Operation::Move {
                    node: (*child).into(),
                    parent: list.parent.into(),
                    before_index: at,
                },
            )?;
            at += 1;
        }
    }
    push(
        plan,
        Operation::Remove {
            node: list_id.into(),
        },
    )?;
    Ok(())
}
fn toggle_list<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    wanted: ListKind,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    if matches!(wanted, ListKind::Ordered { start: 0 }) {
        return Err(invalid());
    }
    let blocks = selected_blocks(view, state, plan)?;
    let first = *blocks.first().ok_or_else(unsupported)?;
    let header = get(view, first, plan)?;
    if header.parent != view.root() {
        let item = get(view, header.parent, plan)?;
        if item_kind(kind(item.type_id)) {
            let list = get(view, item.parent, plan)?;
            require_same_list(view, &blocks, item.parent, plan)?;
            if list_matches(kind(list.type_id), wanted) {
                unwrap_list(view, item.parent, plan)?;
                return Ok(CommandPresentation {
                    active: Some(ActiveState::On),
                });
            }
            if !list_kind(kind(list.type_id)) {
                return Err(unsupported());
            }
            // Existing authored start/checked metadata cannot disappear merely
            // to make a different list kind admissible.
            if !list.attributes.is_empty() || kind(list.type_id) == "task_list" {
                return Err(lossy());
            }
            let target = list_target(wanted);
            let target_node = target_node(&target, plan)?;
            let type_id = target_node.type_id;
            for (key, value) in target_node.attributes {
                attr(plan, item.parent.into(), &key, Some(value))?;
            }
            if matches!(wanted, ListKind::Task) {
                unit(plan, list.children.len())?;
                for item in list.children {
                    let type_id = qualified("task_item", plan)?;
                    push(
                        plan,
                        Operation::Transform {
                            node: (*item).into(),
                            type_id,
                            primitive: Primitive::Container,
                        },
                    )?;
                    attr(
                        plan,
                        (*item).into(),
                        "checked",
                        Some(Attribute::Boolean(false)),
                    )?;
                }
            }
            push(
                plan,
                Operation::Transform {
                    node: item.parent.into(),
                    type_id,
                    primitive: Primitive::Container,
                },
            )?;
            return Ok(CommandPresentation {
                active: Some(ActiveState::Off),
            });
        }
    }
    let parent = header.parent;
    let at = require_contiguous_blocks(view, &blocks, parent, plan)?;
    let mut list = target_node(&list_target(wanted), plan)?;
    // Existing blocks, rather than cloned text, fill these new item shells.
    list.children.clear();
    for _ in &blocks {
        let mut attrs = Attributes::new();
        let name = if matches!(wanted, ListKind::Task) {
            let key = key("checked", plan)?;
            attrs.insert(key, Attribute::Boolean(false));
            "task_item"
        } else {
            "list_item"
        };
        let item = empty_node(name, Primitive::Container, attrs, plan)?;
        bytes(plan, size_of::<Node>())?;
        list.children.push(item);
    }
    let operation = fragment(plan, parent.into(), at, list)?;
    for (offset, block) in blocks.iter().enumerate() {
        let parent = created(operation, &[0, offset], plan)?;
        push(
            plan,
            Operation::Move {
                node: (*block).into(),
                parent,
                before_index: 0,
            },
        )?;
    }
    Ok(CommandPresentation {
        active: Some(ActiveState::Off),
    })
}

fn verify_query<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    range: Selection<V::Id>,
    literal: &str,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    bytes(plan, literal.len())?;
    if !literal.starts_with('/') {
        return Err(refusal(KwdjErrorCode::CommandQueryMismatch));
    }
    let ordered = inline::ordered_range(view, range, plan.work())?;
    let a = inline::text_point(view, ordered.start, plan.work())?;
    let b = inline::text_point(view, ordered.end, plan.work())?;
    if a.block != b.block {
        return Err(refusal(KwdjErrorCode::CommandQueryMismatch));
    }
    let current = selection(state)?;
    if !inline::ordered_range(view, current, plan.work())?.is_empty {
        return Err(refusal(KwdjErrorCode::CommandQueryMismatch));
    }
    if !inline::ordered_range(
        view,
        Selection {
            anchor: current.focus,
            focus: ordered.end,
        },
        plan.work(),
    )?
    .is_empty
    {
        return Err(refusal(KwdjErrorCode::CommandQueryMismatch));
    }
    let mut offset = 0usize;
    for span in &ordered.spans {
        let text = get(view, span.leaf, plan)?.text.ok_or_else(invalid)?;
        bytes(plan, text.len().saturating_mul(2))?;
        let from = utf16_to_utf8(text, span.from).map_err(|_| invalid())?.get();
        let to = utf16_to_utf8(text, span.to).map_err(|_| invalid())?.get();
        let part = &text[from..to];
        bytes(plan, part.len())?;
        if literal
            .as_bytes()
            .get(offset..offset.saturating_add(part.len()))
            != Some(part.as_bytes())
        {
            return Err(refusal(KwdjErrorCode::CommandQueryMismatch));
        }
        offset += part.len();
    }
    if offset != literal.len() {
        return Err(refusal(KwdjErrorCode::CommandQueryMismatch));
    }
    // A query cannot cross an atom/hard break merely because their text was
    // absent from the borrowed span list.
    let block = get(view, a.block, plan)?;
    let last = b.index + usize::from(b.leaf.is_some() && b.utf16.get() > 0);
    unit(plan, last.saturating_sub(a.index))?;
    for id in &block.children[a.index..last.min(block.children.len())] {
        if get(view, *id, plan)?.primitive != Primitive::Text {
            return Err(refusal(KwdjErrorCode::CommandQueryMismatch));
        }
    }
    Ok(())
}

fn insert_block<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    target: &BlockTarget,
    query: Option<(Selection<V::Id>, &str)>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    if query.is_some()
        && !KWDJ_SLASH_CANDIDATES
            .iter()
            .any(|entry| entry.target == *target)
    {
        return Err(invalid());
    }
    // Reject missing future providers before producing a partial plan.
    let node = target_node(target, plan)?;
    insert_block_node(view, state, node, query, plan)
}

pub(super) fn insert_sdk_block<V: CandidateRead>(
    context: Profile,
    view: &V,
    state: CommandState<'_, V::Id>,
    target: super::clipboard::SdkSlashTarget,
    query: Option<(Selection<V::Id>, &str)>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    use super::clipboard::SdkSlashTarget;
    let node = match target {
        SdkSlashTarget::Table => table_node(&Default::default(), None, plan)?,
        SdkSlashTarget::Verse => {
            if context != Profile::Poetry {
                return Err(refusal(KwdjErrorCode::CommandPoetryUnavailable));
            }
            let verse = empty_node("verse", Primitive::Container, Attributes::new(), plan)?;
            seed_body(verse, "verse_line", plan)?
        }
        SdkSlashTarget::AuthorNote => seed_body(author_note(plan)?, "paragraph", plan)?,
        SdkSlashTarget::Warning(kind) => seed_body(warning(kind, plan)?, "paragraph", plan)?,
    };
    insert_block_node(view, state, node, query, plan)
}

fn seed_body<I>(
    mut node: Node,
    name: &str,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<Node, KwdjError> {
    let body = empty_node(name, Primitive::TextBlock, Attributes::new(), plan)?;
    bytes(plan, size_of::<Node>())?;
    node.children.push(body);
    Ok(node)
}

fn insert_block_node<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    node: Node,
    query: Option<(Selection<V::Id>, &str)>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let selected = if let Some((range, literal)) = query {
        verify_query(view, state, range, literal, plan)?;
        range
    } else {
        selection(state)?
    };
    // Enter the editable seed of these blocks. Keep the legacy nine choices'
    // trailing caret and paragraph split policy intact.
    let body: Option<&[usize]> = match kind(&node.type_id) {
        "table" => Some(&[0, 1, 0, 0]),
        "verse" | "literary_block" | "warning" => Some(&[0, 0]),
        _ => None,
    };
    if query.is_none()
        && inline::ordered_range(view, selected, plan.work())?.is_empty
        && let Some((parent, index)) = outside_gap(view, selected.focus, plan)?
    {
        let is_atom = node.primitive == Primitive::BlockAtom;
        let caret_path = body.unwrap_or(match kind(&node.type_id) {
            "blockquote" | "spoiler" | "disclosure" => &[0usize, 0][..],
            "bullet_list" | "ordered_list" | "task_list" => &[0usize, 0, 0][..],
            _ => &[0usize][..],
        });
        let operation = fragment(plan, parent.into(), index, node)?;
        let caret_node = created(operation, caret_path, plan)?;
        if is_atom {
            set_caret(
                plan,
                Position::Edge {
                    node: caret_node,
                    side: Edge::After,
                },
            )?;
        } else {
            set_caret(
                plan,
                Position::Child {
                    parent: caret_node,
                    index: 0,
                    affinity: Affinity::After,
                },
            )?;
        }
        plan.set_stored_marks(StoredMarksUpdate::Inherit)
            .map_err(KwdjError::operational)?;
        return Ok(CommandPresentation::default());
    }
    let mut cut = prepare_inline_cut(view, selected, plan)?;
    let header = get(view, cut.block, plan)?;
    if !super::is_slash_text_block(header.type_id) {
        return Err(unsupported());
    }
    let at = index(view, header.parent, cut.block, plan)?;
    // At a paragraph boundary the editable seed reuses the surviving text block.
    // In the middle the normal split keeps the original prefix and suffix.
    let insert_at = if body.is_some() && cut.at_start {
        at
    } else {
        at + 1
    };
    let inserted = fragment(plan, header.parent.into(), insert_at, node)?;
    if body.is_none() || (!cut.at_start && !cut.at_end) {
        let trailing = copy_header(header, false, plan)?;
        let operation = fragment(plan, header.parent.into(), at + 2, trailing)?;
        let parent = created(operation, &[0], plan)?;
        if body.is_none() {
            caret_start(view, copy_ref(&parent, plan)?, &cut.tail, plan)?;
        }
        move_tail(plan, std::mem::take(&mut cut.tail), parent)?;
    }
    finish_inline_cut(&mut cut, plan)?;
    if let Some(path) = body {
        if cut.at_start && cut.at_end {
            push(
                plan,
                Operation::Remove {
                    node: cut.block.into(),
                },
            )?;
        }
        let paragraph = created(inserted, path, plan)?;
        caret_start(view, paragraph, &[], plan)?;
    }
    plan.set_stored_marks(StoredMarksUpdate::Inherit)
        .map_err(KwdjError::operational)?;
    Ok(CommandPresentation::default())
}

fn insert_media<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    asset_id: &str,
    alt: Option<&str>,
    usage: Option<&MediaUsage<V::Id>>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let at = usage
        .and_then(|usage| usage.after_root_block)
        .map(|after| media_root_insertion_index(view, state, after, plan))
        .transpose()?;
    let align = match usage.map(|usage| usage.align).unwrap_or(MediaAlign::None) {
        MediaAlign::None => "none",
        MediaAlign::Center => "center",
        MediaAlign::Wide => "wide",
    };
    let mut attributes = Attributes::from([
        (
            key("media_asset_id", plan)?,
            Attribute::String(key(asset_id, plan)?),
        ),
        (key("align", plan)?, Attribute::String(key(align, plan)?)),
    ]);
    let (name, value) = media_accessibility(alt, plan)?;
    attributes.insert(key(name, plan)?, value);
    let mut media = empty_node("media_image", Primitive::Container, attributes, plan)?;
    if let Some(caption) = usage.and_then(|usage| usage.caption.as_deref())
        && !caption.is_empty()
    {
        let mut paragraph = empty_node("paragraph", Primitive::TextBlock, Attributes::new(), plan)?;
        let mut text = empty_node("text", Primitive::Text, Attributes::new(), plan)?;
        text.text = Some(key(caption, plan)?);
        bytes(plan, 2 * size_of::<Node>())?;
        paragraph.children.push(text);
        media.children.push(paragraph);
    }
    let Some(at) = at else {
        return insert_block_node(view, state, media, None, plan);
    };
    fragment(plan, view.root().into(), at, media)?;
    set_caret(
        plan,
        Position::Child {
            parent: view.root().into(),
            index: at + 1,
            affinity: Affinity::After,
        },
    )?;
    plan.set_stored_marks(StoredMarksUpdate::Inherit)
        .map_err(KwdjError::operational)?;
    Ok(CommandPresentation::default())
}

fn media_root_insertion_index<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    after: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<usize, KwdjError> {
    let selected = selection(state)?;
    let root = view.root();
    let after_node = get(view, after, plan)?;
    if selected.anchor != selected.focus || after_node.parent != root {
        return Err(unsupported());
    }
    let at = index(view, root, after, plan)? + 1;
    let caret = selected.focus;
    let eligible = match kind(after_node.type_id) {
        "paragraph" | "heading" => inline::text_point(view, caret, plan.work())?.block == after,
        "verse" => {
            let block = inline::text_point(view, caret, plan.work())?.block;
            let line = get(view, block, plan)?;
            line.parent == after && kind(line.type_id) == "verse_line"
        }
        "media_image" => match caret {
            Position::Child { parent, index, .. } => parent == root && index == at,
            Position::Edge {
                node,
                side: Edge::After,
            } => node == after,
            _ => false,
        },
        _ => false,
    };
    if !eligible {
        return Err(unsupported());
    }
    Ok(at)
}

fn media_accessibility<I>(
    alt: Option<&str>,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<(&'static str, Attribute), KwdjError> {
    match alt {
        Some(value) => Ok(("alt", Attribute::String(key(value, plan)?))),
        None => Ok(("decorative", Attribute::Boolean(true))),
    }
}

fn replace_media<V: CandidateRead>(
    view: &V,
    id: V::Id,
    current_asset_id: &str,
    asset_id: &str,
    alt: Option<&str>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let node = get(view, id, plan)?;
    bytes(plan, current_asset_id.len().saturating_add(asset_id.len()))?;
    if kind(node.type_id) != "media_image"
        || !matches!(node.attributes.get("media_asset_id"), Some(Attribute::String(value)) if value == current_asset_id)
    {
        return Err(invalid());
    }
    if asset_id != current_asset_id {
        let value = Attribute::String(key(asset_id, plan)?);
        attr(plan, id.into(), "media_asset_id", Some(value))?;
    }
    let (name, value) = media_accessibility(alt, plan)?;
    let other = if alt.is_some() { "decorative" } else { "alt" };
    if node.attributes.contains_key(other) {
        attr(plan, id.into(), other, None)?;
    }
    if node.attributes.get(name) != Some(&value) {
        attr(plan, id.into(), name, Some(value))?;
    }
    Ok(CommandPresentation::default())
}

fn insert_author_note<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let note = seed_body(author_note(plan)?, "paragraph", plan)?;
    insert_block_node(view, state, note, None, plan)
}

fn author_note<I>(plan: &mut PlanBuilder<'_, I>) -> Result<Node, KwdjError> {
    let attributes = Attributes::from([(
        key("kind", plan)?,
        Attribute::String(key(AUTHOR_NOTE, plan)?),
    )]);
    empty_node("literary_block", Primitive::Container, attributes, plan)
}

fn set_literary_kind<V: CandidateRead>(
    view: &V,
    id: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let node = get(view, id, plan)?;
    if kind(node.type_id) != "literary_block" {
        return Err(invalid());
    }
    if !matches!(node.attributes.get("kind"), Some(Attribute::String(current)) if current == AUTHOR_NOTE)
    {
        let value = Attribute::String(key(AUTHOR_NOTE, plan)?);
        attr(plan, id.into(), "kind", Some(value))?;
    }
    Ok(CommandPresentation::default())
}

fn wrap_literary_block<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    wrap_selected_blocks(view, state, plan, author_note)
}

fn wrap_selected_blocks<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
    create_wrapper: impl FnOnce(&mut PlanBuilder<'_, V::Id>) -> Result<Node, KwdjError>,
) -> Result<CommandPresentation, KwdjError> {
    let selected = selection(state)?;
    let anchor = outside_gap(view, selected.anchor, plan)?;
    let focus = outside_gap(view, selected.focus, plan)?;
    match (anchor, focus) {
        (Some((parent, a)), Some((other, b))) if parent == other && a != b => {
            let start = a.min(b);
            let blocks = view
                .children(parent)
                .and_then(|children| children.get(start..a.max(b)))
                .ok_or_else(invalid)?;
            let wrapper = create_wrapper(plan)?;
            wrap_blocks(parent, start, blocks, wrapper, plan)?;
        }
        (None, None) => {
            let blocks = selected_blocks(view, state, plan)?;
            let first = *blocks.first().ok_or_else(unsupported)?;
            let parent = get(view, first, plan)?.parent;
            let start = require_contiguous_blocks(view, &blocks, parent, plan)?;
            let wrapper = create_wrapper(plan)?;
            wrap_blocks(parent, start, &blocks, wrapper, plan)?;
        }
        _ => return Err(unsupported()),
    }
    Ok(CommandPresentation::default())
}

fn unwrap_literary_block<V: CandidateRead>(
    view: &V,
    id: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let node = get(view, id, plan)?;
    if kind(node.type_id) != "literary_block"
        || !matches!(node.attributes.get("kind"), Some(Attribute::String(current)) if current == AUTHOR_NOTE)
    {
        return Err(invalid());
    }
    unwrap_container(view, id, plan)?;
    Ok(CommandPresentation::default())
}

fn warning_kind_value(warning_kind: WarningKind) -> &'static str {
    match warning_kind {
        WarningKind::General => "general",
        WarningKind::Content => "content",
    }
}

fn warning<I>(warning_kind: WarningKind, plan: &mut PlanBuilder<'_, I>) -> Result<Node, KwdjError> {
    let attributes = Attributes::from([(
        key("kind", plan)?,
        Attribute::String(key(warning_kind_value(warning_kind), plan)?),
    )]);
    empty_node("warning", Primitive::Container, attributes, plan)
}

fn insert_warning<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    warning_kind: WarningKind,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let container = seed_body(warning(warning_kind, plan)?, "paragraph", plan)?;
    insert_block_node(view, state, container, None, plan)
}

fn set_warning_kind<V: CandidateRead>(
    view: &V,
    id: V::Id,
    warning_kind: WarningKind,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let node = get(view, id, plan)?;
    if kind(node.type_id) != "warning" {
        return Err(invalid());
    }
    let target = warning_kind_value(warning_kind);
    if !matches!(node.attributes.get("kind"), Some(Attribute::String(current)) if current == target)
    {
        let value = Attribute::String(key(target, plan)?);
        attr(plan, id.into(), "kind", Some(value))?;
    }
    Ok(CommandPresentation::default())
}

fn labeled_container<I>(
    container_kind: LabeledContainerKind,
    label: &str,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<Node, KwdjError> {
    let type_name = match container_kind {
        LabeledContainerKind::Spoiler => "spoiler",
        LabeledContainerKind::Disclosure => "disclosure",
    };
    let attributes =
        Attributes::from([(key("label", plan)?, Attribute::String(key(label, plan)?))]);
    empty_node(type_name, Primitive::Container, attributes, plan)
}

pub(super) fn insert_labeled_container<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    container_kind: LabeledContainerKind,
    locale: crate::typing::Locale,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    use crate::typing::Locale;
    let label = match (container_kind, locale) {
        (LabeledContainerKind::Spoiler, Locale::Ru) => "Спойлер",
        (LabeledContainerKind::Disclosure, Locale::Ru) => "Подробнее",
        (LabeledContainerKind::Spoiler, Locale::En) => "Spoiler",
        (LabeledContainerKind::Disclosure, Locale::En) => "Details",
    };
    let mut container = labeled_container(container_kind, label, plan)?;
    let paragraph = empty_node("paragraph", Primitive::TextBlock, Attributes::new(), plan)?;
    bytes(plan, size_of::<Node>())?;
    container.children.push(paragraph);
    insert_block_node(view, state, container, None, plan)
}

fn layout_blocks<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<Vec<V::Id>, KwdjError> {
    let selected = selection(state)?;
    if selected.anchor == selected.focus {
        // Avoid scanning the entire document for the common caret case.
        let block = inline::text_point(view, selected.focus, plan.work())?.block;
        bytes(plan, size_of::<V::Id>())?;
        Ok(vec![block])
    } else {
        selected_blocks(view, state, plan)
    }
}

pub(super) fn paragraph_layout<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    change: super::ParagraphLayout,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    use super::ParagraphLayout;
    use crate::model::Align;

    let blocks = layout_blocks(view, state, plan)?;
    let (name, mut target) = match change {
        ParagraphLayout::Align(align) => {
            let value = align.map(|a| match a {
                Align::Left => "left",
                Align::Center => "center",
                Align::Right => "right",
                Align::Justify => "justify",
            });
            (
                "align",
                value
                    .map(|s| key(s, plan).map(Attribute::String))
                    .transpose()?,
            )
        }
        ParagraphLayout::FirstLineIndent(false) => ("first_line_indent", None),
        ParagraphLayout::FirstLineIndent(true) | ParagraphLayout::ToggleFirstLineIndent => {
            ("first_line_indent", Some(Attribute::Boolean(true)))
        }
    };
    // Check the whole range before choosing the direction of a mixed toggle.
    let mut matching = 0;
    for &id in &blocks {
        let node = get(view, id, plan)?;
        if !matches!(kind(node.type_id), "paragraph" | "heading") {
            return Err(unsupported());
        }
        matching += usize::from(node.attributes.get(name) == target.as_ref());
    }
    let active = inline::active(blocks.len(), matching);
    if change == ParagraphLayout::ToggleFirstLineIndent && active == ActiveState::On {
        target = None;
    }
    for (index, &id) in blocks.iter().enumerate() {
        let node = get(view, id, plan)?;
        // Only changed blocks consume operation slots. A single equal op on
        // a no-op still enforces write access without creating history.
        if node.attributes.get(name) != target.as_ref()
            || (plan.is_empty() && index + 1 == blocks.len())
        {
            let value = match &target {
                Some(Attribute::String(s)) => Some(Attribute::String(key(s, plan)?)),
                other => other.clone(),
            };
            attr(plan, id.into(), name, value)?;
        }
    }
    Ok(CommandPresentation {
        active: Some(active),
    })
}

pub(super) fn shift_verse_indent<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    direction: super::VerseIndent,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    use super::VerseIndent;
    use crate::model::MAX_VERSE_LINE_INDENT;

    let lines = layout_blocks(view, state, plan)?;
    for (index, &id) in lines.iter().enumerate() {
        let node = get(view, id, plan)?;
        if kind(node.type_id) != "verse_line" {
            return Err(unsupported());
        }
        let current = match node.attributes.get("indent") {
            None => 0,
            Some(Attribute::Number(n)) => n
                .as_u64()
                .and_then(|v| u8::try_from(v).ok())
                .filter(|v| (1..=MAX_VERSE_LINE_INDENT).contains(v))
                .ok_or_else(invalid)?,
            _ => return Err(invalid()),
        };
        let next = match direction {
            VerseIndent::Increase => (current + 1).min(MAX_VERSE_LINE_INDENT),
            VerseIndent::Decrease => current.saturating_sub(1),
        };
        // Skip saturated lines. If all are saturated, submit one equal value
        // so the engine enforces write access and elides the no-op before history.
        if next != current || (plan.is_empty() && index + 1 == lines.len()) {
            let value = (next != 0).then(|| Attribute::Number(next.into()));
            attr(plan, id.into(), "indent", value)?;
        }
    }
    Ok(CommandPresentation::default())
}

pub(super) fn set_table_caption<V: CandidateRead>(
    view: &V,
    id: V::Id,
    caption: Option<&str>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let node = get(view, id, plan)?;
    if kind(node.type_id) != "table" {
        return Err(invalid());
    }
    // The engine checks write access before SetAttribute elides an equal value.
    let value = caption
        .map(|text| key(text, plan).map(Attribute::String))
        .transpose()?;
    attr(plan, id.into(), "caption", value)?;
    Ok(CommandPresentation::default())
}

fn set_container_label<V: CandidateRead>(
    view: &V,
    id: V::Id,
    label: &str,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let node = get(view, id, plan)?;
    if !matches!(kind(node.type_id), "spoiler" | "disclosure") {
        return Err(invalid());
    }
    if !matches!(node.attributes.get("label"), Some(Attribute::String(current)) if current == label)
    {
        let value = Attribute::String(key(label, plan)?);
        attr(plan, id.into(), "label", Some(value))?;
    }
    Ok(CommandPresentation::default())
}

fn containing_table_cell<V: CandidateRead>(
    view: &V,
    point: &Position<V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<V::Id, KwdjError> {
    let mut current = match point {
        Position::Text { leaf, .. } => *leaf,
        Position::Child { parent, .. } => *parent,
        Position::Edge { node, .. } => get(view, *node, plan)?.parent,
    };
    while current != view.root() {
        let node = get(view, current, plan)?;
        match kind(node.type_id) {
            "table_cell" | "table_header" => return Ok(current),
            "table" | "table_row" => break,
            _ => current = node.parent,
        }
    }
    Err(unsupported())
}

pub(super) fn set_table_cell_align<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    align: CellAlign,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let selection = state.selection.ok_or_else(unsupported)?;
    let cell = containing_table_cell(view, &selection.anchor, plan)?;
    if containing_table_cell(view, &selection.focus, plan)? != cell {
        return Err(unsupported());
    }
    let node = get(view, cell, plan)?;
    let align = match align {
        CellAlign::Left => "left",
        CellAlign::Center => "center",
        CellAlign::Right => "right",
    };
    if !matches!(node.attributes.get("align"), Some(Attribute::String(current)) if current == align)
    {
        let value = Attribute::String(key(align, plan)?);
        attr(plan, cell.into(), "align", Some(value))?;
    }
    Ok(CommandPresentation::default())
}

fn structural<'a, V: CandidateRead>(
    view: &'a V,
    id: V::Id,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<BorrowedNode<'a, V::Id>, KwdjError> {
    let node = get(view, id, plan)?;
    if !matches!(
        node.primitive,
        Primitive::TextBlock | Primitive::Container | Primitive::BlockAtom
    ) {
        return Err(invalid());
    }
    Ok(node)
}
fn needs_child(name: &str) -> bool {
    matches!(
        name,
        "blockquote"
            | "list_item"
            | "task_item"
            | "table_cell"
            | "table_header"
            | "literary_block"
            | "warning"
            | "spoiler"
            | "disclosure"
    )
}
pub(super) enum RemovalCaret {
    Gap,
    AdjacentText,
}

fn adjacent_text_caret<V: CandidateRead>(
    view: &V,
    siblings: &[V::Id],
    removed: usize,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<Option<Position<LocalRef<V::Id>>>, KwdjError> {
    for (index, at_end) in [(removed.checked_sub(1), true), (Some(removed + 1), false)] {
        let Some(&block) = index.and_then(|i| siblings.get(i)) else {
            continue;
        };
        let node = get(view, block, plan)?;
        if node.primitive != Primitive::TextBlock {
            continue;
        }
        let edge = if at_end {
            node.children.last()
        } else {
            node.children.first()
        };
        if let Some(&leaf) = edge
            && let Some(text) = get(view, leaf, plan)?.text
        {
            let offset = if at_end {
                unit(plan, text.len())?;
                bytes(plan, text.len())?;
                text.encode_utf16().count()
            } else {
                0
            };
            return Ok(Some(Position::Text {
                leaf: leaf.into(),
                utf16: Utf16Offset::new(offset),
                affinity: Affinity::After,
            }));
        }
        return Ok(Some(Position::Child {
            parent: block.into(),
            index: if at_end { node.children.len() } else { 0 },
            affinity: Affinity::After,
        }));
    }
    Ok(None)
}

pub(super) fn remove<V: CandidateRead>(
    view: &V,
    id: V::Id,
    caret: RemovalCaret,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<(), KwdjError> {
    let mut target = id;
    let mut node = structural(view, id, plan)?;
    while node.parent != view.root() {
        let parent = get(view, node.parent, plan)?;
        if list_kind(kind(parent.type_id)) && parent.children.len() == 1 {
            target = node.parent;
            node = parent;
        } else {
            break;
        }
    }
    let parent = node.parent;
    let siblings = view.children(parent).ok_or_else(invalid)?;
    let at = index(view, parent, target, plan)?;
    let must_replace = siblings.len() == 1
        && (parent == view.root() || needs_child(kind(get(view, parent, plan)?.type_id)));
    if must_replace {
        let paragraph = empty_node("paragraph", Primitive::TextBlock, Attributes::new(), plan)?;
        let operation = fragment(plan, parent.into(), at, paragraph)?;
        let parent = created(operation, &[0], plan)?;
        set_caret(
            plan,
            Position::Child {
                parent,
                index: 0,
                affinity: Affinity::After,
            },
        )?;
    } else {
        let adjacent = match caret {
            RemovalCaret::Gap => None,
            RemovalCaret::AdjacentText => adjacent_text_caret(view, siblings, at, plan)?,
        };
        set_caret(
            plan,
            adjacent.unwrap_or(Position::Child {
                parent: parent.into(),
                index: at.min(siblings.len() - 1),
                affinity: Affinity::After,
            }),
        )?;
    }
    push(
        plan,
        Operation::Remove {
            node: target.into(),
        },
    )?;
    plan.set_stored_marks(StoredMarksUpdate::Inherit)
        .map_err(KwdjError::operational)?;
    Ok(())
}

fn table_command_error(code: KwdjErrorCode) -> KwdjError {
    KwdjError::categorized(code, "/command", "command")
}

pub(super) fn refuse_table_cell_operation<V: CandidateRead>(
    view: &V,
    cell: V::Id,
    target: Option<V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let invalid = || table_command_error(KwdjErrorCode::CommandInvalidTarget);
    unit(plan, if target.is_some() { 6 } else { 3 })?;
    let table = crate::table_geometry::table_of_cell(view, cell).ok_or_else(invalid)?;
    if let Some(target) = target
        && (target == cell || crate::table_geometry::table_of_cell(view, target) != Some(table))
    {
        return Err(invalid());
    }
    Err(table_command_error(
        KwdjErrorCode::TableCellOperationUnsupported,
    ))
}

pub(super) fn insert_table<V: CandidateRead>(
    view: &V,
    state: CommandState<'_, V::Id>,
    headers: &[String; 2],
    caption: Option<&str>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let table = table_node(headers, caption, plan)?;
    insert_block_node(view, state, table, None, plan)
}

fn table_node<I>(
    headers: &[String; 2],
    caption: Option<&str>,
    plan: &mut PlanBuilder<'_, I>,
) -> Result<Node, KwdjError> {
    let mut attrs = Attributes::new();
    if let Some(caption) = caption {
        attrs.insert(
            key("caption", plan)?,
            Attribute::String(key(caption, plan)?),
        );
    }
    let mut table = empty_node("table", Primitive::Container, attrs, plan)?;
    for header in [true, false] {
        let mut row = empty_node("table_row", Primitive::Container, Attributes::new(), plan)?;
        for label in headers {
            let mut cell = empty_table_cell(header, plan)?;
            if header && !label.is_empty() {
                let mut text = empty_node("text", Primitive::Text, Attributes::new(), plan)?;
                text.text = Some(key(label, plan)?);
                bytes(plan, size_of::<Node>())?;
                cell.children[0].children.push(text);
            }
            bytes(plan, size_of::<Node>())?;
            row.children.push(cell);
        }
        bytes(plan, size_of::<Node>())?;
        table.children.push(row);
    }
    Ok(table)
}

fn empty_table_cell<I>(header: bool, plan: &mut PlanBuilder<'_, I>) -> Result<Node, KwdjError> {
    let kind = if header { "table_header" } else { "table_cell" };
    let mut cell = empty_node(kind, Primitive::Container, Attributes::new(), plan)?;
    let paragraph = empty_node("paragraph", Primitive::TextBlock, Attributes::new(), plan)?;
    bytes(plan, size_of::<Node>())?;
    cell.children.push(paragraph);
    Ok(cell)
}

#[derive(Clone, Copy)]
pub(super) enum TableRowEdit {
    Above,
    Below,
    Delete,
}

pub(super) fn edit_table_row<V: CandidateRead>(
    view: &V,
    row: V::Id,
    edit: TableRowEdit,
    limits: crate::Limits,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let row_node = get(view, row, plan)?;
    if kind(row_node.type_id) != "table_row" {
        return Err(table_command_error(
            KwdjErrorCode::CommandUnsupportedContext,
        ));
    }
    let table = row_node.parent;
    let table_node = get(view, table, plan)?;
    if kind(table_node.type_id) != "table" {
        return Err(table_command_error(
            KwdjErrorCode::CommandUnsupportedContext,
        ));
    }
    let target = index(view, table, row, plan)?;
    let deleting = matches!(edit, TableRowEdit::Delete);
    if deleting && table_node.children.len() == 1 {
        return Err(table_command_error(
            KwdjErrorCode::CommandUnsupportedContext,
        ));
    }
    let seam = target + usize::from(matches!(edit, TableRowEdit::Below));
    let mut crosses_span = false;
    let mut headers = [[false; crate::MAX_TABLE_EFFECTIVE_COLUMNS as usize]; 2];
    let geometry =
        crate::table_geometry::inspect_table(view, table_node, limits, plan.work(), |cell| {
            let start = cell.origin.at.row;
            let end = start + cell.rowspan;
            if deleting {
                crosses_span |= cell.rowspan > 1 && start <= target && target < end;
            } else {
                crosses_span |= start < seam && seam < end;
                for (neighbor, header_slots) in [seam.checked_sub(1), Some(seam)]
                    .into_iter()
                    .zip(&mut headers)
                {
                    if cell.header && neighbor.is_some_and(|row| start <= row && row < end) {
                        header_slots[cell.origin.at.column..cell.end_column].fill(true);
                    }
                }
            }
        })
        .map_err(|error| error.diagnostic("/command"))?;
    if crosses_span {
        return Err(table_command_error(KwdjErrorCode::TableNotRectangular));
    }
    if deleting {
        push(plan, Operation::Remove { node: row.into() })?;
    } else {
        let previous = &headers[0][..geometry.columns];
        let next = &headers[1][..geometry.columns];
        // A pure header row does not extend into the table's outer margin.
        let reference = if seam > 0 && !previous.iter().all(|header| *header) {
            Some(previous)
        } else if seam < geometry.rows && (seam > 0 || !next.iter().all(|header| *header)) {
            Some(next)
        } else {
            None
        };
        let mut row = empty_node("table_row", Primitive::Container, Attributes::new(), plan)?;
        bytes(plan, geometry.columns * size_of::<Node>())?;
        row.children.reserve_exact(geometry.columns);
        for column in 0..geometry.columns {
            row.children.push(empty_table_cell(
                reference.is_some_and(|headers| headers[column]),
                plan,
            )?);
        }
        fragment(plan, table.into(), seam, row)?;
    }
    Ok(CommandPresentation::default())
}

#[derive(Clone, Copy)]
pub(super) enum TableColumnEdit {
    Left,
    Right,
    Delete,
}

#[derive(Clone, Copy, Default)]
struct ColumnRowEdit {
    index: Option<usize>,
    headers: [bool; 2],
}

pub(super) fn edit_table_column<V: CandidateRead>(
    view: &V,
    table: V::Id,
    column: usize,
    edit: TableColumnEdit,
    limits: crate::Limits,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    let table_node = get(view, table, plan)?;
    if kind(table_node.type_id) != "table" {
        return Err(table_command_error(
            KwdjErrorCode::CommandUnsupportedContext,
        ));
    }
    if column >= crate::MAX_TABLE_EFFECTIVE_COLUMNS as usize {
        return Err(table_command_error(KwdjErrorCode::CommandInvalidTarget));
    }
    let row_ids = table_node.children;
    let deleting = matches!(edit, TableColumnEdit::Delete);
    let seam = column + usize::from(matches!(edit, TableColumnEdit::Right));
    let neighbor_columns = [seam.checked_sub(1), Some(seam)];
    let row_count = row_ids.len().min(crate::MAX_TABLE_ROWS as usize);
    unit(plan, row_count)?;
    bytes(plan, row_count * size_of::<ColumnRowEdit>())?;
    let mut edits = vec![ColumnRowEdit::default(); row_count];
    let mut crosses_span = false;
    let geometry =
        crate::table_geometry::inspect_table(view, table_node, limits, plan.work(), |cell| {
            let origin = cell.origin;
            let start = origin.at.column;
            let end = cell.end_column;
            if deleting {
                if start <= column && column < end {
                    crosses_span |= end - start > 1;
                    edits[origin.at.row].index = Some(origin.index);
                }
            } else {
                crosses_span |= start < seam && seam < end;
                if start < seam {
                    edits[origin.at.row].index = Some(origin.index + 1);
                }
                if cell.header {
                    for (side, neighbor) in neighbor_columns.into_iter().enumerate() {
                        if neighbor.is_some_and(|column| start <= column && column < end) {
                            for row in &mut edits[origin.at.row..origin.at.row + cell.rowspan] {
                                row.headers[side] = true;
                            }
                        }
                    }
                }
            }
        })
        .map_err(|error| error.diagnostic("/command"))?;
    if column >= geometry.columns {
        return Err(table_command_error(KwdjErrorCode::CommandInvalidTarget));
    }
    if deleting && geometry.columns == 1 {
        return Err(table_command_error(
            KwdjErrorCode::CommandUnsupportedContext,
        ));
    }
    if crosses_span {
        return Err(table_command_error(KwdjErrorCode::TableNotRectangular));
    }
    if deleting {
        for (&row, edit) in row_ids.iter().zip(edits) {
            if let Some(index) = edit.index {
                let cell = get(view, row, plan)?.children[index];
                push(plan, Operation::Remove { node: cell.into() })?;
            }
        }
    } else {
        // Use the neighboring effective cell roles. A header-only outer edge
        // seeds data cells, as in the legacy table command.
        let reference = if seam > 0 && edits.iter().any(|row| !row.headers[0]) {
            Some(0)
        } else if seam < geometry.columns && (seam > 0 || edits.iter().any(|row| !row.headers[1])) {
            Some(1)
        } else {
            None
        };
        for (&row, edit) in row_ids.iter().zip(edits) {
            let cell = empty_table_cell(reference.is_some_and(|side| edit.headers[side]), plan)?;
            fragment(plan, row.into(), edit.index.unwrap_or(0), cell)?;
        }
    }
    Ok(CommandPresentation::default())
}

pub(super) fn prepare<V: CandidateRead>(
    context: Profile,
    view: &V,
    state: CommandState<'_, V::Id>,
    intent: &KwdjIntent<V::Id>,
    plan: &mut PlanBuilder<'_, V::Id>,
) -> Result<CommandPresentation, KwdjError> {
    match intent {
        KwdjIntent::Enter => enter(view, state, plan),
        KwdjIntent::ShiftEnter => {
            let selected = selection(state)?;
            let ordered = inline::ordered_range(view, selected, plan.work())?;
            let start = inline::text_point(view, ordered.start, plan.work())?;
            let end = inline::text_point(view, ordered.end, plan.work())?;
            let literal_lf = kind(get(view, start.block, plan)?.type_id) == "code_block";
            if start.block != end.block {
                return cross_break(view, ordered.start, ordered.end, literal_lf, plan);
            }
            if literal_lf {
                return inline::insert_text(view, state, "\n", plan);
            }
            let hard_break =
                empty_node("hard_break", Primitive::HardBreak, Attributes::new(), plan)?;
            let operation = push(
                plan,
                Operation::ReplaceInlineRange {
                    range: Selection {
                        anchor: map_position(selected.anchor),
                        focus: map_position(selected.focus),
                    },
                    inserted: Some(hard_break),
                },
            )?;
            let node = created(operation, &[0], plan)?;
            set_caret(
                plan,
                Position::Edge {
                    node,
                    side: Edge::After,
                },
            )?;
            Ok(CommandPresentation::default())
        }
        KwdjIntent::TransformBlock { target } => transform(context, view, state, target, plan),
        KwdjIntent::ToggleQuote => toggle_quote(view, state, plan),
        KwdjIntent::ToggleList { kind } => toggle_list(view, state, *kind, plan),
        KwdjIntent::InsertBlock { target } => insert_block(view, state, target, None, plan),
        KwdjIntent::InsertMedia { asset_id, alt } => {
            insert_media(view, state, asset_id, alt.as_deref(), None, plan)
        }
        KwdjIntent::InsertMediaWithUsage {
            asset_id,
            alt,
            usage,
        } => insert_media(view, state, asset_id, alt.as_deref(), Some(usage), plan),
        KwdjIntent::ReplaceMedia {
            node,
            current_asset_id,
            asset_id,
            alt,
        } => replace_media(
            view,
            *node,
            current_asset_id,
            asset_id,
            alt.as_deref(),
            plan,
        ),
        KwdjIntent::InsertAuthorNote => insert_author_note(view, state, plan),
        KwdjIntent::SetLiteraryKind { node } => set_literary_kind(view, *node, plan),
        KwdjIntent::WrapLiteraryBlock => wrap_literary_block(view, state, plan),
        KwdjIntent::UnwrapLiteraryBlock { node } => unwrap_literary_block(view, *node, plan),
        KwdjIntent::InsertWarning { warning_kind } => {
            insert_warning(view, state, *warning_kind, plan)
        }
        KwdjIntent::SetWarningKind { node, warning_kind } => {
            set_warning_kind(view, *node, *warning_kind, plan)
        }
        KwdjIntent::WrapWarning { warning_kind } => {
            wrap_selected_blocks(view, state, plan, |plan| warning(*warning_kind, plan))
        }
        KwdjIntent::UnwrapWarning { node } => {
            if kind(get(view, *node, plan)?.type_id) != "warning" {
                return Err(invalid());
            }
            unwrap_container(view, *node, plan)?;
            Ok(CommandPresentation::default())
        }
        KwdjIntent::InsertLabeledContainer { container_kind } => insert_labeled_container(
            view,
            state,
            *container_kind,
            crate::typing::Locale::Ru,
            plan,
        ),
        KwdjIntent::WrapLabeledContainer {
            container_kind,
            label,
        } => wrap_selected_blocks(view, state, plan, |plan| {
            labeled_container(*container_kind, label, plan)
        }),
        KwdjIntent::UnwrapLabeledContainer { node } => {
            if !matches!(
                kind(get(view, *node, plan)?.type_id),
                "spoiler" | "disclosure"
            ) {
                return Err(invalid());
            }
            unwrap_container(view, *node, plan)?;
            Ok(CommandPresentation::default())
        }
        KwdjIntent::SetContainerLabel { node, label } => {
            set_container_label(view, *node, label, plan)
        }
        KwdjIntent::AcceptSlash {
            target,
            range,
            literal,
        } => insert_block(view, state, target, Some((*range, literal)), plan),
        KwdjIntent::Move {
            node,
            parent,
            before_index,
        } => {
            let source = structural(view, *node, plan)?;
            if kind(source.type_id) == "stanza_break" {
                unit(plan, 1)?;
                if let Some(target) = view.node(*parent) {
                    bytes(plan, target.type_id.len())?;
                    if kind(target.type_id) == "verse"
                        && *before_index > 0
                        && *before_index < target.children.len()
                    {
                        // A move preserves the authored marker. Adjacency would
                        // normalize two independently authored counts into one.
                        for &neighbor in &target.children[*before_index - 1..=*before_index] {
                            if neighbor != *node
                                && kind(get(view, neighbor, plan)?.type_id) == "stanza_break"
                            {
                                return Err(lossy());
                            }
                        }
                    }
                }
            }
            push(
                plan,
                Operation::Move {
                    node: (*node).into(),
                    parent: (*parent).into(),
                    before_index: *before_index,
                },
            )?;
            Ok(CommandPresentation::default())
        }
        KwdjIntent::Duplicate {
            node,
            parent,
            index,
        } => {
            structural(view, *node, plan)?;
            push(
                plan,
                Operation::Duplicate {
                    node: (*node).into(),
                    parent: (*parent).into(),
                    index: *index,
                },
            )?;
            Ok(CommandPresentation::default())
        }
        KwdjIntent::Remove { node } => {
            remove(view, *node, RemovalCaret::Gap, plan)?;
            Ok(CommandPresentation::default())
        }
        _ => Err(refusal(KwdjErrorCode::CommandUnknown)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{IdentityResolver, IdentityResolverError, IdentityStatus};
    use editor_core::commands::{CommandPlan, validate_catalog};
    use editor_core::transaction::{WorkLimits, WorkMeter};
    use serde_json::{Value, json};
    use std::collections::BTreeMap;

    struct Identities;
    impl IdentityResolver for Identities {
        fn resolve_media(&self, _: &uuid::Uuid) -> Result<IdentityStatus, IdentityResolverError> {
            Ok(IdentityStatus::Exists)
        }
        fn resolve_reference(
            &self,
            _: &uuid::Uuid,
        ) -> Result<IdentityStatus, IdentityResolverError> {
            Ok(IdentityStatus::Exists)
        }
    }
    #[derive(Debug, Clone, PartialEq, Eq)]
    struct Record {
        node: Node,
        parent: u32,
        children: Vec<u32>,
    }
    #[derive(Debug, Clone, PartialEq, Eq)]
    struct View {
        roots: Vec<u32>,
        nodes: BTreeMap<u32, Record>,
    }
    impl CandidateRead for View {
        type Id = u32;
        fn root(&self) -> u32 {
            0
        }
        fn roots(&self) -> &[u32] {
            &self.roots
        }
        fn node(&self, id: u32) -> Option<BorrowedNode<'_, u32>> {
            self.nodes.get(&id).map(|r| BorrowedNode {
                type_id: &r.node.type_id,
                primitive: r.node.primitive,
                attributes: &r.node.attributes,
                marks: &r.node.marks,
                text: r.node.text.as_deref(),
                children: &r.children,
                parent: r.parent,
            })
        }
    }
    fn view(content: Value) -> View {
        let wire = json!({"schema":"klenwriter.document","schema_version":1,"profile":"prose","content":content});
        let document =
            crate::validate_normalized_json(&serde_json::to_vec(&wire).unwrap(), &Identities)
                .unwrap()
                .document()
                .to_core_document();
        fn add(
            mut node: Node,
            parent: u32,
            next: &mut u32,
            nodes: &mut BTreeMap<u32, Record>,
        ) -> u32 {
            let id = *next;
            *next += 1;
            let children = node
                .children
                .drain(..)
                .map(|node| add(node, id, next, nodes))
                .collect();
            nodes.insert(
                id,
                Record {
                    node,
                    parent,
                    children,
                },
            );
            id
        }
        let mut nodes = BTreeMap::new();
        let mut next = 1;
        let roots = document
            .children
            .into_iter()
            .map(|node| add(node, 0, &mut next, &mut nodes))
            .collect();
        View { roots, nodes }
    }
    fn p(text: &str) -> Value {
        if text.is_empty() {
            json!({"type":"paragraph","content":[]})
        } else {
            json!({"type":"paragraph","content":[{"type":"text","text":text}]})
        }
    }
    fn point(leaf: u32, offset: usize) -> Position<u32> {
        Position::Text {
            leaf,
            utf16: Utf16Offset::new(offset),
            affinity: Affinity::After,
        }
    }
    fn caret(position: Position<u32>) -> Selection<u32> {
        Selection {
            anchor: position,
            focus: position,
        }
    }
    fn run(
        view: &View,
        selection: Selection<u32>,
        intent: KwdjIntent<u32>,
    ) -> Result<CommandPlan<u32>, KwdjError> {
        let mut meter = WorkMeter::new(WorkLimits::default());
        let mut plan = PlanBuilder::new(&mut meter, 256);
        prepare(
            Profile::Prose,
            view,
            CommandState {
                selection: Some(&selection),
                stored_marks: None,
            },
            &intent,
            &mut plan,
        )?;
        Ok(plan.finish())
    }
    fn fragments(plan: &CommandPlan<u32>) -> Vec<&Node> {
        plan.operations
            .iter()
            .filter_map(|op| match op {
                Operation::InsertFragment { fragment, .. } => Some(&fragment.children[0]),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn enter_midparagraph_copies_only_layout_header_and_moves_known_suffix_identity_group() {
        let v = view(
            json!([{"type":"paragraph","attrs":{"align":"right","first_line_indent":true},"content":[{"type":"text","text":"a😀b","marks":[{"type":"strong"}]}]}]),
        );
        let before = v.clone();
        let plan = run(&v, caret(point(2, 1)), KwdjIntent::Enter).unwrap();
        assert_eq!(plan.operations.len(), 3);
        assert!(
            matches!(plan.operations[0],Operation::SplitText{leaf:LocalRef::Existing(2),at} if at==Utf16Offset::new(1))
        );
        let nodes = fragments(&plan);
        assert_eq!(nodes.len(), 1);
        assert_eq!(nodes[0].type_id, "org.klenwriter.kwdj/paragraph");
        assert_eq!(
            nodes[0].attributes.get("align"),
            Some(&Attribute::String("right".into()))
        );
        assert_eq!(
            nodes[0].attributes.get("first_line_indent"),
            Some(&Attribute::Boolean(true))
        );
        assert!(nodes[0].children.is_empty());
        assert!(
            matches!(&plan.operations[2],Operation::MoveInlineGroup{nodes,parent:LocalRef::Created{operation:1,path},before_index:0} if nodes==&[LocalRef::Created{operation:0,path:vec![0]}]&&path==&[0])
        );
        assert_eq!(plan.stored_marks, StoredMarksUpdate::Inherit);
        assert_eq!(v, before);
    }
    #[test]
    fn enter_empty_paragraph_uses_new_empty_gap_without_persisted_empty_text() {
        let v = view(json!([p("")]));
        let plan = run(
            &v,
            caret(Position::Child {
                parent: 1,
                index: 0,
                affinity: Affinity::After,
            }),
            KwdjIntent::Enter,
        )
        .unwrap();
        assert_eq!(plan.operations.len(), 1);
        assert!(fragments(&plan)[0].children.is_empty());
        assert!(
            matches!(&plan.selection,SelectionIntent::MapFromUserResult(Some(Selection{anchor:Position::Child{parent:LocalRef::Created{operation:0,path},index:0,..},..})) if path==&[0])
        );
    }
    #[test]
    fn selected_enter_uses_one_outer_range_deletion_instead_of_leafwise_unicode_cuts() {
        let v = view(json!([p("abcd")]));
        let plan = run(
            &v,
            Selection {
                anchor: point(2, 1),
                focus: point(2, 3),
            },
            KwdjIntent::Enter,
        )
        .unwrap();
        assert!(
            matches!(plan.operations[0],Operation::SplitText{at,..} if at==Utf16Offset::new(3))
        );
        assert!(matches!(
            plan.operations.last(),
            Some(Operation::ReplaceInlineRange { inserted: None, .. })
        ));
        assert_eq!(
            plan.operations
                .iter()
                .filter(|op| matches!(op, Operation::MoveInlineGroup { .. }))
                .count(),
            1
        );
        assert!(
            !plan
                .operations
                .iter()
                .any(|op| matches!(op, Operation::ReplaceText { .. }))
        );
    }
    #[test]
    fn heading_start_preserves_original_heading_and_inserts_only_compatible_layout_header() {
        let v = view(
            json!([{"type":"heading","attrs":{"level":2,"align":"center","first_line_indent":true},"content":[{"type":"text","text":"Title"}]}]),
        );
        let plan = run(&v, caret(point(2, 0)), KwdjIntent::Enter).unwrap();
        assert_eq!(plan.operations.len(), 1);
        assert!(matches!(
            plan.operations[0],
            Operation::InsertFragment { index: 0, .. }
        ));
        let node = fragments(&plan)[0];
        assert_eq!(kind(&node.type_id), "paragraph");
        assert!(!node.attributes.contains_key("level"));
        assert_eq!(node.attributes.len(), 2);
        assert!(
            matches!(&plan.selection,SelectionIntent::MapFromUserResult(Some(Selection{anchor:Position::Text{leaf:LocalRef::Existing(2),utf16,..},..})) if *utf16==Utf16Offset::new(0))
        );
    }
    #[test]
    fn heading_end_and_empty_heading_have_distinct_lossless_recipes() {
        let v = view(
            json!([{"type":"heading","attrs":{"level":2,"align":"center"},"content":[{"type":"text","text":"Title"}]}]),
        );
        let plan = run(&v, caret(point(2, 5)), KwdjIntent::Enter).unwrap();
        assert_eq!(kind(&fragments(&plan)[0].type_id), "paragraph");
        assert!(!fragments(&plan)[0].attributes.contains_key("level"));
        let v = view(json!([{"type":"heading","attrs":{"level":2,"align":"center"},"content":[]}]));
        let plan = run(
            &v,
            caret(Position::Child {
                parent: 1,
                index: 0,
                affinity: Affinity::After,
            }),
            KwdjIntent::Enter,
        )
        .unwrap();
        assert!(
            matches!(&plan.operations[0],Operation::SetAttribute{key,value:None,..} if key=="level")
        );
        assert!(
            matches!(&plan.operations[1],Operation::Transform{type_id,..} if type_id=="org.klenwriter.kwdj/paragraph")
        );
        assert!(fragments(&plan).is_empty());
    }
    #[test]
    fn task_split_keeps_original_checked_and_initializes_new_task_unchecked() {
        let v = view(
            json!([{"type":"task_list","content":[{"type":"task_item","attrs":{"checked":true},"content":[p("ab")]},{"type":"task_item","attrs":{"checked":false},"content":[p("next")]}]}]),
        );
        let before = v.clone();
        let plan = run(&v, caret(point(4, 1)), KwdjIntent::Enter).unwrap();
        let item = fragments(&plan)[0];
        assert_eq!(kind(&item.type_id), "task_item");
        assert_eq!(
            item.attributes.get("checked"),
            Some(&Attribute::Boolean(false))
        );
        assert_eq!(
            v.nodes[&2].node.attributes.get("checked"),
            Some(&Attribute::Boolean(true))
        );
        assert!(!plan.operations.iter().any(|op| matches!(
            op,
            Operation::SetAttribute {
                node: LocalRef::Existing(2),
                ..
            }
        )));
        assert_eq!(v, before);
    }
    #[test]
    fn nested_item_split_moves_existing_trailing_quote_and_task_subtrees_in_order() {
        let v = view(
            json!([{"type":"bullet_list","content":[{"type":"list_item","content":[
                p("ab"), {"type":"blockquote","content":[p("tail")]},
                {"type":"task_list","content":[{"type":"task_item","attrs":{"checked":true},"content":[p("done")]}]}
            ]}]}]),
        );
        let quote = v
            .nodes
            .iter()
            .find(|(_, r)| kind(&r.node.type_id) == "blockquote")
            .unwrap()
            .0;
        let tasks = v
            .nodes
            .iter()
            .find(|(_, r)| kind(&r.node.type_id) == "task_list")
            .unwrap()
            .0;
        let plan = run(&v, caret(point(4, 1)), KwdjIntent::Enter).unwrap();
        let moves: Vec<_> = plan
            .operations
            .iter()
            .filter_map(|op| match op {
                Operation::Move {
                    node: LocalRef::Existing(node),
                    before_index,
                    ..
                } => Some((*node, *before_index)),
                _ => None,
            })
            .collect();
        assert_eq!(moves, vec![(*quote, 1), (*tasks, 2)]);
        assert!(fragments(&plan)[0].children[0].children.is_empty());
    }
    #[test]
    fn ordered_middle_exit_preserves_original_trailing_number_and_overflow_is_typed() {
        let content = |start: u64| json!([{"type":"ordered_list","attrs":{"start":start},"content":[{"type":"list_item","content":[p("A")]},{"type":"list_item","content":[p("")]},{"type":"list_item","content":[p("C")]}]}]);
        let v = view(content(7));
        let empty = v
            .nodes
            .iter()
            .find(|(_, r)| kind(&r.node.type_id) == "paragraph" && r.children.is_empty())
            .unwrap()
            .0;
        let selection = caret(Position::Child {
            parent: *empty,
            index: 0,
            affinity: Affinity::After,
        });
        let plan = run(&v, selection, KwdjIntent::Enter).unwrap();
        assert_eq!(
            fragments(&plan)[0].attributes.get("start"),
            Some(&Attribute::Number(9.into()))
        );
        let v = view(content(u64::MAX));
        let before = v.clone();
        assert_eq!(
            run(&v, selection, KwdjIntent::Enter).unwrap_err().code,
            KwdjErrorCode::CommandOrderedOverflow
        );
        assert_eq!(v, before);
    }
    #[test]
    fn empty_nested_lift_places_inner_tail_before_outer_parent_tail() {
        let v = view(
            json!([{"type":"bullet_list","content":[{"type":"list_item","content":[p("Parent"),{"type":"bullet_list","content":[{"type":"list_item","content":[p("before")]},{"type":"list_item","content":[p("")]},{"type":"list_item","content":[p("after")]}]},p("Parent tail")]},{"type":"list_item","content":[p("Next")]}]}]),
        );
        let empty = *v
            .nodes
            .iter()
            .find(|(_, r)| kind(&r.node.type_id) == "paragraph" && r.children.is_empty())
            .unwrap()
            .0;
        let parent_tail = *v
            .nodes
            .iter()
            .find(|(_, r)| r.node.text.as_deref() == Some("Parent tail"))
            .map(|(_, r)| &r.parent)
            .unwrap();
        let plan = run(
            &v,
            caret(Position::Child {
                parent: empty,
                index: 0,
                affinity: Affinity::After,
            }),
            KwdjIntent::Enter,
        )
        .unwrap();
        assert_eq!(kind(&fragments(&plan)[0].type_id), "bullet_list");
        assert!(plan.operations.iter().any(|op|matches!(op,Operation::Move{node:LocalRef::Existing(node),before_index:2,..} if *node==parent_tail)));
        assert!(plan.operations.iter().any(|op| matches!(
            op,
            Operation::Move {
                parent: LocalRef::Existing(1),
                before_index: 1,
                ..
            }
        )));
    }
    #[test]
    fn slash_literal_is_checked_and_prefix_suffix_use_preserved_header_and_group_move() {
        let v = view(
            json!([{"type":"paragraph","attrs":{"align":"center","first_line_indent":true},"content":[{"type":"text","text":"pre /scene tail"}]}]),
        );
        let range = Selection {
            anchor: point(2, 4),
            focus: point(2, 10),
        };
        let plan = run(
            &v,
            caret(point(2, 10)),
            KwdjIntent::AcceptSlash {
                target: BlockTarget::SceneBreak,
                range,
                literal: "/scene".into(),
            },
        )
        .unwrap();
        assert!(
            matches!(plan.operations[0],Operation::SplitText{at,..} if at==Utf16Offset::new(10))
        );
        assert!(matches!(
            plan.operations.last(),
            Some(Operation::ReplaceInlineRange { inserted: None, .. })
        ));
        let nodes = fragments(&plan);
        assert_eq!(nodes.len(), 2);
        assert_eq!(kind(&nodes[0].type_id), "scene_break");
        assert_eq!(kind(&nodes[1].type_id), "paragraph");
        assert_eq!(nodes[1].attributes.len(), 2);
        assert!(matches!(
            plan.operations.get(plan.operations.len() - 2),
            Some(Operation::MoveInlineGroup { .. })
        ));
        assert_eq!(
            run(
                &v,
                caret(point(2, 10)),
                KwdjIntent::AcceptSlash {
                    target: BlockTarget::SceneBreak,
                    range,
                    literal: "/other".into()
                }
            )
            .unwrap_err()
            .code,
            KwdjErrorCode::CommandQueryMismatch
        );
    }
    #[test]
    fn slash_rejects_supported_targets_outside_the_exact_frozen_catalog() {
        let v = view(json!([p("/x")]));
        let range = Selection {
            anchor: point(2, 0),
            focus: point(2, 2),
        };
        for target in [
            BlockTarget::Heading { level: 1 },
            BlockTarget::OrderedList { start: 9 },
        ] {
            let mut work = WorkMeter::new(WorkLimits::default());
            let mut plan = PlanBuilder::new(&mut work, 256);
            let error = prepare(
                Profile::Prose,
                &v,
                CommandState {
                    selection: Some(&caret(point(2, 2))),
                    stored_marks: None,
                },
                &KwdjIntent::AcceptSlash {
                    target,
                    range,
                    literal: "/x".into(),
                },
                &mut plan,
            )
            .unwrap_err();
            assert_eq!(error.code, KwdjErrorCode::CommandInvalidTarget);
            assert!(plan.is_empty());
        }
    }
    #[test]
    fn selected_barrier_is_deleted_after_original_suffix_group_boundary_was_used() {
        let v = view(
            json!([{"type":"paragraph","content":[{"type":"text","text":"e"},{"type":"hard_break"},{"type":"text","text":"\u{301}","marks":[{"type":"strong"}]}]}]),
        );
        let selection = Selection {
            anchor: Position::Child {
                parent: 1,
                index: 1,
                affinity: Affinity::After,
            },
            focus: Position::Child {
                parent: 1,
                index: 2,
                affinity: Affinity::Before,
            },
        };
        for intent in [
            KwdjIntent::Enter,
            KwdjIntent::InsertBlock {
                target: BlockTarget::SceneBreak,
            },
        ] {
            let plan = run(&v, selection, intent).unwrap();
            let moved = plan
                .operations
                .iter()
                .position(|op| matches!(op, Operation::MoveInlineGroup { .. }))
                .unwrap();
            let deleted = plan
                .operations
                .iter()
                .position(|op| matches!(op, Operation::ReplaceInlineRange { inserted: None, .. }))
                .unwrap();
            assert!(moved < deleted);
        }
    }
    #[test]
    fn mixed_quote_or_list_context_is_refused_before_any_unwrap_or_conversion() {
        for (content, intent) in [
            (
                json!([{"type":"blockquote","content":[p("a")]},p("outside")]),
                KwdjIntent::ToggleQuote,
            ),
            (
                json!([{"type":"bullet_list","content":[{"type":"list_item","content":[p("a")]}]},p("outside")]),
                KwdjIntent::ToggleList {
                    kind: ListKind::Bullet,
                },
            ),
            (
                json!([{"type":"bullet_list","content":[{"type":"list_item","content":[p("a")]}]},p("outside")]),
                KwdjIntent::ToggleList {
                    kind: ListKind::Task,
                },
            ),
        ] {
            let v = view(content);
            let leaf = |value| {
                *v.nodes
                    .iter()
                    .find(|(_, node)| node.node.text.as_deref() == Some(value))
                    .unwrap()
                    .0
            };
            let selected = Selection {
                anchor: point(leaf("a"), 0),
                focus: point(leaf("outside"), 7),
            };
            let mut work = WorkMeter::new(WorkLimits::default());
            let mut plan = PlanBuilder::new(&mut work, 256);
            let error = prepare(
                Profile::Prose,
                &v,
                CommandState {
                    selection: Some(&selected),
                    stored_marks: None,
                },
                &intent,
                &mut plan,
            )
            .unwrap_err();
            assert_eq!(error.code, KwdjErrorCode::CommandUnsupportedContext);
            assert!(plan.is_empty());
        }
    }
    #[test]
    fn equivalent_zero_range_coordinates_do_not_delete_a_relocated_suffix_anchor() {
        let v = view(json!([p("ab")]));
        for (anchor, focus) in [
            (
                point(2, 0),
                Position::Child {
                    parent: 1,
                    index: 0,
                    affinity: Affinity::After,
                },
            ),
            (
                Position::Edge {
                    node: 2,
                    side: Edge::Before,
                },
                point(2, 0),
            ),
            (
                point(2, 2),
                Position::Child {
                    parent: 1,
                    index: 1,
                    affinity: Affinity::Before,
                },
            ),
        ] {
            let plan = run(&v, Selection { anchor, focus }, KwdjIntent::Enter).unwrap();
            assert!(
                !plan
                    .operations
                    .iter()
                    .any(|op| matches!(op, Operation::ReplaceInlineRange { .. }))
            );
        }
    }
    #[test]
    fn transform_preserves_link_and_layout_by_never_reconstructing_children_or_marks() {
        let v = view(
            json!([{"type":"paragraph","attrs":{"align":"right","first_line_indent":true},"content":[{"type":"text","text":"Link","marks":[{"type":"link","attrs":{"href":"https://example.org/a","title":"Title"}}]}]}]),
        );
        let plan = run(
            &v,
            caret(point(2, 2)),
            KwdjIntent::TransformBlock {
                target: BlockTarget::Heading { level: 2 },
            },
        )
        .unwrap();
        assert_eq!(plan.operations.len(), 2);
        assert!(matches!(&plan.operations[0],Operation::SetAttribute{key,..} if key=="level"));
        assert!(matches!(&plan.operations[1], Operation::Transform { .. }));
        assert_eq!(
            run(
                &v,
                caret(point(2, 2)),
                KwdjIntent::TransformBlock {
                    target: BlockTarget::CodeBlock { language: None }
                }
            )
            .unwrap_err()
            .code,
            KwdjErrorCode::CommandLossyTransform
        );
    }
    #[test]
    fn replacing_selected_prefix_with_shift_enter_inserts_break_before_surviving_suffix() {
        let v = view(json!([p("abcd")]));
        let plan = run(
            &v,
            Selection {
                anchor: point(2, 0),
                focus: point(2, 2),
            },
            KwdjIntent::ShiftEnter,
        )
        .unwrap();
        assert_eq!(plan.operations.len(), 1);
        assert!(
            matches!(&plan.operations[0],Operation::ReplaceInlineRange{inserted:Some(node),..} if node.primitive==Primitive::HardBreak && node.text.is_none())
        );
    }
    #[test]
    fn shift_enter_replaces_a_barrier_in_one_outer_proved_operation() {
        let v = view(
            json!([{"type":"paragraph","content":[{"type":"text","text":"e"},{"type":"hard_break"},{"type":"text","text":"\u{301}"}]}]),
        );
        let range = Selection {
            anchor: Position::Child {
                parent: 1,
                index: 1,
                affinity: Affinity::After,
            },
            focus: Position::Child {
                parent: 1,
                index: 2,
                affinity: Affinity::Before,
            },
        };
        let plan = run(&v, range, KwdjIntent::ShiftEnter).unwrap();
        assert_eq!(plan.operations.len(), 1);
        assert!(
            matches!(&plan.operations[0],Operation::ReplaceInlineRange{inserted:Some(node),..} if node.primitive==Primitive::HardBreak)
        );
        assert!(
            matches!(&plan.selection,SelectionIntent::MapFromUserResult(Some(Selection{anchor:Position::Edge{node:LocalRef::Created{operation:0,path},side:Edge::After},..})) if path==&[0])
        );
    }
    #[test]
    fn cross_block_shift_enter_preserves_tail_group_and_inserts_before_it() {
        let v = view(json!([p("ab"), p("cd")]));
        let plan = run(
            &v,
            Selection {
                anchor: point(2, 1),
                focus: point(4, 1),
            },
            KwdjIntent::ShiftEnter,
        )
        .unwrap();
        assert!(plan.operations.iter().any(|op|matches!(op,Operation::ReplaceInlineRange{inserted:Some(node),..} if node.primitive==Primitive::HardBreak)));
        assert!(plan.operations.iter().any(|op| matches!(
            op,
            Operation::MoveInlineGroup {
                parent: LocalRef::Existing(1),
                before_index: 2,
                ..
            }
        )));
        assert!(matches!(
            plan.operations.last(),
            Some(Operation::Remove {
                node: LocalRef::Existing(3)
            })
        ));
    }
    #[test]
    fn removing_only_root_block_prepares_valid_paragraph_before_removal() {
        let v = view(json!([p("x")]));
        let plan = run(&v, caret(point(2, 0)), KwdjIntent::Remove { node: 1 }).unwrap();
        assert!(matches!(
            plan.operations[0],
            Operation::InsertFragment {
                parent: LocalRef::Existing(0),
                index: 0,
                ..
            }
        ));
        assert!(matches!(
            plan.operations[1],
            Operation::Remove {
                node: LocalRef::Existing(1)
            }
        ));
        assert!(fragments(&plan)[0].children.is_empty());
    }
    #[test]
    fn enter_after_atomic_scene_has_a_valid_new_paragraph_target() {
        let v = view(json!([{"type":"scene_break"}]));
        let plan = run(
            &v,
            caret(Position::Edge {
                node: 1,
                side: Edge::After,
            }),
            KwdjIntent::Enter,
        )
        .unwrap();
        assert_eq!(plan.operations.len(), 1);
        assert!(matches!(
            plan.operations[0],
            Operation::InsertFragment {
                parent: LocalRef::Existing(0),
                index: 1,
                ..
            }
        ));
        assert_eq!(kind(&fragments(&plan)[0].type_id), "paragraph");
    }
    #[test]
    fn catalogue_and_future_provider_reasons_are_exact_and_finite() {
        validate_catalog(super::super::KWDJ_COMMANDS).unwrap();
        assert_eq!(super::super::KWDJ_COMMANDS.len(), 17);
        assert_eq!(
            super::super::KWDJ_COMMANDS[16].id,
            "org.klenwriter.kwdj/command/delete-selection"
        );
        assert!(
            super::super::KWDJ_SLASH_CANDIDATES
                .iter()
                .all(|entry| entry.id.starts_with("org.klenwriter.kwdj/slash/"))
        );
        let v = view(json!([p("x")]));
        for (target, code) in [
            (BlockTarget::Table, KwdjErrorCode::CommandTableUnavailable),
            (BlockTarget::Poetry, KwdjErrorCode::CommandPoetryUnavailable),
            (BlockTarget::Media, KwdjErrorCode::CommandHostRequired),
        ] {
            assert_eq!(
                run(&v, caret(point(2, 0)), KwdjIntent::InsertBlock { target })
                    .unwrap_err()
                    .code,
                code
            );
        }
    }
    #[test]
    fn block_planning_refuses_exhausted_work_before_copying_headers_or_text() {
        let v = view(json!([p("payload")]));
        let sel = caret(point(2, 0));
        let mut work = WorkMeter::new(WorkLimits { units: 0, bytes: 0 });
        let mut plan = PlanBuilder::new(&mut work, 256);
        let error = prepare(
            Profile::Prose,
            &v,
            CommandState {
                selection: Some(&sel),
                stored_marks: None,
            },
            &KwdjIntent::Enter,
            &mut plan,
        )
        .unwrap_err();
        assert_eq!(error.code, KwdjErrorCode::OperationalBudgetExceeded);
        assert!(plan.is_empty());
    }
}
