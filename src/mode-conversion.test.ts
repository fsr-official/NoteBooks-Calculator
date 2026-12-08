import { describe, expect, it } from "vitest";
import {
  appendPreservedDslDraft,
  convertDslDocumentToExpressions,
  convertExpressionsToDsl,
} from "./mode-conversion";

describe("calculator mode conversion", () => {
  it("writes MathLive expressions and shared sliders as native DSL", () => {
    const result = convertExpressionsToDsl([{
      id: "expression-4",
      latex: "y=a\\sin(x)",
      color: "#14748a",
      visible: false,
      lineWidth: 3,
      lineStyle: "DASHED",
      panelIndex: 0,
      annotationText: "",
      annotationArrow: false,
      annotationOffset: { x: 12, y: -12 },
      sliders: [{ name: "a", value: 2, min: -5, max: 5, step: "0.1" }],
    }]);

    expect(result.source).toBe(
      "@slider_a [slider=(-5,5,0.1)]: a=2\n" +
        "@expression_4 [color=#14748a, lineWidth=3, lineStyle=dashed, hidden=true]: y=a\\sin(x)",
    );
    expect(result.limitations).toEqual([]);
  });

  it("reports features that cannot be represented without discarding them", () => {
    const result = convertExpressionsToDsl([{
      id: "curve",
      latex: "y=x",
      color: "#14748a",
      visible: true,
      lineWidth: 2.5,
      lineStyle: "SOLID",
      panelIndex: 1,
      annotationText: "peak",
      annotationArrow: true,
      annotationOffset: { x: 20, y: -12 },
      sliders: [],
    }]);

    expect(result.limitations).toHaveLength(3);
    expect(result.limitations.join(" ")).toContain("panel assignment");
    expect(result.limitations.join(" ")).toContain("annotation");
    expect(result.limitations.join(" ")).toContain("offset");
  });

  it("converts supported DSL rows and reports preserved DSL-only constructs", () => {
    const result = convertDslDocumentToExpressions({
      expressions: [
        {
          id: "curve",
          latex: "y=sin(x)",
          type: "expression",
          color: "#14748a",
          lineWidth: 3,
          lineStyle: "DASHED",
        },
        { id: "samples", type: "table", latex: "" },
        { id: "slider", latex: "a=2", sliderBounds: { min: "-5", max: "5", step: "0.1" } },
      ],
      bounds: { left: -8, right: 8, bottom: -4, top: 4 },
    }, ["#c74440"]);

    expect(result.expressions).toEqual([{
      id: "curve",
      latex: "y=sin(x)",
      color: "#14748a",
      visible: true,
      lineWidth: 3,
      lineStyle: "DASHED",
    }]);
    expect(result.sliders).toEqual([{ name: "a", value: 2, min: -5, max: 5, step: 0.1 }]);
    expect(result.limitations.join(" ")).toContain("table data");
    expect(result.limitations.join(" ")).toContain("view bounds");
  });

  it("keeps the previous DSL editable as comments when expressions change", () => {
    expect(appendPreservedDslDraft("@new: y=x", "@old: y=x")).toBe(
      "@new: y=x\n\n" +
        "// Preserved DSL draft (not executed after expression edits):\n" +
        "// @old: y=x",
    );
  });
});
