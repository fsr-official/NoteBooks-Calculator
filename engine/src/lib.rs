use std::{
    collections::{HashMap, HashSet},
    ptr,
};

pub mod desmos_dsl;
pub use desmos_dsl::compile_desmos_dsl;

const MAX_EXPRESSION_BYTES: usize = 1024;
const MAX_SAMPLES: usize = 8192;
const MAX_SURFACE_SAMPLES: usize = 256;
const MAX_PARSE_DEPTH: usize = 64;

#[derive(Clone, Debug, PartialEq)]
enum Token {
    Number(f64),
    Ident(String),
    Plus,
    Minus,
    Star,
    Slash,
    Caret,
    Equal,
    Open,
    Close,
    Comma,
}

#[derive(Clone, Debug)]
enum Expr {
    Number(f64),
    X,
    Y,
    Variable(String),
    Unary {
        op: UnaryOp,
        value: Box<Expr>,
    },
    Binary {
        op: BinaryOp,
        left: Box<Expr>,
        right: Box<Expr>,
    },
    Function {
        op: Function,
        value: Box<Expr>,
    },
}

#[derive(Clone, Copy, Debug)]
enum UnaryOp {
    Positive,
    Negative,
}

#[derive(Clone, Copy, Debug)]
enum BinaryOp {
    Add,
    Subtract,
    Multiply,
    Divide,
    Power,
}

#[derive(Clone, Copy, Debug)]
enum Function {
    Sin,
    Cos,
    Tan,
    Sec,
    Csc,
    Cot,
    Asin,
    Acos,
    Atan,
    Sinh,
    Cosh,
    Tanh,
    Asinh,
    Acosh,
    Atanh,
    Exp,
    Ln,
    Log2,
    Log10,
    Sqrt,
    Abs,
    Floor,
    Ceil,
    Round,
    Trunc,
    Sign,
}

