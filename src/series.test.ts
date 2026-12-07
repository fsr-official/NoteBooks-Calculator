import { describe, expect, it } from "vitest";
import {
  buildContourfPlot,
  buildQuiverPlot,
  buildStatisticalPlot,
  buildStreamPlot,
  expandStepPoints,
  getHexbinCountRange,
  polarToCartesian,
  ternaryToCartesian,
  type SeriesPoint,
} from "./series";

const points: SeriesPoint[] = [
  { x: 1, y: 2 },
  { x: 3, y: 5 },
];

describe("step-series geometry", () => {
  it("places pre steps at each sample x-coordinate", () => {
    expect(expandStepPoints(points, "PRE")).toEqual([
      { x: 1, y: 2 },
      { x: 1, y: 5 },
      { x: 3, y: 5 },
    ]);
  });

  it("places post and mid steps at the requested interval positions", () => {
    expect(expandStepPoints(points, "POST")).toEqual([
      { x: 1, y: 2 },
      { x: 3, y: 2 },
      { x: 3, y: 5 },
    ]);
    expect(expandStepPoints(points, "MID")).toEqual([
      { x: 1, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 5 },
      { x: 3, y: 5 },
    ]);
  });

  it("preserves empty and single-point series", () => {
    expect(expandStepPoints([])).toEqual([]);
    expect(expandStepPoints(points.slice(0, 1))).toEqual(points.slice(0, 1));
  });
});

describe("statistical plot geometry", () => {
  it("bins the selected Y values into bounded histogram bars", () => {
    const primitives = buildStatisticalPlot(
      [1, 2, 2, 3, 5, 8].map((y) => ({ x: y, y })),
      "HISTOGRAM",
      10,
    );
    const bars = primitives.filter((primitive) => primitive.kind === "polygon");

    expect(bars.length).toBeGreaterThan(0);
    expect(bars.length).toBeLessThanOrEqual(80);
    expect(
      bars.reduce((total, bar) => {
        if (bar.kind !== "polygon") return total;
        return total + Math.max(...bar.points.map((point) => point.y));
      }, 0),
    ).toBeGreaterThanOrEqual(6);
  });

  it("builds a Tukey box plot and marks values outside the whiskers", () => {
    const primitives = buildStatisticalPlot(
      [1, 2, 3, 4, 5, 20].map((y, x) => ({ x, y })),
      "BOX",
      12,
    );
    const box = primitives.find(
      (primitive) => primitive.kind === "polygon" && primitive.id === "box-iqr",
    );
    const outliers = primitives.filter((primitive) => primitive.kind === "marker");

    expect(box?.kind).toBe("polygon");
    if (box?.kind === "polygon") {
      expect(Math.min(...box.points.map((point) => point.y))).toBeCloseTo(2.25);
      expect(Math.max(...box.points.map((point) => point.y))).toBeCloseTo(4.75);
    }
    expect(outliers).toHaveLength(1);
    expect(outliers[0]).toMatchObject({ kind: "marker", point: { y: 20 } });
  });

  it("builds a bounded density violin with quartile and median marks", () => {
    const primitives = buildStatisticalPlot(
      [1, 2, 2, 3, 5, 8].map((y, x) => ({ x, y })),
      "VIOLIN",
      10,
    );

    expect(primitives).toHaveLength(3);
    expect(primitives[0]).toMatchObject({ kind: "polygon", id: "violin-density" });
    expect(primitives[1]).toMatchObject({ kind: "line", id: "violin-median" });
    expect(primitives[2]).toMatchObject({ kind: "line", id: "violin-quartiles" });
  });

  it("bins X/Y samples into colored hexagons and reports density limits", () => {
    const points = [
      ...Array.from({ length: 25 }, () => ({ x: 0, y: 0 })),
      { x: 10, y: 10 },
    ];
    const primitives = buildStatisticalPlot(points, "HEXBIN", 10);

    expect(primitives).toHaveLength(2);
    expect(primitives.every(
      (primitive) => primitive.kind === "polygon" && primitive.points.length === 6,
    )).toBe(true);
    expect(getHexbinCountRange(points)).toEqual({ min: 1, max: 25 });
  });

  it("builds filled contour bands from a complete scalar grid", () => {
    const samples = [
      { x: 0, y: 0, value: 0 },
      { x: 1, y: 0, value: 1 },
      { x: 0, y: 1, value: 1 },
      { x: 1, y: 1, value: 2 },
    ];
    const polygons = buildContourfPlot(samples, { color: "#087C87", width: 1 });
    expect(polygons.length).toBeGreaterThan(0);
    expect(polygons.every((primitive) => primitive.kind === "polygon")).toBe(true);
    expect(() => buildContourfPlot(
      [...samples.slice(0, 3), { x: 0, y: 0, value: 3 }],
      { color: "#087C87", width: 1 },
    ))
      .toThrow(/exactly once/);
  });

  it("builds bounded quiver arrows and streamlines on structured vector grids", () => {
    const samples = Array.from({ length: 9 }, (_, index) => ({
      x: index % 3,
      y: Math.floor(index / 3),
      u: 1,
      v: 0.25,
    }));
    const style = { color: "#087C87", width: 1 };

    expect(buildQuiverPlot(samples, style).some((primitive) => primitive.kind === "polygon"))
      .toBe(true);
    expect(buildStreamPlot(samples, style).some((primitive) => primitive.kind === "line"))
      .toBe(true);
    expect(() => buildQuiverPlot(samples.slice(1), style)).toThrow(/exactly once/);
  });
});

describe("coordinate-specific plot transforms", () => {
  it("maps polar angle and radius to Cartesian coordinates and rejects negative radii", () => {
    expect(polarToCartesian(Math.PI / 2, 2).x).toBeCloseTo(0);
    expect(polarToCartesian(Math.PI / 2, 2).y).toBeCloseTo(2);
    expect(() => polarToCartesian(0, -1)).toThrow(/non-negative/);
  });

  it("normalizes ternary components into an equilateral triangle", () => {
    expect(ternaryToCartesian(1, 0, 0)).toEqual({ x: 0, y: 0 });
    expect(ternaryToCartesian(0, 1, 0)).toEqual({ x: 1, y: 0 });
    expect(ternaryToCartesian(0, 0, 1).x).toBeCloseTo(0.5);
    expect(ternaryToCartesian(0, 0, 1).y).toBeCloseTo(Math.sqrt(3) / 2);
    expect(ternaryToCartesian(1, 1, 1).y).toBeCloseTo(Math.sqrt(3) / 6);
    expect(() => ternaryToCartesian(0, 0, 0)).toThrow(/positive finite sum/);
    expect(() => ternaryToCartesian(-1, 2, 3)).toThrow(/non-negative/);
  });
});
