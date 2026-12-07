import { describe, expect, it } from "vitest";
import {
  readFigureStylePresets,
  saveFigureStylePreset,
  type FigureStylePreset,
} from "./style-presets";

function makeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

function style(name: string): FigureStylePreset {
  return {
    name,
    theme: "paper",
    showGrid: true,
    showAxes: true,
    showFrame: false,
    tickDirection: "outside",
    showLegend: true,
  };
}

describe("saved figure style presets", () => {
  it("saves, reloads, and replaces a named style case-insensitively", () => {
    const storage = makeStorage();
    saveFigureStylePreset("Lab report", style("Lab report"), storage);
    const updated = saveFigureStylePreset(
      "LAB REPORT",
      { ...style(""), theme: "monochrome" },
      storage,
    );

    expect(updated).toHaveLength(1);
    expect(updated[0].name).toBe("LAB REPORT");
    expect(updated[0].theme).toBe("monochrome");
    expect(readFigureStylePresets(storage)).toEqual(updated);
  });

  it("rejects malformed, oversized, and duplicate saved style data", () => {
    const storage = makeStorage();
    saveFigureStylePreset("Valid", style("Valid"), storage);
    const saved = readFigureStylePresets(storage);
    expect(() => saveFigureStylePreset("   ", style(""), storage)).toThrow(/Style names/);

    const invalidStorage = makeStorage();
    invalidStorage.setItem("graphing-calculator.figure-styles.v1", "{");
    expect(() => readFigureStylePresets(invalidStorage)).toThrow(/corrupted/);
    invalidStorage.setItem(
      "graphing-calculator.figure-styles.v1",
      JSON.stringify([saved[0], saved[0]]),
    );
    expect(() => readFigureStylePresets(invalidStorage)).toThrow(/duplicate names/);
  });
});
