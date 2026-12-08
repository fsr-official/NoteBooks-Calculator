import type { FigurePrimitive, FigureStyle } from "./figure";
import { getColorMapColor, type ColorMapName } from "./color-maps";

export type SeriesPoint = { x: number; y: number };
export type ScalarFieldSample = { x: number; y: number; value: number };
export type VectorFieldSample = { x: number; y: number; u: number; v: number };
export type StepWhere = "PRE" | "POST" | "MID";
export type StatisticalPlotType =
  | "BAR"
  | "GROUPED_BAR"
  | "STACKED_BAR"
  | "PIE"
  | "DONUT"
  | "FILL_BETWEEN"
  | "HISTOGRAM"
  | "BOX"
  | "VIOLIN"
  | "HEXBIN"
  | "HEATMAP"
  | "PCOLORMESH"
  | "TRICONTOURF"
  | "SPECTROGRAM"
  | "CONTOUR"
  | "STACKPLOT"
  | "EVENTPLOT";

export const MAX_STATISTICAL_SAMPLES = 100_000;
const MAX_HISTOGRAM_BINS = 80;
const MAX_BOX_OUTLIERS = 10_000;
const MAX_BAR_CATEGORIES = 10_000;
const MAX_PIE_SLICES = 32;
const MAX_FILL_SEGMENTS = 10_000;
const VIOLIN_SAMPLES = 48;
const HEXBIN_COLUMNS = 24;
const HEXBIN_ROWS = 16;
const MAX_FIELD_AXIS_POINTS = 24;
const MAX_SPECTROGRAM_AXIS_POINTS = 128;
const CONTOUR_BANDS = 8;
export const MAX_TRIANGULATED_CONTOUR_POINTS = 1_000;
export const MAX_SPECTROGRAM_SAMPLES = 8_192;
export const SPECTROGRAM_WINDOW_SIZE = 128;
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
  maxAxisPoints = MAX_FIELD_AXIS_POINTS,
): StructuredGrid<T> {
  if (samples.length < 4) {
    throw new Error(`${label} requires at least a 2×2 rectangular grid.`);
  }
  const xValues = [...new Set(samples.map((sample) => sample.x))].sort((a, b) => a - b);
  const yValues = [...new Set(samples.map((sample) => sample.y))].sort((a, b) => a - b);
  if (
    xValues.length < 2 ||
    yValues.length < 2 ||
    xValues.length > maxAxisPoints ||
    yValues.length > maxAxisPoints
  ) {
    throw new Error(
      `${label} grids must have between 2 and ${maxAxisPoints} points on each axis.`,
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
type ScalarTriangle = [ScalarVertex, ScalarVertex, ScalarVertex];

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
  const triangles: ScalarTriangle[] = [];
  for (let xIndex = 0; xIndex < grid.xValues.length - 1; xIndex += 1) {
    for (let yIndex = 0; yIndex < grid.yValues.length - 1; yIndex += 1) {
      const lowerLeft = grid.cells.get(gridKey(xIndex, yIndex));
      const lowerRight = grid.cells.get(gridKey(xIndex + 1, yIndex));
      const upperLeft = grid.cells.get(gridKey(xIndex, yIndex + 1));
      const upperRight = grid.cells.get(gridKey(xIndex + 1, yIndex + 1));
      if (!lowerLeft || !lowerRight || !upperLeft || !upperRight) {
        throw new Error("Filled contours require a complete rectangular grid.");
      }
      triangles.push(
        [{ ...lowerLeft }, { ...lowerRight }, { ...upperRight }],
        [{ ...lowerLeft }, { ...upperRight }, { ...upperLeft }],
      );
    }
  }
  return buildTriangularContourPrimitives(triangles, samples, style, colorMap, "contour");
}

function buildTriangularContourPrimitives(
  triangles: readonly ScalarTriangle[],
  samples: readonly ScalarFieldSample[],
  style: FigureStyle,
  colorMap: ColorMapName,
  idPrefix: string,
): FigurePrimitive[] {
  const { min, max } = getScalarFieldRange(samples);
  const range = max - min;
  const bandCount = range === 0 ? 1 : CONTOUR_BANDS;
  const bands = Array.from({ length: bandCount }, (_, band) => ({
    lower: range === 0 ? min : min + range * band / bandCount,
    upper: range === 0 ? max : min + range * (band + 1) / bandCount,
    color: getColorMapColor(colorMap, (band + 0.5) / bandCount),
  }));
  const primitives: FigurePrimitive[] = [];
  for (const [triangleIndex, triangle] of triangles.entries()) {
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
        `${idPrefix}-${triangleIndex}-${bandIndex}`,
        clipped.map(({ x, y }) => ({ x, y })),
        { ...style, color: band.color },
        0.92,
      ));
      if (primitives.length > 20_000) {
        throw new Error("Filled contours exceed the 20,000-cell rendering limit.");
      }
    }
  }
  return primitives;
}

