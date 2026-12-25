use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

pub const MAX_SOURCE_BYTES: usize = 65_536;
const RESERVED_ID_PREFIX: &str = "auto_";
const MAX_NATIVE_TABLE_ROWS: usize = 4_096;
const MAX_NATIVE_SEQUENCE_POINTS: usize = 4_096;

/// Loop-unrolled batch sampling for explicit functions.
/// Processes 4 samples per iteration to reduce loop overhead.
fn sample_explicit_batch_unrolled<F>(
    range_min: f64,
    range_max: f64,
    sample_count: usize,
    log_scale: bool,
    mut eval_fn: F,
) -> Vec<Option<f64>>
where
    F: FnMut(f64) -> Option<f64>,
{
    let mut results = Vec::with_capacity(sample_count);
    if sample_count <= 4 {
        for index in 0..sample_count {
            let input = super::sample_coordinate(range_min, range_max, index as f64 / (sample_count - 1) as f64, log_scale);
            results.push(eval_fn(input));
        }
        return results;
    }

    let step = 1.0 / (sample_count - 1) as f64;
    let mut index = 0;

    // Process 4 at a time
    while index + 3 < sample_count {
        let t0 = index as f64 * step;
        let t1 = (index + 1) as f64 * step;
        let t2 = (index + 2) as f64 * step;
        let t3 = (index + 3) as f64 * step;

        let x0 = super::sample_coordinate(range_min, range_max, t0, log_scale);
        let x1 = super::sample_coordinate(range_min, range_max, t1, log_scale);
        let x2 = super::sample_coordinate(range_min, range_max, t2, log_scale);
        let x3 = super::sample_coordinate(range_min, range_max, t3, log_scale);

        results.push(eval_fn(x0));
        results.push(eval_fn(x1));
        results.push(eval_fn(x2));
        results.push(eval_fn(x3));

        index += 4;
    }

    // Remainder
    while index < sample_count {
        let input = super::sample_coordinate(range_min, range_max, index as f64 * step, log_scale);
        results.push(eval_fn(input));
        index += 1;
    }

    results
}

/// Loop-unrolled batch sampling for parametric/polar curves.
fn sample_curve_batch_unrolled<F>(
    domain_min: f64,
    domain_max: f64,
    sample_count: usize,
    mut eval_fn: F,
) -> Vec<Option<NativePoint>>
where
    F: FnMut(f64) -> Option<NativePoint>,
{
    let mut results = Vec::with_capacity(sample_count);
    if sample_count <= 4 {
        let step = (domain_max - domain_min) / (sample_count - 1) as f64;
        for index in 0..sample_count {
            let parameter = domain_min + index as f64 * step;
            results.push(eval_fn(parameter));
        }
        return results;
    }

    let step = (domain_max - domain_min) / (sample_count - 1) as f64;
    let mut index = 0;

    while index + 3 < sample_count {
        let p0 = domain_min + index as f64 * step;
        let p1 = domain_min + (index + 1) as f64 * step;
        let p2 = domain_min + (index + 2) as f64 * step;
        let p3 = domain_min + (index + 3) as f64 * step;

        results.push(eval_fn(p0));
        results.push(eval_fn(p1));
        results.push(eval_fn(p2));
        results.push(eval_fn(p3));

        index += 4;
    }

    while index < sample_count {
        let parameter = domain_min + index as f64 * step;
        results.push(eval_fn(parameter));
        index += 1;
    }

    results
}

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
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub statistical_series: Vec<NativeStatisticalSeries>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub field_series: Vec<NativeFieldSeries>,
    #[serde(skip)]
    locations: HashMap<String, (usize, usize)>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Bounds {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub right: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bottom: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub top: Option<f64>,
    #[serde(rename = "zMin", skip_serializing_if = "Option::is_none")]
    pub z_min: Option<f64>,
    #[serde(rename = "zMax", skip_serializing_if = "Option::is_none")]
    pub z_max: Option<f64>,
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
    pub curve_kind: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub domain: Option<NativeCurveDomain>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x_domain: Option<NativeCurveDomain>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y_domain: Option<NativeCurveDomain>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub z_domain: Option<NativeCurveDomain>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plane: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub independent_variable: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub variable_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub initial_value: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slider_bounds: Option<NativeSliderBounds>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point: Option<NativePoint>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point3: Option<NativePoint3>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vector: Option<NativePoint>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vector3: Option<NativeVector3>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transformed_vector: Option<NativePoint>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub table_columns: Option<Vec<NativeTableColumn>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub table_series: Option<Vec<NativeTableSeries>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_label: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label_scale: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label_orientation: Option<String>,
    pub visible: bool,
    #[serde(skip)]
    ast: Option<super::Expr>,
    #[serde(skip)]
    parametric_ast: Option<(super::Expr, super::Expr)>,
    #[serde(skip)]
    polar_ast: Option<super::Expr>,
    #[serde(skip)]
    vector_ast: Option<(super::Expr, super::Expr)>,
    #[serde(skip)]
    matrix_ast: Option<[super::Expr; 4]>,
    #[serde(skip)]
    surface_ast: Option<super::Expr>,
    #[serde(skip)]
    implicit_ast: Option<super::Expr>,
    #[serde(skip)]
    region_ast: Option<NativeInequality>,
    #[serde(skip)]
    domain_restrictions: Vec<NativeDomainRestriction>,
    #[serde(skip)]
    point3_ast: Option<[super::Expr; 3]>,
    #[serde(skip)]
    vector3_ast: Option<([super::Expr; 3], [super::Expr; 3])>,
    #[serde(skip)]
    line: usize,
    #[serde(skip)]
    col: usize,
}

#[derive(Clone, Copy, Debug)]
enum NativeComparison {
    Equal,
    NotEqual,
    Less,
    LessEqual,
    Greater,
    GreaterEqual,
}

#[derive(Clone, Debug)]
struct NativeDomainRestriction {
    axis: Option<&'static str>,
    comparison: NativeComparison,
    bound: super::Expr,
    condition_rhs: Option<super::Expr>,
}

#[derive(Clone, Debug)]
struct NativeSequence {
    index: String,
    x: super::Expr,
    y: super::Expr,
    start: super::Expr,
    end: super::Expr,
}

