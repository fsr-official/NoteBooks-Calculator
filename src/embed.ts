import { Plot, type PlotExpression } from "./plot";
import type { DslDiagnostic, NativeGraphDocument } from "./engine";
import type { FigureTheme } from "./figure";
import type { GraphSpec } from "./graph-spec";
import { isGraphSpec } from "./graph-spec";
import {
  isEmbedExpressionInput,
  type CalculatorEmbedController,
  type EmbedExpressionInput,
  type EmbedMode,
} from "./embed-api";

type GraphMode = "2d" | "3d";

const EMBED_PALETTE = ["#14748a", "#c45a3d", "#8a63aa", "#4d7f58", "#bd8b28"];

function createTable(expression: NativeGraphDocument["expressions"][number]): HTMLElement | undefined {
  const columns = expression.tableColumns;
  if (!columns?.length) return undefined;

  const section = document.createElement("section");
  section.className = "native-graph-table";
  const heading = document.createElement("h3");
  heading.textContent = expression.id;

  const table = document.createElement("table");
  table.setAttribute("aria-label", `Values for table ${expression.id}`);
  const header = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const column of columns) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = column.latex;
    if (column.color) cell.style.borderBottomColor = column.color;
    if (!column.visible) cell.classList.add("is-hidden-column");
    headerRow.append(cell);
  }
  header.append(headerRow);

  const body = document.createElement("tbody");
  const rowCount = Math.max(...columns.map((column) => column.values.length));
  const displayedRows = Math.min(rowCount, 100);
  for (let rowIndex = 0; rowIndex < displayedRows; rowIndex += 1) {
    const row = document.createElement("tr");
    for (const column of columns) {
      const cell = document.createElement("td");
      cell.textContent = column.values[rowIndex] === undefined
        ? ""
        : String(column.values[rowIndex]);
      if (!column.visible) cell.classList.add("is-hidden-column");
      row.append(cell);
    }
    body.append(row);
  }
  table.append(header, body);
  section.append(heading, table);

  if (rowCount > displayedRows) {
    const note = document.createElement("p");
    note.textContent = `Showing the first ${displayedRows} of ${rowCount} rows.`;
    section.append(note);
  }
  return section;
}

function renderGraphContent(
  root: HTMLElement,
  graph: NativeGraphDocument | undefined,
  plot: Plot,
): void {
  root.replaceChildren();
  if (!graph) return;

  const sliders = graph.expressions.filter(
    (expression) => expression.variableName && expression.sliderBounds,
  );
  if (sliders.length) {
    const controls = document.createElement("div");
    controls.className = "native-graph-sliders";
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", "Graph parameters");
    for (const expression of sliders) {
      const bounds = expression.sliderBounds;
      if (!bounds || !expression.variableName) continue;
      const label = document.createElement("label");
      label.className = "native-graph-slider";
      const name = document.createElement("span");
      name.textContent = expression.variableName;
      const input = document.createElement("input");
      input.type = "range";
      input.min = String(bounds.min);
      input.max = String(bounds.max);
      input.step = bounds.step === undefined ? "any" : String(bounds.step);
      input.value = String(expression.initialValue ?? bounds.min);
      const output = document.createElement("output");
      output.value = input.value;
      input.addEventListener("input", () => {
        output.value = input.value;
        plot.setDslVariable(expression.variableName!, Number(input.value));
      });
      label.append(name, input, output);
      controls.append(label);
    }
    root.append(controls);
  }

  const notes = graph.expressions.filter(
    (expression) => typeof expression.text === "string",
  );
  if (notes.length) {
    const section = document.createElement("section");
    section.className = "native-graph-notes";
    for (const note of notes) {
      const paragraph = document.createElement("p");
      paragraph.textContent = note.text ?? "";
      section.append(paragraph);
    }
    root.append(section);
  }

  const tables = graph.expressions
    .map(createTable)
    .filter((table): table is HTMLElement => Boolean(table));
  root.append(...tables);
}

