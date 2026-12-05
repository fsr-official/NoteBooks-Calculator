use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

pub const MAX_SOURCE_BYTES: usize = 65_536;
const RESERVED_ID_PREFIX: &str = "auto_";

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub phase: &'static str,
    pub severity: &'static str,
    pub code: String,
    pub message: String,
    pub line: usize,
    pub col: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GraphDocument {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<BTreeMap<String, Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settings: Option<BTreeMap<String, Value>>,
    pub expressions: Vec<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bounds: Option<Bounds>,
    #[serde(skip)]
    locations: HashMap<String, (usize, usize)>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Bounds {
    pub left: f64,
    pub right: f64,
    pub bottom: f64,
    pub top: f64,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct CompileResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<GraphDocument>,
    pub diagnostics: Vec<Diagnostic>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeGraphExpression {
    pub id: String,
    pub latex: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    pub visible: bool,
    #[serde(skip)]
    ast: super::Expr,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeGraphDocument {
    pub expressions: Vec<NativeGraphExpression>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bounds: Option<Bounds>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeCompileResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<NativeGraphDocument>,
    pub diagnostics: Vec<Diagnostic>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeSample {
    pub id: String,
    pub values: Vec<Option<f64>>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeSampleResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<NativeGraphDocument>,
    pub samples: Vec<NativeSample>,
    pub diagnostics: Vec<Diagnostic>,
}

#[derive(Clone, Debug)]
struct Attribute {
    key: String,
    value: Value,
    col: usize,
}

#[derive(Clone, Debug)]
struct PendingHeader {
    id: String,
    attrs: Vec<Attribute>,
    line: usize,
    col: usize,
}

struct ExpressionInput {
    id: String,
    latex: String,
    attrs: Vec<Attribute>,
    line: usize,
    col: usize,
}

#[derive(Clone, Debug)]
struct Preset {
    attrs: Vec<Attribute>,
    line: usize,
}

fn diagnostic(
    severity: &'static str,
    code: &str,
    message: impl Into<String>,
    line: usize,
    col: usize,
    id: Option<&str>,
    field: Option<&str>,
) -> Diagnostic {
    Diagnostic {
        phase: "compile",
        severity,
        code: code.to_string(),
        message: message.into(),
        line,
        col,
        id: id.map(str::to_string),
        field: field.map(str::to_string),
    }
}

fn split_top_level(source: &str, separator: char) -> Option<Vec<&str>> {
    let mut parts = Vec::new();
    let mut start = 0;
    let mut stack = Vec::new();
    let mut quoted = false;
    let mut escaped = false;

    for (index, character) in source.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        if quoted && character == '\\' {
            escaped = true;
            continue;
        }
        if character == '"' {
            quoted = !quoted;
            continue;
        }
        if quoted {
            continue;
        }
        match character {
            '(' => stack.push(')'),
            '[' => stack.push(']'),
            '{' => stack.push('}'),
            ')' | ']' | '}' => {
                if stack.pop() != Some(character) {
                    return None;
                }
            }
            _ if character == separator && stack.is_empty() => {
                parts.push(source[start..index].trim());
                start = index + character.len_utf8();
            }
            _ => {}
        }
    }
    if quoted || !stack.is_empty() {
        return None;
    }
    parts.push(source[start..].trim());
    Some(parts)
}

fn split_directive_args(source: &str) -> Option<Vec<(usize, &str)>> {
    let mut parts = Vec::new();
    let mut start = None;
    let mut stack = Vec::new();
    let mut quoted = false;
    let mut escaped = false;

    for (index, character) in source.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        if quoted && character == '\\' {
            escaped = true;
            continue;
        }
        if character == '"' {
            quoted = !quoted;
            start.get_or_insert(index);
            continue;
        }
        if quoted {
            continue;
        }
        match character {
            '(' => {
                stack.push(')');
                start.get_or_insert(index);
            }
            '[' => {
                stack.push(']');
                start.get_or_insert(index);
            }
            '{' => {
                stack.push('}');
                start.get_or_insert(index);
            }
            ')' | ']' | '}' => {
                if stack.pop() != Some(character) {
                    return None;
                }
            }
            value if value.is_whitespace() && stack.is_empty() => {
                if let Some(begin) = start.take() {
                    parts.push((begin, source[begin..index].trim()));
                }
            }
            _ => {
                start.get_or_insert(index);
            }
        }
    }
    if quoted || !stack.is_empty() {
        return None;
    }
    if let Some(begin) = start {
        parts.push((begin, source[begin..].trim()));
    }
    Some(parts)
}

fn unquote(source: &str) -> Option<String> {
    if !source.starts_with('"') {
        return Some(source.to_string());
    }
    if !source.ends_with('"') || source.len() < 2 {
        return None;
    }
    Some(
        source[1..source.len() - 1]
            .replace("\\\"", "\"")
            .replace("\\\\", "\\"),
    )
}

fn parse_attributes(
    source: &str,
    line: usize,
    col: usize,
    diagnostics: &mut Vec<Diagnostic>,
) -> Vec<Attribute> {
    if source.trim().is_empty() {
        return Vec::new();
    }
    let Some(chunks) = split_top_level(source, ',') else {
        diagnostics.push(diagnostic(
            "error",
            "E_ATTR_SYNTAX",
            "Unbalanced quotes or brackets in attributes.",
            line,
            col,
            None,
            None,
        ));
        return Vec::new();
    };

    let mut attrs = Vec::new();
    let mut offset = 0;
    for chunk in chunks {
        let chunk_col = col + source[offset..].find(chunk).unwrap_or(0);
        offset = (chunk_col - col) + chunk.len();
        if chunk.is_empty() {
            diagnostics.push(diagnostic(
                "error",
                "E_ATTR_SYNTAX",
                "Empty attribute.",
                line,
                chunk_col,
                None,
                None,
            ));
            continue;
        }
        let Some(parts) = split_top_level(chunk, '=') else {
            diagnostics.push(diagnostic(
                "error",
                "E_ATTR_SYNTAX",
                "Unbalanced attribute value.",
                line,
                chunk_col,
                None,
                None,
            ));
            continue;
        };
        let key = parts[0].trim();
        if key.is_empty()
            || !key.chars().enumerate().all(|(index, ch)| {
                if index == 0 {
                    ch.is_ascii_alphabetic()
                } else {
                    ch.is_ascii_alphanumeric()
                }
            })
        {
            diagnostics.push(diagnostic(
                "error",
                "E_ATTR_SYNTAX",
                format!("Invalid attribute name '{key}'."),
                line,
                chunk_col,
                None,
                None,
            ));
            continue;
        }
        let allowed = [
            "hidden",
            "color",
            "slider",
            "domain",
            "dragMode",
            "showLabel",
            "label",
            "labelSize",
            "labelOrientation",
            "lineStyle",
            "lineWidth",
            "lineOpacity",
            "pointStyle",
            "pointSize",
            "pointOpacity",
            "fill",
            "fillOpacity",
            "parametricDomain",
            "polarDomain",
            "secret",
            "folder",
            "use",
            "inv",
            "colour",
        ];
        if !allowed.contains(&key) {
            diagnostics.push(diagnostic(
                "error",
                "E_UNKNOWN_ATTR",
                format!("Unknown attribute '{key}'."),
                line,
                chunk_col,
                None,
                Some(key),
            ));
            continue;
        }
        if parts.len() > 2 || (parts.len() == 2 && parts[1].is_empty()) {
            diagnostics.push(diagnostic(
                "error",
                "E_ATTR_SYNTAX",
                format!("Attribute '{key}' needs one non-empty value."),
                line,
                chunk_col,
                None,
                Some(key),
            ));
            continue;
        }
        let value = if parts.len() == 1 {
            Value::Bool(true)
        } else if let Some(value) = unquote(parts[1]) {
            Value::String(value)
        } else {
            diagnostics.push(diagnostic(
                "error",
                "E_ATTR_SYNTAX",
                format!("Malformed quoted value for '{key}'."),
                line,
                chunk_col,
                None,
                Some(key),
            ));
            continue;
        };
        attrs.push(Attribute {
            key: key.to_string(),
            value,
            col: chunk_col,
        });
    }
    attrs
}

fn parse_directive_attributes(
    source: &str,
    line: usize,
    col: usize,
    diagnostics: &mut Vec<Diagnostic>,
) -> Vec<Attribute> {
    let Some(chunks) = split_directive_args(source) else {
        diagnostics.push(diagnostic(
            "error",
            "E_DIRECTIVE_SYNTAX",
            "Unbalanced quotes or brackets in directive arguments.",
            line,
            col,
            None,
            None,
        ));
        return Vec::new();
    };
    chunks
        .into_iter()
        .filter_map(|(offset, chunk)| {
            if let Some((key, raw_value)) = chunk.split_once('=') {
                if key.is_empty() || raw_value.is_empty() {
                    diagnostics.push(diagnostic(
                        "error",
                        "E_DIRECTIVE_SYNTAX",
                        format!("Malformed directive argument '{chunk}'."),
                        line,
                        col + offset,
                        None,
                        None,
                    ));
                    return None;
                }
                match unquote(raw_value) {
                    Some(value) => Some(Attribute {
                        key: key.to_string(),
                        value: Value::String(value),
                        col: col + offset,
                    }),
                    None => {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DIRECTIVE_SYNTAX",
                            format!("Malformed quoted value in '{chunk}'."),
                            line,
                            col + offset,
                            None,
                            None,
                        ));
                        None
                    }
                }
            } else {
                Some(Attribute {
                    key: chunk.to_string(),
                    value: Value::Bool(true),
                    col: col + offset,
                })
            }
        })
        .collect()
}

