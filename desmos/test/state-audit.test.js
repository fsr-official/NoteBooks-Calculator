import assert from "node:assert/strict";
import test from "node:test";
import { auditDesmosState } from "../src/lib/state-audit.js";

test("matches compiled expressions, normalized numbers, sliders, tables, and viewport", () => {
  const expected = {
    expressions: [
      { id: "curve", latex: "y=x", lineWidth: 3, sliderBounds: { min: "0", max: "2", step: "0.1" } },
      { id: "table", type: "table", columns: [{ latex: "x", values: ["1", "2"], points: true, lines: false }] },
    ],
    bounds: { left: -2, right: 4 },
    settings: { xAxisLabel: "time" },
  };
  const actual = {
    expressions: {
      list: [
        { id: "curve", type: "expression", latex: "y = x", lineWidth: "3", slider: { min: "0", max: "2", step: "0.1" } },
        { id: "table", type: "table", columns: [{ latex: "x", values: ["1", "2"], id: "column-1" }] },
      ],
    },
    graph: { viewport: { xmin: -2, xmax: 4 }, xAxisLabel: "time" },
  };

  assert.deepEqual(
    auditDesmosState(expected, actual, { curve: { isGraphable: true, isError: false } }).counts,
    { errors: 0, warnings: 0, info: 0 },
  );
});

test("reports dropped and changed expressions and fields while treating extras as informational", () => {
  const audit = auditDesmosState(
    {
      expressions: [
        { id: "kept", latex: "y=x", surfaceStyle: "mesh" },
        { id: "dropped", latex: "z=x" },
      ],
      bounds: { zmin: -1 },
    },
    {
      expressions: { list: [{ id: "kept", type: "expression", latex: "y=2x" }, { id: "extra", latex: "x=0" }] },
      graph: { viewport: {} },
    },
    { kept: { isGraphable: true, isError: false } },
  );

  assert.equal(audit.counts.errors, 2);
  assert.equal(audit.counts.warnings, 2);
  assert.equal(audit.counts.info, 1);
  assert.deepEqual(audit.findings.map(({ code }) => code).sort(), [
    "EXPRESSION_CONTENT_CHANGED",
    "FIELD_DROPPED",
    "EXPRESSION_DROPPED",
    "UNEXPECTED_EXPRESSION",
    "FIELD_DROPPED",
  ].sort());
});

test("reports malformed calculator state and duplicate IDs", () => {
  assert.equal(auditDesmosState({}, {}).findings[0].code, "STATE_SHAPE_INVALID");
  const audit = auditDesmosState(
    { expressions: [{ id: "a", latex: "x=1" }] },
    { expressions: { list: [{ id: "a", latex: "x=1" }, { id: "a", latex: "x=2" }, {}] } },
  );
  assert.ok(audit.findings.some(({ code }) => code === "EXPRESSION_ID_DUPLICATE"));
  assert.ok(audit.findings.some(({ code }) => code === "EXPRESSION_ID_MISSING"));
});

test("reports Desmos expression errors even when the malformed LaTeX is retained", () => {
  const audit = auditDesmosState(
    { expressions: [{ id: "bad", latex: "origin=(0,0,0)" }] },
    { expressions: { list: [{ id: "bad", latex: "origin=(0,0,0)" }] } },
    { bad: { isGraphable: false, isError: true, errorMessage: "Cannot compare a number to a 3d point." } },
  );

  assert.equal(audit.counts.errors, 1);
  assert.equal(audit.findings[0].code, "EXPRESSION_MATH_ERROR");
  assert.match(audit.findings[0].message, /Cannot compare a number to a 3d point/);
});