function triangleArea(
  a: SeriesPoint,
  b: SeriesPoint,
  c: SeriesPoint,
): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function delaunayTriangles(samples: readonly ScalarFieldSample[]): ScalarTriangle[] {
  if (samples.length < 3 || samples.length > MAX_TRIANGULATED_CONTOUR_POINTS) {
    throw new Error(
      `Triangulated contours require between 3 and ${MAX_TRIANGULATED_CONTOUR_POINTS} samples.`,
    );
  }
  const keys = new Set<string>();
  for (const sample of samples) {
    if (![sample.x, sample.y, sample.value].every(Number.isFinite)) {
      throw new Error("Triangulated contour coordinates and values must be finite.");
    }
    const key = `${sample.x}\u0000${sample.y}`;
    if (keys.has(key)) {
      throw new Error("Triangulated contours require distinct X/Y coordinates.");
    }
    keys.add(key);
  }

  const minX = Math.min(...samples.map(({ x }) => x));
  const maxX = Math.max(...samples.map(({ x }) => x));
  const minY = Math.min(...samples.map(({ y }) => y));
  const maxY = Math.max(...samples.map(({ y }) => y));
  const span = Math.max(maxX - minX, maxY - minY);
  if (!Number.isFinite(span) || span <= 0) {
    throw new Error("Triangulated contours need a non-zero spatial extent.");
  }
  const spanSquared = span * span;
  const spanFourth = spanSquared * spanSquared;
  if (
    !Number.isFinite(spanSquared) ||
    spanSquared === 0 ||
    !Number.isFinite(spanFourth) ||
    spanFourth === 0
  ) {
    throw new Error("Triangulated contour coordinates are outside the stable numeric range.");
  }
  const areaTolerance = spanSquared * 1e-12;
  const centerX = minX + (maxX - minX) / 2;
  const centerY = minY + (maxY - minY) / 2;
  const vertices: ScalarVertex[] = [
    ...samples,
    { x: centerX - 32 * span, y: centerY - 16 * span, value: 0 },
    { x: centerX, y: centerY + 32 * span, value: 0 },
    { x: centerX + 32 * span, y: centerY - 16 * span, value: 0 },
  ];
  if (vertices.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) {
    throw new Error("Triangulated contour coordinates are outside the stable numeric range.");
  }
  const superStart = samples.length;
  let triangles: Array<[number, number, number]> = [[
    superStart,
    superStart + 2,
    superStart + 1,
  ]];

  for (let pointIndex = 0; pointIndex < samples.length; pointIndex += 1) {
    const point = vertices[pointIndex];
    const bad = new Set<number>();
    for (const [triangleIndex, indices] of triangles.entries()) {
      const [a, b, c] = indices.map((index) => vertices[index]);
      const ax = a.x - point.x;
      const ay = a.y - point.y;
      const bx = b.x - point.x;
      const by = b.y - point.y;
      const cx = c.x - point.x;
      const cy = c.y - point.y;
      const determinant =
        (ax * ax + ay * ay) * (bx * cy - cx * by) -
        (bx * bx + by * by) * (ax * cy - cx * ay) +
        (cx * cx + cy * cy) * (ax * by - bx * ay);
      if (determinant > -spanFourth * 1e-12) bad.add(triangleIndex);
    }
    const boundary = new Map<string, [number, number, number]>();
    for (const index of bad) {
      const [a, b, c] = triangles[index];
      for (const [start, end] of [[a, b], [b, c], [c, a]] as const) {
        const key = start < end ? `${start}:${end}` : `${end}:${start}`;
        const edge = boundary.get(key);
        if (edge) edge[2] += 1;
        else boundary.set(key, [start, end, 1]);
      }
    }
    triangles = triangles.filter((_, index) => !bad.has(index));
    for (const [start, end, count] of boundary.values()) {
      if (count !== 1) continue;
      const area = triangleArea(vertices[start], vertices[end], point);
      if (Math.abs(area) <= areaTolerance) continue;
      triangles.push(area > 0 ? [start, end, pointIndex] : [end, start, pointIndex]);
    }
  }

  const result = triangles
    .filter(([a, b, c]) => a < superStart && b < superStart && c < superStart)
    .filter(([a, b, c]) =>
      Math.abs(triangleArea(vertices[a], vertices[b], vertices[c])) > areaTolerance
    )
    .map(([a, b, c]) => [vertices[a], vertices[b], vertices[c]] as ScalarTriangle);
  if (result.length === 0) {
    throw new Error("Triangulated contours require three non-collinear coordinates.");
  }
  return result;
}

export function buildTriContourfPlot(
  samples: readonly ScalarFieldSample[],
  style: FigureStyle,
  colorMap: ColorMapName = "viridis",
): FigurePrimitive[] {
  return buildTriangularContourPrimitives(
    delaunayTriangles(samples),
    samples,
    style,
    colorMap,
    "tri-contour",
  );
}

function gridEdges(values: readonly number[]): number[] {
  const edges = [
    values[0] - (values[1] - values[0]) / 2,
    ...values.slice(0, -1).map((value, index) => (value + values[index + 1]) / 2),
    values[values.length - 1] +
      (values[values.length - 1] - values[values.length - 2]) / 2,
  ];
  if (!edges.every(Number.isFinite)) {
    throw new Error("Heatmap coordinates are outside the stable numeric range.");
  }
  return edges;
}

function scalarCellStyle(
  value: number,
  range: { min: number; max: number },
  style: FigureStyle,
  colorMap: ColorMapName,
): FigureStyle {
  const amount = range.max === range.min
    ? 0.5
    : (value - range.min) / (range.max - range.min);
  return { ...style, color: getColorMapColor(colorMap, amount) };
}

export function buildHeatmapPlot(
  samples: readonly ScalarFieldSample[],
  style: FigureStyle,
  colorMap: ColorMapName = "viridis",
): FigurePrimitive[] {
  return buildHeatmap(samples, style, colorMap, MAX_FIELD_AXIS_POINTS);
}

export function buildSpectrogramPlot(
  samples: readonly ScalarFieldSample[],
  style: FigureStyle,
  colorMap: ColorMapName = "viridis",
): FigurePrimitive[] {
  return buildHeatmap(samples, style, colorMap, MAX_SPECTROGRAM_AXIS_POINTS);
}

function buildHeatmap(
  samples: readonly ScalarFieldSample[],
  style: FigureStyle,
  colorMap: ColorMapName,
  maxAxisPoints: number,
): FigurePrimitive[] {
  const grid = structuredGrid(samples, "Heatmaps", maxAxisPoints);
  const range = getScalarFieldRange(samples);
  const xEdges = gridEdges(grid.xValues);
  const yEdges = gridEdges(grid.yValues);
  const cells: FigurePrimitive[] = [];
  for (let xIndex = 0; xIndex < grid.xValues.length; xIndex += 1) {
    for (let yIndex = 0; yIndex < grid.yValues.length; yIndex += 1) {
      const sample = grid.cells.get(gridKey(xIndex, yIndex));
      if (!sample) throw new Error("Heatmaps require a complete rectangular grid.");
      cells.push(polygon(`heatmap-${xIndex}-${yIndex}`, [
        { x: xEdges[xIndex], y: yEdges[yIndex] },
        { x: xEdges[xIndex + 1], y: yEdges[yIndex] },
        { x: xEdges[xIndex + 1], y: yEdges[yIndex + 1] },
        { x: xEdges[xIndex], y: yEdges[yIndex + 1] },
      ], scalarCellStyle(sample.value, range, style, colorMap), 1));
    }
  }
  return cells;
}