fn strip_comment(source: &str) -> &str {
    let mut quoted = false;
    let mut escaped = false;
    let bytes = source.as_bytes();
    for index in 0..bytes.len().saturating_sub(1) {
        let current = bytes[index] as char;
        if escaped {
            escaped = false;
            continue;
        }
        if quoted && current == '\\' {
            escaped = true;
            continue;
        }
        if current == '"' {
            quoted = !quoted;
            continue;
        }
        if !quoted && bytes[index] == b'/' && bytes[index + 1] == b'/' {
            let preceded_by_space = index > 0 && (bytes[index - 1] as char).is_whitespace();
            if preceded_by_space {
                return source[..index].trim_end();
            }
        }
    }
    source
}

fn find_header_colon(source: &str) -> Option<usize> {
    let mut quoted = false;
    let mut escaped = false;
    let mut depth = 0usize;
    for (index, character) in source.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        if quoted && character == '\\' {
            escaped = true;
            continue;
        }
        if character == '"' {
            quoted = !quoted;
        } else if !quoted {
            match character {
                '[' | '(' | '{' => depth += 1,
                ']' | ')' | '}' => depth = depth.saturating_sub(1),
                ':' if depth == 0 => return Some(index),
                _ => {}
            }
        }
    }
    None
}

fn parse_header(
    source: &str,
    line: usize,
    diagnostics: &mut Vec<Diagnostic>,
) -> Option<(String, Vec<Attribute>, String)> {
    let Some(colon) = find_header_colon(source) else {
        diagnostics.push(diagnostic(
            "error",
            "E_HEADER_SYNTAX",
            "Expected '@id [attributes]: LaTeX'.",
            line,
            1,
            None,
            None,
        ));
        return None;
    };
    let head = source[1..colon].trim();
    let body = source[colon + 1..].trim();
    let (id, attrs) = if let Some(bracket) = head.find('[') {
        if !head.ends_with(']') {
            diagnostics.push(diagnostic(
                "error",
                "E_HEADER_SYNTAX",
                "Expected closing ']' in expression attributes.",
                line,
                bracket + 2,
                None,
                None,
            ));
            return None;
        }
        let id = head[..bracket].trim();
        let attrs = parse_attributes(
            &head[bracket + 1..head.len() - 1],
            line,
            bracket + 2,
            diagnostics,
        );
        (id, attrs)
    } else {
        (head, Vec::new())
    };
    if !valid_id(id) || id.starts_with(RESERVED_ID_PREFIX) {
        diagnostics.push(diagnostic(
            "error",
            "E_BAD_ID",
            format!("Invalid or reserved expression id '{id}'."),
            line,
            2,
            Some(id),
            None,
        ));
    }
    Some((id.to_string(), attrs, body.to_string()))
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
}

fn parse_tuple(value: &str) -> Option<Vec<String>> {
    let inner = value.strip_prefix('(')?.strip_suffix(')')?;
    let parts = split_top_level(inner, ',')?;
    if parts.is_empty() || parts.iter().any(|part| part.is_empty()) {
        return None;
    }
    Some(parts.into_iter().map(str::to_string).collect())
}

fn bool_value(value: &Value) -> Option<bool> {
    match value {
        Value::Bool(value) => Some(*value),
        Value::String(value) if value == "true" => Some(true),
        Value::String(value) if value == "false" => Some(false),
        _ => None,
    }
}

