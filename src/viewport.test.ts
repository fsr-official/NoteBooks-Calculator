import { describe, expect, it } from "vitest";
import { screenToWorld, worldToScreen, type Viewport } from "./viewport";

const viewport: Viewport = { xMin: -10, xMax: 10, yMin: -5, yMax: 5 };

describe("viewport transforms", () => {
  it("maps the origin and corners into screen coordinates", () => {
    expect(worldToScreen(0, 0, viewport, 400, 200)).toEqual({ x: 200, y: 100 });
    expect(worldToScreen(-10, 5, viewport, 400, 200)).toEqual({ x: 0, y: 0 });
  });

  it("round-trips screen coordinates to world coordinates", () => {
    const screen = worldToScreen(3.25, -2.5, viewport, 997, 613);
    const world = screenToWorld(screen.x, screen.y, viewport, 997, 613);
    expect(world.x).toBeCloseTo(3.25);
    expect(world.y).toBeCloseTo(-2.5);
  });
});
