export type Viewport = {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
};

export function worldToScreen(
  x: number,
  y: number,
  viewport: Viewport,
  width: number,
  height: number,
): { x: number; y: number } {
  return {
    x: ((x - viewport.xMin) / (viewport.xMax - viewport.xMin)) * width,
    y: height - ((y - viewport.yMin) / (viewport.yMax - viewport.yMin)) * height,
  };
}

export function screenToWorld(
  x: number,
  y: number,
  viewport: Viewport,
  width: number,
  height: number,
): { x: number; y: number } {
  return {
    x: viewport.xMin + (x / width) * (viewport.xMax - viewport.xMin),
    y: viewport.yMin + ((height - y) / height) * (viewport.yMax - viewport.yMin),
  };
}
