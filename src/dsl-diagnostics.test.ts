import { describe, expect, it } from "vitest";
import {
  explainDslDiagnostic,
  formatDslDiagnostic,
  getDslDiagnosticGuide,
} from "./dsl-diagnostics";

describe("DSL diagnostic guidance", () => {
  it("explains common syntax, evaluation, and unsupported errors", () => {
    expect(getDslDiagnosticGuide("E_HEADER_SYNTAX").category).toBe("syntax");
    expect(getDslDiagnosticGuide("E_NATIVE_EXPRESSION").category).toBe("evaluation");
    expect(getDslDiagnosticGuide("E_NATIVE_3D_INEQUALITY").category).toBe("unsupported");
    expect(getDslDiagnosticGuide("E_SOURCE_TOO_LARGE").category).toBe("limit");
  });

  it("keeps the stable code and compiler message in the user-facing helper", () => {
    const formatted = formatDslDiagnostic({
      phase: "parse",
      severity: "error",
      code: "E_HEADER_SYNTAX",
      message: "Expected an expression after the header.",
      line: 3,
      col: 8,
    });

    expect(formatted).toContain("Line 3, column 8");
    expect(formatted).toContain("E_HEADER_SYNTAX");
    expect(formatted).toContain("Expected an expression after the header.");
    expect(explainDslDiagnostic({
      phase: "parse",
      severity: "error",
      code: "E_HEADER_SYNTAX",
      message: "Missing colon.",
      line: 1,
      col: 1,
    })).toContain("Use @id: expression");
  });
});