#[derive(Clone, Debug)]
struct NativeInequality {
    lower: Option<super::Expr>,
    upper: Option<super::Expr>,
    lower_inclusive: Option<bool>,
    upper_inclusive: Option<bool>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeSliderBounds {
    pub min: f64,
    pub max: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub step: Option<f64>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct NativePoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct NativePoint3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct NativeVector3 {
    pub from: NativePoint3,
    pub to: NativePoint3,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativeCurveDomain {
    pub min: f64,
    pub max: f64,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativeTableColumn {
    pub latex: String,
    pub values: Vec<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    pub visible: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub points: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lines: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x_error: Option<Vec<f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y_error: Option<Vec<f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plot_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub step_where: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bins: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub levels: Option<usize>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativeTableSeries {
    pub x_label: String,
    pub y_label: String,
    pub points: Vec<NativePoint>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    pub visible: bool,
    pub show_points: bool,
    pub show_lines: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x_errors: Option<Vec<f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y_errors: Option<Vec<f64>>,
    pub plot_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub step_where: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativeStatisticalSeries {
    pub plot_type: String,       // HISTOGRAM | BOX | VIOLIN | ECDF
    pub source_id: String,       // id of the %table expression
    pub x_label: String,
    pub y_label: String,
    pub points: Vec<NativePoint>,
    pub weights: Option<Vec<f64>>,
    pub bins: Option<usize>,
    pub visible: bool,
    pub color: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NativeFieldSeries {
    pub plot_type: String,       // CONTOUR | STREAM | QUIVER
    pub source_id: String,       // id of the %table expression
    pub samples: Vec<NativeFieldSample>,
    pub levels: Option<usize>,
    pub visible: bool,
    pub color: Option<String>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct NativeFieldSample {
    pub x: f64,
    pub y: f64,
    pub value: Option<f64>,
    pub u: Option<f64>,
    pub v: Option<f64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeGraphDocument {
    pub expressions: Vec<NativeGraphExpression>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settings: Option<NativeGraphSettings>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<NativeGraphOptions>,
    pub bounds: Option<Bounds>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub statistical_series: Vec<NativeStatisticalSeries>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub field_series: Vec<NativeFieldSeries>,
    #[serde(skip)]
    point_asts: HashMap<String, (super::Expr, super::Expr)>,
    #[serde(skip)]
    sequence_asts: HashMap<String, NativeSequence>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeGraphSettings {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x_axis_arrow_mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y_axis_arrow_mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x_axis_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub y_axis_label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub degree_mode: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub theme: Option<String>,
}

/// Desmos calculator UI flags recognised by the native renderer. Keys that map
/// onto native UI are applied below; anything else stays unsupported and is
/// reported through `W_NATIVE_OPTIONS_UNSUPPORTED`.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeGraphOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keypad: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zoom_buttons: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub graphpaper: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expressions: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settings_menu: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub border: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lock_viewport: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub points_of_interest: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub single_variable_solutions: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expressions_collapsed: Option<bool>,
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
    pub independent_variable: &'static str,
    pub values: Vec<Option<f64>>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativePathSample {
    pub id: String,
    pub kind: &'static str,
    pub points: Vec<Option<NativePoint>>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeRegionSample {
    pub id: String,
    pub x_values: Vec<f64>,
    pub lower_values: Vec<Option<f64>>,
    pub upper_values: Vec<Option<f64>>,
    pub lower_boundary: bool,
    pub upper_boundary: bool,
    pub lower_inclusive: bool,
    pub upper_inclusive: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeSurfaceSample {
    pub id: String,
    pub x_values: Vec<f64>,
    pub y_values: Vec<f64>,
    pub z_values: Vec<Option<f64>>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeSampleResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output: Option<NativeGraphDocument>,
    pub samples: Vec<NativeSample>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub paths: Vec<NativePathSample>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub surfaces: Vec<NativeSurfaceSample>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub regions: Vec<NativeRegionSample>,
    pub diagnostics: Vec<Diagnostic>,
}

pub struct NativeSampleOptions<'a> {
    pub variable_overrides: &'a HashMap<String, f64>,
    pub use_document_bounds: bool,
    pub is_3d: bool,
    pub plane: &'a str,
    pub x_log_scale: bool,
    pub y_log_scale: bool,
    pub z_log_scale: bool,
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
            "vector",
            "complex",
            "matrix",
            "fill",
            "fillOpacity",
            "parametricDomain",
            "polarDomain",
            "xDomain",
            "yDomain",
            "zDomain",
            "plane",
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

fn parse_native_variable_definition(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: Option<&HashMap<String, (String, super::Expr)>>,
) -> Option<(String, super::Expr)> {
    let normalized_source = source.replace(r"\ ", " ");
    let source = normalized_source.as_str();
    let (name, value) = source.split_once('=')?;
    let name = parse_native_variable_name(name.trim())?;
    if matches!(name.as_str(), "x" | "y") {
        return None;
    }
    let mut expression =
        super::compile_with_native_symbols(value.trim(), function_names, variable_names).ok()?;
    if let Some(function_definitions) = function_definitions {
        expression = expression
            .expand_user_functions(function_definitions, &mut Vec::new(), 0)
            .ok()?;
    }
    let variable_usage = expression.variable_usage();
    if (name.starts_with("y_") && variable_usage.0) || (name.starts_with("x_") && variable_usage.1)
    {
        return None;
    }
    Some((name, expression))
}

fn parse_native_vector_definition_source(source: &str) -> Option<(String, &str)> {
    let (name, value) = source.split_once('=')?;
    let name = parse_native_variable_name(name.trim())?;
    if matches!(name.as_str(), "x" | "y") {
        return None;
    }
    Some((name, value.trim()))
}

fn native_coordinate_pair_indices(source: &str) -> Option<(usize, usize)> {
    let mut depth = 0usize;
    let mut open = None;
    for (index, character) in source.char_indices() {
        match character {
            '(' => {
                if depth == 0 {
                    open = Some(index);
                }
                depth += 1;
            }
            ')' => {
                depth = depth.checked_sub(1)?;
                if depth == 0 {
                    let start = open?;
                    if split_top_level(&source[start + 1..index], ',')?.len() == 2 {
                        return Some((start, index));
                    }
                }
            }
            _ => {}
        }
    }
    None
}

fn contains_native_vector_reference(source: &str, name: &str) -> bool {
    source.match_indices(name).any(|(start, _)| {
        let end = start + name.len();
        let previous_is_identifier = start > 0
            && source.as_bytes()[start - 1].is_ascii_alphanumeric()
            || start > 0 && source.as_bytes()[start - 1] == b'_';
        let next_is_identifier = end < source.len()
            && (source.as_bytes()[end].is_ascii_alphanumeric() || source.as_bytes()[end] == b'_');
        let is_component = source[end..].starts_with(".x") || source[end..].starts_with(".y");
        !previous_is_identifier && !next_is_identifier && !is_component
    })
}

fn native_binary(op: super::BinaryOp, left: super::Expr, right: super::Expr) -> super::Expr {
    super::Expr::Binary {
        op,
        left: Box::new(left),
        right: Box::new(right),
    }
}

fn compile_native_vector_scalar(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
) -> Option<super::Expr> {
    super::compile_with_native_symbols(source.trim(), function_names, variable_names)
        .ok()?
        .expand_user_functions(function_definitions, &mut Vec::new(), 0)
        .ok()
}

fn normalize_native_vector_source(source: &str) -> String {
    let source = source
        .replace(r"\left", "")
        .replace(r"\right", "")
        .replace(r"\ ", "")
        .replace(r"\cdot", "*");
    let bytes = source.as_bytes();
    let mut normalized = String::with_capacity(source.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index..].starts_with(b"_{") {
            normalized.push('_');
            index += 2;
            while index < bytes.len() && bytes[index] != b'}' {
                normalized.push(bytes[index] as char);
                index += 1;
            }
            if index < bytes.len() {
                index += 1;
            }
        } else {
            let Some(character) = source[index..].chars().next() else {
                return normalized;
            };
            normalized.push(character);
            index += character.len_utf8();
        }
    }
    normalized
}

fn extract_native_braced_argument(source: &str) -> Option<(&str, &str)> {
    let inner = source.strip_prefix('{')?;
    let mut depth = 1usize;
    for (index, character) in inner.char_indices() {
        match character {
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    return Some((&inner[..index], &inner[index + 1..]));
                }
            }
            _ => {}
        }
    }
    None
}

fn parse_native_vector_source(
    source: &str,
    vector_sources: &HashMap<String, String>,
    vector_names: &HashSet<String>,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
    stack: &mut Vec<String>,
) -> Option<(super::Expr, super::Expr)> {
    let normalized = normalize_native_vector_source(source);
    let source = normalized.trim();
    if source.is_empty() {
        return None;
    }

    if let Some(arguments) = source.strip_prefix(r"\frac") {
        let (numerator, remainder) = extract_native_braced_argument(arguments)?;
        let (denominator, remainder) = extract_native_braced_argument(remainder)?;
        if remainder.trim().is_empty() {
            let (x, y) = parse_native_vector_source(
                numerator,
                vector_sources,
                vector_names,
                function_names,
                variable_names,
                function_definitions,
                stack,
            )?;
            let scalar = compile_native_vector_scalar(
                denominator,
                function_names,
                variable_names,
                function_definitions,
            )?;
            return Some((
                native_binary(super::BinaryOp::Divide, x, scalar.clone()),
                native_binary(super::BinaryOp::Divide, y, scalar),
            ));
        }
    }

    for (separator, operation) in [
        ('+', super::BinaryOp::Add),
        ('-', super::BinaryOp::Subtract),
    ] {
        let parts = split_top_level(source, separator)?;
        if parts.len() > 1 && parts.iter().all(|part| !part.is_empty()) {
            let mut result = parse_native_vector_source(
                parts[0],
                vector_sources,
                vector_names,
                function_names,
                variable_names,
                function_definitions,
                stack,
            )?;
            for part in &parts[1..] {
                let right = parse_native_vector_source(
                    part,
                    vector_sources,
                    vector_names,
                    function_names,
                    variable_names,
                    function_definitions,
                    stack,
                )?;
                result = (
                    native_binary(operation, result.0, right.0),
                    native_binary(operation, result.1, right.1),
                );
            }
            return Some(result);
        }
    }

    let division = split_top_level(source, '/')?;
    if division.len() == 2 {
        let (x, y) = parse_native_vector_source(
            division[0],
            vector_sources,
            vector_names,
            function_names,
            variable_names,
            function_definitions,
            stack,
        )?;
        let scalar = compile_native_vector_scalar(
            division[1],
            function_names,
            variable_names,
            function_definitions,
        )?;
        return Some((
            native_binary(super::BinaryOp::Divide, x, scalar.clone()),
            native_binary(super::BinaryOp::Divide, y, scalar),
        ));
    }

    if let Some((open, close)) = native_coordinate_pair_indices(source) {
        if source[close + 1..].trim().is_empty() {
            let coordinates = split_top_level(&source[open + 1..close], ',')?;
            let scalar = compile_native_vector_scalar(
                &source[..open],
                function_names,
                variable_names,
                function_definitions,
            )?;
            let x = compile_native_vector_scalar(
                coordinates[0],
                function_names,
                variable_names,
                function_definitions,
            )?;
            let y = compile_native_vector_scalar(
                coordinates[1],
                function_names,
                variable_names,
                function_definitions,
            )?;
            return Some((
                native_binary(super::BinaryOp::Multiply, scalar.clone(), x),
                native_binary(super::BinaryOp::Multiply, scalar, y),
            ));
        }
    }

    let referenced_vectors = vector_names
        .iter()
        .filter_map(|name| {
            let (start, _) = source.match_indices(name).find(|(start, _)| {
                contains_native_vector_reference(&source[*start..], name)
                    && source[..*start].as_bytes().last().is_none_or(|character| {
                        !character.is_ascii_alphanumeric() && *character != b'_'
                    })
            })?;
            Some((name, start))
        })
        .collect::<Vec<_>>();
    if referenced_vectors.len() != 1 {
        return None;
    }
    let (name, start) = referenced_vectors[0];
    let end = start + name.len();
    if stack.contains(name) {
        return None;
    }
    let mut scalar_prefix_end = start;
    let mut scalar_suffix_start = end;
    if source[..start].ends_with('(') && source[end..].starts_with(')') {
        scalar_prefix_end -= 1;
        scalar_suffix_start += 1;
    }
    let scalar_source = format!(
        "{}{}",
        &source[..scalar_prefix_end],
        &source[scalar_suffix_start..]
    );
    let (vector_x, vector_y) = {
        let body = vector_sources.get(name)?;
        stack.push(name.clone());
        let vector = parse_native_vector_source(
            body,
            vector_sources,
            vector_names,
            function_names,
            variable_names,
            function_definitions,
            stack,
        );
        stack.pop();
        vector?
    };
    let scalar = if scalar_source.trim().is_empty() {
        super::Expr::Number(1.0)
    } else {
        compile_native_vector_scalar(
            &scalar_source,
            function_names,
            variable_names,
            function_definitions,
        )?
    };
    Some((
        native_binary(super::BinaryOp::Multiply, scalar.clone(), vector_x),
        native_binary(super::BinaryOp::Multiply, scalar, vector_y),
    ))
}

fn parse_native_implicit(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
) -> Option<super::Expr> {
    let (left, right) = source.split_once('=')?;
    if right.contains('=') || matches!(left.trim(), "x" | "y") {
        return None;
    }

    let compile_side = |side: &str| {
        super::compile_with_native_symbols(side, function_names, variable_names)
            .ok()?
            .expand_user_functions(function_definitions, &mut Vec::new(), 0)
            .ok()
    };
    let left = compile_side(left)?;
    let right = compile_side(right)?;
    let left_usage = left.variable_usage();
    let right_usage = right.variable_usage();
    if !(left_usage.0 || right_usage.0) || !(left_usage.1 || right_usage.1) {
        return None;
    }

    Some(super::Expr::Binary {
        op: super::BinaryOp::Subtract,
        left: Box::new(left),
        right: Box::new(right),
    })
}

fn parse_native_function_definition(source: &str) -> Option<(String, String, &str)> {
    let (left, body) = source.split_once('=')?;
    let left = left.replace(r"\left", "").replace(r"\right", "");
    let (name, parameter) = left.trim().split_once('(')?;
    let parameter = parameter.strip_suffix(')')?.trim();
    let name = parse_native_variable_name(name.trim())?;
    let parameter = parse_native_variable_name(parameter.strip_prefix('\\').unwrap_or(parameter))?;
    Some((name, parameter, body.trim()))
}

fn parse_native_variable_name(source: &str) -> Option<String> {
    let source = source.strip_prefix('\\').unwrap_or(source);
    let (base, subscript) = if let Some((base, subscript)) = source.split_once("_{") {
        let subscript = subscript.strip_suffix('}')?;
        if subscript.is_empty() || subscript.contains(['{', '}']) {
            return None;
        }
        (base, Some(subscript))
    } else {
        (source, None)
    };
    let preserve_case = base.bytes().any(|character| character.is_ascii_uppercase());
    let base = if preserve_case {
        base
    } else {
        super::canonical_greek_name(base)
    };
    let name = subscript.map_or_else(
        || base.to_string(),
        |subscript| format!("{base}_{subscript}"),
    );
    if name.is_empty()
        || !name
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '_')
        || !name.chars().next()?.is_ascii_alphabetic()
    {
        return None;
    }
    Some(if preserve_case {
        name
    } else {
        name.to_ascii_lowercase()
    })
}

fn parse_native_slider_bounds(value: &Value, degree_mode: bool) -> Option<NativeSliderBounds> {
    let value = value.as_object()?;
    let parse_bound = |key: &str| {
        let source = value.get(key)?.as_str()?;
        let expression = super::compile(source).ok()?;
        let mut variables = HashSet::new();
        expression.referenced_variables(&mut variables);
        if !variables.is_empty() || expression.variable_usage() != (false, false) {
            return None;
        }
        let value = expression.evaluate_with_angle_mode(0.0, degree_mode);
        value.is_finite().then_some(value)
    };
    let min = parse_bound("min")?;
    let max = parse_bound("max")?;
    let step = if value.contains_key("step") {
        Some(parse_bound("step")?)
    } else {
        None
    };
    if min >= max || step.is_some_and(|step| step <= 0.0) {
        return None;
    }
    Some(NativeSliderBounds { min, max, step })
}

fn parse_native_point(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
) -> Option<(super::Expr, super::Expr)> {
    let source = source.trim();
    let tuple = if let Some((id, body)) = source.split_once('=') {
        parse_native_variable_name(id.trim())?;
        body.trim()
    } else {
        source
    };
    let coordinates = tuple
        .strip_prefix(r"\left(")
        .and_then(|value| value.strip_suffix(r"\right)"))
        .or_else(|| {
            tuple
                .strip_prefix('(')
                .and_then(|value| value.strip_suffix(')'))
        })?;
    let values = split_top_level(coordinates, ',')?;
    if values.len() != 2 {
        return None;
    }
    let expand = |source: &str| {
        super::compile_with_native_symbols(source, function_names, variable_names)
            .ok()?
            .expand_user_functions(function_definitions, &mut Vec::new(), 0)
            .ok()
    };
    let x = expand(values[0])?;
    let y = expand(values[1])?;
    if x.variable_usage() != (false, false) || y.variable_usage() != (false, false) {
        return None;
    }
    Some((x, y))
}

fn parse_native_sequence(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
) -> Option<NativeSequence> {
    let normalized = source.replace(r"\left", "").replace(r"\right", "");
    let arguments = normalized
        .trim()
        .strip_prefix(r"\operatorname{sequence}")?
        .strip_prefix('(')?
        .strip_suffix(')')?;
    let arguments = split_top_level(arguments, ',')?;
    if arguments.len() != 4 {
        return None;
    }
    let coordinates = split_top_level(native_tuple_body(arguments[0])?, ',')?;
    if coordinates.len() != 2 {
        return None;
    }
    let index = parse_native_variable_name(arguments[1].trim())?;
    let compile = |source: &str| {
        super::compile_with_native_symbols(source, function_names, variable_names)
            .ok()?
            .expand_user_functions(function_definitions, &mut Vec::new(), 0)
            .ok()
    };
    let x = compile(coordinates[0])?;
    let y = compile(coordinates[1])?;
    let start = compile(arguments[2])?;
    let end = compile(arguments[3])?;
    if x.variable_usage() != (false, false)
        || y.variable_usage() != (false, false)
        || start.variable_usage() != (false, false)
        || end.variable_usage() != (false, false)
    {
        return None;
    }
    Some(NativeSequence {
        index,
        x,
        y,
        start,
        end,
    })
}

fn parse_native_constant(source: &str, degree_mode: bool) -> Option<f64> {
    let expression = super::compile(source.trim()).ok()?;
    let mut variables = HashSet::new();
    expression.referenced_variables(&mut variables);
    if !variables.is_empty() || expression.variable_usage() != (false, false) {
        return None;
    }
    let value = expression.evaluate_with_angle_mode(0.0, degree_mode);
    value.is_finite().then_some(value)
}

fn extract_native_domain_restrictions(source: &str) -> Result<(String, Vec<String>), ()> {
    let mut expression = String::new();
    let mut restrictions = Vec::new();
    let mut cursor = 0;
    while cursor < source.len() {
        let remaining = &source[cursor..];
        let left_open = remaining.find(r"\left\{").map(|offset| (offset, true));
        let plain_open = remaining.find(r"\{").map(|offset| (offset, false));
        let Some((offset, is_left_right)) = [left_open, plain_open]
            .into_iter()
            .flatten()
            .min_by_key(|(offset, _)| *offset)
        else {
            expression.push_str(remaining);
            break;
        };
        let open_start = cursor + offset;
        expression.push_str(&source[cursor..open_start]);
        let content_start = open_start
            + if is_left_right {
                r"\left\{".len()
            } else {
                r"\{".len()
            };
        let close = if is_left_right { r"\right\}" } else { r"\}" };
        let Some(close_offset) = source[content_start..].find(close) else {
            return Err(());
        };
        let content_end = content_start + close_offset;
        let after_close = content_end + close.len();
        if source[content_start..content_end].contains(':') {
            expression.push_str(&source[open_start..after_close]);
        } else {
            restrictions.push(source[content_start..content_end].to_string());
        }
        cursor = after_close;
    }
    Ok((expression.trim().to_string(), restrictions))
}

fn comparison_tokens(source: &str) -> Option<(Vec<&str>, Vec<NativeComparison>)> {
    let bytes = source.as_bytes();
    let mut parts = Vec::new();
    let mut operators = Vec::new();
    let mut part_start = 0;
    let mut index = 0;
    let mut nesting = Vec::new();
    while index < bytes.len() {
        match bytes[index] {
            b'(' => {
                nesting.push(b')');
                index += 1;
                continue;
            }
            b'[' => {
                nesting.push(b']');
                index += 1;
                continue;
            }
            b'{' => {
                nesting.push(b'}');
                index += 1;
                continue;
            }
            b')' | b']' | b'}' => {
                if nesting.pop() != Some(bytes[index]) {
                    return None;
                }
                index += 1;
                continue;
            }
            _ if !nesting.is_empty() => {
                index += 1;
                continue;
            }
            _ => {}
        }
        let remaining = &bytes[index..];
        let is_command_boundary = |length: usize| {
            !bytes
                .get(index + length)
                .is_some_and(u8::is_ascii_alphabetic)
        };
        let (operator, length) = if remaining.starts_with(br"\leq") && is_command_boundary(4) {
            (NativeComparison::LessEqual, 4)
        } else if remaining.starts_with(br"\le") && is_command_boundary(3) {
            (NativeComparison::LessEqual, 3)
        } else if remaining.starts_with(br"\geq") && is_command_boundary(4) {
            (NativeComparison::GreaterEqual, 4)
        } else if remaining.starts_with(br"\ge") && is_command_boundary(3) {
            (NativeComparison::GreaterEqual, 3)
        } else if remaining.starts_with(br"\ne") && is_command_boundary(3) {
            (NativeComparison::NotEqual, 3)
        } else if remaining.starts_with(br"\lt") && is_command_boundary(3) {
            (NativeComparison::Less, 3)
        } else if remaining.starts_with(br"\gt") && is_command_boundary(3) {
            (NativeComparison::Greater, 3)
        } else {
            match bytes[index] {
                b'<' if bytes.get(index + 1) == Some(&b'=') => (NativeComparison::LessEqual, 2),
                b'>' if bytes.get(index + 1) == Some(&b'=') => (NativeComparison::GreaterEqual, 2),
                b'<' => (NativeComparison::Less, 1),
                b'>' => (NativeComparison::Greater, 1),
                b'=' => (NativeComparison::Equal, 1),
                _ => {
                    index += 1;
                    continue;
                }
            }
        };
        parts.push(source[part_start..index].trim());
        operators.push(operator);
        index += length;
        part_start = index;
    }
    if !nesting.is_empty() || operators.is_empty() {
        return None;
    }
    parts.push(source[part_start..].trim());
    if parts.iter().any(|part| part.is_empty()) || parts.len() != operators.len() + 1 {
        return None;
    }
    Some((parts, operators))
}

fn reverse_comparison(comparison: NativeComparison) -> NativeComparison {
    match comparison {
        NativeComparison::Equal => NativeComparison::Equal,
        NativeComparison::NotEqual => NativeComparison::NotEqual,
        NativeComparison::Less => NativeComparison::Greater,
        NativeComparison::LessEqual => NativeComparison::GreaterEqual,
        NativeComparison::Greater => NativeComparison::Less,
        NativeComparison::GreaterEqual => NativeComparison::LessEqual,
    }
}

fn compile_inequality_bound(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
) -> Option<super::Expr> {
    let expression = super::compile_with_native_symbols(source, function_names, variable_names)
        .ok()?
        .expand_user_functions(function_definitions, &mut Vec::new(), 0)
        .ok()?;
    (!expression.variable_usage().1).then_some(expression)
}

fn parse_native_inequality(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
) -> Result<Option<NativeInequality>, ()> {
    let Some((parts, comparisons)) = comparison_tokens(source) else {
        return Ok(None);
    };
    if comparisons
        .iter()
        .all(|comparison| matches!(comparison, NativeComparison::Equal))
    {
        return Ok(None);
    }

    let boundary_inclusive = |comparison| match comparison {
        NativeComparison::Less => Some(false),
        NativeComparison::LessEqual => Some(true),
        NativeComparison::Greater => Some(false),
        NativeComparison::GreaterEqual => Some(true),
        NativeComparison::Equal | NativeComparison::NotEqual => None,
    };
    let compile_bound = |source: &str| {
        compile_inequality_bound(source, function_names, variable_names, function_definitions)
            .ok_or(())
    };

    let region = if comparisons.len() == 1 && parts.len() == 2 {
        let comparison = comparisons[0];
        let inclusive = boundary_inclusive(comparison).ok_or(())?;
        if parts[0] == "y" {
            let bound = compile_bound(parts[1])?;
            if matches!(
                comparison,
                NativeComparison::Greater | NativeComparison::GreaterEqual
            ) {
                NativeInequality {
                    lower: Some(bound),
                    upper: None,
                    lower_inclusive: Some(inclusive),
                    upper_inclusive: None,
                }
            } else {
                NativeInequality {
                    lower: None,
                    upper: Some(bound),
                    lower_inclusive: None,
                    upper_inclusive: Some(inclusive),
                }
            }
        } else if parts[1] == "y" {
            let bound = compile_bound(parts[0])?;
            if matches!(
                comparison,
                NativeComparison::Less | NativeComparison::LessEqual
            ) {
                NativeInequality {
                    lower: Some(bound),
                    upper: None,
                    lower_inclusive: Some(inclusive),
                    upper_inclusive: None,
                }
            } else {
                NativeInequality {
                    lower: None,
                    upper: Some(bound),
                    lower_inclusive: None,
                    upper_inclusive: Some(inclusive),
                }
            }
        } else {
            return Err(());
        }
    } else if comparisons.len() == 2 && parts.len() == 3 && parts[1] == "y" {
        let lower_is_left = matches!(
            comparisons[0],
            NativeComparison::Less | NativeComparison::LessEqual
        ) && matches!(
            comparisons[1],
            NativeComparison::Less | NativeComparison::LessEqual
        );
        let upper_is_left = matches!(
            comparisons[0],
            NativeComparison::Greater | NativeComparison::GreaterEqual
        ) && matches!(
            comparisons[1],
            NativeComparison::Greater | NativeComparison::GreaterEqual
        );
        if !lower_is_left && !upper_is_left {
            return Err(());
        }
        let lower_index = if lower_is_left { 0 } else { 2 };
        let upper_index = if lower_is_left { 2 } else { 0 };
        NativeInequality {
            lower: Some(compile_bound(parts[lower_index])?),
            upper: Some(compile_bound(parts[upper_index])?),
            lower_inclusive: Some(boundary_inclusive(comparisons[lower_index.min(1)]).ok_or(())?),
            upper_inclusive: Some(boundary_inclusive(comparisons[upper_index.min(1)]).ok_or(())?),
        }
    } else {
        return Err(());
    };

    Ok(Some(region))
}

fn parse_native_domain_restrictions(
    sources: &[String],
    axis: &'static str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
) -> Option<Vec<NativeDomainRestriction>> {
    let mut restrictions = Vec::new();
    for source in sources {
        for clause in source.split(r"\land") {
            let normalized = clause.replace(r"\left", "").replace(r"\right", "");
            let (parts, comparisons) = comparison_tokens(normalized.trim())?;
            let mut found_axis = false;
            for (index, comparison) in comparisons.iter().enumerate() {
                let left = parts[index];
                let right = parts[index + 1];
                let (bound_source, comparison) = if left == axis && right != axis {
                    found_axis = true;
                    (right, *comparison)
                } else if right == axis && left != axis {
                    found_axis = true;
                    (left, reverse_comparison(*comparison))
                } else {
                    continue;
                };
                let bound = super::compile_with_native_symbols(
                    bound_source,
                    function_names,
                    variable_names,
                )
                .ok()?
                .expand_user_functions(function_definitions, &mut Vec::new(), 0)
                .ok()?;
                if bound.variable_usage() != (false, false) {
                    return None;
                }
                restrictions.push(NativeDomainRestriction {
                    axis: Some(axis),
                    comparison,
                    bound,
                    condition_rhs: None,
                });
            }
            if !found_axis {
                if parts.len() != comparisons.len() + 1 {
                    return None;
                }
                let compile_condition = |source: &str| {
                    super::compile_with_native_symbols(source, function_names, variable_names)
                        .ok()?
                        .expand_user_functions(function_definitions, &mut Vec::new(), 0)
                        .ok()
                };
                for (index, comparison) in comparisons.iter().enumerate() {
                    let left = compile_condition(parts[index])?;
                    let right = compile_condition(parts[index + 1])?;
                    let uses_other_axis = |expression: &super::Expr| {
                        let (uses_x, uses_y) = expression.variable_usage();
                        match axis {
                            "x" => uses_y,
                            "y" => uses_x,
                            _ => true,
                        }
                    };
                    if uses_other_axis(&left) || uses_other_axis(&right) {
                        return None;
                    }
                    restrictions.push(NativeDomainRestriction {
                        axis: None,
                        comparison: *comparison,
                        bound: left,
                        condition_rhs: Some(right),
                    });
                }
            }
        }
    }
    Some(restrictions)
}

impl NativeDomainRestriction {
    fn contains(
        &self,
        x: f64,
        y: f64,
        variables: &HashMap<String, f64>,
        degree_mode: bool,
    ) -> bool {
        let (value, bound) = if let Some(axis) = self.axis {
            let value = if axis == "x" { x } else { y };
            let bound = self
                .bound
                .evaluate_with_variables(0.0, variables, degree_mode);
            (value, bound)
        } else {
            let value = self.bound.evaluate_with_xy(x, y, variables, degree_mode);
            let Some(condition_rhs) = self.condition_rhs.as_ref() else {
                return false;
            };
            let bound = condition_rhs.evaluate_with_xy(x, y, variables, degree_mode);
            (value, bound)
        };
        if !value.is_finite() || !bound.is_finite() {
            return false;
        }
        match self.comparison {
            NativeComparison::Equal => value == bound,
            NativeComparison::NotEqual => value != bound,
            NativeComparison::Less => value < bound,
            NativeComparison::LessEqual => value <= bound,
            NativeComparison::Greater => value > bound,
            NativeComparison::GreaterEqual => value >= bound,
        }
    }
}

fn parse_native_domain(value: &Value, degree_mode: bool) -> Option<NativeCurveDomain> {
    let value = value.as_object()?;
    let min = value
        .get("min")?
        .as_str()
        .and_then(|value| parse_native_constant(value, degree_mode))?;
    let max = value
        .get("max")?
        .as_str()
        .and_then(|value| parse_native_constant(value, degree_mode))?;
    (min < max).then_some(NativeCurveDomain { min, max })
}

fn native_tuple_body(source: &str) -> Option<&str> {
    let source = source.trim();
    let tuple = if let Some((id, body)) = source.split_once('=') {
        if !valid_id(id.trim()) {
            return None;
        }
        body.trim()
    } else {
        source
    };
    tuple
        .strip_prefix(r"\left(")
        .and_then(|value| value.strip_suffix(r"\right)"))
        .or_else(|| {
            tuple
                .strip_prefix('(')
                .and_then(|value| value.strip_suffix(')'))
        })
}

fn parse_native_parametric(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
) -> Option<(super::Expr, super::Expr)> {
    let coordinates = split_top_level(native_tuple_body(source)?, ',')?;
    if coordinates.len() != 2 {
        return None;
    }
    let mut variable_names = variable_names.clone();
    variable_names.insert("t".to_string());
    let expand = |source: &str| {
        super::compile_with_native_symbols(source, function_names, &variable_names)
            .ok()?
            .expand_user_functions(function_definitions, &mut Vec::new(), 0)
            .ok()
    };
    let x = expand(coordinates[0])?;
    let y = expand(coordinates[1])?;
    if x.variable_usage() != (false, false) || y.variable_usage() != (false, false) {
        return None;
    }
    Some((x, y))
}

fn parse_native_coordinate_tuple(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
) -> Option<[super::Expr; 3]> {
    let coordinates = split_top_level(native_tuple_body(source)?, ',')?;
    if coordinates.len() != 3 {
        return None;
    }
    let expressions: Vec<_> = coordinates
        .into_iter()
        .map(|coordinate| {
            super::compile_with_native_symbols(coordinate, function_names, variable_names)
                .ok()?
                .expand_user_functions(function_definitions, &mut Vec::new(), 0)
                .ok()
        })
        .collect::<Option<_>>()?;
    if expressions
        .iter()
        .any(|expression| expression.variable_usage() != (false, false))
    {
        return None;
    }
    expressions.try_into().ok()
}

fn parse_native_matrix(value: &Value) -> Option<[super::Expr; 4]> {
    let entries = value.as_array()?;
    if entries.len() != 4 {
        return None;
    }
    let expressions: Vec<_> = entries
        .iter()
        .map(|entry| super::compile(entry.as_str()?).ok())
        .collect::<Option<_>>()?;
    if expressions
        .iter()
        .any(|expression| expression.variable_usage() != (false, false))
    {
        return None;
    }
    expressions.try_into().ok()
}

fn parse_native_polar(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
    function_definitions: &HashMap<String, (String, super::Expr)>,
) -> Option<super::Expr> {
    let (name, body) = source.split_once('=')?;
    if name.trim() != "r" {
        return None;
    }
    let expression =
        super::compile_with_native_symbols(body.trim(), function_names, variable_names)
            .ok()?
            .expand_user_functions(function_definitions, &mut Vec::new(), 0)
            .ok()?;
    (expression.variable_usage() == (false, false)).then_some(expression)
}

fn parse_native_table_axis(source: &str) -> Option<(char, String)> {
    let normalized = source.trim().replace("_{", "_").replace('}', "");
    let (axis, suffix) = normalized
        .split_once('_')
        .map_or((normalized.as_str(), ""), |(axis, suffix)| (axis, suffix));
    let mut axis_chars = axis.chars();
    let axis = axis_chars.next()?;
    if axis_chars.next().is_some() || !matches!(axis, 'x' | 'y') {
        return None;
    }
    if !suffix.is_empty()
        && !suffix
            .chars()
            .all(|character| character.is_ascii_alphanumeric())
    {
        return None;
    }
    Some((axis, suffix.to_string()))
}

fn compile_native_table(
    expression: &Value,
    id: &str,
    line: usize,
    col: usize,
    degree_mode: bool,
    diagnostics: &mut Vec<Diagnostic>,
) -> Option<(
    Vec<NativeTableColumn>,
    Vec<NativeTableSeries>,
    Vec<NativeStatisticalSeries>,
    Vec<NativeFieldSeries>,
)> {
    let table_error = |diagnostics: &mut Vec<Diagnostic>, code: &str, message: String| {
        diagnostics.push(diagnostic(
            "error",
            code,
            message,
            line,
            col,
            Some(id),
            Some("columns"),
        ));
    };
    let Some(raw_columns) = expression.get("columns").and_then(Value::as_array) else {
        table_error(
            diagnostics,
            "E_NATIVE_TABLE_COLUMNS",
            "The table has no readable columns.".to_string(),
        );
        return None;
    };

    let mut columns = Vec::with_capacity(raw_columns.len());
    let mut statistical = Vec::new();
    let mut field = Vec::new();
    for raw_column in raw_columns {
        let Some(latex) = raw_column.get("latex").and_then(Value::as_str) else {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_COLUMN",
                "Every table column needs an x_n or y_n label.".to_string(),
            );
            return None;
        };
        let Some(raw_values) = raw_column.get("values").and_then(Value::as_array) else {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_VALUES",
                format!("Table column '{latex}' needs numeric values."),
            );
            return None;
        };
        if raw_values.is_empty() || raw_values.len() > MAX_NATIVE_TABLE_ROWS {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_SIZE",
                format!("Table columns must contain between 1 and {MAX_NATIVE_TABLE_ROWS} values."),
            );
            return None;
        }
        let values = raw_values
            .iter()
            .map(|value| {
                value
                    .as_str()
                    .and_then(|source| parse_native_constant(source, degree_mode))
            })
            .collect::<Option<Vec<_>>>();
        let Some(values) = values else {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_VALUES",
                format!("Table column '{latex}' contains a non-numeric or non-finite value."),
            );
            return None;
        };
        let parse_error_values = |key: &str| -> Option<Vec<f64>> {
            raw_column
                .get(key)
                .and_then(Value::as_array)
                .and_then(|values| values.iter().map(Value::as_f64).collect::<Option<Vec<_>>>())
        };
        let x_error = parse_error_values("xError");
        let y_error = parse_error_values("yError");
        if (raw_column.get("xError").is_some() && x_error.is_none())
            || (raw_column.get("yError").is_some() && y_error.is_none())
        {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_ERROR_VALUES",
                format!("Table column '{latex}' contains invalid error values."),
            );
            return None;
        }
        if parse_native_table_axis(latex).is_none() {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_COLUMN",
                format!("Table column '{latex}' must be labeled x, y, x_n, or y_n."),
            );
            return None;
        }
        if raw_column.get("dragMode").is_some() {
            diagnostics.push(diagnostic(
                "warning",
                "W_NATIVE_TABLE_DRAG_UNSUPPORTED",
                "The native renderer does not support draggable table points.",
                line,
                col,
                Some(id),
                Some("dragMode"),
            ));
        }
        columns.push(NativeTableColumn {
            latex: latex.to_string(),
            values,
            color: raw_column
                .get("color")
                .and_then(Value::as_str)
                .map(str::to_string),
            visible: raw_column.get("hidden") != Some(&Value::Bool(true)),
            points: raw_column.get("points").and_then(Value::as_bool),
            lines: raw_column.get("lines").and_then(Value::as_bool),
            line_width: raw_column.get("lineWidth").and_then(Value::as_f64),
            line_style: raw_column
                .get("lineStyle")
                .and_then(Value::as_str)
                .map(str::to_string),
            line_opacity: raw_column.get("lineOpacity").and_then(Value::as_f64),
            point_style: raw_column
                .get("pointStyle")
                .and_then(Value::as_str)
                .map(str::to_string),
            point_size: raw_column.get("pointSize").and_then(Value::as_f64),
            point_opacity: raw_column.get("pointOpacity").and_then(Value::as_f64),
            x_error,
            y_error,
            plot_type: raw_column
                .get("plotType")
                .and_then(Value::as_str)
                .map(str::to_string),
            step_where: raw_column
                .get("stepWhere")
                .and_then(Value::as_str)
                .map(str::to_string),
            bins: raw_column
                .get("bins")
                .and_then(Value::as_u64)
                .map(|value| value as usize),
            levels: raw_column
                .get("levels")
                .and_then(Value::as_u64)
                .map(|value| value as usize),
        });
    }

    let mut x_columns = BTreeMap::<String, usize>::new();
    let mut y_columns = BTreeMap::<String, usize>::new();
    for (index, column) in columns.iter().enumerate() {
        let (axis, suffix) = parse_native_table_axis(&column.latex)?;
        let targets = if axis == 'x' {
            &mut x_columns
        } else {
            &mut y_columns
        };
        if targets.insert(suffix.clone(), index).is_some() {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_DUPLICATE_AXIS",
                format!("Table contains more than one '{axis}_{suffix}' column."),
            );
            return None;
        }
    }

    let mut series = Vec::new();
    for (suffix, x_index) in x_columns {
        let Some(y_index) = y_columns.remove(&suffix) else {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_PAIR",
                format!("Table x column '{suffix}' has no matching y column."),
            );
            return None;
        };
        let x_column = &columns[x_index];
        let y_column = &columns[y_index];
        if x_column.values.len() != y_column.values.len() {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_LENGTH",
                format!(
                    "Table columns '{}' and '{}' must have the same number of values.",
                    x_column.latex, y_column.latex
                ),
            );
            return None;
        }
        if x_column.y_error.is_some() || y_column.x_error.is_some() {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_ERROR_AXIS",
                "xError belongs on an x column and yError belongs on a y column.".to_string(),
            );
            return None;
        }
        let plot_type = match (x_column.plot_type.as_deref(), y_column.plot_type.as_deref()) {
            (Some(x), Some(y)) if x != y => {
                table_error(
                    diagnostics,
                    "E_NATIVE_TABLE_PLOT_TYPE",
                    "Paired table columns must use the same plotType.".to_string(),
                );
                return None;
            }
            (Some(value), _) | (_, Some(value)) => value,
            _ => "LINE",
        };
        let step_where = match (
            x_column.step_where.as_deref(),
            y_column.step_where.as_deref(),
        ) {
            (Some(x), Some(y)) if x != y => {
                table_error(
                    diagnostics,
                    "E_NATIVE_TABLE_STEP_WHERE",
                    "Paired table columns must use the same stepWhere.".to_string(),
                );
                return None;
            }
            (Some(value), _) | (_, Some(value)) => Some(value),
            _ => None,
        };
        if step_where.is_some() && plot_type != "STEP" {
            table_error(
                diagnostics,
                "E_NATIVE_TABLE_STEP_WHERE",
                "stepWhere is only valid when plotType=step.".to_string(),
            );
            return None;
        }
        for (error_name, errors) in [
            ("xError", x_column.x_error.as_ref()),
            ("yError", y_column.y_error.as_ref()),
        ] {
            if let Some(errors) = errors {
                if errors.len() != x_column.values.len() {
                    table_error(
                        diagnostics,
                        "E_NATIVE_TABLE_ERROR_LENGTH",
                        format!("'{error_name}' must have one value for each table point."),
                    );
                    return None;
                }
                if errors.iter().any(|error| *error < 0.0) {
                    table_error(
                        diagnostics,
                        "E_NATIVE_TABLE_ERROR_VALUES",
                        format!("'{error_name}' magnitudes must be non-negative."),
                    );
                    return None;
                }
            }
        }
        let points = x_column
            .values
            .iter()
            .zip(&y_column.values)
            .map(|(&x, &y)| NativePoint { x, y })
            .collect();
        let color = y_column
            .color
            .clone()
            .or_else(|| x_column.color.clone())
            .or_else(|| {
                expression
                    .get("color")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            });
        let visible = x_column.visible && y_column.visible;
        match plot_type {
            "HISTOGRAM" | "BOX" | "VIOLIN" | "ECDF" => statistical.push(
                NativeStatisticalSeries {
                    plot_type: plot_type.to_string(),
                    source_id: id.to_string(),
                    x_label: x_column.latex.clone(),
                    y_label: y_column.latex.clone(),
                    points,
                    weights: None,
                    bins: x_column.bins,
                    visible,
                    color: color.clone(),
                },
            ),
            "CONTOUR" | "STREAM" | "QUIVER" => field.push(NativeFieldSeries {
                plot_type: plot_type.to_string(),
                source_id: id.to_string(),
                samples: points
                    .iter()
                    .map(|point| NativeFieldSample {
                        x: point.x,
                        y: point.y,
                        value: None,
                        u: None,
                        v: None,
                    })
                    .collect(),
                levels: y_column
                    .levels
                    .or_else(|| x_column.levels),
                visible,
                color,
            }),
            _ => series.push(NativeTableSeries {
                x_label: x_column.latex.clone(),
                y_label: y_column.latex.clone(),
                points,
                color: color.clone(),
                visible,
                show_points: y_column.points.or(x_column.points).unwrap_or(true),
                show_lines: y_column
                    .lines
                    .or(x_column.lines)
                    .unwrap_or(plot_type == "STEP"),
                line_width: y_column.line_width.or(x_column.line_width),
                line_style: y_column
                    .line_style
                    .clone()
                    .or_else(|| x_column.line_style.clone()),
                line_opacity: y_column.line_opacity.or(x_column.line_opacity),
                point_style: y_column
                    .point_style
                    .clone()
                    .or_else(|| x_column.point_style.clone()),
                point_size: y_column.point_size.or(x_column.point_size),
                point_opacity: y_column.point_opacity.or(x_column.point_opacity),
                x_errors: x_column.x_error.clone(),
                y_errors: y_column.y_error.clone(),
                plot_type: plot_type.to_string(),
                step_where: step_where.map(str::to_string),
            }),
        }
    }
    if let Some(suffix) = y_columns.keys().next() {
        table_error(
            diagnostics,
            "E_NATIVE_TABLE_PAIR",
            format!("Table y column '{suffix}' has no matching x column."),
        );
        return None;
    }
    if series.is_empty() && statistical.is_empty() && field.is_empty() {
        table_error(
            diagnostics,
            "E_NATIVE_TABLE_PAIR",
            "A table needs at least one matching x/y column pair.".to_string(),
        );
        return None;
    }
    Some((columns, series, statistical, field))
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
    if ["hidden", "secret", "showLabel", "vector", "complex"].contains(&key) {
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
    if [
        "slider",
        "parametricDomain",
        "polarDomain",
        "xDomain",
        "yDomain",
        "zDomain",
        "matrix",
    ]
    .contains(&key)
    {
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
            || (key == "matrix" && values.len() != 4)
            || (key != "slider" && key != "matrix" && values.len() != 2)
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
        } else if key == "matrix" {
            Value::Array(values.into_iter().map(Value::String).collect())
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
        "plane" => Some(&[("xy", "xy"), ("xz", "xz"), ("yz", "yz")]),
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

fn parse_view(
    rest: &str,
    line: usize,
    is_3d: bool,
    diagnostics: &mut Vec<Diagnostic>,
) -> Option<Bounds> {
    let attrs = parse_directive_attributes(rest, line, 1, diagnostics);
    let mut values = HashMap::new();
    for attr in attrs {
        if !["x", "y"].contains(&attr.key.as_str()) && !(is_3d && attr.key == "z")
            || values.contains_key(&attr.key)
        {
            diagnostics.push(diagnostic(
                "error",
                "E_VIEW_SYNTAX",
                if is_3d {
                    "Use '%view x=(left,right) y=(bottom,top) z=(back,front)'."
                } else {
                    "Use '%view x=(left,right) y=(bottom,top)'."
                },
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
    let has_required_axes = is_3d || (values.contains_key("x") && values.contains_key("y"));
    if !has_required_axes || values.is_empty() {
        diagnostics.push(diagnostic(
            "error",
            "E_VIEW_SYNTAX",
            if is_3d {
                "Use '%view x=(left,right) y=(bottom,top) z=(back,front)'."
            } else {
                "Use '%view x=(left,right) y=(bottom,top)'."
            },
            line,
            1,
            None,
            Some("bounds"),
        ));
        return None;
    }
    let x_bounds = values.get("x").copied();
    let y_bounds = values.get("y").copied();
    let z_bounds = values.get("z").copied();
    if x_bounds.is_some_and(|(min, max)| min >= max)
        || y_bounds.is_some_and(|(min, max)| min >= max)
        || z_bounds.is_some_and(|(min, max)| min >= max)
    {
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
        left: x_bounds.map(|bounds| bounds.0),
        right: x_bounds.map(|bounds| bounds.1),
        bottom: y_bounds.map(|bounds| bounds.0),
        top: y_bounds.map(|bounds| bounds.1),
        z_min: z_bounds.map(|bounds| bounds.0),
        z_max: z_bounds.map(|bounds| bounds.1),
    })
}

fn is_coordinate_attribute(kind: &str, key: &str) -> bool {
    match key {
        "x" | "y" | "z" => kind == "point3",
        "u" | "v" => kind == "vector",
        _ => false,
    }
}

fn parse_geometry_directive(
    rest: &str,
    kind: &str,
    line: usize,
    presets: &HashMap<String, Preset>,
    ids: &mut HashMap<String, usize>,
    diagnostics: &mut Vec<Diagnostic>,
) -> Option<Value> {
    let Some((id, argument_source)) = rest.split_once(char::is_whitespace) else {
        diagnostics.push(diagnostic(
            "error",
            "E_DIRECTIVE_SYNTAX",
            "A 3D geometry directive requires an id and coordinate arguments.",
            line,
            1,
            None,
            None,
        ));
        return None;
    };
    let id = id.trim();
    if !valid_id(id) || id.starts_with(RESERVED_ID_PREFIX) {
        diagnostics.push(diagnostic(
            "error",
            "E_BAD_ID",
            format!("Invalid or reserved 3D expression id '{id}'."),
            line,
            1,
            Some(id),
            None,
        ));
        return None;
    }

    let Some(chunks) = split_directive_args(argument_source.trim()) else {
        diagnostics.push(diagnostic(
            "error",
            "E_DIRECTIVE_SYNTAX",
            "Malformed 3D geometry arguments.",
            line,
            1,
            Some(id),
            None,
        ));
        return None;
    };
    let mut attributes = Vec::new();
    let mut arguments = BTreeMap::new();
    let mut seen_arguments = HashSet::new();
    let mut coordinates: BTreeMap<String, f64> = BTreeMap::new();
    for (offset, chunk) in chunks {
        let chunk = chunk.trim();
        let parsed = if chunk.starts_with('[') && chunk.ends_with(']') {
            parse_attributes(&chunk[1..chunk.len() - 1], line, offset + 2, diagnostics)
        } else {
            parse_directive_attributes(chunk, line, offset + 1, diagnostics)
        };
        for attribute in parsed {
            if ["at", "dir", "from", "to"].contains(&attribute.key.as_str()) {
                if !seen_arguments.insert(attribute.key.clone()) {
                    diagnostics.push(diagnostic(
                        "error",
                        "E_DUP_ATTR",
                        format!("Duplicate 3D coordinate argument '{}'.", attribute.key),
                        line,
                        attribute.col,
                        Some(id),
                        Some(&attribute.key),
                    ));
                    continue;
                }
                let Some(value) = string_value(&attribute.value) else {
                    diagnostics.push(diagnostic(
                        "error",
                        "E_DIRECTIVE_SYNTAX",
                        format!("'{}' must be a coordinate tuple.", attribute.key),
                        line,
                        attribute.col,
                        Some(id),
                        Some(&attribute.key),
                    ));
                    continue;
                };
                arguments.insert(attribute.key, Value::String(value.to_string()));
            } else if is_coordinate_attribute(kind, &attribute.key) {
                match string_value(&attribute.value).and_then(|value| value.parse::<f64>().ok())
                {
                    Some(value) => {
                        coordinates.insert(attribute.key.clone(), value);
                    }
                    None => {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_BAD_VALUE",
                            format!(
                                "Coordinate attribute '{}' must be a finite number.",
                                attribute.key
                            ),
                            line,
                            attribute.col,
                            Some(id),
                            Some(&attribute.key),
                        ));
                    }
                }
            } else {
                attributes.push(attribute);
            }
        }
    }

    if !coordinates.is_empty() {
        let has_tuple = ["at", "dir", "from", "to"]
            .iter()
            .any(|key| arguments.contains_key(*key));
        if has_tuple {
            diagnostics.push(diagnostic(
                "error",
                "E_DUP_ATTR",
                format!(
                    "Cannot combine coordinate tuple arguments with x/y/z attributes for '{id}'."
                ),
                line,
                1,
                Some(id),
                None,
            ));
            return None;
        }
        if kind == "point3" {
            let x = coordinates.get("x").copied().unwrap_or(0.0);
            let y = coordinates.get("y").copied().unwrap_or(0.0);
            let z = coordinates.get("z").copied().unwrap_or(0.0);
            arguments.insert("at".to_string(), json!(format!("({x},{y},{z})")));
        } else {
            let x = coordinates.get("x").copied().unwrap_or(0.0);
            let y = coordinates.get("y").copied().unwrap_or(0.0);
            let u = coordinates.get("u").copied().unwrap_or(0.0);
            let v = coordinates.get("v").copied().unwrap_or(0.0);
            arguments.insert("from".to_string(), json!(format!("({x},{y},0)")));
            arguments.insert("dir".to_string(), json!(format!("({u},{v},0)")));
        }
    }

    if !assign_id(id, line, 1, ids, diagnostics) {
        return None;
    }
    let mut expression = apply_expression_attributes(&attributes, id, line, presets, diagnostics);
    expression.insert("id".to_string(), json!(id));
    expression.insert("type".to_string(), json!(kind));
    expression.extend(arguments);
    Some(Value::Object(expression))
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
        "theme",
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
        } else if attr.key == "theme" {
            let value = string_value(&attr.value)
                .unwrap_or_default()
                .to_ascii_lowercase();
            let mapped = match value.as_str() {
                "paper" => "PAPER",
                "night" => "NIGHT",
                "monochrome" => "MONOCHROME",
                _ => "",
            };
            if mapped.is_empty() {
                diagnostics.push(diagnostic(
                    "error",
                    "E_BAD_ENUM",
                    "Theme must be paper, night, or monochrome.".to_string(),
                    line,
                    attr.col,
                    None,
                    Some("theme"),
                ));
            } else {
                target.insert(attr.key.clone(), Value::String(mapped.to_string()));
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
    compile_desmos_dsl_with_mode(source, false)
}

fn compile_desmos_dsl_with_mode(source: &str, is_3d: bool) -> CompileResult {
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
                        "xError",
                        "yError",
                        "plotType",
                        "stepWhere",
                        "bins",
                        "levels",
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
                    } else if key == "xError" || key == "yError" {
                        let error_values = string_value(&attr.value)
                            .and_then(parse_tuple)
                            .and_then(|values| {
                                values
                                    .iter()
                                    .map(|value| parse_native_constant(value, false))
                                    .collect::<Option<Vec<_>>>()
                            });
                        if let Some(values) = error_values {
                            column.insert(key.to_string(), json!(values));
                        } else {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_BAD_VALUE",
                                format!("'{key}' must be a tuple of non-negative numbers."),
                                line_number,
                                attr.col,
                                None,
                                Some(key),
                            ));
                        }
                    } else if key == "plotType" || key == "stepWhere" {
                        let value = string_value(&attr.value).map(str::to_ascii_lowercase);
                        let accepted = if key == "plotType" {
                            [
                                "line", "step", "stem", "histogram", "boxplot", "violin", "ecdf",
                                "contour", "streamplot", "quiver",
                            ]
                            .as_slice()
                        } else {
                            ["pre", "post", "mid"].as_slice()
                        };
                        if let Some(value) =
                            value.filter(|value| accepted.contains(&value.as_str()))
                        {
                            column.insert(key.to_string(), json!(value.to_ascii_uppercase()));
                        } else {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_BAD_VALUE",
                                if key == "plotType" {
                                    "'plotType' must be line, step, stem, histogram, boxplot, violin, ecdf, contour, streamplot, or quiver.".to_string()
                                } else {
                                    "'stepWhere' must be pre, post, or mid.".to_string()
                                },
                                line_number,
                                attr.col,
                                None,
                                Some(key),
                            ));
                        }
                    } else if key == "bins" || key == "levels" {
                        let value = string_value(&attr.value)
                            .and_then(|value| value.parse::<usize>().ok())
                            .filter(|&value| value > 0);
                        if let Some(value) = value {
                            column.insert(key.to_string(), json!(value));
                        } else {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_BAD_VALUE",
                                format!("'{key}' must be a positive integer."),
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
                        output.bounds = parse_view(rest, line_number, is_3d, &mut diagnostics);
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
                "point3" | "vector" => {
                    if !is_3d {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_NATIVE_3D_MODE",
                            format!("'%{name}' requires 3D mode."),
                            line_number,
                            1,
                            None,
                            None,
                        ));
                    } else if let Some(expression) = parse_geometry_directive(
                        rest,
                        if name == "point3" {
                            "point3"
                        } else {
                            "vector3"
                        },
                        line_number,
                        &presets,
                        &mut ids,
                        &mut diagnostics,
                    ) {
                        let id = expression
                            .get("id")
                            .and_then(Value::as_str)
                            .unwrap_or_default()
                            .to_string();
                        output.expressions.push(expression);
                        output.locations.insert(id, (line_number, 1));
                    }
                }
                "surface" => {
                    if !is_3d {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_NATIVE_3D_MODE",
                            "'%surface' requires 3D mode.",
                            line_number,
                            1,
                            None,
                            None,
                        ));
                    } else {
                        let Some((id, rest)) = rest.split_once(char::is_whitespace) else {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_DIRECTIVE_SYNTAX",
                                "Use '%surface id z=f(x,y)'.",
                                line_number,
                                1,
                                None,
                                None,
                            ));
                            index += 1;
                            continue;
                        };
                        let id = id.trim();
                        if !valid_id(id) || id.starts_with(RESERVED_ID_PREFIX) {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_BAD_ID",
                                format!("Invalid or reserved surface id '{id}'."),
                                line_number,
                                1,
                                Some(id),
                                None,
                            ));
                        } else if !rest.trim().starts_with("z=") {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_DIRECTIVE_SYNTAX",
                                "A surface must be written as 'z=f(x,y)'.",
                                line_number,
                                1,
                                Some(id),
                                None,
                            ));
                        } else if assign_id(id, line_number, 1, &mut ids, &mut diagnostics) {
                            output.expressions.push(json!({
                                "id": id,
                                "type": "surface",
                                "latex": rest.trim()
                            }));
                            output.locations.insert(id.to_string(), (line_number, 1));
                        }
                    }
                }
                "cycle" => {
                    let Some((preset_name, rest)) = rest.split_once(char::is_whitespace) else {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DIRECTIVE_SYNTAX",
                            "Use '%cycle colors=viridia|plasma|inferno|magma|cet-perceptually-uniform'.",
                            line_number,
                            1,
                            None,
                            None,
                        ));
                        index += 1;
                        continue;
                    };
                    if preset_name != "colors" {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DIRECTIVE_SYNTAX",
                            "Invalid cycle preset name. Use 'colors'.",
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
                        let color_cycle = attrs
                            .iter()
                            .find(|a| a.key == "color")
                            .and_then(|a| string_value(&a.value))
                            .map(str::to_string);
                        let style_cycle = attrs
                            .iter()
                            .find(|a| a.key == "style")
                            .and_then(|a| string_value(&a.value))
                            .map(str::to_string);
                        if output.settings.is_some() {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_DUP_ATTR",
                                "Only one '%settings' or '%options' directive is allowed.",
                                line_number,
                                1,
                                None,
                                None,
                            ));
                        } else {
                            let mut cycle_settings = BTreeMap::from([(
                                "colorCycle".to_string(),
                                json!(color_cycle.unwrap_or("viridis".to_string())),
                            )]);
                            if let Some(style) = style_cycle {
                                cycle_settings.insert("styleCycle".to_string(), json!(style));
                            }
                            output.settings = Some(cycle_settings);
                        }
                    }
                }
                "animate" => {
                    let Some((_attr_name, rest)) = rest.split_once(char::is_whitespace) else {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DIRECTIVE_SYNTAX",
                            "Use '%animate slider=name frames=N fps=N'.",
                            line_number,
                            1,
                            None,
                            None,
                        ));
                        index += 1;
                        continue;
                    };
                    let mut slider_name = None;
                    let mut frames: Option<usize> = None;
                    let mut fps: Option<f64> = None;
                    let attrs = parse_directive_attributes(
                        rest.trim(),
                        line_number,
                        line_text.find(rest).unwrap_or(0) + 1,
                        &mut diagnostics,
                    );
                    for attr in attrs {
                        match attr.key.as_str() {
                            "slider" => {
                                slider_name = string_value(&attr.value).map(str::to_string);
                            }
                            "frames" => {
                                frames = string_value(&attr.value)
                                    .and_then(|v| v.parse::<usize>().ok());
                            }
                            "fps" => {
                                fps = string_value(&attr.value)
                                    .and_then(|v| v.parse::<f64>().ok());
                            }
                            _ => {
                                diagnostics.push(diagnostic(
                                    "error",
                                    "E_UNKNOWN_ATTR",
                                    format!("Unknown animate attribute '{}'.", attr.key),
                                    line_number,
                                    attr.col,
                                    None,
                                    Some(&attr.key),
                                ));
                            }
                        }
                    }
                    if let (Some(slider), Some(_frame)) = (slider_name, frames) {
                        let mut anim_settings = BTreeMap::new();
                        anim_settings.insert("slider".to_string(), json!(slider));
                        if let Some(f) = frames {
                            anim_settings.insert("frames".to_string(), json!(f));
                        }
                        if let Some(fps_val) = fps {
                            anim_settings.insert("fps".to_string(), json!(fps_val));
                        }
                        if output.settings.is_some() {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_DUP_ATTR",
                                "Only one '%settings' or '%options' directive is allowed.",
                                line_number,
                                1,
                                None,
                                None,
                            ));
                        } else {
                            output.settings = Some(anim_settings);
                        }
                    }
                }
                "export" => {
                    let Some((_attr_name, rest)) = rest.split_once(char::is_whitespace) else {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DIRECTIVE_SYNTAX",
                            "Use '%export svg=file.pdf size=180x110mm'.",
                            line_number,
                            1,
                            None,
                            None,
                        ));
                        index += 1;
                        continue;
                    };
                    let mut export_settings = BTreeMap::new();
                    let attrs = parse_directive_attributes(
                        rest.trim(),
                        line_number,
                        line_text.find(rest).unwrap_or(0) + 1,
                        &mut diagnostics,
                    );
                    for attr in attrs {
                        match attr.key.as_str() {
                            "svg" | "pdf" => {
                                export_settings.insert(attr.key.to_string(), json!(string_value(&attr.value).unwrap_or_default()));
                            }
                            "size" => {
                                export_settings.insert("size".to_string(), json!(string_value(&attr.value).unwrap_or_default()));
                            }
                            _ => {
                                diagnostics.push(diagnostic(
                                    "error",
                                    "E_UNKNOWN_ATTR",
                                    format!("Unknown export attribute '{}'.", attr.key),
                                    line_number,
                                    attr.col,
                                    None,
                                    Some(&attr.key),
                                ));
                            }
                        }
                    }
                    if output.settings.is_some() {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DUP_ATTR",
                            "Only one '%settings' or '%options' directive is allowed.",
                            line_number,
                            1,
                            None,
                            None,
                        ));
                    } else {
                        output.settings = Some(export_settings);
                    }
                }
                "import" => {
                    let Some((attr_name, rest)) = rest.split_once(char::is_whitespace) else {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_DIRECTIVE_SYNTAX",
                            "Use '%import npy=file.npy' or '%import csv=file.csv'.",
                            line_number,
                            1,
                            None,
                            None,
                        ));
                        index += 1;
                        continue;
                    };
                    let import_type = attr_name.to_lowercase();
                    let path = rest.trim();
                    if import_type != "npy" && import_type != "csv" {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_UNSUPPORTED_DIRECTIVE",
                            format!("Unsupported import type '{}'. Use 'npy' or 'csv'.", import_type),
                            line_number,
                            1,
                            None,
                            None,
                        ));
                    } else {
                        // Store as a table expression with a source attribute;
                        // the TS layer will resolve the file and populate columns.
                        let table_id = format!("import_{}", line_number);
                        if !valid_id(&table_id) || table_id.starts_with(RESERVED_ID_PREFIX) {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_BAD_ID",
                                format!("Invalid table id '{table_id}'."),
                                line_number,
                                1,
                                Some(&table_id),
                                None,
                            ));
                        } else if assign_id(&table_id, line_number, 1, &mut ids, &mut diagnostics) {
                            output.expressions.push(json!({
                                "id": table_id,
                                "type": "table",
                                "source": { "type": import_type, "path": path }
                            }));
                            output.locations.insert(table_id, (line_number, 1));
                            active_table = Some(output.expressions.len() - 1);
                        }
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
    compile_native_desmos_dsl_with_mode(source, false)
}

