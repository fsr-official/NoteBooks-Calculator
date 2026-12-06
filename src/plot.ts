import type { Viewport } from "./viewport";
import type {
  DslDiagnostic,
  NativeGraphDocument,
  NativeGraphSettings,
  NativeTableSeries,
} from "./engine";
import { screenToWorld, worldToScreen } from "./viewport";
import type { Plot3DAxes, Plot3DExpression, Plot3D, Plot3DSample } from "./plot3d";

type Expression = {
  id: string;
  latex: string;
  color: string;
  visible: boolean;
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
  plane?: "xy" | "xz" | "yz";
};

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

const initialViewport: Viewport = { xMin: -10, xMax: 10, yMin: -6, yMax: 6 };
const dslPalette = ["#14748a", "#c45a3d", "#8a63aa", "#4d7f58", "#bd8b28"];

export class Plot {
  private readonly context: CanvasRenderingContext2D;
  private readonly worker: Worker;
  private readonly resizeObserver: ResizeObserver;
  private plot3d: Plot3D | undefined;
  private viewport: Viewport = { ...initialViewport };
  private settings: NativeGraphSettings = {};
  private expressions: Expression[] = [];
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
  private width = 0;
  private height = 0;
  private destroyed = false;
  private pendingTimer: number | undefined;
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
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.addEventListener("message", (event: MessageEvent<WorkerResult>) => {
      if (event.data.revision !== this.revision) return;
      if (event.data.fatalError) {
        this.onFatalError(event.data.fatalError);
        return;
      }
      if (event.data.dslMode) {
        this.settings = event.data.graph?.settings ?? {};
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
    });

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("keydown", this.onCanvasKeyDown);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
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
    this.settings = {};
    this.samples.clear();
    this.pathSamples.clear();
    this.surfaceSamples.clear();
    this.regionSamples.clear();
    this.revision += 1;
    this.draw();
    if (this.pendingTimer !== undefined) window.clearTimeout(this.pendingTimer);
    this.pendingTimer = window.setTimeout(() => this.requestSamples(), 55);
  }

  setExpressionAppearance(expressions: Expression[]): void {
    this.expressions = expressions;
    this.draw();
  }