export function buildPcolormeshPlot(
  samples: readonly ScalarFieldSample[],
  style: FigureStyle,
  colorMap: ColorMapName = "viridis",
): FigurePrimitive[] {
  const grid = structuredGrid(samples, "Pcolormesh");
  const range = getScalarFieldRange(samples);
  const cells: FigurePrimitive[] = [];
  for (let xIndex = 0; xIndex < grid.xValues.length - 1; xIndex += 1) {
    for (let yIndex = 0; yIndex < grid.yValues.length - 1; yIndex += 1) {
      const vertices = [
        grid.cells.get(gridKey(xIndex, yIndex)),
        grid.cells.get(gridKey(xIndex + 1, yIndex)),
        grid.cells.get(gridKey(xIndex + 1, yIndex + 1)),
        grid.cells.get(gridKey(xIndex, yIndex + 1)),
      ];
      if (vertices.some((vertex) => !vertex)) {
        throw new Error("Pcolormesh requires a complete rectangular grid.");
      }
      const corners = vertices as ScalarFieldSample[];
      const mean = corners.reduce(
        (sum, vertex) => sum + vertex.value / corners.length,
        0,
      );
      cells.push(polygon(`pcolormesh-${xIndex}-${yIndex}`, corners.map(
        ({ x, y }) => ({ x, y }),
      ), scalarCellStyle(mean, range, style, colorMap), 1));
    }
  }
  return cells;
}

export function buildSpectrogramField(
  samples: readonly SeriesPoint[],
): ScalarFieldSample[] {
  const windowSize = SPECTROGRAM_WINDOW_SIZE;
  const hopSize = windowSize / 2;
  if (samples.length < windowSize + hopSize || samples.length > MAX_SPECTROGRAM_SAMPLES) {
    throw new Error(
      `Spectrograms require between ${windowSize + hopSize} and ${MAX_SPECTROGRAM_SAMPLES} samples.`,
    );
  }
  for (const [index, sample] of samples.entries()) {
    if (![sample.x, sample.y].every(Number.isFinite)) {
      throw new Error("Spectrogram time and signal values must be finite.");
    }
    if (index > 0 && sample.x <= samples[index - 1].x) {
      throw new Error("Spectrogram time values must be strictly increasing.");
    }
  }
  const sampleInterval = samples[1].x - samples[0].x;
  for (let index = 2; index < samples.length; index += 1) {
    const interval = samples[index].x - samples[index - 1].x;
    const tolerance = Math.max(
      sampleInterval * 1e-4,
      Number.EPSILON * Math.max(1, Math.abs(samples[index].x)) * 32,
    );
    if (Math.abs(interval - sampleInterval) > tolerance) {
      throw new Error("Spectrogram time values must be evenly spaced.");
    }
  }
  const sampleRate = 1 / sampleInterval;
  if (!Number.isFinite(sampleRate)) {
    throw new Error("Spectrogram sampling frequency is outside the supported range.");
  }
  const window = Array.from({ length: windowSize }, (_, index) =>
    0.5 - 0.5 * Math.cos(2 * Math.PI * index / (windowSize - 1)),
  );
  const windowSum = window.reduce((sum, value) => sum + value, 0);
  const output: ScalarFieldSample[] = [];
  for (let start = 0; start + windowSize <= samples.length; start += hopSize) {
    const frame = samples.slice(start, start + windowSize);
    const mean = frame.reduce((sum, sample) => sum + sample.y / windowSize, 0);
    const time = frame[0].x + (frame[windowSize - 1].x - frame[0].x) / 2;
    for (let frequencyIndex = 0; frequencyIndex <= windowSize / 2; frequencyIndex += 1) {
      let real = 0;
      let imaginary = 0;
      for (let sampleIndex = 0; sampleIndex < windowSize; sampleIndex += 1) {
        const amplitude = (frame[sampleIndex].y - mean) * window[sampleIndex];
        const phase = 2 * Math.PI * frequencyIndex * sampleIndex / windowSize;
        real += amplitude * Math.cos(phase);
        imaginary -= amplitude * Math.sin(phase);
      }
      const oneSided = frequencyIndex === 0 || frequencyIndex === windowSize / 2 ? 1 : 2;
      const magnitude = oneSided * Math.hypot(real, imaginary) / windowSum;
      if (!Number.isFinite(magnitude)) {
        throw new Error("Spectrogram signal values are outside the stable numeric range.");
      }
      const value = 20 * Math.log10(Math.max(magnitude, 1e-12));
      output.push({
        x: time,
        y: frequencyIndex * sampleRate / windowSize,
        value,
      });
    }
  }
  if (output.length > 20_000) {
    throw new Error("Spectrograms exceed the 20,000-cell rendering limit.");
  }
  return output;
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
  weights: readonly number[] | undefined,
  baseline: number,
  style: FigureStyle,
  options: { cumulative: boolean; density: boolean },
  binCount: number,
  domain?: { lower: number; upper: number },
): FigurePrimitive[] {
  if (weights && weights.length !== values.length) {
    throw new Error("Histogram weights must match the sample count.");
  }
  if (weights?.some((weight) => !Number.isFinite(weight) || weight < 0)) {
    throw new Error("Histogram weights must be finite and non-negative.");
  }
  const minimum = values[0];
  const maximum = values[values.length - 1];
  const span = maximum - minimum;
  if (!Number.isFinite(span)) {
    throw new Error("Histogram values have a range too large to represent.");
  }
  const padding = span === 0
    ? Math.max(Math.abs(minimum) * 1e-6, 1e-6)
    : 0;
  const lower = domain?.lower ?? minimum - padding;
  const upper = domain?.upper ?? maximum + padding;
  const binWidth = (upper - lower) / binCount;
  if (!Number.isFinite(binWidth) || binWidth <= 0) {
    throw new Error("Histogram bin widths cannot be represented for these values.");
  }
  const counts = Array.from({ length: binCount }, () => 0);
  for (let sampleIndex = 0; sampleIndex < values.length; sampleIndex += 1) {
    const value = values[sampleIndex];
    const index = Math.min(binCount - 1, Math.floor((value - lower) / binWidth));
    counts[index] += weights?.[sampleIndex] ?? 1;
  }
  const totalWeight = counts.reduce((total, count) => total + count, 0);
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    throw new Error("Histogram weights must have a positive finite sum.");
  }
  const heights = options.density
    ? counts.map((count) => count / (totalWeight * binWidth))
    : counts;
  if (!heights.every(Number.isFinite)) {
    throw new Error("Histogram heights cannot be represented for these values.");
  }
  if (options.cumulative) {
    let runningTotal = 0;
    const path: SeriesPoint[] = [{ x: lower, y: baseline }];
    heights.forEach((height, index) => {
      runningTotal += options.density ? height * binWidth : height;
      const x0 = lower + index * binWidth;
      const x1 = x0 + binWidth;
      const y = baseline + runningTotal;
      path.push({ x: x0, y }, { x: x1, y });
    });
    return [line("histogram-cumulative", path, style)];
  }
  return heights.flatMap((height, index) => {
    if (height === 0) return [];
    const x0 = lower + index * binWidth;
    const x1 = x0 + binWidth;
    return [polygon(
      `histogram-bin-${index}`,
      [
        { x: x0, y: baseline },
        { x: x1, y: baseline },
        { x: x1, y: baseline + height },
        { x: x0, y: baseline + height },
      ],
      style,
      0.24,
    )];
  });
}