pub fn compile_native_desmos_dsl_with_mode(source: &str, is_3d: bool) -> NativeCompileResult {
    let parsed = compile_desmos_dsl_with_mode(source, is_3d);
    let Some(document) = parsed.output else {
        return NativeCompileResult {
            ok: false,
            output: None,
            diagnostics: parsed.diagnostics,
        };
    };

    let mut diagnostics = parsed.diagnostics;
    let degree_mode = document
        .settings
        .as_ref()
        .and_then(|settings| settings.get("degreeMode"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let mut function_expression_ids = HashSet::new();
    let mut function_sources = HashMap::new();
    for expression in &document.expressions {
        let Some(id) = expression.get("id").and_then(Value::as_str) else {
            continue;
        };
        let Some(latex) = expression.get("latex").and_then(Value::as_str) else {
            continue;
        };
        let Some((name, parameter, body)) = parse_native_function_definition(latex) else {
            continue;
        };
        function_expression_ids.insert(id.to_string());
        if function_sources
            .insert(name.clone(), (parameter, body.to_string(), id.to_string()))
            .is_some()
        {
            let (line, col) = document.locations.get(id).copied().unwrap_or((1, 1));
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_DUPLICATE_FUNCTION",
                format!("Function '{name}' is defined more than once."),
                line,
                col,
                Some(id),
                Some("latex"),
            ));
        }
    }
    let function_names = function_sources.keys().cloned().collect::<HashSet<_>>();
    let mut variable_names = HashSet::new();
    let mut vector_sources = HashMap::new();
    for expression in &document.expressions {
        let Some(latex) = expression.get("latex").and_then(Value::as_str) else {
            continue;
        };
        if let Some((name, _)) =
            parse_native_variable_definition(latex, &function_names, &HashSet::new(), None)
        {
            variable_names.insert(name.clone());
        }
        if let Some((name, body)) = parse_native_vector_definition_source(latex) {
            vector_sources.insert(name, body.to_string());
        }
    }
    let mut vector_names = HashSet::new();
    for (name, body) in &vector_sources {
        let normalized = body
            .replace(r"\left", "")
            .replace(r"\right", "")
            .replace(r"\ ", "")
            .replace(r"\cdot", "*");
        let has_scaled_pair =
            native_coordinate_pair_indices(&normalized).is_some_and(|(open, close)| {
                !normalized[..open].trim().is_empty() && normalized[close + 1..].trim().is_empty()
            });
        if has_scaled_pair
            && super::compile_with_native_symbols(body, &function_names, &variable_names).is_err()
        {
            vector_names.insert(name.clone());
        }
    }
    loop {
        let newly_discovered = vector_sources
            .iter()
            .filter(|(name, _)| !vector_names.contains(*name))
            .filter(|(_, body)| {
                let normalized = normalize_native_vector_source(body);
                vector_names
                    .iter()
                    .any(|vector_name| contains_native_vector_reference(&normalized, vector_name))
            })
            .map(|(name, _)| name.clone())
            .collect::<Vec<_>>();
        if newly_discovered.is_empty() {
            break;
        }
        vector_names.extend(newly_discovered);
    }
    for name in &vector_names {
        variable_names.insert(format!("{name}.x"));
        variable_names.insert(format!("{name}.y"));
    }
    variable_names.extend(["x".to_string(), "y".to_string()]);
    let mut function_definitions = HashMap::new();
    for (name, (parameter, body, id)) in &function_sources {
        let (line, col) = document
            .locations
            .get(id.as_str())
            .copied()
            .unwrap_or((1, 1));
        let Some(ast) =
            super::compile_with_native_symbols(&body, &function_names, &variable_names).ok()
        else {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_FUNCTION",
                format!("The body of function '{name}' is not supported by the native renderer."),
                line,
                col,
                Some(id),
                Some("latex"),
            ));
            continue;
        };
        function_definitions.insert(name.clone(), (parameter.clone(), ast));
    }

    let mut expressions = Vec::new();
    let mut point_asts = HashMap::new();
    let mut sequence_asts = HashMap::new();
    let mut statistical_series = Vec::new();
    let mut field_series = Vec::new();
    for expression in &document.expressions {
        let Some(id) = expression.get("id").and_then(Value::as_str) else {
            continue;
        };
        let (line, col) = document.locations.get(id).copied().unwrap_or((1, 1));
        if function_expression_ids.contains(id) {
            let Some(latex) = expression.get("latex").and_then(Value::as_str) else {
                continue;
            };
            let Some((name, parameter, _)) = parse_native_function_definition(latex) else {
                continue;
            };
            let Some((_, body)) = function_definitions.get(&name) else {
                continue;
            };
            let ast = body
                .substitute_parameter(&parameter, &super::Expr::X)
                .expand_user_functions(&function_definitions, &mut Vec::new(), 0);
            let Ok(ast) = ast else {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_FUNCTION",
                    format!("Function '{name}' could not be expanded."),
                    line,
                    col,
                    Some(id),
                    Some("latex"),
                ));
                continue;
            };
            if ast.variable_usage() != (true, false) {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_FUNCTION",
                    format!("Function '{name}' must have one graphable independent parameter."),
                    line,
                    col,
                    Some(id),
                    Some("latex"),
                ));
                continue;
            }
            expressions.push(NativeGraphExpression {
                id: id.to_string(),
                latex: latex.to_string(),
                curve_kind: None,
                domain: None,
                x_domain: None,
                y_domain: None,
                z_domain: None,
                plane: None,
                independent_variable: Some("x"),
                variable_name: None,
                initial_value: None,
                slider_bounds: None,
                color: expression
                    .get("color")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                line_width: expression.get("lineWidth").and_then(Value::as_f64),
                line_style: expression
                    .get("lineStyle")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                line_opacity: expression.get("lineOpacity").and_then(Value::as_f64),
                fill: None,
                fill_opacity: None,
                point: None,
                point3: None,
                vector: None,
                vector3: None,
                transformed_vector: None,
                text: None,
                table_columns: None,
                table_series: None,
                point_style: None,
                point_size: None,
                point_opacity: None,
                show_label: expression.get("showLabel").and_then(Value::as_bool),
                label: expression
                    .get("label")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                label_scale: expression
                    .get("labelSize")
                    .and_then(Value::as_str)
                    .and_then(|value| value.parse::<f64>().ok())
                    .filter(|value| value.is_finite() && *value > 0.0),
                label_orientation: expression
                    .get("labelOrientation")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                visible: expression.get("hidden") != Some(&Value::Bool(true)),
                ast: Some(ast),
                parametric_ast: None,
                polar_ast: None,
                vector_ast: None,
                matrix_ast: None,
                surface_ast: None,
                implicit_ast: None,
                region_ast: None,
                domain_restrictions: Vec::new(),
                point3_ast: None,
                vector3_ast: None,
                line,
                col,
            });
            continue;
        }
        if let Some(expression_type) = expression.get("type").and_then(Value::as_str) {
            match expression_type {
                "point3" | "vector3" => {
                    if !is_3d {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_NATIVE_3D_MODE",
                            "3D points and vectors require 3D mode.",
                            line,
                            col,
                            Some(id),
                            Some("type"),
                        ));
                        continue;
                    }
                    let parse_coordinates = |key: &str| {
                        expression
                            .get(key)
                            .and_then(Value::as_str)
                            .and_then(|source| {
                                parse_native_coordinate_tuple(
                                    source,
                                    &function_names,
                                    &variable_names,
                                    &function_definitions,
                                )
                            })
                    };
                    let (point3_ast, vector3_ast) = if expression_type == "point3" {
                        if ["dir", "from", "to"]
                            .iter()
                            .any(|key| expression.get(*key).is_some())
                        {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_NATIVE_POINT3",
                                "A 3D point requires only an 'at=(x,y,z)' coordinate tuple.",
                                line,
                                col,
                                Some(id),
                                Some("at"),
                            ));
                            continue;
                        }
                        let Some(point) = parse_coordinates("at") else {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_NATIVE_POINT3",
                                "A 3D point must use 'at=(x,y,z)' with finite coordinates that do not depend on x or y.",
                                line,
                                col,
                                Some(id),
                                Some("at"),
                            ));
                            continue;
                        };
                        (Some(point), None)
                    } else {
                        let from = parse_coordinates("from");
                        let to = parse_coordinates("to");
                        let at = parse_coordinates("at");
                        let dir = parse_coordinates("dir");
                        let vector = match (from, to, at, dir) {
                            (Some(from), Some(to), None, None) => Some((from, to)),
                            (None, None, Some(at), Some(dir)) => {
                                let to = std::array::from_fn(|index| super::Expr::Binary {
                                    op: super::BinaryOp::Add,
                                    left: Box::new(at[index].clone()),
                                    right: Box::new(dir[index].clone()),
                                });
                                Some((at, to))
                            }
                            (None, None, None, Some(dir)) => {
                                Some((std::array::from_fn(|_| super::Expr::Number(0.0)), dir))
                            }
                            _ => None,
                        };
                        let Some(vector) = vector else {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_NATIVE_VECTOR3",
                                "A 3D vector must use from/to, at/dir, or dir alone; each tuple must contain three coordinates.",
                                line,
                                col,
                                Some(id),
                                Some("dir"),
                            ));
                            continue;
                        };
                        (None, Some(vector))
                    };

                    let point_style = expression_type == "point3";
                    expressions.push(NativeGraphExpression {
                        id: id.to_string(),
                        latex: String::new(),
                        curve_kind: None,
                        domain: None,
                        x_domain: None,
                        y_domain: None,
                        z_domain: None,
                        plane: None,
                        independent_variable: None,
                        variable_name: None,
                        initial_value: None,
                        slider_bounds: None,
                        color: expression
                            .get("color")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        line_width: (!point_style)
                            .then(|| expression.get("lineWidth").and_then(Value::as_f64))
                            .flatten(),
                        line_style: (!point_style)
                            .then(|| {
                                expression
                                    .get("lineStyle")
                                    .and_then(Value::as_str)
                                    .map(str::to_string)
                            })
                            .flatten(),
                        line_opacity: (!point_style)
                            .then(|| expression.get("lineOpacity").and_then(Value::as_f64))
                            .flatten(),
                        fill: None,
                        fill_opacity: None,
                        point: None,
                        point3: None,
                        vector: None,
                        vector3: None,
                        transformed_vector: None,
                        text: None,
                        table_columns: None,
                        table_series: None,
                        point_style: point_style
                            .then(|| {
                                expression
                                    .get("pointStyle")
                                    .and_then(Value::as_str)
                                    .map(str::to_string)
                            })
                            .flatten(),
                        point_size: point_style
                            .then(|| expression.get("pointSize").and_then(Value::as_f64))
                            .flatten(),
                        point_opacity: point_style
                            .then(|| expression.get("pointOpacity").and_then(Value::as_f64))
                            .flatten(),
                        show_label: expression.get("showLabel").and_then(Value::as_bool),
                        label: expression
                            .get("label")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        label_scale: expression
                            .get("labelSize")
                            .and_then(Value::as_str)
                            .and_then(|value| value.parse::<f64>().ok())
                            .filter(|value| value.is_finite() && *value > 0.0),
                        label_orientation: expression
                            .get("labelOrientation")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        visible: expression.get("hidden") != Some(&Value::Bool(true)),
                        ast: None,
                        parametric_ast: None,
                        polar_ast: None,
                        vector_ast: None,
                        matrix_ast: None,
                        surface_ast: None,
                        implicit_ast: None,
                        region_ast: None,
                        domain_restrictions: Vec::new(),
                        point3_ast,
                        vector3_ast,
                        line,
                        col,
                    });
                }
                "text" => {
                    let Some(text) = expression.get("text").and_then(Value::as_str) else {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_NATIVE_NOTE",
                            "A note is missing its plain-text content.",
                            line,
                            col,
                            Some(id),
                            Some("text"),
                        ));
                        continue;
                    };
                    expressions.push(NativeGraphExpression {
                        id: id.to_string(),
                        latex: String::new(),
                        curve_kind: None,
                        domain: None,
                        x_domain: None,
                        y_domain: None,
                        z_domain: None,
                        plane: expression
                            .get("plane")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        independent_variable: None,
                        variable_name: None,
                        initial_value: None,
                        slider_bounds: None,
                        color: None,
                        line_width: None,
                        line_style: None,
                        line_opacity: None,
                        fill: None,
                        fill_opacity: None,
                        point: None,
                        point3: None,
                        vector: None,
                        vector3: None,
                        transformed_vector: None,
                        text: Some(text.to_string()),
                        table_columns: None,
                        table_series: None,
                        point_style: None,
                        point_size: None,
                        point_opacity: None,
                        show_label: None,
                        label: None,
                        label_scale: None,
                        label_orientation: None,
                        visible: true,
                        ast: None,
                        parametric_ast: None,
                        polar_ast: None,
                        vector_ast: None,
                        matrix_ast: None,
                        surface_ast: None,
                        implicit_ast: None,
                        region_ast: None,
                        domain_restrictions: Vec::new(),
                        point3_ast: None,
                        vector3_ast: None,
                        line,
                        col,
                    });
                }
                "table" => {
                    let Some((table_columns, table_series, table_statistical, table_field)) =
                        compile_native_table(
                            expression,
                            id,
                            line,
                            col,
                            degree_mode,
                            &mut diagnostics,
                        )
                    else {
                        continue;
                    };
                    statistical_series.extend(table_statistical);
                    field_series.extend(table_field);
                    if !is_3d && expression.get("plane").is_some() {
                        diagnostics.push(diagnostic(
                            "warning",
                            "W_NATIVE_3D_PLANE",
                            "The 'plane' attribute is applied only in 3D mode.",
                            line,
                            col,
                            Some(id),
                            Some("plane"),
                        ));
                    }
                    expressions.push(NativeGraphExpression {
                        id: id.to_string(),
                        latex: String::new(),
                        curve_kind: None,
                        domain: None,
                        x_domain: None,
                        y_domain: None,
                        z_domain: None,
                        plane: expression
                            .get("plane")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        independent_variable: None,
                        variable_name: None,
                        initial_value: None,
                        slider_bounds: None,
                        color: expression
                            .get("color")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        line_width: None,
                        line_style: None,
                        line_opacity: None,
                        fill: None,
                        fill_opacity: None,
                        point: None,
                        point3: None,
                        vector: None,
                        vector3: None,
                        transformed_vector: None,
                        text: None,
                        table_columns: Some(table_columns),
                        table_series: Some(table_series),
                        point_style: None,
                        point_size: None,
                        point_opacity: None,
                        show_label: None,
                        label: None,
                        label_scale: None,
                        label_orientation: None,
                        visible: expression.get("hidden") != Some(&Value::Bool(true)),
                        ast: None,
                        parametric_ast: None,
                        polar_ast: None,
                        vector_ast: None,
                        matrix_ast: None,
                        surface_ast: None,
                        implicit_ast: None,
                        region_ast: None,
                        domain_restrictions: Vec::new(),
                        point3_ast: None,
                        vector3_ast: None,
                        line,
                        col,
                    });
                }
                unsupported_type => diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_UNSUPPORTED",
                    format!(
                        "The native renderer does not support '{unsupported_type}' expressions."
                    ),
                    line,
                    col,
                    Some(id),
                    Some("type"),
                )),
            }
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
        let is_surface = latex
            .split_once('=')
            .is_some_and(|(left, _)| left.trim() == "z")
            && expression.get("vector") != Some(&Value::Bool(true))
            && expression.get("complex") != Some(&Value::Bool(true))
            && (["xDomain", "yDomain", "zDomain"]
                .iter()
                .any(|key| expression.get(key).is_some())
                || super::compile_surface(latex)
                    .map_or(false, |ast| ast.variable_usage() != (false, false)));
        if is_surface {
            if !is_3d {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_3D_MODE",
                    "Surface expressions require 3D mode.",
                    line,
                    col,
                    Some(id),
                    Some("latex"),
                ));
                continue;
            }
            if expression.get("vector") == Some(&Value::Bool(true))
                || expression.get("complex") == Some(&Value::Bool(true))
                || expression.get("matrix").is_some()
                || expression.get("sliderBounds").is_some()
                || expression.get("plane").is_some()
            {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_SURFACE_OPTIONS",
                    "Surfaces cannot use vector, complex, matrix, slider, or plane attributes.",
                    line,
                    col,
                    Some(id),
                    None,
                ));
                continue;
            }
            let Ok(surface_ast) = super::compile_surface(latex) else {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_SURFACE",
                    "A surface must be written as z=f(x,y) using supported functions.",
                    line,
                    col,
                    Some(id),
                    Some("latex"),
                ));
                continue;
            };
            let parse_domain = |key: &str| {
                expression
                    .get(key)
                    .and_then(|value| parse_native_domain(value, degree_mode))
            };
            let x_domain = parse_domain("xDomain");
            let y_domain = parse_domain("yDomain");
            let z_domain = parse_domain("zDomain");
            if (expression.get("xDomain").is_some() && x_domain.is_none())
                || (expression.get("yDomain").is_some() && y_domain.is_none())
                || (expression.get("zDomain").is_some() && z_domain.is_none())
            {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_SURFACE_DOMAIN",
                    "Surface domains must contain finite numeric bounds with min < max.",
                    line,
                    col,
                    Some(id),
                    Some("xDomain"),
                ));
                continue;
            }
            expressions.push(NativeGraphExpression {
                id: id.to_string(),
                latex: latex.to_string(),
                curve_kind: None,
                domain: None,
                x_domain,
                y_domain,
                z_domain,
                plane: None,
                independent_variable: None,
                variable_name: None,
                initial_value: None,
                slider_bounds: None,
                color: expression
                    .get("color")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                line_width: None,
                line_style: None,
                line_opacity: None,
                fill: None,
                fill_opacity: None,
                point: None,
                point3: None,
                vector: None,
                vector3: None,
                transformed_vector: None,
                text: None,
                table_columns: None,
                table_series: None,
                point_style: None,
                point_size: None,
                point_opacity: None,
                show_label: None,
                label: None,
                label_scale: None,
                label_orientation: None,
                visible: expression.get("hidden") != Some(&Value::Bool(true)),
                ast: None,
                parametric_ast: None,
                polar_ast: None,
                vector_ast: None,
                matrix_ast: None,
                surface_ast: Some(surface_ast),
                implicit_ast: None,
                region_ast: None,
                domain_restrictions: Vec::new(),
                point3_ast: None,
                vector3_ast: None,
                line,
                col,
            });
            continue;
        }
        if ["xDomain", "yDomain", "zDomain"]
            .iter()
            .any(|key| expression.get(key).is_some())
        {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_SURFACE_DOMAIN",
                "xDomain, yDomain, and zDomain apply only to z=f(x,y) surfaces.",
                line,
                col,
                Some(id),
                Some("xDomain"),
            ));
            continue;
        }
        if !is_3d && expression.get("plane").is_some() {
            diagnostics.push(diagnostic(
                "warning",
                "W_NATIVE_3D_PLANE",
                "The 'plane' attribute is applied only in 3D mode.",
                line,
                col,
                Some(id),
                Some("plane"),
            ));
        }
        let is_vector = expression.get("vector") == Some(&Value::Bool(true));
        let is_complex = expression.get("complex") == Some(&Value::Bool(true));
        if is_vector && is_complex {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_VECTOR_KIND",
                "An expression cannot be both a vector and a complex number.",
                line,
                col,
                Some(id),
                Some("vector"),
            ));
            continue;
        }
        if expression.get("matrix").is_some() && !is_vector && !is_complex {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_MATRIX_VECTOR",
                "A 2×2 matrix can only be applied to a vector or complex number.",
                line,
                col,
                Some(id),
                Some("matrix"),
            ));
            continue;
        }
        if is_vector || is_complex {
            if expression.get("sliderBounds").is_some()
                || expression.get("parametricDomain").is_some()
                || expression.get("polarDomain").is_some()
            {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_VECTOR_OPTIONS",
                    "Vectors and complex numbers cannot use slider or curve-domain attributes.",
                    line,
                    col,
                    Some(id),
                    None,
                ));
                continue;
            }
            let Some(vector_ast) = parse_native_parametric(
                latex,
                &function_names,
                &variable_names,
                &function_definitions,
            ) else {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_VECTOR",
                    "Vectors and complex numbers must be coordinate pairs such as '\\left(2,1\\right)' and must not depend on x or y.",
                    line,
                    col,
                    Some(id),
                    Some("latex"),
                ));
                continue;
            };
            let matrix_ast = if let Some(matrix) = expression.get("matrix") {
                let Some(matrix_ast) = parse_native_matrix(matrix) else {
                    diagnostics.push(diagnostic(
                        "error",
                        "E_NATIVE_MATRIX",
                        "A matrix must contain four finite-compatible entries in row-major order and must not depend on x or y.",
                        line,
                        col,
                        Some(id),
                        Some("matrix"),
                    ));
                    continue;
                };
                Some(matrix_ast)
            } else {
                None
            };
            expressions.push(NativeGraphExpression {
                id: id.to_string(),
                latex: latex.to_string(),
                curve_kind: None,
                domain: None,
                x_domain: None,
                y_domain: None,
                z_domain: None,
                plane: expression
                    .get("plane")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                independent_variable: None,
                variable_name: None,
                initial_value: None,
                slider_bounds: None,
                color: expression
                    .get("color")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                line_width: expression.get("lineWidth").and_then(Value::as_f64),
                line_style: expression
                    .get("lineStyle")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                line_opacity: expression.get("lineOpacity").and_then(Value::as_f64),
                fill: None,
                fill_opacity: None,
                point: None,
                point3: None,
                vector: None,
                vector3: None,
                transformed_vector: None,
                text: None,
                table_columns: None,
                table_series: None,
                point_style: None,
                point_size: None,
                point_opacity: None,
                show_label: expression.get("showLabel").and_then(Value::as_bool),
                label: expression
                    .get("label")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                label_scale: expression
                    .get("labelSize")
                    .and_then(Value::as_str)
                    .and_then(|value| value.parse::<f64>().ok())
                    .filter(|value| value.is_finite() && *value > 0.0),
                label_orientation: expression
                    .get("labelOrientation")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                visible: expression.get("hidden") != Some(&Value::Bool(true)),
                ast: None,
                parametric_ast: None,
                polar_ast: None,
                vector_ast: Some(vector_ast),
                matrix_ast,
                surface_ast: None,
                implicit_ast: None,
                region_ast: None,
                domain_restrictions: Vec::new(),
                point3_ast: None,
                vector3_ast: None,
                line,
                col,
            });
            continue;
        }
        if let Some((name, body)) = parse_native_vector_definition_source(latex)
            .filter(|(name, _)| vector_names.contains(name))
        {
            if expression.get("sliderBounds").is_some() {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_VECTOR_OPTIONS",
                    "Vector definitions cannot use slider attributes; use scalar sliders in their coordinates.",
                    line,
                    col,
                    Some(id),
                    Some("slider"),
                ));
                continue;
            }
            let mut stack = vec![name.clone()];
            let Some(vector_ast) = parse_native_vector_source(
                body,
                &vector_sources,
                &vector_names,
                &function_names,
                &variable_names,
                &function_definitions,
                &mut stack,
            ) else {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_VECTOR_DEFINITION",
                    format!("Vector definition '{name}' is not a supported pair expression."),
                    line,
                    col,
                    Some(id),
                    Some("latex"),
                ));
                continue;
            };
            expressions.push(NativeGraphExpression {
                id: id.to_string(),
                latex: latex.to_string(),
                curve_kind: None,
                domain: None,
                x_domain: None,
                y_domain: None,
                z_domain: None,
                plane: None,
                independent_variable: None,
                variable_name: Some(name),
                initial_value: None,
                slider_bounds: None,
                color: None,
                line_width: None,
                line_style: None,
                line_opacity: None,
                fill: None,
                fill_opacity: None,
                point: None,
                point3: None,
                vector: None,
                vector3: None,
                transformed_vector: None,
                text: None,
                table_columns: None,
                table_series: None,
                point_style: None,
                point_size: None,
                point_opacity: None,
                show_label: None,
                label: None,
                label_scale: None,
                label_orientation: None,
                visible: false,
                ast: None,
                parametric_ast: None,
                polar_ast: None,
                vector_ast: Some(vector_ast),
                matrix_ast: None,
                surface_ast: None,
                implicit_ast: None,
                region_ast: None,
                domain_restrictions: Vec::new(),
                point3_ast: None,
                vector3_ast: None,
                line,
                col,
            });
            continue;
        }
        let variable_definition = if expression.get("parametricDomain").is_none()
            && expression.get("polarDomain").is_none()
        {
            parse_native_variable_definition(
                latex,
                &function_names,
                &variable_names,
                Some(&function_definitions),
            )
        } else {
            None
        };
        if let Some((variable_name, ast)) = variable_definition {
            if ast.variable_usage() != (false, false) {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_VARIABLE_DEFINITION",
                    "Shared variable definitions must not depend on x or y.",
                    line,
                    col,
                    Some(id),
                    Some("latex"),
                ));
                continue;
            }
            let slider_bounds = if let Some(bounds) = expression.get("sliderBounds") {
                match parse_native_slider_bounds(bounds, degree_mode) {
                    Some(bounds) => Some(bounds),
                    None => {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_NATIVE_SLIDER_BOUNDS",
                            "Slider bounds must be finite numeric constants with min < max and a positive optional step.",
                            line,
                            col,
                            Some(id),
                            Some("slider"),
                        ));
                        continue;
                    }
                }
            } else {
                None
            };
            expressions.push(NativeGraphExpression {
                id: id.to_string(),
                latex: latex.to_string(),
                curve_kind: None,
                domain: None,
                x_domain: None,
                y_domain: None,
                z_domain: None,
                plane: None,
                independent_variable: None,
                variable_name: Some(variable_name),
                initial_value: None,
                slider_bounds,
                color: expression
                    .get("color")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                line_width: None,
                line_style: None,
                line_opacity: None,
                fill: None,
                fill_opacity: None,
                point: None,
                point3: None,
                vector: None,
                vector3: None,
                transformed_vector: None,
                text: None,
                table_columns: None,
                table_series: None,
                point_style: None,
                point_size: None,
                point_opacity: None,
                show_label: None,
                label: None,
                label_scale: None,
                label_orientation: None,
                visible: false,
                ast: Some(ast),
                parametric_ast: None,
                polar_ast: None,
                vector_ast: None,
                matrix_ast: None,
                surface_ast: None,
                implicit_ast: None,
                region_ast: None,
                domain_restrictions: Vec::new(),
                point3_ast: None,
                vector3_ast: None,
                line,
                col,
            });
            continue;
        }
        if expression.get("sliderBounds").is_some() {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_SLIDER_DEFINITION_REQUIRED",
                "Native sliders are supported only on scalar definitions such as 'a=1'.",
                line,
                col,
                Some(id),
                Some("slider"),
            ));
            continue;
        }
        if let Some(sequence) = parse_native_sequence(
            latex,
            &function_names,
            &variable_names,
            &function_definitions,
        ) {
            if is_3d {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_3D_SEQUENCE",
                    "Discrete sequences are supported only in the native 2D renderer.",
                    line,
                    col,
                    Some(id),
                    Some("latex"),
                ));
                continue;
            }
            expressions.push(NativeGraphExpression {
                id: id.to_string(),
                latex: latex.to_string(),
                curve_kind: None,
                domain: None,
                x_domain: None,
                y_domain: None,
                z_domain: None,
                plane: None,
                independent_variable: None,
                variable_name: None,
                initial_value: None,
                slider_bounds: None,
                color: expression
                    .get("color")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                line_width: expression.get("lineWidth").and_then(Value::as_f64),
                line_style: expression
                    .get("lineStyle")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                line_opacity: expression.get("lineOpacity").and_then(Value::as_f64),
                fill: None,
                fill_opacity: None,
                point: None,
                point3: None,
                vector: None,
                vector3: None,
                transformed_vector: None,
                text: None,
                table_columns: None,
                table_series: None,
                point_style: expression
                    .get("pointStyle")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                point_size: expression.get("pointSize").and_then(Value::as_f64),
                point_opacity: expression.get("pointOpacity").and_then(Value::as_f64),
                show_label: expression.get("showLabel").and_then(Value::as_bool),
                label: expression
                    .get("label")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                label_scale: expression
                    .get("labelSize")
                    .and_then(Value::as_str)
                    .and_then(|value| value.parse::<f64>().ok())
                    .filter(|value| value.is_finite() && *value > 0.0),
                label_orientation: expression
                    .get("labelOrientation")
                    .and_then(Value::as_str)
                    .map(str::to_string),
                visible: expression.get("hidden") != Some(&Value::Bool(true)),
                ast: None,
                parametric_ast: None,
                polar_ast: None,
                vector_ast: None,
                matrix_ast: None,
                surface_ast: None,
                implicit_ast: None,
                region_ast: None,
                domain_restrictions: Vec::new(),
                point3_ast: None,
                vector3_ast: None,
                line,
                col,
            });
            sequence_asts.insert(id.to_string(), sequence);
            continue;
        }
        let parametric_domain = expression.get("parametricDomain");
        let polar_domain = expression.get("polarDomain");
        if parametric_domain.is_some() && polar_domain.is_some() {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_CURVE_DOMAIN",
                "An expression cannot use both parametricDomain and polarDomain.",
                line,
                col,
                Some(id),
                Some("parametricDomain"),
            ));
            continue;
        }
        let mut domain_restrictions = Vec::new();
        let mut implicit_ast = None;
        let mut region_ast = None;
        let (curve_kind, domain, ast, independent_variable, point_ast, parametric_ast, polar_ast) =
            if let Some(value) = parametric_domain {
                let Some(domain) = parse_native_domain(value, degree_mode) else {
                    diagnostics.push(diagnostic(
                        "error",
                        "E_NATIVE_CURVE_DOMAIN",
                        "Parametric domain bounds must be finite numeric constants with min < max.",
                        line,
                        col,
                        Some(id),
                        Some("parametricDomain"),
                    ));
                    continue;
                };
                let Some(parametric_ast) = parse_native_parametric(
                    latex,
                    &function_names,
                    &variable_names,
                    &function_definitions,
                ) else {
                    diagnostics.push(diagnostic(
                        "error",
                        "E_NATIVE_PARAMETRIC",
                        "Parametric curves must be a coordinate pair such as '\\left(t, t^2\\right)' and must not depend on x or y.",
                        line,
                        col,
                        Some(id),
                        Some("latex"),
                    ));
                    continue;
                };
                (
                    Some("parametric"),
                    Some(domain),
                    None,
                    None,
                    None,
                    Some(parametric_ast),
                    None,
                )
            } else if let Some(value) = polar_domain {
                let Some(domain) = parse_native_domain(value, degree_mode) else {
                    diagnostics.push(diagnostic(
                        "error",
                        "E_NATIVE_CURVE_DOMAIN",
                        "Polar domain bounds must be finite numeric constants with min < max.",
                        line,
                        col,
                        Some(id),
                        Some("polarDomain"),
                    ));
                    continue;
                };
                let Some(polar_ast) = parse_native_polar(
                    latex,
                    &function_names,
                    &variable_names,
                    &function_definitions,
                ) else {
                    diagnostics.push(diagnostic(
                        "error",
                        "E_NATIVE_POLAR",
                        "Polar curves must use a radius definition such as 'r=2\\cos(3\\theta)' and must not depend on x or y.",
                        line,
                        col,
                        Some(id),
                        Some("latex"),
                    ));
                    continue;
                };
                (
                    Some("polar"),
                    Some(domain),
                    None,
                    None,
                    None,
                    None,
                    Some(polar_ast),
                )
            } else {
                let normalized_latex = latex.replace(r"\ ", " ");
                let (curve_source, restriction_sources) = if normalized_latex.contains(r"\{") {
                    match extract_native_domain_restrictions(&normalized_latex) {
                        Ok((curve, restrictions)) => (curve, restrictions),
                        Err(()) => {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_NATIVE_DOMAIN_RESTRICTION",
                                "A domain restriction is missing its closing brace.",
                                line,
                                col,
                                Some(id),
                                Some("latex"),
                            ));
                            continue;
                        }
                    }
                } else {
                    (normalized_latex, Vec::new())
                };
                let inequality = match parse_native_inequality(
                    &curve_source,
                    &function_names,
                    &variable_names,
                    &function_definitions,
                ) {
                    Ok(inequality) => inequality,
                    Err(()) => {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_NATIVE_INEQUALITY",
                            "Native inequality regions must bound y with one supported comparison or a monotone chain of two comparisons.",
                            line,
                            col,
                            Some(id),
                            Some("latex"),
                        ));
                        continue;
                    }
                };
                if let Some(inequality) = inequality {
                    if is_3d {
                        diagnostics.push(diagnostic(
                            "error",
                            "E_NATIVE_3D_INEQUALITY",
                            "Inequality regions are supported only in the native 2D renderer.",
                            line,
                            col,
                            Some(id),
                            Some("latex"),
                        ));
                        continue;
                    }
                    if !restriction_sources.is_empty() {
                        let Some(restrictions) = parse_native_domain_restrictions(
                            &restriction_sources,
                            "x",
                            &function_names,
                            &variable_names,
                            &function_definitions,
                        ) else {
                            diagnostics.push(diagnostic(
                                "error",
                                "E_NATIVE_DOMAIN_RESTRICTION",
                                "Native inequality domain restrictions must compare x with a supported scalar bound.",
                                line,
                                col,
                                Some(id),
                                Some("latex"),
                            ));
                            continue;
                        };
                        domain_restrictions = restrictions;
                    }
                    region_ast = Some(inequality);
                    (Some("inequality"), None, None, None, None, None, None)
                } else {
                    match super::compile_curve_with_user_functions(
                        &curve_source,
                        &function_names,
                        &variable_names,
                    )
                    .and_then(|(ast, independent_variable)| {
                        ast.expand_user_functions(&function_definitions, &mut Vec::new(), 0)
                            .map(|ast| (ast, independent_variable))
                    }) {
                        Ok((ast, independent_variable)) => {
                            if !restriction_sources.is_empty() {
                                let Some(restrictions) = parse_native_domain_restrictions(
                                    &restriction_sources,
                                    independent_variable,
                                    &function_names,
                                    &variable_names,
                                    &function_definitions,
                                ) else {
                                    diagnostics.push(diagnostic(
                                        "error",
                                        "E_NATIVE_DOMAIN_RESTRICTION",
                                        "Native domain restrictions must compare the plotted variable with a supported scalar bound.",
                                        line,
                                        col,
                                        Some(id),
                                        Some("latex"),
                                    ));
                                    continue;
                                };
                                domain_restrictions = restrictions;
                            }
                            (
                                None,
                                None,
                                Some(ast),
                                Some(independent_variable),
                                None,
                                None,
                                None,
                            )
                        }
                        Err(_) => {
                            if let Some(ast) = parse_native_implicit(
                                latex,
                                &function_names,
                                &variable_names,
                                &function_definitions,
                            ) {
                                implicit_ast = Some(ast);
                                (Some("implicit"), None, None, None, None, None, None)
                            } else {
                                match parse_native_point(
                                    &curve_source,
                                    &function_names,
                                    &variable_names,
                                    &function_definitions,
                                ) {
                                    Some(point) => {
                                        if !restriction_sources.is_empty() {
                                            let Some(restrictions) =
                                                parse_native_domain_restrictions(
                                                    &restriction_sources,
                                                    "x",
                                                    &function_names,
                                                    &variable_names,
                                                    &function_definitions,
                                                )
                                            else {
                                                diagnostics.push(diagnostic(
                                                    "error",
                                                    "E_NATIVE_DOMAIN_RESTRICTION",
                                                    "Native point restrictions must use supported scalar comparisons.",
                                                    line,
                                                    col,
                                                    Some(id),
                                                    Some("latex"),
                                                ));
                                                continue;
                                            };
                                            domain_restrictions = restrictions;
                                        }
                                        (None, None, None, None, Some(point), None, None)
                                    }
                                    None => {
                                        diagnostics.push(diagnostic(
                                            "error",
                                            "E_NATIVE_EXPRESSION",
                                            "This expression is not supported by the native Rust graph renderer yet.",
                                            line,
                                            col,
                                            Some(id),
                                            Some("latex"),
                                        ));
                                        continue;
                                    }
                                }
                            }
                        }
                    }
                }
            };

        let is_point = point_ast.is_some();
        let point_style_fields = ["pointStyle", "pointSize", "pointOpacity"];
        let curve_style_fields = ["lineWidth", "lineStyle", "lineOpacity"];
        let shared_fields = [
            "id",
            "latex",
            "color",
            "hidden",
            "showLabel",
            "label",
            "labelSize",
            "labelOrientation",
            "parametricDomain",
            "polarDomain",
            "xDomain",
            "yDomain",
            "zDomain",
            "plane",
            "vector",
            "complex",
            "matrix",
        ];
        for field in expression.as_object().into_iter().flat_map(Map::keys) {
            let supported = shared_fields.contains(&field.as_str())
                || field == "sliderBounds"
                || (is_point && point_style_fields.contains(&field.as_str()))
                || (!is_point && curve_style_fields.contains(&field.as_str()));
            if !supported {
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
        let label_scale = expression
            .get("labelSize")
            .and_then(Value::as_str)
            .and_then(|value| value.parse::<f64>().ok())
            .filter(|value| value.is_finite() && *value > 0.0);
        if expression.get("labelSize").is_some() && label_scale.is_none() {
            diagnostics.push(diagnostic(
                "warning",
                "W_NATIVE_LABEL_SIZE_UNSUPPORTED",
                "The native renderer supports positive numeric labelSize values as scale factors.",
                line,
                col,
                Some(id),
                Some("labelSize"),
            ));
        }
        expressions.push(NativeGraphExpression {
            id: id.to_string(),
            latex: latex.to_string(),
            curve_kind,
            domain,
            x_domain: None,
            y_domain: None,
            z_domain: None,
            plane: expression
                .get("plane")
                .and_then(Value::as_str)
                .map(str::to_string),
            independent_variable: if is_point { None } else { independent_variable },
            variable_name: None,
            initial_value: None,
            slider_bounds: None,
            color: expression
                .get("color")
                .and_then(Value::as_str)
                .map(str::to_string),
            line_width: (!is_point)
                .then(|| expression.get("lineWidth").and_then(Value::as_f64))
                .flatten(),
            line_style: (!is_point)
                .then(|| {
                    expression
                        .get("lineStyle")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                })
                .flatten(),
            line_opacity: (!is_point)
                .then(|| expression.get("lineOpacity").and_then(Value::as_f64))
                .flatten(),
            fill: expression.get("fill").and_then(bool_value),
            fill_opacity: expression.get("fillOpacity").and_then(Value::as_f64),
            point: None,
            point3: None,
            vector: None,
            vector3: None,
            transformed_vector: None,
            text: None,
            table_columns: None,
            table_series: None,
            point_style: is_point
                .then(|| {
                    expression
                        .get("pointStyle")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                })
                .flatten(),
            point_size: is_point
                .then(|| expression.get("pointSize").and_then(Value::as_f64))
                .flatten(),
            point_opacity: is_point
                .then(|| expression.get("pointOpacity").and_then(Value::as_f64))
                .flatten(),
            show_label: expression.get("showLabel").and_then(Value::as_bool),
            label: expression
                .get("label")
                .and_then(Value::as_str)
                .map(str::to_string),
            label_scale,
            label_orientation: expression
                .get("labelOrientation")
                .and_then(Value::as_str)
                .map(str::to_string),
            visible: expression.get("hidden") != Some(&Value::Bool(true)),
            ast,
            parametric_ast,
            polar_ast,
            vector_ast: None,
            matrix_ast: None,
            surface_ast: None,
            implicit_ast,
            region_ast,
            domain_restrictions,
            point3_ast: None,
            vector3_ast: None,
            line,
            col,
        });
        if let Some(point_ast) = point_ast {
            point_asts.insert(id.to_string(), point_ast);
        }
    }

    let mut native_settings = NativeGraphSettings::default();
    let mut unsupported_settings = Vec::new();
    if let Some(settings) = &document.settings {
        for (key, value) in settings {
            match key.as_str() {
                "xAxisArrowMode" => {
                    native_settings.x_axis_arrow_mode = value.as_str().map(str::to_string);
                }
                "yAxisArrowMode" => {
                    native_settings.y_axis_arrow_mode = value.as_str().map(str::to_string);
                }
                "xAxisLabel" => {
                    native_settings.x_axis_label = value.as_str().map(str::to_string);
                }
                "yAxisLabel" => {
                    native_settings.y_axis_label = value.as_str().map(str::to_string);
                }
                "degreeMode" => native_settings.degree_mode = value.as_bool(),
                "theme" => native_settings.theme = value.as_str().map(str::to_string),
                _ => unsupported_settings.push(key.clone()),
            }
        }
        if !unsupported_settings.is_empty() {
            diagnostics.push(diagnostic(
                "warning",
                "W_NATIVE_SETTINGS_UNSUPPORTED",
                format!(
                    "The native renderer does not apply these graph settings: {}.",
                    unsupported_settings.join(", ")
                ),
                1,
                1,
                None,
                Some("settings"),
            ));
        }
    }
    let mut native_options = NativeGraphOptions::default();
    let mut unsupported_options = Vec::new();
    if let Some(options) = &document.options {
        for (key, value) in options {
            let Some(enabled) = value.as_bool() else {
                unsupported_options.push(key.clone());
                continue;
            };
            match key.as_str() {
                "keypad" => native_options.keypad = Some(enabled),
                "zoomButtons" => native_options.zoom_buttons = Some(enabled),
                "graphpaper" => native_options.graphpaper = Some(enabled),
                "expressions" => native_options.expressions = Some(enabled),
                "settingsMenu" => native_options.settings_menu = Some(enabled),
                "border" => native_options.border = Some(enabled),
                "lockViewport" => native_options.lock_viewport = Some(enabled),
                "pointsOfInterest" => native_options.points_of_interest = Some(enabled),
                "singleVariableSolutions" => native_options.single_variable_solutions = Some(enabled),
                "expressionsCollapsed" => native_options.expressions_collapsed = Some(enabled),
                _ => unsupported_options.push(key.clone()),
            }
        }
        if !unsupported_options.is_empty() {
            diagnostics.push(diagnostic(
                "warning",
                "W_NATIVE_OPTIONS_UNSUPPORTED",
                format!(
                    "The native renderer does not apply these Desmos calculator options: {}.",
                    unsupported_options.join(", ")
                ),
                1,
                1,
                None,
                Some("options"),
            ));
        }
    }

    let settings = (!matches!(
        (
            &native_settings.x_axis_arrow_mode,
            &native_settings.y_axis_arrow_mode,
            &native_settings.x_axis_label,
            &native_settings.y_axis_label,
            native_settings.degree_mode
        ),
        (None, None, None, None, None)
    ))
    .then_some(native_settings);
    let ok = !diagnostics.iter().any(|entry| entry.severity == "error");
    NativeCompileResult {
        ok,
        output: ok.then_some(NativeGraphDocument {
            expressions,
            settings,
            options: Some(native_options),
            bounds: document.bounds,
            statistical_series,
            field_series,
            point_asts,
            sequence_asts,
        }),
        diagnostics,
    }
}

