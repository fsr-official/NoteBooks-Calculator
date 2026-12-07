export function shouldUseDocumentBoundsForDslSampling(
  applyBounds: boolean,
  is3d: boolean,
  axes: { xLogScale: boolean; yLogScale: boolean },
): boolean {
  return applyBounds && !(is3d && (axes.xLogScale || axes.yLogScale));
}