fn string_value(value: &Value) -> Option<&str> {
    value.as_str()
}

fn set_expression_attribute(
    target: &mut Map<String, Value>,
    attr: &Attribute,
    line: usize,
    id: &str,
    diagnostics: &mut Vec<Diagnostic>,
) {
    let key = match attr.key.as_str() {
        "colour" => "color",
        "drag" => "dragMode",
        "inv" => "hidden",
        value => value,
    };
    let error = |diagnostics: &mut Vec<Diagnostic>, code: &str, message: String| {
        diagnostics.push(diagnostic(
            "error",
            code,
            message,
            line,
            attr.col,
            Some(id),
            Some(key),
        ));
    };
    let value = &attr.value;
    if key == "use" {
        return;
    }
    if key == "folder" {
        error(
            diagnostics,
            "E_UNSUPPORTED_DIRECTIVE",
            "'folder=' is not supported by the documented setExpressions API.".to_string(),
        );
        return;
    }
    if ["hidden", "secret", "showLabel"].contains(&key) {
        if let Some(value) = bool_value(value) {
            target.insert(key.to_string(), Value::Bool(value));
        } else {
            error(
                diagnostics,
                "E_BAD_VALUE",
                format!("'{key}' must be true or false."),
            );
        }
        return;
    }
    if key == "color" {
        let Some(color) = string_value(value) else {
            error(
                diagnostics,
                "E_BAD_ENUM",
                "'color' needs a color name or #rrggbb value.".to_string(),
            );
            return;
        };
        if color == "inv" {
            target.insert("hidden".to_string(), Value::Bool(true));
            target.remove("color");
        } else {
            let color = match color.to_ascii_lowercase().as_str() {
                "red" => "#c74440",
                "blue" => "#2d70b3",
                "green" => "#388c46",
                "purple" => "#6042a6",
                "orange" => "#fa7e19",
                "black" => "#000000",
                _ => color,
            };
            if color.len() != 7
                || !color.starts_with('#')
                || !color[1..].chars().all(|ch| ch.is_ascii_hexdigit())
            {
                error(
                    diagnostics,
                    "E_BAD_ENUM",
                    format!("Unknown or malformed color '{}'.", value),
                );
            } else {
                target.insert(
                    "color".to_string(),
                    Value::String(color.to_ascii_lowercase()),
                );
            }
        }
        return;
    }
    if key == "slider" || key == "parametricDomain" || key == "polarDomain" {
        let Some(raw) = string_value(value) else {
            error(
                diagnostics,
                "E_BAD_VALUE",
                format!("'{key}' requires a tuple."),
            );
            return;
        };
        let Some(values) = parse_tuple(raw) else {
            error(
                diagnostics,
                "E_BAD_VALUE",
                format!("'{key}' must be a tuple."),
            );
            return;
        };
        if (key == "slider" && !(2..=3).contains(&values.len()))
            || (key != "slider" && values.len() != 2)
        {
            error(
                diagnostics,
                "E_BAD_VALUE",
                format!("'{key}' has an invalid number of values."),
            );
            return;
        }
        let value = if key == "slider" {
            let mut bounds = Map::new();
            bounds.insert("min".to_string(), json!(values[0]));
            bounds.insert("max".to_string(), json!(values[1]));
            if let Some(step) = values.get(2) {
                bounds.insert("step".to_string(), json!(step));
            }
            Value::Object(bounds)
        } else {
            json!({ "min": values[0], "max": values[1] })
        };
        let output_key = if key == "slider" { "sliderBounds" } else { key };
        target.insert(output_key.to_string(), value);
        return;
    }
    if key == "domain" {
        error(
            diagnostics,
            "E_UNKNOWN_ATTR",
            "Use parametricDomain or polarDomain; there is no generic domain field.".to_string(),
        );
        return;
    }
    let enum_map: Option<&[(&str, &str)]> = match key {
        "lineStyle" => Some(&[
            ("solid", "SOLID"),
            ("dashed", "DASHED"),
            ("dotted", "DOTTED"),
        ]),
        "pointStyle" => Some(&[
            ("point", "POINT"),
            ("open", "OPEN"),
            ("cross", "CROSS"),
            ("square", "SQUARE"),
            ("plus", "PLUS"),
            ("triangle", "TRIANGLE"),
            ("diamond", "DIAMOND"),
            ("star", "STAR"),
        ]),
        "dragMode" => Some(&[
            ("auto", "AUTO"),
            ("none", "NONE"),
            ("x", "X"),
            ("y", "Y"),
            ("xy", "XY"),
        ]),
        "labelOrientation" => Some(&[
            ("default", "DEFAULT"),
            ("above", "ABOVE"),
            ("below", "BELOW"),
            ("left", "LEFT"),
            ("right", "RIGHT"),
        ]),
        _ => None,
    };
    if let Some(values) = enum_map {
        let raw = string_value(value).unwrap_or_default().to_ascii_lowercase();
        if let Some((_, mapped)) = values.iter().find(|(name, _)| *name == raw) {
            target.insert(key.to_string(), Value::String((*mapped).to_string()));
        } else {
            error(
                diagnostics,
                "E_BAD_ENUM",
                format!("Invalid value for '{key}'."),
            );
        }
        return;
    }
    if [
        "lineWidth",
        "pointSize",
        "lineOpacity",
        "pointOpacity",
        "fillOpacity",
    ]
    .contains(&key)
    {
        let parsed = string_value(value).and_then(|value| value.parse::<f64>().ok());
        let valid = parsed.filter(|number| {
            number.is_finite()
                && if ["lineOpacity", "pointOpacity", "fillOpacity"].contains(&key) {
                    (0.0..=1.0).contains(number)
                } else {
                    *number > 0.0
                }
        });
        if let Some(number) = valid.and_then(serde_json::Number::from_f64) {
            target.insert(key.to_string(), Value::Number(number));
        } else {
            error(
                diagnostics,
                "E_BAD_RANGE",
                format!("'{key}' has an invalid numeric value."),
            );
        }
        return;
    }
    if key == "fill" {
        if let Some(value) = bool_value(value) {
            target.insert(key.to_string(), Value::Bool(value));
        } else {
            error(
                diagnostics,
                "E_BAD_VALUE",
                "'fill' must be true or false.".to_string(),
            );
        }
        return;
    }
    if ["label", "labelSize"].contains(&key) {
        if value.is_string() {
            target.insert(key.to_string(), value.clone());
        } else {
            error(
                diagnostics,
                "E_BAD_VALUE",
                format!("'{key}' requires a value."),
            );
        }
        return;
    }
    error(
        diagnostics,
        "E_UNKNOWN_ATTR",
        format!("Unknown attribute '{key}'."),
    );
}

