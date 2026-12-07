import type { FigurePrimitive, FigureStyle } from "./figure";
import { getColorMapColor, type ColorMapName } from "./color-maps";

export type SeriesPoint = { x: number; y: number };
export type ScalarFieldSample = { x: number; y: number; value: number };
export type VectorFieldSample = { x: number; y: number; u: number; v: number };
export type StepWhere = "PRE" | "POST" | "MID";
export type StatisticalPlotType = "HISTOGRAM" | "BOX" | "VIOLIN" | "HEXBIN";

export const MAX_STATISTICAL_SAMPLES = 100_000;
const MAX_HISTOGRAM_BINS = 80;
const MAX_BOX_OUTLIERS = 10_000;
const VIOLIN_SAMPLES = 48;
const HEXBIN_COLUMNS = 24;
const HEXBIN_ROWS = 16;
const MAX_FIELD_AXIS_POINTS = 24;
const CONTOUR_BANDS = 8;
const MAX_STREAM_SEEDS = 64;
const MAX_STREAM_STEPS = 256;

export function polarToCartesian(angleRadians: number, radius: number): SeriesPoint {
  if (!Number.isFinite(angleRadians) || !Number.isFinite(radius) || radius < 0) {
    throw new Error("Polar angles must be finite and radii must be finite and non-negative.");
  }
  return {
    x: radius * Math.cos(angleRadians),
    y: radius * Math.sin(angleRadians),
  };
}

export function ternaryToCartesian(a: number, b: number, c: number): SeriesPoint {
  if (
    ![a, b, c].every(Number.isFinite) ||
    a < 0 ||
    b < 0 ||
    c < 0
  ) {
    throw new Error("Ternary components must be finite and non-negative.");
  }
  const total = a + b + c;
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error("Ternary components must have a positive finite sum.");
  }
  return {
    x: (b + c * 0.5) / total,
    y: (Math.sqrt(3) / 2 * c) / total,
  };
}

type Hexbin = { x: number; y: number; count: number };
type HexbinResult = { bins: Hexbin[]; xStep: number; yStep: number };
type StructuredGrid<T extends SeriesPoint> = {
  xValues: number[];
  yValues: number[];
  cells: Map<string, T>;
  xStep: number;
  yStep: number;
};

function structuredGrid<T extends SeriesPoint>(
  samples: readonly T[],
  label: string,
): StructuredGrid<T> {
  if (samples.length < 4) {
    throw new Error(`${label} requires at least a 2×2 rectangular grid.`);
  }
  const xValues = [...new Set(samples.map((sample) => sample.x))].sort((a, b) => a - b);
  const yValues = [...new Set(samples.map((sample) => sample.y))].sort((a, b) => a - b);
  if (
    xValues.length < 2 ||
    yValues.length < 2 ||
    xValues.length > MAX_FIELD_AXIS_POINTS ||
    yValues.length > MAX_FIELD_AXIS_POINTS
  ) {
    throw new Error(
      `${label} grids must have between 2 and ${MAX_FIELD_AXIS_POINTS} points on each axis.`,
    );
  }
  if (xValues.length * yValues.length !== samples.length) {
    throw new Error(`${label} requires each X/Y grid coordinate exactly once.`);
  }
  const xIndices = new Map(xValues.map((value, index) => [value, index]));
  const yIndices = new Map(yValues.map((value, index) => [value, index]));
  const cells = new Map<string, T>();
  for (const sample of samples) {
    const xIndex = xIndices.get(sample.x);
    const yIndex = yIndices.get(sample.y);
    if (xIndex === undefined || yIndex === undefined) {
      throw new Error(`${label} has an invalid grid coordinate.`);
    }
    const key = `${xIndex}:${yIndex}`;
    if (cells.has(key)) {
      throw new Error(`${label} requires each X/Y grid coordinate exactly once.`);
    }
    cells.set(key, sample);
  }
  const xStep = Math.min(...xValues.slice(1).map((value, index) => value - xValues[index]));
  const yStep = Math.min(...yValues.slice(1).map((value, index) => value - yValues[index]));
  if (!Number.isFinite(xStep) || xStep <= 0 || !Number.isFinite(yStep) || yStep <= 0) {
    throw new Error(`${label} grid spacing must be finite and increasing.`);
  }
  return { xValues, yValues, cells, xStep, yStep };
}