function formatDiagnostics(diagnostics: DslDiagnostic[]): string {
  return diagnostics.map((diagnostic) => {
    const severity = diagnostic.severity === "error" ? "Error" : "Warning";
    const location = `${diagnostic.line}:${diagnostic.col}`;
    return `${severity} ${diagnostic.code} at ${location}: ${diagnostic.message}`;
  }).join("\n");
}

export type CalculatorEmbedOptions = {
  /** Initial view dimension. */
  mode?: EmbedMode;
  /** Initial DSL source. Mutually exclusive with `expressions`. */
  source?: string;
  /** Initial expression rows. Mutually exclusive with `source`. */
  expressions?: EmbedExpressionInput[];
  /** Initial figure theme. */
  theme?: FigureTheme;
  /** Initial interface theme. */
  interfaceTheme?: "light" | "dark";
};

type HostElements = {
  figure: HTMLElement;
  canvas: HTMLCanvasElement;
  threeContainer: HTMLElement;
  status: HTMLElement;
  content: HTMLElement;
};

function buildHost(container: HTMLElement): HostElements {
  const figure = document.createElement("div");
  figure.className = "native-graph";

  const toolbar = document.createElement("div");
  toolbar.className = "native-graph-toolbar";
  toolbar.setAttribute("role", "group");
  toolbar.setAttribute("aria-label", "Graph controls");
  const zoomIn = document.createElement("button");
  zoomIn.type = "button";
  zoomIn.textContent = "+";
  zoomIn.setAttribute("aria-label", "Zoom in");
  const zoomOut = document.createElement("button");
  zoomOut.type = "button";
  zoomOut.textContent = "−";
  zoomOut.setAttribute("aria-label", "Zoom out");
  const reset = document.createElement("button");
  reset.type = "button";
  reset.textContent = "Reset";
  reset.setAttribute("aria-label", "Reset graph view");

  const stage = document.createElement("div");
  stage.className = "native-graph-stage";
  const canvas = document.createElement("canvas");
  canvas.className = "native-graph-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute(
    "aria-label",
    "Interactive graph. Use arrow keys to pan, plus and minus to zoom, and Home to reset.",
  );
  canvas.tabIndex = 0;

  const threeContainer = document.createElement("div");
  threeContainer.className = "native-graph-three";
  threeContainer.setAttribute("aria-label", "Interactive 3D graph. Drag to orbit and scroll to zoom.");
  threeContainer.hidden = true;

  const status = document.createElement("div");
  status.className = "native-graph-status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.hidden = true;

  const content = document.createElement("div");
  content.className = "native-graph-content";
  stage.append(canvas, threeContainer, status);
  toolbar.append(zoomIn, zoomOut, reset);
  figure.append(toolbar, stage, content);

  container.querySelector(".diagram-status")?.remove();
  container.append(figure);

  return { figure, canvas, threeContainer, status, content };
}

/**
 * Mounts the calculator inside `container` and returns a controller that lets
 * hosts drive the graph and read back a Graph Spec.
 */
