import { describe, expect, it } from "vitest";
import { shouldUseDocumentBoundsForDslSampling } from "./dsl-sampling";

const linearAxes = { xLogScale: false, yLogScale: false };

describe("DSL document-bound sampling", () => {
  it("keeps document bounds active for resize requests until initial bounds apply", () => {
    expect(shouldUseDocumentBoundsForDslSampling(true, false, linearAxes)).toBe(true);
  });

  it("preserves the current viewport when document bounds should not apply", () => {
    expect(shouldUseDocumentBoundsForDslSampling(false, false, linearAxes)).toBe(false);
  });

  it("avoids document bounds for logarithmic 3D axes", () => {
    expect(shouldUseDocumentBoundsForDslSampling(true, true, {
      xLogScale: true,
      yLogScale: false,
    })).toBe(false);
  });
});