function gridKey(xIndex: number, yIndex: number): string {
  return `${xIndex}:${yIndex}`;
}

export function getScalarFieldRange(samples: readonly ScalarFieldSample[]): {
  min: number;
  max: number;
} {
  if (samples.length === 0) return { min: 0, max: 0 };
  let min = samples[0].value;
  let max = min;
  for (const sample of samples) {
    if (!Number.isFinite(sample.value)) {
      throw new Error("Contour values must be finite.");
    }
    min = Math.min(min, sample.value);
    max = Math.max(max, sample.value);
  }
  if (!Number.isFinite(max - min)) {
    throw new Error("Contour value range is too large to represent.");
  }
  return { min, max };
}

type ScalarVertex = { x: number; y: number; value: number };

function clipScalarPolygon(
  vertices: readonly ScalarVertex[],
  threshold: number,
  keepAbove: boolean,
): ScalarVertex[] {
  const output: ScalarVertex[] = [];
  for (let index = 0; index < vertices.length; index += 1) {
    const current = vertices[index];
    const previous = vertices[(index + vertices.length - 1) % vertices.length];
    const currentInside = keepAbove
      ? current.value >= threshold
      : current.value <= threshold;
    const previousInside = keepAbove
      ? previous.value >= threshold
      : previous.value <= threshold;
    if (currentInside !== previousInside) {
      const ratio = (threshold - previous.value) / (current.value - previous.value);
      output.push({
        x: previous.x + (current.x - previous.x) * ratio,
        y: previous.y + (current.y - previous.y) * ratio,
        value: threshold,
      });
    }
    if (currentInside) output.push(current);
  }
  return output;
}

export function buildContourfPlot(
  samples: readonly ScalarFieldSample[],
  style: FigureStyle,
  colorMap: ColorMapName = "viridis",
): FigurePrimitive[] {
  const grid = structuredGrid(samples, "Filled contours");
  const { min, max } = getScalarFieldRange(samples);
  const range = max - min;
  const bandCount = range === 0 ? 1 : CONTOUR_BANDS;
  const bands = Array.from({ length: bandCount }, (_, band) => ({
    lower: range === 0 ? min : min + range * band / bandCount,
    upper: range === 0 ? max : min + range * (band + 1) / bandCount,
    color: getColorMapColor(colorMap, (band + 0.5) / bandCount),
  }));
  const primitives: FigurePrimitive[] = [];
  for (let xIndex = 0; xIndex < grid.xValues.length - 1; xIndex += 1) {
    for (let yIndex = 0; yIndex < grid.yValues.length - 1; yIndex += 1) {
      const lowerLeft = grid.cells.get(gridKey(xIndex, yIndex));
      const lowerRight = grid.cells.get(gridKey(xIndex + 1, yIndex));
      const upperLeft = grid.cells.get(gridKey(xIndex, yIndex + 1));
      const upperRight = grid.cells.get(gridKey(xIndex + 1, yIndex + 1));
      if (!lowerLeft || !lowerRight || !upperLeft || !upperRight) {
        throw new Error("Filled contours require a complete rectangular grid.");
      }
      const triangles: ScalarVertex[][] = [
        [
          { ...lowerLeft, value: lowerLeft.value },
          { ...lowerRight, value: lowerRight.value },
          { ...upperRight, value: upperRight.value },
        ],
        [
          { ...lowerLeft, value: lowerLeft.value },
          { ...upperRight, value: upperRight.value },
          { ...upperLeft, value: upperLeft.value },
        ],
      ];
      for (const triangle of triangles) {
        const triangleMinimum = Math.min(...triangle.map((vertex) => vertex.value));
        const triangleMaximum = Math.max(...triangle.map((vertex) => vertex.value));
        for (const [bandIndex, band] of bands.entries()) {
          if (triangleMaximum < band.lower || triangleMinimum > band.upper) continue;
          const clipped = clipScalarPolygon(
            clipScalarPolygon(triangle, band.lower, true),
            band.upper,
            false,
          );
          if (clipped.length < 3) continue;
          primitives.push(polygon(
            `contour-${xIndex}-${yIndex}-${primitives.length}`,
            clipped.map(({ x, y }) => ({ x, y })),
            { ...style, color: band.color },
            0.92,
          ));
        }
      }
    }
  }
  return primitives;
}