fn apply_expression_attributes(
    attrs: &[Attribute],
    id: &str,
    line: usize,
    presets: &HashMap<String, Preset>,
    diagnostics: &mut Vec<Diagnostic>,
) -> Map<String, Value> {
    let mut target = Map::new();
    let uses = attrs
        .iter()
        .filter(|attr| attr.key == "use")
        .collect::<Vec<_>>();
    if uses.len() > 1 {
        diagnostics.push(diagnostic(
            "error",
            "E_DUP_ATTR",
            "Only one preset may be used on an expression.",
            line,
            uses[1].col,
            Some(id),
            Some("use"),
        ));
    }
    if let Some(use_attr) = uses.first() {
        if let Some(name) = string_value(&use_attr.value) {
            if let Some(preset) = presets.get(name) {
                for attr in &preset.attrs {
                    set_expression_attribute(&mut target, attr, line, id, diagnostics);
                }
            } else {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NO_PRESET",
                    format!("Unknown preset '{name}'."),
                    line,
                    use_attr.col,
                    Some(id),
                    Some("use"),
                ));
            }
        } else {
            diagnostics.push(diagnostic(
                "error",
                "E_BAD_VALUE",
                "Preset name must be a string.",
                line,
                use_attr.col,
                Some(id),
                Some("use"),
            ));
        }
    }
    let mut seen = HashSet::new();
    let mut colors = 0;
    for attr in attrs {
        if attr.key == "use" {
            continue;
        }
        let canonical = match attr.key.as_str() {
            "colour" => "color",
            "drag" => "dragMode",
            "inv" => "hidden",
            value => value,
        };
        if canonical == "color" {
            colors += 1;
            if colors > 1 {
                diagnostics.push(diagnostic(
                    "error",
                    "E_DUP_COLOR",
                    "Specify color or colour only once.",
                    line,
                    attr.col,
                    Some(id),
                    Some("color"),
                ));
            }
        }
        if !seen.insert(canonical.to_string()) {
            diagnostics.push(diagnostic(
                "error",
                "E_DUP_ATTR",
                format!("Attribute '{canonical}' is specified more than once."),
                line,
                attr.col,
                Some(id),
                Some(canonical),
            ));
        }
        set_expression_attribute(&mut target, attr, line, id, diagnostics);
    }
    if target.get("showLabel") == Some(&Value::Bool(true)) && !target.contains_key("label") {
        target.insert("label".to_string(), Value::String(id.to_string()));
    }
    target
}

fn parse_view(rest: &str, line: usize, diagnostics: &mut Vec<Diagnostic>) -> Option<Bounds> {
    let attrs = parse_directive_attributes(rest, line, 1, diagnostics);
    let mut values = HashMap::new();
    for attr in attrs {
        if !["x", "y"].contains(&attr.key.as_str()) || values.contains_key(&attr.key) {
            diagnostics.push(diagnostic(
                "error",
                "E_VIEW_SYNTAX",
                "Use '%view x=(left,right) y=(bottom,top)'.",
                line,
                attr.col,
                None,
                Some("bounds"),
            ));
            continue;
        }
        let Some(tuple) = string_value(&attr.value).and_then(parse_tuple) else {
            diagnostics.push(diagnostic(
                "error",
                "E_VIEW_RANGE",
                format!("Invalid {}-axis bounds.", attr.key),
                line,
                attr.col,
                None,
                Some("bounds"),
            ));
            continue;
        };
        if tuple.len() != 2 {
            diagnostics.push(diagnostic(
                "error",
                "E_VIEW_RANGE",
                format!("Invalid {}-axis bounds.", attr.key),
                line,
                attr.col,
                None,
                Some("bounds"),
            ));
            continue;
        }
        let pair = (tuple[0].parse::<f64>(), tuple[1].parse::<f64>());
        if let (Ok(first), Ok(second)) = pair {
            if first.is_finite() && second.is_finite() {
                values.insert(attr.key, (first, second));
                continue;
            }
        }
        diagnostics.push(diagnostic(
            "error",
            "E_VIEW_RANGE",
            format!("Invalid {}-axis bounds.", attr.key),
            line,
            attr.col,
            None,
            Some("bounds"),
        ));
    }
    let (Some((left, right)), Some((bottom, top))) = (values.get("x"), values.get("y")) else {
        diagnostics.push(diagnostic(
            "error",
            "E_VIEW_SYNTAX",
            "Use '%view x=(left,right) y=(bottom,top)'.",
            line,
            1,
            None,
            Some("bounds"),
        ));
        return None;
    };
    if left >= right || bottom >= top {
        diagnostics.push(diagnostic(
            "error",
            "E_VIEW_RANGE",
            "View bounds must have left < right and bottom < top.",
            line,
            1,
            None,
            Some("bounds"),
        ));
        return None;
    }
    Some(Bounds {
        left: *left,
        right: *right,
        bottom: *bottom,
        top: *top,
    })
}

