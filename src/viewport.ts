export type Viewport = {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
};

export type AxisScale = "linear" | "log" | "symlog";
export type ViewportScales = { x: AxisScale; y: AxisScale };

export const LINEAR_VIEWPORT_SCALES: ViewportScales = { x: "linear", y: "linear" };

export function transformAxis(value: number, scale: AxisScale): number {
  if (scale === "log") return value > 0 ? Math.log10(value) : Number.NaN;
  if (scale === "symlog") return Math.sign(value) * Math.log10(1 + Math.abs(value));
  return value;
}

export function inverseTransformAxis(value: number, scale: AxisScale): number {
  if (scale === "log") return 10 ** value;
  if (scale === "symlog") return Math.sign(value) * (10 ** Math.abs(value) - 1);
  return value;
}

export function worldToScreen(
  x: number,
  y: number,
  viewport: Viewport,
  width: number,
  height: number,
  scales: ViewportScales = LINEAR_VIEWPORT_SCALES,
): { x: number; y: number } {
  const transformedX = transformAxis(x, scales.x);
  const transformedY = transformAxis(y, scales.y);
  const xMin = transformAxis(viewport.xMin, scales.x);
  const xMax = transformAxis(viewport.xMax, scales.x);
  const yMin = transformAxis(viewport.yMin, scales.y);
  const yMax = transformAxis(viewport.yMax, scales.y);
  return {
    x: ((transformedX - xMin) / (xMax - xMin)) * width,
    y: height - ((transformedY - yMin) / (yMax - yMin)) * height,
  };
}

export function screenToWorld(
  x: number,
  y: number,
  viewport: Viewport,
  width: number,
  height: number,
  scales: ViewportScales = LINEAR_VIEWPORT_SCALES,
): { x: number; y: number } {
  const xMin = transformAxis(viewport.xMin, scales.x);
  const xMax = transformAxis(viewport.xMax, scales.x);
  const yMin = transformAxis(viewport.yMin, scales.y);
  const yMax = transformAxis(viewport.yMax, scales.y);
  return {
    x: inverseTransformAxis(xMin + (x / width) * (xMax - xMin), scales.x),
    y: inverseTransformAxis(yMin + ((height - y) / height) * (yMax - yMin), scales.y),
  };
}

export function shiftRange(
  min: number,
  max: number,
  delta: number,
  scale: AxisScale,
): [number, number] {
  return [
    inverseTransformAxis(transformAxis(min, scale) + delta, scale),
    inverseTransformAxis(transformAxis(max, scale) + delta, scale),
  ];
}