export function mountCalculator(
  container: HTMLElement,
  options: CalculatorEmbedOptions = {},
): CalculatorEmbedController {
  container.dataset.renderState = "loading";

  const host = buildHost(container);
  const listeners = new Set<(spec: GraphSpec) => void>();
  let expressions: EmbedExpressionInput[] = options.expressions ? [...options.expressions] : [];
  let dslSource = options.source ?? "";
  let contentMode: "dsl" | "expressions" = options.source !== undefined ? "dsl" : "expressions";

  const plot = new Plot(
    host.canvas,
    host.threeContainer,
    (diagnostics) => {
      const messages = [...diagnostics].map(([id, message]) => `${id}: ${message}`);
      host.status.textContent = messages.join("\n");
      host.status.hidden = messages.length === 0;
      host.status.dataset.severity = "error";
    },
    (message) => {
      host.status.textContent = message;
      host.status.hidden = false;
      host.status.dataset.severity = "error";
      container.dataset.renderState = "error";
    },
    (diagnostics) => {
      host.status.textContent = formatDiagnostics(diagnostics);
      host.status.hidden = diagnostics.length === 0;
      host.status.dataset.severity = diagnostics.some(({ severity }) => severity === "error")
        ? "error"
        : "warning";
    },
    (graph) => {
      renderGraphContent(host.content, graph, plot);
      container.dataset.renderState = graph ? "ready" : "error";
    },
    undefined,
    () => {
      const spec = buildGraphSpec();
      if (!spec) return;
      for (const listener of listeners) listener(spec);
    },
  );

  function toPlotExpressions(rows: EmbedExpressionInput[]): PlotExpression[] {
    return rows.map((row, index) => ({
      id: row.id ?? `expression-${index + 1}`,
      latex: row.latex,
      color: row.color ?? EMBED_PALETTE[index % EMBED_PALETTE.length],
      visible: row.visible ?? true,
      lineWidth: row.lineWidth ?? 1.5,
      lineStyle: row.lineStyle ?? "SOLID",
    }));
  }

  function buildGraphSpec(): GraphSpec | undefined {
    const figureState = plot.getFigureState();
    const threeD = plot.get3DState();
    const viewport = plot.getViewportBounds();
    const isDsl = contentMode === "dsl";
    const layout = isDsl ? { rows: 1, columns: 1 } : figureState.layout;
    const axisScales = isDsl
      ? { x: "linear" as const, y: "linear" as const }
      : figureState.axisScales;
    const spec: GraphSpec = {
      version: 1,
      mode: isDsl ? "dsl" : "expressions",
      expressions: isDsl
        ? []
        : expressions.map((row, index) => ({
          latex: row.latex,
          color: row.color ?? EMBED_PALETTE[index % EMBED_PALETTE.length],
          visible: row.visible ?? true,
          lineWidth: row.lineWidth ?? 1.5,
          lineStyle: row.lineStyle ?? "SOLID",
          annotationText: "",
          annotationArrow: false,
          annotationOffset: { x: 0, y: 0 },
          panelIndex: 0,
          sliderValues: {},
        })),
      ...(isDsl
        ? {
          dsl: {
            source: dslSource,
            sliderValues: plot.getDslState()?.sliderValues ?? {},
          },
        }
        : {}),
      figure: {
        layout,
        axisScales,
        size: figureState.size,
        theme: figureState.theme,
        appearance: figureState.appearance,
        ...(figureState.xAxis.tickPositions || figureState.xAxis.tickFormatter ||
          figureState.xAxis.tickPrecision !== undefined || figureState.xAxis.minorTicks !== undefined ||
          figureState.xAxis.minorTickCount !== undefined
          ? { xAxis: figureState.xAxis }
          : {}),
        ...(figureState.yAxis.tickPositions || figureState.yAxis.tickFormatter ||
          figureState.yAxis.tickPrecision !== undefined || figureState.yAxis.minorTicks !== undefined ||
          figureState.yAxis.minorTickCount !== undefined
          ? { yAxis: figureState.yAxis }
          : {}),
        ...(figureState.spines.length ? { spines: figureState.spines } : {}),
        colorbar: figureState.colorbar,
        viewport,
        is3d: threeD.is3d,
        plane: threeD.plane,
        axes3d: {
          xLogScale: threeD.axes.xLogScale,
          yLogScale: threeD.axes.yLogScale,
          zLogScale: threeD.axes.zLogScale,
        },
        ...(threeD.camera ? { camera: threeD.camera } : {}),
      },
    };
    return isGraphSpec(spec) ? spec : undefined;
  }

  function applyExpressions(rows: EmbedExpressionInput[]): void {
    expressions = rows.map((row) => ({ ...row }));
    contentMode = "expressions";
    plot.setExpressions(toPlotExpressions(expressions));
  }

  function applyDsl(source: string, sliderValues?: Record<string, number>): void {
    dslSource = source;
    contentMode = "dsl";
    plot.setDsl(source, sliderValues ? { sliderValues, applyBounds: false } : {});
  }

  function applySpec(spec: GraphSpec): void {
    if (!isGraphSpec(spec)) {
      throw new Error("The graph specification has invalid data or an unsupported version.");
    }
    plot.set3DOptions(spec.figure.plane, {
      xLogScale: spec.figure.axes3d.xLogScale,
      yLogScale: spec.figure.axes3d.yLogScale,
      zLogScale: spec.figure.axes3d.zLogScale,
    });
    plot.setFigureOptions(
      { ...spec.figure.layout, gapMm: 0 },
      spec.figure.axisScales,
    );
    plot.setFigureSize(spec.figure.size);
    plot.setFigureTheme(spec.figure.theme, { force: true });
    plot.setAxisAppearance(spec.figure.appearance);
    if (spec.figure.xAxis) plot.setXAxisOptions(spec.figure.xAxis);
    if (spec.figure.yAxis) plot.setYAxisOptions(spec.figure.yAxis);
    if (spec.figure.spines) plot.setSpines(spec.figure.spines);
    if (spec.figure.colorbar) plot.setColorbarOptions(spec.figure.colorbar);
    plot.set3DMode(spec.figure.is3d);
    if (spec.mode === "dsl" && spec.dsl) {
      applyDsl(spec.dsl.source, spec.dsl.sliderValues);
    } else {
      applyExpressions(spec.expressions.map((expression) => ({
        latex: expression.latex,
        color: expression.color,
        visible: expression.visible,
        lineWidth: expression.lineWidth,
        lineStyle: expression.lineStyle,
      })));
    }
    plot.setViewportBounds(spec.figure.viewport);
    plot.setCameraState(spec.figure.camera);
  }

  const controller: CalculatorEmbedController = {
    setMode(mode: EmbedMode) {
      plot.set3DMode(mode === "3d");
    },
    setExpressions(rows: EmbedExpressionInput[]) {
      if (!rows.every(isEmbedExpressionInput)) {
        throw new Error("The expression list contains invalid entries.");
      }
      applyExpressions(rows);
    },
    setDsl(source: string) {
      applyDsl(source);
    },
    setTheme(theme: FigureTheme) {
      plot.setFigureTheme(theme, { force: true });
    },
    setInterfaceTheme(dark: boolean) {
      plot.setInterfaceTheme(dark);
    },
    getGraphSpec() {
      const spec = buildGraphSpec();
      if (!spec) {
        throw new Error("The graph state could not be converted into a valid graph specification.");
      }
      return spec;
    },
    applyGraphSpec(spec: GraphSpec) {
      applySpec(spec);
    },
    onGraphChange(listener: (spec: GraphSpec) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      listeners.clear();
      plot.destroy();
      host.figure.remove();
    },
  };

  if (options.interfaceTheme) {
    plot.setInterfaceTheme(options.interfaceTheme === "dark");
  }
  if (options.theme) {
    plot.setFigureTheme(options.theme, { force: true });
  }
  plot.set3DMode(options.mode === "3d");
  if (options.source !== undefined) {
    applyDsl(options.source);
  } else if (expressions.length) {
    applyExpressions(expressions);
  } else {
    plot.setExpressions([]);
  }

  const zoomIn = host.figure.querySelector<HTMLButtonElement>(
    ".native-graph-toolbar button[aria-label='Zoom in']",
  );
  const zoomOut = host.figure.querySelector<HTMLButtonElement>(
    ".native-graph-toolbar button[aria-label='Zoom out']",
  );
  const reset = host.figure.querySelector<HTMLButtonElement>(
    ".native-graph-toolbar button[aria-label='Reset graph view']",
  );
  zoomIn?.addEventListener("click", () => plot.zoom(0.8));
  zoomOut?.addEventListener("click", () => plot.zoom(1.25));
  reset?.addEventListener("click", () => plot.resetView());

  return controller;
}

/**
 * Legacy entry point kept for NoteBooks-Local, which imports it by name.
 */
export function mountNativeGraph(
  container: HTMLElement,
  source: string,
  mode: GraphMode,
): () => void {
  const controller = mountCalculator(container, { source, mode });
  return () => controller.destroy();
}
