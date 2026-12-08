import { describe, expect, it } from "vitest";
import {
  buildFillBetweenPlot,
  buildHeatmapPlot,
  buildConfidenceEllipse,
  buildErrorBandPlot,
  buildHistogramPlot,
  buildGroupedBarPlot,
  buildPiePlot,
  buildPcolormeshPlot,
  buildSpectrogramField,
  buildSpectrogramPlot,
  buildTriContourfPlot,
  buildContourfPlot,
  buildQuiverPlot,
  buildStatisticalPlot,
  buildStreamPlot,
  expandStepPoints,
  getHexbinCountRange,
  summarizeSeries,
  polarToCartesian,
  MAX_SPECTROGRAM_SAMPLES,
  MAX_TRIANGULATED_CONTOUR_POINTS,
  SPECTROGRAM_WINDOW_SIZE,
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
  it("builds bars around distinct X positions from a zero baseline", () => {
    const bars = buildStatisticalPlot(
      [{ x: 1, y: 3 }, { x: 3, y: -2 }],
      "BAR",
      10,
    );

    expect(bars).toHaveLength(2);
    expect(bars[0].kind).toBe("polygon");
    expect(bars[1].kind).toBe("polygon");
    if (bars[0].kind !== "polygon" || bars[1].kind !== "polygon") return;
    expect(bars[0].points.map((point) => point.y)).toEqual([0, 0, 3, 3]);
    expect(bars[1].points.map((point) => point.y)).toEqual([0, 0, -2, -2]);
    expect(bars[0].points[0].x).toBeCloseTo(0.2);
    expect(bars[0].points[1].x).toBeCloseTo(1.8);
    expect(bars[1].points[0].x).toBeCloseTo(2.2);
    expect(bars[1].points[1].x).toBeCloseTo(3.8);
  });

  it("rejects duplicate X positions instead of overlapping bars", () => {
    expect(() =>
      buildStatisticalPlot(
        [{ x: 1, y: 2 }, { x: 1, y: 3 }],
        "BAR",
        10,
      )
    ).toThrow("Bar plots require one Y value per distinct X position.");
  });

  it("builds grouped and positive/negative stacked bar series with category labels", () => {
    const series = [
      { points: [{ x: 0, y: 3 }, { x: 1, y: -2 }], style: { color: "#087C87", width: 1 } },
      { points: [{ x: 0, y: 2 }, { x: 1, y: -4 }], style: { color: "#B85B42", width: 1 } },
    ];
    const grouped = buildGroupedBarPlot(series, false, ["North", "South"]);
    const stacked = buildGroupedBarPlot(series, true, ["North", "South"]);

    expect(grouped.filter((primitive) => primitive.kind === "polygon")).toHaveLength(4);
    const stackedBars = stacked.filter((primitive) => primitive.kind === "polygon");
    expect(stackedBars).toHaveLength(4);
    expect(stackedBars[1]).toMatchObject({
      kind: "polygon",
      points: expect.arrayContaining([expect.objectContaining({ y: 3 }), expect.objectContaining({ y: 5 })]),
    });
    expect(stackedBars[3]).toMatchObject({
      kind: "polygon",
      points: expect.arrayContaining([expect.objectContaining({ y: -2 }), expect.objectContaining({ y: -6 })]),
    });
    expect(stacked.some((primitive) => primitive.kind === "text" && primitive.text === "North"))
      .toBe(true);
    expect(() => buildGroupedBarPlot(series, false, ["Only one label"]))
      .toThrow(/match the bar data rows/);
  });

  it("builds pie and donut slices with labels and rejects negative values", () => {
    const values = [{ x: 0, y: 2 }, { x: 1, y: 3 }];
    const pie = buildPiePlot(values, ["A", "B"], false, 20, 12, 180 / 110, {
      color: "#087C87",
      width: 1,
    });
    const donut = buildPiePlot(values, ["A", "B"], true, 20, 12, 180 / 110, {
      color: "#087C87",
      width: 1,
    });

    expect(pie.filter((primitive) => primitive.kind === "polygon")).toHaveLength(2);
    expect(donut.filter((primitive) => primitive.kind === "text")).toHaveLength(2);
    expect(() => buildPiePlot(
      [{ x: 0, y: 1 }, { x: 1, y: -1 }],
      ["A", "B"],
      false,
      20,
      12,
      180 / 110,
      { color: "#087C87", width: 1 },
    )).toThrow(/non-negative/);
  });

  it("fills between curves, splits crossings, and leaves gaps at missing samples", () => {
    const style = { color: "#087C87", width: 1 };
    const crossing = buildFillBetweenPlot([
      { x: 0, y1: 0, y2: 2 },
      { x: 1, y1: 2, y2: 0 },
    ], style);
    expect(crossing).toHaveLength(2);
    expect(crossing.every((primitive) => primitive.kind === "polygon")).toBe(true);
    expect(buildFillBetweenPlot([
      { x: 0, y1: 0, y2: 1 },
      { x: 1, y1: null, y2: 2 },
      { x: 2, y1: 2, y2: 3 },
    ], style)).toHaveLength(0);
    expect(() => buildFillBetweenPlot([
      { x: 1, y1: 0, y2: 1 },
      { x: 0, y1: 0, y2: 1 },
    ], style)).toThrow(/strictly increasing/);
  });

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

  it("uses common bins for weighted, cumulative, normalized, and multiple histograms", () => {
    const datasets = [
      { values: [0, 1, 2], weights: [1, 2, 1], style: { color: "#087C87", width: 1 } },
      { values: [2, 3], weights: [3, 1], style: { color: "#B85B42", width: 1 } },
    ];
    const overlaid = buildHistogramPlot(datasets);
    const firstBins = new Map(overlaid
      .filter((primitive) =>
        primitive.kind === "polygon" && primitive.id.startsWith("histogram-0-")
      )
      .map((primitive) => [
        primitive.id.replace("histogram-0-", ""),
        primitive,
      ]));
    const sharedBin = [...firstBins.entries()].find(([id]) =>
      overlaid.some((primitive) =>
        primitive.kind === "polygon" && primitive.id === `histogram-1-${id}`
      )
    );
    const matchingFirstBin = sharedBin?.[1];
    const matchingSecondBin = sharedBin
      ? overlaid.find((primitive) =>
        primitive.kind === "polygon" && primitive.id === `histogram-1-${sharedBin[0]}`
      )
      : undefined;
    expect(matchingFirstBin?.kind).toBe("polygon");
    expect(matchingSecondBin?.kind).toBe("polygon");
    if (matchingFirstBin?.kind === "polygon" && matchingSecondBin?.kind === "polygon") {
      expect(matchingFirstBin.points[0].x).toBe(matchingSecondBin.points[0].x);
    }

    const cumulative = buildHistogramPlot([datasets[0]], 0, {
      cumulative: true,
      density: true,
    });
    expect(cumulative[0]).toMatchObject({ kind: "line", id: "histogram-cumulative" });
    if (cumulative[0].kind === "line") {
      expect(cumulative[0].points.at(-1)?.y).toBeCloseTo(1);
    }
    expect(() => buildHistogramPlot([{
      values: [1, 2],
      weights: [0, 0],
      style: { color: "#087C87", width: 1 },
    }])).toThrow(/positive finite sum/);
    expect(() => buildHistogramPlot([{
      values: [1, 2],
      weights: [1, -1],
      style: { color: "#087C87", width: 1 },
    }])).toThrow(/non-negative/);
  });

  it("builds ordered error bands and bounded bivariate confidence ellipses", () => {
    const style = { color: "#087C87", width: 1 };
    const band = buildErrorBandPlot(
      [{ x: 2, y: 5 }, { x: 0, y: 1 }, { x: 1, y: 3 }],
      [1, 0.5, 0.75],
      style,
    );
    expect(band).toHaveLength(2);
    expect(band.every((primitive) => primitive.kind === "polygon")).toBe(true);
    expect(() => buildErrorBandPlot(
      [{ x: 0, y: 1 }, { x: 1, y: 2 }],
      [0.5, -0.5],
      style,
    )).toThrow(/non-negative/);

    const cloud = [
      { x: -2, y: -1 },
      { x: -1, y: -2 },
      { x: 1, y: 2 },
      { x: 2, y: 1 },
    ];
    const ellipse90 = buildConfidenceEllipse(cloud, 0.9, style);
    const ellipse99 = buildConfidenceEllipse(cloud, 0.99, style);
    expect(ellipse90[0]).toMatchObject({ kind: "polygon", id: "confidence-ellipse" });
    if (ellipse90[0].kind === "polygon" && ellipse99[0].kind === "polygon") {
      const span = (points: SeriesPoint[]) =>
        Math.max(...points.map((point) => point.x)) -
        Math.min(...points.map((point) => point.x));
      expect(span(ellipse99[0].points)).toBeGreaterThan(span(ellipse90[0].points));
    }
    expect(() => buildConfidenceEllipse(
      [{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 1 }],
      0.95,
      style,
    )).toThrow(/variation across both/);
  });

  it("summarizes bounded Y data and paired Pearson correlation", () => {
    expect(summarizeSeries([
      { x: 1, y: 2 },
      { x: 2, y: 4 },
      { x: 3, y: 6 },
    ])).toMatchObject({
      count: 3,
      mean: 4,
      standardDeviation: Math.sqrt(8 / 3),
      minimum: 2,
      maximum: 6,
      correlation: 1,
    });
    expect(summarizeSeries([{ x: 1, y: 2 }, { x: 1, y: 3 }]).correlation)
      .toBeUndefined();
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

  it("builds center-based heatmap cells and vertex-based pcolormesh quads", () => {
    const samples = [
      { x: 0, y: 0, value: 0 },
      { x: 2, y: 0, value: 1 },
      { x: 0, y: 3, value: 2 },
      { x: 2, y: 3, value: 3 },
    ];
    const heatmap = buildHeatmapPlot(samples, { color: "#087C87", width: 1 });
    const mesh = buildPcolormeshPlot(samples, { color: "#087C87", width: 1 });

    expect(heatmap).toHaveLength(4);
    expect(heatmap[0]).toMatchObject({
      kind: "polygon",
      points: [
        { x: -1, y: -1.5 },
        { x: 1, y: -1.5 },
        { x: 1, y: 1.5 },
        { x: -1, y: 1.5 },
      ],
    });
    expect(mesh).toHaveLength(1);
    expect(mesh[0]).toMatchObject({
      kind: "polygon",
      points: [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 3 },
        { x: 0, y: 3 },
      ],
    });
    expect(() => buildPcolormeshPlot(samples.slice(1), { color: "#087C87", width: 1 }))
      .toThrow(/rectangular grid/);
  });

  it("triangulates scattered scalar samples and rejects degenerate or oversized inputs", () => {
    const samples = [
      { x: 0, y: 0, value: 0 },
      { x: 2, y: 0, value: 2 },
      { x: 0, y: 2, value: 2 },
      { x: 0.6, y: 0.8, value: 1.4 },
    ];
    const polygons = buildTriContourfPlot(samples, { color: "#087C87", width: 1 });
    expect(polygons.length).toBeGreaterThan(0);
    expect(polygons.every((item) => item.kind === "polygon")).toBe(true);
    expect(() => buildTriContourfPlot(
      [samples[0], samples[1], { x: 1, y: 0, value: 1 }],
      { color: "#087C87", width: 1 },
    )).toThrow(/non-collinear/);
    expect(() => buildTriContourfPlot(
      [...samples, { ...samples[0] }],
      { color: "#087C87", width: 1 },
    )).toThrow(/distinct X\/Y/);
    expect(() => buildTriContourfPlot(
      Array.from({ length: MAX_TRIANGULATED_CONTOUR_POINTS + 1 }, (_, index) => ({
        x: index,
        y: index % 2,
        value: index,
      })),
      { color: "#087C87", width: 1 },
    )).toThrow(/between 3 and/);
  });

  it("calculates a bounded Hann-window spectrogram with frequency and time coordinates", () => {
    const samples = Array.from({ length: 512 }, (_, index) => ({
      x: index / 128,
      y: Math.sin(2 * Math.PI * 8 * index / 128),
    }));
    const field = buildSpectrogramField(samples);
    const frameCount = Math.floor((samples.length - SPECTROGRAM_WINDOW_SIZE) /
      (SPECTROGRAM_WINDOW_SIZE / 2)) + 1;
    expect(field).toHaveLength(frameCount * (SPECTROGRAM_WINDOW_SIZE / 2 + 1));
    expect(buildSpectrogramPlot(field, { color: "#087C87", width: 1 })).toHaveLength(
      field.length,
    );
    const firstFrame = field.slice(0, SPECTROGRAM_WINDOW_SIZE / 2 + 1);
    expect(firstFrame.reduce((peak, sample) => sample.value > peak.value ? sample : peak))
      .toMatchObject({ y: 8 });
    expect(() => buildSpectrogramField(samples.map((sample, index) => ({
      ...sample,
      x: index >= 200 ? sample.x + 0.01 : sample.x,
    })))).toThrow(/evenly spaced/);
    expect(() => buildSpectrogramField(samples.slice(0, 100))).toThrow(/between 192 and/);
    expect(() => buildSpectrogramField(
      Array.from({ length: MAX_SPECTROGRAM_SAMPLES + 1 }, (_, index) => ({
        x: index,
        y: 0,
      })),
    )).toThrow(/between 192 and/);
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