export type HistogramDataset = {
  values: readonly number[];
  weights?: readonly number[];
  style: FigureStyle;
};

export function buildHistogramPlot(
  datasets: readonly HistogramDataset[],
  baseline = 0,
  options: { cumulative?: boolean; density?: boolean } = {},
): FigurePrimitive[] {
  if (datasets.length < 1 || datasets.length > 8) {
    throw new Error("Histograms support between one and eight data series.");
  }
  const allValues = datasets.flatMap(({ values }) => values);
  if (allValues.length === 0 || allValues.length > MAX_STATISTICAL_SAMPLES) {
    throw new Error(`Histograms require 1 to ${MAX_STATISTICAL_SAMPLES} samples.`);
  }
  if (!allValues.every(Number.isFinite)) {
    throw new Error("Histogram samples must be finite.");
  }
  for (const { values, weights } of datasets) {
    if (
      values.length === 0 ||
      values.length > MAX_STATISTICAL_SAMPLES ||
      (weights !== undefined &&
        (weights.length !== values.length ||
          weights.some((weight) => !Number.isFinite(weight) || weight < 0)))
    ) {
      throw new Error("Histogram weights must be finite, non-negative, and match each data series.");
    }
  }
  const binCount = Math.min(
    MAX_HISTOGRAM_BINS,
    Math.max(1, Math.ceil(Math.log2(allValues.length) + 1)),
  );
  const cumulative = options.cumulative ?? false;
  const density = options.density ?? false;
  let minimum = allValues[0];
  let maximum = minimum;
  for (const value of allValues.slice(1)) {
    minimum = Math.min(minimum, value);
    maximum = Math.max(maximum, value);
  }
  const span = maximum - minimum;
  if (!Number.isFinite(span)) {
    throw new Error("Histogram values have a range too large to represent.");
  }
  const padding = span === 0 ? Math.max(Math.abs(minimum) * 1e-6, 1e-6) : 0;
  const domain = { lower: minimum - padding, upper: maximum + padding };
  if (!Number.isFinite(domain.lower) || !Number.isFinite(domain.upper)) {
    throw new Error("Histogram bin edges cannot be represented for these values.");
  }
  return datasets.flatMap(({ values, weights, style }, datasetIndex) => {
    const sortedValues = [...values].sort((a, b) => a - b);
    const sortedWeights = weights === undefined
      ? undefined
      : values.map((value, index) => ({ value, weight: weights[index]! }))
        .sort((a, b) => a.value - b.value)
        .map(({ weight }) => weight);
    const primitives = buildHistogram(
      sortedValues,
      sortedWeights,
      baseline,
      style,
      { cumulative, density },
      binCount,
      domain,
    );
    if (datasets.length === 1) return primitives;
    return primitives.map((primitive) => {
      if (primitive.kind !== "line" && primitive.kind !== "polygon") return primitive;
      return {
        ...primitive,
        id: `histogram-${datasetIndex}-${primitive.id}`,
        style: { ...primitive.style, opacity: cumulative ? 1 : 0.35 },
      };
    });
  });
}

export function buildErrorBandPlot(
  points: readonly SeriesPoint[],
  errors: readonly number[],
  style: FigureStyle,
): FigurePrimitive[] {
  if (points.length < 2 || points.length > MAX_STATISTICAL_SAMPLES) {
    throw new Error(`Error bands require 2 to ${MAX_STATISTICAL_SAMPLES} samples.`);
  }
  if (points.length !== errors.length) {
    throw new Error("Error-band magnitudes must match the sample count.");
  }
  if (points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error("Error-band samples must be finite.");
  }
  if (errors.some((error) => !Number.isFinite(error) || error < 0)) {
    throw new Error("Error-band magnitudes must be finite and non-negative.");
  }
  const samples = points.map((point, index) => ({
    x: point.x,
    y1: point.y - errors[index],
    y2: point.y + errors[index],
  })).sort((a, b) => a.x - b.x);
  for (let index = 1; index < samples.length; index += 1) {
    if (samples[index].x === samples[index - 1].x) {
      throw new Error("Error bands require distinct X positions.");
    }
  }
  return buildFillBetweenPlot(samples, style);
}