function vectorAt(
  grid: StructuredGrid<VectorFieldSample>,
  x: number,
  y: number,
): { u: number; v: number } | undefined {
  const { xValues, yValues, cells } = grid;
  if (
    x < xValues[0] ||
    x > xValues[xValues.length - 1] ||
    y < yValues[0] ||
    y > yValues[yValues.length - 1]
  ) {
    return undefined;
  }
  const xIndex = x >= xValues[xValues.length - 1]
    ? xValues.length - 2
    : Math.max(0, xValues.findIndex((value, index) =>
      index < xValues.length - 1 && x <= xValues[index + 1]));
  const yIndex = y >= yValues[yValues.length - 1]
    ? yValues.length - 2
    : Math.max(0, yValues.findIndex((value, index) =>
      index < yValues.length - 1 && y <= yValues[index + 1]));
  const x0 = xValues[xIndex];
  const x1 = xValues[xIndex + 1];
  const y0 = yValues[yIndex];
  const y1 = yValues[yIndex + 1];
  const lowerLeft = cells.get(gridKey(xIndex, yIndex));
  const lowerRight = cells.get(gridKey(xIndex + 1, yIndex));
  const upperLeft = cells.get(gridKey(xIndex, yIndex + 1));
  const upperRight = cells.get(gridKey(xIndex + 1, yIndex + 1));
  if (!lowerLeft || !lowerRight || !upperLeft || !upperRight) return undefined;
  const tx = (x - x0) / (x1 - x0);
  const ty = (y - y0) / (y1 - y0);
  const interpolate = (key: "u" | "v") =>
    (lowerLeft[key] * (1 - tx) + lowerRight[key] * tx) * (1 - ty) +
    (upperLeft[key] * (1 - tx) + upperRight[key] * tx) * ty;
  return { u: interpolate("u"), v: interpolate("v") };
}

export function buildQuiverPlot(
  samples: readonly VectorFieldSample[],
  style: FigureStyle,
): FigurePrimitive[] {
  const grid = structuredGrid(samples, "Quiver");
  let maximumMagnitude = 0;
  for (const sample of samples) {
    if (!Number.isFinite(sample.u) || !Number.isFinite(sample.v)) {
      throw new Error("Quiver vectors must be finite.");
    }
    maximumMagnitude = Math.max(maximumMagnitude, Math.hypot(sample.u, sample.v));
  }
  if (maximumMagnitude === 0) {
    return samples.map((sample, index) => ({
      kind: "marker",
      id: `quiver-zero-${index}`,
      point: { x: sample.x, y: sample.y },
      style,
      shape: "OPEN",
      size: 4,
    }));
  }
  const scale = Math.min(grid.xStep, grid.yStep) * 0.38 / maximumMagnitude;
  return samples.flatMap((sample, index) => {
    const dx = sample.u * scale;
    const dy = sample.v * scale;
    const magnitude = Math.hypot(dx, dy);
    if (magnitude === 0) return [];
    const tip = { x: sample.x + dx, y: sample.y + dy };
    const headLength = magnitude * 0.24;
    const headWidth = magnitude * 0.13;
    const unitX = dx / magnitude;
    const unitY = dy / magnitude;
    const base = {
      x: tip.x - unitX * headLength,
      y: tip.y - unitY * headLength,
    };
    return [
      line(`quiver-line-${index}`, [{ x: sample.x, y: sample.y }, tip], style),
      polygon(`quiver-head-${index}`, [
        tip,
        { x: base.x - unitY * headWidth, y: base.y + unitX * headWidth },
        { x: base.x + unitY * headWidth, y: base.y - unitX * headWidth },
      ], style, 1),
    ];
  });
}

