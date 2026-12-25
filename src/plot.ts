import type { Viewport, ViewportScales } from "./viewport";
import type {
  DslDiagnostic,
  DslSourceCompileResult,
  NativeGraphDocument,
  NativeGraphOptions,
  NativeGraphSettings,
  NativeTableSeries,
} from "./engine";
import {
  inverseTransformAxis,
  screenToWorld,
  shiftRange,
  transformAxis,
  worldToScreen,
} from "./viewport";
import type { Plot3DAxes, Plot3DExpression, Plot3D, Plot3DSample } from "./plot3d";
import {
  DEFAULT_FIGURE_SIZE,
  getFigureThemeColors,
  renderFigureSvg,
  validateFigureSize,
  type FigureDocument,
  type FigurePoint,
  type FigurePrimitive,
  type FigureLegendItem,
  type FigureTheme,
  type FigureTickDirection,
} from "./figure";
import {
  buildFillBetweenPlot,
  buildHeatmapPlot,
  buildConfidenceEllipse,
  buildErrorBandPlot,
  buildHistogramPlot,
  buildGroupedBarPlot,
  buildPiePlot,
  buildPcolormeshPlot,
  buildSpectrogramPlot,
  buildContourfPlot,
  buildTriContourfPlot,
  buildQuiverPlot,
  buildStatisticalPlot,
  buildStreamPlot,
  expandStepPoints,
  getHexbinCountRange,
  getScalarFieldRange,
} from "./series";
import {
  colorMapGradient,
  getColorMapColor,
  type ColorMapName,
} from "./color-maps";
import { lightenGraphColor } from "./graph-colors";
import { shouldUseDocumentBoundsForDslSampling } from "./dsl-sampling";

function formatTick(value: number, options?: {
  tickFormatter?: "auto" | "scientific" | "fixed";
  tickPrecision?: number;
}): string {
  if (options?.tickFormatter) {
    if (options.tickFormatter === "scientific") {
      return value.toExponential(options.tickPrecision ?? 2);
    }
    if (options.tickFormatter === "fixed") {
      return value.toFixed(options.tickPrecision ?? 2);
    }
  }
  if (Math.abs(value) < 1e-10) return "0";
  if (Math.abs(value) >= 1e6 || Math.abs(value) < 1e-4) return value.toExponential(1);
  return Number(value.toPrecision(4)).toString();
}

function getTickPositions(
  viewportMin: number,
  viewportMax: number,
  options: { tickPositions?: number[] },
  targetCount: number
): number[] {
  if (options.tickPositions && options.tickPositions.length > 0) {
    return options.tickPositions.filter(
      (t) => Number.isFinite(t) && t >= viewportMin && t <= viewportMax
    );
  }
  const range = viewportMax - viewportMin;
  if (!Number.isFinite(range) || range <= 0) return [];
  const power = 10 ** Math.floor(Math.log10(range / targetCount));
  const fraction = (range / targetCount) / power;
  const multiplier = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  const step = multiplier * power;
  const positions: number[] = [];
  const first = Math.ceil(viewportMin / step) * step;
  for (let value = first; value <= viewportMax + step * 1e-8 && positions.length < 500; value += step) {
    positions.push(value);
  }
  return positions;
}

function getMinorTickPositions(
  majorTicks: number[],
  viewportMin: number,
  viewportMax: number,
  minorTickCount: number
): number[] {
  if (majorTicks.length < 2 || minorTickCount < 1) return [];
  const minors: number[] = [];
  for (let i = 0; i < majorTicks.length - 1; i++) {
    const start = majorTicks[i];
    const end = majorTicks[i + 1];
    for (let j = 1; j <= minorTickCount; j++) {
      const minor = start + (end - start) * j / (minorTickCount + 1);
      if (minor > viewportMin && minor < viewportMax) {
        minors.push(minor);
      }
    }
  }
  return minors;
}

export type PlotExpression = {
  id: string;
  latex: string;
  color: string;
  visible: boolean;
  panelIndex?: number;
  independentVariable?: "x" | "y";
  variableName?: string;
  initialValue?: number;
  sliderBounds?: { min: number; max: number; step?: number };
  point?: { x: number; y: number };
  point3?: { x: number; y: number; z: number };
  vector?: { x: number; y: number };
  vector3?: {
    from: { x: number; y: number; z: number };
    to: { x: number; y: number; z: number };
  };
  transformedVector?: { x: number; y: number };
  lineWidth?: number;
  lineStyle?: "SOLID" | "DASHED" | "DOTTED";
  lineOpacity?: number;
  fill?: boolean;
  fillOpacity?: number;
  text?: string;
  tableSeries?: NativeTableSeries[];
  pointStyle?: "POINT" | "OPEN" | "CROSS" | "SQUARE" | "PLUS" | "TRIANGLE" | "DIAMOND" | "STAR";
  pointSize?: number;
  pointOpacity?: number;
  showLabel?: boolean;
  label?: string;
  labelScale?: number;
  labelOrientation?: "DEFAULT" | "ABOVE" | "BELOW" | "LEFT" | "RIGHT";
  labelArrow?: boolean;
  labelOffset?: { x: number; y: number };
  plane?: "xy" | "xz" | "yz";
};
type Expression = PlotExpression;

function drawAnnotationArrow(
  context: CanvasRenderingContext2D,
  anchor: { x: number; y: number },
  label: { x: number; y: number },
  color: string,
): void {
  const dx = label.x - anchor.x;
  const dy = label.y - anchor.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const ux = dx / length;
  const uy = dy / length;
  const headLength = Math.min(7, length * 0.4);
  const wing = headLength * 0.55;
  const base = { x: label.x - ux * headLength, y: label.y - uy * headLength };
  context.save();
  context.strokeStyle = color;
  context.lineWidth = 1.2;
  context.beginPath();
  context.moveTo(anchor.x, anchor.y);
  context.lineTo(label.x, label.y);
  context.moveTo(base.x - uy * wing, base.y + ux * wing);
  context.lineTo(label.x, label.y);
  context.lineTo(base.x + uy * wing, base.y - ux * wing);
  context.stroke();
  context.restore();
}

type RegionSample = {
  xValues: Float64Array;
  lowerValues: Float64Array;
  upperValues: Float64Array;
  lowerBoundary: boolean;
  upperBoundary: boolean;
  lowerInclusive: boolean;
  upperInclusive: boolean;
};

type WorkerResult = {
  revision: number;
  results?: Array<{
    id: string;
    independentVariable?: "x" | "y";
    variables?: string[];
    samples?: Float64Array;
    path?: Float64Array;
    pathKind?: "parametric" | "polar" | "implicit" | "sequence";
    plane?: "xy" | "xz" | "yz";
    surface?: Plot3DSample["surface"];
    region?: RegionSample;
    error?: string;
  }>;
  fatalError?: string;
  dslMode?: boolean;
  graph?: NativeGraphDocument;
  dslDiagnostics?: DslDiagnostic[];
};
type DslCompileWorkerResult = {
  kind: "dsl-compile-result";
  requestId: number;
  result?: DslSourceCompileResult;
  fatalError?: string;
};
type PlotWorkerMessage = WorkerResult | DslCompileWorkerResult;

const initialViewport: Viewport = { xMin: -10, xMax: 10, yMin: -6, yMax: 6 };
const dslPalette = ["#14748a", "#c45a3d", "#8a63aa", "#4d7f58", "#bd8b28"];
const MAX_LEGEND_ITEMS = 16;
type TableColorScale = {
  axis: "x" | "y";
  colorMap: ColorMapName;
  min: number;
  max: number;
  label: string;
};

function figureLegendItems(expressions: Expression[]): FigureLegendItem[] {
  return expressions
    .filter((expression) =>
      expression.visible &&
      !expression.variableName &&
      expression.text === undefined,
    )
    .slice(0, MAX_LEGEND_ITEMS)
    .flatMap((expression): FigureLegendItem[] => {
      const histogramSeries = expression.tableSeries?.find(
        (series) => series.statisticalType === "HISTOGRAM" &&
          series.histogram?.comparisonValues !== undefined,
      );
      if (histogramSeries?.histogram?.comparisonValues) {
        return [
          {
            label: histogramSeries.yLabel.slice(0, 80),
            color: histogramSeries.color ?? expression.color,
            width: histogramSeries.lineWidth ?? 2.5,
          },
          {
            label: (histogramSeries.histogram.comparisonLabel ?? "Comparison").slice(0, 80),
            color: "#B85B42",
            width: histogramSeries.lineWidth ?? 2.5,
          },
        ];
      }
      return [{
        label: (expression.id === "imported-data"
          ? "Imported data"
          : expression.label?.trim() || expression.id).slice(0, 80),
        color: expression.color,
        width: expression.lineWidth ?? 2.5,
        dash: expression.lineStyle ?? "SOLID",
        marker: expression.pointStyle,
      }];
    })
    .slice(0, MAX_LEGEND_ITEMS);
}

function tableColorScale(series: NativeTableSeries): TableColorScale | undefined {
  if (series.colorBy !== "X" && series.colorBy !== "Y") return undefined;
  const axis = series.colorBy === "X" ? "x" : "y";
  const label = axis === "x" ? series.xLabel : series.yLabel;
  if (series.points.length === 0) return undefined;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const point of series.points) {
    const value = point[axis];
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return {
    axis,
    colorMap: series.colorMap ?? "viridis",
    min,
    max,
    label: label.length > 80 ? `${label.slice(0, 77)}...` : label,
  };
}

function colorForTablePoint(
  point: { x: number; y: number },
  scale: TableColorScale | undefined,
): string | undefined {
  if (!scale) return undefined;
  const amount = scale.max === scale.min
    ? 0.5
    : (point[scale.axis] - scale.min) / (scale.max - scale.min);
  return getColorMapColor(scale.colorMap, amount);
}

function figureColorbar(expressions: Expression[]): FigureDocument["colorbar"] {
  for (const expression of expressions) {
    for (const series of expression.tableSeries ?? []) {
      if (!series.visible || !series.showColorbar) continue;
      if (series.statisticalType === "HEXBIN") {
        const range = getHexbinCountRange(series.points);
        return {
          colorMap: series.colorMap ?? "viridis",
          min: range.min,
          max: range.max,
          label: "Point count",
        };
      }
      if (
        ["CONTOURF", "HEATMAP", "PCOLORMESH", "TRICONTOURF", "SPECTROGRAM"]
          .includes(series.statisticalType ?? "") &&
        series.scalarField
      ) {
        const range = getScalarFieldRange(series.scalarField);
        return {
          colorMap: series.colorMap ?? "viridis",
          min: range.min,
          max: range.max,
          label: series.zLabel ?? "Field value",
        };
      }
      if (!series.showPoints) continue;
      const scale = tableColorScale(series);
      if (!scale) continue;
      return {
        colorMap: scale.colorMap,
        min: scale.min,
        max: scale.max,
        label: scale.label,
      };
    }
  }
  return undefined;
}

function scientificPlotPrimitives(
  series: NativeTableSeries,
  xSpan: number,
  baseline: number,
  ySpan: number,
  plotAspect: number,
): FigurePrimitive[] {
  const style = {
    color: series.color ?? "#087C87",
    width: series.lineWidth ?? 1.5,
    dash: series.lineStyle ?? "SOLID",
    opacity: series.lineOpacity ?? 1,
  };
  switch (series.statisticalType) {
    case "BAR":
    case "BOX":
    case "VIOLIN":
    case "HEXBIN":
      return buildStatisticalPlot(
        series.points,
        series.statisticalType,
        xSpan,
        baseline,
        style,
        series.colorMap,
        series.categoryLabels,
      );
    case "HEATMAP":
      if (!series.scalarField) throw new Error("Heatmaps require a complete scalar field.");
      return buildHeatmapPlot(series.scalarField, style, series.colorMap);
    case "PCOLORMESH":
      if (!series.scalarField) throw new Error("Pcolormesh requires a complete scalar field.");
      return buildPcolormeshPlot(series.scalarField, style, series.colorMap);
    case "TRICONTOURF":
      if (!series.scalarField) {
        throw new Error("Triangulated contours require a scalar field.");
      }
      return buildTriContourfPlot(series.scalarField, style, series.colorMap);
    case "SPECTROGRAM":
      if (!series.scalarField) throw new Error("Spectrograms require a scalar field.");
      return buildSpectrogramPlot(series.scalarField, style, series.colorMap);
    case "HISTOGRAM": {
      const histogram = series.histogram;
      return buildHistogramPlot(
        [
          {
            values: series.points.map((point) => point.y),
            ...(histogram?.weights ? { weights: histogram.weights } : {}),
            style,
          },
          ...(histogram?.comparisonValues
            ? [{
              values: histogram.comparisonValues,
              ...(histogram.comparisonWeights
                ? { weights: histogram.comparisonWeights }
                : {}),
              style: { ...style, color: "#B85B42" },
            }]
            : []),
        ],
        baseline,
        histogram,
      );
    }
    case "ERROR_BAND":
      return buildErrorBandPlot(series.points, series.yErrors ?? [], style);
    case "CONFIDENCE_ELLIPSE":
      return [
        ...buildConfidenceEllipse(
        series.points,
        series.confidenceLevel ?? 0.95,
        style,
        ),
        ...(series.showPoints && series.points.length <= 10_000
          ? series.points.map((point, index): FigurePrimitive => ({
            kind: "marker",
            id: `confidence-sample-${index}`,
            point,
            style: { ...style, opacity: 0.8 },
            shape: series.pointStyle ?? "POINT",
            size: series.pointSize ?? 6,
          }))
          : []),
      ];
    case "PIE":
    case "DONUT":
      return buildPiePlot(
        series.points,
        series.categoryLabels ?? [],
        series.statisticalType === "DONUT",
        xSpan,
        ySpan,
        plotAspect,
        style,
      );
    case "GROUPED_BAR":
    case "STACKED_BAR":
    case "FILL_BETWEEN":
      return [];
    case "CONTOURF":
      if (!series.scalarField) {
        throw new Error("Filled contours require a complete scalar field.");
      }
      return buildContourfPlot(series.scalarField, style, series.colorMap);
    case "QUIVER":
      if (!series.vectorField) {
        throw new Error("Quiver plots require a complete vector field.");
      }
      return buildQuiverPlot(series.vectorField, style);
    case "STREAM":
      if (!series.vectorField) {
        throw new Error("Stream plots require a complete vector field.");
      }
      return buildStreamPlot(series.vectorField, style);
    default:
      return [];
  }
}