  setDsl(source: string): void {
    this.dslMode = true;
    this.dslSource = source;
    this.sliderValues = {};
    this.applyDslBounds = true;
    this.expressions = [];
    this.settings = {};
    this.samples.clear();
    this.pathSamples.clear();
    this.surfaceSamples.clear();
    this.regionSamples.clear();
    this.revision += 1;
    this.draw();
    if (this.pendingTimer !== undefined) window.clearTimeout(this.pendingTimer);
    this.worker.postMessage({
      kind: "desmos-dsl",
      revision: this.revision,
      source,
      xMin: this.viewport.xMin,
      xMax: this.viewport.xMax,
      yMin: this.viewport.yMin,
      yMax: this.viewport.yMax,
      sliderValues: this.sliderValues,
      useDocumentBounds: !(this.is3dMode && (this.axes.xLogScale || this.axes.yLogScale)),
      sampleCount: Math.min(4096, Math.max(512, Math.ceil(this.width * 1.5))),
      is3d: this.is3dMode,
      xLogScale: this.is3dMode && this.axes.xLogScale,
      yLogScale: this.is3dMode && this.axes.yLogScale,
      zLogScale: this.is3dMode && this.axes.zLogScale,
      plane: this.plane,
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

  resetView(): void {
    if (this.destroyed) return;
    this.viewport = { ...initialViewport };
    if (this.is3dMode) this.plot3d?.resetView();
    this.draw();
    this.requestSamples();
  }

  zoom(factor: number): void {
    if (this.destroyed) return;
    if (this.is3dMode) {
      this.plot3d?.zoom(factor);
      return;
    }
    this.zoomAt(this.width / 2, this.height / 2, factor);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.resizeObserver.disconnect();
    this.worker.terminate();
    if (this.pendingTimer !== undefined) window.clearTimeout(this.pendingTimer);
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
        useDocumentBounds: false,
        sampleCount: Math.min(4096, Math.max(512, Math.ceil(this.width * 1.5))),
        is3d: this.is3dMode,
        xLogScale: this.is3dMode && this.axes.xLogScale,
        yLogScale: this.is3dMode && this.axes.yLogScale,
        zLogScale: this.is3dMode && this.axes.zLogScale,
        plane: this.plane,
      });
      return;
    }
    const expressions = this.expressions.filter((expression) => !expression.point);
    if (expressions.length === 0 || this.width < 2) {
      this.samples.clear();
      this.onDiagnostics(new Map());
      this.onExpressionVariables([]);
      this.draw();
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
  }

  private draw(): void {
    if (this.is3dMode) {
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
      return;
    }
    const { context, width, height } = this;
    context.clearRect(0, 0, width, height);
    this.drawGrid();

    context.save();
    context.beginPath();
    context.rect(0, 0, width, height);
    context.clip();
    for (const expression of this.expressions) {
      if (!expression.visible) continue;
      if (expression.variableName) continue;
      if (expression.text !== undefined) continue;
      if (expression.tableSeries) {
        for (const series of expression.tableSeries) {
          this.drawTableSeries(expression, series);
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
      context.fillStyle = expression.color;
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
    );
  }

  private drawGrid(): void {
    const { context, width, height, viewport, settings } = this;
    context.fillStyle = "#fbfcf9";
    context.fillRect(0, 0, width, height);

    const xStep = tickStep((viewport.xMax - viewport.xMin) / Math.max(3, width / 86));
    const yStep = tickStep((viewport.yMax - viewport.yMin) / Math.max(3, height / 62));
    context.lineWidth = 1;
    context.strokeStyle = "#e8edeb";
    context.fillStyle = "#71827f";
    context.font = "11px ui-sans-serif, system-ui, sans-serif";

    context.beginPath();
    for (let x = Math.ceil(viewport.xMin / xStep) * xStep; x <= viewport.xMax; x += xStep) {
      const point = worldToScreen(x, 0, viewport, width, height);
      context.moveTo(point.x, 0);
      context.lineTo(point.x, height);
    }
    for (let y = Math.ceil(viewport.yMin / yStep) * yStep; y <= viewport.yMax; y += yStep) {
      const point = worldToScreen(0, y, viewport, width, height);
      context.moveTo(0, point.y);
      context.lineTo(width, point.y);
    }
    context.stroke();

    context.strokeStyle = "#82938f";
    context.lineWidth = 1.3;
    context.beginPath();
    let axisY: number | undefined;
    let axisX: number | undefined;
    if (viewport.yMin <= 0 && viewport.yMax >= 0) {
      axisY = worldToScreen(0, 0, viewport, width, height).y;
      context.moveTo(0, axisY);
      context.lineTo(width, axisY);
    }
    if (viewport.xMin <= 0 && viewport.xMax >= 0) {
      axisX = worldToScreen(0, 0, viewport, width, height).x;
      context.moveTo(axisX, 0);
      context.lineTo(axisX, height);
    }
    context.stroke();
    this.drawAxisArrows(axisX, axisY);

    context.textAlign = "left";
    context.textBaseline = "top";
    if (viewport.yMin <= 0 && viewport.yMax >= 0) {
      const axisY = worldToScreen(0, 0, viewport, width, height).y;
      for (let x = Math.ceil(viewport.xMin / xStep) * xStep; x <= viewport.xMax; x += xStep) {
        if (Math.abs(x) < xStep / 2) continue;
        const px = worldToScreen(x, 0, viewport, width, height).x;
        context.fillText(formatTick(x), px + 4, Math.min(height - 16, Math.max(4, axisY + 5)));
      }
    }
    if (viewport.xMin <= 0 && viewport.xMax >= 0) {
      const axisX = worldToScreen(0, 0, viewport, width, height).x;
      context.textAlign = "right";
      for (let y = Math.ceil(viewport.yMin / yStep) * yStep; y <= viewport.yMax; y += yStep) {
        if (Math.abs(y) < yStep / 2) continue;
        const py = worldToScreen(0, y, viewport, width, height).y;
        context.fillText(formatTick(y), Math.max(24, axisX - 6), Math.min(height - 16, Math.max(4, py - 7)));
      }
    }
    this.drawAxisLabels(axisX, axisY);
  }

  private drawAxisArrows(axisX: number | undefined, axisY: number | undefined): void {
    const { context, width, height, settings } = this;
    context.save();
    context.fillStyle = "#82938f";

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
    context.strokeStyle = expression.color;
    context.fillStyle = expression.color;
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
    context.fillStyle = "#71827f";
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

  private drawTableSeries(expression: Expression, series: NativeTableSeries): void {
    if (!series.visible) return;
    const color = series.color ?? expression.color ?? "#14748a";
    if (series.showLines && series.points.length > 1) {
      const { context, width, height, viewport } = this;
      const lineWidth = series.lineWidth ?? 2.5;
      context.save();
      context.beginPath();
      context.strokeStyle = color;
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
      for (const point of series.points) {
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
      const pointExpression: Expression = {
        ...expression,
        color,
        visible: true,
        pointStyle: series.pointStyle ?? expression.pointStyle,
        pointSize: series.pointSize ?? expression.pointSize,
        pointOpacity: series.pointOpacity ?? expression.pointOpacity,
      };
      for (const point of series.points) this.drawPoint(pointExpression, point);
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
    context.strokeStyle = color;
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
    context.strokeStyle = color;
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
    );
  }

  private drawPoint(expression: Expression, point: { x: number; y: number }): void {
    const { context, width, height, viewport } = this;
    const position = worldToScreen(point.x, point.y, viewport, width, height);
    const diameter = expression.pointSize ?? 9;
    const radius = diameter / 2;
    const style = expression.pointStyle ?? "POINT";

    context.save();
    context.strokeStyle = expression.color;
    context.fillStyle = expression.color;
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
  ): void {
    const { context } = this;
    const gap = offset + 5;
    context.save();
    context.fillStyle = color;
    context.font = `${12 * scale}px ui-sans-serif, system-ui, sans-serif`;

    switch (orientation) {
      case "ABOVE":
        context.textAlign = "center";
        context.textBaseline = "bottom";
        context.fillText(label, x, y - gap);
        break;
      case "BELOW":
        context.textAlign = "center";
        context.textBaseline = "top";
        context.fillText(label, x, y + gap);
        break;
      case "LEFT":
        context.textAlign = "right";
        context.textBaseline = "middle";
        context.fillText(label, x - gap, y);
        break;
      case "RIGHT":
        context.textAlign = "left";
        context.textBaseline = "middle";
        context.fillText(label, x + gap, y);
        break;
      default:
        context.textAlign = "left";
        context.textBaseline = "bottom";
        context.fillText(label, x + gap, y - gap);
    }
    context.restore();
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.drag = { x: event.clientX, y: event.clientY };
    this.canvas.setPointerCapture(event.pointerId);
    this.canvas.classList.add("is-dragging");
    if (this.pointers.size >= 2) {
      this.drag = undefined;
      this.pinch = this.currentPinch();
    }
  };

  private onPointerMove = (event: PointerEvent): void => {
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
    const xOffset = (dx / this.width) * (this.viewport.xMax - this.viewport.xMin);
    const yOffset = (dy / this.height) * (this.viewport.yMax - this.viewport.yMin);
    this.viewport = {
      xMin: this.viewport.xMin - xOffset,
      xMax: this.viewport.xMax - xOffset,
      yMin: this.viewport.yMin + yOffset,
      yMax: this.viewport.yMax + yOffset,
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
    if (this.pointers.size === 0) this.canvas.classList.remove("is-dragging");
  };

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    this.zoomAt(event.clientX - rect.left, event.clientY - rect.top, Math.exp(event.deltaY * 0.001));
  };

  private onCanvasKeyDown = (event: KeyboardEvent): void => {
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
    const xOffset = (this.viewport.xMax - this.viewport.xMin) * xShift;
    const yOffset = (this.viewport.yMax - this.viewport.yMin) * yShift;
    this.viewport = {
      xMin: this.viewport.xMin + xOffset,
      xMax: this.viewport.xMax + xOffset,
      yMin: this.viewport.yMin + yOffset,
      yMax: this.viewport.yMax + yOffset,
    };
    this.draw();
    this.requestSamples();
  };

  private zoomAt(screenX: number, screenY: number, factor: number): void {
    const anchor = screenToWorld(screenX, screenY, this.viewport, this.width, this.height);
    const boundedFactor = Math.min(20, Math.max(0.05, factor));
    this.viewport = {
      xMin: zoomBound(anchor.x, this.viewport.xMin, this.viewport.xMax, boundedFactor, false),
      xMax: zoomBound(anchor.x, this.viewport.xMin, this.viewport.xMax, boundedFactor, true),
      yMin: zoomBound(anchor.y, this.viewport.yMin, this.viewport.yMax, boundedFactor, false),
      yMax: zoomBound(anchor.y, this.viewport.yMin, this.viewport.yMax, boundedFactor, true),
    };
    this.draw();
    this.queueSampling();
  }

  private currentPinch(): { distance: number; centerX: number; centerY: number } {
    const [first, second] = Array.from(this.pointers.values());
    const rect = this.canvas.getBoundingClientRect();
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
    );
    const factor = Math.min(20, Math.max(0.05, previous.distance / current.distance));
    const xSpan = boundedSpan(this.viewport.xMax - this.viewport.xMin, factor);
    const ySpan = boundedSpan(this.viewport.yMax - this.viewport.yMin, factor);
    const xMin = anchor.x - (current.centerX / this.width) * xSpan;
    const yMin = anchor.y - ((this.height - current.centerY) / this.height) * ySpan;
    this.viewport = {
      xMin,
      xMax: xMin + xSpan,
      yMin,
      yMax: yMin + ySpan,
    };
    this.draw();
    this.queueSampling();
  }

  private queueSampling(): void {
    if (this.pendingTimer !== undefined) window.clearTimeout(this.pendingTimer);
    this.pendingTimer = window.setTimeout(() => this.requestSamples(), 55);
  }
}

function tickStep(rawStep: number): number {
  const power = 10 ** Math.floor(Math.log10(rawStep));
  const scaled = rawStep / power;
  const factor = scaled < 1.5 ? 1 : scaled < 3.5 ? 2 : scaled < 7.5 ? 5 : 10;
  return factor * power;
}

function formatTick(value: number): string {
  return Number.isInteger(value) ? String(value) : Number(value.toPrecision(3)).toString();
}

function zoomBound(anchor: number, min: number, max: number, factor: number, upper: boolean): number {
  const currentSpan = max - min;
  const span = boundedSpan(currentSpan, factor);
  const anchorRatio = (anchor - min) / currentSpan;
  return upper ? anchor + (1 - anchorRatio) * span : anchor - anchorRatio * span;
}

function boundedSpan(currentSpan: number, factor: number): number {
  return Math.min(1e8, Math.max(1e-5, currentSpan * factor));
}
