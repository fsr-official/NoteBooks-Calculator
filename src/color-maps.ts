export type ColorMapName = "viridis" | "plasma" | "cividis";

const colorMaps: Record<ColorMapName, readonly [number, string][]> = {
  viridis: [
    [0, "#440154"],
    [0.25, "#3b528b"],
    [0.5, "#21918c"],
    [0.75, "#5ec962"],
    [1, "#fde725"],
  ],
  plasma: [
    [0, "#0d0887"],
    [0.25, "#7e03a8"],
    [0.5, "#cc4778"],
    [0.75, "#f89540"],
    [1, "#f0f921"],
  ],
  cividis: [
    [0, "#00204c"],
    [0.25, "#414d6b"],
    [0.5, "#7c7b78"],
    [0.75, "#bcae6c"],
    [1, "#fee838"],
  ],
};

function interpolateChannel(start: number, end: number, amount: number): number {
  return Math.round(start + (end - start) * amount);
}

export function getColorMapColor(name: ColorMapName, value: number): string {
  if (!Number.isFinite(value)) throw new Error("Color-map values must be finite.");
  const stops = colorMaps[name];
  if (!stops) throw new Error(`Unsupported color map: ${String(name)}.`);
  const bounded = Math.min(1, Math.max(0, value));
  const upperIndex = stops.findIndex(([position]) => position >= bounded);
  if (upperIndex <= 0) return stops[0][1];
  const [startPosition, startHex] = stops[upperIndex - 1];
  const [endPosition, endHex] = stops[upperIndex];
  const amount = (bounded - startPosition) / (endPosition - startPosition);
  const channels = [1, 3, 5].map((offset) => {
    const start = Number.parseInt(startHex.slice(offset, offset + 2), 16);
    const end = Number.parseInt(endHex.slice(offset, offset + 2), 16);
    return interpolateChannel(start, end, amount).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

export function colorMapGradient(name: ColorMapName): string[] {
  const stops = colorMaps[name];
  if (!stops) throw new Error(`Unsupported color map: ${String(name)}.`);
  return stops.map(([, color]) => color);
}
