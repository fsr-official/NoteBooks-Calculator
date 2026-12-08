const DARK_GRAPH_LIGHTENING = 0.52;

export function lightenGraphColor(color: string): string {
  const match = /^#([\da-f]{6})$/i.exec(color);
  if (!match) return color;

  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(match[1].slice(offset, offset + 2), 16);
    return Math.round(channel + (255 - channel) * DARK_GRAPH_LIGHTENING)
      .toString(16)
      .padStart(2, "0");
  });
  return `#${channels.join("")}`;
}
