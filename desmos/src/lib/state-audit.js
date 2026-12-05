const BOOLEAN_FIELDS = new Set([
  "hidden",
  "secret",
  "showLabel",
  "fill",
  "points",
  "lines",
  "degreeMode",
  "showGrid",
  "showXAxis",
  "showYAxis",
  "hardMin",
  "hardMax",
]);
const DEFAULT_TRUE_FIELDS = new Set(["points"]);

function valuesEqual(expected, actual) {
  if (typeof expected === "number" && typeof actual === "string" && actual.trim() !== "") {
    return Number.isFinite(Number(actual)) && expected === Number(actual);
  }
  if (typeof actual === "number" && typeof expected === "string" && expected.trim() !== "") {
    return Number.isFinite(Number(expected)) && actual === Number(expected);
  }
  if (typeof expected === "string" && typeof actual === "string") {
    return expected.replace(/\s+/g, " ").trim() === actual.replace(/\s+/g, " ").trim();
  }
  if (Array.isArray(expected)) {
    return Array.isArray(actual)
      && expected.length === actual.length
      && expected.every((value, index) => valuesEqual(value, actual[index]));
  }
  if (expected && typeof expected === "object") {
    return actual !== null
      && typeof actual === "object"
      && Object.keys(expected).every((key) => valuesEqual(expected[key], actual[key]));
  }
  return expected === actual;
}

function latexEqual(expected, actual) {
  const normalize = (value) => {
    const textBlocks = [];
    const source = value.replace(/\\(?:text|operatorname)\{[^{}]*\}/g, (block) => {
      textBlocks.push(block.replace(/\s+/g, " ").trim());
      return `__LATEX_BLOCK_${textBlocks.length - 1}__`;
    });
    return { source: source.replace(/\s+/g, ""), textBlocks };
  };
  const left = normalize(expected);
  const right = normalize(actual);
  return left.source === right.source
    && left.textBlocks.length === right.textBlocks.length
    && left.textBlocks.every((block, index) => block === right.textBlocks[index]);
}

function addFieldFinding(findings, expected, actual, id, field, target = "expression") {
  const fieldName = field.slice(field.lastIndexOf(".") + 1);
  if (actual === undefined && expected === false && BOOLEAN_FIELDS.has(fieldName)) return;
  if (actual === undefined && expected === true && DEFAULT_TRUE_FIELDS.has(fieldName)) return;
  if (actual === undefined) {
    const graphSetting = target === "graph settings";
    findings.push({
      severity: "warning",
      code: graphSetting ? "FIELD_UNVERIFIABLE" : "FIELD_DROPPED",
      target,
      id,
      field,
      message: graphSetting
        ? `Desmos state does not expose graph setting '${field}', so it could not be verified.`
        : `${id ? `Expression '${id}'` : target} did not retain '${field}'.`,
    });
  } else if (!valuesEqual(expected, actual)) {
    findings.push({
      severity: "warning",
      code: "FIELD_CHANGED",
      target,
      id,
      field,
      message: `${id ? `Expression '${id}'` : target} changed '${field}' (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}).`,
    });
  }
}

function auditExpression(expected, actual, findings) {
  const id = expected.id;
  if (expected.type && expected.type !== actual.type) {
    findings.push({
      severity: "error",
      code: "EXPRESSION_TYPE_CHANGED",
      target: "expression",
      id,
      field: "type",
      message: `Expression '${id}' changed type (expected '${expected.type}', got '${actual.type ?? "missing"}').`,
    });
  }

  for (const field of ["latex", "text"]) {
    if (expected[field] === undefined) continue;
    const equal = field === "latex"
      ? typeof actual[field] === "string" && latexEqual(expected[field], actual[field])
      : valuesEqual(expected[field], actual[field]);
    if (actual[field] === undefined || !equal) {
      findings.push({
        severity: "error",
        code: actual[field] === undefined ? "EXPRESSION_CONTENT_DROPPED" : "EXPRESSION_CONTENT_CHANGED",
        target: "expression",
        id,
        field,
        message: actual[field] === undefined
          ? `Expression '${id}' did not retain its ${field}.`
          : `Expression '${id}' changed ${field} (expected ${JSON.stringify(expected[field])}, got ${JSON.stringify(actual[field])}).`,
      });
    }
  }

  if (expected.columns) {
    if (!Array.isArray(actual.columns)) {
      findings.push({
        severity: "error",
        code: "TABLE_COLUMNS_DROPPED",
        target: "expression",
        id,
        field: "columns",
        message: `Table '${id}' did not retain its columns.`,
      });
    } else {
      if (expected.columns.length !== actual.columns.length) {
        findings.push({
          severity: "error",
          code: "TABLE_COLUMN_COUNT_CHANGED",
          target: "expression",
          id,
          field: "columns",
          message: `Table '${id}' has ${actual.columns.length} column(s); expected ${expected.columns.length}.`,
        });
      }
      expected.columns.forEach((column, index) => {
        const actualColumn = actual.columns[index];
        if (!actualColumn) return;
        for (const [field, value] of Object.entries(column)) {
          addFieldFinding(findings, value, actualColumn[field], id, `columns[${index}].${field}`);
        }
      });
    }
  }

  for (const [field, value] of Object.entries(expected)) {
    if (["id", "type", "latex", "text", "columns"].includes(field)) continue;
    if (field === "sliderBounds") {
      const actualSlider = actual.slider;
      if (!actualSlider || typeof actualSlider !== "object") {
        addFieldFinding(findings, value, undefined, id, "sliderBounds");
      } else {
        for (const [bound, boundValue] of Object.entries(value)) {
          addFieldFinding(findings, boundValue, actualSlider[bound], id, `sliderBounds.${bound}`);
        }
      }
      continue;
    }
    addFieldFinding(findings, value, actual[field], id, field);
  }
}

