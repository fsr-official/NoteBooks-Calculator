export type ColorMapName =
  | "viridis"
  | "plasma"
  | "cividis"
  | "inferno"
  | "magma"
  | "turbo"
  | "hot"
  | "cool"
  | "spring"
  | "summer"
  | "autumn"
  | "winter"
  | "gray"
  | "bone"
  | "copper"
  | "jet"
  | "rainbow"
  | "gnuplot"
  | "gnuplot2"
  | "cubehelix"
  | "twilight"
  | "twilight_shifted";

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
  inferno: [
    [0, "#000004"],
    [0.25, "#780c55"],
    [0.5, "#cc444b"],
    [0.75, "#f18f01"],
    [1, "#fcfea4"],
  ],
  magma: [
    [0, "#000004"],
    [0.25, "#511052"],
    [0.5, "#b7375a"],
    [0.75, "#fb8861"],
    [1, "#fcfdbd"],
  ],
  turbo: [
    [0, "#30123b"],
    [0.25, "#4667e5"],
    [0.5, "#35c865"],
    [0.75, "#fdea34"],
    [1, "#a01a2f"],
  ],
  hot: [
    [0, "#000000"],
    [0.33, "#ff0000"],
    [0.66, "#ffff00"],
    [1, "#ffffff"],
  ],
  cool: [
    [0, "#00ffff"],
    [0.5, "#0000ff"],
    [1, "#ff00ff"],
  ],
  spring: [
    [0, "#ffff00"],
    [0.5, "#00ff00"],
    [1, "#ff00ff"],
  ],
  summer: [
    [0, "#00ff00"],
    [0.5, "#00ffff"],
    [1, "#ffff00"],
  ],
  autumn: [
    [0, "#ffff00"],
    [0.5, "#ff8800"],
    [1, "#ff0000"],
  ],
  winter: [
    [0, "#0000ff"],
    [0.5, "#00ffff"],
    [1, "#7fff00"],
  ],
  gray: [
    [0, "#000000"],
    [0.5, "#808080"],
    [1, "#ffffff"],
  ],
  bone: [
    [0, "#000000"],
    [0.5, "#808060"],
    [1, "#ffffff"],
  ],
  copper: [
    [0, "#000000"],
    [0.5, "#b87333"],
    [1, "#ffd700"],
  ],
  jet: [
    [0, "#00007f"],
    [0.125, "#0000ff"],
    [0.25, "#007fff"],
    [0.375, "#00ffff"],
    [0.5, "#7fff00"],
    [0.625, "#ffff00"],
    [0.75, "#ff7f00"],
    [0.875, "#ff0000"],
    [1, "#7f0000"],
  ],
  rainbow: [
    [0, "#ff0000"],
    [0.166, "#ffff00"],
    [0.333, "#00ff00"],
    [0.5, "#00ffff"],
    [0.666, "#0000ff"],
    [0.833, "#ff00ff"],
    [1, "#ff0000"],
  ],
  gnuplot: [
    [0, "#00007f"],
    [0.5, "#00ffff"],
    [1, "#ffff00"],
  ],
  gnuplot2: [
    [0, "#00007f"],
    [0.25, "#00ffff"],
    [0.5, "#ffff00"],
    [0.75, "#ff7f00"],
    [1, "#7f0000"],
  ],
  cubehelix: [
    [0, "#000000"],
    [0.25, "#003366"],
    [0.5, "#009933"],
    [0.75, "#cccc00"],
    [1, "#ffffff"],
  ],
  twilight: [
    [0, "#1e1e6f"],
    [0.25, "#4a6fe3"],
    [0.5, "#7fc97f"],
    [0.75, "#fdae61"],
    [1, "#d7191c"],
  ],
  twilight_shifted: [
    [0, "#4a6fe3"],
    [0.25, "#7fc97f"],
    [0.5, "#fdae61"],
    [0.75, "#d7191c"],
    [1, "#1e1e6f"],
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