fn parse_graph_attributes(
    attrs: &[Attribute],
    line: usize,
    kind: &str,
    diagnostics: &mut Vec<Diagnostic>,
) -> BTreeMap<String, Value> {
    let option_keys = [
        "lockViewport",
        "expressionsCollapsed",
        "keypad",
        "graphpaper",
        "expressions",
        "settingsMenu",
        "zoomButtons",
        "border",
        "pointsOfInterest",
        "expressionsTopbar",
        "singleVariableSolutions",
        "images",
        "folders",
        "administerSecretFolders",
        "authorFeatures",
    ];
    let setting_keys = [
        "xAxisArrowMode",
        "yAxisArrowMode",
        "xAxisLabel",
        "yAxisLabel",
        "degreeMode",
    ];
    let allowed: &[&str] = if kind == "options" {
        &option_keys
    } else {
        &setting_keys
    };
    let mut target = BTreeMap::new();
    let mut seen = HashSet::new();
    for attr in attrs {
        if !allowed.contains(&attr.key.as_str()) {
            diagnostics.push(diagnostic(
                "error",
                "E_UNKNOWN_ATTR",
                format!("Unknown {kind} key '{}'.", attr.key),
                line,
                attr.col,
                None,
                Some(&attr.key),
            ));
            continue;
        }
        if !seen.insert(attr.key.clone()) {
            diagnostics.push(diagnostic(
                "error",
                "E_DUP_ATTR",
                format!("Duplicate {kind} key '{}'.", attr.key),
                line,
                attr.col,
                None,
                Some(&attr.key),
            ));
            continue;
        }
        if kind == "options" || attr.key == "degreeMode" {
            if let Some(value) = bool_value(&attr.value) {
                target.insert(attr.key.clone(), Value::Bool(value));
            } else {
                diagnostics.push(diagnostic(
                    "error",
                    "E_BAD_VALUE",
                    format!("'{}' must be true or false.", attr.key),
                    line,
                    attr.col,
                    None,
                    Some(&attr.key),
                ));
            }
        } else if attr.key.ends_with("ArrowMode") {
            let value = string_value(&attr.value)
                .unwrap_or_default()
                .to_ascii_lowercase();
            let mapped = match value.as_str() {
                "none" => "NONE",
                "positive" => "POSITIVE",
                "both" => "BOTH",
                _ => "",
            };
            if mapped.is_empty() {
                diagnostics.push(diagnostic(
                    "error",
                    "E_BAD_ENUM",
                    format!("Invalid value for '{}'.", attr.key),
                    line,
                    attr.col,
                    None,
                    Some(&attr.key),
                ));
            } else {
                target.insert(attr.key.clone(), Value::String(mapped.to_string()));
            }
        } else if let Some(value) = string_value(&attr.value) {
            target.insert(attr.key.clone(), Value::String(value.to_string()));
        } else {
            diagnostics.push(diagnostic(
                "error",
                "E_BAD_VALUE",
                format!("'{}' requires a string.", attr.key),
                line,
                attr.col,
                None,
                Some(&attr.key),
            ));
        }
    }
    target
}

fn split_expression_header(
    source: &str,
    line: usize,
    diagnostics: &mut Vec<Diagnostic>,
) -> Option<(String, Vec<Attribute>, String)> {
    if source.starts_with('@') {
        return parse_header(source, line, diagnostics);
    }
    None
}

