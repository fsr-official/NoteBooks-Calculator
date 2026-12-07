import { describe, expect, it } from "vitest";
import { colorMapGradient, getColorMapColor } from "./color-maps";

describe("perceptually uniform color maps", () => {
  it("uses expected endpoints and clamps normalized values", () => {
    expect(getColorMapColor("viridis", 0)).toBe("#440154");
    expect(getColorMapColor("viridis", 1)).toBe("#fde725");
    expect(getColorMapColor("plasma", -1)).toBe("#0d0887");
    expect(getColorMapColor("cividis", 2)).toBe("#fee838");
  });

  it("exposes stable gradient stops and rejects invalid values", () => {
    expect(colorMapGradient("cividis")).toHaveLength(5);
    expect(getColorMapColor("viridis", 0.5)).toMatch(/^#[\da-f]{6}$/i);
    expect(() => getColorMapColor("viridis", Number.NaN)).toThrow(/must be finite/);
    expect(() => getColorMapColor("unknown" as never, 0.5)).toThrow(/Unsupported color map/);
  });
});