export function buildStreamPlot(
  samples: readonly VectorFieldSample[],
  style: FigureStyle,
): FigurePrimitive[] {
  const grid = structuredGrid(samples, "Stream plots");
  let maximumMagnitude = 0;
  for (const sample of samples) {
    if (!Number.isFinite(sample.u) || !Number.isFinite(sample.v)) {
      throw new Error("Stream vectors must be finite.");
    }
    maximumMagnitude = Math.max(maximumMagnitude, Math.hypot(sample.u, sample.v));
  }
  if (maximumMagnitude === 0) return [];
  const stride = Math.max(
    1,
    Math.ceil(Math.max(grid.xValues.length, grid.yValues.length) / Math.sqrt(MAX_STREAM_SEEDS)),
  );
  const step = Math.min(grid.xStep, grid.yStep) * 0.3;
  const lines: FigurePrimitive[] = [];
  const integrate = (start: SeriesPoint, direction: 1 | -1): SeriesPoint[] => {
    const path = [start];
    let current = start;
    for (let iteration = 0; iteration < MAX_STREAM_STEPS; iteration += 1) {
      const vector = vectorAt(grid, current.x, current.y);
      if (!vector) break;
      const magnitude = Math.hypot(vector.u, vector.v);
      if (magnitude < 1e-12) break;
      const midpoint = {
        x: current.x + direction * vector.u / magnitude * step * 0.5,
        y: current.y + direction * vector.v / magnitude * step * 0.5,
      };
      const middleVector = vectorAt(grid, midpoint.x, midpoint.y);
      if (!middleVector) break;
      const middleMagnitude = Math.hypot(middleVector.u, middleVector.v);
      if (middleMagnitude < 1e-12) break;
      current = {
        x: current.x + direction * middleVector.u / middleMagnitude * step,
        y: current.y + direction * middleVector.v / middleMagnitude * step,
      };
      if (!vectorAt(grid, current.x, current.y)) break;
      path.push(current);
    }
    return path;
  };
  let seedIndex = 0;
  for (let xIndex = 0; xIndex < grid.xValues.length; xIndex += stride) {
    for (let yIndex = 0; yIndex < grid.yValues.length; yIndex += stride) {
      const seed = { x: grid.xValues[xIndex], y: grid.yValues[yIndex] };
      const backward = integrate(seed, -1).reverse();
      const forward = integrate(seed, 1);
      const points = [...backward.slice(0, -1), ...forward];
      if (points.length > 1) {
        lines.push(line(`stream-${seedIndex}`, points, style));
        seedIndex += 1;
      }
    }
  }
  return lines;
}