function prefixTablePrimitives(
  primitives: FigurePrimitive[],
  expressionId: string,
  seriesIndex: number,
): FigurePrimitive[] {
  return primitives.map((primitive) => ({
    ...primitive,
    id: `${expressionId}-table-${seriesIndex}-${primitive.id}`,
  }));
}

function combinedStatisticalPrimitives(
  series: NativeTableSeries[],
): FigurePrimitive[] {
  const first = series[0];
  if (first?.statisticalType === "GROUPED_BAR" || first?.statisticalType === "STACKED_BAR") {
    return buildGroupedBarPlot(
      series.map((item) => ({
        points: item.points,
        style: {
          color: item.color ?? "#087C87",
          width: item.lineWidth ?? 1.5,
          opacity: item.lineOpacity ?? 1,
        },
      })),
      first.statisticalType === "STACKED_BAR",
      first.categoryLabels,
    );
  }
  if (first?.statisticalType === "FILL_BETWEEN") {
    if (!first.fillSamples) throw new Error("Fill-between plots require two Y data columns.");
    return buildFillBetweenPlot(first.fillSamples, {
      color: first.color ?? "#087C87",
      width: first.lineWidth ?? 1.5,
      opacity: first.lineOpacity ?? 1,
    });
  }
  return [];
}

export class Plot {
  private readonly context: CanvasRenderingContext2D;
  private readonly worker: Worker;
  private readonly resizeObserver: ResizeObserver;
  private readonly figureView: HTMLDivElement;
  private plot3d: Plot3D | undefined;
  private pendingCameraState:
    | { position: [number, number, number]; target: [number, number, number] }
    | undefined;
  private viewport: Viewport = { ...initialViewport };
  private polarMode = false;
  private viewportBeforePolar: Viewport | undefined;
  private axisScales: ViewportScales = { x: "linear", y: "linear" };
  private figureLayout = { rows: 1, columns: 1, gapMm: 0 };
  private figureSize: { widthMm: number; heightMm: number } = { ...DEFAULT_FIGURE_SIZE };
  private figureTheme: FigureTheme = "paper";
  private darkInterface = false;
  private forcedFigureTheme = false;
  private showGrid = true;
  private showAxes = true;
  private showFrame = false;
  private tickDirection: FigureTickDirection = "none";
  private showLegend = false;
  private xAxisOptions: {
    tickPositions?: number[];
    tickFormatter?: "auto" | "scientific" | "fixed";
    tickPrecision?: number;
    minorTicks?: boolean;
    minorTickCount?: number;
  } = {};
  private yAxisOptions: {
    tickPositions?: number[];
    tickFormatter?: "auto" | "scientific" | "fixed";
    tickPrecision?: number;
    minorTicks?: boolean;
    minorTickCount?: number;
  } = {};
  private spines: Array<{
    side: "top" | "bottom" | "left" | "right";
    visible: boolean;
    position?: "data" | "axes" | "outward";
    positionValue?: number;
    bounds?: { min: number; max: number };
    style?: { color: string; width: number; dash?: "SOLID" | "DASHED" | "DOTTED" };
  }> = [];
  private colorbarNormalization: "linear" | "log" | "symlog" | "power" = "linear";
  private colorbarGamma = 1;
  private colorbarExtend: "neither" | "both" | "min" | "max" = "neither";
  private settings: NativeGraphSettings = {};
  private graphOptions: NativeGraphOptions = {};
  private expressions: Expression[] = [];
  /**
   * Imported-data layer. It is owned by the session rather than by the active
   * mode, so a DSL session and an imported table can be rendered together and
   * survive mode switches.
   */
  private dataLayer: Expression[] = [];
  private samples = new Map<string, Float64Array>();
  private pathSamples = new Map<string, Float64Array>();
  private pathKinds = new Map<string, "parametric" | "polar" | "implicit" | "sequence">();
  private surfaceSamples = new Map<string, Plot3DSample>();
  private regionSamples = new Map<string, RegionSample>();
  private is3dMode = false;
  private plane: "xy" | "xz" | "yz" = "xy";
  private axes: Plot3DAxes = { xLogScale: false, yLogScale: false, zLogScale: false };
  private dslBounds: NativeGraphDocument["bounds"];
  private dslMode = false;
  private dslSource = "";
  private sliderValues: Record<string, number> = {};
  private expressionSliderValues: Record<string, number> = {};
  private applyDslBounds = false;
  private revision = 0;
  private dslCompileRequestId = 0;
  private readonly dslCompileWaiters = new Map<
    number,
    {
    resolve: (result: DslSourceCompileResult) => void;
      reject: (error: Error) => void;
    }
  >();
  private width = 0;
  private height = 0;
  private destroyed = false;
  private pendingTimer: number | undefined;
  private pendingSamplingFrame: number | undefined;
  private samplingRequestInFlight = false;
  private samplingQueued = false;
  private readonly renderWaiters = new Set<{
    resolve: () => void;
    reject: (error: Error) => void;
    timeout: number;
  }>();
  private drag: { x: number; y: number } | undefined;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinch:
    | { distance: number; centerX: number; centerY: number }
    | undefined;
  private readonly onDiagnostics: (diagnostics: Map<string, string>) => void;
  private readonly onFatalError: (message: string) => void;
  private readonly onDslDiagnostics: (diagnostics: DslDiagnostic[]) => void;
  private readonly onDslGraph: (graph: NativeGraphDocument | undefined) => void;
  private readonly onExpressionVariables: (
    variables: Array<{ expressionId: string; name: string; value: number }>,
  ) => void;
  private readonly onChange: (() => void) | undefined;
  private changeTimer: number | undefined;
  private pendingChange = false;
  private changeSignature = "";

  /** Coalesces change notifications so hosts receive at most one callback per frame. */
  private changed(): void {
    if (!this.onChange || this.destroyed) return;
    const signature = [
      this.viewport.xMin, this.viewport.xMax, this.viewport.yMin, this.viewport.yMax,
      this.axisScales.x, this.axisScales.y,
      this.figureLayout.rows, this.figureLayout.columns,
      this.figureTheme,
      this.is3dMode ? "3d" : "2d",
      this.dslMode ? this.dslSource : "",
      this.expressionSignature(),
    ].join("|");
    if (signature === this.changeSignature) return;
    this.changeSignature = signature;
    if (this.pendingChange) return;
    this.pendingChange = true;
    this.changeTimer = window.setTimeout(() => {
      this.changeTimer = undefined;
      this.pendingChange = false;
      this.onChange?.();
    }, 0);
  }

  /** Summarises expression content so edits are reported as graph changes. */
  private expressionSignature(): string {
    return this.renderedExpressions()
      .map((expression) => [
        expression.latex,
        expression.visible ? 1 : 0,
        expression.color,
        expression.lineWidth,
        expression.lineStyle,
        expression.panelIndex,
      ].join("~"))
      .join(";");
  }

