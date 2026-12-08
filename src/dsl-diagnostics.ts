import type { DslDiagnostic } from "./engine";

export type DslDiagnosticCategory =
  | "syntax"
  | "unsupported"
  | "validation"
  | "evaluation"
  | "limit"
  | "internal";

type DiagnosticGuide = {
  category: DslDiagnosticCategory;
  explanation: string;
  fix: string;
};

const guides: Record<string, DiagnosticGuide> = {
  E_ATTR_SYNTAX: {
    category: "syntax",
    explanation: "The expression header's attribute list is malformed.",
    fix: "Check commas, brackets, and key=value pairs.",
  },
  E_DIRECTIVE_SYNTAX: {
    category: "syntax",
    explanation: "A DSL directive does not match its required form.",
    fix: "Compare the directive with the syntax helper examples.",
  },
  E_HEADER_SYNTAX: {
    category: "syntax",
    explanation: "An expression header is incomplete or malformed.",
    fix: "Use @id: expression, or put the expression on the next line.",
  },
  E_HEADER_LATEX: {
    category: "syntax",
    explanation: "The expression header could not be separated from its math.",
    fix: "Keep one expression after the colon and check its LaTeX delimiters.",
  },
  E_BAD_ID: {
    category: "validation",
    explanation: "Expression identifiers must use letters, digits, or underscores.",
    fix: "Start the identifier with a letter or underscore and avoid reserved auto_ names.",
  },
  E_DUP_ID: {
    category: "validation",
    explanation: "This identifier is already used in the document.",
    fix: "Give each @expression a distinct identifier.",
  },
  E_UNKNOWN_ATTR: {
    category: "validation",
    explanation: "The expression uses an attribute the DSL does not recognize.",
    fix: "Check the supported attribute list and spelling.",
  },
  E_BAD_ENUM: {
    category: "validation",
    explanation: "An attribute value is outside the supported choices.",
    fix: "Choose one of the values listed in the syntax helper.",
  },
  E_BAD_RANGE: {
    category: "validation",
    explanation: "A range must contain finite values in increasing order.",
    fix: "Use a pair such as (-10,10) with the lower bound first.",
  },
  E_SOURCE_TOO_LARGE: {
    category: "limit",
    explanation: "The DSL source exceeds the compiler's size limit.",
    fix: "Reduce the document to 64 KiB or less.",
  },
  E_NATIVE_EXPRESSION: {
    category: "evaluation",
    explanation: "The expression is valid DSL but is not a supported native graph.",
    fix: "Use a supported one-variable, parametric, polar, or implicit expression.",
  },
  E_NATIVE_FUNCTION: {
    category: "evaluation",
    explanation: "The function definition cannot be evaluated by the native engine.",
    fix: "Use supported math functions and define dependencies as scalar expressions.",
  },
  E_NATIVE_UNSUPPORTED: {
    category: "unsupported",
    explanation: "This DSL construct is not implemented by the native renderer.",
    fix: "See DSL_SUPPORT.md for the native support boundary.",
  },
  E_UNSUPPORTED_DIRECTIVE: {
    category: "unsupported",
    explanation: "This directive is not supported by the standalone calculator.",
    fix: "Use a directive listed in the syntax helper.",
  },
  E_NATIVE_3D_INEQUALITY: {
    category: "unsupported",
    explanation: "Inequality shading is available in 2D, not in 3D.",
    fix: "Switch to 2D or replace the inequality with a supported surface.",
  },
  E_NATIVE_TABLE_SIZE: {
    category: "limit",
    explanation: "The table exceeds the native row limit.",
    fix: "Keep each table to 4,096 rows or fewer.",
  },
  E_NATIVE_TABLE_VALUES: {
    category: "validation",
    explanation: "Table values must be finite numeric entries.",
    fix: "Remove non-numeric values and check that all columns have matching lengths.",
  },
  E_NATIVE_UNDEFINED_VARIABLE: {
    category: "evaluation",
    explanation: "The expression refers to a variable with no definition.",
    fix: "Define the variable earlier in the document or use it as a graph variable.",
  },
  E_NATIVE_VARIABLE_CYCLE: {
    category: "evaluation",
    explanation: "The variable definitions depend on one another in a cycle.",
    fix: "Rewrite the definitions so each dependency can be evaluated first.",
  },
  E_VIEW_RANGE: {
    category: "validation",
    explanation: "The requested view bounds are invalid.",
    fix: "Use finite increasing ranges for each axis.",
  },
  E_BAD_SOURCE: {
    category: "syntax",
    explanation: "The compiler could not read this source document.",
    fix: "Check the DSL syntax and remove unsupported legacy input.",
  },
};

function inferredCategory(code: string): DslDiagnosticCategory {
  if (code.includes("TOO_LARGE") || code.includes("_SIZE")) return "limit";
  if (code.includes("SYNTAX") || code.includes("HEADER") || code === "E_BAD_SOURCE") {
    return "syntax";
  }
  if (code.startsWith("W_") || code === "E_UNSUPPORTED_DIRECTIVE") return "unsupported";
  if (code.startsWith("E_NATIVE_")) {
    return code.includes("UNSUPPORTED") || code.includes("3D_MODE")
      ? "unsupported"
      : "evaluation";
  }
  if (code.startsWith("E_")) return "validation";
  return "internal";
}

export function getDslDiagnosticGuide(code: string): DiagnosticGuide {
  return guides[code] ?? {
    category: inferredCategory(code),
    explanation: "The compiler reported a DSL issue.",
    fix: "Use the diagnostic location and raw message to inspect the source.",
  };
}

export function explainDslDiagnostic(diagnostic: DslDiagnostic): string {
  const guide = getDslDiagnosticGuide(diagnostic.code);
  return `${guide.category}: ${diagnostic.code} — ${diagnostic.message} ${guide.fix}`;
}

export function formatDslDiagnostic(diagnostic: DslDiagnostic): string {
  return `Line ${diagnostic.line}, column ${diagnostic.col} · ${
    explainDslDiagnostic(diagnostic)
  }`;
}