function hexbinCounts(points: readonly SeriesPoint[]): HexbinResult {
  if (points.length === 0) return { bins: [], xStep: 0, yStep: 0 };
  let xMinimum = points[0].x;
  let xMaximum = xMinimum;
  let yMinimum = points[0].y;
  let yMaximum = yMinimum;
  for (const point of points) {
    xMinimum = Math.min(xMinimum, point.x);
    xMaximum = Math.max(xMaximum, point.x);
    yMinimum = Math.min(yMinimum, point.y);
    yMaximum = Math.max(yMaximum, point.y);
  }
  const xSpan = xMaximum - xMinimum;
  const ySpan = yMaximum - yMinimum;
  if (!Number.isFinite(xSpan) || !Number.isFinite(ySpan)) {
    throw new Error("Hexbin data ranges are too large to represent.");
  }
  const xPadding = xSpan === 0 ? Math.max(Math.abs(xMinimum) * 1e-6, 1e-6) : 0;
  const yPadding = ySpan === 0 ? Math.max(Math.abs(yMinimum) * 1e-6, 1e-6) : 0;
  const xLower = xMinimum - xPadding;
  const xUpper = xMaximum + xPadding;
  const yLower = yMinimum - yPadding;
  const yUpper = yMaximum + yPadding;
  const xStep = (xUpper - xLower) / HEXBIN_COLUMNS;
  const yStep = (yUpper - yLower) / HEXBIN_ROWS;
  if (!Number.isFinite(xStep) || xStep <= 0 || !Number.isFinite(yStep) || yStep <= 0) {
    throw new Error("Hexbin cell sizes cannot be represented for these values.");
  }
  const counts = new Map<string, Hexbin>();
  for (const point of points) {
    const column = Math.min(
      HEXBIN_COLUMNS - 1,
      Math.floor((point.x - xLower) / xStep),
    );
    const row = Math.min(HEXBIN_ROWS - 1, Math.floor((point.y - yLower) / yStep));
    const key = `${column}:${row}`;
    const bin = counts.get(key);
    if (bin) bin.count += 1;
    else {
      counts.set(key, {
        x: xLower + (column + 0.5) * xStep,
        y: yLower + (row + 0.5) * yStep,
        count: 1,
      });
    }
  }
  return { bins: [...counts.values()], xStep, yStep };
}

export function getHexbinCountRange(points: readonly SeriesPoint[]): {
  min: number;
  max: number;
} {
  const { bins } = hexbinCounts(points);
  if (bins.length === 0) return { min: 0, max: 0 };
  return {
    min: Math.min(...bins.map((bin) => bin.count)),
    max: Math.max(...bins.map((bin) => bin.count)),
  };
}

function quantile(sorted: readonly number[], probability: number): number {
  const index = (sorted.length - 1) * probability;
  const lowerIndex = Math.floor(index);
  const fraction = index - lowerIndex;
  const lower = sorted[lowerIndex];
  const upper = sorted[Math.min(lowerIndex + 1, sorted.length - 1)];
  return lower + (upper - lower) * fraction;
}

function line(
  id: string,
  points: Array<{ x: number; y: number }>,
  style: FigureStyle,
): FigurePrimitive {
  return { kind: "line", id, points, style };
}

function polygon(
  id: string,
  points: Array<{ x: number; y: number }>,
  style: FigureStyle,
  fillOpacity: number,
): FigurePrimitive {
  return { kind: "polygon", id, points, style, fillOpacity };
}

function buildHistogram(
  values: readonly number[],
  baseline: number,
  style: FigureStyle,
): FigurePrimitive[] {
  const minimum = values[0];
  const maximum = values[values.length - 1];
  const span = maximum - minimum;
  if (!Number.isFinite(span)) {
    throw new Error("Histogram values have a range too large to represent.");
  }
  const binCount = Math.min(
    MAX_HISTOGRAM_BINS,
    Math.max(1, Math.ceil(Math.log2(values.length) + 1)),
  );
  const padding = span === 0
    ? Math.max(Math.abs(minimum) * 1e-6, 1e-6)
    : 0;
  const lower = minimum - padding;
  const upper = maximum + padding;
  const binWidth = (upper - lower) / binCount;
  if (!Number.isFinite(binWidth) || binWidth <= 0) {
    throw new Error("Histogram bin widths cannot be represented for these values.");
  }
  const counts = Array.from({ length: binCount }, () => 0);
  for (const value of values) {
    const index = Math.min(binCount - 1, Math.floor((value - lower) / binWidth));
    counts[index] += 1;
  }
  return counts.flatMap((count, index) => {
    if (count === 0) return [];
    const x0 = lower + index * binWidth;
    const x1 = x0 + binWidth;
    return [polygon(
      `histogram-bin-${index}`,
      [
        { x: x0, y: baseline },
        { x: x1, y: baseline },
        { x: x1, y: baseline + count },
        { x: x0, y: baseline + count },
      ],
      style,
      0.24,
    )];
  });
}

