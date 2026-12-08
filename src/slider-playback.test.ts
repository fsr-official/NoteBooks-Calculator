import { describe, expect, it } from "vitest";
import { nextSliderValue, validateSliderBounds } from "./slider-playback";

describe("slider playback", () => {
  it("advances by the configured step and wraps at the upper bound", () => {
    const bounds = { min: -1, max: 1, step: 0.5 };
    expect(nextSliderValue(-1, bounds)).toBe(-0.5);
    expect(nextSliderValue(0.5, bounds)).toBe(1);
    expect(nextSliderValue(1, bounds)).toBe(-1);
  });

  it("avoids floating-point drift and wraps when the step does not divide the range", () => {
    const bounds = { min: 0, max: 1, step: 0.3 };
    expect(nextSliderValue(0.6, bounds)).toBe(0.9);
    expect(nextSliderValue(0.9, bounds)).toBe(0);
    expect(nextSliderValue(0.2, { min: 0, max: 1, step: 0.1 })).toBe(0.3);
  });

  it("rejects non-finite, reversed, oversized, and invalid-step bounds", () => {
    expect(validateSliderBounds(2, 1, 0.1)).toMatch(/lower bound/);
    expect(validateSliderBounds(0, 1, 0)).toMatch(/step/);
    expect(validateSliderBounds(0, 1, 2)).toMatch(/step/);
    expect(validateSliderBounds(Number.NaN, 1, 0.1)).toMatch(/finite/);
  });
});