fn resolve_native_variables(
    document: &mut NativeGraphDocument,
    overrides: &HashMap<String, f64>,
    degree_mode: bool,
    diagnostics: &mut Vec<Diagnostic>,
) -> Option<HashMap<String, f64>> {
    let mut definition_indexes = HashMap::new();
    let mut vector_component_names = HashSet::new();
    for (index, expression) in document.expressions.iter().enumerate() {
        let Some(name) = expression.variable_name.as_deref() else {
            continue;
        };
        if expression.vector_ast.is_some() {
            vector_component_names.insert(format!("{name}.x"));
            vector_component_names.insert(format!("{name}.y"));
        }
        if let Some(first_index) = definition_indexes.insert(name.to_string(), index) {
            let first = &document.expressions[first_index];
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_DUPLICATE_VARIABLE",
                format!(
                    "Variable '{name}' is defined more than once (first on line {}).",
                    first.line
                ),
                expression.line,
                expression.col,
                Some(&expression.id),
                Some("latex"),
            ));
        }
    }

    for (name, value) in overrides {
        match definition_indexes
            .get(name)
            .map(|index| &document.expressions[*index])
        {
            Some(expression) if expression.slider_bounds.is_some() => {
                let bounds = expression.slider_bounds.as_ref().unwrap();
                if !value.is_finite() || *value < bounds.min || *value > bounds.max {
                    diagnostics.push(diagnostic(
                        "error",
                        "E_NATIVE_SLIDER_VALUE",
                        format!("Slider value for '{name}' must be within its configured bounds."),
                        expression.line,
                        expression.col,
                        Some(&expression.id),
                        Some("slider"),
                    ));
                }
            }
            Some(expression) => diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_NOT_SLIDER",
                format!("'{name}' is not a slider variable."),
                expression.line,
                expression.col,
                Some(&expression.id),
                Some("slider"),
            )),
            None => diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_UNKNOWN_SLIDER",
                format!("No variable definition exists for slider '{name}'."),
                1,
                1,
                None,
                Some("slider"),
            )),
        }
    }

    for expression in &document.expressions {
        let parameter = match expression.curve_kind {
            Some("parametric") => Some("t"),
            Some("polar") => Some("theta"),
            _ => None,
        };
        if let Some(parameter) = parameter.filter(|name| definition_indexes.contains_key(*name)) {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_PARAMETER_DEFINITION",
                format!("'{parameter}' is reserved as the parameter of this curve."),
                expression.line,
                expression.col,
                Some(&expression.id),
                Some("latex"),
            ));
        }
        let mut references = HashSet::new();
        if let Some(ast) = expression.ast.as_ref() {
            ast.referenced_variables(&mut references);
        }
        if let Some((x_ast, y_ast)) = expression.parametric_ast.as_ref() {
            x_ast.referenced_variables(&mut references);
            y_ast.referenced_variables(&mut references);
        }
        if let Some(ast) = expression.polar_ast.as_ref() {
            ast.referenced_variables(&mut references);
        }
        if let Some(ast) = expression.surface_ast.as_ref() {
            ast.referenced_variables(&mut references);
        }
        if let Some(ast) = expression.implicit_ast.as_ref() {
            ast.referenced_variables(&mut references);
        }
        for restriction in &expression.domain_restrictions {
            restriction.bound.referenced_variables(&mut references);
            if let Some(condition_rhs) = restriction.condition_rhs.as_ref() {
                condition_rhs.referenced_variables(&mut references);
            }
        }
        if let Some(region) = expression.region_ast.as_ref() {
            if let Some(lower) = region.lower.as_ref() {
                lower.referenced_variables(&mut references);
            }
            if let Some(upper) = region.upper.as_ref() {
                upper.referenced_variables(&mut references);
            }
        }
        if let Some((x_ast, y_ast)) = expression.vector_ast.as_ref() {
            x_ast.referenced_variables(&mut references);
            y_ast.referenced_variables(&mut references);
        }
        if let Some(sequence) = document.sequence_asts.get(&expression.id) {
            sequence.x.referenced_variables(&mut references);
            sequence.y.referenced_variables(&mut references);
            sequence.start.referenced_variables(&mut references);
            sequence.end.referenced_variables(&mut references);
            references.remove(&sequence.index);
        }
        if let Some(coordinates) = expression.point3_ast.as_ref() {
            for coordinate in coordinates {
                coordinate.referenced_variables(&mut references);
            }
        }
        if let Some((from, to)) = expression.vector3_ast.as_ref() {
            for coordinate in from.iter().chain(to) {
                coordinate.referenced_variables(&mut references);
            }
        }
        if let Some((x_ast, y_ast)) = document.point_asts.get(&expression.id) {
            x_ast.referenced_variables(&mut references);
            y_ast.referenced_variables(&mut references);
        }
        if let Some(matrix_ast) = expression.matrix_ast.as_ref() {
            for entry in matrix_ast {
                entry.referenced_variables(&mut references);
            }
        }
        for name in references {
            if parameter == Some(name.as_str()) {
                continue;
            }
            if !definition_indexes.contains_key(&name) && !vector_component_names.contains(&name) {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_UNDEFINED_VARIABLE",
                    format!("Variable '{name}' has no definition in this DSL graph."),
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("latex"),
                ));
            }
        }
    }
    if diagnostics.iter().any(|entry| entry.severity == "error") {
        return None;
    }

    let mut values = HashMap::new();
    for (name, index) in &definition_indexes {
        let expression = &document.expressions[*index];
        if expression.slider_bounds.is_none() {
            continue;
        }
        let Some(ast) = expression.ast.as_ref() else {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_SLIDER_INITIAL_VALUE",
                "A slider must have a scalar initial value.",
                expression.line,
                expression.col,
                Some(&expression.id),
                Some("latex"),
            ));
            continue;
        };
        let mut references = HashSet::new();
        ast.referenced_variables(&mut references);
        if !references.is_empty() || ast.variable_usage() != (false, false) {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_SLIDER_INITIAL_VALUE",
                "A slider must be initialized with a constant value.",
                expression.line,
                expression.col,
                Some(&expression.id),
                Some("latex"),
            ));
            continue;
        }
        let initial_value = ast.evaluate_with_angle_mode(0.0, degree_mode);
        let bounds = expression.slider_bounds.as_ref()?;
        let value = overrides.get(name).copied().unwrap_or(initial_value);
        if !value.is_finite() || value < bounds.min || value > bounds.max {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_SLIDER_VALUE",
                format!(
                    "Initial slider value for '{name}' must be within [{}, {}].",
                    bounds.min, bounds.max
                ),
                expression.line,
                expression.col,
                Some(&expression.id),
                Some("slider"),
            ));
        } else {
            values.insert(name.clone(), value);
        }
    }

    for _ in 0..definition_indexes.len() {
        let mut changed = false;
        for (name, index) in &definition_indexes {
            if values.contains_key(name) {
                continue;
            }
            let expression = &document.expressions[*index];
            if let Some((x_ast, y_ast)) = expression
                .vector_ast
                .as_ref()
                .filter(|_| expression.variable_name.is_some())
            {
                let mut references = HashSet::new();
                x_ast.referenced_variables(&mut references);
                y_ast.referenced_variables(&mut references);
                if references
                    .iter()
                    .all(|reference| values.contains_key(reference))
                {
                    let x = x_ast.evaluate_with_variables(0.0, &values, degree_mode);
                    let y = y_ast.evaluate_with_variables(0.0, &values, degree_mode);
                    if x.is_finite() && y.is_finite() {
                        values.insert(format!("{name}.x"), x);
                        values.insert(format!("{name}.y"), y);
                        changed = true;
                    }
                }
                continue;
            }
            let Some(ast) = expression.ast.as_ref() else {
                continue;
            };
            let mut references = HashSet::new();
            ast.referenced_variables(&mut references);
            if references
                .iter()
                .all(|reference| values.contains_key(reference))
            {
                let value = ast.evaluate_with_variables(0.0, &values, degree_mode);
                if value.is_finite() {
                    values.insert(name.clone(), value);
                    changed = true;
                }
            }
        }
        if !changed {
            break;
        }
    }

    for (name, index) in &definition_indexes {
        let expression = &document.expressions[*index];
        let definition_is_resolved = if expression.vector_ast.is_some() {
            values.contains_key(&format!("{name}.x")) && values.contains_key(&format!("{name}.y"))
        } else {
            values.contains_key(name)
        };
        if !definition_is_resolved {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_VARIABLE_CYCLE",
                format!("Variable '{name}' depends on a circular or undefined definition."),
                expression.line,
                expression.col,
                Some(&expression.id),
                Some("latex"),
            ));
        }
    }
    if diagnostics.iter().any(|entry| entry.severity == "error") {
        return None;
    }

    for expression in &mut document.expressions {
        if let Some(name) = expression.variable_name.as_deref() {
            expression.initial_value = values.get(name).copied();
        }
        if let Some((x_ast, y_ast)) = document.point_asts.get(&expression.id) {
            let x = x_ast.evaluate_with_variables(0.0, &values, degree_mode);
            let y = y_ast.evaluate_with_variables(0.0, &values, degree_mode);
            if x.is_finite() && y.is_finite() {
                if expression
                    .domain_restrictions
                    .iter()
                    .all(|restriction| restriction.contains(x, y, &values, degree_mode))
                {
                    expression.point = Some(NativePoint { x, y });
                }
            } else {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_POINT_VALUE",
                    "Point coordinates must evaluate to finite numbers.",
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("latex"),
                ));
            }
        }
        if let Some(coordinates) = expression.point3_ast.as_ref() {
            let point: [f64; 3] = std::array::from_fn(|index| {
                coordinates[index].evaluate_with_variables(0.0, &values, degree_mode)
            });
            if point.iter().all(|value| value.is_finite()) {
                expression.point3 = Some(NativePoint3 {
                    x: point[0],
                    y: point[1],
                    z: point[2],
                });
            } else {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_POINT3_VALUE",
                    "3D point coordinates must evaluate to finite numbers.",
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("at"),
                ));
            }
        }
        if let Some((from, to)) = expression.vector3_ast.as_ref() {
            let evaluate = |coordinates: &[super::Expr; 3]| -> [f64; 3] {
                std::array::from_fn(|index| {
                    coordinates[index].evaluate_with_variables(0.0, &values, degree_mode)
                })
            };
            let from_values = evaluate(from);
            let to_values = evaluate(to);
            if from_values
                .iter()
                .chain(&to_values)
                .all(|value| value.is_finite())
            {
                expression.vector3 = Some(NativeVector3 {
                    from: NativePoint3 {
                        x: from_values[0],
                        y: from_values[1],
                        z: from_values[2],
                    },
                    to: NativePoint3 {
                        x: to_values[0],
                        y: to_values[1],
                        z: to_values[2],
                    },
                });
            } else {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_VECTOR3_VALUE",
                    "3D vector coordinates must evaluate to finite numbers.",
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("dir"),
                ));
            }
        }
        let Some((x_ast, y_ast)) = expression.vector_ast.as_ref() else {
            continue;
        };
        let x = x_ast.evaluate_with_variables(0.0, &values, degree_mode);
        let y = y_ast.evaluate_with_variables(0.0, &values, degree_mode);
        if !x.is_finite() || !y.is_finite() {
            diagnostics.push(diagnostic(
                "error",
                "E_NATIVE_VECTOR_VALUE",
                "Vector coordinates must evaluate to finite numbers.",
                expression.line,
                expression.col,
                Some(&expression.id),
                Some("latex"),
            ));
            continue;
        }
        expression.vector = Some(NativePoint { x, y });
        if let Some(matrix_ast) = expression.matrix_ast.as_ref() {
            let matrix: [f64; 4] = std::array::from_fn(|index| {
                matrix_ast[index].evaluate_with_variables(0.0, &values, degree_mode)
            });
            if matrix.iter().any(|entry| !entry.is_finite()) {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_MATRIX_VALUE",
                    "Matrix entries must evaluate to finite numbers.",
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("matrix"),
                ));
                continue;
            }
            let transformed_x = matrix[0] * x + matrix[1] * y;
            let transformed_y = matrix[2] * x + matrix[3] * y;
            if !transformed_x.is_finite() || !transformed_y.is_finite() {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_TRANSFORM_VALUE",
                    "The matrix transformation produced non-finite coordinates.",
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("matrix"),
                ));
                continue;
            }
            expression.transformed_vector = Some(NativePoint {
                x: transformed_x,
                y: transformed_y,
            });
        }
    }
    if diagnostics.iter().any(|entry| entry.severity == "error") {
        return None;
    }
    Some(values)
}