export function buildConfidenceEllipse(
  points: readonly SeriesPoint[],
  confidenceLevel: 0.9 | 0.95 | 0.99,
  style: FigureStyle,
): FigurePrimitive[] {
  if (points.length < 3 || points.length > MAX_STATISTICAL_SAMPLES) {
    throw new Error(`Confidence ellipses require 3 to ${MAX_STATISTICAL_SAMPLES} paired samples.`);
  }
  if (points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error("Confidence ellipse samples must be finite.");
  }
  const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (const point of points) {
    const dx = point.x - meanX;
    const dy = point.y - meanY;
    xx += dx * dx;
    yy += dy * dy;
    xy += dx * dy;
  }
  xx /= points.length - 1;
  yy /= points.length - 1;
  xy /= points.length - 1;
  const discriminant = Math.hypot(xx - yy, 2 * xy);
  const majorVariance = (xx + yy + discriminant) / 2;
  const minorVariance = (xx + yy - discriminant) / 2;
  if (!Number.isFinite(majorVariance) || minorVariance <= 0) {
    throw new Error("Confidence ellipses require variation across both data dimensions.");
  }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const scale = Math.sqrt(-2 * Math.log(1 - confidenceLevel));
  const majorRadius = Math.sqrt(majorVariance) * scale;
  const minorRadius = Math.sqrt(minorVariance) * scale;
  const pointsOnEllipse = Array.from({ length: 65 }, (_, index) => {
    const theta = (index / 64) * 2 * Math.PI;
    const localX = majorRadius * Math.cos(theta);
    const localY = minorRadius * Math.sin(theta);
    return {
      x: meanX + localX * Math.cos(angle) - localY * Math.sin(angle),
      y: meanY + localX * Math.sin(angle) + localY * Math.cos(angle),
    };
  });
  return [polygon("confidence-ellipse", pointsOnEllipse, style, 0.14)];
}

export function summarizeSeries(points: readonly SeriesPoint[]): {
  count: number;
  mean: number;
  standardDeviation: number;
  minimum: number;
  maximum: number;
  correlation?: number;
} {
  if (points.length === 0 || points.length > MAX_STATISTICAL_SAMPLES) {
    throw new Error(`Summaries require 1 to ${MAX_STATISTICAL_SAMPLES} samples.`);
  }
  if (points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    throw new Error("Summary samples must be finite.");
  }
  const mean = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  const variance = points.reduce((sum, point) => sum + (point.y - mean) ** 2, 0) /
    points.length;
  let minimum = points[0].y;
  let maximum = minimum;
  for (const point of points.slice(1)) {
    minimum = Math.min(minimum, point.y);
    maximum = Math.max(maximum, point.y);
  }
  const summary = {
    count: points.length,
    mean,
    standardDeviation: Math.sqrt(variance),
    minimum,
    maximum,
  };
  const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const covariance = points.reduce(
    (sum, point) => sum + (point.x - meanX) * (point.y - mean),
    0,
  ) / points.length;
  const varianceX = points.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0) /
    points.length;
  if (![mean, variance, meanX, covariance, varianceX].every(Number.isFinite)) {
    throw new Error("Summary statistics cannot be represented for these values.");
  }
  const correlation = varianceX > 0 && variance > 0
    ? covariance / Math.sqrt(varianceX * variance)
    : undefined;
  if (correlation !== undefined && !Number.isFinite(correlation)) {
    throw new Error("Pearson correlation cannot be represented for these values.");
  }
  return {
    ...summary,
    ...(correlation === undefined ? {} : { correlation }),
  };
}

function buildBarPlot(
  points: readonly SeriesPoint[],
  baseline: number,
  style: FigureStyle,
  width?: number,
  categoryLabels?: readonly string[],
): FigurePrimitive[] {
  if (points.length > MAX_BAR_CATEGORIES) {
    throw new Error(`Bar plots are limited to ${MAX_BAR_CATEGORIES} categories.`);
  }
  const sortedX = points.map((point) => point.x).sort((a, b) => a - b);
  for (let index = 1; index < sortedX.length; index += 1) {
    if (sortedX[index] === sortedX[index - 1]) {
      throw new Error("Bar plots require one Y value per distinct X position.");
    }
  }
  let nearestGap = Infinity;
  for (let index = 1; index < sortedX.length; index += 1) {
    nearestGap = Math.min(nearestGap, sortedX[index] - sortedX[index - 1]);
  }
  if (sortedX.length === 1) nearestGap = 1;
  const halfWidth = width === undefined ? nearestGap * 0.4 : width / 2;
  if (!Number.isFinite(halfWidth) || halfWidth <= 0) {
    throw new Error("Bar widths cannot be represented for these X positions.");
  }
  const bars = points.map((point, index) => {
    const left = point.x - halfWidth;
    const right = point.x + halfWidth;
    if (
      !Number.isFinite(left) ||
      !Number.isFinite(right) ||
      left >= point.x ||
      right <= point.x
    ) {
      throw new Error("Bar bounds cannot be represented for these X positions.");
    }
    return polygon(
      `bar-${index}`,
      [
        { x: left, y: baseline },
        { x: right, y: baseline },
        { x: right, y: point.y },
        { x: left, y: point.y },
      ],
      style,
      0.24,
    );
  });
  if (!categoryLabels) return bars;
  return [
    ...bars,
    ...points.flatMap((point, index): FigurePrimitive[] => {
      const label = categoryLabels[index];
      return label
        ? [{
            kind: "text",
            id: `bar-category-${index}`,
            point: { x: point.x, y: baseline },
            text: label.slice(0, 64),
            color: style.color,
            orientation: "BELOW",
            offset: { x: 0, y: 8 },
          }]
        : [];
    }),
  ];
}