function buildBoxPlot(
  points: readonly SeriesPoint[],
  values: readonly number[],
  xSpan: number,
  style: FigureStyle,
): FigurePrimitive[] {
  const q1 = quantile(values, 0.25);
  const median = quantile(values, 0.5);
  const q3 = quantile(values, 0.75);
  const spread = q3 - q1;
  const lowFence = q1 - 1.5 * spread;
  const highFence = q3 + 1.5 * spread;
  const low = values.find((value) => value >= lowFence) ?? values[0];
  const high = [...values].reverse().find((value) => value <= highFence) ??
    values[values.length - 1];
  const center = quantile(points.map((point) => point.x).sort((a, b) => a - b), 0.5);
  const halfWidth = Math.max(Math.abs(xSpan) * 0.018, Math.abs(center) * 1e-6, 1e-6);
  const capWidth = halfWidth * 0.55;
  const left = center - halfWidth;
  const right = center + halfWidth;
  const primitives: FigurePrimitive[] = [
    polygon(
      "box-iqr",
      [
        { x: left, y: q1 },
        { x: right, y: q1 },
        { x: right, y: q3 },
        { x: left, y: q3 },
      ],
      style,
      0.2,
    ),
    line("box-median", [{ x: left, y: median }, { x: right, y: median }], style),
    line("box-whiskers", [
      { x: center, y: low },
      { x: center, y: q1 },
      { x: center, y: q3 },
      { x: center, y: high },
    ], style),
    line("box-caps", [
      { x: center - capWidth, y: low },
      { x: center + capWidth, y: low },
      { x: center, y: low },
      { x: center, y: high },
      { x: center - capWidth, y: high },
      { x: center + capWidth, y: high },
    ], style),
  ];
  values.forEach((value, index) => {
    if (value < low || value > high) {
      if (primitives.length - 4 >= MAX_BOX_OUTLIERS) {
        throw new Error(`Box plots are limited to ${MAX_BOX_OUTLIERS} outlier markers.`);
      }
      primitives.push({
        kind: "marker",
        id: `box-outlier-${index}`,
        point: { x: center, y: value },
        style,
        shape: "OPEN",
        size: 6,
      });
    }
  });
  return primitives;
}

