import { applyPalette, GIFEncoder, quantize } from "gifenc";

export const MAX_GIF_FRAMES = 60;
export const MAX_GIF_WIDTH = 960;
export const MAX_GIF_HEIGHT = 720;
export const MAX_GIF_BYTES = 20 * 1024 * 1024;
export const MIN_GIF_DELAY_MS = 20;
export const MAX_GIF_DELAY_MS = 1000;

export function buildSliderFrameValues(
  min: number,
  max: number,
  frameCount: number,
  step: string,
): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
    throw new Error("The selected slider must have a finite, increasing range.");
  }
  if (!Number.isInteger(frameCount) || frameCount < 2 || frameCount > MAX_GIF_FRAMES) {
    throw new Error(`GIF export supports 2–${MAX_GIF_FRAMES} frames.`);
  }

  const stepSize = step === "any" ? undefined : Number(step);
  if (stepSize !== undefined && (!Number.isFinite(stepSize) || stepSize <= 0)) {
    throw new Error("The selected slider has an invalid step size.");
  }

  const values: number[] = [];
  for (let index = 0; index < frameCount; index += 1) {
    const raw = index === frameCount - 1
      ? max
      : min + ((max - min) * index) / (frameCount - 1);
    const stepped = stepSize === undefined
      ? raw
      : min + Math.round((raw - min) / stepSize) * stepSize;
    const value = Number(Math.min(max, Math.max(min, stepped)).toPrecision(12));
    if (values.at(-1) !== value) values.push(value);
  }

  if (values.length < 2) {
    throw new Error("The selected slider range is too small to produce distinct frames.");
  }
  return values;
}

export class BoundedGifEncoder {
  private readonly encoder = GIFEncoder();
  private frameCount = 0;
  private width = 0;
  private height = 0;
  private finished = false;

  constructor(private readonly delayMs: number) {
    if (
      !Number.isInteger(delayMs) ||
      delayMs < MIN_GIF_DELAY_MS ||
      delayMs > MAX_GIF_DELAY_MS
    ) {
      throw new Error(
        `GIF frame delay must be ${MIN_GIF_DELAY_MS}–${MAX_GIF_DELAY_MS} ms.`,
      );
    }
  }

  addFrame(rgba: Uint8ClampedArray, width: number, height: number): void {
    if (this.finished) throw new Error("The GIF encoder is already finished.");
    if (this.frameCount >= MAX_GIF_FRAMES) {
      throw new Error(`GIF export supports at most ${MAX_GIF_FRAMES} frames.`);
    }
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 1 ||
      height < 1 ||
      width > MAX_GIF_WIDTH ||
      height > MAX_GIF_HEIGHT ||
      width * height > MAX_GIF_WIDTH * MAX_GIF_HEIGHT
    ) {
      throw new Error(
        `GIF frames are limited to ${MAX_GIF_WIDTH} × ${MAX_GIF_HEIGHT} pixels.`,
      );
    }
    if (rgba.length !== width * height * 4) {
      throw new Error("GIF frame data does not match its pixel dimensions.");
    }
    if (this.frameCount > 0 && (width !== this.width || height !== this.height)) {
      throw new Error("All GIF frames must have the same dimensions.");
    }

    const palette = quantize(rgba, 256);
    const indexed = applyPalette(rgba, palette);
    this.encoder.writeFrame(indexed, width, height, {
      palette,
      delay: this.delayMs,
      ...(this.frameCount === 0 ? { repeat: 0 } : {}),
    });
    this.frameCount += 1;
    this.width = width;
    this.height = height;
    if (this.encoder.bytesView().length > MAX_GIF_BYTES) {
      throw new Error(`GIF output exceeds the ${MAX_GIF_BYTES / 1024 / 1024} MB limit.`);
    }
  }

  finish(): Uint8Array {
    if (this.finished) throw new Error("The GIF encoder is already finished.");
    if (this.frameCount < 2) throw new Error("GIF export requires at least two frames.");
    this.encoder.finish();
    this.finished = true;
    const bytes = this.encoder.bytes();
    if (bytes.length > MAX_GIF_BYTES) {
      throw new Error(`GIF output exceeds the ${MAX_GIF_BYTES / 1024 / 1024} MB limit.`);
    }
    return bytes;
  }
}
