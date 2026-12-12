// SPDX-License-Identifier: MIT OR Apache-2.0
//! The original public Node::Table { content } is an exhaustive Rust DTO.
//! Keep additive wire metadata on the immutable admitted snapshot. Editable
//! trees carry the caption directly in the ordinary node attribute map.

use crate::{KwdjError, KwdjErrorCode, index_path, key_path};
use editor_core::document::{Attribute, Attributes};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TableCaption {
    pub indices: Vec<usize>,
    pub text: String,
}

fn node_path(indices: &[usize]) -> String {
    indices.iter().fold(String::new(), |p, &i| {
        index_path(&key_path(&p, "content"), i)
    })
}

impl TableCaption {
    pub fn path(&self) -> String {
        key_path(&key_path(&node_path(&self.indices), "attrs"), "caption")
    }
}

pub(crate) fn take_captions(document: &mut Value) -> Result<Vec<TableCaption>, KwdjError> {
    fn walk(
        parent: &mut Value,
        indices: &mut Vec<usize>,
        out: &mut Vec<TableCaption>,
    ) -> Result<(), KwdjError> {
        if let Some(nodes) = parent.get_mut("content").and_then(Value::as_array_mut) {
            for (index, node) in nodes.iter_mut().enumerate() {
                indices.push(index);
                if node.get("type").and_then(Value::as_str) == Some("table")
                    && let Some(attrs) = node.as_object_mut().and_then(|n| n.remove("attrs"))
                {
                    let attr_path = || key_path(&node_path(indices), "attrs");
                    let Value::Object(mut attrs) = attrs else {
                        return Err(KwdjError::new(KwdjErrorCode::InvalidStructure, attr_path()));
                    };
                    let caption = attrs.remove("caption");
                    if let Some(key) = attrs.keys().next() {
                        return Err(KwdjError::new(
                            KwdjErrorCode::UnknownAttribute,
                            key_path(&attr_path(), key),
                        ));
                    }
                    let Some(Value::String(text)) = caption else {
                        return Err(KwdjError::new(
                            KwdjErrorCode::InvalidStructure,
                            key_path(&attr_path(), "caption"),
                        ));
                    };
                    out.push(TableCaption {
                        indices: indices.clone(),
                        text,
                    });
                }
                walk(node, indices, out)?;
                indices.pop();
            }
        }
        Ok(())
    }
    let mut out = Vec::new();
    walk(document, &mut Vec::new(), &mut out)?;
    Ok(out)
}

pub(crate) fn from_attributes(attributes: &Attributes) -> Option<&str> {
    match attributes.get("caption") {
        Some(Attribute::String(caption)) => Some(caption),
        _ => None,
    }
}