export function buildGroupedBarPlot(
  series: readonly { points: readonly SeriesPoint[]; style: FigureStyle }[],
  stacked: boolean,
  categoryLabels?: readonly string[],
): FigurePrimitive[] {
  if (series.length < 2 || series.length > 16) {
    throw new Error("Grouped and stacked bars require 2 to 16 data series.");
  }
  const first = series[0].points;
  if (first.length === 0 || first.length > MAX_BAR_CATEGORIES) {
    throw new Error(`Grouped and stacked bars support 1 to ${MAX_BAR_CATEGORIES} categories.`);
  }
  if (categoryLabels && categoryLabels.length !== first.length) {
    throw new Error("Category labels must match the bar data rows.");
  }
  for (const item of series) {
    if (
      item.points.length !== first.length ||
      item.points.some((point, index) =>
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y) ||
        point.x !== first[index].x
      )
    ) {
      throw new Error("Grouped and stacked bars require matching, finite X positions.");
    }
  }
  const sortedX = first.map((point) => point.x).sort((a, b) => a - b);
  for (let index = 1; index < sortedX.length; index += 1) {
    if (sortedX[index] === sortedX[index - 1]) {
      throw new Error("Grouped and stacked bars require distinct X positions.");
    }
  }
  let nearestGap = 1;
  if (sortedX.length > 1) {
    nearestGap = Number.POSITIVE_INFINITY;
    for (let index = 1; index < sortedX.length; index += 1) {
      nearestGap = Math.min(nearestGap, sortedX[index] - sortedX[index - 1]);
    }
  }
  const categoryWidth = nearestGap * 0.8;
  const barWidth = categoryWidth / series.length;
  if (!Number.isFinite(barWidth) || barWidth <= 0) {
    throw new Error("Bar widths cannot be represented for these X positions.");
  }
  const primitives: FigurePrimitive[] = [];
  for (let pointIndex = 0; pointIndex < first.length; pointIndex += 1) {
    let positiveBase = 0;
    let negativeBase = 0;
    for (let seriesIndex = 0; seriesIndex < series.length; seriesIndex += 1) {
      const { points, style } = series[seriesIndex];
      const point = points[pointIndex];
      const center = point.x + (seriesIndex - (series.length - 1) / 2) * barWidth;
      const baseline = stacked
        ? point.y >= 0 ? positiveBase : negativeBase
        : 0;
      const top = baseline + point.y;
      if (!Number.isFinite(center) || !Number.isFinite(top)) {
        throw new Error("Grouped or stacked bar coordinates cannot be represented.");
      }
      primitives.push(polygon(
        `bar-${pointIndex}-${seriesIndex}`,
        [
          { x: center - barWidth / 2, y: baseline },
          { x: center + barWidth / 2, y: baseline },
          { x: center + barWidth / 2, y: top },
          { x: center - barWidth / 2, y: top },
        ],
        style,
        0.24,
      ));
      if (stacked) {
        if (point.y >= 0) positiveBase = top;
        else negativeBase = top;
      }
    }
    const label = categoryLabels?.[pointIndex];
    if (label) {
      primitives.push({
        kind: "text",
        id: `bar-category-${pointIndex}`,
        point: { x: first[pointIndex].x, y: 0 },
        text: label.slice(0, 64),
        color: series[0].style.color,
        orientation: "BELOW",
        offset: { x: 0, y: 8 },
      });
    }
  }
  return primitives;
}

export function buildPiePlot(
  points: readonly SeriesPoint[],
  labels: readonly string[],
  donut: boolean,
  xSpan: number,
  ySpan: number,
  plotAspect: number,
  style: FigureStyle,
): FigurePrimitive[] {
  if (points.length < 2 || points.length > MAX_PIE_SLICES) {
    throw new Error(`Pie and donut charts require 2 to ${MAX_PIE_SLICES} slices.`);
  }
  if (
    labels.length !== points.length ||
    !Number.isFinite(xSpan) ||
    !Number.isFinite(ySpan) ||
    xSpan <= 0 ||
    ySpan <= 0 ||
    !Number.isFinite(plotAspect) ||
    plotAspect <= 0
  ) {
    throw new Error("Pie and donut chart dimensions or labels are invalid.");
  }
  const values = points.map((point) => point.y);
  if (values.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new Error("Pie and donut values must be finite and non-negative.");
  }
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error("Pie and donut charts require a positive finite total.");
  }
  const scale = Math.min(xSpan * 0.22, ySpan * 0.22 / ((ySpan / xSpan) * plotAspect));
  const radiusX = scale;
  const radiusY = radiusX * (ySpan / xSpan) * plotAspect;
  const innerRadius = donut ? 0.52 : 0;
  const primitives: FigurePrimitive[] = [];
  let startAngle = -Math.PI / 2;
  for (let index = 0; index < values.length; index += 1) {
    const endAngle = startAngle + values[index] / total * Math.PI * 2;
    const steps = Math.max(3, Math.ceil((endAngle - startAngle) / (Math.PI / 24)));
    const outer = Array.from({ length: steps + 1 }, (_, step) => {
      const angle = startAngle + (endAngle - startAngle) * step / steps;
      return { x: radiusX * Math.cos(angle), y: radiusY * Math.sin(angle) };
    });
    const inner = donut
      ? Array.from({ length: steps + 1 }, (_, step) => {
        const angle = endAngle - (endAngle - startAngle) * step / steps;
        return {
          x: radiusX * innerRadius * Math.cos(angle),
          y: radiusY * innerRadius * Math.sin(angle),
        };
      })
      : [{ x: 0, y: 0 }];
    const color = getColorMapColor("viridis", (index + 0.5) / values.length);
    primitives.push(polygon(
      `pie-slice-${index}`,
      [...outer, ...inner],
      { ...style, color },
      0.92,
    ));
    const middle = (startAngle + endAngle) / 2;
    const labelRadius = donut ? 1.18 : 1.12;
    primitives.push({
      kind: "text",
      id: `pie-label-${index}`,
      point: {
        x: radiusX * labelRadius * Math.cos(middle),
        y: radiusY * labelRadius * Math.sin(middle),
      },
      text: labels[index].slice(0, 64),
      color: style.color,
      orientation: Math.cos(middle) < 0 ? "LEFT" : "RIGHT",
    });
    startAngle = endAngle;
  }
  return primitives;
}