fn sample_inequality_region(
    id: &str,
    inequality: &NativeInequality,
    restrictions: &[NativeDomainRestriction],
    x_bounds: (f64, f64),
    y_bounds: (f64, f64),
    sample_count: usize,
    variables: &HashMap<String, f64>,
    degree_mode: bool,
    x_log_scale: bool,
) -> NativeRegionSample {
    let x_values = (0..sample_count)
        .map(|index| {
            super::sample_coordinate(
                x_bounds.0,
                x_bounds.1,
                index as f64 / (sample_count - 1) as f64,
                x_log_scale,
            )
        })
        .collect::<Vec<_>>();
    let mut lower_values = Vec::with_capacity(sample_count);
    let mut upper_values = Vec::with_capacity(sample_count);

    for &x in &x_values {
        let lower = inequality.lower.as_ref().map_or(y_bounds.0, |expression| {
            expression.evaluate_with_xy(x, 0.0, variables, degree_mode)
        });
        let upper = inequality.upper.as_ref().map_or(y_bounds.1, |expression| {
            expression.evaluate_with_xy(x, 0.0, variables, degree_mode)
        });
        let in_domain = restrictions
            .iter()
            .all(|restriction| restriction.contains(x, 0.0, variables, degree_mode));
        if in_domain && lower.is_finite() && upper.is_finite() && lower <= upper {
            lower_values.push(Some(lower));
            upper_values.push(Some(upper));
        } else {
            lower_values.push(None);
            upper_values.push(None);
        }
    }

    NativeRegionSample {
        id: id.to_string(),
        x_values,
        lower_values,
        upper_values,
        lower_boundary: inequality.lower.is_some(),
        upper_boundary: inequality.upper.is_some(),
        lower_inclusive: inequality.lower_inclusive.unwrap_or(true),
        upper_inclusive: inequality.upper_inclusive.unwrap_or(true),
    }
}

