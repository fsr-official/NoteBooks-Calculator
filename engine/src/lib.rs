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
const MAX_LIST_ITEMS: usize = 4096;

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
    NotEqual,
    Less,
    LessEqual,
    Greater,
    GreaterEqual,
    Open,
    Close,
    OpenBrace,
    CloseBrace,
    OpenBracket,
    CloseBracket,
    Colon,
    Comma,
    Dot,
    Percent,
    Degree,
    Underscore,
    Factorial,
    AbsOpen,
    AbsClose,
    Sum,
    Integral,
    Differential(String),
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
    Factorial(Box<Expr>),
    Binomial {
        n: Box<Expr>,
        k: Box<Expr>,
    },
    MinMax {
        op: MinMaxOp,
        left: Box<Expr>,
        right: Box<Expr>,
    },
    Summation {
        index: String,
        start: Box<Expr>,
        end: Box<Expr>,
        body: Box<Expr>,
    },
    Integral {
        index: String,
        start: Box<Expr>,
        end: Box<Expr>,
        body: Box<Expr>,
    },
    UserFunctionCall {
        name: String,
        argument: Box<Expr>,
    },
    ComparisonChain {
        operands: Vec<Expr>,
        operators: Vec<ComparisonOp>,
    },
    Piecewise {
        cases: Vec<(Expr, Expr)>,
        default: Option<Box<Expr>>,
    },
    List(Vec<Expr>),
    Range {
        start: Box<Expr>,
        end: Box<Expr>,
        step: Box<Expr>,
    },
    ListIndex {
        list: Box<Expr>,
        index: Box<Expr>,
    },
    Reduce {
        op: Reducer,
        values: Vec<Expr>,
    },
    AdvancedCall {
        name: String,
        arguments: Vec<Expr>,
    },
    Distribution {
        kind: Distribution,
        parameters: Vec<Expr>,
    },
    Degrees(Box<Expr>),
    Percent(Box<Expr>),
}

#[derive(Clone, Copy, Debug)]
enum ComparisonOp {
    Equal,
    NotEqual,
    Less,
    LessEqual,
    Greater,
    GreaterEqual,
}

#[derive(Clone, Copy, Debug)]
enum MinMaxOp {
    Minimum,
    Maximum,
}

#[derive(Clone, Copy, Debug)]
enum Reducer {
    Sum,
    Product,
    Mean,
    Median,
    PopulationStdDev,
    Count,
    Minimum,
    Maximum,
}

#[derive(Clone, Copy, Debug)]
enum Distribution {
    Normal,
    NormalCdf,
    Binomial,
    BinomialCdf,
    Uniform,
    UniformCdf,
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
            "sign" | "sgn" => Self::Sign,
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

    fn bounded_range(start: f64, end: f64, step: f64) -> Option<Vec<f64>> {
        if !start.is_finite()
            || !end.is_finite()
            || !step.is_finite()
            || step == 0.0
            || ((end - start).signum() != 0.0 && (end - start).signum() != step.signum())
        {
            return None;
        }
        let quotient = (end - start) / step;
        if !quotient.is_finite() || quotient < 0.0 {
            return None;
        }
        let tolerance = f64::EPSILON * quotient.abs().max(1.0) * 4.0;
        let last_index = (quotient + tolerance).floor();
        if last_index + 1.0 > MAX_LIST_ITEMS as f64 {
            return None;
        }
        let mut values = Vec::with_capacity(last_index as usize + 1);
        for index in 0..=last_index as usize {
            let value = start + index as f64 * step;
            if !value.is_finite() {
                return None;
            }
            values.push(value);
        }
        Some(values)
    }

    fn evaluate_reducer(op: Reducer, values: &[f64]) -> f64 {
        if values.iter().any(|value| !value.is_finite()) {
            return f64::NAN;
        }
        if values.is_empty() {
            return match op {
                Reducer::Sum | Reducer::Count => 0.0,
                Reducer::Product => 1.0,
                _ => f64::NAN,
            };
        }
        match op {
            Reducer::Sum => values.iter().sum(),
            Reducer::Product => values.iter().product(),
            Reducer::Mean => values.iter().sum::<f64>() / values.len() as f64,
            Reducer::Median => {
                let mut sorted = values.to_vec();
                sorted.sort_by(f64::total_cmp);
                let middle = sorted.len() / 2;
                if sorted.len() % 2 == 0 {
                    (sorted[middle - 1] + sorted[middle]) / 2.0
                } else {
                    sorted[middle]
                }
            }
            Reducer::PopulationStdDev => {
                let mean = values.iter().sum::<f64>() / values.len() as f64;
                (values
                    .iter()
                    .map(|value| (value - mean).powi(2))
                    .sum::<f64>()
                    / values.len() as f64)
                    .sqrt()
            }
            Reducer::Count => values.len() as f64,
            Reducer::Minimum => values.iter().copied().fold(f64::INFINITY, f64::min),
            Reducer::Maximum => values.iter().copied().fold(f64::NEG_INFINITY, f64::max),
        }
    }

    fn evaluate_advanced_call(
        name: &str,
        arguments: &[Expr],
        x: f64,
        y: f64,
        variables: &HashMap<String, f64>,
        degree_mode: bool,
    ) -> f64 {
        let values: Vec<f64> = arguments
            .iter()
            .map(|argument| argument.evaluate_with_xy(x, y, variables, degree_mode))
            .collect();
        match name {
            "percentof" if values.len() == 2 => values[0] * values[1] / 100.0,
            "nth" if values.len() == 2 => {
                if values[1].is_finite() && values[1].fract() == 0.0 && values[1] >= 1.0 {
                    arguments[0]
                        .evaluate_list_with_xy(x, y, variables, degree_mode)
                        .and_then(|list| list.get(values[1] as usize - 1).copied())
                        .unwrap_or(f64::NAN)
                } else {
                    f64::NAN
                }
            }
            "random" if values.len() == 1 && values[0].is_finite() => {
                Self::seeded_uniform(values[0].to_bits())
            }
            "normalrandom" if values.len() == 1 && values[0].is_finite() => {
                let seed = values[0].to_bits();
                let first = Self::seeded_uniform(seed).max(f64::MIN_POSITIVE);
                let second = Self::seeded_uniform(seed.wrapping_add(1));
                (-2.0 * first.ln()).sqrt() * (std::f64::consts::TAU * second).cos()
            }
            "slope" | "intercept" | "r2" if arguments.len() == 2 => {
                let Some(xs) = arguments[0].evaluate_list_with_xy(x, y, variables, degree_mode)
                else {
                    return f64::NAN;
                };
                let Some(ys) = arguments[1].evaluate_list_with_xy(x, y, variables, degree_mode)
                else {
                    return f64::NAN;
                };
                Self::regression_statistic(name, &xs, &ys)
            }
            _ => f64::NAN,
        }
    }