  /**
   * The active mode's expressions plus the imported-data layer. The data layer
   * is appended last so it draws on top of the mode's own curves, matching the
   * ordering used before the layers were separated.
   */
  private renderedExpressions(): Expression[] {
    if (this.dataLayer.length === 0) return this.expressions;
    return [...this.expressions, ...this.dataLayer];
  }

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly threeContainer: HTMLElement,
    onDiagnostics: (diagnostics: Map<string, string>) => void,
    onFatalError: (message: string) => void,
    onDslDiagnostics: (diagnostics: DslDiagnostic[]) => void = () => {},
    onDslGraph: (graph: NativeGraphDocument | undefined) => void = () => {},
    onExpressionVariables: (
      variables: Array<{ expressionId: string; name: string; value: number }>,
    ) => void = () => {},
    onChange: (() => void) | undefined = undefined,
  ) {
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Canvas rendering is not available in this browser.");
    }
    this.context = context;
    this.onDiagnostics = onDiagnostics;
    this.onFatalError = onFatalError;
    this.onDslDiagnostics = onDslDiagnostics;
    this.onDslGraph = onDslGraph;
    this.onExpressionVariables = onExpressionVariables;
    this.onChange = onChange;
    const plotWrap = canvas.parentElement;
    if (!plotWrap) throw new Error("The graph canvas must be inside the plot area.");
    this.figureView = document.createElement("div");
    this.figureView.className = "figure-view";
    this.figureView.setAttribute("role", "img");
    this.figureView.setAttribute("aria-label", "Multi-panel scientific graph");
    this.figureView.setAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight ArrowUp ArrowDown + - Home");
    this.figureView.tabIndex = 0;
    this.figureView.hidden = true;
    plotWrap.append(this.figureView);
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.addEventListener("message", (event: MessageEvent<PlotWorkerMessage>) => {
      if ("kind" in event.data && event.data.kind === "dsl-compile-result") {
        const waiter = this.dslCompileWaiters.get(event.data.requestId);
        if (!waiter) return;
        this.dslCompileWaiters.delete(event.data.requestId);
        if (event.data.fatalError) {
          waiter.reject(new Error(event.data.fatalError));
        } else if (event.data.result) {
          waiter.resolve(event.data.result);
        } else {
          waiter.reject(new Error("The DSL compiler returned an empty response."));
        }
        return;
      }
      if (!("revision" in event.data)) return;
      this.samplingRequestInFlight = false;
      const samplingQueued = this.samplingQueued;
      this.samplingQueued = false;
      if (event.data.revision !== this.revision) {
        if (samplingQueued) this.requestSamples();
        return;
      }
      if (event.data.fatalError) {
        this.settleRenderWaiters(new Error(event.data.fatalError));
        this.onFatalError(event.data.fatalError);
        if (samplingQueued) this.requestSamples();
        return;
      }
      if (event.data.dslMode) {
        this.settings = event.data.graph?.settings ?? {};
        this.graphOptions = event.data.graph?.options ?? {};
        if (this.graphOptions.graphpaper !== undefined) this.showGrid = this.graphOptions.graphpaper;
        if (this.graphOptions.border !== undefined) this.showFrame = this.graphOptions.border;
        this.expressions = (event.data.graph?.expressions ?? []).map((expression, index) => ({
          id: expression.id,
          latex: expression.latex,
          independentVariable: expression.independentVariable,
          variableName: expression.variableName,
          initialValue: expression.initialValue,
          sliderBounds: expression.sliderBounds,
          color: expression.color ?? dslPalette[index % dslPalette.length],
          visible: expression.visible,
          lineWidth: expression.lineWidth,
          lineStyle: expression.lineStyle,
          lineOpacity: expression.lineOpacity,
          fill: expression.fill,
          fillOpacity: expression.fillOpacity,
          text: expression.text,
          tableSeries: expression.tableSeries,
          point: expression.point,
          point3: expression.point3,
          vector: expression.vector,
          vector3: expression.vector3,
          transformedVector: expression.transformedVector,
          pointStyle: expression.pointStyle,
          pointSize: expression.pointSize,
          pointOpacity: expression.pointOpacity,
          showLabel: expression.showLabel,
          label: expression.label,
          labelScale: expression.labelScale,
          labelOrientation: expression.labelOrientation,
          plane: expression.plane,
        }));
        this.dslBounds = event.data.graph?.bounds;
        if (this.applyDslBounds) {
          const bounds = event.data.graph?.bounds;
          this.viewport = bounds
            ? {
                xMin: bounds.left ?? this.viewport.xMin,
                xMax: bounds.right ?? this.viewport.xMax,
                yMin: bounds.bottom ?? this.viewport.yMin,
                yMax: bounds.top ?? this.viewport.yMax,
              }
            : { ...initialViewport };
          this.applyDslBounds = false;
        }
      }
      const diagnostics = new Map<string, string>();
      const variables = (event.data.results ?? []).flatMap((result) =>
        [...(result.variables ?? [])].sort().map((name) => {
          this.expressionSliderValues[name] ??= 1;
          return {
            expressionId: result.id,
            name,
            value: this.expressionSliderValues[name],
          };
        }),
      );
      this.onExpressionVariables(variables);
      this.samples.clear();
      this.pathSamples.clear();
      this.pathKinds.clear();
      this.surfaceSamples.clear();
      this.regionSamples.clear();
      for (const result of event.data.results ?? []) {
        const expression = this.expressions.find((item) => item.id === result.id);
        if (expression && result.independentVariable) {
          expression.independentVariable = result.independentVariable;
        }
        if (result.samples) this.samples.set(result.id, result.samples);
        if (result.path) {
          this.pathSamples.set(result.id, result.path);
          if (result.pathKind) this.pathKinds.set(result.id, result.pathKind);
        }
        if (result.surface) this.surfaceSamples.set(result.id, result);
        if (result.region) this.regionSamples.set(result.id, result.region);
        if (expression && result.plane) expression.plane = result.plane;
        if (result.error) diagnostics.set(result.id, result.error);
      }
      this.onDiagnostics(diagnostics);
      if (event.data.dslMode) {
        this.onDslDiagnostics(event.data.dslDiagnostics ?? []);
        this.onDslGraph(event.data.graph);
      }
      this.draw();
      if (!samplingQueued) this.settleRenderWaiters();
      if (samplingQueued) this.requestSamples();
    });

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("keydown", this.onCanvasKeyDown);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.figureView.addEventListener("pointerdown", this.onPointerDown);
    this.figureView.addEventListener("pointermove", this.onPointerMove);
    this.figureView.addEventListener("pointerup", this.onPointerUp);
    this.figureView.addEventListener("pointercancel", this.onPointerUp);
    this.figureView.addEventListener("keydown", this.onCanvasKeyDown);
    this.figureView.addEventListener("wheel", this.onWheel, { passive: false });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resizeObserver.observe(this.figureView);
    this.resizeObserver.observe(threeContainer);
    this.resize();
  }

  setExpressions(expressions: Expression[]): void {
    this.dslMode = false;
    this.dslSource = "";
    this.dslBounds = undefined;
    this.sliderValues = {};
    this.applyDslBounds = false;
    this.expressions = expressions;
    this.syncPolarProjection();
    this.settings = {};
    this.graphOptions = {};
    this.samples.clear();
    this.pathSamples.clear();
    this.surfaceSamples.clear();
    this.regionSamples.clear();
    this.revision += 1;
    this.draw();
    this.samplingQueued = false;
    this.cancelPendingSampling();
    this.pendingTimer = window.setTimeout(() => {
      this.pendingTimer = undefined;
      this.requestSamples();
    }, 55);
  }

  /**
   * Replaces the imported-data layer. The layer is independent of the active
   * mode, so DSL expressions and an imported table are drawn together and the
   * table survives every mode switch.
   */
  setDataLayer(expressions: Expression[]): void {
    this.dataLayer = expressions;
    this.syncPolarProjection();
    this.draw();
  }

  private syncPolarProjection(): void {
    const enabled = this.renderedExpressions().some((expression) =>
      expression.tableSeries?.some((series) => series.coordinateType === "POLAR")
    );
    if (enabled && !this.polarMode) {
      this.viewportBeforePolar = { ...this.viewport };
      const maximumRadius = Math.max(
        1,
        ...this.renderedExpressions().flatMap((expression) =>
          (expression.tableSeries ?? [])
            .filter((series) => series.coordinateType === "POLAR")
            .flatMap((series) => series.points.map((point) => Math.hypot(point.x, point.y)))
        ),
      );
      const radius = maximumRadius * 1.1;
      this.viewport = {
        xMin: -radius,
        xMax: radius,
        yMin: -radius,
        yMax: radius,
      };
    } else if (!enabled && this.polarMode && this.viewportBeforePolar) {
      this.viewport = this.viewportBeforePolar;
      this.viewportBeforePolar = undefined;
    }
    this.polarMode = enabled;
    if (enabled && this.width > 0 && this.height > 0) {
      this.fitPolarViewportToCanvas();
    }
  }

  private fitPolarViewportToCanvas(): void {
    const aspect = this.width / this.height;
    if (!Number.isFinite(aspect) || aspect <= 0) return;
    const centerX = (this.viewport.xMin + this.viewport.xMax) / 2;
    const centerY = (this.viewport.yMin + this.viewport.yMax) / 2;
    let spanX = this.viewport.xMax - this.viewport.xMin;
    let spanY = this.viewport.yMax - this.viewport.yMin;
    if (spanX / spanY > aspect) spanY = spanX / aspect;
    else spanX = spanY * aspect;
    this.viewport = {
      xMin: centerX - spanX / 2,
      xMax: centerX + spanX / 2,
      yMin: centerY - spanY / 2,
      yMax: centerY + spanY / 2,
    };
  }

  setExpressionAppearance(expressions: Expression[]): void {
    this.expressions = expressions;
    this.syncPolarProjection();
    this.draw();
  }

  setFigureOptions(
    layout: { rows: number; columns: number; gapMm: number },
    axisScales: ViewportScales,
  ): void {
    if (
      !Number.isInteger(layout.rows) ||
      !Number.isInteger(layout.columns) ||
      layout.rows < 1 ||
      layout.columns < 1 ||
      layout.rows * layout.columns > 4 ||
      !Number.isFinite(layout.gapMm) ||
      layout.gapMm < 0
    ) {
      throw new Error("Choose a layout between one and four panels.");
    }
    this.figureLayout = { ...layout };
    this.axisScales = { ...axisScales };
    if (this.axisScales.x === "log" && this.viewport.xMin <= 0) {
      this.viewport.xMin = 0.1;
      this.viewport.xMax = Math.max(10, this.viewport.xMax);
    }
    if (this.axisScales.y === "log" && this.viewport.yMin <= 0) {
      this.viewport.yMin = 0.1;
      this.viewport.yMax = Math.max(10, this.viewport.yMax);
    }
    this.draw();
    this.requestSamples();
  }

  setFigureSize(size: { widthMm: number; heightMm: number }): void {
    validateFigureSize(size);
    this.figureSize = { ...size };
    this.draw();
  }

  /**
   * Sets the figure palette. Hosts that render inside a dark document can pass
   * `force: true` to keep the requested palette instead of the automatic
   * dark-mode override.
   */
  setFigureTheme(theme: FigureTheme, options: { force?: boolean } = {}): void {
    this.figureTheme = theme;
    this.forcedFigureTheme = options.force ?? false;
    this.draw();
  }

  setInterfaceTheme(dark: boolean): void {
    if (this.darkInterface === dark) return;
    this.darkInterface = dark;
    this.plot3d?.setDarkMode(dark);
    this.draw();
  }

  setAxisAppearance(options: {
    showGrid: boolean;
    showAxes: boolean;
    showFrame: boolean;
    tickDirection: FigureTickDirection;
    showLegend: boolean;
  }): void {
    this.showGrid = options.showGrid;
    this.showAxes = options.showAxes;
    this.showFrame = options.showFrame;
    this.tickDirection = options.tickDirection;
    this.showLegend = options.showLegend;
    this.draw();
  }

  setXAxisOptions(options: {
    tickPositions?: number[];
    tickFormatter?: "auto" | "scientific" | "fixed";
    tickPrecision?: number;
    minorTicks?: boolean;
    minorTickCount?: number;
  }): void {
    this.xAxisOptions = { ...options };
    this.draw();
  }

  setYAxisOptions(options: {
    tickPositions?: number[];
    tickFormatter?: "auto" | "scientific" | "fixed";
    tickPrecision?: number;
    minorTicks?: boolean;
    minorTickCount?: number;
  }): void {
    this.yAxisOptions = { ...options };
    this.draw();
  }

  setSpines(spines: Array<{
    side: "top" | "bottom" | "left" | "right";
    visible: boolean;
    position?: "data" | "axes" | "outward";
    positionValue?: number;
    bounds?: { min: number; max: number };
    style?: { color: string; width: number; dash?: "SOLID" | "DASHED" | "DOTTED" };
  }>): void {
    this.spines = spines;
    this.draw();
  }

  setColorbarOptions(options: {
    normalization?: "linear" | "log" | "symlog" | "power";
    gamma?: number;
    extend?: "neither" | "both" | "min" | "max";
  }): void {
    if (options.normalization !== undefined) this.colorbarNormalization = options.normalization;
    if (options.gamma !== undefined) this.colorbarGamma = options.gamma;
    if (options.extend !== undefined) this.colorbarExtend = options.extend;
    this.draw();
  }

  setDsl(
    source: string,
    options: { sliderValues?: Record<string, number>; applyBounds?: boolean } = {},
  ): void {
    this.dslMode = true;
    this.dslSource = source;
    this.figureLayout = { rows: 1, columns: 1, gapMm: 0 };
    this.axisScales = { x: "linear", y: "linear" };
    this.sliderValues = { ...options.sliderValues };
    this.applyDslBounds = options.applyBounds ?? true;
    this.expressions = [];
    this.syncPolarProjection();
    this.settings = {};
    this.graphOptions = {};
    this.samples.clear();
    this.pathSamples.clear();
    this.surfaceSamples.clear();
    this.regionSamples.clear();
    this.revision += 1;
    this.draw();
    this.cancelPendingSampling();
    this.requestSamples();
  }

  compileDsl(source: string): Promise<DslSourceCompileResult> {
    const requestId = ++this.dslCompileRequestId;
    return new Promise((resolve, reject) => {
      this.dslCompileWaiters.set(requestId, { resolve, reject });
      try {
        this.worker.postMessage({
          kind: "compile-dsl",
          requestId,
          source,
          is3d: this.is3dMode,
          plane: this.plane,
          xLogScale: this.axes.xLogScale,
          yLogScale: this.axes.yLogScale,
          zLogScale: this.axes.zLogScale,
          sliderValues: this.sliderValues,
        });
      } catch (error) {
        this.dslCompileWaiters.delete(requestId);
        reject(error instanceof Error ? error : new Error("The DSL compile request failed."));
      }
    });
  }

  set3DMode(enabled: boolean): void {
    if (this.destroyed) return;
    this.is3dMode = enabled;
    this.canvas.hidden = enabled;
    this.threeContainer.hidden = !enabled;
    this.resize();
    if (enabled) {
      void this.load3DRenderer()
        .then(() => {
          if (this.destroyed || !this.is3dMode) return;
          this.resize();
          this.draw();
          this.requestSamples();
        })
        .catch((error: unknown) => {
          this.onFatalError(
            error instanceof Error ? error.message : "The 3D renderer could not start.",
          );
        });
    } else {
      this.draw();
      this.requestSamples();
    }
  }

  private async load3DRenderer(): Promise<void> {
    if (this.plot3d || this.destroyed) return;
    const { Plot3D } = await import("./plot3d");
    if (!this.destroyed && this.is3dMode && !this.plot3d) {
      this.plot3d = new Plot3D(this.threeContainer);
      this.plot3d.setDarkMode(this.darkInterface);
    }
  }

  set3DOptions(
    plane: "xy" | "xz" | "yz",
    axes: Plot3DAxes,
  ): void {
    this.plane = plane;
    this.axes = axes;
    const positiveXRange = axes.xLogScale || (plane === "yz" && axes.yLogScale);
    const positiveYRange = axes.yLogScale || (plane !== "xy" && axes.zLogScale);
    if (positiveXRange && this.viewport.xMin <= 0) {
      this.viewport.xMin = 0.1;
      this.viewport.xMax = Math.max(10, this.viewport.xMax);
    }
    if (positiveYRange && this.viewport.yMin <= 0) {
      this.viewport.yMin = 0.1;
      this.viewport.yMax = Math.max(10, this.viewport.yMax);
    }
    this.draw();
    this.requestSamples();
  }

  setDslVariable(name: string, value: number): void {
    if (!this.dslMode || !Number.isFinite(value)) return;
    this.sliderValues[name] = value;
    this.queueSampling();
  }

  setExpressionVariable(name: string, value: number): void {
    if (!Number.isFinite(value)) return;
    this.expressionSliderValues[name] = value;
    this.queueSampling();
  }

  async renderSliderFrame(
    mode: "dsl" | "expression",
    name: string,
    value: number,
  ): Promise<void> {
    if (this.is3dMode) throw new Error("GIF animation export is available only in 2D mode.");
    if (!Number.isFinite(value)) throw new Error("The slider value must be finite.");
    if (mode === "dsl") {
      if (!this.dslMode) throw new Error("DSL slider animation is not active.");
      this.sliderValues[name] = value;
    } else {
      if (this.dslMode) throw new Error("Expression slider animation is not active.");
      this.expressionSliderValues[name] = value;
    }

    const renderPromise = this.waitForNextRender();
    this.queueSampling();
    await renderPromise;
  }

  async captureAnimationFrame(): Promise<ImageData> {
    if (this.is3dMode) throw new Error("GIF animation export is available only in 2D mode.");

    const svg = this.figureView.hidden
      ? undefined
      : this.figureView.querySelector<SVGSVGElement>("svg");
    const sourceWidth = svg?.viewBox.baseVal.width || this.canvas.width;
    const sourceHeight = svg?.viewBox.baseVal.height || this.canvas.height;
    if (sourceWidth < 1 || sourceHeight < 1) {
      throw new Error("The graph has no drawable area to capture.");
    }

    const scale = Math.min(1, 960 / sourceWidth, 720 / sourceHeight);
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = width;
    frameCanvas.height = height;
    const frameContext = frameCanvas.getContext("2d", { willReadFrequently: true });
    if (!frameContext) throw new Error("GIF frame capture is not available in this browser.");

    if (svg) {
      const svgCopy = svg.cloneNode(true) as SVGSVGElement;
      svgCopy.setAttribute("width", String(sourceWidth));
      svgCopy.setAttribute("height", String(sourceHeight));
      const url = URL.createObjectURL(
        new Blob([new XMLSerializer().serializeToString(svgCopy)], {
          type: "image/svg+xml;charset=utf-8",
        }),
      );
      const image = new Image();
      try {
        image.src = url;
        await image.decode();
        frameContext.drawImage(image, 0, 0, width, height);
      } finally {
        URL.revokeObjectURL(url);
      }
    } else {
      frameContext.drawImage(this.canvas, 0, 0, width, height);
    }
    return frameContext.getImageData(0, 0, width, height);
  }

  setExpressionSliderValues(values: Record<string, number>): void {
    this.expressionSliderValues = { ...values };
  }

  /** Redraws the last committed frame without changing expression or data state. */
  redraw(): void {
    this.draw();
  }

  getViewportBounds(): Viewport {
    return { ...this.viewport };
  }

  /** Returns the figure-level state used to build a Graph Spec. */
  getFigureState(): {
    layout: { rows: number; columns: number };
    axisScales: ViewportScales;
    size: { widthMm: number; heightMm: number };
    theme: FigureTheme;
    appearance: {
      showGrid: boolean;
      showAxes: boolean;
      showFrame: boolean;
      tickDirection: FigureTickDirection;
      showLegend: boolean;
    };
    xAxis: {
      tickPositions?: number[];
      tickFormatter?: "auto" | "scientific" | "fixed";
      tickPrecision?: number;
      minorTicks?: boolean;
      minorTickCount?: number;
    };
    yAxis: {
      tickPositions?: number[];
      tickFormatter?: "auto" | "scientific" | "fixed";
      tickPrecision?: number;
      minorTicks?: boolean;
      minorTickCount?: number;
    };
    spines: Array<{ side: "top" | "bottom" | "left" | "right"; visible: boolean }>;
    colorbar: {
      normalization?: "linear" | "log" | "symlog" | "power";
      gamma?: number;
      extend?: "neither" | "both" | "min" | "max";
    };
  } {
    return {
      layout: { rows: this.figureLayout.rows, columns: this.figureLayout.columns },
      axisScales: { ...this.axisScales },
      size: { ...this.figureSize },
      theme: this.figureTheme,
      appearance: {
        showGrid: this.showGrid,
        showAxes: this.showAxes,
        showFrame: this.showFrame,
        tickDirection: this.tickDirection,
        showLegend: this.showLegend,
      },
      xAxis: { ...this.xAxisOptions },
      yAxis: { ...this.yAxisOptions },
      spines: this.spines.map(({ side, visible }) => ({ side, visible })),
      colorbar: {
        normalization: this.colorbarNormalization,
        gamma: this.colorbarGamma,
        extend: this.colorbarExtend,
      },
    };
  }

  /** Returns the DSL source and slider values when the plot is in DSL mode. */
  getDslState(): { source: string; sliderValues: Record<string, number> } | undefined {
    if (!this.dslMode) return undefined;
    return { source: this.dslSource, sliderValues: { ...this.sliderValues } };
  }

  /** Returns the expression-level slider values tracked by the plot. */
  getExpressionSliderValues(): Record<string, number> {
    return { ...this.expressionSliderValues };
  }

  get3DState(): {
    is3d: boolean;
    plane: "xy" | "xz" | "yz";
    axes: Plot3DAxes;
    camera?: { position: [number, number, number]; target: [number, number, number] };
  } {
    return {
      is3d: this.is3dMode,
      plane: this.plane,
      axes: { ...this.axes },
      camera: this.pendingCameraState ?? this.plot3d?.getCameraState(),
    };
  }

  setCameraState(
    state: { position: [number, number, number]; target: [number, number, number] } | undefined,
  ): void {
    this.pendingCameraState = state;
    this.draw();
  }

  resetView(): void {
    if (this.destroyed) return;
    if (this.isViewportLocked()) return;
    const positiveXRange = this.is3dMode
      ? this.axes.xLogScale || (this.plane === "yz" && this.axes.yLogScale)
      : this.axisScales.x === "log";
    const positiveYRange = this.is3dMode
      ? (this.plane === "xy" && this.axes.yLogScale) ||
        (this.plane !== "xy" && this.axes.zLogScale)
      : this.axisScales.y === "log";
    this.viewport = {
      xMin: positiveXRange ? 0.1 : initialViewport.xMin,
      xMax: positiveXRange ? 10 : initialViewport.xMax,
      yMin: positiveYRange ? 0.1 : initialViewport.yMin,
      yMax: positiveYRange ? 10 : initialViewport.yMax,
    };
    if (this.polarMode && !this.is3dMode) this.fitPolarViewportToCanvas();
    if (this.is3dMode) this.plot3d?.resetView();
    this.draw();
    this.requestSamples();
  }

  setViewportBounds(bounds: Viewport): void {
    if (
      ![bounds.xMin, bounds.xMax, bounds.yMin, bounds.yMax].every(Number.isFinite) ||
      bounds.xMin >= bounds.xMax ||
      bounds.yMin >= bounds.yMax ||
      (this.axisScales.x === "log" && bounds.xMin <= 0) ||
      (this.axisScales.y === "log" && bounds.yMin <= 0)
    ) {
      throw new Error("Viewport bounds must be finite and increasing for the selected axis scales.");
    }
    this.viewport = { ...bounds };
    if (this.polarMode && !this.is3dMode) this.fitPolarViewportToCanvas();
    this.draw();
    this.requestSamples();
  }

  exportFigure(
    layout = this.figureLayout,
  ): { figure: FigureDocument; svg: string } {
    if (this.is3dMode) {
      throw new Error("SVG and PDF export are currently available only in 2D mode.");
    }

    const primitives: FigurePrimitive[] = [];
    const styleFor = (
      expression: Expression,
      overrides: Partial<{
        color: string;
        width: number;
        dash: "SOLID" | "DASHED" | "DOTTED";
        opacity: number;
      }> = {},
    ) => ({
      color: overrides.color ?? expression.color,
      width: overrides.width ?? expression.lineWidth ?? 2.5,
      dash: overrides.dash ?? expression.lineStyle ?? "SOLID",
      opacity: overrides.opacity ?? expression.lineOpacity ?? 1,
    });
    const centerLabel = (
      points: FigurePoint[],
      text: string,
      id: string,
      color: string,
      expression: Expression,
    ) => {
      let labelPoint: { x: number; y: number } | undefined;
      let nearestCenter = Number.POSITIVE_INFINITY;
      for (const point of points) {
        if (!point) continue;
        const position = worldToScreen(
          point.x,
          point.y,
          this.viewport,
          this.width,
          this.height,
          this.axisScales,
        );
        if (
          position.x < 40 ||
          position.x > this.width - 40 ||
          position.y < 20 ||
          position.y > this.height - 20
        ) continue;
        const distance =
          Math.abs(position.x - this.width / 2) + Math.abs(position.y - this.height / 2);
        if (distance < nearestCenter) {
          nearestCenter = distance;
          labelPoint = point;
        }
      }
      if (labelPoint) {
        primitives.push({
          kind: "text",
          id: `${id}-label`,
          point: labelPoint,
          text,
          color,
          offset: expression.labelOffset,
          arrow: expression.labelArrow,
        });
      }
    };

    for (const expression of this.renderedExpressions()) {
      if (!expression.visible || expression.variableName || expression.text !== undefined) continue;
      const style = styleFor(expression);
      if (expression.tableSeries) {
        const firstType = expression.tableSeries[0]?.statisticalType;
        if (
          firstType === "GROUPED_BAR" ||
          firstType === "STACKED_BAR" ||
          firstType === "FILL_BETWEEN"
        ) {
          primitives.push(...prefixTablePrimitives(
            combinedStatisticalPrimitives(expression.tableSeries),
            expression.id,
            0,
          ));
        } else expression.tableSeries.forEach((series, seriesIndex) => {
          if (!series.visible) return;
          const color = series.color ?? expression.color;
          if (series.statisticalType) {
            primitives.push(...prefixTablePrimitives(scientificPlotPrimitives(
              { ...series, color },
              this.viewport.xMax - this.viewport.xMin,
              this.axisScales.y === "log" ? this.viewport.yMin : 0,
              this.viewport.yMax - this.viewport.yMin,
              this.figureSize.widthMm / this.figureSize.heightMm,
            ), expression.id, seriesIndex));
            return;
          }
          const colorScale = tableColorScale(series);
          const plotType = series.plotType ?? "LINE";
          if (series.xErrors || series.yErrors) {
            for (const [pointIndex, point] of series.points.entries()) {
              const xError = series.xErrors?.[pointIndex] ?? 0;
              const yError = series.yErrors?.[pointIndex] ?? 0;
              if (xError === 0 && yError === 0) continue;
              primitives.push({
                kind: "errorbar",
                id: `${expression.id}-table-${seriesIndex}-error-${pointIndex}`,
                point,
                xError,
                yError,
                style: styleFor(expression, {
                  color,
                  width: series.lineWidth ?? 1.5,
                  opacity: series.lineOpacity ?? 1,
                }),
                capSize: 4,
              });
            }
          }
          if (plotType === "STEM") {
            const baseline = this.axisScales.y === "log" ? this.viewport.yMin : 0;
            series.points.forEach((point, pointIndex) => {
              if (point.y === baseline) return;
              primitives.push({
                kind: "line",
                id: `${expression.id}-table-${seriesIndex}-stem-${pointIndex}`,
                points: [{ x: point.x, y: baseline }, point],
                style: styleFor(expression, {
                  color,
                  width: series.lineWidth ?? 2.5,
                  dash: series.lineStyle ?? "SOLID",
                  opacity: series.lineOpacity ?? 1,
                }),
              });
            });
          } else if (series.showLines && series.points.length > 1) {
            primitives.push({
              kind: "line",
              id: `${expression.id}-table-${seriesIndex}`,
              points: (plotType === "STEP"
                ? expandStepPoints(series.points, series.stepWhere)
                : series.points).map(({ x, y }) => ({ x, y })),
              style: styleFor(expression, {
                color,
                width: series.lineWidth ?? 2.5,
                dash: series.lineStyle ?? "SOLID",
                opacity: series.lineOpacity ?? 1,
              }),
            });
          }
          if (series.showPoints) {
            for (const [pointIndex, point] of series.points.entries()) {
              primitives.push({
                kind: "marker",
                id: `${expression.id}-table-${seriesIndex}-point-${pointIndex}`,
                point,
                style: styleFor(expression, {
                  color: colorForTablePoint(point, colorScale) ?? color,
                  opacity: series.pointOpacity ?? expression.pointOpacity ?? 1,
                }),
                shape: series.pointStyle ?? expression.pointStyle ?? "POINT",
                size: series.pointSize ?? expression.pointSize ?? 9,
              });
            }
          }
        });
        continue;
      }
      if (expression.point) {
        primitives.push({
          kind: "marker",
          id: expression.id,
          point: expression.point,
          style: styleFor(expression, { opacity: expression.pointOpacity ?? 1 }),
          shape: expression.pointStyle ?? "POINT",
          size: expression.pointSize ?? 9,
          label: expression.showLabel
            ? {
                text: expression.label ?? expression.id,
                orientation: expression.labelOrientation,
                offset: expression.labelOffset,
                arrow: expression.labelArrow,
              }
            : undefined,
        });
        continue;
      }
      if (expression.vector) {
        if (expression.transformedVector) {
          primitives.push({
            kind: "vector",
            id: `${expression.id}-source`,
            point: expression.vector,
            style,
            subdued: true,
          });
        }
        primitives.push({
          kind: "vector",
          id: expression.id,
          point: expression.transformedVector ?? expression.vector,
          style,
          label: expression.showLabel ? expression.label ?? expression.id : undefined,
        });
        continue;
      }
      const region = this.regionSamples.get(expression.id);
      if (region) {
        const count = Math.min(
          region.xValues.length,
          region.lowerValues.length,
          region.upperValues.length,
        );
        const lower: FigurePoint[] = [];
        const upper: FigurePoint[] = [];
        for (let index = 0; index < count; index += 1) {
          const x = region.xValues[index];
          const low = region.lowerValues[index];
          const high = region.upperValues[index];
          if (
            !Number.isFinite(x) ||
            !Number.isFinite(low) ||
            !Number.isFinite(high) ||
            low > high
          ) {
            lower.push(null);
            upper.push(null);
          } else {
            lower.push({ x, y: low });
            upper.push({ x, y: high });
          }
        }
        primitives.push({
          kind: "region",
          id: expression.id,
          lower,
          upper,
          style,
          fillOpacity: expression.fill === false ? 0 : expression.fillOpacity ?? 0.22,
          lowerBoundary: region.lowerBoundary,
          upperBoundary: region.upperBoundary,
          lowerInclusive: region.lowerInclusive,
          upperInclusive: region.upperInclusive,
        });
        if (expression.showLabel && expression.label) {
          const boundary = region.lowerBoundary ? lower : upper;
          centerLabel(boundary, expression.label, expression.id, expression.color, expression);
        }
        continue;
      }
      const path = this.pathSamples.get(expression.id);
      if (path) {
        const points: FigurePoint[] = [];
        for (let index = 0; index + 1 < path.length; index += 2) {
          const x = path[index];
          const y = path[index + 1];
          points.push(Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null);
        }
        if (this.pathKinds.get(expression.id) === "sequence") {
          points.forEach((point, index) => {
            if (!point) return;
            primitives.push({
              kind: "marker",
              id: `${expression.id}-sequence-${index}`,
              point,
              style: { ...style, opacity: expression.pointOpacity ?? 1 },
              shape: expression.pointStyle ?? "POINT",
              size: expression.pointSize ?? 9,
            });
          });
        } else {
          primitives.push({ kind: "line", id: expression.id, points, style });
        }
        if (expression.showLabel && expression.label) {
          centerLabel(points, expression.label, expression.id, expression.color, expression);
        }
        continue;
      }
      const values = this.samples.get(expression.id);
      if (!values || values.length === 0) continue;
      const rangeMin =
        expression.independentVariable === "y" ? this.viewport.yMin : this.viewport.xMin;
      const rangeMax =
        expression.independentVariable === "y" ? this.viewport.yMax : this.viewport.xMax;
      const step = values.length > 1 ? (rangeMax - rangeMin) / (values.length - 1) : 0;
      const points: FigurePoint[] = Array.from(values, (value, index) => {
        if (!Number.isFinite(value)) return null;
        const progress = index / Math.max(1, values.length - 1);
        const independent = this.axisScales[expression.independentVariable === "y" ? "y" : "x"] === "log"
          ? 10 ** (
              Math.log10(rangeMin) +
              (Math.log10(rangeMax) - Math.log10(rangeMin)) * progress
            )
          : rangeMin + index * step;
        return expression.independentVariable === "y"
          ? { x: value, y: independent }
          : { x: independent, y: value };
      });
      primitives.push({ kind: "line", id: expression.id, points, style });
      if (expression.showLabel && expression.label) {
        centerLabel(points, expression.label, expression.id, expression.color, expression);
      }
    }

    const figure: FigureDocument = {
      schemaVersion: 1,
      theme: this.getFigureTheme(),
      showGrid: this.showGrid,
      showAxes: this.showAxes,
      showFrame: this.showFrame,
      tickDirection: this.tickDirection,
      showLegend: this.showLegend,
      legend: figureLegendItems(this.renderedExpressions()),
      colorbar: figureColorbar(this.renderedExpressions())
        ? {
            ...figureColorbar(this.renderedExpressions())!,
            normalization: this.colorbarNormalization,
            gamma: this.colorbarGamma,
            extend: this.colorbarExtend,
          }
        : undefined,
      size: { ...this.figureSize },
      layout: { ...layout },
      panels: Array.from({ length: layout.rows * layout.columns }, (_, panelIndex) => {
        const panelExpressions = this.renderedExpressions().filter(
          (expression) => (expression.panelIndex ?? 0) === panelIndex,
        );
        const panelPrimitives = primitives.filter((primitive) =>
          panelExpressions.some((expression) =>
            primitive.id === expression.id ||
            primitive.id.startsWith(`${expression.id}-`),
          ),
        );
        const polarPanel = panelExpressions.some((expression) =>
          expression.tableSeries?.some((series) => series.coordinateType === "POLAR")
        );
        return {
          id: `panel-${panelIndex + 1}`,
          ...(polarPanel ? { projection: "polar" as const } : {}),
          xAxis: {
            min: this.viewport.xMin,
            max: this.viewport.xMax,
            scale: this.axisScales.x,
            shareGroup: "shared-x",
            label: polarPanel ? "Angle (degrees)" : this.settings.xAxisLabel,
            tickPositions: this.xAxisOptions.tickPositions,
            tickFormatter: this.xAxisOptions.tickFormatter,
            tickPrecision: this.xAxisOptions.tickPrecision,
            minorTicks: this.xAxisOptions.minorTicks,
            minorTickCount: this.xAxisOptions.minorTickCount,
          },
          yAxis: {
            min: this.viewport.yMin,
            max: this.viewport.yMax,
            scale: this.axisScales.y,
            shareGroup: "shared-y",
            label: polarPanel ? "Radius" : this.settings.yAxisLabel,
            tickPositions: this.yAxisOptions.tickPositions,
            tickFormatter: this.yAxisOptions.tickFormatter,
            tickPrecision: this.yAxisOptions.tickPrecision,
            minorTicks: this.yAxisOptions.minorTicks,
            minorTickCount: this.yAxisOptions.minorTickCount,
          },
          primitives: panelPrimitives,
          spines: this.spines.length > 0 ? this.spines : undefined,
        };
      }),
    };
    return { figure, svg: renderFigureSvg(figure) };
  }

  private isViewportLocked(): boolean {
    return this.dslMode && !this.is3dMode && this.graphOptions.lockViewport === true;
  }

  zoom(factor: number): void {
    if (this.destroyed) return;
    if (this.is3dMode) {
      this.plot3d?.zoom(factor);
      return;
    }
    if (this.isViewportLocked()) return;
    this.zoomAt(this.width / 2, this.height / 2, factor);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.resizeObserver.disconnect();
    this.worker.terminate();
    for (const waiter of this.dslCompileWaiters.values()) {
      waiter.reject(new Error("The graph renderer was closed."));
    }
    this.dslCompileWaiters.clear();
    this.cancelPendingSampling();
    this.settleRenderWaiters(new Error("The graph renderer was closed."));
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
    this.canvas.removeEventListener("keydown", this.onCanvasKeyDown);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.plot3d?.dispose();
    this.plot3d = undefined;
    this.threeContainer.replaceChildren();
  }

  private resize(): void {
    if (this.destroyed) return;
    const rect = (this.is3dMode ? this.threeContainer : this.canvas).getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    if (this.polarMode && !this.is3dMode) this.fitPolarViewportToCanvas();
    if (!this.is3dMode) {
      this.canvas.width = Math.round(this.width * ratio);
      this.canvas.height = Math.round(this.height * ratio);
      this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    this.plot3d?.resize();
    this.draw();
    this.requestSamples();
  }

  private requestSamples(): void {
    if (this.samplingRequestInFlight) {
      this.samplingQueued = true;
      return;
    }
    if (this.dslMode) {
      if (this.width < 2) return;
      this.revision += 1;
      this.worker.postMessage({
        kind: "desmos-dsl",
        revision: this.revision,
        source: this.dslSource,
        xMin: this.viewport.xMin,
        xMax: this.viewport.xMax,
        yMin: this.viewport.yMin,
        yMax: this.viewport.yMax,
        sliderValues: this.sliderValues,
        useDocumentBounds: shouldUseDocumentBoundsForDslSampling(
          this.applyDslBounds,
          this.is3dMode,
          this.axes,
        ),
        sampleCount: Math.min(4096, Math.max(512, Math.ceil(this.width * 1.5))),
        is3d: this.is3dMode,
        xLogScale: this.is3dMode ? this.axes.xLogScale : this.axisScales.x === "log",
        yLogScale: this.is3dMode ? this.axes.yLogScale : this.axisScales.y === "log",
        zLogScale: this.is3dMode && this.axes.zLogScale,
        plane: this.plane,
      });
      this.samplingRequestInFlight = true;
      return;
    }
    const expressions = this.expressions.filter(
      (expression) => !expression.point && !expression.tableSeries,
    );
    if (expressions.length === 0 || this.width < 2) {
      this.samples.clear();
      this.onDiagnostics(new Map());
      this.onExpressionVariables([]);
      this.draw();
      this.settleRenderWaiters();
      return;
    }
    this.revision += 1;
    this.worker.postMessage({
      revision: this.revision,
      expressions: expressions.map(({ id, latex, visible }) => ({ id, latex, visible })),
      xMin: this.viewport.xMin,
      xMax: this.viewport.xMax,
      yMin: this.viewport.yMin,
      yMax: this.viewport.yMax,
      sampleCount: Math.min(4096, Math.max(512, Math.ceil(this.width * 1.5))),
      sliderValues: this.expressionSliderValues,
      is3d: this.is3dMode,
      xLogScale: this.is3dMode && this.axes.xLogScale,
      yLogScale: this.is3dMode && this.axes.yLogScale,
      zLogScale: this.is3dMode && this.axes.zLogScale,
      plane: this.plane,
    });
    this.samplingRequestInFlight = true;
  }

  private cancelPendingSampling(): void {
    if (this.pendingTimer !== undefined) {
      window.clearTimeout(this.pendingTimer);
      this.pendingTimer = undefined;
    }
    if (this.pendingSamplingFrame !== undefined) {
      window.cancelAnimationFrame(this.pendingSamplingFrame);
      this.pendingSamplingFrame = undefined;
    }
  }

  private draw(): void {
    this.changed();
    if (this.is3dMode) {
      this.canvas.hidden = true;
      this.figureView.hidden = true;
      if (!this.plot3d) return;
      const graphSamples = new Map<string, Plot3DSample>();
      for (const [id, samples] of this.samples) graphSamples.set(id, { samples });
      for (const [id, path] of this.pathSamples) {
        graphSamples.set(id, { ...graphSamples.get(id), path });
      }
      for (const [id, surface] of this.surfaceSamples) {
        graphSamples.set(id, { ...graphSamples.get(id), surface: surface.surface });
      }
      this.plot3d.setGraph(
        this.expressions as Plot3DExpression[],
        graphSamples,
        this.viewport,
        this.plane,
        this.axes,
        this.dslBounds,
      );
      if (this.pendingCameraState) {
        this.plot3d.setCameraState(this.pendingCameraState);
        this.pendingCameraState = undefined;
      }
      return;
    }
    const usesFigureView =
      this.figureLayout.rows * this.figureLayout.columns > 1 ||
      this.axisScales.x !== "linear" ||
      this.axisScales.y !== "linear";
    if (usesFigureView) {
      this.canvas.hidden = true;
      this.figureView.hidden = false;
      const { svg } = this.exportFigure();
      const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
      if (parsed.querySelector("parsererror")) {
        this.onFatalError("The scientific figure could not be rendered.");
        return;
      }
      this.figureView.replaceChildren(document.importNode(parsed.documentElement, true));
      return;
    }
    this.canvas.hidden = false;
    this.figureView.hidden = true;
    const { context, width, height } = this;
    context.clearRect(0, 0, width, height);
    this.drawGrid();

    context.save();
    context.beginPath();
    context.rect(0, 0, width, height);
    context.clip();
    for (const expression of this.renderedExpressions()) {
      if (!expression.visible) continue;
      if (expression.variableName) continue;
      if (expression.text !== undefined) continue;
      if (expression.tableSeries) {
        const firstType = expression.tableSeries[0]?.statisticalType;
        if (
          firstType === "GROUPED_BAR" ||
          firstType === "STACKED_BAR" ||
          firstType === "FILL_BETWEEN"
        ) {
          this.drawStatisticalPrimitives(
            expression,
            combinedStatisticalPrimitives(expression.tableSeries),
          );
        } else {
          for (const series of expression.tableSeries) {
            this.drawTableSeries(expression, series);
          }
        }
        continue;
      }
      if (expression.point) {
        this.drawPoint(expression, expression.point);
        continue;
      }
      if (expression.vector) {
        if (expression.transformedVector) {
          this.drawVector(expression, expression.vector, true, false);
          this.drawVector(expression, expression.transformedVector, false, true);
        } else {
          this.drawVector(expression, expression.vector, false, true);
        }
        continue;
      }
      const region = this.regionSamples.get(expression.id);
      if (region) {
        this.drawRegion(region, expression);
        if (expression.showLabel && expression.label) {
          this.drawRegionLabel(region, expression);
        }
        continue;
      }
      const path = this.pathSamples.get(expression.id);
      if (path) {
        if (this.pathKinds.get(expression.id) === "sequence") {
          const pointExpression = { ...expression, showLabel: false };
          for (let index = 0; index + 1 < path.length; index += 2) {
            const x = path[index];
            const y = path[index + 1];
            if (Number.isFinite(x) && Number.isFinite(y)) {
              this.drawPoint(pointExpression, { x, y });
            }
          }
        } else {
          this.drawPathCurve(
            path,
            expression.color,
            expression.lineWidth,
            expression.lineStyle,
            expression.lineOpacity,
          );
        }
        if (expression.showLabel && expression.label) {
          this.drawPathLabel(path, expression);
        }
        continue;
      }
      const values = this.samples.get(expression.id);
      if (values) {
        this.drawCurve(
          values,
          expression.color,
          expression.lineWidth,
          expression.lineStyle,
          expression.lineOpacity,
          expression.independentVariable,
        );
        if (expression.showLabel && expression.label) {
          this.drawCurveLabel(values, expression, expression.independentVariable);
        }
      }
    }
    context.restore();
    if (this.showLegend) this.drawLegend();
    this.drawColorbar();
  }

  private drawRegion(region: RegionSample, expression: Expression): void {
    const { context, viewport, width, height } = this;
    const count = Math.min(
      region.xValues.length,
      region.lowerValues.length,
      region.upperValues.length,
    );
    if (count < 2) return;

    if (expression.fill !== false) {
      context.save();
      context.fillStyle = this.graphColor(expression.color);
      context.globalAlpha = expression.fillOpacity ?? 0.22;
      let segmentStart = -1;
      const fillSegment = (segmentEnd: number) => {
        if (segmentEnd - segmentStart < 1) return;
        const clampY = (value: number) => Math.max(viewport.yMin, Math.min(viewport.yMax, value));
        const lowerStart = worldToScreen(
          region.xValues[segmentStart],
          clampY(region.lowerValues[segmentStart]),
          viewport,
          width,
          height,
        );
        context.beginPath();
        context.moveTo(lowerStart.x, lowerStart.y);
        for (let index = segmentStart + 1; index <= segmentEnd; index += 1) {
          const point = worldToScreen(
            region.xValues[index],
            clampY(region.lowerValues[index]),
            viewport,
            width,
            height,
          );
          context.lineTo(point.x, point.y);
        }
        for (let index = segmentEnd; index >= segmentStart; index -= 1) {
          const point = worldToScreen(
            region.xValues[index],
            clampY(region.upperValues[index]),
            viewport,
            width,
            height,
          );
          context.lineTo(point.x, point.y);
        }
        context.closePath();
        context.fill();
      };

      for (let index = 0; index <= count; index += 1) {
        const valid = index < count &&
          Number.isFinite(region.xValues[index]) &&
          Number.isFinite(region.lowerValues[index]) &&
          Number.isFinite(region.upperValues[index]) &&
          region.lowerValues[index] <= region.upperValues[index];
        if (valid) {
          if (segmentStart < 0) segmentStart = index;
        } else if (segmentStart >= 0) {
          fillSegment(index - 1);
          segmentStart = -1;
        }
      }
      context.restore();
    }

    const drawBoundary = (
      values: Float64Array,
      visible: boolean,
      inclusive: boolean,
    ) => {
      if (!visible) return;
      const boundary = Float64Array.from(values, (value) =>
        Number.isFinite(value) && viewport.yMin <= value && value <= viewport.yMax
          ? value
          : Number.NaN,
      );
      this.drawCurve(
        boundary,
        expression.color,
        expression.lineWidth,
        inclusive ? expression.lineStyle : "DASHED",
        expression.lineOpacity,
      );
    };
    drawBoundary(region.lowerValues, region.lowerBoundary, region.lowerInclusive);
    drawBoundary(region.upperValues, region.upperBoundary, region.upperInclusive);
  }

  private drawRegionLabel(region: RegionSample, expression: Expression): void {
    const { viewport, width, height } = this;
    const values = region.lowerBoundary ? region.lowerValues : region.upperValues;
    const index = Math.floor(values.length / 2);
    if (!Number.isFinite(values[index])) return;
    const point = worldToScreen(region.xValues[index], values[index], viewport, width, height);
    this.drawLabel(
      expression.label ?? expression.id,
      point.x,
      point.y,
      expression.labelOrientation ?? "DEFAULT",
      expression.labelScale ?? 1,
      expression.color,
      0,
      { arrow: expression.labelArrow, offset: expression.labelOffset },
    );
  }

  private drawGrid(): void {
    const { context, width, height, viewport, settings } = this;
    const theme = getFigureThemeColors(this.getFigureTheme());
    context.fillStyle = theme.background;
    context.fillRect(0, 0, width, height);
    if (this.polarMode) {
      this.drawPolarGrid(theme);
      return;
    }

    const targetXCount = Math.max(3, width / 86);
    const targetYCount = Math.max(3, height / 62);
    const xTicks = getTickPositions(viewport.xMin, viewport.xMax, this.xAxisOptions, targetXCount);
    const yTicks = getTickPositions(viewport.yMin, viewport.yMax, this.yAxisOptions, targetYCount);
    const xMinorTicks = this.xAxisOptions.minorTicks
      ? getMinorTickPositions(xTicks, viewport.xMin, viewport.xMax, this.xAxisOptions.minorTickCount ?? 4)
      : [];
    const yMinorTicks = this.yAxisOptions.minorTicks
      ? getMinorTickPositions(yTicks, viewport.yMin, viewport.yMax, this.yAxisOptions.minorTickCount ?? 4)
      : [];

    context.lineWidth = 1;
    context.strokeStyle = theme.grid;
    context.fillStyle = theme.text;
    context.font = "11px ui-sans-serif, system-ui, sans-serif";

    if (this.showGrid) {
      context.beginPath();
      for (const x of xTicks) {
        const point = worldToScreen(x, 0, viewport, width, height);
        context.moveTo(point.x, 0);
        context.lineTo(point.x, height);
      }
      for (const y of yTicks) {
        const point = worldToScreen(0, y, viewport, width, height);
        context.moveTo(0, point.y);
        context.lineTo(width, point.y);
      }
      context.stroke();
    }

    context.strokeStyle = theme.axis;
    context.lineWidth = 1.3;
    context.beginPath();
    let axisY: number | undefined;
    let axisX: number | undefined;
    if (this.showAxes && viewport.yMin <= 0 && viewport.yMax >= 0) {
      axisY = worldToScreen(0, 0, viewport, width, height).y;
      context.moveTo(0, axisY);
      context.lineTo(width, axisY);
    }
    if (this.showAxes && viewport.xMin <= 0 && viewport.xMax >= 0) {
      axisX = worldToScreen(0, 0, viewport, width, height).x;
      context.moveTo(axisX, 0);
      context.lineTo(axisX, height);
    }
    context.stroke();
    if (this.showAxes) this.drawAxisArrows(axisX, axisY);

    if (this.showFrame) {
      context.strokeStyle = theme.axis;
      context.lineWidth = 1;
      context.strokeRect(0.5, 0.5, width - 1, height - 1);
    }

    // Draw major ticks
    if (this.tickDirection !== "none") {
      const tickSize = 4;
      const horizontalAxisY = axisY ?? height;
      const verticalAxisX = axisX ?? 0;
      context.strokeStyle = theme.axis;
      context.lineWidth = 1;
      context.beginPath();
      for (const x of xTicks) {
        if (x === 0) continue;
        const px = worldToScreen(x, 0, viewport, width, height).x;
        const edgeY = this.tickDirection === "inside"
          ? horizontalAxisY - tickSize
          : horizontalAxisY + tickSize;
        context.moveTo(px, horizontalAxisY);
        context.lineTo(px, edgeY);
      }
      for (const y of yTicks) {
        if (y === 0) continue;
        const py = worldToScreen(0, y, viewport, width, height).y;
        const edgeX = this.tickDirection === "inside"
          ? verticalAxisX + tickSize
          : verticalAxisX - tickSize;
        context.moveTo(verticalAxisX, py);
        context.lineTo(edgeX, py);
      }
      context.stroke();
    }

    // Draw minor ticks
    if (this.tickDirection !== "none" && (xMinorTicks.length > 0 || yMinorTicks.length > 0)) {
      const minorTickSize = 2;
      const horizontalAxisY = axisY ?? height;
      const verticalAxisX = axisX ?? 0;
      context.strokeStyle = theme.axis;
      context.lineWidth = 0.5;
      context.beginPath();
      for (const x of xMinorTicks) {
        if (x === 0) continue;
        const px = worldToScreen(x, 0, viewport, width, height).x;
        const edgeY = this.tickDirection === "inside"
          ? horizontalAxisY - minorTickSize
          : horizontalAxisY + minorTickSize;
        context.moveTo(px, horizontalAxisY);
        context.lineTo(px, edgeY);
      }
      for (const y of yMinorTicks) {
        if (y === 0) continue;
        const py = worldToScreen(0, y, viewport, width, height).y;
        const edgeX = this.tickDirection === "inside"
          ? verticalAxisX + minorTickSize
          : verticalAxisX - minorTickSize;
        context.moveTo(verticalAxisX, py);
        context.lineTo(edgeX, py);
      }
      context.stroke();
    }

    // Draw spines
    if (this.spines.length > 0) {
      for (const spine of this.spines) {
        if (!spine.visible) continue;
        const style = spine.style ?? { color: theme.axis, width: 1, dash: "SOLID" };
        context.strokeStyle = style.color;
        context.lineWidth = style.width;
        if (style.dash === "DASHED") {
          context.setLineDash([style.width * 6, style.width * 4]);
        } else if (style.dash === "DOTTED") {
          context.setLineDash([style.width, style.width * 2]);
        } else {
          context.setLineDash([]);
        }
        context.beginPath();
        let x1: number, y1: number, x2: number, y2: number;
        switch (spine.side) {
          case "bottom":
            y1 = y2 = worldToScreen(0, viewport.yMin, viewport, width, height).y;
            x1 = worldToScreen(viewport.xMin, 0, viewport, width, height).x;
            x2 = worldToScreen(viewport.xMax, 0, viewport, width, height).x;
            break;
          case "top":
            y1 = y2 = worldToScreen(0, viewport.yMax, viewport, width, height).y;
            x1 = worldToScreen(viewport.xMin, 0, viewport, width, height).x;
            x2 = worldToScreen(viewport.xMax, 0, viewport, width, height).x;
            break;
          case "left":
            x1 = x2 = worldToScreen(viewport.xMin, 0, viewport, width, height).x;
            y1 = worldToScreen(0, viewport.yMin, viewport, width, height).y;
            y2 = worldToScreen(0, viewport.yMax, viewport, width, height).y;
            break;
          case "right":
            x1 = x2 = worldToScreen(viewport.xMax, 0, viewport, width, height).x;
            y1 = worldToScreen(0, viewport.yMin, viewport, width, height).y;
            y2 = worldToScreen(0, viewport.yMax, viewport, width, height).y;
            break;
        }
        context.moveTo(x1, y1);
        context.lineTo(x2, y2);
        context.stroke();
      }
      context.setLineDash([]);
    }

    context.textAlign = "left";
    context.textBaseline = "top";
    const xLabelY = axisY === undefined
      ? height - 16
      : Math.min(height - 16, Math.max(4, (axisY ?? height) + 5));
    for (const x of xTicks) {
      if (xTicks.length > 1 && Math.abs(x - xTicks[0]) < (xTicks[1] - xTicks[0]) / 2) continue;
      const px = worldToScreen(x, 0, viewport, width, height).x;
      context.fillText(formatTick(x, this.xAxisOptions), px + 4, xLabelY);
    }
    context.textAlign = "right";
    const yLabelX = axisX === undefined ? 24 : Math.max(24, (axisX ?? 0) - 6);
    for (const y of yTicks) {
      if (yTicks.length > 1 && Math.abs(y - yTicks[0]) < (yTicks[1] - yTicks[0]) / 2) continue;
      const py = worldToScreen(0, y, viewport, width, height).y;
      context.fillText(formatTick(y, this.yAxisOptions), yLabelX, Math.min(height - 16, Math.max(4, py - 7)));
    }
    this.drawAxisLabels(axisX, axisY);
  }

  private drawPolarGrid(theme: ReturnType<typeof getFigureThemeColors>): void {
    const { context, width, height, viewport } = this;
    const radius = Math.max(
      0,
      Math.min(-viewport.xMin, viewport.xMax, -viewport.yMin, viewport.yMax),
    );
    if (radius <= 0) return;
    const center = worldToScreen(0, 0, viewport, width, height);
    const pixelsPerUnit = width / (viewport.xMax - viewport.xMin);
    const radiusPixels = radius * pixelsPerUnit;
    const step = tickStep(radius / 5);
    context.lineWidth = 1;
    context.font = "11px ui-sans-serif, system-ui, sans-serif";
    if (this.showGrid) {
      context.strokeStyle = theme.grid;
      context.fillStyle = theme.text;
      context.beginPath();
      for (let value = step; value <= radius + step * 1e-8; value += step) {
        context.moveTo(center.x + value * pixelsPerUnit, center.y);
        context.arc(center.x, center.y, value * pixelsPerUnit, 0, 2 * Math.PI);
      }
      for (let angle = 0; angle < 360; angle += 30) {
        const radians = angle * Math.PI / 180;
        context.moveTo(center.x, center.y);
        context.lineTo(
          center.x + Math.cos(radians) * radiusPixels,
          center.y - Math.sin(radians) * radiusPixels,
        );
      }
      context.stroke();
      context.textAlign = "left";
      context.textBaseline = "top";
      for (let value = step; value <= radius + step * 1e-8; value += step) {
        const y = center.y - value * pixelsPerUnit;
        context.fillText(formatTick(value), center.x + 4, Math.max(2, y + 2));
      }
      context.textAlign = "center";
      context.textBaseline = "middle";
      for (let angle = 0; angle < 360; angle += 30) {
        const radians = angle * Math.PI / 180;
        const labelRadius = Math.max(0, radiusPixels - 14);
        context.fillText(
          `${angle}°`,
          center.x + Math.cos(radians) * labelRadius,
          center.y - Math.sin(radians) * labelRadius,
        );
      }
    }
    if (this.showAxes) {
      context.strokeStyle = theme.axis;
      context.lineWidth = 1.3;
      context.beginPath();
      context.moveTo(center.x, center.y);
      context.lineTo(center.x + radiusPixels, center.y);
      context.moveTo(center.x, center.y);
      context.lineTo(center.x, center.y - radiusPixels);
      context.stroke();
    }
    if (this.showFrame) {
      context.strokeStyle = theme.axis;
      context.lineWidth = 1;
      context.strokeRect(0.5, 0.5, width - 1, height - 1);
    }
    context.fillStyle = theme.text;
    context.font = "12px ui-sans-serif, system-ui, sans-serif";
    context.textAlign = "right";
    context.textBaseline = "bottom";
    context.fillText("θ (degrees)", width - 8, height - 8);
    context.textAlign = "left";
    context.textBaseline = "top";
    context.fillText("r", center.x + 7, Math.max(4, center.y - radiusPixels + 6));
  }

  private drawLegend(): void {
    const items = figureLegendItems(this.renderedExpressions());
    if (items.length === 0) return;
    const { context, width } = this;
    context.save();
    context.font = "12px ui-sans-serif, system-ui, sans-serif";
    const boxWidth = Math.min(
      220,
      Math.max(108, ...items.map((item) => context.measureText(item.label).width + 54)),
    );
    const boxHeight = items.length * 19 + 10;
    const x = width - boxWidth - 12;
    const y = 12;
    const theme = getFigureThemeColors(this.getFigureTheme());
    context.fillStyle = theme.background;
    context.globalAlpha = 0.94;
    context.fillRect(x, y, boxWidth, boxHeight);
    context.globalAlpha = 1;
    context.strokeStyle = theme.axis;
    context.lineWidth = 0.7;
    context.strokeRect(x, y, boxWidth, boxHeight);
    context.textBaseline = "middle";
    context.textAlign = "left";
    items.forEach((item, index) => {
      const centerY = y + 15 + index * 19;
      context.strokeStyle = this.graphColor(item.color);
      context.lineWidth = item.width;
      context.setLineDash(
        item.dash === "DASHED"
          ? [item.width * 6, item.width * 4]
          : item.dash === "DOTTED"
            ? [item.width, item.width * 2]
            : [],
      );
      context.beginPath();
      context.moveTo(x + 8, centerY);
      context.lineTo(x + 30, centerY);
      context.stroke();
      context.setLineDash([]);
      if (item.marker) {
        context.fillStyle = this.graphColor(item.color);
        context.beginPath();
        context.arc(x + 19, centerY, 3, 0, Math.PI * 2);
        context.fill();
      }
      context.fillStyle = theme.text;
      context.fillText(item.label, x + 36, centerY);
    });
    context.restore();
  }

  private drawColorbar(): void {
    const colorbar = figureColorbar(this.renderedExpressions());
    if (!colorbar) return;
    const { context, width, height } = this;
    const barHeight = Math.min(120, Math.max(48, height * 0.25));
    const x = width - 34;
    const y = Math.max(8, height - barHeight - 28);
    const theme = getFigureThemeColors(this.getFigureTheme());
    const gradient = context.createLinearGradient(0, y + barHeight, 0, y);
    colorMapGradient(colorbar.colorMap).forEach((color, index, colors) => {
      gradient.addColorStop(index / (colors.length - 1), this.graphColor(color));
    });
    context.save();
    context.font = "10px ui-sans-serif, system-ui, sans-serif";
    context.textAlign = "right";
    context.textBaseline = "middle";
    context.fillStyle = theme.background;
    context.globalAlpha = 0.94;
    context.fillRect(x - 34, y - 18, 68, barHeight + 36);
    context.globalAlpha = 1;
    context.fillStyle = gradient;
    context.fillRect(x, y, 12, barHeight);
    context.strokeStyle = theme.axis;
    context.lineWidth = 0.7;
    context.strokeRect(x, y, 12, barHeight);
    context.fillStyle = theme.text;
    context.fillText(colorbar.label, x - 5, y - 8);
    context.fillText(formatTick(colorbar.max), x - 5, y + 3);
    context.fillText(formatTick(colorbar.min), x - 5, y + barHeight - 2);
    context.restore();
  }

  private drawAxisArrows(axisX: number | undefined, axisY: number | undefined): void {
    const { context, width, height, settings } = this;
    context.save();
    context.fillStyle = getFigureThemeColors(this.getFigureTheme()).axis;

    if (axisY !== undefined) {
      const mode = settings.xAxisArrowMode ?? "NONE";
      if (mode === "POSITIVE" || mode === "BOTH") {
        this.drawArrowHead(width - 2, axisY, "right");
      }
      if (mode === "BOTH") this.drawArrowHead(2, axisY, "left");
    }
    if (axisX !== undefined) {
      const mode = settings.yAxisArrowMode ?? "NONE";
      if (mode === "POSITIVE" || mode === "BOTH") {
        this.drawArrowHead(axisX, 2, "up");
      }
      if (mode === "BOTH") this.drawArrowHead(axisX, height - 2, "down");
    }
    context.restore();
  }

  private drawArrowHead(
    x: number,
    y: number,
    direction: "left" | "right" | "up" | "down",
  ): void {
    const { context } = this;
    const size = 6;
    context.beginPath();
    if (direction === "right") {
      context.moveTo(x, y);
      context.lineTo(x - size, y - size / 2);
      context.lineTo(x - size, y + size / 2);
    } else if (direction === "left") {
      context.moveTo(x, y);
      context.lineTo(x + size, y - size / 2);
      context.lineTo(x + size, y + size / 2);
    } else if (direction === "up") {
      context.moveTo(x, y);
      context.lineTo(x - size / 2, y + size);
      context.lineTo(x + size / 2, y + size);
    } else {
      context.moveTo(x, y);
      context.lineTo(x - size / 2, y - size);
      context.lineTo(x + size / 2, y - size);
    }
    context.closePath();
    context.fill();
  }

  private drawVector(
    expression: Expression,
    vector: { x: number; y: number },
    subdued: boolean,
    showLabel: boolean,
  ): void {
    const { context, width, height, viewport } = this;
    const origin = worldToScreen(0, 0, viewport, width, height);
    const tip = worldToScreen(vector.x, vector.y, viewport, width, height);
    const dx = tip.x - origin.x;
    const dy = tip.y - origin.y;
    const length = Math.hypot(dx, dy);

    context.save();
    context.strokeStyle = this.graphColor(expression.color);
    context.fillStyle = this.graphColor(expression.color);
    context.lineWidth = expression.lineWidth ?? 2;
    context.globalAlpha = (expression.lineOpacity ?? 1) * (subdued ? 0.4 : 1);
    context.setLineDash(
      subdued
        ? [5, 4]
        : expression.lineStyle === "DASHED"
          ? [6, 4]
          : expression.lineStyle === "DOTTED"
            ? [2, 3]
            : [],
    );
    if (length === 0) {
      context.beginPath();
      context.arc(tip.x, tip.y, 3, 0, Math.PI * 2);
      context.fill();
    } else {
      context.beginPath();
      context.moveTo(origin.x, origin.y);
      context.lineTo(tip.x, tip.y);
      context.stroke();
      this.drawVectorArrowHead(tip.x, tip.y, dx, dy);
    }
    context.restore();

    if (showLabel && expression.showLabel && expression.label) {
      this.drawLabel(
        expression.label,
        tip.x,
        tip.y,
        expression.labelOrientation ?? "DEFAULT",
        expression.labelScale ?? 1,
        expression.color,
        0,
        { arrow: expression.labelArrow, offset: expression.labelOffset },
      );
    }
  }

  private drawVectorArrowHead(tipX: number, tipY: number, dx: number, dy: number): void {
    const { context } = this;
    const angle = Math.atan2(dy, dx);
    const size = 8;
    const wingAngle = 0.48;
    context.beginPath();
    context.moveTo(tipX, tipY);
    context.lineTo(
      tipX - size * Math.cos(angle - wingAngle),
      tipY - size * Math.sin(angle - wingAngle),
    );
    context.lineTo(
      tipX - size * Math.cos(angle + wingAngle),
      tipY - size * Math.sin(angle + wingAngle),
    );
    context.closePath();
    context.fill();
  }

  private drawAxisLabels(axisX: number | undefined, axisY: number | undefined): void {
    const { context, width, height } = this;
    context.save();
    context.fillStyle = getFigureThemeColors(this.getFigureTheme()).text;
    context.font = "11px ui-sans-serif, system-ui, sans-serif";

    if (this.settings.xAxisLabel) {
      const y = axisY ?? height - 10;
      context.textAlign = "right";
      context.textBaseline = "bottom";
      context.fillText(
        this.settings.xAxisLabel,
        width - 8,
        Math.min(height - 8, Math.max(14, y - 6)),
      );
    }
    if (this.settings.yAxisLabel) {
      const x = axisX ?? 8;
      context.textAlign = "left";
      context.textBaseline = "top";
      context.fillText(this.settings.yAxisLabel, Math.min(width - 8, Math.max(8, x + 6)), 8);
    }
    context.restore();
  }

  private getFigureTheme(): FigureTheme {
    if (this.forcedFigureTheme) return this.figureTheme;
    if (this.darkInterface) return "night";
    switch (this.settings.theme) {
      case "NIGHT": return "night";
      case "MONOCHROME": return "monochrome";
      case "PAPER": return "paper";
      default: return this.figureTheme;
    }
  }

  private graphColor(color: string): string {
    return this.getFigureTheme() === "night" ? lightenGraphColor(color) : color;
  }

  private drawTableSeries(expression: Expression, series: NativeTableSeries): void {
    if (!series.visible) return;
    const color = series.color ?? expression.color ?? "#14748a";
    if (series.statisticalType) {
      this.drawStatisticalPrimitives(
        expression,
        scientificPlotPrimitives(
          { ...series, color },
          this.viewport.xMax - this.viewport.xMin,
          this.axisScales.y === "log" ? this.viewport.yMin : 0,
          this.viewport.yMax - this.viewport.yMin,
          this.width / this.height,
        ),
      );
      return;
    }
    if (series.xErrors || series.yErrors) {
      const { context, width, height, viewport } = this;
      context.save();
      context.beginPath();
      context.strokeStyle = this.graphColor(color);
      context.lineWidth = series.lineWidth ?? 1.5;
      context.globalAlpha = series.lineOpacity ?? 1;
      context.lineCap = "butt";
      const capSize = 4;
      for (const [index, point] of series.points.entries()) {
        const xError = series.xErrors?.[index] ?? 0;
        const yError = series.yErrors?.[index] ?? 0;
        const center = worldToScreen(
          point.x,
          point.y,
          viewport,
          width,
          height,
          this.axisScales,
        );
        if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) continue;
        if (yError > 0) {
          const lower = worldToScreen(
            point.x,
            point.y - yError,
            viewport,
            width,
            height,
            this.axisScales,
          );
          const upper = worldToScreen(
            point.x,
            point.y + yError,
            viewport,
            width,
            height,
            this.axisScales,
          );
          if ([lower.x, lower.y, upper.x, upper.y].every(Number.isFinite)) {
            context.moveTo(center.x, lower.y);
            context.lineTo(center.x, upper.y);
            context.moveTo(center.x - capSize, lower.y);
            context.lineTo(center.x + capSize, lower.y);
            context.moveTo(center.x - capSize, upper.y);
            context.lineTo(center.x + capSize, upper.y);
          }
        }
        if (xError > 0) {
          const lower = worldToScreen(
            point.x - xError,
            point.y,
            viewport,
            width,
            height,
            this.axisScales,
          );
          const upper = worldToScreen(
            point.x + xError,
            point.y,
            viewport,
            width,
            height,
            this.axisScales,
          );
          if ([lower.x, lower.y, upper.x, upper.y].every(Number.isFinite)) {
            context.moveTo(lower.x, center.y);
            context.lineTo(upper.x, center.y);
            context.moveTo(lower.x, center.y - capSize);
            context.lineTo(lower.x, center.y + capSize);
            context.moveTo(upper.x, center.y - capSize);
            context.lineTo(upper.x, center.y + capSize);
          }
        }
      }
      context.stroke();
      context.restore();
    }
    const plotType = series.plotType ?? "LINE";
    if (plotType === "STEM") {
      const { context, width, height, viewport } = this;
      const baseline = this.axisScales.y === "log" ? viewport.yMin : 0;
      context.save();
      context.beginPath();
      context.strokeStyle = this.graphColor(color);
      context.lineWidth = series.lineWidth ?? 2.5;
      context.globalAlpha = series.lineOpacity ?? 1;
      for (const point of series.points) {
        const start = worldToScreen(
          point.x,
          baseline,
          viewport,
          width,
          height,
          this.axisScales,
        );
        const end = worldToScreen(
          point.x,
          point.y,
          viewport,
          width,
          height,
          this.axisScales,
        );
        if (![start.x, start.y, end.x, end.y].every(Number.isFinite)) continue;
        context.moveTo(start.x, start.y);
        context.lineTo(end.x, end.y);
      }
      context.stroke();
      context.restore();
    } else if (series.showLines && series.points.length > 1) {
      const { context, width, height, viewport } = this;
      const lineWidth = series.lineWidth ?? 2.5;
      context.save();
      context.beginPath();
      context.strokeStyle = this.graphColor(color);
      context.lineWidth = lineWidth;
      context.globalAlpha = series.lineOpacity ?? 1;
      context.lineJoin = "round";
      context.lineCap = series.lineStyle === "DOTTED" ? "round" : "butt";
      context.setLineDash(
        series.lineStyle === "DASHED"
          ? [lineWidth * 6, lineWidth * 4]
          : series.lineStyle === "DOTTED"
            ? [lineWidth, lineWidth * 2]
            : [],
      );
      let penDown = false;
      const linePoints = plotType === "STEP"
        ? expandStepPoints(series.points, series.stepWhere)
        : series.points;
      for (const point of linePoints) {
        const position = worldToScreen(point.x, point.y, viewport, width, height);
        if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
          penDown = false;
          continue;
        }
        if (penDown) context.lineTo(position.x, position.y);
        else context.moveTo(position.x, position.y);
        penDown = true;
      }
      context.stroke();
      context.restore();
    }
    if (series.showPoints) {
      const colorScale = tableColorScale(series);
      for (const point of series.points) {
        this.drawPoint({
          ...expression,
          color: colorForTablePoint(point, colorScale) ?? color,
          visible: true,
          pointStyle: series.pointStyle ?? expression.pointStyle,
          pointSize: series.pointSize ?? expression.pointSize,
          pointOpacity: series.pointOpacity ?? expression.pointOpacity,
        }, point);
      }
    }
  }

  private drawCurve(
    values: Float64Array,
    color: string,
    lineWidth = 2.5,
    lineStyle: "SOLID" | "DASHED" | "DOTTED" = "SOLID",
    lineOpacity = 1,
    independentVariable: "x" | "y" = "x",
  ): void {
    const { context, width, height, viewport } = this;
    const rangeMin = independentVariable === "y" ? viewport.yMin : viewport.xMin;
    const rangeMax = independentVariable === "y" ? viewport.yMax : viewport.xMax;
    const step = (rangeMax - rangeMin) / (values.length - 1);
    context.save();
    context.beginPath();
    context.strokeStyle = this.graphColor(color);
    context.lineWidth = lineWidth;
    context.globalAlpha = lineOpacity;
    context.lineJoin = "round";
    context.lineCap = lineStyle === "DOTTED" ? "round" : "butt";
    context.setLineDash(
      lineStyle === "DASHED"
        ? [lineWidth * 6, lineWidth * 4]
        : lineStyle === "DOTTED"
          ? [lineWidth, lineWidth * 2]
          : [],
    );
    let penDown = false;
    let lastDependentCoordinate = 0;
    for (let index = 0; index < values.length; index += 1) {
      const value = values[index];
      if (!Number.isFinite(value)) {
        penDown = false;
        continue;
      }
      const independentValue = rangeMin + index * step;
      const point =
        independentVariable === "y"
          ? worldToScreen(value, independentValue, viewport, width, height)
          : worldToScreen(independentValue, value, viewport, width, height);
      const dependentCoordinate = independentVariable === "y" ? point.x : point.y;
      const dependentLimit = independentVariable === "y" ? width : height;
      if (
        !Number.isFinite(dependentCoordinate) ||
        dependentCoordinate < -dependentLimit * 8 ||
        dependentCoordinate > dependentLimit * 9
      ) {
        penDown = false;
        continue;
      }
      if (
        penDown &&
        Math.abs(dependentCoordinate - lastDependentCoordinate) > dependentLimit * 0.5
      ) {
        penDown = false;
      }
      if (penDown) context.lineTo(point.x, point.y);
      else context.moveTo(point.x, point.y);
      lastDependentCoordinate = dependentCoordinate;
      penDown = true;
    }
    context.stroke();
    context.restore();
  }

  private drawPathCurve(
    path: Float64Array,
    color: string,
    lineWidth = 2.5,
    lineStyle: "SOLID" | "DASHED" | "DOTTED" = "SOLID",
    lineOpacity = 1,
  ): void {
    const { context, width, height, viewport } = this;
    context.save();
    context.beginPath();
    context.strokeStyle = this.graphColor(color);
    context.lineWidth = lineWidth;
    context.globalAlpha = lineOpacity;
    context.lineJoin = "round";
    context.lineCap = lineStyle === "DOTTED" ? "round" : "butt";
    context.setLineDash(
      lineStyle === "DASHED"
        ? [lineWidth * 6, lineWidth * 4]
        : lineStyle === "DOTTED"
          ? [lineWidth, lineWidth * 2]
          : [],
    );
    let penDown = false;
    let previous: { x: number; y: number } | undefined;
    for (let index = 0; index + 1 < path.length; index += 2) {
      const x = path[index];
      const y = path[index + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        penDown = false;
        previous = undefined;
        continue;
      }
      const point = worldToScreen(x, y, viewport, width, height);
      if (
        point.x < -width * 8 ||
        point.x > width * 9 ||
        point.y < -height * 8 ||
        point.y > height * 9
      ) {
        penDown = false;
        previous = undefined;
        continue;
      }
      if (
        previous &&
        Math.hypot(point.x - previous.x, point.y - previous.y) >
          Math.hypot(width, height) * 0.5
      ) {
        penDown = false;
      }
      if (penDown) context.lineTo(point.x, point.y);
      else context.moveTo(point.x, point.y);
      previous = point;
      penDown = true;
    }
    context.stroke();
    context.restore();
  }

  private drawPathLabel(path: Float64Array, expression: Expression): void {
    const { width, height, viewport } = this;
    let labelPosition: { x: number; y: number } | undefined;
    let nearestCenter = Number.POSITIVE_INFINITY;
    for (let index = 0; index + 1 < path.length; index += 2) {
      const x = path[index];
      const y = path[index + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const position = worldToScreen(x, y, viewport, width, height);
      if (
        position.x < 40 ||
        position.x > width - 40 ||
        position.y < 20 ||
        position.y > height - 20
      ) {
        continue;
      }
      const centerDistance = Math.abs(position.x - width / 2) + Math.abs(position.y - height / 2);
      if (centerDistance < nearestCenter) {
        nearestCenter = centerDistance;
        labelPosition = position;
      }
    }
    if (!labelPosition) return;
    this.drawLabel(
      expression.label ?? expression.id,
      labelPosition.x,
      labelPosition.y,
      expression.labelOrientation ?? "DEFAULT",
      expression.labelScale ?? 1,
      expression.color,
      0,
      { arrow: expression.labelArrow, offset: expression.labelOffset },
    );
  }

  private drawStatisticalPrimitives(
    expression: Expression,
    primitives: FigurePrimitive[],
  ): void {
    const { context, width, height, viewport } = this;
    for (const primitive of primitives) {
      if (primitive.kind === "polygon") {
        const points = primitive.points.map((point) =>
          worldToScreen(point.x, point.y, viewport, width, height, this.axisScales),
        );
        if (points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
          continue;
        }
        context.save();
        context.beginPath();
        context.moveTo(points[0].x, points[0].y);
        for (const point of points.slice(1)) context.lineTo(point.x, point.y);
        context.closePath();
        context.fillStyle = this.graphColor(primitive.style.color);
        context.globalAlpha = primitive.fillOpacity * (primitive.style.opacity ?? 1);
        context.fill();
        context.globalAlpha = primitive.style.opacity ?? 1;
        context.strokeStyle = this.graphColor(primitive.style.color);
        context.lineWidth = primitive.style.width;
        context.stroke();
        context.restore();
      } else if (primitive.kind === "text") {
        const position = worldToScreen(
          primitive.point.x,
          primitive.point.y,
          viewport,
          width,
          height,
          this.axisScales,
        );
        if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) continue;
        context.save();
        context.fillStyle = this.graphColor(primitive.color);
        context.font = "12px system-ui, sans-serif";
        context.textAlign = primitive.orientation === "LEFT"
          ? "right"
          : primitive.orientation === "RIGHT" ? "left" : "center";
        context.textBaseline = primitive.orientation === "BELOW" ? "top" : "middle";
        context.fillText(
          primitive.text,
          position.x + (primitive.offset?.x ?? 0),
          position.y + (primitive.offset?.y ?? 0),
        );
        context.restore();
      } else if (primitive.kind === "line") {
        context.save();
        context.beginPath();
        context.strokeStyle = this.graphColor(primitive.style.color);
        context.lineWidth = primitive.style.width;
        context.globalAlpha = primitive.style.opacity ?? 1;
        context.setLineDash(
          primitive.style.dash === "DASHED"
            ? [primitive.style.width * 6, primitive.style.width * 4]
            : primitive.style.dash === "DOTTED"
              ? [primitive.style.width, primitive.style.width * 2]
              : [],
        );
        context.lineCap = primitive.style.dash === "DOTTED" ? "round" : "butt";
        context.beginPath();
        let started = false;
        for (const point of primitive.points) {
          if (!point) {
            started = false;
            continue;
          }
          const position = worldToScreen(
            point.x,
            point.y,
            viewport,
            width,
            height,
            this.axisScales,
          );
          if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
            started = false;
            continue;
          }
          if (started) context.lineTo(position.x, position.y);
          else context.moveTo(position.x, position.y);
          started = true;
        }
        context.stroke();
        context.restore();
      } else if (primitive.kind === "marker") {
        const position = worldToScreen(
          primitive.point.x,
          primitive.point.y,
          viewport,
          width,
          height,
          this.axisScales,
        );
        if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) continue;
        context.save();
        context.beginPath();
        context.arc(position.x, position.y, primitive.size / 2, 0, Math.PI * 2);
        context.strokeStyle = this.graphColor(primitive.style.color);
        context.lineWidth = primitive.style.width;
        context.globalAlpha = primitive.style.opacity ?? 1;
        context.stroke();
        context.restore();
      }
    }
    if (expression.showLabel && expression.label) {
      this.drawLabel(
        expression.label,
        width / 2,
        height / 2,
        expression.labelOrientation ?? "DEFAULT",
        expression.labelScale ?? 1,
        expression.color,
        0,
      );
    }
  }

  private drawPoint(expression: Expression, point: { x: number; y: number }): void {
    const { context, width, height, viewport } = this;
    const position = worldToScreen(point.x, point.y, viewport, width, height);
    const diameter = expression.pointSize ?? 9;
    const radius = diameter / 2;
    const style = expression.pointStyle ?? "POINT";

    context.save();
    context.strokeStyle = this.graphColor(expression.color);
    context.fillStyle = this.graphColor(expression.color);
    context.lineWidth = Math.max(1, diameter / 7);
    context.globalAlpha = expression.pointOpacity ?? 1;
    context.beginPath();

    if (style === "POINT" || style === "OPEN") {
      context.arc(position.x, position.y, radius, 0, Math.PI * 2);
      if (style === "POINT") context.fill();
      else context.stroke();
    } else if (style === "SQUARE") {
      context.fillRect(position.x - radius, position.y - radius, diameter, diameter);
    } else if (style === "CROSS" || style === "PLUS") {
      if (style === "CROSS") {
        context.moveTo(position.x - radius, position.y - radius);
        context.lineTo(position.x + radius, position.y + radius);
        context.moveTo(position.x - radius, position.y + radius);
        context.lineTo(position.x + radius, position.y - radius);
      } else {
        context.moveTo(position.x - radius, position.y);
        context.lineTo(position.x + radius, position.y);
        context.moveTo(position.x, position.y - radius);
        context.lineTo(position.x, position.y + radius);
      }
      context.stroke();
    } else {
      const vertices = style === "TRIANGLE" ? 3 : style === "DIAMOND" ? 4 : 10;
      const rotation = style === "DIAMOND" ? Math.PI / 4 : -Math.PI / 2;
      for (let index = 0; index < vertices; index += 1) {
        const vertexRadius = style === "STAR" && index % 2 === 1 ? radius * 0.45 : radius;
        const angle = rotation + (index * Math.PI * 2) / vertices;
        const x = position.x + Math.cos(angle) * vertexRadius;
        const y = position.y + Math.sin(angle) * vertexRadius;
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.closePath();
      context.fill();
    }
    context.restore();

    if (expression.showLabel && expression.label) {
      this.drawLabel(
        expression.label,
        position.x,
        position.y,
        expression.labelOrientation ?? "DEFAULT",
        expression.labelScale ?? 1,
        expression.color,
        radius,
        { arrow: expression.labelArrow, offset: expression.labelOffset },
      );
    }
  }

  private drawCurveLabel(
    values: Float64Array,
    expression: Expression,
    independentVariable: "x" | "y" = "x",
  ): void {
    const { width, height, viewport } = this;
    const rangeMin = independentVariable === "y" ? viewport.yMin : viewport.xMin;
    const rangeMax = independentVariable === "y" ? viewport.yMax : viewport.xMax;
    const step = (rangeMax - rangeMin) / (values.length - 1);
    let labelPosition: { x: number; y: number } | undefined;
    let nearestCenter = Number.POSITIVE_INFINITY;
    for (let index = 0; index < values.length; index += 1) {
      const value = values[index];
      if (!Number.isFinite(value)) continue;
      const independentValue = rangeMin + index * step;
      const position =
        independentVariable === "y"
          ? worldToScreen(value, independentValue, viewport, width, height)
          : worldToScreen(independentValue, value, viewport, width, height);
      if (
        position.x < 40 ||
        position.x > width - 40 ||
        position.y < 20 ||
        position.y > height - 20
      ) {
        continue;
      }
      const centerDistance = Math.abs(position.x - width / 2) + Math.abs(position.y - height / 2);
      if (centerDistance < nearestCenter) {
        nearestCenter = centerDistance;
        labelPosition = position;
      }
    }
    if (!labelPosition) return;
    this.drawLabel(
      expression.label ?? expression.id,
      labelPosition.x,
      labelPosition.y,
      expression.labelOrientation ?? "DEFAULT",
      expression.labelScale ?? 1,
      expression.color,
      0,
      { arrow: expression.labelArrow, offset: expression.labelOffset },
    );
  }

  private drawLabel(
    label: string,
    x: number,
    y: number,
    orientation: "DEFAULT" | "ABOVE" | "BELOW" | "LEFT" | "RIGHT",
    scale: number,
    color: string,
    offset = 0,
    annotation: { arrow?: boolean; offset?: { x: number; y: number } } = {},
  ): void {
    const { context } = this;
    const gap = offset + 5;
    context.save();
    context.fillStyle = this.graphColor(color);
    context.font = `${12 * scale}px ui-sans-serif, system-ui, sans-serif`;
    let textX = x;
    let textY = y;

    switch (orientation) {
      case "ABOVE":
        context.textAlign = "center";
        context.textBaseline = "bottom";
        textY = y - gap;
        break;
      case "BELOW":
        context.textAlign = "center";
        context.textBaseline = "top";
        textY = y + gap;
        break;
      case "LEFT":
        context.textAlign = "right";
        context.textBaseline = "middle";
        textX = x - gap;
        break;
      case "RIGHT":
        context.textAlign = "left";
        context.textBaseline = "middle";
        textX = x + gap;
        break;
      default:
        context.textAlign = "left";
        context.textBaseline = "bottom";
        textX = x + gap;
        textY = y - gap;
    }
    textX += annotation.offset?.x ?? 0;
    textY += annotation.offset?.y ?? 0;
    if (annotation.arrow) {
      drawAnnotationArrow(
        context,
        { x, y },
        { x: textX, y: textY },
        this.graphColor(color),
      );
    }
    context.fillText(label, textX, textY);
    context.restore();
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    if (this.isViewportLocked()) return;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.drag = { x: event.clientX, y: event.clientY };
    const surface = event.currentTarget as HTMLElement;
    surface.setPointerCapture(event.pointerId);
    surface.classList.add("is-dragging");
    if (this.pointers.size >= 2) {
      this.drag = undefined;
      this.pinch = this.currentPinch();
    }
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (this.isViewportLocked()) return;
    if (!this.pointers.has(event.pointerId)) return;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size >= 2) {
      const current = this.currentPinch();
      if (this.pinch) this.applyPinch(this.pinch, current);
      this.pinch = current;
      this.drag = undefined;
      return;
    }
    if (!this.drag) return;
    const dx = event.clientX - this.drag.x;
    const dy = event.clientY - this.drag.y;
    this.drag = { x: event.clientX, y: event.clientY };
    const xRange = transformAxis(this.viewport.xMax, this.axisScales.x) -
      transformAxis(this.viewport.xMin, this.axisScales.x);
    const yRange = transformAxis(this.viewport.yMax, this.axisScales.y) -
      transformAxis(this.viewport.yMin, this.axisScales.y);
    const [xMin, xMax] = shiftRange(
      this.viewport.xMin,
      this.viewport.xMax,
      -(dx / this.width) * xRange,
      this.axisScales.x,
    );
    const [yMin, yMax] = shiftRange(
      this.viewport.yMin,
      this.viewport.yMax,
      (dy / this.height) * yRange,
      this.axisScales.y,
    );
    this.viewport = {
      xMin,
      xMax,
      yMin,
      yMax,
    };
    this.draw();
    this.queueSampling();
  };

  private onPointerUp = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    this.pinch = undefined;
    const remaining = this.pointers.values().next().value as
      | { x: number; y: number }
      | undefined;
    this.drag = remaining;
    if (this.pointers.size >= 2) this.pinch = this.currentPinch();
    if (this.pointers.size === 0) {
      this.canvas.classList.remove("is-dragging");
      this.figureView.classList.remove("is-dragging");
    }
  };

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    if (this.isViewportLocked()) return;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.zoomAt(event.clientX - rect.left, event.clientY - rect.top, Math.exp(event.deltaY * 0.001));
  };

  private onCanvasKeyDown = (event: KeyboardEvent): void => {
    if (
      this.isViewportLocked() &&
      ["Home", "+", "=", "-", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
        event.key,
      )
    ) {
      event.preventDefault();
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      this.resetView();
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      this.zoom(0.8);
      return;
    }
    if (event.key === "-") {
      event.preventDefault();
      this.zoom(1.25);
      return;
    }

    const xShift =
      event.key === "ArrowLeft"
        ? -0.08
        : event.key === "ArrowRight"
          ? 0.08
          : 0;
    const yShift =
      event.key === "ArrowDown"
        ? -0.08
        : event.key === "ArrowUp"
          ? 0.08
          : 0;
    if (xShift === 0 && yShift === 0) return;

    event.preventDefault();
    const [xMin, xMax] = shiftRange(
      this.viewport.xMin,
      this.viewport.xMax,
      (this.viewport.xMax - this.viewport.xMin) * xShift,
      this.axisScales.x,
    );
    const [yMin, yMax] = shiftRange(
      this.viewport.yMin,
      this.viewport.yMax,
      (this.viewport.yMax - this.viewport.yMin) * yShift,
      this.axisScales.y,
    );
    this.viewport = {
      xMin,
      xMax,
      yMin,
      yMax,
    };
    this.draw();
    this.requestSamples();
  };

  private zoomAt(screenX: number, screenY: number, factor: number): void {
    const anchor = screenToWorld(
      screenX,
      screenY,
      this.viewport,
      this.width,
      this.height,
      this.axisScales,
    );
    const boundedFactor = Math.min(20, Math.max(0.05, factor));
    this.viewport = {
      xMin: zoomBound(anchor.x, this.viewport.xMin, this.viewport.xMax, boundedFactor, false, this.axisScales.x),
      xMax: zoomBound(anchor.x, this.viewport.xMin, this.viewport.xMax, boundedFactor, true, this.axisScales.x),
      yMin: zoomBound(anchor.y, this.viewport.yMin, this.viewport.yMax, boundedFactor, false, this.axisScales.y),
      yMax: zoomBound(anchor.y, this.viewport.yMin, this.viewport.yMax, boundedFactor, true, this.axisScales.y),
    };
    this.draw();
    this.queueSampling();
  }

  private currentPinch(): { distance: number; centerX: number; centerY: number } {
    const [first, second] = Array.from(this.pointers.values());
    const rect = (this.figureView.hidden ? this.canvas : this.figureView).getBoundingClientRect();
    const firstX = first.x - rect.left;
    const firstY = first.y - rect.top;
    const secondX = second.x - rect.left;
    const secondY = second.y - rect.top;
    return {
      distance: Math.max(1, Math.hypot(secondX - firstX, secondY - firstY)),
      centerX: (firstX + secondX) / 2,
      centerY: (firstY + secondY) / 2,
    };
  }

  private applyPinch(
    previous: { distance: number; centerX: number; centerY: number },
    current: { distance: number; centerX: number; centerY: number },
  ): void {
    const anchor = screenToWorld(
      previous.centerX,
      previous.centerY,
      this.viewport,
      this.width,
      this.height,
      this.axisScales,
    );
    const factor = Math.min(20, Math.max(0.05, previous.distance / current.distance));
    const xAnchor = transformAxis(anchor.x, this.axisScales.x);
    const yAnchor = transformAxis(anchor.y, this.axisScales.y);
    const xSpan = boundedSpan(
      transformAxis(this.viewport.xMax, this.axisScales.x) -
        transformAxis(this.viewport.xMin, this.axisScales.x),
      factor,
    );
    const ySpan = boundedSpan(
      transformAxis(this.viewport.yMax, this.axisScales.y) -
        transformAxis(this.viewport.yMin, this.axisScales.y),
      factor,
    );
    const xMin = inverseTransformAxis(xAnchor - (current.centerX / this.width) * xSpan, this.axisScales.x);
    const xMax = inverseTransformAxis(xAnchor + (1 - current.centerX / this.width) * xSpan, this.axisScales.x);
    const yMin = inverseTransformAxis(yAnchor - ((this.height - current.centerY) / this.height) * ySpan, this.axisScales.y);
    const yMax = inverseTransformAxis(yAnchor + (current.centerY / this.height) * ySpan, this.axisScales.y);
    this.viewport = {
      xMin,
      xMax,
      yMin,
      yMax,
    };
    this.draw();
    this.queueSampling();
  }

  private queueSampling(): void {
    if (this.pendingTimer !== undefined) {
      window.clearTimeout(this.pendingTimer);
      this.pendingTimer = undefined;
    }
    if (this.pendingSamplingFrame !== undefined) return;
    this.pendingSamplingFrame = window.requestAnimationFrame(() => {
      this.pendingSamplingFrame = undefined;
      this.requestSamples();
    });
  }

  private waitForNextRender(): Promise<void> {
    return new Promise((resolve, reject) => {
      const waiter: {
        resolve: () => void;
        reject: (error: Error) => void;
        timeout: number;
      } = {
        resolve: () => {
          window.clearTimeout(waiter.timeout);
          this.renderWaiters.delete(waiter);
          resolve();
        },
        reject: (error: Error) => {
          window.clearTimeout(waiter.timeout);
          this.renderWaiters.delete(waiter);
          reject(error);
        },
        timeout: 0,
      };
      waiter.timeout = window.setTimeout(() => {
        waiter.reject(new Error("The graph did not finish rendering the animation frame."));
      }, 15_000);
      this.renderWaiters.add(waiter);
    });
  }

  private settleRenderWaiters(error?: Error): void {
    for (const waiter of [...this.renderWaiters]) {
      if (error) waiter.reject(error);
      else waiter.resolve();
    }
  }
}

function tickStep(rawStep: number): number {
  const power = 10 ** Math.floor(Math.log10(rawStep));
  const scaled = rawStep / power;
  const factor = scaled < 1.5 ? 1 : scaled < 3.5 ? 2 : scaled < 7.5 ? 5 : 10;
  return factor * power;
}

function zoomBound(
  anchor: number,
  min: number,
  max: number,
  factor: number,
  upper: boolean,
  scale: "linear" | "log" | "symlog" = "linear",
): number {
  const transformedMin = transformAxis(min, scale);
  const transformedMax = transformAxis(max, scale);
  const transformedAnchor = transformAxis(anchor, scale);
  const currentSpan = transformedMax - transformedMin;
  const span = boundedSpan(currentSpan, factor);
  const anchorRatio = (transformedAnchor - transformedMin) / currentSpan;
  const value = upper
    ? transformedAnchor + (1 - anchorRatio) * span
    : transformedAnchor - anchorRatio * span;
  return inverseTransformAxis(value, scale);
}

function boundedSpan(currentSpan: number, factor: number): number {
  return Math.min(1e8, Math.max(1e-5, currentSpan * factor));
}
