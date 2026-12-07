import { describe, expect, it } from "vitest";
import {
  BoundedGifEncoder,
  buildSliderFrameValues,
  MAX_GIF_FRAMES,
} from "./animation";

describe("slider animation frames", () => {
  it("samples an inclusive slider range and respects its step", () => {
    expect(buildSliderFrameValues(0, 1, 5, "0.25")).toEqual([
      0,
      0.25,
      0.5,
      0.75,
      1,
    ]);
  });

  it("removes repeated values caused by a coarse slider step", () => {
    expect(buildSliderFrameValues(0, 1, 5, "1")).toEqual([0, 1]);
  });

  it("rejects invalid ranges and frame counts", () => {
    expect(() => buildSliderFrameValues(2, 2, 5, "any")).toThrow(/increasing range/);
    expect(() => buildSliderFrameValues(0, 1, MAX_GIF_FRAMES + 1, "any")).toThrow(
      /supports 2–60 frames/,
    );
    expect(() => buildSliderFrameValues(0, 1, 3, "0")).toThrow(/invalid step/);
  });
});

describe("bounded GIF encoding", () => {
  it("encodes multiple RGBA frames into a GIF", () => {
    const encoder = new BoundedGifEncoder(80);
    encoder.addFrame(
      new Uint8ClampedArray([
        255, 255, 255, 255,
        0, 0, 0, 255,
        0, 0, 0, 255,
        255, 255, 255, 255,
      ]),
      2,
      2,
    );
    encoder.addFrame(
      new Uint8ClampedArray([
        255, 255, 255, 255,
        255, 0, 0, 255,
        255, 0, 0, 255,
        255, 255, 255, 255,
      ]),
      2,
      2,
    );

    const bytes = encoder.finish();
    expect(new TextDecoder().decode(bytes.slice(0, 6))).toBe("GIF89a");
    expect(bytes.at(-1)).toBe(0x3b);
  });

  it("rejects oversized frames, mismatched dimensions, and invalid delays", () => {
    expect(() => new BoundedGifEncoder(10)).toThrow(/frame delay/);
    const encoder = new BoundedGifEncoder(80);
    expect(() => encoder.addFrame(new Uint8ClampedArray(4), 961, 1)).toThrow(
      /limited to/,
    );
    encoder.addFrame(new Uint8ClampedArray(16), 2, 2);
    expect(() => encoder.addFrame(new Uint8ClampedArray(4), 1, 1)).toThrow(
      /same dimensions/,
    );
  });

  it("requires at least two frames before finalizing", () => {
    const encoder = new BoundedGifEncoder(80);
    encoder.addFrame(new Uint8ClampedArray(4), 1, 1);
    expect(() => encoder.finish()).toThrow(/at least two frames/);
  });
});