pub fn compile_desmos_dsl(source: &str) -> CompileResult {
    let mut diagnostics = Vec::new();
    if source.len() > MAX_SOURCE_BYTES {
        diagnostics.push(diagnostic(
            "error",
            "E_SOURCE_TOO_LARGE",
            "DSL source exceeds the size limit.",
            1,
            1,
            None,
            None,
        ));
        return CompileResult {
            ok: false,
            output: None,
            diagnostics,
        };
    }

    let normalized = source.replace("\r\n", "\n").replace('\r', "\n");
    let lines = normalized.lines().collect::<Vec<_>>();
    let mut output = GraphDocument::default();
    let mut ids = HashMap::<String, usize>::new();
    let mut presets = HashMap::<String, Preset>::new();
    let mut auto_id = 0usize;
    let mut pending = None::<PendingHeader>;
    let mut active_table = None::<usize>;
    let mut index = 0usize;

    while index < lines.len() {
        let source_line = lines[index];
        let line_number = index + 1;
        let trimmed = source_line.trim();

        if let Some(table_index) = active_table {
            let cleaned = strip_comment(source_line);
            let column_line = cleaned.trim();
            if column_line.is_empty() || column_line.starts_with("//") {
                index += 1;
                continue;
            }
            if source_line.starts_with(char::is_whitespace) && column_line.starts_with("col ") {
                let attrs = parse_directive_attributes(
                    &column_line[4..],
                    line_number,
                    source_line.find("col").unwrap_or(0) + 5,
                    &mut diagnostics,
                );
                let mut column = Map::new();
                let mut latex = None::<String>;
                let mut seen = HashSet::new();
                for attr in attrs {
                    if ![
                        "latex",
                        "values",
                        "color",
                        "colour",
                        "hidden",
                        "points",
                        "lines",
                        "lineStyle",
                        "lineWidth",
                        "lineOpacity",
                        "pointStyle",
                        "pointSize",
                        "pointOpacity",
                        "drag",
                        "dragMode",
                    ]
                    .contains(&attr.key.as_str())
                    {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_UNKNOWN_ATTR",
                            format!("Unknown table column key '{}'.", attr.key),
                            line_number,
                            attr.col,
                            None,
                            Some(&attr.key),
                        ));
                        continue;
                    }
                    let key = match attr.key.as_str() {
                        "colour" => "color",
                        "drag" => "dragMode",
                        value => value,
                    };
                    if !seen.insert(key.to_string()) {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DUP_ATTR",
                            format!("Duplicate table column key '{key}'."),
                            line_number,
                            attr.col,
                            None,
                            Some(key),
                        ));
                        continue;
                    }
                    if key == "latex" {
                        latex = string_value(&attr.value).map(str::to_string);
                    } else if key == "values" {
                        if let Some(values) = string_value(&attr.value).and_then(parse_tuple) {
                            column.insert("values".to_string(), json!(values));
                        } else {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_BAD_VALUE",
                                "'values' must be a non-empty tuple.",
                                line_number,
                                attr.col,
                                None,
                                Some("values"),
                            ));
                        }
                    } else if key == "points" || key == "lines" {
                        if let Some(value) = bool_value(&attr.value) {
                            column.insert(key.to_string(), Value::Bool(value));
                        } else {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_BAD_VALUE",
                                format!("'{key}' must be true or false."),
                                line_number,
                                attr.col,
                                None,
                                Some(key),
                            ));
                        }
                    } else {
                        set_expression_attribute(
                            &mut column,
                            &attr,
                            line_number,
                            "",
                            &mut diagnostics,
                        );
                    }
                }
                if let Some(latex) = latex {
                    column.insert("latex".to_string(), json!(latex));
                    if let Some(columns) = output.expressions[table_index]
                        .get_mut("columns")
                        .and_then(Value::as_array_mut)
                    {
                        columns.push(Value::Object(column));
                    }
                } else {
                    diagnostics.push(diagnostic(
                        "error",
                        "E_TABLE_SYNTAX",
                        "Each table column requires latex=.",
                        line_number,
                        1,
                        None,
                        Some("latex"),
                    ));
                }
                index += 1;
                continue;
            }
            active_table = None;
            continue;
        }

        if trimmed.is_empty() || trimmed.starts_with("//") {
            index += 1;
            continue;
        }
        if trimmed.starts_with("expressions:")
            || trimmed.starts_with("type:")
            || trimmed.starts_with('{')
            || trimmed.starts_with('}')
            || trimmed.starts_with(']')
        {
            diagnostics.push(diagnostic(
                "error",
                "E_LEGACY_JSON",
                "This block uses Desmos API JSON/state syntax. Use the Desmos DSL instead.",
                line_number,
                source_line
                    .find(|ch: char| !ch.is_whitespace())
                    .unwrap_or(0)
                    + 1,
                None,
                None,
            ));
            index += 1;
            continue;
        }

        if let Some(header) = pending.take() {
            if trimmed.starts_with('%') || trimmed.starts_with('@') {
                diagnostics.push(diagnostic(
                    "error",
                    "E_HEADER_LATEX",
                    format!("Expression '{}' is missing its LaTeX body.", header.id),
                    header.line,
                    header.col,
                    Some(&header.id),
                    None,
                ));
            } else {
                add_expression(
                    &mut output,
                    &mut ids,
                    &presets,
                    ExpressionInput {
                        id: header.id,
                        latex: strip_comment(source_line).trim().to_string(),
                        attrs: header.attrs,
                        line: header.line,
                        col: header.col,
                    },
                    &mut diagnostics,
                );
                index += 1;
                continue;
            }
        }

        let line_text = strip_comment(source_line).trim();
        if line_text.starts_with('@') {
            if let Some((id, attrs, latex)) =
                split_expression_header(line_text, line_number, &mut diagnostics)
            {
                let col = source_line.find('@').unwrap_or(0) + 1;
                if latex.is_empty() {
                    pending = Some(PendingHeader {
                        id,
                        attrs,
                        line: line_number,
                        col,
                    });
                } else {
                    add_expression(
                        &mut output,
                        &mut ids,
                        &presets,
                        ExpressionInput {
                            id,
                            latex,
                            attrs,
                            line: line_number,
                            col,
                        },
                        &mut diagnostics,
                    );
                }
            }
            index += 1;
            continue;
        }
        if let Some(directive_line) = line_text.strip_prefix('%') {
            let Some((name, rest)) = directive_line.split_once(char::is_whitespace) else {
                diagnostics.push(diagnostic(
                    "error",
                    "E_DIRECTIVE_SYNTAX",
                    "Malformed directive.",
                    line_number,
                    1,
                    None,
                    None,
                ));
                index += 1;
                continue;
            };
            let rest = rest.trim();
            match name {
                "view" => {
                    if output.bounds.is_some() {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DUP_ATTR",
                            "Only one '%view' directive is allowed.",
                            line_number,
                            1,
                            None,
                            Some("bounds"),
                        ));
                    } else {
                        output.bounds = parse_view(rest, line_number, &mut diagnostics);
                    }
                }
                "options" | "settings" => {
                    let attrs = parse_directive_attributes(
                        rest,
                        line_number,
                        line_text.find(rest).unwrap_or(0) + 1,
                        &mut diagnostics,
                    );
                    let values =
                        parse_graph_attributes(&attrs, line_number, name, &mut diagnostics);
                    let target = if name == "options" {
                        &mut output.options
                    } else {
                        &mut output.settings
                    };
                    if target.is_some() {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DUP_ATTR",
                            format!("Only one '%{name}' directive is allowed."),
                            line_number,
                            1,
                            None,
                            None,
                        ));
                    } else {
                        *target = Some(values);
                    }
                }
                "preset" => {
                    let Some((preset_name, rest)) = rest.split_once(char::is_whitespace) else {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DIRECTIVE_SYNTAX",
                            "Use '%preset name key=value ...'.",
                            line_number,
                            1,
                            None,
                            None,
                        ));
                        index += 1;
                        continue;
                    };
                    if preset_name.is_empty()
                        || !preset_name
                            .chars()
                            .next()
                            .is_some_and(|ch| ch.is_ascii_alphabetic())
                        || !preset_name
                            .chars()
                            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
                    {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DIRECTIVE_SYNTAX",
                            "Invalid preset name.",
                            line_number,
                            1,
                            None,
                            None,
                        ));
                    } else {
                        let attrs = parse_directive_attributes(
                            rest.trim(),
                            line_number,
                            line_text.find(rest).unwrap_or(0) + 1,
                            &mut diagnostics,
                        );
                        if presets.contains_key(preset_name) {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_DUP_ATTR",
                                format!("Duplicate preset '{preset_name}'."),
                                line_number,
                                1,
                                None,
                                Some(preset_name),
                            ));
                        } else {
                            presets.insert(
                                preset_name.to_string(),
                                Preset {
                                    attrs,
                                    line: line_number,
                                },
                            );
                        }
                    }
                }
                "note" => {
                    if let Some((id, text)) = rest.split_once(':') {
                        let id = id.trim();
                        if !valid_id(id) || id.starts_with(RESERVED_ID_PREFIX) {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_BAD_ID",
                                format!("Invalid or reserved note id '{id}'."),
                                line_number,
                                1,
                                Some(id),
                                None,
                            ));
                        } else if assign_id(id, line_number, 1, &mut ids, &mut diagnostics) {
                            output
                                .expressions
                                .push(json!({ "id": id, "type": "text", "text": text.trim() }));
                            output.locations.insert(id.to_string(), (line_number, 1));
                        }
                    } else {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DIRECTIVE_SYNTAX",
                            "Use '%note id: plain text'.",
                            line_number,
                            1,
                            None,
                            None,
                        ));
                    }
                }
                "table" => {
                    let id = rest.trim();
                    if !valid_id(id) || id.starts_with(RESERVED_ID_PREFIX) {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_BAD_ID",
                            format!("Invalid or reserved table id '{id}'."),
                            line_number,
                            1,
                            Some(id),
                            None,
                        ));
                    } else if assign_id(id, line_number, 1, &mut ids, &mut diagnostics) {
                        output
                            .expressions
                            .push(json!({ "id": id, "type": "table", "columns": [] }));
                        output.locations.insert(id.to_string(), (line_number, 1));
                        active_table = Some(output.expressions.len() - 1);
                    }
                }
                "folder" => diagnostics.push(diagnostic(
                    "error",
                    "E_UNSUPPORTED_DIRECTIVE",
                    "'%folder' is not supported by the documented setExpressions API.",
                    line_number,
                    1,
                    None,
                    None,
                )),
                _ => diagnostics.push(diagnostic(
                    "error",
                    "E_UNSUPPORTED_DIRECTIVE",
                    format!("Unknown directive '%{name}'."),
                    line_number,
                    1,
                    None,
                    None,
                )),
            }
            index += 1;
            continue;
        }

        auto_id += 1;
        let id = format!("auto_{auto_id}");
        add_expression(
            &mut output,
            &mut ids,
            &presets,
            ExpressionInput {
                id,
                latex: line_text.to_string(),
                attrs: Vec::new(),
                line: line_number,
                col: 1,
            },
            &mut diagnostics,
        );
        index += 1;
    }

    if let Some(header) = pending {
        diagnostics.push(diagnostic(
            "error",
            "E_HEADER_LATEX",
            format!("Expression '{}' is missing its LaTeX body.", header.id),
            header.line,
            header.col,
            Some(&header.id),
            None,
        ));
    }
    for (name, preset) in &presets {
        let mut ignored = Vec::new();
        let attrs = preset.attrs.clone();
        let _ =
            apply_expression_attributes(&attrs, name, preset.line, &HashMap::new(), &mut ignored);
        diagnostics.extend(ignored);
    }

    let ok = !diagnostics.iter().any(|entry| entry.severity == "error");
    CompileResult {
        ok,
        output: ok.then_some(output),
        diagnostics,
    }
}