function buildViolin(
  points: readonly SeriesPoint[],
  values: readonly number[],
  xSpan: number,
  style: FigureStyle,
): FigurePrimitive[] {
  const minimum = values[0];
  const maximum = values[values.length - 1];
  const q1 = quantile(values, 0.25);
  const median = quantile(values, 0.5);
  const q3 = quantile(values, 0.75);
  const robustSpread = Math.max(q3 - q1, maximum - minimum, Math.abs(median) * 1e-6, 1e-6);
  const bandwidth = robustSpread * 0.9 * values.length ** -0.2;
  const center = quantile(points.map((point) => point.x).sort((a, b) => a - b), 0.5);
  const halfWidth = Math.max(Math.abs(xSpan) * 0.045, Math.abs(center) * 1e-6, 1e-6);
  const sampleMinimum = minimum - 3 * bandwidth;
  const sampleMaximum = maximum + 3 * bandwidth;
  const density: Array<{ y: number; value: number }> = [];
  for (let index = 0; index < VIOLIN_SAMPLES; index += 1) {
    const y = sampleMinimum + ((sampleMaximum - sampleMinimum) * index) / (VIOLIN_SAMPLES - 1);
    let value = 0;
    for (const sample of values) {
      const distance = (y - sample) / bandwidth;
      value += Math.exp(-0.5 * distance * distance);
    }
    density.push({ y, value });
  }
  const maximumDensity = Math.max(...density.map((sample) => sample.value));
  if (!Number.isFinite(maximumDensity) || maximumDensity <= 0) {
    throw new Error("Violin density could not be calculated for these values.");
  }
  const outline = [
    ...density.map(({ y, value }) => ({
      x: center - (value / maximumDensity) * halfWidth,
      y,
    })),
    ...density.reverse().map(({ y, value }) => ({
      x: center + (value / maximumDensity) * halfWidth,
      y,
    })),
  ];
  return [
    polygon("violin-density", outline, style, 0.22),
    line("violin-median", [
      { x: center - halfWidth * 0.45, y: median },
      { x: center + halfWidth * 0.45, y: median },
    ], style),
    line("violin-quartiles", [
      { x: center, y: q1 },
      { x: center, y: q3 },
    ], style),
  ];
}

function buildHexbin(
  points: readonly SeriesPoint[],
  style: FigureStyle,
  colorMap: ColorMapName,
): FigurePrimitive[] {
  const { bins, xStep, yStep } = hexbinCounts(points);
  if (bins.length === 0) return [];
  const minimum = Math.min(...bins.map((bin) => bin.count));
  const maximum = Math.max(...bins.map((bin) => bin.count));
  return bins.map((bin, index) => {
    const amount = maximum === minimum ? 0.5 : (bin.count - minimum) / (maximum - minimum);
    const color = getColorMapColor(colorMap, amount);
    return polygon(
      `hexbin-${index}`,
      Array.from({ length: 6 }, (_, vertex) => {
        const angle = (Math.PI / 3) * vertex;
        return {
          x: bin.x + Math.cos(angle) * xStep * 0.58,
          y: bin.y + Math.sin(angle) * yStep * 0.58,
        };
      }),
      { ...style, color },
      0.9,
    );
  });
}

export function buildStatisticalPlot(
  points: readonly SeriesPoint[],
  plotType: StatisticalPlotType,
  xSpan: number,
  baseline = 0,
  style: FigureStyle = { color: "#14748a", width: 1.5 },
  colorMap: ColorMapName = "viridis",
): FigurePrimitive[] {
  if (points.length === 0) return [];
  if (points.length > MAX_STATISTICAL_SAMPLES) {
    throw new Error(`Statistical plots are limited to ${MAX_STATISTICAL_SAMPLES} samples.`);
  }
  if (!Number.isFinite(xSpan) || !Number.isFinite(baseline)) {
    throw new Error("Statistical plot bounds must be finite.");
  }
  if (points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error("Statistical plot samples must be finite.");
  }
  if (plotType === "HEXBIN") return buildHexbin(points, style, colorMap);
  const values = points.map((point) => point.y).sort((a, b) => a - b);
  if (plotType === "HISTOGRAM") return buildHistogram(values, baseline, style);
  if (plotType === "BOX") return buildBoxPlot(points, values, xSpan, style);
  return buildViolin(points, values, xSpan, style);
}

export function expandStepPoints(
  points: readonly SeriesPoint[],
  where: StepWhere = "PRE",
): SeriesPoint[] {
  if (points.length < 2) return [...points];
  const expanded = [points[0]];
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (where === "PRE") {
      expanded.push({ x: previous.x, y: current.y });
    } else if (where === "MID") {
      const midpoint = (previous.x + current.x) / 2;
      expanded.push(
        { x: midpoint, y: previous.y },
        { x: midpoint, y: current.y },
      );
    } else {
      expanded.push({ x: current.x, y: previous.y });
    }
    expanded.push(current);
  }
  return expanded;
}