fn sample_implicit_contour(
    ast: &super::Expr,
    x_bounds: (f64, f64),
    y_bounds: (f64, f64),
    sample_count: usize,
    variables: &HashMap<String, f64>,
    degree_mode: bool,
    x_log_scale: bool,
    y_log_scale: bool,
) -> Vec<Option<NativePoint>> {
    let resolution = ((sample_count as f64).sqrt().ceil() as usize * 3).clamp(48, 128);
    let x_values = (0..resolution)
        .map(|index| {
            super::sample_coordinate(
                x_bounds.0,
                x_bounds.1,
                index as f64 / (resolution - 1) as f64,
                x_log_scale,
            )
        })
        .collect::<Vec<_>>();
    let y_values = (0..resolution)
        .map(|index| {
            super::sample_coordinate(
                y_bounds.0,
                y_bounds.1,
                index as f64 / (resolution - 1) as f64,
                y_log_scale,
            )
        })
        .collect::<Vec<_>>();
    let mut points = Vec::new();

    for row in 0..resolution - 1 {
        for column in 0..resolution - 1 {
            let corners = [
                (x_values[column], y_values[row]),
                (x_values[column + 1], y_values[row]),
                (x_values[column + 1], y_values[row + 1]),
                (x_values[column], y_values[row + 1]),
            ];
            let values = corners.map(|(x, y)| ast.evaluate_with_xy(x, y, variables, degree_mode));
            if values.iter().any(|value| !value.is_finite()) {
                continue;
            }

            let mut intersections = Vec::with_capacity(4);
            for edge in 0..4 {
                let next = (edge + 1) % 4;
                let start_value = values[edge];
                let end_value = values[next];
                if !((start_value <= 0.0 && end_value > 0.0)
                    || (start_value > 0.0 && end_value <= 0.0))
                {
                    continue;
                }
                let scale = start_value
                    .abs()
                    .max(end_value.abs())
                    .max(f64::MIN_POSITIVE);
                let start_scaled = start_value / scale;
                let end_scaled = end_value / scale;
                let fraction = start_scaled / (start_scaled - end_scaled);
                let (start_x, start_y) = corners[edge];
                let (end_x, end_y) = corners[next];
                let point = NativePoint {
                    x: start_x + fraction * (end_x - start_x),
                    y: start_y + fraction * (end_y - start_y),
                };
                let tolerance = (x_bounds.1 - x_bounds.0)
                    .abs()
                    .max((y_bounds.1 - y_bounds.0).abs())
                    * 1e-10;
                if intersections.iter().all(|existing: &NativePoint| {
                    (existing.x - point.x).abs() > tolerance
                        || (existing.y - point.y).abs() > tolerance
                }) {
                    intersections.push(point);
                }
            }

            let mut add_segment = |first: usize, second: usize| {
                points.push(Some(intersections[first].clone()));
                points.push(Some(intersections[second].clone()));
                points.push(None);
            };
            match intersections.len() {
                2 => add_segment(0, 1),
                3 => {
                    let mut closest = (0, 1, f64::INFINITY);
                    for first in 0..3 {
                        for second in first + 1..3 {
                            let distance = (intersections[first].x - intersections[second].x)
                                .hypot(intersections[first].y - intersections[second].y);
                            if distance < closest.2 {
                                closest = (first, second, distance);
                            }
                        }
                    }
                    add_segment(closest.0, closest.1);
                }
                4 => {
                    let center_x = corners.iter().map(|corner| corner.0).sum::<f64>() / 4.0;
                    let center_y = corners.iter().map(|corner| corner.1).sum::<f64>() / 4.0;
                    let center_value =
                        ast.evaluate_with_xy(center_x, center_y, variables, degree_mode);
                    if (center_value <= 0.0) == (values[0] <= 0.0) {
                        add_segment(0, 1);
                        add_segment(2, 3);
                    } else {
                        add_segment(0, 3);
                        add_segment(1, 2);
                    }
                }
                _ => {}
            }
        }
    }

    points
}