impl Function {
    fn from_name(name: &str) -> Option<Self> {
        Some(match name {
            "sin" => Self::Sin,
            "cos" => Self::Cos,
            "tan" => Self::Tan,
            "sec" => Self::Sec,
            "csc" => Self::Csc,
            "cot" => Self::Cot,
            "asin" | "arcsin" => Self::Asin,
            "acos" | "arccos" => Self::Acos,
            "atan" | "arctan" => Self::Atan,
            "sinh" => Self::Sinh,
            "cosh" => Self::Cosh,
            "tanh" => Self::Tanh,
            "asinh" => Self::Asinh,
            "acosh" => Self::Acosh,
            "atanh" => Self::Atanh,
            "exp" => Self::Exp,
            "ln" => Self::Ln,
            "log" | "log10" => Self::Log10,
            "log2" => Self::Log2,
            "sqrt" => Self::Sqrt,
            "abs" => Self::Abs,
            "floor" => Self::Floor,
            "ceil" => Self::Ceil,
            "round" => Self::Round,
            "trunc" => Self::Trunc,
            "sign" => Self::Sign,
            _ => return None,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum ParseError {
    Invalid,
    TooDeep,
}

impl Expr {
    fn evaluate(&self, input: f64) -> f64 {
        self.evaluate_with_angle_mode(input, false)
    }

    fn evaluate_with_angle_mode(&self, input: f64, degree_mode: bool) -> f64 {
        self.evaluate_with_variables(input, &HashMap::new(), degree_mode)
    }

    fn evaluate_with_variables(
        &self,
        input: f64,
        variables: &HashMap<String, f64>,
        degree_mode: bool,
    ) -> f64 {
        self.evaluate_with_xy(input, input, variables, degree_mode)
    }

    fn evaluate_with_xy(
        &self,
        x: f64,
        y: f64,
        variables: &HashMap<String, f64>,
        degree_mode: bool,
    ) -> f64 {
        match self {
            Expr::Number(value) => *value,
            Expr::X => x,
            Expr::Y => y,
            Expr::Variable(name) => variables.get(name).copied().unwrap_or(f64::NAN),
            Expr::Unary { op, value } => match op {
                UnaryOp::Positive => value.evaluate_with_xy(x, y, variables, degree_mode),
                UnaryOp::Negative => -value.evaluate_with_xy(x, y, variables, degree_mode),
            },
            Expr::Binary { op, left, right } => {
                let left = left.evaluate_with_xy(x, y, variables, degree_mode);
                let right = right.evaluate_with_xy(x, y, variables, degree_mode);
                match op {
                    BinaryOp::Add => left + right,
                    BinaryOp::Subtract => left - right,
                    BinaryOp::Multiply => left * right,
                    BinaryOp::Divide => left / right,
                    BinaryOp::Power => left.powf(right),
                }
            }
            Expr::Function { op, value } => {
                let value = value.evaluate_with_xy(x, y, variables, degree_mode);
                let angle = if degree_mode {
                    value.to_radians()
                } else {
                    value
                };
                match op {
                    Function::Sin => angle.sin(),
                    Function::Cos => angle.cos(),
                    Function::Tan => angle.tan(),
                    Function::Sec => 1.0 / angle.cos(),
                    Function::Csc => 1.0 / angle.sin(),
                    Function::Cot => 1.0 / angle.tan(),
                    Function::Asin => {
                        let result = value.asin();
                        if degree_mode {
                            result.to_degrees()
                        } else {
                            result
                        }
                    }
                    Function::Acos => {
                        let result = value.acos();
                        if degree_mode {
                            result.to_degrees()
                        } else {
                            result
                        }
                    }
                    Function::Atan => {
                        let result = value.atan();
                        if degree_mode {
                            result.to_degrees()
                        } else {
                            result
                        }
                    }
                    Function::Sinh => value.sinh(),
                    Function::Cosh => value.cosh(),
                    Function::Tanh => value.tanh(),
                    Function::Asinh => value.asinh(),
                    Function::Acosh => value.acosh(),
                    Function::Atanh => value.atanh(),
                    Function::Exp => value.exp(),
                    Function::Ln => value.ln(),
                    Function::Log2 => value.log2(),
                    Function::Log10 => value.log10(),
                    Function::Sqrt => value.sqrt(),
                    Function::Abs => value.abs(),
                    Function::Floor => value.floor(),
                    Function::Ceil => value.ceil(),
                    Function::Round => value.round(),
                    Function::Trunc => value.trunc(),
                    Function::Sign => {
                        if value > 0.0 {
                            1.0
                        } else if value < 0.0 {
                            -1.0
                        } else {
                            value
                        }
                    }
                }
            }
        }
    }

    fn variable_usage(&self) -> (bool, bool) {
        match self {
            Expr::Number(_) | Expr::Variable(_) => (false, false),
            Expr::X => (true, false),
            Expr::Y => (false, true),
            Expr::Unary { value, .. } | Expr::Function { value, .. } => value.variable_usage(),
            Expr::Binary { left, right, .. } => {
                let (left_x, left_y) = left.variable_usage();
                let (right_x, right_y) = right.variable_usage();
                (left_x || right_x, left_y || right_y)
            }
        }
    }

    fn referenced_variables(&self, variables: &mut std::collections::HashSet<String>) {
        match self {
            Expr::Variable(name) => {
                variables.insert(name.clone());
            }
            Expr::Unary { value, .. } | Expr::Function { value, .. } => {
                value.referenced_variables(variables);
            }
            Expr::Binary { left, right, .. } => {
                left.referenced_variables(variables);
                right.referenced_variables(variables);
            }
            Expr::Number(_) | Expr::X | Expr::Y => {}
        }
    }
}

fn lex(source: &str) -> Result<Vec<Token>, ParseError> {
    lex_with_mode(source, false)
}

fn lex_mathlive(source: &str) -> Result<Vec<Token>, ParseError> {
    lex_with_mode(source, true)
}

fn lex_with_mode(source: &str, split_variables: bool) -> Result<Vec<Token>, ParseError> {
    if source.len() > MAX_EXPRESSION_BYTES || !source.is_ascii() {
        return Err(ParseError::Invalid);
    }

    let bytes = source.as_bytes();
    let mut tokens = Vec::new();
    let mut index = 0;

    while index < bytes.len() {
        let current = bytes[index];
        if current.is_ascii_whitespace() {
            index += 1;
            continue;
        }

        if current.is_ascii_digit() || current == b'.' {
            let start = index;
            let mut saw_digit = false;
            while index < bytes.len() && bytes[index].is_ascii_digit() {
                saw_digit = true;
                index += 1;
            }
            if index < bytes.len() && bytes[index] == b'.' {
                index += 1;
                while index < bytes.len() && bytes[index].is_ascii_digit() {
                    saw_digit = true;
                    index += 1;
                }
            }
            if !saw_digit {
                return Err(ParseError::Invalid);
            }
            if index < bytes.len() && matches!(bytes[index], b'e' | b'E') {
                let exponent_start = index;
                index += 1;
                if index < bytes.len() && matches!(bytes[index], b'+' | b'-') {
                    index += 1;
                }
                let digits_start = index;
                while index < bytes.len() && bytes[index].is_ascii_digit() {
                    index += 1;
                }
                if digits_start == index {
                    index = exponent_start;
                }
            }
            let value = source[start..index]
                .parse::<f64>()
                .map_err(|_| ParseError::Invalid)?;
            if !value.is_finite() {
                return Err(ParseError::Invalid);
            }
            tokens.push(Token::Number(value));
            continue;
        }

        if current == b'\\' {
            index += 1;
            if matches!(bytes.get(index), Some(b',' | b';' | b':' | b' ')) {
                index += 1;
                continue;
            }
            let start = index;
            while index < bytes.len() && bytes[index].is_ascii_alphabetic() {
                index += 1;
            }
            if start == index {
                return Err(ParseError::Invalid);
            }
            if &source[start..index] == "log" {
                extend_log_base(bytes, &mut index);
            }
            let command = &source[start..index];
            match command {
                "left" | "right" => {}
                "cdot" | "times" => tokens.push(Token::Star),
                "pi" | "tau" | "theta" => tokens.push(Token::Ident(command.to_string())),
                "frac" | "sqrt" | "sin" | "cos" | "tan" | "sec" | "csc" | "cot" | "arcsin"
                | "arccos" | "arctan" | "sinh" | "cosh" | "tanh" | "asinh" | "acosh" | "atanh"
                | "exp" | "ln" | "log" | "log2" | "log10" | "abs" | "floor" | "ceil" | "round"
                | "trunc" | "sign" => tokens.push(Token::Ident(command.to_string())),
                _ => return Err(ParseError::Invalid),
            }
            continue;
        }

        if current.is_ascii_alphabetic() {
            let start = index;
            while index < bytes.len() && bytes[index].is_ascii_alphabetic() {
                index += 1;
            }
            if &source[start..index] == "log" {
                extend_log_base(bytes, &mut index);
            }
            let identifier = source[start..index].to_ascii_lowercase();
            if split_variables {
                push_mathlive_identifier(&mut tokens, &identifier);
            } else {
                tokens.push(Token::Ident(identifier));
            }
            continue;
        }

        let token = match current {
            b'+' => Token::Plus,
            b'-' => Token::Minus,
            b'*' => Token::Star,
            b'/' => Token::Slash,
            b'^' => Token::Caret,
            b'=' => Token::Equal,
            b'(' | b'{' | b'[' => Token::Open,
            b')' | b'}' | b']' => Token::Close,
            b',' => Token::Comma,
            _ => return Err(ParseError::Invalid),
        };
        tokens.push(token);
        index += 1;
    }

    Ok(tokens)
}

fn push_mathlive_identifier(tokens: &mut Vec<Token>, identifier: &str) {
    const FUNCTIONS: &[&str] = &[
        "arcsin", "arccos", "arctan", "asinh", "acosh", "atanh", "sin", "cos", "tan", "sec", "csc",
        "cot", "sinh", "cosh", "tanh", "exp", "ln", "log10", "log2", "log", "sqrt", "abs", "floor",
        "ceil", "round", "trunc", "sign", "asin", "acos", "atan",
    ];

    if identifier == "x"
        || identifier == "y"
        || matches!(identifier, "pi" | "tau" | "e")
        || Function::from_name(identifier).is_some()
    {
        tokens.push(Token::Ident(identifier.to_string()));
        return;
    }

    for function in FUNCTIONS {
        if identifier.len() > function.len() + 1 && identifier[1..].starts_with(function) {
            let remainder = &identifier[function.len() + 1..];
            tokens.push(Token::Ident(identifier[..1].to_string()));
            tokens.push(Token::Ident((*function).to_string()));
            tokens.push(Token::Open);
            push_variable_product(tokens, remainder);
            tokens.push(Token::Close);
            return;
        }
    }

    for function in FUNCTIONS {
        if let Some(remainder) = identifier.strip_prefix(function) {
            if !remainder.is_empty() {
                tokens.push(Token::Ident((*function).to_string()));
                tokens.push(Token::Open);
                push_variable_product(tokens, remainder);
                tokens.push(Token::Close);
                return;
            }
        }
    }

    push_variable_product(tokens, identifier);
}

fn push_variable_product(tokens: &mut Vec<Token>, source: &str) {
    for (index, variable) in source.chars().enumerate() {
        if index > 0 {
            tokens.push(Token::Star);
        }
        tokens.push(Token::Ident(variable.to_string()));
    }
}

struct Parser {
    tokens: Vec<Token>,
    index: usize,
}

impl Parser {
    fn new(tokens: Vec<Token>) -> Self {
        Self { tokens, index: 0 }
    }

    fn parse(mut self) -> Result<Expr, ParseError> {
        if self.tokens.len() >= 2
            && matches!(&self.tokens[0], Token::Ident(name) if name == "x" || name == "y")
            && self.tokens[1] == Token::Equal
        {
            self.index = 2;
        }
        let expression = self.parse_expression(0, 0)?;
        if self.index != self.tokens.len() {
            return Err(ParseError::Invalid);
        }
        Ok(expression)
    }

    fn parse_expression(
        &mut self,
        min_binding_power: u8,
        depth: usize,
    ) -> Result<Expr, ParseError> {
        if depth > MAX_PARSE_DEPTH {
            return Err(ParseError::TooDeep);
        }

        let mut left = self.parse_prefix(depth + 1)?;
        loop {
            let (left_binding_power, right_binding_power, operation, implicit) =
                match self.tokens.get(self.index) {
                    Some(Token::Plus) => (1, 2, Some(BinaryOp::Add), false),
                    Some(Token::Minus) => (1, 2, Some(BinaryOp::Subtract), false),
                    Some(Token::Star) => (3, 4, Some(BinaryOp::Multiply), false),
                    Some(Token::Slash) => (3, 4, Some(BinaryOp::Divide), false),
                    Some(Token::Caret) => (5, 5, Some(BinaryOp::Power), false),
                    Some(token) if starts_implicit_factor(token) => {
                        (3, 4, Some(BinaryOp::Multiply), true)
                    }
                    _ => break,
                };
            if left_binding_power < min_binding_power {
                break;
            }
            if !implicit {
                self.index += 1;
            }
            let right = self.parse_expression(right_binding_power, depth + 1)?;
            left = Expr::Binary {
                op: operation.ok_or(ParseError::Invalid)?,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    fn parse_prefix(&mut self, depth: usize) -> Result<Expr, ParseError> {
        if depth > MAX_PARSE_DEPTH {
            return Err(ParseError::TooDeep);
        }
        let token = self
            .tokens
            .get(self.index)
            .cloned()
            .ok_or(ParseError::Invalid)?;
        self.index += 1;

        match token {
            Token::Number(value) => Ok(Expr::Number(value)),
            Token::Plus => Ok(Expr::Unary {
                op: UnaryOp::Positive,
                value: Box::new(self.parse_expression(4, depth + 1)?),
            }),
            Token::Minus => Ok(Expr::Unary {
                op: UnaryOp::Negative,
                value: Box::new(self.parse_expression(4, depth + 1)?),
            }),
            Token::Open => {
                let expression = self.parse_expression(0, depth + 1)?;
                self.expect_close()?;
                Ok(expression)
            }
            Token::Ident(name) => self.parse_identifier(&name, depth + 1),
            _ => Err(ParseError::Invalid),
        }
    }

    fn parse_identifier(&mut self, name: &str, depth: usize) -> Result<Expr, ParseError> {
        match name {
            "x" => Ok(Expr::X),
            "y" => Ok(Expr::Y),
            "pi" => Ok(Expr::Number(std::f64::consts::PI)),
            "tau" => Ok(Expr::Number(std::f64::consts::TAU)),
            "e" => Ok(Expr::Number(std::f64::consts::E)),
            "frac" => {
                self.expect_open()?;
                let numerator = self.parse_expression(0, depth + 1)?;
                self.expect_close()?;
                self.expect_open()?;
                let denominator = self.parse_expression(0, depth + 1)?;
                self.expect_close()?;
                Ok(Expr::Binary {
                    op: BinaryOp::Divide,
                    left: Box::new(numerator),
                    right: Box::new(denominator),
                })
            }
            _ => match Function::from_name(name) {
                Some(function) => {
                    let value = if self.tokens.get(self.index) == Some(&Token::Open) {
                        self.index += 1;
                        let value = self.parse_expression(0, depth + 1)?;
                        self.expect_close()?;
                        value
                    } else {
                        self.parse_expression(4, depth + 1)?
                    };
                    Ok(Expr::Function {
                        op: function,
                        value: Box::new(value),
                    })
                }
                None => Ok(Expr::Variable(name.to_string())),
            },
        }
    }

    fn expect_open(&mut self) -> Result<(), ParseError> {
        if self.tokens.get(self.index) == Some(&Token::Open) {
            self.index += 1;
            Ok(())
        } else {
            Err(ParseError::Invalid)
        }
    }

    fn expect_close(&mut self) -> Result<(), ParseError> {
        if self.tokens.get(self.index) == Some(&Token::Close) {
            self.index += 1;
            Ok(())
        } else {
            Err(ParseError::Invalid)
        }
    }
}

fn extend_log_base(bytes: &[u8], index: &mut usize) {
    if bytes.get(*index) == Some(&b'2') {
        *index += 1;
    } else if bytes.get(*index) == Some(&b'1') && bytes.get(*index + 1) == Some(&b'0') {
        *index += 2;
    }
}

fn starts_implicit_factor(token: &Token) -> bool {
    matches!(token, Token::Number(_) | Token::Ident(_) | Token::Open)
}

fn compile(source: &str) -> Result<Expr, ParseError> {
    Parser::new(lex(source)?).parse()
}

fn compile_mathlive(source: &str) -> Result<Expr, ParseError> {
    Parser::new(lex_mathlive(source)?).parse()
}

fn compile_surface(source: &str) -> Result<Expr, ParseError> {
    let source = source.trim();
    let expression = source
        .split_once('=')
        .filter(|(left, _)| left.trim() == "z")
        .map_or(source, |(_, right)| right.trim());
    compile_mathlive(expression)
}

fn compile_curve(source: &str) -> Result<(Expr, &'static str), ParseError> {
    compile_curve_with_mode(source, false)
}

fn compile_mathlive_curve(source: &str) -> Result<(Expr, &'static str), ParseError> {
    compile_curve_with_mode(source, true)
}

fn compile_curve_with_mode(
    source: &str,
    split_variables: bool,
) -> Result<(Expr, &'static str), ParseError> {
    let source = source.trim();
    let assignment = source
        .split_once('=')
        .and_then(|(left, right)| match left.trim() {
            "x" => Some(("x", right)),
            "y" => Some(("y", right)),
            _ => None,
        });
    let source = assignment.map_or(source, |(_, right)| right);
    let expression = if split_variables {
        compile_mathlive(source)?
    } else {
        compile(source)?
    };
    let (uses_x, uses_y) = expression.variable_usage();
    let independent_variable = match assignment {
        Some(("x", _)) if !uses_x => "y",
        Some(("y", _)) if !uses_y => "x",
        Some(_) => return Err(ParseError::Invalid),
        None if uses_x && uses_y => return Err(ParseError::Invalid),
        None if uses_y => "y",
        None => "x",
    };
    Ok((expression, independent_variable))
}

pub fn evaluate_expression(source: &str, x: f64) -> Result<f64, &'static str> {
    compile_curve(source)
        .and_then(|(expression, independent_variable)| {
            let mut variables = std::collections::HashSet::new();
            expression.referenced_variables(&mut variables);
            if variables.is_empty() {
                Ok((expression, independent_variable))
            } else {
                Err(ParseError::Invalid)
            }
        })
        .map(|(expression, _)| expression.evaluate(x))
        .map_err(|_| "invalid expression")
}

fn box_json_result<T: serde::Serialize>(result: &T) -> *mut u8 {
    let json = serde_json::to_vec(result).expect("compiler result is serializable");
    let mut buffer = Vec::with_capacity(json.len() + 4);
    buffer.extend_from_slice(&(json.len() as u32).to_le_bytes());
    buffer.extend_from_slice(&json);
    Box::into_raw(buffer.into_boxed_slice()) as *mut u8
}

#[no_mangle]
pub extern "C" fn alloc(byte_length: usize) -> *mut u8 {
    let mut bytes = vec![0_u8; byte_length].into_boxed_slice();
    let pointer = bytes.as_mut_ptr();
    let _ = Box::into_raw(bytes);
    pointer
}

#[no_mangle]
pub extern "C" fn dealloc(pointer: *mut u8, byte_length: usize) {
    if !pointer.is_null() {
        let slice = ptr::slice_from_raw_parts_mut(pointer, byte_length);
        unsafe {
            drop(Box::from_raw(slice));
        }
    }
}

#[no_mangle]
/// # Safety
/// `source_pointer` must refer to `source_length` readable bytes. The returned buffer must be
/// released with `dealloc` using its prefixed length plus four bytes.
pub unsafe extern "C" fn compile_dsl(source_pointer: *const u8, source_length: usize) -> *mut u8 {
    let result = if source_pointer.is_null() {
        desmos_dsl::CompileResult {
            ok: false,
            output: None,
            diagnostics: vec![desmos_dsl::Diagnostic {
                phase: "compile",
                severity: "error",
                code: "E_BAD_SOURCE".to_string(),
                message: "DSL source buffer is missing.".to_string(),
                line: 1,
                col: 1,
                id: None,
                field: None,
            }],
        }
    } else if source_length > desmos_dsl::MAX_SOURCE_BYTES {
        desmos_dsl::CompileResult {
            ok: false,
            output: None,
            diagnostics: vec![desmos_dsl::Diagnostic {
                phase: "compile",
                severity: "error",
                code: "E_SOURCE_TOO_LARGE".to_string(),
                message: "DSL source exceeds the size limit.".to_string(),
                line: 1,
                col: 1,
                id: None,
                field: None,
            }],
        }
    } else {
        let source_bytes = std::slice::from_raw_parts(source_pointer, source_length);
        match std::str::from_utf8(source_bytes) {
            Ok(source) => compile_desmos_dsl(source),
            Err(_) => desmos_dsl::CompileResult {
                ok: false,
                output: None,
                diagnostics: vec![desmos_dsl::Diagnostic {
                    phase: "compile",
                    severity: "error",
                    code: "E_BAD_SOURCE".to_string(),
                    message: "DSL source is not valid UTF-8.".to_string(),
                    line: 1,
                    col: 1,
                    id: None,
                    field: None,
                }],
            },
        }
    };

    box_json_result(&result)
}

#[no_mangle]
/// # Safety
/// `source_pointer` must refer to `source_length` readable bytes. The returned buffer must be
/// released with `dealloc` using its prefixed length plus four bytes.
pub unsafe extern "C" fn sample_dsl(
    source_pointer: *const u8,
    source_length: usize,
    x_min: f64,
    x_max: f64,
    y_min: f64,
    y_max: f64,
    variables_pointer: *const u8,
    variables_length: usize,
    use_document_bounds: u32,
    is_3d: u32,
    x_log_scale: u32,
    y_log_scale: u32,
    z_log_scale: u32,
    plane: u32,
    sample_count: usize,
) -> *mut u8 {
    let result = if source_pointer.is_null() {
        desmos_dsl::NativeSampleResult {
            ok: false,
            output: None,
            samples: Vec::new(),
            paths: Vec::new(),
            surfaces: Vec::new(),
            diagnostics: vec![desmos_dsl::Diagnostic {
                phase: "compile",
                severity: "error",
                code: "E_BAD_SOURCE".to_string(),
                message: "DSL source buffer is missing.".to_string(),
                line: 1,
                col: 1,
                id: None,
                field: None,
            }],
        }
    } else if source_length > desmos_dsl::MAX_SOURCE_BYTES {
        desmos_dsl::NativeSampleResult {
            ok: false,
            output: None,
            samples: Vec::new(),
            paths: Vec::new(),
            surfaces: Vec::new(),
            diagnostics: vec![desmos_dsl::Diagnostic {
                phase: "compile",
                severity: "error",
                code: "E_SOURCE_TOO_LARGE".to_string(),
                message: "DSL source exceeds the size limit.".to_string(),
                line: 1,
                col: 1,
                id: None,
                field: None,
            }],
        }
    } else if plane > 2 {
        desmos_dsl::NativeSampleResult {
            ok: false,
            output: None,
            samples: Vec::new(),
            paths: Vec::new(),
            surfaces: Vec::new(),
            diagnostics: vec![desmos_dsl::Diagnostic {
                phase: "compile",
                severity: "error",
                code: "E_BAD_PLANE".to_string(),
                message: "The selected graph plane is invalid.".to_string(),
                line: 1,
                col: 1,
                id: None,
                field: Some("plane".to_string()),
            }],
        }
    } else {
        let source_bytes = std::slice::from_raw_parts(source_pointer, source_length);
        match std::str::from_utf8(source_bytes) {
            Ok(source)
                if !variables_pointer.is_null() && (1..=16_384).contains(&variables_length) =>
            {
                let variables_bytes =
                    std::slice::from_raw_parts(variables_pointer, variables_length);
                match serde_json::from_slice::<HashMap<String, f64>>(variables_bytes) {
                    Ok(variables) => desmos_dsl::sample_native_desmos_dsl(
                        source,
                        x_min,
                        x_max,
                        y_min,
                        y_max,
                        sample_count,
                        desmos_dsl::NativeSampleOptions {
                            variable_overrides: &variables,
                            use_document_bounds: use_document_bounds != 0,
                            is_3d: is_3d != 0,
                            plane: match plane {
                                1 => "xz",
                                2 => "yz",
                                _ => "xy",
                            },
                            x_log_scale: x_log_scale != 0,
                            y_log_scale: y_log_scale != 0,
                            z_log_scale: z_log_scale != 0,
                        },
                    ),
                    Err(_) => desmos_dsl::NativeSampleResult {
                        ok: false,
                        output: None,
                        samples: Vec::new(),
                        paths: Vec::new(),
                        surfaces: Vec::new(),
                        diagnostics: vec![desmos_dsl::Diagnostic {
                            phase: "compile",
                            severity: "error",
                            code: "E_BAD_SLIDER_VALUES".to_string(),
                            message: "Slider overrides must be a JSON object of numeric values."
                                .to_string(),
                            line: 1,
                            col: 1,
                            id: None,
                            field: Some("sliderValues".to_string()),
                        }],
                    },
                }
            }
            Ok(_) => desmos_dsl::NativeSampleResult {
                ok: false,
                output: None,
                samples: Vec::new(),
                paths: Vec::new(),
                surfaces: Vec::new(),
                diagnostics: vec![desmos_dsl::Diagnostic {
                    phase: "compile",
                    severity: "error",
                    code: "E_BAD_SLIDER_VALUES".to_string(),
                    message: "Slider override data is missing or exceeds the size limit."
                        .to_string(),
                    line: 1,
                    col: 1,
                    id: None,
                    field: Some("sliderValues".to_string()),
                }],
            },
            Err(_) => desmos_dsl::NativeSampleResult {
                ok: false,
                output: None,
                samples: Vec::new(),
                paths: Vec::new(),
                surfaces: Vec::new(),
                diagnostics: vec![desmos_dsl::Diagnostic {
                    phase: "compile",
                    severity: "error",
                    code: "E_BAD_SOURCE".to_string(),
                    message: "DSL source is not valid UTF-8.".to_string(),
                    line: 1,
                    col: 1,
                    id: None,
                    field: None,
                }],
            },
        }
    };

    box_json_result(&result)
}

#[no_mangle]
/// # Safety
/// `expression_pointer` must refer to `expression_length` readable bytes. The returned buffer
/// must be released with `dealloc` using its prefixed length plus four bytes.
pub unsafe extern "C" fn analyze_expression(
    expression_pointer: *const u8,
    expression_length: usize,
) -> *mut u8 {
    let result = if expression_pointer.is_null()
        || expression_length == 0
        || expression_length > MAX_EXPRESSION_BYTES
    {
        serde_json::json!({ "ok": false })
    } else {
        let bytes = unsafe { std::slice::from_raw_parts(expression_pointer, expression_length) };
        match std::str::from_utf8(bytes)
            .ok()
            .and_then(|source| compile_mathlive_curve(source).ok())
        {
            Some((expression, independent_variable)) => {
                let mut variables = HashSet::new();
                expression.referenced_variables(&mut variables);
                let mut variables: Vec<_> = variables.into_iter().collect();
                variables.sort();
                serde_json::json!({
                    "ok": true,
                    "independentVariable": independent_variable,
                    "variables": variables,
                })
            }
            None => serde_json::json!({ "ok": false }),
        }
    };

    box_json_result(&result)
}

#[no_mangle]
/// # Safety
/// `expression_pointer` must refer to `expression_length` readable bytes. The returned buffer
/// must be released with `dealloc` using its prefixed length plus four bytes.
pub unsafe extern "C" fn analyze_3d_expression(
    expression_pointer: *const u8,
    expression_length: usize,
) -> *mut u8 {
    let result = if expression_pointer.is_null()
        || expression_length == 0
        || expression_length > MAX_EXPRESSION_BYTES
    {
        serde_json::json!({ "ok": false })
    } else {
        let bytes = unsafe { std::slice::from_raw_parts(expression_pointer, expression_length) };
        let analysis = std::str::from_utf8(bytes).ok().and_then(|source| {
            let source = source.trim();
            if source.split_once('=').is_some_and(|(left, _)| left.trim() == "z") {
                compile_surface(source).ok().map(|expression| {
                    let mut variables = HashSet::new();
                    expression.referenced_variables(&mut variables);
                    (expression, "surface", None, variables)
                })
            } else {
                compile_mathlive_curve(source).ok().map(|(expression, variable)| {
                    let mut variables = HashSet::new();
                    expression.referenced_variables(&mut variables);
                    (expression, "curve", Some(variable), variables)
                })
            }
        });
        match analysis {
            Some((_, kind, independent_variable, variables)) => {
                let mut variables: Vec<_> = variables.into_iter().collect();
                variables.sort();
                serde_json::json!({
                    "ok": true,
                    "kind": kind,
                    "independentVariable": independent_variable,
                    "variables": variables,
                })
            }
            None => serde_json::json!({ "ok": false }),
        }
    };

    box_json_result(&result)
}

#[no_mangle]
/// # Safety
/// Input pointers must refer to readable buffers, and `output_pointer` must refer to a writable
/// array of `columns * rows` f64 values.
pub unsafe extern "C" fn sample_surface(
    expression_pointer: *const u8,
    expression_length: usize,
    x_min: f64,
    x_max: f64,
    y_min: f64,
    y_max: f64,
    variables_pointer: *const u8,
    variables_length: usize,
    x_log_scale: u32,
    y_log_scale: u32,
    output_pointer: *mut f64,
    columns: usize,
    rows: usize,
) -> i32 {
    let Some(sample_count) = columns.checked_mul(rows) else {
        return 2;
    };
    if expression_pointer.is_null()
        || variables_pointer.is_null()
        || output_pointer.is_null()
        || expression_length == 0
        || expression_length > MAX_EXPRESSION_BYTES
        || variables_length == 0
        || variables_length > 16_384
        || !(2..=MAX_SURFACE_SAMPLES).contains(&columns)
        || !(2..=MAX_SURFACE_SAMPLES).contains(&rows)
        || sample_count > MAX_SURFACE_SAMPLES * MAX_SURFACE_SAMPLES
    {
        return 2;
    }
    if !x_min.is_finite()
        || !x_max.is_finite()
        || x_min >= x_max
        || !y_min.is_finite()
        || !y_max.is_finite()
        || y_min >= y_max
        || (x_log_scale != 0 && x_min <= 0.0)
        || (y_log_scale != 0 && y_min <= 0.0)
    {
        return 3;
    }
    let source_bytes = unsafe { std::slice::from_raw_parts(expression_pointer, expression_length) };
    let source = match std::str::from_utf8(source_bytes) {
        Ok(source) => source,
        Err(_) => return 1,
    };
    let expression = match compile_surface(source) {
        Ok(expression) => expression,
        Err(_) => return 1,
    };
    let variable_bytes = unsafe { std::slice::from_raw_parts(variables_pointer, variables_length) };
    let variables = match serde_json::from_slice::<HashMap<String, f64>>(variable_bytes) {
        Ok(variables) if variables.values().all(|value| value.is_finite()) => variables,
        _ => return 5,
    };
    let mut referenced_variables = HashSet::new();
    expression.referenced_variables(&mut referenced_variables);
    if !referenced_variables
        .iter()
        .all(|name| variables.contains_key(name))
    {
        return 1;
    }

    let output = unsafe { std::slice::from_raw_parts_mut(output_pointer, sample_count) };
    for (index, value) in output.iter_mut().enumerate() {
        let row = index / columns;
        let column = index % columns;
        let x = sample_coordinate(
            x_min,
            x_max,
            column as f64 / (columns - 1) as f64,
            x_log_scale != 0,
        );
        let y = sample_coordinate(
            y_min,
            y_max,
            row as f64 / (rows - 1) as f64,
            y_log_scale != 0,
        );
        let z = expression.evaluate_with_xy(x, y, &variables, false);
        *value = if z.is_finite() { z } else { f64::NAN };
    }
    0
}

#[no_mangle]
/// # Safety
/// The pointers must refer to readable input and writable output buffers of the given lengths.
pub unsafe extern "C" fn sample(
    expression_pointer: *const u8,
    expression_length: usize,
    x_min: f64,
    x_max: f64,
    y_min: f64,
    y_max: f64,
    variables_pointer: *const u8,
    variables_length: usize,
    x_log_scale: u32,
    y_log_scale: u32,
    output_pointer: *mut f64,
    sample_count: usize,
) -> i32 {
    if expression_pointer.is_null()
        || variables_pointer.is_null()
        || output_pointer.is_null()
        || expression_length == 0
        || expression_length > MAX_EXPRESSION_BYTES
        || variables_length == 0
        || variables_length > 16_384
        || !(2..=MAX_SAMPLES).contains(&sample_count)
    {
        return 2;
    }
    if !x_min.is_finite()
        || !x_max.is_finite()
        || x_min >= x_max
        || !y_min.is_finite()
        || !y_max.is_finite()
        || y_min >= y_max
        || (x_log_scale != 0 && x_min <= 0.0)
        || (y_log_scale != 0 && y_min <= 0.0)
    {
        return 3;
    }

    let source_bytes = unsafe { std::slice::from_raw_parts(expression_pointer, expression_length) };
    let source = match std::str::from_utf8(source_bytes) {
        Ok(source) => source,
        Err(_) => return 1,
    };
    let variable_bytes = unsafe { std::slice::from_raw_parts(variables_pointer, variables_length) };
    let variables = match serde_json::from_slice::<HashMap<String, f64>>(variable_bytes) {
        Ok(variables) if variables.values().all(|value| value.is_finite()) => variables,
        _ => return 5,
    };
    let (expression, independent_variable) = match compile_mathlive_curve(source) {
        Ok(expression) => expression,
        Err(_) => return 1,
    };
    let mut referenced_variables = HashSet::new();
    expression.referenced_variables(&mut referenced_variables);
    if !referenced_variables
        .iter()
        .all(|name| variables.contains_key(name))
    {
        return 1;
    }
    let output = unsafe { std::slice::from_raw_parts_mut(output_pointer, sample_count) };
    let (range_min, range_max) = if independent_variable == "y" {
        (y_min, y_max)
    } else {
        (x_min, x_max)
    };
    let log_scale = if independent_variable == "y" {
        y_log_scale != 0
    } else {
        x_log_scale != 0
    };
    for (index, value) in output.iter_mut().enumerate() {
        let input = sample_coordinate(
            range_min,
            range_max,
            index as f64 / (sample_count - 1) as f64,
            log_scale,
        );
        *value = expression.evaluate_with_variables(input, &variables, false);
    }
    if independent_variable == "y" {
        4
    } else {
        0
    }
}

fn sample_coordinate(min: f64, max: f64, progress: f64, log_scale: bool) -> f64 {
    if log_scale {
        10.0_f64.powf(min.log10() + (max.log10() - min.log10()) * progress)
    } else {
        min + (max - min) * progress
    }
}

#[cfg(test)]
mod tests {
    use super::{compile, evaluate_expression};
    use std::collections::{HashMap, HashSet};

    fn close(actual: f64, expected: f64) {
        assert!((actual - expected).abs() < 1e-10, "{actual} != {expected}");
    }

    #[test]
    fn evaluates_arithmetic_precedence_and_implicit_multiplication() {
        close(evaluate_expression("2x + 3", 4.0).unwrap(), 11.0);
        close(evaluate_expression("2+3*4", 0.0).unwrap(), 14.0);
        close(evaluate_expression("2^3^2", 0.0).unwrap(), 512.0);
    }

    #[test]
    fn evaluates_mathlive_latex_functions_and_groups() {
        close(evaluate_expression(r"\frac{x^2}{2}", 4.0).unwrap(), 8.0);
        close(evaluate_expression(r"\sqrt{9}", 0.0).unwrap(), 3.0);
        close(
            evaluate_expression(r"\sin\left(\frac{\pi}{2}\right)", 0.0).unwrap(),
            1.0,
        );
    }

    #[test]
    fn supports_functions_of_y_with_or_without_an_explicit_x_assignment() {
        let (assigned, axis) = super::compile_curve("x=cos y").unwrap();
        assert_eq!(axis, "y");
        close(assigned.evaluate(0.0), 1.0);

        let (implicit, axis) = super::compile_curve("cos y").unwrap();
        assert_eq!(axis, "y");
        close(implicit.evaluate(std::f64::consts::PI), -1.0);

        let (latex_space, axis) = super::compile_curve(r"\cos\,y").unwrap();
        assert_eq!(axis, "y");
        close(latex_space.evaluate(0.0), 1.0);

        let (horizontal, axis) = super::compile_curve("y=cos x").unwrap();
        assert_eq!(axis, "x");
        close(horizontal.evaluate(0.0), 1.0);

        assert!(super::compile_curve("x=cos x").is_err());
        assert!(super::compile_curve("x+y").is_err());
    }

    #[test]
    fn resolves_slider_variables_in_mathlive_sine_expressions() {
        for (source, expected_variables, expected_value) in [
            (r"y=a\sin x", vec!["a"], 1.0),
            (r"y=a\sin(fx)", vec!["a", "f"], 2.0),
            ("y=asinx", vec!["a"], 1.0),
            ("y=asinfx", vec!["a", "f"], 2.0),
        ] {
            let (expression, axis) = super::compile_mathlive_curve(source).unwrap();
            assert_eq!(axis, "x");
            let mut variables = HashSet::new();
            expression.referenced_variables(&mut variables);
            assert_eq!(
                variables,
                expected_variables.into_iter().map(str::to_string).collect()
            );
            let values = HashMap::from([("a".to_string(), 2.0), ("f".to_string(), 3.0)]);
            close(
                expression.evaluate_with_variables(std::f64::consts::FRAC_PI_6, &values, false),
                expected_value,
            );
        }
    }

    #[test]
    fn accepts_a_y_equals_prefix_and_constants() {
        close(
            evaluate_expression("y=2x+e", 1.0).unwrap(),
            2.0 + std::f64::consts::E,
        );
        close(
            evaluate_expression(r"\tau", 0.0).unwrap(),
            std::f64::consts::TAU,
        );
    }

    #[test]
    fn evaluates_exponential_inverse_trig_and_hyperbolic_functions() {
        close(
            evaluate_expression(r"\exp(1)", 0.0).unwrap(),
            std::f64::consts::E,
        );
        close(
            evaluate_expression(r"\arcsin(1)", 0.0).unwrap(),
            std::f64::consts::FRAC_PI_2,
        );
        close(evaluate_expression(r"\arccos(1)", 0.0).unwrap(), 0.0);
        close(
            evaluate_expression(r"\arctan(1)", 0.0).unwrap(),
            std::f64::consts::FRAC_PI_4,
        );
        close(evaluate_expression(r"\sinh(0)", 0.0).unwrap(), 0.0);
        close(evaluate_expression(r"\cosh(0)", 0.0).unwrap(), 1.0);
        close(evaluate_expression(r"\tanh(0)", 0.0).unwrap(), 0.0);
        close(evaluate_expression("asinh(0)", 0.0).unwrap(), 0.0);
        close(evaluate_expression("acosh(1)", 0.0).unwrap(), 0.0);
        close(evaluate_expression("atanh(0)", 0.0).unwrap(), 0.0);
    }

    #[test]
    fn evaluates_reciprocal_trig_logs_and_rounding_functions() {
        close(evaluate_expression(r"\sec(0)", 0.0).unwrap(), 1.0);
        close(
            evaluate_expression(r"\csc\left(\frac{\pi}{2}\right)", 0.0).unwrap(),
            1.0,
        );
        close(
            evaluate_expression(r"\cot\left(\frac{\pi}{4}\right)", 0.0).unwrap(),
            1.0,
        );
        close(evaluate_expression("log2(8)", 0.0).unwrap(), 3.0);
        close(evaluate_expression("log10(100)", 0.0).unwrap(), 2.0);
        close(evaluate_expression("log(100)", 0.0).unwrap(), 2.0);
        close(evaluate_expression("floor(2.9)", 0.0).unwrap(), 2.0);
        close(evaluate_expression("ceil(2.1)", 0.0).unwrap(), 3.0);
        close(evaluate_expression("round(2.5)", 0.0).unwrap(), 3.0);
        close(evaluate_expression("trunc(-2.9)", 0.0).unwrap(), -2.0);
        close(evaluate_expression("sign(-2)", 0.0).unwrap(), -1.0);
        close(evaluate_expression("sign(0)", 0.0).unwrap(), 0.0);
    }

    #[test]
    fn evaluates_trigonometry_in_degrees_when_requested() {
        let sine = compile("sin(30)").unwrap();
        assert!((sine.evaluate_with_angle_mode(0.0, true) - 0.5).abs() < 1e-12);

        let inverse_sine = compile("arcsin(0.5)").unwrap();
        assert!((inverse_sine.evaluate_with_angle_mode(0.0, true) - 30.0).abs() < 1e-12);

        assert!((sine.evaluate(0.0) - 30.0_f64.sin()).abs() < 1e-12);
    }

    #[test]
    fn rejects_unknown_symbols_and_javascript_syntax() {
        assert!(evaluate_expression("window.alert(1)", 0.0).is_err());
        assert!(evaluate_expression("a*x", 0.0).is_err());
    }

    #[test]
    fn returns_non_finite_values_for_domain_errors() {
        assert!(evaluate_expression(r"\sqrt{-1}", 0.0).unwrap().is_nan());
        assert!(evaluate_expression("asin(2)", 0.0).unwrap().is_nan());
        assert!(evaluate_expression("acosh(0)", 0.0).unwrap().is_nan());
        assert!(evaluate_expression("1/0", 0.0).unwrap().is_infinite());
    }
}