export function buildFillBetweenPlot(
  samples: readonly { x: number | null; y1: number | null; y2: number | null }[],
  style: FigureStyle,
): FigurePrimitive[] {
  if (samples.length < 2 || samples.length > MAX_STATISTICAL_SAMPLES) {
    throw new Error(`Fill-between plots require 2 to ${MAX_STATISTICAL_SAMPLES} samples.`);
  }
  const primitives: FigurePrimitive[] = [];
  let segmentCount = 0;
  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1];
    const current = samples[index];
    if (
      previous.x === null || current.x === null ||
      previous.y1 === null || previous.y2 === null ||
      current.y1 === null || current.y2 === null
    ) {
      continue;
    }
    if (
      ![previous.x, current.x].every(Number.isFinite) ||
      current.x <= previous.x
    ) {
      throw new Error("Fill-between X positions must be finite and strictly increasing.");
    }
    if (![previous.y1, previous.y2, current.y1, current.y2].every(Number.isFinite)) {
      throw new Error("Fill-between values must be finite or missing.");
    }
    const differenceStart = previous.y1 - previous.y2;
    const differenceEnd = current.y1 - current.y2;
    const crossing = differenceStart * differenceEnd < 0;
    const segmentPrimitives: FigurePrimitive[] = [];
    if (crossing) {
      const fraction = differenceStart / (differenceStart - differenceEnd);
      const x = previous.x + (current.x - previous.x) * fraction;
      const y = previous.y1 + (current.y1 - previous.y1) * fraction;
      segmentPrimitives.push(
        polygon(`fill-between-${index}-a`, [
          { x: previous.x, y: previous.y1 },
          { x, y },
          { x, y },
          { x: previous.x, y: previous.y2 },
        ], style, 0.24),
        polygon(`fill-between-${index}-b`, [
          { x, y },
          { x: current.x, y: current.y1 },
          { x: current.x, y: current.y2 },
          { x, y },
        ], style, 0.24),
      );
    } else {
      segmentPrimitives.push(polygon(`fill-between-${index}`, [
        { x: previous.x, y: Math.min(previous.y1, previous.y2) },
        { x: current.x, y: Math.min(current.y1, current.y2) },
        { x: current.x, y: Math.max(current.y1, current.y2) },
        { x: previous.x, y: Math.max(previous.y1, previous.y2) },
      ], style, 0.24));
    }
    segmentCount += segmentPrimitives.length;
    if (segmentCount > MAX_FILL_SEGMENTS) {
      throw new Error(`Fill-between plots are limited to ${MAX_FILL_SEGMENTS} segments.`);
    }
    primitives.push(...segmentPrimitives);
  }
  return primitives;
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
  categoryLabels?: readonly string[],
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
  if (plotType === "BAR") return buildBarPlot(points, baseline, style, undefined, categoryLabels);
  if (plotType === "HEXBIN") return buildHexbin(points, style, colorMap);
  const values = points.map((point) => point.y).sort((a, b) => a - b);
  if (plotType === "HISTOGRAM") {
    return buildHistogramPlot([{ values, style }], baseline);
  }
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

function marchingSquaresContours(
  grid: StructuredGrid<ScalarFieldSample>,
  levels: readonly number[],
  colorMap: ColorMapName,
  style: FigureStyle,
): FigurePrimitive[] {
  const { xValues, yValues, cells } = grid;
  const nx = xValues.length;
  const ny = yValues.length;
  const primitives: FigurePrimitive[] = [];

  for (const [levelIndex, level] of levels.entries()) {
    for (let xIndex = 0; xIndex < nx - 1; xIndex += 1) {
      for (let yIndex = 0; yIndex < ny - 1; yIndex += 1) {
        const ll = cells.get(`${xIndex}:${yIndex}`)!;
        const lr = cells.get(`${xIndex + 1}:${yIndex}`)!;
        const ul = cells.get(`${xIndex}:${yIndex + 1}`)!;
        const ur = cells.get(`${xIndex + 1}:${yIndex + 1}`)!;

        const vals = [ll.value, lr.value, ur.value, ul.value];
        const caseId =
          (vals[0] >= level ? 1 : 0) |
          (vals[1] >= level ? 2 : 0) |
          (vals[2] >= level ? 4 : 0) |
          (vals[3] >= level ? 8 : 0);

        if (caseId === 0 || caseId === 15) continue;

        const x0 = xValues[xIndex];
        const x1 = xValues[xIndex + 1];
        const y0 = yValues[yIndex];
        const y1 = yValues[yIndex + 1];

        const interpX = (v1: number, v2: number, x1: number, x2: number) =>
          x1 + (level - v1) * (x2 - x1) / (v2 - v1);
        const interpY = (v1: number, v2: number, y1: number, y2: number) =>
          y1 + (level - v1) * (y2 - y1) / (v2 - v1);

        const segments: Array<{ x: number; y: number }>[] = [];

        switch (caseId) {
          case 1: case 14:
            segments.push([
              { x: interpX(vals[0], vals[1], x0, x1), y: y0 },
              { x: x0, y: interpY(vals[0], vals[3], y0, y1) },
            ]);
            break;
          case 2: case 13:
            segments.push([
              { x: interpX(vals[0], vals[1], x0, x1), y: y0 },
              { x: x1, y: interpY(vals[1], vals[2], y0, y1) },
            ]);
            break;
          case 3: case 12:
            segments.push([
              { x: x0, y: interpY(vals[0], vals[3], y0, y1) },
              { x: x1, y: interpY(vals[1], vals[2], y0, y1) },
            ]);
            break;
          case 4: case 11:
            segments.push([
              { x: x1, y: interpY(vals[1], vals[2], y0, y1) },
              { x: interpX(vals[3], vals[2], x0, x1), y: y1 },
            ]);
            break;
          case 5:
            segments.push([
              { x: interpX(vals[0], vals[1], x0, x1), y: y0 },
              { x: interpX(vals[3], vals[2], x0, x1), y: y1 },
            ]);
            segments.push([
              { x: x0, y: interpY(vals[0], vals[3], y0, y1) },
              { x: x1, y: interpY(vals[1], vals[2], y0, y1) },
            ]);
            break;
          case 10:
            segments.push([
              { x: x0, y: interpY(vals[0], vals[3], y0, y1) },
              { x: interpX(vals[0], vals[1], x0, x1), y: y0 },
            ]);
            segments.push([
              { x: x1, y: interpY(vals[1], vals[2], y0, y1) },
              { x: interpX(vals[3], vals[2], x0, x1), y: y1 },
            ]);
            break;
          case 6: case 9:
            segments.push([
              { x: x0, y: interpY(vals[0], vals[3], y0, y1) },
              { x: interpX(vals[3], vals[2], x0, x1), y: y1 },
            ]);
            break;
          case 7: case 8:
            segments.push([
              { x: interpX(vals[3], vals[2], x0, x1), y: y1 },
              { x: x1, y: interpY(vals[1], vals[2], y0, y1) },
            ]);
            break;
        }

        for (const segment of segments) {
          const color = getColorMapColor(colorMap, levelIndex / Math.max(1, levels.length - 1));
          primitives.push(line(
            `contour-${levelIndex}-${xIndex}-${yIndex}`,
            segment,
            { ...style, color },
          ));
        }
      }
    }
  }
  return primitives;
}