pub fn sample_native_desmos_dsl(
    source: &str,
    x_min: f64,
    x_max: f64,
    y_min: f64,
    y_max: f64,
    sample_count: usize,
    options: NativeSampleOptions<'_>,
) -> NativeSampleResult {
    if !x_min.is_finite()
        || !x_max.is_finite()
        || x_min >= x_max
        || !y_min.is_finite()
        || !y_max.is_finite()
        || y_min >= y_max
        || !(2..=super::MAX_SAMPLES).contains(&sample_count)
    {
        return NativeSampleResult {
            ok: false,
            output: None,
            samples: Vec::new(),
            paths: Vec::new(),
            surfaces: Vec::new(),
            regions: Vec::new(),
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

    let compiled = compile_native_desmos_dsl_with_mode(source, options.is_3d);
    let Some(mut document) = compiled.output else {
        return NativeSampleResult {
            ok: false,
            output: None,
            samples: Vec::new(),
            paths: Vec::new(),
            surfaces: Vec::new(),
            regions: Vec::new(),
            diagnostics: compiled.diagnostics,
        };
    };
    let mut diagnostics = compiled.diagnostics;
    let (x_min, x_max, y_min, y_max) = if options.use_document_bounds {
        document
            .bounds
            .as_ref()
            .map_or((x_min, x_max, y_min, y_max), |bounds| {
                (
                    bounds.left.unwrap_or(x_min),
                    bounds.right.unwrap_or(x_max),
                    bounds.bottom.unwrap_or(y_min),
                    bounds.top.unwrap_or(y_max),
                )
            })
    } else {
        (x_min, x_max, y_min, y_max)
    };
    if options.z_log_scale
        && document
            .bounds
            .as_ref()
            .and_then(|bounds| bounds.z_min)
            .is_some_and(|minimum| minimum <= 0.0)
    {
        return NativeSampleResult {
            ok: false,
            output: None,
            samples: Vec::new(),
            paths: Vec::new(),
            surfaces: Vec::new(),
            regions: Vec::new(),
            diagnostics: vec![diagnostic(
                "error",
                "E_LOG_RANGE",
                "A logarithmic Z axis requires a positive '%view' Z minimum.",
                1,
                1,
                None,
                Some("bounds"),
            )],
        };
    }
    let degree_mode = document
        .settings
        .as_ref()
        .and_then(|settings| settings.degree_mode)
        .unwrap_or(false);
    let Some(variables) = resolve_native_variables(
        &mut document,
        options.variable_overrides,
        degree_mode,
        &mut diagnostics,
    ) else {
        return NativeSampleResult {
            ok: false,
            output: None,
            samples: Vec::new(),
            paths: Vec::new(),
            surfaces: Vec::new(),
            regions: Vec::new(),
            diagnostics,
        };
    };
    let mut samples = Vec::new();
    let mut paths = Vec::new();
    let mut surfaces = Vec::new();
    let mut regions = Vec::new();
    for expression in &document.expressions {
        if expression.variable_name.is_some() {
            continue;
        }
        if let Some(sequence) = document.sequence_asts.get(&expression.id) {
            let start = sequence
                .start
                .evaluate_with_variables(0.0, &variables, degree_mode);
            let end = sequence
                .end
                .evaluate_with_variables(0.0, &variables, degree_mode);
            let point_count = end - start + 1.0;
            if !start.is_finite()
                || !end.is_finite()
                || start.fract() != 0.0
                || end.fract() != 0.0
                || start.abs() > 100_000.0
                || end.abs() > 100_000.0
                || (end >= start && point_count > MAX_NATIVE_SEQUENCE_POINTS as f64)
            {
                diagnostics.push(diagnostic(
                    "error",
                    "E_NATIVE_SEQUENCE_RANGE",
                    "Sequence bounds must be finite integers and contain at most 4096 points.",
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("latex"),
                ));
                continue;
            }
            let points = if end < start {
                Vec::new()
            } else {
                (start as i64..=end as i64)
                    .map(|value| {
                        let mut sequence_variables = variables.clone();
                        sequence_variables.insert(sequence.index.clone(), value as f64);
                        let x = sequence.x.evaluate_with_variables(
                            0.0,
                            &sequence_variables,
                            degree_mode,
                        );
                        let y = sequence.y.evaluate_with_variables(
                            0.0,
                            &sequence_variables,
                            degree_mode,
                        );
                        (x.is_finite() && y.is_finite()).then_some(NativePoint { x, y })
                    })
                    .collect()
            };
            paths.push(NativePathSample {
                id: expression.id.clone(),
                kind: "sequence",
                points,
            });
            continue;
        }
        if let Some(inequality) = expression.region_ast.as_ref() {
            regions.push(sample_inequality_region(
                &expression.id,
                inequality,
                &expression.domain_restrictions,
                (x_min, x_max),
                (y_min, y_max),
                sample_count,
                &variables,
                degree_mode,
                options.x_log_scale,
            ));
            continue;
        }
        if let Some(ast) = expression.implicit_ast.as_ref() {
            if (options.x_log_scale && x_min <= 0.0) || (options.y_log_scale && y_min <= 0.0) {
                diagnostics.push(diagnostic(
                    "error",
                    "E_LOG_RANGE",
                    "Implicit curves require positive minima on logarithmic axes.",
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("latex"),
                ));
                continue;
            }
            paths.push(NativePathSample {
                id: expression.id.clone(),
                kind: "implicit",
                points: sample_implicit_contour(
                    ast,
                    (x_min, x_max),
                    (y_min, y_max),
                    sample_count,
                    &variables,
                    degree_mode,
                    options.x_log_scale,
                    options.y_log_scale,
                ),
            });
            continue;
        }
        if let Some(ast) = expression.surface_ast.as_ref() {
            let x_domain = expression
                .x_domain
                .as_ref()
                .map_or((x_min, x_max), |domain| (domain.min, domain.max));
            let y_domain = expression
                .y_domain
                .as_ref()
                .map_or((y_min, y_max), |domain| (domain.min, domain.max));
            if (options.x_log_scale && x_domain.0 <= 0.0)
                || (options.y_log_scale && y_domain.0 <= 0.0)
            {
                diagnostics.push(diagnostic(
                    "error",
                    "E_LOG_RANGE",
                    "Logarithmic surface axes require positive domain minima.",
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("xDomain"),
                ));
                continue;
            }
            let resolution = ((sample_count as f64).sqrt().ceil() as usize).clamp(24, 128);
            let x_values = (0..resolution)
                .map(|index| {
                    super::sample_coordinate(
                        x_domain.0,
                        x_domain.1,
                        index as f64 / (resolution - 1) as f64,
                        options.x_log_scale,
                    )
                })
                .collect::<Vec<_>>();
            let y_values = (0..resolution)
                .map(|index| {
                    super::sample_coordinate(
                        y_domain.0,
                        y_domain.1,
                        index as f64 / (resolution - 1) as f64,
                        options.y_log_scale,
                    )
                })
                .collect::<Vec<_>>();
            let z_domain = expression.z_domain.as_ref();
            if options.z_log_scale && z_domain.is_some_and(|domain| domain.min <= 0.0) {
                diagnostics.push(diagnostic(
                    "error",
                    "E_LOG_RANGE",
                    "A logarithmic Z axis requires a positive zDomain minimum.",
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("zDomain"),
                ));
                continue;
            }
            let mut z_values = Vec::with_capacity(resolution * resolution);
            for &y in &y_values {
                for &x in &x_values {
                    let z = ast.evaluate_with_xy(x, y, &variables, degree_mode);
                    z_values.push(
                        (z.is_finite()
                            && (!options.z_log_scale || z > 0.0)
                            && z_domain.map_or(true, |domain| domain.min <= z && z <= domain.max))
                        .then_some(z),
                    );
                }
            }
            surfaces.push(NativeSurfaceSample {
                id: expression.id.clone(),
                x_values,
                y_values,
                z_values,
            });
            continue;
        }
        if let Some(ast) = expression.ast.as_ref() {
            let independent_variable = expression.independent_variable.unwrap_or("x");
            let (range_min, range_max) = if independent_variable == "y" {
                (y_min, y_max)
            } else {
                (x_min, x_max)
            };
            let log_scale = if independent_variable == "y" {
                match expression.plane.as_deref().unwrap_or(options.plane) {
                    "xz" | "yz" => options.z_log_scale,
                    _ => options.y_log_scale,
                }
            } else {
                match expression.plane.as_deref().unwrap_or(options.plane) {
                    "yz" => options.y_log_scale,
                    _ => options.x_log_scale,
                }
            };
            let dependent_log_scale = if independent_variable == "y" {
                match expression.plane.as_deref().unwrap_or(options.plane) {
                    "yz" => options.y_log_scale,
                    _ => options.x_log_scale,
                }
            } else {
                match expression.plane.as_deref().unwrap_or(options.plane) {
                    "xz" | "yz" => options.z_log_scale,
                    _ => options.y_log_scale,
                }
            };
            if log_scale && range_min <= 0.0 {
                diagnostics.push(diagnostic(
                    "error",
                    "E_LOG_RANGE",
                    "A logarithmic curve axis requires a positive domain minimum.",
                    expression.line,
                    expression.col,
                    Some(&expression.id),
                    Some("plane"),
                ));
                continue;
            }
            samples.push(NativeSample {
                id: expression.id.clone(),
                independent_variable,
                values: sample_explicit_batch_unrolled(range_min, range_max, sample_count, log_scale, |input| {
                    let value = ast.evaluate_with_variables(input, &variables, degree_mode);
                    let (x, y) = if independent_variable == "y" {
                        (value, input)
                    } else {
                        (input, value)
                    };
                    let within_domain = expression
                        .domain_restrictions
                        .iter()
                        .all(|restriction| restriction.contains(x, y, &variables, degree_mode));
                    (value.is_finite()
                        && within_domain
                        && (!dependent_log_scale || value > 0.0))
                        .then_some(value)
                }),
            });
        }
        let Some(domain) = expression.domain.as_ref() else {
            continue;
        };
        let (kind, points) = if let Some((x_ast, y_ast)) = expression.parametric_ast.as_ref() {
            let points = sample_curve_batch_unrolled(domain.min, domain.max, sample_count, |parameter| {
                let mut curve_variables = variables.clone();
                curve_variables.insert("t".to_string(), parameter);
                let x = x_ast.evaluate_with_variables(0.0, &curve_variables, degree_mode);
                let y = y_ast.evaluate_with_variables(0.0, &curve_variables, degree_mode);
                (x.is_finite() && y.is_finite()).then_some(NativePoint { x, y })
            });
            ("parametric", points)
        } else if let Some(radius_ast) = expression.polar_ast.as_ref() {
            let points = sample_curve_batch_unrolled(domain.min, domain.max, sample_count, |theta| {
                let mut curve_variables = variables.clone();
                curve_variables.insert("theta".to_string(), theta);
                let radius = radius_ast.evaluate_with_variables(0.0, &curve_variables, degree_mode);
                let theta_radians = if degree_mode {
                    theta.to_radians()
                } else {
                    theta
                };
                let x = radius * theta_radians.cos();
                let y = radius * theta_radians.sin();
                (x.is_finite() && y.is_finite()).then_some(NativePoint { x, y })
            });
            ("polar", points)
        } else {
            continue;
        };
        paths.push(NativePathSample {
            id: expression.id.clone(),
            kind,
            points,
        });
    }
    if diagnostics.iter().any(|entry| entry.severity == "error") {
        return NativeSampleResult {
            ok: false,
            output: None,
            samples: Vec::new(),
            paths: Vec::new(),
            surfaces: Vec::new(),
            regions: Vec::new(),
            diagnostics,
        };
    }
    NativeSampleResult {
        ok: true,
        output: Some(document),
        samples,
        paths,
        surfaces,
        regions,
        diagnostics,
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
    use super::compile_desmos_dsl;
    use serde_json::json;
    use std::collections::HashMap;

    fn sample_native_desmos_dsl(
        source: &str,
        x_min: f64,
        x_max: f64,
        y_min: f64,
        y_max: f64,
        sample_count: usize,
    ) -> super::NativeSampleResult {
        super::sample_native_desmos_dsl(
            source,
            x_min,
            x_max,
            y_min,
            y_max,
            sample_count,
            super::NativeSampleOptions {
                variable_overrides: &HashMap::new(),
                use_document_bounds: true,
                is_3d: false,
                plane: "xy",
                x_log_scale: false,
                y_log_scale: false,
                z_log_scale: false,
            },
        )
    }

    fn sample_native_desmos_dsl_with_overrides(
        source: &str,
        overrides: &HashMap<String, f64>,
    ) -> super::NativeSampleResult {
        super::sample_native_desmos_dsl(
            source,
            -1.0,
            1.0,
            -2.0,
            2.0,
            3,
            super::NativeSampleOptions {
                variable_overrides: overrides,
                use_document_bounds: true,
                is_3d: false,
                plane: "xy",
                x_log_scale: false,
                y_log_scale: false,
                z_log_scale: false,
            },
        )
    }

    #[test]
    fn renders_vectors_complex_numbers_and_matrix_transforms() {
        let source = r#"@a [slider=(0,5)]: a=2
@v [vector, matrix=(0,-1,a,0), showLabel]: \left(a,1\right)
@z [complex]: z=\left(2,-3\right)"#;
        let result = sample_native_desmos_dsl(source, -5.0, 5.0, -5.0, 5.0, 5);

        assert!(result.ok, "{:?}", result.diagnostics);
        let expressions = &result.output.unwrap().expressions;
        let vector = expressions
            .iter()
            .find(|expression| expression.id == "v")
            .unwrap();
        assert_eq!(vector.vector, Some(super::NativePoint { x: 2.0, y: 1.0 }));
        assert_eq!(
            vector.transformed_vector,
            Some(super::NativePoint { x: -1.0, y: 4.0 })
        );
        assert_eq!(
            expressions
                .iter()
                .find(|expression| expression.id == "z")
                .unwrap()
                .vector,
            Some(super::NativePoint { x: 2.0, y: -3.0 })
        );

        let overrides = [("a".to_string(), 3.0)].into();
        let updated = sample_native_desmos_dsl_with_overrides(source, &overrides);
        assert!(updated.ok, "{:?}", updated.diagnostics);
        let vector = updated
            .output
            .unwrap()
            .expressions
            .into_iter()
            .find(|expression| expression.id == "v")
            .unwrap();
        assert_eq!(vector.vector, Some(super::NativePoint { x: 3.0, y: 1.0 }));
        assert_eq!(
            vector.transformed_vector,
            Some(super::NativePoint { x: -1.0, y: 9.0 })
        );
    }

    #[test]
    fn rejects_matrices_without_vectors_and_vector_coordinates_using_x_or_y() {
        for (source, code) in [
            ("@curve [matrix=(1,0,0,1)]: y=x", "E_NATIVE_MATRIX_VECTOR"),
            ("@v [vector]: \\left(x,y\\right)", "E_NATIVE_VECTOR"),
            ("@v [vector, matrix=(x,0,0,1)]: (1,2)", "E_NATIVE_MATRIX"),
        ] {
            let result = sample_native_desmos_dsl(source, -1.0, 1.0, -1.0, 1.0, 3);
            assert!(!result.ok);
            assert!(result.diagnostics.iter().any(|entry| entry.code == code));
        }
    }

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
                left: Some(-2.0),
                right: Some(12.0),
                bottom: Some(-3.0),
                top: Some(8.0),
                z_min: None,
                z_max: None,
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
        assert!(
            !result
                .output
                .as_ref()
                .unwrap()
                .expressions
                .iter()
                .find(|expression| expression.id == "hidden")
                .unwrap()
                .visible
        );
    }

    #[test]
    fn samples_explicit_curves_with_chained_domain_restrictions() {
        let result = sample_native_desmos_dsl(
            r"@segment: y=x\left\{0\le x\le\frac{1}{2}\right\}",
            -1.0,
            1.0,
            -1.0,
            1.0,
            5,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(
            result.samples[0].values,
            vec![None, None, Some(0.0), Some(0.5), None]
        );
    }

    #[test]
    fn samples_inequality_regions_and_slider_dependent_x_domains() {
        let source = r#"%view x=(0,4) y=(0,10)
@ceiling [slider=(0,4)]: b=3
@above [color=#14748a, fillOpacity=0.4]: y\ge x+1
@below: y\le -x+b
@bounded: 0\le y\le 2x\left\{0\le x\le b\right\}"#;
        let result = sample_native_desmos_dsl(source, -10.0, 10.0, -10.0, 10.0, 5);

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(result.regions.len(), 3);
        assert_eq!(
            result.regions[0].lower_values,
            vec![Some(1.0), Some(2.0), Some(3.0), Some(4.0), Some(5.0)]
        );
        assert_eq!(result.regions[0].upper_values, vec![Some(10.0); 5]);
        assert!(result.regions[0].lower_boundary);
        assert!(!result.regions[0].upper_boundary);
        assert!(result.regions[0].lower_inclusive);
        assert_eq!(
            result.regions[1].lower_values,
            vec![Some(0.0), Some(0.0), Some(0.0), Some(0.0), None]
        );
        assert_eq!(
            result.regions[1].upper_values,
            vec![Some(3.0), Some(2.0), Some(1.0), Some(0.0), None]
        );
        assert_eq!(result.regions[2].x_values, vec![0.0, 1.0, 2.0, 3.0, 4.0]);
        assert_eq!(
            result.regions[2].lower_values,
            vec![Some(0.0), Some(0.0), Some(0.0), Some(0.0), None]
        );
        assert_eq!(
            result.regions[2].upper_values,
            vec![Some(0.0), Some(2.0), Some(4.0), Some(6.0), None]
        );

        let above = result
            .output
            .unwrap()
            .expressions
            .into_iter()
            .find(|expression| expression.id == "above")
            .unwrap();
        assert_eq!(above.curve_kind, Some("inequality"));
        assert_eq!(above.color.as_deref(), Some("#14748a"));
        assert_eq!(above.fill_opacity, Some(0.4));
    }

    #[test]
    fn samples_piecewise_functions_and_variable_conditions_with_slider_values() {
        let source = r#"@threshold [slider=(0,3)]: a=1
@limit: b=2
@offset: p=\left\{a\le b:0,a-b\right\}
@piecewise: f(x)=\left\{x\le a:x^2,x>a:a^2\right\}
@curve: y=f(x)+p"#;
        let result = sample_native_desmos_dsl(source, -1.0, 3.0, -2.0, 5.0, 5);

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(result.samples.len(), 2);
        let curve = result
            .samples
            .iter()
            .find(|sample| sample.id == "curve")
            .unwrap();
        assert_eq!(
            curve.values,
            vec![Some(1.0), Some(0.0), Some(1.0), Some(1.0), Some(1.0)]
        );

        let overrides = HashMap::from([("a".to_string(), 3.0)]);
        let changed = sample_native_desmos_dsl_with_overrides(source, &overrides);
        assert!(changed.ok, "{:?}", changed.diagnostics);
        let changed_curve = changed
            .samples
            .iter()
            .find(|sample| sample.id == "curve")
            .unwrap();
        assert_eq!(changed_curve.values, vec![Some(2.0), Some(1.0), Some(2.0)]);
    }

    #[test]
    fn applies_variable_domain_conditions_to_dependent_points() {
        let source = r#"@strength: A=4
@energy [slider=(-3,1)]: E=-1
@turningPoint: \left(-\frac{A}{E},E\right)\left\{E<0\right\}"#;
        let visible = sample_native_desmos_dsl(source, -5.0, 5.0, -5.0, 5.0, 3);

        assert!(visible.ok, "{:?}", visible.diagnostics);
        let point = visible
            .output
            .as_ref()
            .unwrap()
            .expressions
            .iter()
            .find(|expression| expression.id == "turningPoint")
            .unwrap()
            .point
            .as_ref()
            .unwrap();
        assert_eq!((point.x, point.y), (4.0, -1.0));

        let overrides = HashMap::from([("E".to_string(), 1.0)]);
        let hidden = sample_native_desmos_dsl_with_overrides(source, &overrides);
        assert!(hidden.ok, "{:?}", hidden.diagnostics);
        assert!(hidden
            .output
            .unwrap()
            .expressions
            .iter()
            .find(|expression| expression.id == "turningPoint")
            .unwrap()
            .point
            .is_none());
    }

    #[test]
    fn rejects_3d_inequality_regions_with_a_specific_diagnostic() {
        let result = super::compile_native_desmos_dsl_with_mode("@region: y\\ge x", true);
        assert!(!result.ok);
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_NATIVE_3D_INEQUALITY"));
    }

    #[test]
    fn samples_discrete_sequences_as_points_with_shared_slider_values() {
        let source = r#"@objects [slider=(2,10,1)]: n=7
@permutations [color=blue, pointStyle=point]: \operatorname{sequence}\left(\left(k,\frac{n!}{(n-k)!}\right),k,0,n\right)"#;
        let result = sample_native_desmos_dsl(source, -1.0, 10.0, -1.0, 6_000.0, 32);

        assert!(result.ok, "{:?}", result.diagnostics);
        assert!(result.samples.is_empty());
        assert_eq!(result.paths.len(), 1);
        assert_eq!(result.paths[0].kind, "sequence");
        assert_eq!(result.paths[0].points.len(), 8);
        assert_eq!(
            result.paths[0].points[0],
            Some(super::NativePoint { x: 0.0, y: 1.0 })
        );
        assert_eq!(
            result.paths[0].points[7],
            Some(super::NativePoint { x: 7.0, y: 5_040.0 })
        );
        assert_eq!(
            result.output.unwrap().expressions[1].point_style.as_deref(),
            Some("POINT")
        );
    }

    #[test]
    fn resolves_vector_definitions_arithmetic_and_component_curves() {
        let source = r#"@radius: R=2
@angle: A=0
@angularSpeed: omega=3
@position: r=R\left(\cos A,\sin A\right)
@unitPosition: r_{dir}=\frac{r}{R}
@velocity: v=R\omega\left(-\sin A,\cos A\right)
@bodyVelocity: v_{body}=v+r
@positionX: y=r.x
@bodyX: y=v_{body}.x"#;
        let result = sample_native_desmos_dsl(source, -1.0, 1.0, -1.0, 1.0, 3);

        assert!(result.ok, "{:?}", result.diagnostics);
        let position_x = result
            .samples
            .iter()
            .find(|sample| sample.id == "positionX")
            .unwrap();
        assert_eq!(position_x.values, vec![Some(2.0); 3]);
        let body_x = result
            .samples
            .iter()
            .find(|sample| sample.id == "bodyX")
            .unwrap();
        assert_eq!(body_x.values, vec![Some(2.0); 3]);
    }

    #[test]
    fn samples_stored_rotational_motion_fixture() {
        let source = r#"A\ =\frac{1}{2}a_{ang}t^{2}+u_{ang}t\ +\ \phi
v_{ang}=u_{ang}+a_{ang}t
x^{2}+y^{2}\ =\ R^{2}
r=R\left(\cos A,\ \sin A\right)
r_{dir}=\frac{r}{R}
v=Rv_{ang}\left(-\sin A,\ \cos A\right)
v_{body}=v+r
v_{dir}=\frac{v}{Rv_{ang}}
a_{rad}=-R\left(v_{ang}\right)^{2}\left(r_{dir}\right)
a_{radbody}=a_{rad}+r
a_{tan}=Ra_{ang}\left(v_{dir}\right)
a_{tanbody}=a_{tan}+r
a_{net}=a_{rad}+a_{tan}
a_{netbody}=a_{net}+r
y_{r}\ =\ \tan\left(A\right)x\ \left\{x^{2}\le r.x^{2}\right\}\left\{\operatorname{sgn}\left(r.x\right)=\operatorname{sgn}\left(x\right)\right\}
y_{v}=\ -\cot\left(A\right)\left(x-r.x\right)\ +r.y\ \ \left\{\left(x-r.x\right)^{2\ }\le\left(v.x\right)^{2}\right\}\left\{\operatorname{sgn}\left(v.x\right)=\operatorname{sgn}\left(x-r.x\right)\right\}
y_{rad}=\tan\left(A\right)\left(x-r.x\right)+r.y\ \left\{\left(x-r.x\right)^{2}\le\left(a_{rad}.x\right)^{2}\right\}\left\{\operatorname{sgn}\left(a_{rad}.x\right)=\operatorname{sgn}\left(x-r.x\right)\right\}
y_{tan}=-\cot\left(A\right)\left(x-r.x\right)+r.y\ \left\{\left(x-r.x\right)^{2\ }\le\left(a_{tan}.x\right)^{2}\right\}\left\{\operatorname{sgn}\left(a_{tan}.x\right)=\operatorname{sgn}\left(x-r.x\right)\right\}
y_{net}=\tan\left(\arctan\left(-\frac{Ra_{ang}}{R\left(v_{ang}\right)^{2}}\right)+A\right)\left(x-r.x\right)+r.y\left\{\left(x-r.x\right)^{2\ }\le\left(a_{net}.x\right)^{2}\right\}\left\{\operatorname{sgn}\left(a_{net}.x\right)=\operatorname{sgn}\left(x-r.x\right)\right\}
@radius [slider=(1,5,0.1)]: R=3.54
@initialAngularSpeed [slider=(0,4,0.1)]: u_{ang}=1.72
@initialAngle [slider=(0,6.28,0.05)]: \phi=0.8
@angularAcceleration [slider=(-2,2,0.1)]: a_{ang}=-0.48
@elapsedTime [slider=(0,6,0.1)]: t=0"#;
        let result = sample_native_desmos_dsl(source, -10.0, 10.0, -10.0, 10.0, 64);

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(result.paths.len(), 1);
        assert_eq!(result.samples.len(), 5);
        assert!(result
            .paths
            .iter()
            .all(|path| path.points.iter().any(Option::is_some)));
        assert!(result
            .samples
            .iter()
            .all(|sample| sample.values.iter().any(Option::is_some)));
        let output = result.output.unwrap();
        for id in [
            "r",
            "r_dir",
            "v",
            "v_dir",
            "a_rad",
            "a_radbody",
            "a_tan",
            "a_tanbody",
            "a_net",
            "a_netbody",
        ] {
            assert!(
                output
                    .expressions
                    .iter()
                    .find(|expression| expression.variable_name.as_deref() == Some(id))
                    .is_some_and(|expression| expression.vector.is_some()),
                "expected vector expression {id}"
            );
        }
    }

    #[test]
    fn samples_implicit_equations_as_native_contour_paths() {
        let result = sample_native_desmos_dsl(
            r"@ellipse: \frac{x^2}{4}+\frac{y^2}{9}=1",
            -3.0,
            3.0,
            -4.0,
            4.0,
            128,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(result.paths.len(), 1);
        assert_eq!(result.paths[0].kind, "implicit");
        let finite_points = result.paths[0].points.iter().flatten().collect::<Vec<_>>();
        assert!(finite_points.len() > 20);
        assert!(finite_points.iter().all(|point| {
            ((point.x * point.x / 4.0) + (point.y * point.y / 9.0) - 1.0).abs() < 0.02
        }));

        let source = "@radius [slider=(0.2,0.8)]: r=0.5\n@circle: x^2+y^2=r^2";
        let overrides = [("r".to_string(), 0.6)].into();
        let updated = sample_native_desmos_dsl_with_overrides(source, &overrides);
        assert!(updated.ok, "{:?}", updated.diagnostics);
        let circle_points = updated.paths[0].points.iter().flatten().collect::<Vec<_>>();
        assert!(circle_points.len() > 20);
        assert!(circle_points
            .iter()
            .all(|point| (point.x * point.x + point.y * point.y - 0.36).abs() < 0.01));
    }

    #[test]
    fn applies_multiple_and_slider_dependent_domain_restrictions() {
        let source = r"@limit [slider=(0,2,1)]: b=1
@segment: y=x\{x\ge0\}\{x\le b\}";
        let initial = sample_native_desmos_dsl(source, -1.0, 1.0, -1.0, 1.0, 3);
        assert!(initial.ok, "{:?}", initial.diagnostics);
        assert_eq!(initial.samples[0].values, vec![None, Some(0.0), Some(1.0)]);

        let mut overrides = HashMap::new();
        overrides.insert("b".to_string(), 0.0);
        let updated = sample_native_desmos_dsl_with_overrides(source, &overrides);
        assert!(updated.ok, "{:?}", updated.diagnostics);
        assert_eq!(updated.samples[0].values, vec![None, Some(0.0), None]);
    }

    #[test]
    fn applies_variable_only_conditions_to_domain_restricted_curves() {
        let source = r"@a [slider=(0,3)]: a=2
@b [slider=(0,3)]: b=1
@curve: y=x\left\{0\le x\le a\right\}\left\{a>b\right\}";
        let visible = sample_native_desmos_dsl(source, -1.0, 1.0, -1.0, 1.0, 3);

        assert!(visible.ok, "{:?}", visible.diagnostics);
        assert_eq!(visible.samples[0].values, vec![None, Some(0.0), Some(1.0)]);

        let hidden = sample_native_desmos_dsl_with_overrides(
            source,
            &HashMap::from([("a".to_string(), 0.5), ("b".to_string(), 1.0)]),
        );
        assert!(hidden.ok, "{:?}", hidden.diagnostics);
        assert_eq!(hidden.samples[0].values, vec![None, None, None]);
    }

    #[test]
    fn rejects_domain_restrictions_using_the_other_plot_axis() {
        let result = sample_native_desmos_dsl(
            r"@curve: y=x\left\{y^2\le4\right\}",
            -1.0,
            1.0,
            -1.0,
            1.0,
            3,
        );

        assert!(!result.ok);
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_NATIVE_DOMAIN_RESTRICTION"));
    }

    #[test]
    fn applies_supported_curve_styling_without_native_style_warnings() {
        let result = sample_native_desmos_dsl(
            "@styled [lineWidth=4, lineStyle=dashed, lineOpacity=0.25]: y=x",
            -1.0,
            1.0,
            -1.0,
            1.0,
            3,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        let expression = &result.output.unwrap().expressions[0];
        assert_eq!(expression.line_width, Some(4.0));
        assert_eq!(expression.line_style.as_deref(), Some("DASHED"));
        assert_eq!(expression.line_opacity, Some(0.25));
        assert!(!result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "W_NATIVE_STYLE_UNSUPPORTED"));
    }

    #[test]
    fn applies_supported_graph_settings_and_options() {
        let result = sample_native_desmos_dsl(
            r#"%settings xAxisArrowMode=both yAxisArrowMode=positive xAxisLabel="time (s)" yAxisLabel=height degreeMode=true theme=night
@sine: y=sin(30)"#,
            -1.0,
            1.0,
            -1.0,
            1.0,
            3,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        let output = result.output.unwrap();
        let settings = output.settings.unwrap();
        assert_eq!(settings.x_axis_arrow_mode.as_deref(), Some("BOTH"));
        assert_eq!(settings.y_axis_arrow_mode.as_deref(), Some("POSITIVE"));
        assert_eq!(settings.x_axis_label.as_deref(), Some("time (s)"));
        assert_eq!(settings.y_axis_label.as_deref(), Some("height"));
        assert_eq!(settings.degree_mode, Some(true));
        assert_eq!(settings.theme.as_deref(), Some("NIGHT"));
        assert!((result.samples[0].values[0].unwrap() - 0.5).abs() < 1e-12);

        let options = sample_native_desmos_dsl(
            "%options keypad=false zoomButtons=true graphpaper=false border=true lockViewport=true images=true\ny=x",
            -1.0,
            1.0,
            -1.0,
            1.0,
            3,
        );
        assert!(options.ok, "{:?}", options.diagnostics);
        let stored = options.output.unwrap().options.unwrap();
        assert_eq!(stored.keypad, Some(false));
        assert_eq!(stored.zoom_buttons, Some(true));
        assert_eq!(stored.graphpaper, Some(false));
        assert_eq!(stored.border, Some(true));
        assert_eq!(stored.lock_viewport, Some(true));
        assert_eq!(stored.expressions, None);
        assert_eq!(stored.settings_menu, None);

        let warning = options
            .diagnostics
            .iter()
            .find(|entry| entry.code == "W_NATIVE_OPTIONS_UNSUPPORTED")
            .unwrap();
        assert!(warning.message.contains("images"));
        assert!(!warning.message.contains("keypad"));
        assert!(!warning.message.contains("zoomButtons"));
        assert!(!warning.message.contains("graphpaper"));
        assert!(!warning.message.contains("border"));
        assert!(!warning.message.contains("lockViewport"));
        assert_eq!(warning.field.as_deref(), Some("options"));

        let invalid_theme = compile_desmos_dsl("%settings theme=thermal\n@line: y=x");
        assert!(!invalid_theme.ok);
        assert!(invalid_theme
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_BAD_ENUM"));
    }

    #[test]
    fn renders_fixed_points_and_curve_labels_with_point_attributes() {
        let result = sample_native_desmos_dsl(
            r#"@peak [color=red, pointStyle=diamond, pointSize=12, pointOpacity=0.5, showLabel, label="Peak", labelSize=1.5, labelOrientation=above]: P=\left(1,\frac{3}{2}\right)
@bare [pointStyle=open]: \left(-1,2\right)
@curve [showLabel, labelOrientation=left]: y=x"#,
            -2.0,
            2.0,
            -2.0,
            2.0,
            3,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(result.samples.len(), 1);
        assert_eq!(result.samples[0].id, "curve");
        let expressions = &result.output.unwrap().expressions;
        let peak = expressions
            .iter()
            .find(|expression| expression.id == "peak")
            .unwrap();
        assert_eq!(peak.point, Some(super::NativePoint { x: 1.0, y: 1.5 }));
        assert_eq!(peak.point_style.as_deref(), Some("DIAMOND"));
        assert_eq!(peak.point_size, Some(12.0));
        assert_eq!(peak.point_opacity, Some(0.5));
        assert_eq!(peak.show_label, Some(true));
        assert_eq!(peak.label.as_deref(), Some("Peak"));
        assert_eq!(peak.label_scale, Some(1.5));
        assert_eq!(peak.label_orientation.as_deref(), Some("ABOVE"));
        assert!(expressions
            .iter()
            .find(|expression| expression.id == "bare")
            .unwrap()
            .point
            .is_some());
        assert_eq!(
            expressions
                .iter()
                .find(|expression| expression.id == "curve")
                .unwrap()
                .label
                .as_deref(),
            Some("curve")
        );
        assert!(!result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "W_NATIVE_STYLE_UNSUPPORTED"));
    }

    #[test]
    fn rejects_dependent_points_in_the_native_renderer() {
        let result = sample_native_desmos_dsl("@moving: P=(x,x^2)", -1.0, 1.0, -1.0, 1.0, 3);

        assert!(!result.ok);
        assert!(result
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_NATIVE_EXPRESSION"
                && entry.id.as_deref() == Some("moving")));
    }

    #[test]
    fn samples_functions_of_y_over_the_vertical_viewport_range() {
        let result = sample_native_desmos_dsl(
            "@assigned: x=cos y\n@implicit: cos y",
            -10.0,
            10.0,
            -std::f64::consts::PI,
            std::f64::consts::PI,
            3,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        assert!(result
            .samples
            .iter()
            .all(|sample| sample.independent_variable == "y"));
        assert!((result.samples[0].values[0].unwrap() + 1.0).abs() < 1e-12);
        assert!((result.samples[0].values[1].unwrap() - 1.0).abs() < 1e-12);
        assert!((result.samples[0].values[2].unwrap() + 1.0).abs() < 1e-12);
        assert!(result
            .output
            .unwrap()
            .expressions
            .iter()
            .all(|expression| expression.independent_variable == Some("y")));
    }

    #[test]
    fn samples_parametric_and_polar_curves_over_their_domains() {
        let result = sample_native_desmos_dsl(
            "@circle [parametricDomain=(0,2\\pi), color=#12ab34]: \\left(\\cos(t),\\sin(t)\\right)\n@polar [polarDomain=(0,2\\pi)]: r=2",
            -3.0,
            3.0,
            -3.0,
            3.0,
            5,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(result.samples.len(), 0);
        assert_eq!(result.paths.len(), 2);
        assert_eq!(result.paths[0].kind, "parametric");
        assert_eq!(result.paths[0].points.len(), 5);
        assert_eq!(
            result.paths[0].points[0],
            Some(super::NativePoint { x: 1.0, y: 0.0 })
        );
        assert!(result.paths[0].points[1].as_ref().unwrap().x.abs() < 1e-12);
        assert!((result.paths[0].points[1].as_ref().unwrap().y - 1.0).abs() < 1e-12);
        assert_eq!(result.paths[1].kind, "polar");
        assert!((result.paths[1].points[0].as_ref().unwrap().x - 2.0).abs() < 1e-12);
        assert!(result.paths[1].points[0].as_ref().unwrap().y.abs() < 1e-12);
        assert!((result.paths[1].points[2].as_ref().unwrap().x + 2.0).abs() < 1e-12);

        let expressions = &result.output.unwrap().expressions;
        assert_eq!(expressions[0].curve_kind, Some("parametric"));
        assert_eq!(
            expressions[0].domain,
            Some(super::NativeCurveDomain {
                min: 0.0,
                max: 2.0 * std::f64::consts::PI,
            })
        );
        assert_eq!(expressions[1].curve_kind, Some("polar"));
    }

    #[test]
    fn samples_surfaces_in_3d_mode_with_plane_metadata_and_log_domains() {
        let source = "@surface [xDomain=(1,100), yDomain=(1,100), color=#14748a]: z=x+y\n@curve [plane=xz]: y=x";
        let result = super::sample_native_desmos_dsl(
            source,
            1.0,
            100.0,
            1.0,
            100.0,
            1024,
            super::NativeSampleOptions {
                variable_overrides: &HashMap::new(),
                use_document_bounds: false,
                is_3d: true,
                plane: "xy",
                x_log_scale: true,
                y_log_scale: false,
                z_log_scale: false,
            },
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        let surface = &result.surfaces[0];
        assert_eq!(surface.x_values.len(), 32);
        assert_eq!(surface.y_values.len(), 32);
        assert!((surface.x_values[16] - 10.0).abs() < 1.0);
        assert_eq!(surface.z_values.len(), 32 * 32);
        assert_eq!(surface.z_values[0], Some(2.0));
        let graph = result.output.unwrap();
        assert_eq!(
            graph
                .expressions
                .iter()
                .find(|expression| expression.id == "curve")
                .and_then(|expression| expression.plane.as_deref()),
            Some("xz")
        );

        let two_d = super::compile_native_desmos_dsl("@surface: z=x+y");
        assert!(!two_d.ok);
        assert!(two_d
            .diagnostics
            .iter()
            .any(|entry| entry.code == "E_NATIVE_3D_MODE"));
    }

    #[test]
    fn samples_native_3d_points_vectors_and_z_view_bounds() {
        let source = r#"%view z=(-2,8)
@height [slider=(0,5)]: h=2
%point3 peak at=(1,h,3) [color=#12ab34, showLabel]
%vector shifted at=(1,2,3) dir=(h,-1,2)
%vector segment from=(-1,0,1) to=(2,3,4)"#;
        let result = super::sample_native_desmos_dsl(
            source,
            -5.0,
            5.0,
            -5.0,
            5.0,
            25,
            super::NativeSampleOptions {
                variable_overrides: &HashMap::new(),
                use_document_bounds: true,
                is_3d: true,
                plane: "xy",
                x_log_scale: false,
                y_log_scale: false,
                z_log_scale: false,
            },
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        let graph = result.output.unwrap();
        assert_eq!(
            graph.bounds,
            Some(super::Bounds {
                left: None,
                right: None,
                bottom: None,
                top: None,
                z_min: Some(-2.0),
                z_max: Some(8.0),
            })
        );
        let point = graph
            .expressions
            .iter()
            .find(|item| item.id == "peak")
            .unwrap();
        assert_eq!(
            point.point3,
            Some(super::NativePoint3 {
                x: 1.0,
                y: 2.0,
                z: 3.0,
            })
        );
        let vector = graph
            .expressions
            .iter()
            .find(|item| item.id == "shifted")
            .unwrap();
        assert_eq!(
            vector.vector3,
            Some(super::NativeVector3 {
                from: super::NativePoint3 {
                    x: 1.0,
                    y: 2.0,
                    z: 3.0,
                },
                to: super::NativePoint3 {
                    x: 3.0,
                    y: 1.0,
                    z: 5.0,
                },
            })
        );
        let segment = graph
            .expressions
            .iter()
            .find(|item| item.id == "segment")
            .unwrap();
        assert_eq!(
            segment.vector3,
            Some(super::NativeVector3 {
                from: super::NativePoint3 {
                    x: -1.0,
                    y: 0.0,
                    z: 1.0,
                },
                to: super::NativePoint3 {
                    x: 2.0,
                    y: 3.0,
                    z: 4.0,
                },
            })
        );
    }

    #[test]
    fn rejects_native_3d_geometry_in_2d_and_malformed_tuples() {
        for (source, is_3d, code) in [
            ("%point3 P at=(1,2,3)", false, "E_NATIVE_3D_MODE"),
            ("%point3 P at=(1,2)", true, "E_NATIVE_POINT3"),
            ("%vector v at=(0,0,0)", true, "E_NATIVE_VECTOR3"),
        ] {
            let result = super::sample_native_desmos_dsl(
                source,
                -1.0,
                1.0,
                -1.0,
                1.0,
                3,
                super::NativeSampleOptions {
                    variable_overrides: &HashMap::new(),
                    use_document_bounds: true,
                    is_3d,
                    plane: "xy",
                    x_log_scale: false,
                    y_log_scale: false,
                    z_log_scale: false,
                },
            );
            assert!(!result.ok, "unexpectedly accepted {source}");
            assert!(result.diagnostics.iter().any(|entry| entry.code == code));
        }
    }

    #[test]
    fn supports_shared_variables_in_parametric_and_latex_theta_in_polar_curves() {
        let result = sample_native_desmos_dsl(
            "@a: a=2\n@line [parametricDomain=(0,1)]: \\left(a\\cdot t,t\\right)\n@rose [polarDomain=(0,2\\pi)]: r=a\\cos(3\\theta)",
            -3.0,
            3.0,
            -3.0,
            3.0,
            3,
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(result.paths.len(), 2);
        assert_eq!(
            result.paths[0].points,
            vec![
                Some(super::NativePoint { x: 0.0, y: 0.0 }),
                Some(super::NativePoint { x: 1.0, y: 0.5 }),
                Some(super::NativePoint { x: 2.0, y: 1.0 }),
            ]
        );
        assert!((result.paths[1].points[0].as_ref().unwrap().x - 2.0).abs() < 1e-12);
        assert!(result.paths[1].points[1].as_ref().unwrap().x.is_finite());
    }

    #[test]
    fn rejects_invalid_curve_domains_parameter_conflicts_and_non_pair_inputs() {
        for (source, expected_code) in [
            (
                "@curve [parametricDomain=(2,1)]: \\left(t,t\\right)",
                "E_NATIVE_CURVE_DOMAIN",
            ),
            (
                "@t: t=1\n@curve [parametricDomain=(0,1)]: \\left(t,t\\right)",
                "E_NATIVE_PARAMETER_DEFINITION",
            ),
            (
                "@curve [parametricDomain=(0,1)]: t^2",
                "E_NATIVE_PARAMETRIC",
            ),
            (
                "@curve [polarDomain=(0,1)]: y=\\cos(\\theta)",
                "E_NATIVE_POLAR",
            ),
        ] {
            let result = sample_native_desmos_dsl(source, -1.0, 1.0, -1.0, 1.0, 3);
            assert!(!result.ok, "unexpectedly accepted {source}");
            assert!(result
                .diagnostics
                .iter()
                .any(|entry| entry.code == expected_code));
        }
    }

    #[test]
    fn resampling_uses_the_current_viewport_after_applying_dsl_bounds() {
        let result = super::sample_native_desmos_dsl(
            "%view x=(-1,1) y=(-5,5)\n@line: y=x",
            -10.0,
            10.0,
            -5.0,
            5.0,
            3,
            super::NativeSampleOptions {
                variable_overrides: &HashMap::new(),
                use_document_bounds: false,
                is_3d: false,
                plane: "xy",
                x_log_scale: false,
                y_log_scale: false,
                z_log_scale: false,
            },
        );

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(
            result.samples[0].values,
            vec![Some(-10.0), Some(0.0), Some(10.0)]
        );
    }

    #[test]
    fn resolves_shared_definitions_and_samples_slider_overrides() {
        let source = "@a [slider=(0,5,0.5)]: a=1\n@b: b=2a\n@curve: y=a*x+b";
        let initial = sample_native_desmos_dsl(source, -1.0, 1.0, -2.0, 2.0, 3);

        assert!(initial.ok, "{:?}", initial.diagnostics);
        let graph = initial.output.unwrap();
        assert_eq!(graph.expressions[0].initial_value, Some(1.0));
        assert_eq!(graph.expressions[1].initial_value, Some(2.0));
        assert_eq!(initial.samples.len(), 1);
        assert_eq!(
            initial.samples[0].values,
            vec![Some(1.0), Some(2.0), Some(3.0)]
        );

        let updated = sample_native_desmos_dsl_with_overrides(
            source,
            &HashMap::from([("a".to_string(), 3.0)]),
        );
        assert!(updated.ok, "{:?}", updated.diagnostics);
        let updated_graph = updated.output.unwrap();
        assert_eq!(updated_graph.expressions[0].initial_value, Some(3.0));
        assert_eq!(updated_graph.expressions[1].initial_value, Some(6.0));
        assert_eq!(
            updated.samples[0].values,
            vec![Some(3.0), Some(6.0), Some(9.0)]
        );
    }

    #[test]
    fn expands_named_functions_and_latex_parameters() {
        let source = r#"@square: f\left(x\right)=7-2x+3x^2
@curve: y=f(x)"#;
        let result = sample_native_desmos_dsl(source, -1.0, 1.0, -2.0, 12.0, 3);

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(result.samples.len(), 2);
        assert_eq!(
            result.samples[0].values,
            vec![Some(12.0), Some(7.0), Some(8.0)]
        );
        assert_eq!(
            result.samples[1].values,
            vec![Some(12.0), Some(7.0), Some(8.0)]
        );

        let source = r#"@square: f\left(\lambda\right)=\lambda^2
@curve: y=f(2x)"#;
        let result = sample_native_desmos_dsl(source, -1.0, 1.0, -1.0, 5.0, 3);

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(result.samples.len(), 2);
        assert_eq!(
            result.samples[0].values,
            vec![Some(1.0), Some(0.0), Some(1.0)]
        );
        assert_eq!(
            result.samples[1].values,
            vec![Some(4.0), Some(0.0), Some(4.0)]
        );
    }

    #[test]
    fn resolves_named_functions_inside_shared_variable_definitions() {
        let source = r#"@a [slider=(0,4)]: a=2
@square: f(x)=x^2
@value: p=f(a)
@curve: y=p+x"#;
        let initial = sample_native_desmos_dsl(source, -1.0, 1.0, 0.0, 10.0, 3);

        assert!(initial.ok, "{:?}", initial.diagnostics);
        let curve = initial
            .samples
            .iter()
            .find(|sample| sample.id == "curve")
            .unwrap();
        assert_eq!(curve.values, vec![Some(3.0), Some(4.0), Some(5.0)]);

        let updated = sample_native_desmos_dsl_with_overrides(
            source,
            &HashMap::from([("a".to_string(), 3.0)]),
        );
        assert!(updated.ok, "{:?}", updated.diagnostics);
        assert_eq!(
            updated
                .samples
                .iter()
                .find(|sample| sample.id == "curve")
                .unwrap()
                .values,
            vec![Some(8.0), Some(9.0), Some(10.0)]
        );
    }

    #[test]
    fn resolves_points_from_shared_variables_and_named_functions() {
        let source = r#"@a [slider=(0,5)]: a=2
@f: f\left(x\right)=x^2
@point: P=\left(a,f\left(a\right)\right)"#;
        let result = sample_native_desmos_dsl(source, -1.0, 5.0, -1.0, 25.0, 3);

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(
            result
                .output
                .as_ref()
                .unwrap()
                .expressions
                .iter()
                .find(|expression| expression.id == "point")
                .unwrap()
                .point,
            Some(super::NativePoint { x: 2.0, y: 4.0 })
        );

        let updated = sample_native_desmos_dsl_with_overrides(
            source,
            &HashMap::from([("a".to_string(), 3.0)]),
        );
        assert!(updated.ok, "{:?}", updated.diagnostics);
        assert_eq!(
            updated
                .output
                .unwrap()
                .expressions
                .into_iter()
                .find(|expression| expression.id == "point")
                .unwrap()
                .point,
            Some(super::NativePoint { x: 3.0, y: 9.0 })
        );
    }

    #[test]
    fn interprets_adjacent_known_symbols_as_implicit_products() {
        let source = "@radius [slider=(0.5,4)]: r=2\n@acceleration: a=1.5\n@speed: w=1.8\ny=ar\ny=x^2r\nP=(w,ar)";
        let result = sample_native_desmos_dsl(source, -1.0, 1.0, -1.0, 10.0, 3);

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(
            result.samples[0].values,
            vec![Some(3.0), Some(3.0), Some(3.0)]
        );
        assert_eq!(
            result.samples[1].values,
            vec![Some(2.0), Some(0.0), Some(2.0)]
        );
        assert_eq!(
            result
                .output
                .unwrap()
                .expressions
                .into_iter()
                .find(|expression| expression.latex == "P=(w,ar)")
                .unwrap()
                .point,
            Some(super::NativePoint { x: 1.8, y: 3.0 })
        );
    }

    #[test]
    fn resolves_implicit_products_in_definitions_functions_and_parametric_curves() {
        let source = r#"@mass [slider=(0.5,4)]: M=2
@radius [slider=(0.5,4)]: R=2
I=MR^2
f(x)=I+Mx^2
@r1: r_1=2
@speed: w=1
@curve [parametricDomain=(0,1)]: \left(twr_1,t+r_1\right)"#;
        let result = sample_native_desmos_dsl(source, -1.0, 1.0, -1.0, 10.0, 3);

        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(
            result.samples[0].values,
            vec![Some(10.0), Some(8.0), Some(10.0)]
        );
        assert_eq!(
            result.paths[0].points,
            vec![
                Some(super::NativePoint { x: 0.0, y: 2.0 }),
                Some(super::NativePoint { x: 1.0, y: 2.5 }),
                Some(super::NativePoint { x: 2.0, y: 3.0 }),
            ]
        );
    }

    #[test]
    fn rejects_recursive_named_functions() {
        let result = sample_native_desmos_dsl(
            "@f: f(x)=g(x)\n@g: g(x)=f(x)\n@curve: y=f(x)",
            -1.0,
            1.0,
            -1.0,
            1.0,
            3,
        );

        assert!(!result.ok);
        assert!(result.diagnostics.iter().any(|entry| {
            entry.code == "E_NATIVE_EXPRESSION" || entry.code == "E_NATIVE_FUNCTION"
        }));
    }

    #[test]
    fn resolves_subscripted_shared_variables_and_slider_overrides() {
        let source = "@temperature [slider=(3000,5000,100)]: T_{1}=4000\n@curve: y=T_{1}x";
        let initial = sample_native_desmos_dsl(source, -1.0, 1.0, -5000.0, 5000.0, 3);

        assert!(initial.ok, "{:?}", initial.diagnostics);
        assert_eq!(
            initial.output.unwrap().expressions[0]
                .variable_name
                .as_deref(),
            Some("T_1")
        );
        assert_eq!(
            initial.samples[0].values,
            vec![Some(-4000.0), Some(0.0), Some(4000.0)]
        );

        let updated = sample_native_desmos_dsl_with_overrides(
            source,
            &HashMap::from([("T_1".to_string(), 4500.0)]),
        );
        assert!(updated.ok, "{:?}", updated.diagnostics);
        assert_eq!(
            updated.samples[0].values,
            vec![Some(-4500.0), Some(0.0), Some(4500.0)]
        );
    }

    #[test]
    fn preserves_uppercase_y_and_resolves_e_as_a_defined_slider() {
        let source = "@modulus: Y=2\n@factor: a=3\n@e [slider=(0,5)]: e=3\n@curve: y=Ya+Yx+e";
        let initial = sample_native_desmos_dsl(source, -1.0, 1.0, 0.0, 10.0, 3);

        assert!(initial.ok, "{:?}", initial.diagnostics);
        assert_eq!(
            initial.output.as_ref().unwrap().expressions[0]
                .variable_name
                .as_deref(),
            Some("Y")
        );
        assert_eq!(
            initial.samples[0].values,
            vec![Some(7.0), Some(9.0), Some(11.0)]
        );

        let updated = sample_native_desmos_dsl_with_overrides(
            source,
            &HashMap::from([("e".to_string(), 4.0)]),
        );
        assert!(updated.ok, "{:?}", updated.diagnostics);
        assert_eq!(
            updated.samples[0].values,
            vec![Some(8.0), Some(10.0), Some(12.0)]
        );
    }

    #[test]
    fn resolves_greek_scalar_slider_names_and_aliases() {
        let source = r#"
@density [slider=(500,2000,50)]: \rho=1000
@viscosity [slider=(0.5,3,0.05)]: \eta=1
@pressure: y=\rho x
@loss: y=\eta x
"#;
        let mut overrides = HashMap::new();
        overrides.insert("rho".to_string(), 1500.0);
        overrides.insert("eta".to_string(), 2.0);
        let result = sample_native_desmos_dsl_with_overrides(source, &overrides);
        assert!(result.ok, "{:?}", result.diagnostics);
        let pressure = result
            .samples
            .iter()
            .find(|sample| sample.id == "pressure")
            .unwrap();
        let loss = result
            .samples
            .iter()
            .find(|sample| sample.id == "loss")
            .unwrap();
        assert_eq!(pressure.values[2], Some(1500.0));
        assert_eq!(loss.values[2], Some(2.0));
        let density = result
            .output
            .as_ref()
            .unwrap()
            .expressions
            .iter()
            .find(|expression| expression.id == "density")
            .unwrap();
        assert_eq!(density.variable_name.as_deref(), Some("rho"));
        assert_eq!(density.initial_value, Some(1500.0));
    }

    #[test]
    fn rejects_undefined_circular_and_out_of_range_slider_values() {
        for (source, overrides, expected_code) in [
            (
                "@curve: y=missing*x",
                HashMap::new(),
                "E_NATIVE_UNDEFINED_VARIABLE",
            ),
            (
                "@a: a=b+1\n@b: b=a+1",
                HashMap::new(),
                "E_NATIVE_VARIABLE_CYCLE",
            ),
            (
                "@a [slider=(0,2)]: a=1",
                HashMap::from([("a".to_string(), 3.0)]),
                "E_NATIVE_SLIDER_VALUE",
            ),
        ] {
            let result = sample_native_desmos_dsl_with_overrides(source, &overrides);
            assert!(!result.ok, "unexpectedly accepted {source}");
            assert!(result
                .diagnostics
                .iter()
                .any(|entry| entry.code == expected_code));
        }
    }

    #[test]
    fn renders_notes_tables_and_hex_color_curves() {
        let result = sample_native_desmos_dsl(
            "%note intro: Sample values are shown as points.\n@curve [color=#12ab34]: y=x\n%table samples\n  col latex=x_1 values=(-1,0,1) points xError=(0.1,0.2,0.3) plotType=step stepWhere=mid\n  col latex=y_1 values=(1,0,1) color=#c45a3d pointStyle=diamond pointSize=6 yError=(0.4,0.5,0.6)\n  col latex=x_2 values=(-1,0,1)\n  col latex=y_2 values=(1,0,1) plotType=stem",
            -2.0, 2.0, -2.0, 2.0, 5,
        );
        assert!(result.ok, "{:?}", result.diagnostics);
        assert_eq!(result.samples.len(), 1);
        let output = result.output.unwrap();

        let note = output
            .expressions
            .iter()
            .find(|expression| expression.id == "intro")
            .unwrap();
        assert_eq!(
            note.text.as_deref(),
            Some("Sample values are shown as points.")
        );

        let curve = output
            .expressions
            .iter()
            .find(|expression| expression.id == "curve")
            .unwrap();
        assert_eq!(curve.color.as_deref(), Some("#12ab34"));

        let table = output
            .expressions
            .iter()
            .find(|expression| expression.id == "samples")
            .unwrap();
        assert_eq!(
            table.table_columns.as_ref().unwrap()[1].color.as_deref(),
            Some("#c45a3d")
        );
        let series = &table.table_series.as_ref().unwrap()[0];
        assert!(series.show_points);
        assert!(series.show_lines);
        assert_eq!(
            series.points,
            vec![
                super::NativePoint { x: -1.0, y: 1.0 },
                super::NativePoint { x: 0.0, y: 0.0 },
                super::NativePoint { x: 1.0, y: 1.0 },
            ]
        );
        assert_eq!(series.color.as_deref(), Some("#c45a3d"));
        assert_eq!(series.x_errors.as_ref().unwrap(), &vec![0.1, 0.2, 0.3]);
        assert_eq!(series.y_errors.as_ref().unwrap(), &vec![0.4, 0.5, 0.6]);
        assert_eq!(series.plot_type, "STEP");
        assert_eq!(series.step_where.as_deref(), Some("MID"));
        assert!(series.show_lines);
        let stem_series = &table.table_series.as_ref().unwrap()[1];
        assert_eq!(stem_series.plot_type, "STEM");
    }

    #[test]
    fn rejects_table_columns_without_matching_finite_xy_values() {
        for (source, expected_code) in [
            (
                "%table samples\n  col latex=x_1 values=(1,2)\n  col latex=y_1 values=(1)",
                "E_NATIVE_TABLE_LENGTH",
            ),
            (
                "%table samples\n  col latex=x_1 values=(1,unknown)\n  col latex=y_1 values=(1,2)",
                "E_NATIVE_TABLE_VALUES",
            ),
            (
                "%table samples\n  col latex=x_1 values=(1,2)",
                "E_NATIVE_TABLE_PAIR",
            ),
            (
                "%table samples\n  col latex=x_1 values=(1,2) xError=(0.1)\n  col latex=y_1 values=(1,2)",
                "E_NATIVE_TABLE_ERROR_LENGTH",
            ),
            (
                "%table samples\n  col latex=x_1 values=(1,2)\n  col latex=y_1 values=(1,2) yError=(-0.1,0.2)",
                "E_NATIVE_TABLE_ERROR_VALUES",
            ),
            (
                "%table samples\n  col latex=x_1 values=(1,2) yError=(0.1,0.2)\n  col latex=y_1 values=(1,2)",
                "E_NATIVE_TABLE_ERROR_AXIS",
            ),
            (
                "%table samples\n  col latex=x_1 values=(1,2) plotType=step\n  col latex=y_1 values=(1,2) plotType=stem",
                "E_NATIVE_TABLE_PLOT_TYPE",
            ),
            (
                "%table samples\n  col latex=x_1 values=(1,2) stepWhere=mid\n  col latex=y_1 values=(1,2)",
                "E_NATIVE_TABLE_STEP_WHERE",
            ),
        ] {
            let result = sample_native_desmos_dsl(source, -1.0, 1.0, -1.0, 1.0, 3);
            assert!(!result.ok, "unexpectedly accepted {source}");
            assert!(result
                .diagnostics
                .iter()
                .any(|entry| entry.code == expected_code));
        }
    }
}
