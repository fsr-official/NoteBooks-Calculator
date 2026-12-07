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

  it("round-trips logarithmic and symmetric-logarithmic coordinates", () => {
    const logViewport: Viewport = { xMin: 0.1, xMax: 100, yMin: 0.01, yMax: 10 };
    const logScales = { x: "log", y: "log" } as const;
    const logScreen = worldToScreen(10, 1, logViewport, 600, 300, logScales);
    const logWorld = screenToWorld(logScreen.x, logScreen.y, logViewport, 600, 300, logScales);
    expect(logWorld.x).toBeCloseTo(10);
    expect(logWorld.y).toBeCloseTo(1);

    const symlogScales = { x: "symlog", y: "symlog" } as const;
    const symlogScreen = worldToScreen(-9, 3, viewport, 600, 300, symlogScales);
    const symlogWorld = screenToWorld(
      symlogScreen.x,
      symlogScreen.y,
      viewport,
      600,
      300,
      symlogScales,
    );
    expect(symlogWorld.x).toBeCloseTo(-9);
    expect(symlogWorld.y).toBeCloseTo(3);
  });

  it("returns an invalid screen coordinate for non-positive logarithmic values", () => {
    const logViewport: Viewport = { xMin: 0.1, xMax: 10, yMin: 0.1, yMax: 10 };
    const point = worldToScreen(-1, 1, logViewport, 200, 100, { x: "log", y: "linear" });
    expect(Number.isNaN(point.x)).toBe(true);
  });
});