export function buildContourPlot(
  samples: readonly ScalarFieldSample[],
  style: FigureStyle,
  colorMap: ColorMapName = "viridis",
): FigurePrimitive[] {
  const grid = structuredGrid(samples, "Contours");
  const { min, max } = getScalarFieldRange(samples);
  const range = max - min;
  const bandCount = range === 0 ? 1 : CONTOUR_BANDS;
  const levels = Array.from({ length: bandCount }, (_, band) =>
    range === 0 ? min : min + range * (band + 0.5) / bandCount
  );
  return marchingSquaresContours(grid, levels, colorMap, style);
}

export function buildStackPlot(
  series: readonly { points: readonly SeriesPoint[]; style: FigureStyle }[],
  baseline = 0,
): FigurePrimitive[] {
  if (series.length < 1 || series.length > 16) {
    throw new Error("Stackplots require 1 to 16 data series.");
  }
  const first = series[0].points;
  if (first.length < 2 || first.length > MAX_STATISTICAL_SAMPLES) {
    throw new Error(`Stackplots require 2 to ${MAX_STATISTICAL_SAMPLES} samples per series.`);
  }
  for (const item of series) {
    if (
      item.points.length !== first.length ||
      item.points.some((point, index) =>
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y) ||
        point.x !== first[index].x
      )
    ) {
      throw new Error("Stackplots require matching, finite X positions across all series.");
    }
  }
  const xValues = first.map((p) => p.x);
  for (let i = 1; i < xValues.length; i += 1) {
    if (xValues[i] <= xValues[i - 1]) {
      throw new Error("Stackplots require strictly increasing X positions.");
    }
  }

  const layers: Array<{ x: number; y: number }>[] = [];
  let cumulativeY = baseline;
  for (const { points, style } of series) {
    const layerPoints = points.map((point, index) => ({
      x: point.x,
      y: cumulativeY + point.y,
    }));
    cumulativeY = layerPoints[layerPoints.length - 1].y;
    layers.push(layerPoints);
  }

  const primitives: FigurePrimitive[] = [];
  let previousLayer = layers[0].map((p) => ({ ...p }));
  for (let layerIndex = 0; layerIndex < layers.length; layerIndex += 1) {
    const currentLayer = layers[layerIndex];
    const polygonPoints: Array<{ x: number; y: number }> = [
      ...currentLayer,
      ...previousLayer.slice().reverse(),
    ];
    primitives.push(polygon(
      `stackplot-layer-${layerIndex}`,
      polygonPoints,
      series[layerIndex].style,
      0.35,
    ));
    previousLayer = currentLayer;
  }
  return primitives;
}

export function buildEventPlot(
  positions: readonly number[][],
  orientation: "horizontal" | "vertical" = "horizontal",
  lineLength = 0.8,
  style: FigureStyle = { color: "#14748a", width: 1 },
): FigurePrimitive[] {
  if (positions.length === 0) return [];
  const totalEvents = positions.reduce((sum, pos) => sum + pos.length, 0);
  if (totalEvents > MAX_STATISTICAL_SAMPLES) {
    throw new Error(`Event plots are limited to ${MAX_STATISTICAL_SAMPLES} total events.`);
  }

  const primitives: FigurePrimitive[] = [];
  for (let groupIndex = 0; groupIndex < positions.length; groupIndex += 1) {
    const groupPositions = positions[groupIndex];
    const offset = groupIndex * 1.2;
    for (const pos of groupPositions) {
      if (!Number.isFinite(pos)) continue;
      if (orientation === "horizontal") {
        primitives.push(line(
          `event-${groupIndex}-${pos}`,
          [
            { x: pos, y: offset - lineLength / 2 },
            { x: pos, y: offset + lineLength / 2 },
          ],
          style,
        ));
      } else {
        primitives.push(line(
          `event-${groupIndex}-${pos}`,
          [
            { x: offset - lineLength / 2, y: pos },
            { x: offset + lineLength / 2, y: pos },
          ],
          style,
        ));
      }
    }
  }
  return primitives;
}
