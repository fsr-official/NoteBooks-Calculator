import { describe, expect, it } from "vitest";
import { lightenGraphColor } from "./graph-colors";

describe("dark graph color adaptation", () => {
  it("lightens each channel without changing the color's channel ordering", () => {
    const source = "#14748a";
    const adapted = lightenGraphColor(source);
    const sourceChannels = [1, 3, 5].map((offset) =>
      Number.parseInt(source.slice(offset, offset + 2), 16)
    );
    const adaptedChannels = [1, 3, 5].map((offset) =>
      Number.parseInt(adapted.slice(offset, offset + 2), 16)
    );

    expect(adapted).not.toBe(source);
    expect(adaptedChannels.every((channel, index) => channel >= sourceChannels[index])).toBe(true);
    expect(adaptedChannels[0]).toBeLessThan(adaptedChannels[1]);
    expect(adaptedChannels[1]).toBeLessThan(adaptedChannels[2]);
  });

  it("leaves white unchanged and passes non-hex colors through safely", () => {
    expect(lightenGraphColor("#ffffff")).toBe("#ffffff");
    expect(lightenGraphColor("transparent")).toBe("transparent");
  });
});