    fn seeded_uniform(seed: u64) -> f64 {
        let mut value = seed.wrapping_add(0x9E37_79B9_7F4A_7C15);
        value = (value ^ (value >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        value = (value ^ (value >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        value ^= value >> 31;
        (value >> 11) as f64 / (1_u64 << 53) as f64
    }

    fn regression_statistic(name: &str, xs: &[f64], ys: &[f64]) -> f64 {
        if xs.len() != ys.len()
            || xs.len() < 2
            || xs.len() > MAX_LIST_ITEMS
            || xs.iter().chain(ys).any(|value| !value.is_finite())
        {
            return f64::NAN;
        }
        let x_mean = xs.iter().sum::<f64>() / xs.len() as f64;
        let y_mean = ys.iter().sum::<f64>() / ys.len() as f64;
        let covariance = xs
            .iter()
            .zip(ys)
            .map(|(x, y)| (x - x_mean) * (y - y_mean))
            .sum::<f64>();
        let x_variance = xs.iter().map(|x| (x - x_mean).powi(2)).sum::<f64>();
        let y_variance = ys.iter().map(|y| (y - y_mean).powi(2)).sum::<f64>();
        if x_variance == 0.0 {
            return f64::NAN;
        }
        let slope = covariance / x_variance;
        let intercept = y_mean - slope * x_mean;
        match name {
            "slope" => slope,
            "intercept" => intercept,
            "r2" if y_variance == 0.0 => f64::NAN,
            "r2" => ((covariance * covariance) / (x_variance * y_variance)).clamp(0.0, 1.0),
            _ => f64::NAN,
        }
    }

    fn normal_cdf(value: f64) -> f64 {
        if !value.is_finite() {
            return if value.is_sign_positive() { 1.0 } else { 0.0 };
        }
        if value == 0.0 {
            return 0.5;
        }
        let z = value.abs() / std::f64::consts::SQRT_2;
        let t = 1.0 / (1.0 + 0.327_591_1 * z);
        let erf = 1.0
            - (((((1.061_405_429 * t - 1.453_152_027) * t + 1.421_413_741) * t - 0.284_496_736)
                * t
                + 0.254_829_592)
                * t)
                * (-z * z).exp();
        0.5 * (1.0 + erf.copysign(value))
    }

    fn distribution_value(kind: Distribution, values: &[f64]) -> f64 {
        match (kind, values) {
            (Distribution::Normal, [x, mean, deviation])
                if deviation.is_finite() && *deviation > 0.0 =>
            {
                let z = (x - mean) / deviation;
                (-0.5 * z * z).exp() / (deviation * (2.0 * std::f64::consts::PI).sqrt())
            }
            (Distribution::Binomial, [k, n, probability])
                if n.is_finite()
                    && n.fract() == 0.0
                    && *n >= 0.0
                    && *n <= 1024.0
                    && k.is_finite()
                    && k.fract() == 0.0
                    && *k >= 0.0
                    && *k <= *n
                    && probability.is_finite()
                    && (0.0..=1.0).contains(probability) =>
            {
                let n = *n as u64;
                let k = *k as u64;
                let reduced_k = k.min(n - k);
                let coefficient = (1..=reduced_k).fold(1.0, |result, index| {
                    result * (n - reduced_k + index) as f64 / index as f64
                });
                coefficient * probability.powf(k as f64) * (1.0 - probability).powf((n - k) as f64)
            }
            (Distribution::NormalCdf, [x, mean, deviation])
                if deviation.is_finite() && *deviation > 0.0 =>
            {
                Self::normal_cdf((x - mean) / deviation)
            }
            (Distribution::BinomialCdf, [k, n, probability])
                if n.is_finite()
                    && n.fract() == 0.0
                    && *n >= 0.0
                    && *n <= 1024.0
                    && k.is_finite()
                    && probability.is_finite()
                    && (0.0..=1.0).contains(probability) =>
            {
                if *k < 0.0 {
                    0.0
                } else {
                    let upper = (*k).floor().min(*n) as u64;
                    (0..=upper)
                        .map(|amount| {
                            Self::distribution_value(
                                Distribution::Binomial,
                                &[amount as f64, *n, *probability],
                            )
                        })
                        .sum::<f64>()
                        .min(1.0)
                }
            }
            (Distribution::Uniform, [x, lower, upper])
                if lower.is_finite() && upper.is_finite() && lower < upper =>
            {
                if x < lower || x > upper {
                    0.0
                } else {
                    1.0 / (upper - lower)
                }
            }
            (Distribution::UniformCdf, [x, lower, upper])
                if lower.is_finite() && upper.is_finite() && lower < upper =>
            {
                ((x - lower) / (upper - lower)).clamp(0.0, 1.0)
            }
            _ => f64::NAN,
        }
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
                let explicit_degrees = matches!(value.as_ref(), Expr::Degrees(_));
                let value = value.evaluate_with_xy(x, y, variables, degree_mode);
                let angle = if degree_mode && !explicit_degrees {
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
            Expr::Factorial(value) => {
                let value = value.evaluate_with_xy(x, y, variables, degree_mode);
                if !value.is_finite() || value < 0.0 || value.fract() != 0.0 || value > 170.0 {
                    return f64::NAN;
                }
                (2..=value as u64).fold(1.0, |result, factor| result * factor as f64)
            }
            Expr::Binomial { n, k } => {
                let n = n.evaluate_with_xy(x, y, variables, degree_mode);
                let k = k.evaluate_with_xy(x, y, variables, degree_mode);
                if !n.is_finite()
                    || !k.is_finite()
                    || n < 0.0
                    || k < 0.0
                    || n.fract() != 0.0
                    || k.fract() != 0.0
                    || k > n
                    || n > 10_000.0
                {
                    return f64::NAN;
                }
                let n = n as u64;
                let k = (k as u64).min(n - k as u64);
                (1..=k).fold(1.0, |result, index| {
                    result * (n - k + index) as f64 / index as f64
                })
            }
            Expr::MinMax { op, left, right } => {
                let left = left.evaluate_with_xy(x, y, variables, degree_mode);
                let right = right.evaluate_with_xy(x, y, variables, degree_mode);
                if !left.is_finite() || !right.is_finite() {
                    return f64::NAN;
                }
                match op {
                    MinMaxOp::Minimum => left.min(right),
                    MinMaxOp::Maximum => left.max(right),
                }
            }
            Expr::Summation {
                index,
                start,
                end,
                body,
            } => {
                let start = start.evaluate_with_xy(x, y, variables, degree_mode);
                let end = end.evaluate_with_xy(x, y, variables, degree_mode);
                if !start.is_finite()
                    || !end.is_finite()
                    || start.fract() != 0.0
                    || end.fract() != 0.0
                    || start.abs() > 10_000.0
                    || end.abs() > 10_000.0
                    || end - start > 4_096.0
                {
                    return f64::NAN;
                }
                let mut total = 0.0;
                let mut scoped_variables = variables.clone();
                for value in (start as i64)..=(end as i64) {
                    scoped_variables.insert(index.clone(), value as f64);
                    let term = body.evaluate_with_xy(x, y, &scoped_variables, degree_mode);
                    if !term.is_finite() {
                        return f64::NAN;
                    }
                    total += term;
                    if !total.is_finite() {
                        return f64::NAN;
                    }
                }
                total
            }
            Expr::Integral {
                index,
                start,
                end,
                body,
            } => {
                let start = start.evaluate_with_xy(x, y, variables, degree_mode);
                let end = end.evaluate_with_xy(x, y, variables, degree_mode);
                if !start.is_finite() || !end.is_finite() || (end - start).abs() > 1_000_000.0 {
                    return f64::NAN;
                }
                const STEPS: usize = 128;
                let step = (end - start) / STEPS as f64;
                let mut scoped_variables = variables.clone();
                let mut total = 0.0;
                for sample in 0..=STEPS {
                    scoped_variables.insert(index.clone(), start + sample as f64 * step);
                    let value = body.evaluate_with_xy(x, y, &scoped_variables, degree_mode);
                    if !value.is_finite() {
                        return f64::NAN;
                    }
                    let weight = if sample == 0 || sample == STEPS {
                        1.0
                    } else if sample % 2 == 0 {
                        2.0
                    } else {
                        4.0
                    };
                    total += weight * value;
                }
                total * step / 3.0
            }
            Expr::UserFunctionCall { .. } => f64::NAN,
            Expr::ComparisonChain {
                operands,
                operators,
            } => {
                for (index, operator) in operators.iter().enumerate() {
                    let left = operands[index].evaluate_with_xy(x, y, variables, degree_mode);
                    let right = operands[index + 1].evaluate_with_xy(x, y, variables, degree_mode);
                    if !left.is_finite() || !right.is_finite() {
                        return f64::NAN;
                    }
                    let matches = match operator {
                        ComparisonOp::Equal => left == right,
                        ComparisonOp::NotEqual => left != right,
                        ComparisonOp::Less => left < right,
                        ComparisonOp::LessEqual => left <= right,
                        ComparisonOp::Greater => left > right,
                        ComparisonOp::GreaterEqual => left >= right,
                    };
                    if !matches {
                        return 0.0;
                    }
                }
                1.0
            }
            Expr::Piecewise { cases, default } => {
                for (condition, value) in cases {
                    let condition = condition.evaluate_with_xy(x, y, variables, degree_mode);
                    if condition.is_finite() && condition != 0.0 {
                        return value.evaluate_with_xy(x, y, variables, degree_mode);
                    }
                }
                default.as_ref().map_or(f64::NAN, |value| {
                    value.evaluate_with_xy(x, y, variables, degree_mode)
                })
            }
            Expr::List(_) | Expr::Range { .. } => f64::NAN,
            Expr::Distribution { kind, parameters } => Self::distribution_value(
                *kind,
                &parameters
                    .iter()
                    .map(|value| value.evaluate_with_xy(x, y, variables, degree_mode))
                    .collect::<Vec<_>>(),
            ),
            Expr::ListIndex { list, index } => {
                let values = list.evaluate_list_with_xy(x, y, variables, degree_mode);
                let index = index.evaluate_with_xy(x, y, variables, degree_mode);
                if !index.is_finite() || index.fract() != 0.0 || index < 1.0 {
                    return f64::NAN;
                }
                values
                    .and_then(|values| values.get(index as usize - 1).copied())
                    .unwrap_or(f64::NAN)
            }
            Expr::Reduce { op, values } => {
                let mut numbers = Vec::new();
                for value in values {
                    if let Some(list) = value.evaluate_list_with_xy(x, y, variables, degree_mode) {
                        numbers.extend(list);
                    } else {
                        numbers.push(value.evaluate_with_xy(x, y, variables, degree_mode));
                    }
                    if numbers.len() > MAX_LIST_ITEMS {
                        return f64::NAN;
                    }
                }
                Self::evaluate_reducer(*op, &numbers)
            }
            Expr::AdvancedCall { name, arguments } => {
                Self::evaluate_advanced_call(name, arguments, x, y, variables, degree_mode)
            }
            Expr::Degrees(value) => value
                .evaluate_with_xy(x, y, variables, degree_mode)
                .to_radians(),
            Expr::Percent(value) => value.evaluate_with_xy(x, y, variables, degree_mode) / 100.0,
        }
    }

    fn evaluate_list_with_xy(
        &self,
        x: f64,
        y: f64,
        variables: &HashMap<String, f64>,
        degree_mode: bool,
    ) -> Option<Vec<f64>> {
        match self {
            Expr::List(values) => Some(
                values
                    .iter()
                    .map(|value| value.evaluate_with_xy(x, y, variables, degree_mode))
                    .collect(),
            ),
            Expr::Range { start, end, step } => {
                let start = start.evaluate_with_xy(x, y, variables, degree_mode);
                let end = end.evaluate_with_xy(x, y, variables, degree_mode);
                let step = step.evaluate_with_xy(x, y, variables, degree_mode);
                Self::bounded_range(start, end, step)
            }
            _ => None,
        }
    }

    fn requires_ans(&self) -> bool {
        match self {
            Expr::Variable(name) => name == "Ans",
            Expr::Unary { value, .. }
            | Expr::Function { value, .. }
            | Expr::Factorial(value)
            | Expr::Degrees(value)
            | Expr::Percent(value) => value.requires_ans(),
            Expr::Binary { left, right, .. } => left.requires_ans() || right.requires_ans(),
            Expr::Binomial { n, k }
            | Expr::MinMax {
                left: n, right: k, ..
            } => n.requires_ans() || k.requires_ans(),
            Expr::Summation {
                start, end, body, ..
            }
            | Expr::Integral {
                start, end, body, ..
            } => start.requires_ans() || end.requires_ans() || body.requires_ans(),
            Expr::UserFunctionCall { argument, .. } => argument.requires_ans(),
            Expr::ComparisonChain { operands, .. } => operands.iter().any(Expr::requires_ans),
            Expr::Piecewise { cases, default } => {
                cases
                    .iter()
                    .any(|(condition, value)| condition.requires_ans() || value.requires_ans())
                    || default.as_deref().is_some_and(Expr::requires_ans)
            }
            Expr::List(values) | Expr::Reduce { values, .. } => {
                values.iter().any(Expr::requires_ans)
            }
            Expr::Range { start, end, step } => {
                start.requires_ans() || end.requires_ans() || step.requires_ans()
            }
            Expr::ListIndex { list, index } => list.requires_ans() || index.requires_ans(),
            Expr::AdvancedCall { arguments, .. }
            | Expr::Distribution {
                parameters: arguments,
                ..
            } => arguments.iter().any(Expr::requires_ans),
            Expr::Number(_) | Expr::X | Expr::Y => false,
        }
    }

    fn substitute_parameter(&self, parameter: &str, argument: &Expr) -> Self {
        match self {
            Expr::X if parameter == "x" => argument.clone(),
            Expr::Y if parameter == "y" => argument.clone(),
            Expr::Variable(name) if name == parameter => argument.clone(),
            Expr::Unary { op, value } => Expr::Unary {
                op: *op,
                value: Box::new(value.substitute_parameter(parameter, argument)),
            },
            Expr::Binary { op, left, right } => Expr::Binary {
                op: *op,
                left: Box::new(left.substitute_parameter(parameter, argument)),
                right: Box::new(right.substitute_parameter(parameter, argument)),
            },
            Expr::Function { op, value } => Expr::Function {
                op: *op,
                value: Box::new(value.substitute_parameter(parameter, argument)),
            },
            Expr::Factorial(value) => {
                Expr::Factorial(Box::new(value.substitute_parameter(parameter, argument)))
            }
            Expr::Binomial { n, k } => Expr::Binomial {
                n: Box::new(n.substitute_parameter(parameter, argument)),
                k: Box::new(k.substitute_parameter(parameter, argument)),
            },
            Expr::MinMax { op, left, right } => Expr::MinMax {
                op: *op,
                left: Box::new(left.substitute_parameter(parameter, argument)),
                right: Box::new(right.substitute_parameter(parameter, argument)),
            },
            Expr::Summation {
                index,
                start,
                end,
                body,
            } => Expr::Summation {
                index: index.clone(),
                start: Box::new(start.substitute_parameter(parameter, argument)),
                end: Box::new(end.substitute_parameter(parameter, argument)),
                body: Box::new(if index == parameter {
                    (**body).clone()
                } else {
                    body.substitute_parameter(parameter, argument)
                }),
            },
            Expr::Integral {
                index,
                start,
                end,
                body,
            } => Expr::Integral {
                index: index.clone(),
                start: Box::new(start.substitute_parameter(parameter, argument)),
                end: Box::new(end.substitute_parameter(parameter, argument)),
                body: Box::new(if index == parameter {
                    (**body).clone()
                } else {
                    body.substitute_parameter(parameter, argument)
                }),
            },
            Expr::UserFunctionCall {
                name,
                argument: value,
            } => Expr::UserFunctionCall {
                name: name.clone(),
                argument: Box::new(value.substitute_parameter(parameter, argument)),
            },
            Expr::ComparisonChain {
                operands,
                operators,
            } => Expr::ComparisonChain {
                operands: operands
                    .iter()
                    .map(|value| value.substitute_parameter(parameter, argument))
                    .collect(),
                operators: operators.clone(),
            },
            Expr::Piecewise { cases, default } => Expr::Piecewise {
                cases: cases
                    .iter()
                    .map(|(condition, value)| {
                        (
                            condition.substitute_parameter(parameter, argument),
                            value.substitute_parameter(parameter, argument),
                        )
                    })
                    .collect(),
                default: default
                    .as_ref()
                    .map(|value| Box::new(value.substitute_parameter(parameter, argument))),
            },
            Expr::List(values) => Expr::List(
                values
                    .iter()
                    .map(|value| value.substitute_parameter(parameter, argument))
                    .collect(),
            ),
            Expr::Range { start, end, step } => Expr::Range {
                start: Box::new(start.substitute_parameter(parameter, argument)),
                end: Box::new(end.substitute_parameter(parameter, argument)),
                step: Box::new(step.substitute_parameter(parameter, argument)),
            },
            Expr::ListIndex { list, index } => Expr::ListIndex {
                list: Box::new(list.substitute_parameter(parameter, argument)),
                index: Box::new(index.substitute_parameter(parameter, argument)),
            },
            Expr::Reduce { op, values } => Expr::Reduce {
                op: *op,
                values: values
                    .iter()
                    .map(|value| value.substitute_parameter(parameter, argument))
                    .collect(),
            },
            Expr::AdvancedCall { name, arguments } => Expr::AdvancedCall {
                name: name.clone(),
                arguments: arguments
                    .iter()
                    .map(|value| value.substitute_parameter(parameter, argument))
                    .collect(),
            },
            Expr::Distribution { kind, parameters } => Expr::Distribution {
                kind: *kind,
                parameters: parameters
                    .iter()
                    .map(|value| value.substitute_parameter(parameter, argument))
                    .collect(),
            },
            Expr::Degrees(value) => {
                Expr::Degrees(Box::new(value.substitute_parameter(parameter, argument)))
            }
            Expr::Percent(value) => {
                Expr::Percent(Box::new(value.substitute_parameter(parameter, argument)))
            }
            _ => self.clone(),
        }
    }

    fn expand_user_functions(
        &self,
        definitions: &HashMap<String, (String, Expr)>,
        stack: &mut Vec<String>,
        depth: usize,
    ) -> Result<Self, ParseError> {
        if depth > MAX_PARSE_DEPTH {
            return Err(ParseError::TooDeep);
        }
        match self {
            Expr::UserFunctionCall { name, argument } => {
                if stack.contains(name) {
                    return Err(ParseError::Invalid);
                }
                let (parameter, body) = definitions.get(name).ok_or(ParseError::Invalid)?;
                let argument = argument.expand_user_functions(definitions, stack, depth + 1)?;
                stack.push(name.clone());
                let expanded = body
                    .substitute_parameter(parameter, &argument)
                    .expand_user_functions(definitions, stack, depth + 1);
                stack.pop();
                expanded
            }
            Expr::Unary { op, value } => Ok(Expr::Unary {
                op: *op,
                value: Box::new(value.expand_user_functions(definitions, stack, depth + 1)?),
            }),
            Expr::Binary { op, left, right } => Ok(Expr::Binary {
                op: *op,
                left: Box::new(left.expand_user_functions(definitions, stack, depth + 1)?),
                right: Box::new(right.expand_user_functions(definitions, stack, depth + 1)?),
            }),
            Expr::Function { op, value } => Ok(Expr::Function {
                op: *op,
                value: Box::new(value.expand_user_functions(definitions, stack, depth + 1)?),
            }),
            Expr::Factorial(value) => Ok(Expr::Factorial(Box::new(value.expand_user_functions(
                definitions,
                stack,
                depth + 1,
            )?))),
            Expr::Binomial { n, k } => Ok(Expr::Binomial {
                n: Box::new(n.expand_user_functions(definitions, stack, depth + 1)?),
                k: Box::new(k.expand_user_functions(definitions, stack, depth + 1)?),
            }),
            Expr::MinMax { op, left, right } => Ok(Expr::MinMax {
                op: *op,
                left: Box::new(left.expand_user_functions(definitions, stack, depth + 1)?),
                right: Box::new(right.expand_user_functions(definitions, stack, depth + 1)?),
            }),
            Expr::Summation {
                index,
                start,
                end,
                body,
            } => Ok(Expr::Summation {
                index: index.clone(),
                start: Box::new(start.expand_user_functions(definitions, stack, depth + 1)?),
                end: Box::new(end.expand_user_functions(definitions, stack, depth + 1)?),
                body: Box::new(body.expand_user_functions(definitions, stack, depth + 1)?),
            }),
            Expr::Integral {
                index,
                start,
                end,
                body,
            } => Ok(Expr::Integral {
                index: index.clone(),
                start: Box::new(start.expand_user_functions(definitions, stack, depth + 1)?),
                end: Box::new(end.expand_user_functions(definitions, stack, depth + 1)?),
                body: Box::new(body.expand_user_functions(definitions, stack, depth + 1)?),
            }),
            Expr::ComparisonChain {
                operands,
                operators,
            } => Ok(Expr::ComparisonChain {
                operands: operands
                    .iter()
                    .map(|value| value.expand_user_functions(definitions, stack, depth + 1))
                    .collect::<Result<_, _>>()?,
                operators: operators.clone(),
            }),
            Expr::Piecewise { cases, default } => Ok(Expr::Piecewise {
                cases: cases
                    .iter()
                    .map(|(condition, value)| {
                        Ok((
                            condition.expand_user_functions(definitions, stack, depth + 1)?,
                            value.expand_user_functions(definitions, stack, depth + 1)?,
                        ))
                    })
                    .collect::<Result<_, ParseError>>()?,
                default: default
                    .as_ref()
                    .map(|value| value.expand_user_functions(definitions, stack, depth + 1))
                    .transpose()?
                    .map(Box::new),
            }),
            Expr::List(values) => Ok(Expr::List(
                values
                    .iter()
                    .map(|value| value.expand_user_functions(definitions, stack, depth + 1))
                    .collect::<Result<_, _>>()?,
            )),
            Expr::Range { start, end, step } => Ok(Expr::Range {
                start: Box::new(start.expand_user_functions(definitions, stack, depth + 1)?),
                end: Box::new(end.expand_user_functions(definitions, stack, depth + 1)?),
                step: Box::new(step.expand_user_functions(definitions, stack, depth + 1)?),
            }),
            Expr::ListIndex { list, index } => Ok(Expr::ListIndex {
                list: Box::new(list.expand_user_functions(definitions, stack, depth + 1)?),
                index: Box::new(index.expand_user_functions(definitions, stack, depth + 1)?),
            }),
            Expr::Reduce { op, values } => Ok(Expr::Reduce {
                op: *op,
                values: values
                    .iter()
                    .map(|value| value.expand_user_functions(definitions, stack, depth + 1))
                    .collect::<Result<_, _>>()?,
            }),
            Expr::AdvancedCall { name, arguments } => Ok(Expr::AdvancedCall {
                name: name.clone(),
                arguments: arguments
                    .iter()
                    .map(|value| value.expand_user_functions(definitions, stack, depth + 1))
                    .collect::<Result<_, _>>()?,
            }),
            Expr::Distribution { kind, parameters } => Ok(Expr::Distribution {
                kind: *kind,
                parameters: parameters
                    .iter()
                    .map(|value| value.expand_user_functions(definitions, stack, depth + 1))
                    .collect::<Result<_, _>>()?,
            }),
            Expr::Degrees(value) => Ok(Expr::Degrees(Box::new(value.expand_user_functions(
                definitions,
                stack,
                depth + 1,
            )?))),
            Expr::Percent(value) => Ok(Expr::Percent(Box::new(value.expand_user_functions(
                definitions,
                stack,
                depth + 1,
            )?))),
            _ => Ok(self.clone()),
        }
    }

    fn variable_usage(&self) -> (bool, bool) {
        match self {
            Expr::Number(_) | Expr::Variable(_) => (false, false),
            Expr::X => (true, false),
            Expr::Y => (false, true),
            Expr::Unary { value, .. }
            | Expr::Function { value, .. }
            | Expr::Factorial(value)
            | Expr::Degrees(value)
            | Expr::Percent(value) => value.variable_usage(),
            Expr::List(values) | Expr::Reduce { values, .. } => {
                values.iter().fold((false, false), |usage, value| {
                    let current = value.variable_usage();
                    (usage.0 || current.0, usage.1 || current.1)
                })
            }
            Expr::Range { start, end, step } => {
                let start = start.variable_usage();
                let end = end.variable_usage();
                let step = step.variable_usage();
                (start.0 || end.0 || step.0, start.1 || end.1 || step.1)
            }
            Expr::ListIndex { list, index } => {
                let list = list.variable_usage();
                let index = index.variable_usage();
                (list.0 || index.0, list.1 || index.1)
            }
            Expr::AdvancedCall { arguments, .. }
            | Expr::Distribution {
                parameters: arguments,
                ..
            } => arguments.iter().fold((false, false), |usage, value| {
                let current = value.variable_usage();
                (usage.0 || current.0, usage.1 || current.1)
            }),
            Expr::Binomial { n, k }
            | Expr::MinMax {
                left: n, right: k, ..
            } => {
                let left = n.variable_usage();
                let right = k.variable_usage();
                (left.0 || right.0, left.1 || right.1)
            }
            Expr::Summation {
                start, end, body, ..
            }
            | Expr::Integral {
                start, end, body, ..
            } => {
                let start = start.variable_usage();
                let end = end.variable_usage();
                let body = body.variable_usage();
                (start.0 || end.0 || body.0, start.1 || end.1 || body.1)
            }
            Expr::UserFunctionCall { argument, .. } => argument.variable_usage(),
            Expr::ComparisonChain { operands, .. } => {
                operands.iter().fold((false, false), |usage, value| {
                    let value_usage = value.variable_usage();
                    (usage.0 || value_usage.0, usage.1 || value_usage.1)
                })
            }
            Expr::Piecewise { cases, default } => {
                let mut usage = cases
                    .iter()
                    .fold((false, false), |usage, (condition, value)| {
                        let condition_usage = condition.variable_usage();
                        let value_usage = value.variable_usage();
                        (
                            usage.0 || condition_usage.0 || value_usage.0,
                            usage.1 || condition_usage.1 || value_usage.1,
                        )
                    });
                if let Some(default) = default {
                    let default_usage = default.variable_usage();
                    usage.0 |= default_usage.0;
                    usage.1 |= default_usage.1;
                }
                usage
            }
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
            Expr::Unary { value, .. }
            | Expr::Function { value, .. }
            | Expr::Factorial(value)
            | Expr::Degrees(value)
            | Expr::Percent(value) => {
                value.referenced_variables(variables);
            }
            Expr::List(values) | Expr::Reduce { values, .. } => {
                for value in values {
                    value.referenced_variables(variables);
                }
            }
            Expr::Range { start, end, step } => {
                start.referenced_variables(variables);
                end.referenced_variables(variables);
                step.referenced_variables(variables);
            }
            Expr::ListIndex { list, index } => {
                list.referenced_variables(variables);
                index.referenced_variables(variables);
            }
            Expr::AdvancedCall { arguments, .. }
            | Expr::Distribution {
                parameters: arguments,
                ..
            } => {
                for argument in arguments {
                    argument.referenced_variables(variables);
                }
            }
            Expr::Binomial { n, k } => {
                n.referenced_variables(variables);
                k.referenced_variables(variables);
            }
            Expr::MinMax { left, right, .. } => {
                left.referenced_variables(variables);
                right.referenced_variables(variables);
            }
            Expr::Summation {
                index,
                start,
                end,
                body,
            }
            | Expr::Integral {
                index,
                start,
                end,
                body,
            } => {
                start.referenced_variables(variables);
                end.referenced_variables(variables);
                let mut body_variables = HashSet::new();
                body.referenced_variables(&mut body_variables);
                body_variables.remove(index);
                variables.extend(body_variables);
            }
            Expr::UserFunctionCall { argument, .. } => argument.referenced_variables(variables),
            Expr::ComparisonChain { operands, .. } => {
                for operand in operands {
                    operand.referenced_variables(variables);
                }
            }
            Expr::Piecewise { cases, default } => {
                for (condition, value) in cases {
                    condition.referenced_variables(variables);
                    value.referenced_variables(variables);
                }
                if let Some(default) = default {
                    default.referenced_variables(variables);
                }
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

        if current == b'{'
            && tokens.last() == Some(&Token::Caret)
            && source[index..].starts_with("{\\circ}")
        {
            tokens.pop();
            tokens.push(Token::Degree);
            index += "{\\circ}".len();
            continue;
        }

        if current.is_ascii_digit()
            || (current == b'.' && bytes.get(index + 1).is_some_and(u8::is_ascii_digit))
        {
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
            if bytes.get(index) == Some(&b'{') {
                tokens.push(Token::OpenBrace);
                index += 1;
                continue;
            }
            if bytes.get(index) == Some(&b'}') {
                tokens.push(Token::CloseBrace);
                index += 1;
                continue;
            }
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
            let command = if &source[start..index] == "operatorname" {
                if bytes.get(index) != Some(&b'{') {
                    return Err(ParseError::Invalid);
                }
                index += 1;
                let name_start = index;
                while index < bytes.len() && bytes[index].is_ascii_alphabetic() {
                    index += 1;
                }
                if name_start == index || bytes.get(index) != Some(&b'}') {
                    return Err(ParseError::Invalid);
                }
                let name = &source[name_start..index];
                index += 1;
                name
            } else {
                &source[start..index]
            };
            if command == "log_{10}" || command == "log_10" {
                tokens.push(Token::Ident("log10".to_string()));
                continue;
            }
            if command == "log_{2}" || command == "log_2" {
                tokens.push(Token::Ident("log2".to_string()));
                continue;
            }
            if command == "circ" {
                if tokens.last() != Some(&Token::Caret) {
                    return Err(ParseError::Invalid);
                }
                tokens.pop();
                tokens.push(Token::Degree);
                continue;
            }
            match command {
                "left" => {
                    if bytes.get(index) == Some(&b'|') {
                        tokens.push(Token::AbsOpen);
                        index += 1;
                    }
                }
                "right" => {
                    if bytes.get(index) == Some(&b'|') {
                        tokens.push(Token::AbsClose);
                        index += 1;
                    }
                }
                "cdot" | "times" => tokens.push(Token::Star),
                "ne" => tokens.push(Token::NotEqual),
                "lt" => tokens.push(Token::Less),
                "le" | "leq" => tokens.push(Token::LessEqual),
                "gt" => tokens.push(Token::Greater),
                "ge" | "geq" => tokens.push(Token::GreaterEqual),
                "pi" | "tau" | "theta" | "lambda" => tokens.push(Token::Ident(command.to_string())),
                "alpha" | "beta" | "gamma" | "delta" | "epsilon" | "varepsilon" | "zeta"
                | "eta" | "vartheta" | "iota" | "kappa" | "mu" | "nu" | "xi" | "omicron"
                | "varpi" | "rho" | "varrho" | "sigma" | "varsigma" | "upsilon" | "phi"
                | "varphi" | "chi" | "psi" | "omega" => {
                    tokens.push(Token::Ident(canonical_greek_name(command).to_string()))
                }
                "sum" => tokens.push(Token::Sum),
                "int" => tokens.push(Token::Integral),
                "frac" | "sqrt" | "sin" | "cos" | "tan" | "sec" | "csc" | "cot" | "arcsin"
                | "arccos" | "arctan" | "sinh" | "cosh" | "tanh" | "asinh" | "acosh" | "atanh"
                | "exp" | "ln" | "log" | "log2" | "log10" | "abs" | "floor" | "ceil" | "round"
                | "trunc" | "sign" | "sgn" | "max" | "min" | "binom" => {
                    tokens.push(Token::Ident(command.to_string()))
                }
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
            if &source[start..index] == "r"
                && bytes.get(index) == Some(&b'2')
                && bytes.get(index + 1) == Some(&b'(')
            {
                index += 1;
            }
            let source_identifier = &source[start..index];
            let normalized_log = match source_identifier {
                "log_{10}" | "log_10" => Some("log10"),
                "log_{2}" | "log_2" => Some("log2"),
                _ => None,
            };
            let mut identifier = if let Some(log) = normalized_log {
                log.to_string()
            } else if let Some(remainder) = source_identifier.strip_prefix('Y') {
                format!("Y{}", remainder.to_ascii_lowercase())
            } else if source_identifier
                .bytes()
                .any(|character| character.is_ascii_uppercase())
            {
                source_identifier.to_string()
            } else {
                source_identifier.to_ascii_lowercase()
            };
            if bytes.get(index) == Some(&b'_') {
                index += 1;
                let subscript = if bytes.get(index) == Some(&b'{') {
                    index += 1;
                    let start = index;
                    while index < bytes.len()
                        && (bytes[index].is_ascii_alphanumeric() || bytes[index] == b'_')
                    {
                        index += 1;
                    }
                    if start == index || bytes.get(index) != Some(&b'}') {
                        return Err(ParseError::Invalid);
                    }
                    let subscript = source[start..index].to_ascii_lowercase();
                    index += 1;
                    subscript
                } else {
                    let start = index;
                    if bytes[index].is_ascii_digit() {
                        while index < bytes.len() && bytes[index].is_ascii_digit() {
                            index += 1;
                        }
                    } else if bytes[index].is_ascii_alphabetic() {
                        while index < bytes.len()
                            && (bytes[index].is_ascii_alphanumeric() || bytes[index] == b'_')
                        {
                            index += 1;
                        }
                    }
                    if start == index {
                        return Err(ParseError::Invalid);
                    }
                    source[start..index].to_ascii_lowercase()
                };
                identifier.push('_');
                identifier.push_str(&subscript);
            }
            if split_variables {
                if identifier == "ds" {
                    tokens.push(Token::Differential("s".to_string()));
                    continue;
                }
                push_mathlive_identifier(&mut tokens, &identifier);
            } else {
                if identifier == "ds" {
                    tokens.push(Token::Differential("s".to_string()));
                } else {
                    tokens.push(Token::Ident(identifier));
                }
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
            b'!' if bytes.get(index + 1) == Some(&b'=') => {
                index += 1;
                Token::NotEqual
            }
            b'<' if bytes.get(index + 1) == Some(&b'=') => {
                index += 1;
                Token::LessEqual
            }
            b'>' if bytes.get(index + 1) == Some(&b'=') => {
                index += 1;
                Token::GreaterEqual
            }
            b'<' => Token::Less,
            b'>' => Token::Greater,
            b'(' => Token::Open,
            b')' => Token::Close,
            b'[' => Token::OpenBracket,
            b']' => Token::CloseBracket,
            b'{' => Token::OpenBrace,
            b'}' => Token::CloseBrace,
            b':' => Token::Colon,
            b',' => Token::Comma,
            b'.' => Token::Dot,
            b'%' => Token::Percent,
            b'_' => Token::Underscore,
            b'!' => Token::Factorial,
            _ => return Err(ParseError::Invalid),
        };
        tokens.push(token);
        index += 1;
    }

    Ok(tokens)
}

fn canonical_greek_name(name: &str) -> &str {
    match name {
        "varepsilon" => "epsilon",
        "vartheta" => "theta",
        "varpi" => "pi",
        "varrho" => "rho",
        "varsigma" => "sigma",
        "varphi" => "phi",
        name => name,
    }
}

fn push_mathlive_identifier(tokens: &mut Vec<Token>, identifier: &str) {
    const FUNCTIONS: &[&str] = &[
        "arcsin", "arccos", "arctan", "asinh", "acosh", "atanh", "sin", "cos", "tan", "sec", "csc",
        "cot", "sinh", "cosh", "tanh", "exp", "ln", "log10", "log2", "log", "sqrt", "abs", "floor",
        "ceil", "round", "trunc", "sign", "asin", "acos", "atan",
    ];

    if identifier.contains('_')
        || identifier == "x"
        || identifier == "y"
        || identifier == "Ans"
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
    user_functions: HashSet<String>,
    known_variables: HashSet<String>,
}

impl Parser {
    fn new(tokens: Vec<Token>) -> Self {
        Self {
            tokens,
            index: 0,
            user_functions: HashSet::new(),
            known_variables: HashSet::new(),
        }
    }

    fn with_user_functions(mut self, names: &HashSet<String>) -> Self {
        self.user_functions = names.clone();
        self
    }

    fn with_known_variables(mut self, names: &HashSet<String>) -> Self {
        self.known_variables = names.clone();
        self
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
            if self.tokens.get(self.index) == Some(&Token::Factorial) {
                self.index += 1;
                left = Expr::Factorial(Box::new(left));
                continue;
            }
            if self.tokens.get(self.index) == Some(&Token::OpenBracket) {
                self.index += 1;
                let index = self.parse_expression(0, depth + 1)?;
                if self.tokens.get(self.index) != Some(&Token::CloseBracket) {
                    return Err(ParseError::Invalid);
                }
                self.index += 1;
                left = Expr::ListIndex {
                    list: Box::new(left),
                    index: Box::new(index),
                };
                continue;
            }
            if self.tokens.get(self.index) == Some(&Token::Dot) {
                self.index += 1;
                let Some(Token::Ident(method)) = self.tokens.get(self.index).cloned() else {
                    return Err(ParseError::Invalid);
                };
                self.index += 1;
                let reducer = match method.as_str() {
                    "sum" => Reducer::Sum,
                    "product" => Reducer::Product,
                    "mean" => Reducer::Mean,
                    "median" => Reducer::Median,
                    "stdev" | "stddev" => Reducer::PopulationStdDev,
                    "count" => Reducer::Count,
                    "min" => Reducer::Minimum,
                    "max" => Reducer::Maximum,
                    _ => return Err(ParseError::Invalid),
                };
                self.expect_open()?;
                self.expect_close()?;
                left = Expr::Reduce {
                    op: reducer,
                    values: vec![left],
                };
                continue;
            }
            if self.tokens.get(self.index) == Some(&Token::Percent) {
                self.index += 1;
                left = Expr::Percent(Box::new(left));
                continue;
            }
            if self.tokens.get(self.index) == Some(&Token::Degree) {
                self.index += 1;
                left = Expr::Degrees(Box::new(left));
                continue;
            }
            let (left_binding_power, right_binding_power, operation, comparison, implicit) =
                match self.tokens.get(self.index) {
                    Some(Token::Plus) => (1, 2, Some(BinaryOp::Add), None, false),
                    Some(Token::Minus) => (1, 2, Some(BinaryOp::Subtract), None, false),
                    Some(Token::Star) => (3, 4, Some(BinaryOp::Multiply), None, false),
                    Some(Token::Slash) => (3, 4, Some(BinaryOp::Divide), None, false),
                    Some(Token::Caret) => (5, 5, Some(BinaryOp::Power), None, false),
                    Some(Token::Equal) => (0, 1, None, Some(ComparisonOp::Equal), false),
                    Some(Token::NotEqual) => (0, 1, None, Some(ComparisonOp::NotEqual), false),
                    Some(Token::Less) => (0, 1, None, Some(ComparisonOp::Less), false),
                    Some(Token::LessEqual) => (0, 1, None, Some(ComparisonOp::LessEqual), false),
                    Some(Token::Greater) => (0, 1, None, Some(ComparisonOp::Greater), false),
                    Some(Token::GreaterEqual) => {
                        (0, 1, None, Some(ComparisonOp::GreaterEqual), false)
                    }
                    Some(token) if starts_implicit_factor(token) => {
                        (3, 4, Some(BinaryOp::Multiply), None, true)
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
            left = if let Some(operator) = comparison {
                match left {
                    Expr::ComparisonChain {
                        mut operands,
                        mut operators,
                    } => {
                        operands.push(right);
                        operators.push(operator);
                        Expr::ComparisonChain {
                            operands,
                            operators,
                        }
                    }
                    left => Expr::ComparisonChain {
                        operands: vec![left, right],
                        operators: vec![operator],
                    },
                }
            } else {
                Expr::Binary {
                    op: operation.ok_or(ParseError::Invalid)?,
                    left: Box::new(left),
                    right: Box::new(right),
                }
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
            Token::OpenBrace if self.brace_starts_piecewise() => self.parse_piecewise(depth + 1),
            Token::OpenBrace => {
                let expression = self.parse_expression(0, depth + 1)?;
                self.expect_close()?;
                Ok(expression)
            }
            Token::OpenBracket => self.parse_list(depth + 1),
            Token::AbsOpen => {
                let value = self.parse_expression(0, depth + 1)?;
                if self.tokens.get(self.index) != Some(&Token::AbsClose) {
                    return Err(ParseError::Invalid);
                }
                self.index += 1;
                Ok(Expr::Function {
                    op: Function::Abs,
                    value: Box::new(value),
                })
            }
            Token::Sum => self.parse_sum(depth + 1),
            Token::Integral => self.parse_integral(depth + 1),
            Token::Ident(name) => self.parse_identifier(&name, depth + 1),
            _ => Err(ParseError::Invalid),
        }
    }

    fn parse_sum(&mut self, depth: usize) -> Result<Expr, ParseError> {
        let (index, start, end) = self.parse_aggregate_bounds(depth)?;
        let body = self.parse_expression(0, depth + 1)?;
        Ok(Expr::Summation {
            index,
            start: Box::new(start),
            end: Box::new(end),
            body: Box::new(body),
        })
    }

    fn parse_list(&mut self, depth: usize) -> Result<Expr, ParseError> {
        let mut values = Vec::new();
        if self.tokens.get(self.index) == Some(&Token::CloseBracket) {
            self.index += 1;
            return Ok(Expr::List(values));
        }
        loop {
            if values.len() == MAX_LIST_ITEMS {
                return Err(ParseError::Invalid);
            }
            values.push(self.parse_expression(0, depth + 1)?);
            match self.tokens.get(self.index) {
                Some(Token::Comma) => self.index += 1,
                Some(Token::CloseBracket) => {
                    self.index += 1;
                    break;
                }
                _ => return Err(ParseError::Invalid),
            }
        }
        Ok(Expr::List(values))
    }

    fn parse_call_arguments(&mut self, depth: usize) -> Result<Vec<Expr>, ParseError> {
        self.expect_open()?;
        let mut arguments = Vec::new();
        if self.tokens.get(self.index) == Some(&Token::Close) {
            self.index += 1;
            return Ok(arguments);
        }
        loop {
            if arguments.len() == 16 {
                return Err(ParseError::Invalid);
            }
            arguments.push(self.parse_expression(0, depth + 1)?);
            match self.tokens.get(self.index) {
                Some(Token::Comma) => self.index += 1,
                Some(Token::Close) => {
                    self.index += 1;
                    break;
                }
                _ => return Err(ParseError::Invalid),
            }
        }
        Ok(arguments)
    }

    fn parse_integral(&mut self, depth: usize) -> Result<Expr, ParseError> {
        if self.tokens.get(self.index) != Some(&Token::Underscore) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        if self.tokens.get(self.index) != Some(&Token::OpenBrace) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        let start = self.parse_expression(0, depth + 1)?;
        if self.tokens.get(self.index) != Some(&Token::CloseBrace) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        if self.tokens.get(self.index) != Some(&Token::Caret) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        if self.tokens.get(self.index) != Some(&Token::OpenBrace) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        let end = self.parse_expression(0, depth + 1)?;
        if self.tokens.get(self.index) != Some(&Token::CloseBrace) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        let body = self.parse_expression(0, depth + 1)?;
        let Some(Token::Differential(index)) = self.tokens.get(self.index).cloned() else {
            return Err(ParseError::Invalid);
        };
        self.index += 1;
        Ok(Expr::Integral {
            index,
            start: Box::new(start),
            end: Box::new(end),
            body: Box::new(body),
        })
    }

    fn parse_aggregate_bounds(&mut self, depth: usize) -> Result<(String, Expr, Expr), ParseError> {
        if self.tokens.get(self.index) != Some(&Token::Underscore) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        if self.tokens.get(self.index) != Some(&Token::OpenBrace) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        let Some(Token::Ident(index)) = self.tokens.get(self.index).cloned() else {
            return Err(ParseError::Invalid);
        };
        self.index += 1;
        if self.tokens.get(self.index) != Some(&Token::Equal) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        let start = self.parse_expression(0, depth + 1)?;
        if self.tokens.get(self.index) != Some(&Token::CloseBrace) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        if self.tokens.get(self.index) != Some(&Token::Caret) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        if self.tokens.get(self.index) != Some(&Token::OpenBrace) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        let end = self.parse_expression(0, depth + 1)?;
        if self.tokens.get(self.index) != Some(&Token::CloseBrace) {
            return Err(ParseError::Invalid);
        }
        self.index += 1;
        Ok((index, start, end))
    }

    fn brace_starts_piecewise(&self) -> bool {
        let mut nesting = 0;
        for token in &self.tokens[self.index..] {
            match token {
                Token::Open | Token::OpenBrace => nesting += 1,
                Token::Close | Token::CloseBrace if nesting == 0 => return false,
                Token::Close | Token::CloseBrace => nesting -= 1,
                Token::Colon if nesting == 0 => return true,
                _ => {}
            }
        }
        false
    }

    fn parse_piecewise(&mut self, depth: usize) -> Result<Expr, ParseError> {
        let mut cases = Vec::new();
        let mut default = None;
        loop {
            let first = self.parse_expression(0, depth + 1)?;
            if self.tokens.get(self.index) == Some(&Token::Colon) {
                if default.is_some() {
                    return Err(ParseError::Invalid);
                }
                self.index += 1;
                let value = self.parse_expression(0, depth + 1)?;
                cases.push((first, value));
            } else {
                default = Some(Box::new(first));
            }

            match self.tokens.get(self.index) {
                Some(Token::Comma) if default.is_none() => self.index += 1,
                Some(Token::CloseBrace) => {
                    self.index += 1;
                    break;
                }
                _ => return Err(ParseError::Invalid),
            }
        }
        if cases.is_empty() {
            return Err(ParseError::Invalid);
        }
        Ok(Expr::Piecewise { cases, default })
    }

    fn parse_identifier(&mut self, name: &str, depth: usize) -> Result<Expr, ParseError> {
        match name {
            "x" => Ok(Expr::X),
            "y" => Ok(Expr::Y),
            "pi" => Ok(Expr::Number(std::f64::consts::PI)),
            "tau" => Ok(Expr::Number(std::f64::consts::TAU)),
            "e" if self.known_variables.contains(name) => Ok(Expr::Variable(name.to_string())),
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
            "nCr" | "nPr" => {
                self.expect_open()?;
                let n = self.parse_expression(0, depth + 1)?;
                if self.tokens.get(self.index) != Some(&Token::Comma) {
                    return Err(ParseError::Invalid);
                }
                self.index += 1;
                let k = self.parse_expression(0, depth + 1)?;
                self.expect_close()?;
                if name == "nCr" {
                    Ok(Expr::Binomial { n: Box::new(n), k: Box::new(k) })
                } else {
                    Ok(Expr::Binary {
                        op: BinaryOp::Divide,
                        left: Box::new(Expr::Factorial(Box::new(n.clone()))),
                        right: Box::new(Expr::Factorial(Box::new(Expr::Binary {
                            op: BinaryOp::Subtract,
                            left: Box::new(n),
                            right: Box::new(k),
                        }))),
                    })
                }
            }
            "binom" => {
                self.expect_open()?;
                let n = self.parse_expression(0, depth + 1)?;
                self.expect_close()?;
                self.expect_open()?;
                let k = self.parse_expression(0, depth + 1)?;
                self.expect_close()?;
                Ok(Expr::Binomial {
                    n: Box::new(n),
                    k: Box::new(k),
                })
            }
            "min" | "max" => {
                self.expect_open()?;
                let left = self.parse_expression(0, depth + 1)?;
                if self.tokens.get(self.index) != Some(&Token::Comma) {
                    return Err(ParseError::Invalid);
                }
                self.index += 1;
                let right = self.parse_expression(0, depth + 1)?;
                self.expect_close()?;
                Ok(Expr::MinMax {
                    op: if name == "min" {
                        MinMaxOp::Minimum
                    } else {
                        MinMaxOp::Maximum
                    },
                    left: Box::new(left),
                    right: Box::new(right),
                })
            }
            "range" => {
                let arguments = self.parse_call_arguments(depth + 1)?;
                if !(2..=3).contains(&arguments.len()) {
                    return Err(ParseError::Invalid);
                }
                let mut arguments = arguments.into_iter();
                let start = arguments.next().ok_or(ParseError::Invalid)?;
                let end = arguments.next().ok_or(ParseError::Invalid)?;
                let step = arguments.next().unwrap_or(Expr::Number(1.0));
                Ok(Expr::Range {
                    start: Box::new(start),
                    end: Box::new(end),
                    step: Box::new(step),
                })
            }
            "nth" => {
                let arguments = self.parse_call_arguments(depth + 1)?;
                if arguments.len() != 2 {
                    return Err(ParseError::Invalid);
                }
                let mut arguments = arguments.into_iter();
                Ok(Expr::ListIndex {
                    list: Box::new(arguments.next().ok_or(ParseError::Invalid)?),
                    index: Box::new(arguments.next().ok_or(ParseError::Invalid)?),
                })
            }
            "sum" | "product" | "mean" | "median" | "stdev" | "stddev" | "count" => {
                let values = self.parse_call_arguments(depth + 1)?;
                if values.is_empty() {
                    return Err(ParseError::Invalid);
                }
                let op = match name {
                    "sum" => Reducer::Sum,
                    "product" => Reducer::Product,
                    "mean" => Reducer::Mean,
                    "median" => Reducer::Median,
                    "stdev" | "stddev" => Reducer::PopulationStdDev,
                    "count" => Reducer::Count,
                    _ => return Err(ParseError::Invalid),
                };
                Ok(Expr::Reduce { op, values })
            }
            "normalpdf" | "normalcdf" | "binomialpdf" | "binomialcdf" | "uniformpdf"
            | "uniformcdf" => {
                let parameters = self.parse_call_arguments(depth + 1)?;
                let kind = match name {
                    "normalpdf" => Distribution::Normal,
                    "normalcdf" => Distribution::NormalCdf,
                    "binomialpdf" => Distribution::Binomial,
                    "binomialcdf" => Distribution::BinomialCdf,
                    "uniformpdf" => Distribution::Uniform,
                    "uniformcdf" => Distribution::UniformCdf,
                    _ => return Err(ParseError::Invalid),
                };
                if parameters.len() != 3 {
                    return Err(ParseError::Invalid);
                }
                Ok(Expr::Distribution { kind, parameters })
            }
            "percentof" | "slope" | "intercept" | "r2" | "random" | "normalrandom" => {
                let arguments = self.parse_call_arguments(depth + 1)?;
                let valid = match name {
                    "percentof" | "slope" | "intercept" | "r2" => arguments.len() == 2,
                    "random" | "normalrandom" => arguments.len() == 1,
                    _ => false,
                };
                if !valid {
                    return Err(ParseError::Invalid);
                }
                Ok(Expr::AdvancedCall {
                    name: name.to_string(),
                    arguments,
                })
            }
            _ => match Function::from_name(name) {
                Some(function) => {
                    let exponent = if self.tokens.get(self.index) == Some(&Token::Caret) {
                        self.index += 1;
                        Some(self.parse_prefix(depth + 1)?)
                    } else {
                        None
                    };
                    let value = if matches!(
                        self.tokens.get(self.index),
                        Some(Token::Open | Token::OpenBrace)
                    ) {
                        self.index += 1;
                        let value = self.parse_expression(0, depth + 1)?;
                        self.expect_close()?;
                        value
                    } else {
                        self.parse_expression(4, depth + 1)?
                    };
                    let function = Expr::Function {
                        op: function,
                        value: Box::new(value),
                    };
                    Ok(exponent.map_or(function.clone(), |exponent| Expr::Binary {
                        op: BinaryOp::Power,
                        left: Box::new(function),
                        right: Box::new(exponent),
                    }))
                }
                None if self.user_functions.contains(name)
                    && self.tokens.get(self.index) == Some(&Token::Open) =>
                {
                    self.index += 1;
                    let argument = self.parse_expression(0, depth + 1)?;
                    self.expect_close()?;
                    Ok(Expr::UserFunctionCall {
                        name: name.to_string(),
                        argument: Box::new(argument),
                    })
                }
                None if self.tokens.get(self.index) == Some(&Token::Dot) => {
                    self.index += 1;
                    let Some(Token::Ident(component)) = self.tokens.get(self.index).cloned() else {
                        return Err(ParseError::Invalid);
                    };
                    if component != "x" && component != "y" {
                        return Err(ParseError::Invalid);
                    }
                    self.index += 1;
                    Ok(Expr::Variable(format!("{name}.{component}")))
                }
                None => Ok(Expr::Variable(name.to_string())),
            },
        }
    }

    fn expect_open(&mut self) -> Result<(), ParseError> {
        if matches!(
            self.tokens.get(self.index),
            Some(Token::Open | Token::OpenBrace)
        ) {
            self.index += 1;
            Ok(())
        } else {
            Err(ParseError::Invalid)
        }
    }

    fn expect_close(&mut self) -> Result<(), ParseError> {
        if matches!(
            self.tokens.get(self.index),
            Some(Token::Close | Token::CloseBrace)
        ) {
            self.index += 1;
            Ok(())
        } else {
            Err(ParseError::Invalid)
        }
    }
}

fn extend_log_base(bytes: &[u8], index: &mut usize) {
    let mut cursor = *index;
    if bytes.get(cursor) == Some(&b'_') {
        cursor += 1;
    }
    let braced = bytes.get(cursor) == Some(&b'{');
    if braced {
        cursor += 1;
    }
    let start = cursor;
    while bytes.get(cursor).is_some_and(u8::is_ascii_digit) {
        cursor += 1;
    }
    let base = &bytes[start..cursor];
    if braced {
        if bytes.get(cursor) != Some(&b'}') {
            return;
        }
        cursor += 1;
    }
    if matches!(base, b"2" | b"10") {
        *index = cursor;
    }
}

fn starts_implicit_factor(token: &Token) -> bool {
    matches!(
        token,
        Token::Number(_) | Token::Ident(_) | Token::Open | Token::OpenBrace | Token::OpenBracket
    )
}

fn split_known_variable_product(
    name: &str,
    known_variables: &HashSet<String>,
) -> Option<Vec<String>> {
    fn split_from(
        name: &str,
        offset: usize,
        known_variables: &[&str],
        parts: &mut Vec<String>,
    ) -> bool {
        if offset == name.len() {
            return parts.len() > 1;
        }
        for variable in known_variables {
            if name[offset..].starts_with(variable) {
                parts.push((*variable).to_string());
                if split_from(name, offset + variable.len(), known_variables, parts) {
                    return true;
                }
                parts.pop();
            }
        }
        false
    }

    if name.len() < 2 || !name.is_ascii() {
        return None;
    }
    let mut variables: Vec<_> = known_variables
        .iter()
        .filter(|variable| variable.len() < name.len())
        .map(String::as_str)
        .collect();
    variables.extend(["x", "y"]);
    variables.sort_by_key(|variable| std::cmp::Reverse(variable.len()));
    let mut parts = Vec::new();
    split_from(name, 0, &variables, &mut parts).then_some(parts)
}

fn expand_known_variable_products(
    tokens: Vec<Token>,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
) -> Vec<Token> {
    let mut expanded = Vec::new();
    for token in tokens {
        let Token::Ident(name) = &token else {
            expanded.push(token);
            continue;
        };
        if function_names.contains(name)
            || variable_names.contains(name)
            || matches!(name.as_str(), "x" | "y" | "pi" | "tau" | "e")
            || Function::from_name(name).is_some()
        {
            expanded.push(token);
            continue;
        }
        let Some(parts) = split_known_variable_product(name, variable_names) else {
            expanded.push(token);
            continue;
        };
        for (index, part) in parts.into_iter().enumerate() {
            if index > 0 {
                expanded.push(Token::Star);
            }
            expanded.push(Token::Ident(part));
        }
    }
    expanded
}

fn compile(source: &str) -> Result<Expr, ParseError> {
    Parser::new(lex(source)?).parse()
}

fn compile_mathlive(source: &str) -> Result<Expr, ParseError> {
    Parser::new(lex_mathlive(source)?).parse()
}

fn compile_with_native_symbols(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
) -> Result<Expr, ParseError> {
    let tokens = expand_known_variable_products(lex(source)?, function_names, variable_names);
    Parser::new(tokens)
        .with_user_functions(function_names)
        .with_known_variables(variable_names)
        .parse()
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

fn curve_axis_assignment(left: &str) -> Option<&'static str> {
    let normalized = left.replace(r"\ ", "");
    let left = normalized.trim();
    for (axis, name) in [("x", "x"), ("y", "y")] {
        if left == name {
            return Some(axis);
        }
        let Some(subscript) = left.strip_prefix(&format!("{axis}_")) else {
            continue;
        };
        let subscript = subscript
            .strip_prefix('{')
            .and_then(|value| value.strip_suffix('}'))
            .unwrap_or(subscript);
        if !subscript.is_empty()
            && subscript
                .bytes()
                .all(|character| character.is_ascii_alphanumeric() || character == b'_')
        {
            return Some(axis);
        }
    }
    None
}

fn compile_curve_with_user_functions(
    source: &str,
    function_names: &HashSet<String>,
    variable_names: &HashSet<String>,
) -> Result<(Expr, &'static str), ParseError> {
    let source = source.trim();
    let assignment = source
        .split_once('=')
        .and_then(|(left, right)| curve_axis_assignment(left).map(|axis| (axis, right)));
    let source = assignment.map_or(source, |(_, right)| right);
    let expression = compile_with_native_symbols(source, function_names, variable_names)?;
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
        .and_then(|(left, right)| curve_axis_assignment(left).map(|axis| (axis, right)));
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
            regions: Vec::new(),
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
            regions: Vec::new(),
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
            regions: Vec::new(),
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
                        regions: Vec::new(),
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
                regions: Vec::new(),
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
                regions: Vec::new(),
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
                let uses_ans = expression.requires_ans();
                variables.remove("Ans");
                let mut variables: Vec<_> = variables.into_iter().collect();
                variables.sort();
                serde_json::json!({
                    "ok": true,
                    "independentVariable": independent_variable,
                    "variables": variables,
                    "usesAns": uses_ans,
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
            if source
                .split_once('=')
                .is_some_and(|(left, _)| left.trim() == "z")
            {
                compile_surface(source).ok().map(|expression| {
                    let mut variables = HashSet::new();
                    expression.referenced_variables(&mut variables);
                    let uses_ans = expression.requires_ans();
                    variables.remove("Ans");
                    (expression, "surface", None, variables, uses_ans)
                })
            } else {
                compile_mathlive_curve(source)
                    .ok()
                    .map(|(expression, variable)| {
                        let mut variables = HashSet::new();
                        expression.referenced_variables(&mut variables);
                        let uses_ans = expression.requires_ans();
                        variables.remove("Ans");
                        (expression, "curve", Some(variable), variables, uses_ans)
                    })
            }
        });
        match analysis {
            Some((_, kind, independent_variable, variables, uses_ans)) => {
                let mut variables: Vec<_> = variables.into_iter().collect();
                variables.sort();
                serde_json::json!({
                    "ok": true,
                    "kind": kind,
                    "independentVariable": independent_variable,
                    "variables": variables,
                    "usesAns": uses_ans,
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
    ans_pointer: *const f64,
    ans_length: usize,
) -> i32 {
    if expression_pointer.is_null()
        || variables_pointer.is_null()
        || output_pointer.is_null()
        || expression_length == 0
        || expression_length > MAX_EXPRESSION_BYTES
        || variables_length == 0
        || variables_length > 16_384
        || !(2..=MAX_SAMPLES).contains(&sample_count)
        || (ans_length != 0 && (ans_pointer.is_null() || ans_length != sample_count))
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
    referenced_variables.remove("Ans");
    if !referenced_variables
        .iter()
        .all(|name| variables.contains_key(name))
    {
        return 1;
    }
    let ans_values = if ans_length == 0 {
        None
    } else {
        Some(unsafe { std::slice::from_raw_parts(ans_pointer, ans_length) })
    };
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
    let result = evaluate_curve_samples(
        &expression,
        range_min,
        range_max,
        log_scale,
        &variables,
        ans_values,
        output,
    );
    result.map_or_else(
        |code| code,
        |_| if independent_variable == "y" { 4 } else { 0 },
    )
}

fn evaluate_curve_samples(
    expression: &Expr,
    range_min: f64,
    range_max: f64,
    log_scale: bool,
    variables: &HashMap<String, f64>,
    ans_values: Option<&[f64]>,
    output: &mut [f64],
) -> Result<(), i32> {
    let uses_ans = expression.requires_ans();
    if uses_ans && ans_values.is_none() {
        return Err(6);
    }
    if ans_values.is_some_and(|values| values.len() != output.len()) {
        return Err(2);
    }
    if !uses_ans && ans_values.is_some() {
        return Err(2);
    }
    let mut scoped_variables = variables.clone();
    let sample_count = output.len();
    for (index, value) in output.iter_mut().enumerate() {
        let input = sample_coordinate(
            range_min,
            range_max,
            index as f64 / (sample_count - 1) as f64,
            log_scale,
        );
        if let Some(ans_values) = ans_values {
            scoped_variables.insert("Ans".to_string(), ans_values[index]);
        }
        *value = expression.evaluate_with_variables(input, &scoped_variables, false);
    }
    Ok(())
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
    fn evaluates_aggregate_combinatoric_and_extended_function_notation() {
        close(evaluate_expression(r"\log_{10}(100)", 0.0).unwrap(), 2.0);
        close(
            evaluate_expression(r"\cos^{2}\left(\frac{\pi}{3}\right)", 0.0).unwrap(),
            0.25,
        );
        close(evaluate_expression(r"\left|-5+2\right|", 0.0).unwrap(), 3.0);
        close(evaluate_expression(r"\binom{6}{2}+3!", 0.0).unwrap(), 21.0);
        close(evaluate_expression(r"\sum_{k=0}^{3}k", 0.0).unwrap(), 6.0);
        close(
            evaluate_expression(r"\int_{0}^{3}(7-2s+3s^2)ds", 0.0).unwrap(),
            39.0,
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
    fn evaluates_piecewise_curves_with_chained_conditions_and_defaults() {
        let (gravity_profile, axis) =
            super::compile_mathlive_curve(r"y=\left\{x<1:9.8x,9.8/x^{2}\right\}").unwrap();
        assert_eq!(axis, "x");
        close(gravity_profile.evaluate(0.5), 4.9);
        close(gravity_profile.evaluate(2.0), 2.45);

        let (bounded_piecewise, _) =
            super::compile_mathlive_curve(r"y=\left\{0\le x\le 2:x,4\right\}").unwrap();
        close(bounded_piecewise.evaluate(1.0), 1.0);
        close(bounded_piecewise.evaluate(3.0), 4.0);

        let (without_default, _) =
            super::compile_mathlive_curve(r"y=\left\{0\le x\le 2:x\right\}").unwrap();
        assert!(without_default.evaluate(3.0).is_nan());
    }

    #[test]
    fn substitutes_piecewise_function_parameters_and_resolves_variables() {
        let functions = HashSet::from(["f".to_string()]);
        let variables = HashSet::from(["a".to_string(), "b".to_string()]);
        let body = super::compile_with_native_symbols(
            r"\left\{x\le a:2x,x\le b:2a+(x-a),3a+(x-b)\right\}",
            &functions,
            &variables,
        )
        .unwrap();
        let definitions = HashMap::from([("f".to_string(), ("x".to_string(), body))]);
        let expression = super::compile_with_native_symbols("f(y)", &functions, &variables)
            .unwrap()
            .expand_user_functions(&definitions, &mut Vec::new(), 0)
            .unwrap();
        let values = HashMap::from([("a".to_string(), 1.0), ("b".to_string(), 2.0)]);
        close(expression.evaluate_with_variables(0.5, &values, false), 1.0);
        close(expression.evaluate_with_variables(1.5, &values, false), 2.5);
        close(expression.evaluate_with_variables(3.0, &values, false), 4.0);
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
    fn resolves_subscripted_variables_and_slider_names() {
        for source in ["y=T_{1}x", "y=T_1x"] {
            let (expression, axis) = super::compile_mathlive_curve(source).unwrap();
            assert_eq!(axis, "x");
            let mut variables = HashSet::new();
            expression.referenced_variables(&mut variables);
            assert_eq!(variables, HashSet::from(["T_1".to_string()]));
            close(
                expression.evaluate_with_variables(
                    3.0,
                    &HashMap::from([("T_1".to_string(), 2.0)]),
                    false,
                ),
                6.0,
            );
        }
        let (expression, _) = super::compile_mathlive_curve("y=x_{f_2}x").unwrap();
        let mut variables = HashSet::new();
        expression.referenced_variables(&mut variables);
        assert_eq!(variables, HashSet::from(["x_f_2".to_string()]));
        close(
            expression.evaluate_with_variables(
                3.0,
                &HashMap::from([("x_f_2".to_string(), 2.0)]),
                false,
            ),
            6.0,
        );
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

    #[test]
    fn evaluates_bounded_lists_ranges_indices_and_reducers() {
        close(evaluate_expression("sum([1,2,3])", 0.0).unwrap(), 6.0);
        close(evaluate_expression("sum(range(1,5))", 0.0).unwrap(), 15.0);
        close(evaluate_expression("sum(range(5,1,-2))", 0.0).unwrap(), 9.0);
        close(
            evaluate_expression("sum(range(0,0.3,0.1))", 0.0).unwrap(),
            0.6,
        );
        close(evaluate_expression("[4,8,12][2]", 0.0).unwrap(), 8.0);
        close(
            evaluate_expression("nth(range(2,8,2),3)", 0.0).unwrap(),
            6.0,
        );
        close(evaluate_expression("[1,3,7].median()", 0.0).unwrap(), 3.0);
        close(
            evaluate_expression("stdev([1,2,3])", 0.0).unwrap(),
            2.0_f64.sqrt() / 3.0_f64.sqrt(),
        );
        close(evaluate_expression("sum([])", 0.0).unwrap(), 0.0);
        close(evaluate_expression("count([])", 0.0).unwrap(), 0.0);
        assert!(evaluate_expression("sum(range(1,5,0))", 0.0)
            .unwrap()
            .is_nan());
        assert!(evaluate_expression("sum(range(0,4096))", 0.0)
            .unwrap()
            .is_nan());
    }

    #[test]
    fn evaluates_degrees_percentages_and_seeded_random_functions() {
        close(
            evaluate_expression(r"\sin\left(30^{\circ}\right)", 0.0).unwrap(),
            0.5,
        );
        let explicit_degrees = compile(r"\sin\left(30^{\circ}\right)").unwrap();
        close(explicit_degrees.evaluate_with_angle_mode(0.0, true), 0.5);
        close(evaluate_expression("50%", 0.0).unwrap(), 0.5);
        close(evaluate_expression("percentof(20,50)", 0.0).unwrap(), 10.0);

        let uniform = evaluate_expression("random(42)", 0.0).unwrap();
        close(evaluate_expression("random(42)", 0.0).unwrap(), uniform);
        assert!((0.0..1.0).contains(&uniform));
        close(
            evaluate_expression("normalrandom(42)", 0.0).unwrap(),
            evaluate_expression("normalrandom(42)", 0.0).unwrap(),
        );
    }

    #[test]
    fn evaluates_scientific_combinatorics() {
        close(evaluate_expression("5!", 0.0).unwrap(), 120.0);
        close(evaluate_expression("nCr(5,2)", 0.0).unwrap(), 10.0);
        close(evaluate_expression("nPr(5,2)", 0.0).unwrap(), 20.0);
        close(evaluate_expression("nCr(6,0)", 0.0).unwrap(), 1.0);
        assert!(evaluate_expression("nPr(2,5)", 0.0).unwrap().is_nan());
    }

    #[test]
    fn evaluates_regression_and_common_probability_distributions() {
        close(
            evaluate_expression("slope([1,2,3],[2,4,6])", 0.0).unwrap(),
            2.0,
        );
        close(
            evaluate_expression("intercept([1,2,3],[2,4,6])", 0.0).unwrap(),
            0.0,
        );
        close(
            evaluate_expression("r2([1,2,3],[2,4,6])", 0.0).unwrap(),
            1.0,
        );
        close(
            evaluate_expression("normalpdf(0,0,1)", 0.0).unwrap(),
            1.0 / (2.0 * std::f64::consts::PI).sqrt(),
        );
        close(evaluate_expression("normalcdf(0,0,1)", 0.0).unwrap(), 0.5);
        close(
            evaluate_expression("binomialpdf(2,5,0.25)", 0.0).unwrap(),
            0.263_671_875,
        );
        close(
            evaluate_expression("binomialcdf(2,5,0.25)", 0.0).unwrap(),
            0.896_484_375,
        );
        close(evaluate_expression("uniformpdf(1,0,2)", 0.0).unwrap(), 0.5);
        close(evaluate_expression("uniformcdf(1,0,2)", 0.0).unwrap(), 0.5);
        assert!(evaluate_expression("normalpdf(1,0,0)", 0.0)
            .unwrap()
            .is_nan());
    }

    #[test]
    fn samples_ans_from_the_previous_visible_curve_without_making_it_a_slider() {
        let (expression, axis) = super::compile_mathlive_curve("y=Ans+x").unwrap();
        assert_eq!(axis, "x");
        assert!(expression.requires_ans());
        let mut variables = HashSet::new();
        expression.referenced_variables(&mut variables);
        assert_eq!(variables, HashSet::from(["Ans".to_string()]));

        let mut output = [0.0; 3];
        super::evaluate_curve_samples(
            &expression,
            -1.0,
            1.0,
            false,
            &HashMap::new(),
            Some(&[3.0, 4.0, 5.0]),
            &mut output,
        )
        .unwrap();
        assert_eq!(output, [2.0, 4.0, 6.0]);

        assert_eq!(
            super::evaluate_curve_samples(
                &expression,
                -1.0,
                1.0,
                false,
                &HashMap::new(),
                None,
                &mut output,
            ),
            Err(6)
        );
        assert_eq!(
            super::evaluate_curve_samples(
                &expression,
                -1.0,
                1.0,
                false,
                &HashMap::new(),
                Some(&[1.0]),
                &mut output,
            ),
            Err(2)
        );
    }
}