pub fn compile_native_desmos_dsl(source: &str) -> NativeCompileResult {
    let parsed = compile_desmos_dsl(source);
    let Some(document) = parsed.output else {
        return NativeCompileResult {
            ok: false,
            output: None,
            diagnostics: parsed.diagnostics,
        };
    };

    let mut diagnostics = parsed.diagnostics;
    let mut expressions = Vec::new();
    for expression in &document.expressions {
        let Some(id) = expression.get("id").and_then(Value::as_str) else {
            continue;
        };
        let (line, col) = document.locations.get(id).copied().unwrap_or((1, 1));
        if expression.get("type").is_some() {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_UNSUPPORTED",
                "The native renderer currently supports explicit function expressions only.",
                line,
                col,
                Some(id),
                None,
            ));
            continue;
        }
        let Some(latex) = expression.get("latex").and_then(Value::as_str) else {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_UNSUPPORTED",
                "Expression is missing its LaTeX source.",
                line,
                col,
                Some(id),
                None,
            ));
            continue;
        };
        let ast = match super::compile(latex) {
            Ok(ast) => ast,
            Err(_) => {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_EXPRESSION",
                    "This expression is not supported by the native Rust evaluator yet.",
                    line,
                    col,
                    Some(id),
                    Some("latex"),
                ));
                continue;
            }
        };

        for field in expression.as_object().into_iter().flat_map(Map::keys) {
            if !["id", "latex", "color", "hidden"].contains(&field.as_str()) {
                diagnostics.push(diagnostic(
                    "warning",
                    "W_NATIVE_STYLE_UNSUPPORTED",
                    format!("The native renderer does not apply the '{field}' attribute yet."),
                    line,
                    col,
                    Some(id),
                    Some(field),
                ));
            }
        }
        expressions.push(NativeGraphExpression {
            id: id.to_string(),
            latex: latex.to_string(),
            color: expression
                .get("color")
                .and_then(Value::as_str)
                .map(str::to_string),
            visible: expression.get("hidden") != Some(&Value::Bool(true)),
            ast,
        });
    }

    if let Some(settings) = &document.settings {
        if !settings.is_empty() {
            diagnostics.push(diagnostic(
                "warning",
                "W_NATIVE_SETTINGS_UNSUPPORTED",
                "The native renderer does not apply Desmos graph settings yet.",
                1,
                1,
                None,
                None,
            ));
        }
    }
    if document
        .options
        .as_ref()
        .is_some_and(|options| !options.is_empty())
    {
        diagnostics.push(diagnostic(
            "warning",
            "W_NATIVE_OPTIONS_UNSUPPORTED",
            "The native renderer does not apply Desmos calculator options.",
            1,
            1,
            None,
            None,
        ));
    }

    let ok = !diagnostics.iter().any(|entry| entry.severity == "error");
    NativeCompileResult {
        ok,
        output: ok.then_some(NativeGraphDocument {
            expressions,
            bounds: document.bounds,
        }),
        diagnostics,
    }
}

pub fn sample_native_desmos_dsl(
    source: &str,
    x_min: f64,
    x_max: f64,
    sample_count: usize,
) -> NativeSampleResult {
    if !x_min.is_finite()
        || !x_max.is_finite()
        || x_min >= x_max
        || !(2..=super::MAX_SAMPLES).contains(&sample_count)
    {
        return NativeSampleResult {
            ok: false,
            output: None,
            samples: Vec::new(),
            diagnostics: vec![diagnostic(
                "error",
                "E_SAMPLE_RANGE",
                "The graph range or sample count is invalid.",
                1,
                1,
                None,
                None,
            )],
        };
    }

    let compiled = compile_native_desmos_dsl(source);
    let Some(document) = compiled.output else {
        return NativeSampleResult {
            ok: false,
            output: None,
            samples: Vec::new(),
            diagnostics: compiled.diagnostics,
        };
    };
    let (x_min, x_max) = document
        .bounds
        .as_ref()
        .map_or((x_min, x_max), |bounds| (bounds.left, bounds.right));
    let step = (x_max - x_min) / (sample_count - 1) as f64;
    let samples = document
        .expressions
        .iter()
        .map(|expression| NativeSample {
            id: expression.id.clone(),
            values: (0..sample_count)
                .map(|index| {
                    let value = expression.ast.evaluate(x_min + index as f64 * step);
                    value.is_finite().then_some(value)
                })
                .collect(),
        })
        .collect();
    NativeSampleResult {
        ok: true,
        output: Some(document),
        samples,
        diagnostics: compiled.diagnostics,
    }
}

fn assign_id(
    id: &str,
    line: usize,
    col: usize,
    ids: &mut HashMap<String, usize>,
    diagnostics: &mut Vec<Diagnostic>,
) -> bool {
    if let Some(first_line) = ids.get(id) {
        diagnostics.push(diagnostic(
            "error",
            "E_DUP_ID",
            format!("Duplicate id '{id}' (first declared on line {first_line})."),
            line,
            col,
            Some(id),
            None,
        ));
        false
    } else {
        ids.insert(id.to_string(), line);
        true
    }
}