export function auditDesmosState(expected, actual, expressionAnalysis = null) {
  const findings = [];
  const expressions = actual?.expressions?.list;
  if (!Array.isArray(expressions)) {
    return {
      findings: [{
        severity: "error",
        code: "STATE_SHAPE_INVALID",
        target: "state",
        message: "Desmos state is missing expressions.list; no expression comparison was possible.",
      }],
      counts: { errors: 1, warnings: 0, info: 0 },
    };
  }

  const actualById = new Map();
  expressions.forEach((expression, index) => {
    if (!expression || typeof expression !== "object" || typeof expression.id !== "string") {
      findings.push({
        severity: "error",
        code: "EXPRESSION_ID_MISSING",
        target: "state",
        field: `expressions.list[${index}].id`,
        message: `Calculator state entry ${index + 1} has no expression ID.`,
      });
      return;
    }
    if (actualById.has(expression.id)) {
      findings.push({
        severity: "error",
        code: "EXPRESSION_ID_DUPLICATE",
        target: "expression",
        id: expression.id,
        message: `Calculator state contains duplicate expression ID '${expression.id}'.`,
      });
      return;
    }
    actualById.set(expression.id, expression);
  });

  const expectedIds = new Set();
  for (const expression of expected?.expressions ?? []) {
    if (!expression || typeof expression.id !== "string") {
      findings.push({
        severity: "error",
        code: "EXPECTED_EXPRESSION_ID_MISSING",
        target: "compiled",
        message: "Compiled output contains an expression without an ID.",
      });
      continue;
    }
    if (expectedIds.has(expression.id)) {
      findings.push({
        severity: "error",
        code: "EXPECTED_EXPRESSION_ID_DUPLICATE",
        target: "compiled",
        id: expression.id,
        message: `Compiled output contains duplicate expression ID '${expression.id}'.`,
      });
      continue;
    }
    expectedIds.add(expression.id);
    const actualExpression = actualById.get(expression.id);
    if (!actualExpression) {
      findings.push({
        severity: "error",
        code: "EXPRESSION_DROPPED",
        target: "expression",
        id: expression.id,
        message: `Desmos state is missing expected expression '${expression.id}'.`,
      });
      continue;
    }
    auditExpression(expression, actualExpression, findings);
    if (expression.type !== "text" && expression.type !== "table") {
      const analysis = expressionAnalysis?.[expression.id];
      if (analysis?.isError) {
        findings.push({
          severity: "error",
          code: "EXPRESSION_MATH_ERROR",
          target: "expression",
          id: expression.id,
          field: "latex",
          message: `Desmos reports an error for '${expression.id}': ${analysis.errorMessage ?? "expression is invalid."}`,
        });
      } else if (!analysis) {
        findings.push({
          severity: "warning",
          code: "EXPRESSION_ANALYSIS_UNAVAILABLE",
          target: "expression",
          id: expression.id,
          message: `Desmos did not provide expression analysis for '${expression.id}'.`,
        });
      }
    }
  }

  for (const expression of expressions) {
    if (expression?.id && !expectedIds.has(expression.id)) {
      findings.push({
        severity: "info",
        code: "UNEXPECTED_EXPRESSION",
        target: "expression",
        id: expression.id,
        message: `Desmos added extra expression '${expression.id}'.`,
      });
    }
  }

  const viewportFields = { left: "xmin", right: "xmax", bottom: "ymin", top: "ymax" };
  for (const [field, value] of Object.entries(expected?.bounds ?? {})) {
    const actualField = viewportFields[field] ?? field;
    addFieldFinding(findings, value, actual.graph?.viewport?.[actualField], undefined, field, "viewport");
  }
  for (const [field, value] of Object.entries(expected?.settings ?? {})) {
    addFieldFinding(findings, value, actual.graph?.[field], undefined, field, "graph settings");
  }
  if (expected?.camera) {
    findings.push({
      severity: "warning",
      code: "CAMERA_UNVERIFIED",
      target: "camera",
      field: "camera",
      message: "Camera request cannot be verified in getState(); this calculator build exposes no setCamera() method.",
    });
  }

  const counts = findings.reduce((total, finding) => {
    total[finding.severity === "error" ? "errors" : finding.severity === "warning" ? "warnings" : "info"] += 1;
    return total;
  }, { errors: 0, warnings: 0, info: 0 });
  return { findings, counts };
}
