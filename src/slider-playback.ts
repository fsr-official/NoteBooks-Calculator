export type SliderBounds = { min: number; max: number; step: number };

export function validateSliderBounds(
  min: number,
  max: number,
  step: number,
): string | undefined {
  if (!Number.isFinite(min) || !Number.isFinite(max) || Math.abs(min) > 1e9 || Math.abs(max) > 1e9) {
    return "Bounds must be finite numbers between −1,000,000,000 and 1,000,000,000.";
  }
  if (min >= max) return "The lower bound must be less than the upper bound.";
  if (!Number.isFinite(step) || step <= 0 || step > max - min) {
    return "The step must be positive and no larger than the slider range.";
  }
  return undefined;
}

export function nextSliderValue(
  value: number,
  { min, max, step }: SliderBounds,
): number {
  const error = validateSliderBounds(min, max, step);
  if (error) throw new Error(error);
  if (!Number.isFinite(value)) throw new Error("The current slider value must be finite.");

  const stepCount = Math.floor((value - min) / step + 1e-10) + 1;
  const next = min + stepCount * step;
  return next > max + Math.max(1, Math.abs(max)) * 1e-10
    ? min
    : Number(next.toPrecision(12));
}