fn add_expression(
    output: &mut GraphDocument,
    ids: &mut HashMap<String, usize>,
    presets: &HashMap<String, Preset>,
    input: ExpressionInput,
    diagnostics: &mut Vec<Diagnostic>,
) {
    if !assign_id(&input.id, input.line, input.col, ids, diagnostics) {
        return;
    }
    output
        .locations
        .insert(input.id.clone(), (input.line, input.col));
    let mut expression = Map::new();
    expression.insert("id".to_string(), json!(&input.id));
    expression.insert("latex".to_string(), json!(&input.latex));
    expression.extend(apply_expression_attributes(
        &input.attrs,
        &input.id,
        input.line,
        presets,
        diagnostics,
    ));
    output.expressions.push(Value::Object(expression));
}

#[cfg(test)]
mod tests {
    use super::{compile_desmos_dsl, sample_native_desmos_dsl};
    use serde_json::json;

    #[test]
    fn compiles_expression_headers_attributes_and_plain_latex() {
        let result = compile_desmos_dsl(
            r#"@t [slider=(0,2\pi), color=inv]: t=1
@f [color=blue, lineStyle=dashed, lineWidth=3, showLabel]: f\left(x\right)=\sin(x)
@P [color=#ff0000, pointStyle=diamond, label="Peak", labelOrientation=above]: P=(1,1)
y=0"#,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(
            result.output.unwrap().expressions,
            vec![
                json!({ "id": "t", "latex": "t=1", "hidden": true, "sliderBounds": { "min": "0", "max": "2\\pi" } }),
                json!({ "id": "f", "latex": r"f\left(x\right)=\sin(x)", "color": "#2d70b3", "lineStyle": "DASHED", "lineWidth": 3.0, "showLabel": true, "label": "f" }),
                json!({ "id": "P", "latex": "P=(1,1)", "color": "#ff0000", "pointStyle": "DIAMOND", "label": "Peak", "labelOrientation": "ABOVE" }),
                json!({ "id": "auto_1", "latex": "y=0" }),
            ]
        );
    }

    #[test]
    fn compiles_presets_tables_notes_graph_settings_and_view() {
        let result = compile_desmos_dsl(
            r#"%options lockViewport keypad=false
%settings xAxisArrowMode=both xAxisLabel="time axis" degreeMode=true
%view x=(-2,12) y=(-3,8)
%preset curve color=green lineWidth=2
  // explicit table columns follow
@curve [use=curve, lineStyle=dotted]: y=x^2
%note explanation: Table values are measured in metres.
%table samples
  col latex=x values=(1,2,3) points lines
  col latex=y values=(1,4,9) color=red
@after_table: y=x"#,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        let output = result.output.unwrap();
        assert_eq!(
            output.options,
            Some(
                [
                    ("lockViewport".to_string(), json!(true)),
                    ("keypad".to_string(), json!(false))
                ]
                .into()
            )
        );
        assert_eq!(
            output.settings,
            Some(
                [
                    ("xAxisArrowMode".to_string(), json!("BOTH")),
                    ("xAxisLabel".to_string(), json!("time axis")),
                    ("degreeMode".to_string(), json!(true)),
                ]
                .into()
            )
        );
        assert_eq!(
            output.bounds,
            Some(super::Bounds {
                left: -2.0,
                right: 12.0,
                bottom: -3.0,
                top: 8.0
            })
        );
        assert_eq!(
            output.expressions,
            vec![
                json!({ "id": "curve", "latex": "y=x^2", "color": "#388c46", "lineWidth": 2.0, "lineStyle": "DOTTED" }),
                json!({ "id": "explanation", "type": "text", "text": "Table values are measured in metres." }),
                json!({ "id": "samples", "type": "table", "columns": [
                    { "latex": "x", "values": ["1","2","3"], "points": true, "lines": true },
                    { "latex": "y", "values": ["1","4","9"], "color": "#c74440" }
                ]}),
                json!({ "id": "after_table", "latex": "y=x" }),
            ]
        );
    }

    #[test]
    fn reports_compiler_diagnostics_and_does_not_return_partial_output() {
        let result = compile_desmos_dsl(
            "@same [lineOpacity=2]: y=x\n@same [cdf=(0,1)]: y=x\n%folder parameters [title=\"Parameters\"]",
        );

        assert!(!result.ok);
        assert!(result.output.is_none());
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_BAD_RANGE" && entry.line == 1));
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_UNKNOWN_ATTR" && entry.line == 2));
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_DUP_ID" && entry.line == 2));
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_UNSUPPORTED_DIRECTIVE" && entry.line == 3));
    }

    #[test]
    fn rejects_invalid_bounds_legacy_json_and_invalid_preset_attributes() {
        let result = compile_desmos_dsl(
            "%view x=(4,1) y=(0,2)\n@x [color=not-a-color, madeUp=true]: x=1\n@x: x=2\nexpressions: [\n  { id: \"curve\" }\n%preset broken unknownField=1\ny=x",
        );

        assert!(!result.ok);
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_VIEW_RANGE"));
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_BAD_ENUM"));
        assert!(result.diagnostics.iter().any(
            |entry| entry.code == "E_UNKNOWN_ATTR" && entry.field.as_deref() == Some("madeUp")
        ));
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_DUP_ID"));
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_LEGACY_JSON"));
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_UNKNOWN_ATTR"
                && entry.field.as_deref() == Some("unknownField")));
    }

    #[test]
    fn preserves_colons_and_comment_markers_inside_latex_and_labels() {
        let result = compile_desmos_dsl(r#"@f [label="x: y"]: y=x // external comment"#);
        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(
            result.output.unwrap().expressions[0],
            json!({ "id": "f", "latex": "y=x", "label": "x: y" })
        );
    }

    #[test]
    fn compiles_dsl_expressions_through_the_native_rust_evaluator() {
        let result = sample_native_desmos_dsl(
            "@parabola [color=red]: y=x^2\n@hidden [hidden]: y=sin(x)",
            -1.0,
            1.0,
            3,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(
            result
                .samples
                .iter()
                .find(|sample| sample.id == "parabola")
                .unwrap()
                .values,
            vec![Some(1.0), Some(0.0), Some(1.0)]
        );
        assert_eq!(
            result
                .output
                .as_ref()
                .unwrap()
                .expressions
                .iter()
                .find(|expression| expression.id == "hidden")
                .unwrap()
                .visible,
            false
        );
    }

    #[test]
    fn refuses_dsl_items_not_supported_by_the_native_renderer() {
        let result =
            sample_native_desmos_dsl("%table values\n  col latex=x values=(1,2)\n", -1.0, 1.0, 3);
        assert!(!result.ok);
        assert!(result.diagnostics.iter().any(|entry| {
            entry.code == "E_NATIVE_UNSUPPORTED" && entry.id.as_deref() == Some("values")
        }));
    }
}
