import type { Viewport } from "./viewport";
import type { DslDiagnostic, NativeGraphDocument } from "./engine";
import { screenToWorld, worldToScreen } from "./viewport";

type Expression = {
  id: string;
  latex: string;
  color: string;
  visible: boolean;
};

type WorkerResult = {
  revision: number;
  results?: Array<{ id: string; samples?: Float64Array; error?: string }>;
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
  private viewport: Viewport = { ...initialViewport };
  private expressions: Expression[] = [];
  private samples = new Map<string, Float64Array>();
  private revision = 0;
  private width = 0;
  private height = 0;
  private pendingTimer: number | undefined;
  private drag: { x: number; y: number } | undefined;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinch:
    | { distance: number; centerX: number; centerY: number }
    | undefined;
  private readonly onDiagnostics: (diagnostics: Map<string, string>) => void;
  private readonly onFatalError: (message: string) => void;
  private readonly onDslDiagnostics: (diagnostics: DslDiagnostic[]) => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    onDiagnostics: (diagnostics: Map<string, string>) => void,
    onFatalError: (message: string) => void,
    onDslDiagnostics: (diagnostics: DslDiagnostic[]) => void = () => {},
  ) {
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Canvas rendering is not available in this browser.");
    }
    this.context = context;
    this.onDiagnostics = onDiagnostics;
    this.onFatalError = onFatalError;
    this.onDslDiagnostics = onDslDiagnostics;
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.worker.addEventListener("message", (event: MessageEvent<WorkerResult>) => {
      if (event.data.revision !== this.revision) return;
      if (event.data.fatalError) {
        this.onFatalError(event.data.fatalError);
        return;
      }
      if (event.data.dslMode) {
        this.expressions = (event.data.graph?.expressions ?? []).map((expression, index) => ({
          id: expression.id,
          latex: expression.latex,
          color: expression.color ?? dslPalette[index % dslPalette.length],
          visible: expression.visible,
        }));
        const bounds = event.data.graph?.bounds;
        this.viewport = bounds
          ? {
              xMin: bounds.left,
              xMax: bounds.right,
              yMin: bounds.bottom,
              yMax: bounds.top,
            }
          : { ...initialViewport };
      }
      const diagnostics = new Map<string, string>();
      this.samples.clear();
      for (const result of event.data.results ?? []) {
        if (result.samples) this.samples.set(result.id, result.samples);
        if (result.error) diagnostics.set(result.id, result.error);
      }
      this.onDiagnostics(diagnostics);
      if (event.data.dslMode) {
        this.onDslDiagnostics(event.data.dslDiagnostics ?? []);
      }
      this.draw();
    });

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  setExpressions(expressions: Expression[]): void {
    this.expressions = expressions;
    this.revision += 1;
    this.draw();
    if (this.pendingTimer !== undefined) window.clearTimeout(this.pendingTimer);
    this.pendingTimer = window.setTimeout(() => this.requestSamples(), 55);
  }

  setDsl(source: string): void {
    this.expressions = [];
    this.samples.clear();
    this.revision += 1;
    this.draw();
    if (this.pendingTimer !== undefined) window.clearTimeout(this.pendingTimer);
    this.worker.postMessage({
      kind: "desmos-dsl",
      revision: this.revision,
      source,
      xMin: this.viewport.xMin,
      xMax: this.viewport.xMax,
      sampleCount: Math.min(4096, Math.max(512, Math.ceil(this.width * 1.5))),
    });
  }

  resetView(): void {
    this.viewport = { ...initialViewport };
    this.draw();
    this.requestSamples();
  }

  zoom(factor: number): void {
    this.zoomAt(this.width / 2, this.height / 2, factor);
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.width * ratio);
    this.canvas.height = Math.round(this.height * ratio);
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.draw();
    this.requestSamples();
  }

  private requestSamples(): void {
    const visible = this.expressions.filter((expression) => expression.visible);
    if (visible.length === 0 || this.width < 2) {
      this.samples.clear();
      this.onDiagnostics(new Map());
      this.draw();
      return;
    }
    this.revision += 1;
    this.worker.postMessage({
      revision: this.revision,
      expressions: visible.map(({ id, latex }) => ({ id, latex })),
      xMin: this.viewport.xMin,
      xMax: this.viewport.xMax,
      sampleCount: Math.min(4096, Math.max(512, Math.ceil(this.width * 1.5))),
    });
  }

  private draw(): void {
    const { context, width, height } = this;
    context.clearRect(0, 0, width, height);
    this.drawGrid();

    context.save();
    context.beginPath();
    context.rect(0, 0, width, height);
    context.clip();
    for (const expression of this.expressions) {
      if (!expression.visible) continue;
      const values = this.samples.get(expression.id);
      if (values) this.drawCurve(values, expression.color);
    }
    context.restore();
  }

  private drawGrid(): void {
    const { context, width, height, viewport } = this;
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
    if (viewport.yMin <= 0 && viewport.yMax >= 0) {
      const y = worldToScreen(0, 0, viewport, width, height).y;
      context.moveTo(0, y);
      context.lineTo(width, y);
    }
    if (viewport.xMin <= 0 && viewport.xMax >= 0) {
      const x = worldToScreen(0, 0, viewport, width, height).x;
      context.moveTo(x, 0);
      context.lineTo(x, height);
    }
    context.stroke();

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
  }

  private drawCurve(values: Float64Array, color: string): void {
    const { context, width, height, viewport } = this;
    const xStep = (viewport.xMax - viewport.xMin) / (values.length - 1);
    context.beginPath();
    context.strokeStyle = color;
    context.lineWidth = 2.5;
    context.lineJoin = "round";
    let penDown = false;
    let lastY = 0;
    for (let index = 0; index < values.length; index += 1) {
      const value = values[index];
      if (!Number.isFinite(value)) {
        penDown = false;
        continue;
      }
      const point = worldToScreen(viewport.xMin + index * xStep, value, viewport, width, height);
      if (!Number.isFinite(point.y) || point.y < -height * 8 || point.y > height * 9) {
        penDown = false;
        continue;
      }
      if (penDown && Math.abs(point.y - lastY) > height * 0.5) penDown = false;
      if (penDown) context.lineTo(point.x, point.y);
      else context.moveTo(point.x, point.y);
      lastY = point.y;
      penDown = true;
    }
    context.stroke();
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
