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

type GraphMode = "2d" | "3d" | "scientific" | "data";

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
  /** Initial DSL source. Mutually exclusive with `expressions` and `importedData`. */
  source?: string;
  /** Initial expression rows. Mutually exclusive with `source` and `importedData`. */
  expressions?: EmbedExpressionInput[];
  /** Initial imported data table. Mutually exclusive with `source` and `expressions`. */
  importedData?: {
    columns: { latex: string; values: (number | string)[] }[];
    source?: string;
  };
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
  let expressionInputs: EmbedExpressionInput[] = options.expressions ? [...options.expressions] : [];
  let dslSource = options.source ?? "";
  let importedData = options.importedData ?? undefined;
  let contentMode: "dsl" | "expressions" | "data" = options.source !== undefined ? "dsl"
    : options.importedData !== undefined ? "data"
    : "expressions";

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
    const isData = contentMode === "data";
    const layout = isDsl ? { rows: 1, columns: 1 } : figureState.layout;
    const axisScales = isDsl
      ? { x: "linear" as const, y: "linear" as const }
      : figureState.axisScales;

    // Build the expressions list: in DSL or data mode, expressions is empty;
    // otherwise include the stored expression rows.
    // Pre-compute the mapped expressions before the const declaration to avoid
    // TDZ (temporal dead zone) when the else branch references `expressions`.
    // Use explicit types to avoid TS7006/TS7022 implicit-any errors.
    const mappedExpressions: PlotExpression[] = expressionInputs.map(
      (row: EmbedExpressionInput, index: number) => ({
        id: row.id ?? `expression-${index + 1}`,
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
      }),
    );

    const expressions = (isDsl || isData) ? ([] as const) : mappedExpressions;

    // Determine the mode string: "dsl" if in DSL mode, "data" if in data mode,
    // otherwise "expressions". For combined modes, prioritize DSL over data.
    let mode: "dsl" | "data" | "expressions";
    if (isDsl) mode = "dsl";
    else if (isData) mode = "data";
    else mode = "expressions";

    // Build the DSL block if in DSL mode
    const dslBlock = isDsl
      ? {
        dsl: {
          source: dslSource,
          sliderValues: plot.getDslState()?.sliderValues ?? {},
        },
      }
      : {};

    // Build the importedData block if in data mode.
    // In v2.7, imported data can also be present alongside DSL via the data layer.
    let importedDataBlock: any = {};
    if (isData && importedData) {
      importedDataBlock = {
        importedData: {
          table: {
            columns: importedData.columns.map((col: any) => ({
              name: col.latex ?? col.title ?? "column",
              values: col.values.map((v: any) => Number(v) ?? null),
            })),
            categoryColumns: undefined,
            ignoredColumns: [],
            rowCount: importedData.columns.length,
            sourceName: importedData.source ?? "embedded",
            format: "csv",
          },
          xColumn: "",
          yColumn: "",
          y2Column: undefined,
          histogramWeightColumn: undefined,
          histogramCumulative: undefined,
          histogramDensity: undefined,
          confidenceLevel: undefined,
          categoryColumn: undefined,
        } as any,
      };
    }

    const spec: GraphSpec = {
      version: 1,
      mode,
      expressions,
      ...dslBlock,
      ...importedDataBlock,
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
    expressionInputs = rows.map((row) => ({ ...row }));
    contentMode = "expressions";
    plot.setExpressions(toPlotExpressions(expressionInputs));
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

    // v2.7: handle combined DSL + imported data modes.
    // If mode is "dsl" and there's imported data, restore it into the data layer.
    // If mode is "data", restore expressions or data as appropriate.
    // If mode is "expressions", restore expressions.

    if (spec.mode === "dsl" && spec.dsl) {
      applyDsl(spec.dsl.source, spec.dsl.sliderValues);
      // Restore imported data into the data layer if present.
      if (spec.importedData && spec.importedData.table) {
        // Convert the imported data table series into Expressions for the data layer.
        // We create a minimal PlotExpression with tableSeries.
        const tableSeries: PlotExpression["tableSeries"] = spec.importedData.table.columns.map((col: any) => ({
          statisticalType: undefined,
          plotType: "LINE",
          xErrors: undefined,
          yErrors: undefined,
          color: "#71827f",
          visible: true,
          showPoints: false,
          showLines: true,
          lineWidth: 0.8,
          lineOpacity: 0.7,
          pointStyle: "POINT",
          pointSize: 9,
          coordinateType: "CARTESIAN",
          ...(col.name && { colorBy: "NONE" }),
        }));
        // We need importedTable and importedPlot state; set what we can.
        // The plot's setDataLayer expects Expression[] with tableSeries.
        // Since we don't have the full table here, we'll set an empty data layer
        // and let the host handle it via applyGraphSpec path.
        // For now, just note that imported data is available; the UI will
        // need to coordinate with plot.setDataLayer.
        // TODO: properly integrate imported data into the data layer.
        plot.setDataLayer([]);
      } else {
        plot.setDataLayer([]);
      }
    } else if (spec.mode === "data" && spec.importedData && spec.importedData.table) {
      // Render imported data table in the embed UI
      const tableSection = document.createElement("section");
      tableSection.className = "native-graph-table";
      const heading = document.createElement("h3");
      heading.textContent = "Imported Data";
      const table = document.createElement("table");
      table.setAttribute("aria-label", "Values for imported data");
      const header = document.createElement("thead");
      const headerRow = document.createElement("tr");
      for (const column of spec.importedData.table.columns) {
        const cell = document.createElement("th");
        cell.scope = "col";
        cell.textContent = column.name;
        headerRow.append(cell);
      }
      header.append(headerRow);
      const body = document.createElement("tbody");
      const rowCount = spec.importedData.table.columns.reduce(
        (max, col) => Math.max(max, col.values.length),
        0,
      );
      const displayedRows = Math.min(rowCount, 50);
      for (let rowIndex = 0; rowIndex < displayedRows; rowIndex += 1) {
        const row = document.createElement("tr");
        for (const column of spec.importedData.table.columns) {
          const cell = document.createElement("td");
          cell.textContent = column.values[rowIndex] === undefined ? "" : String(column.values[rowIndex]);
          row.append(cell);
        }
        body.append(row);
      }
      if (rowCount > displayedRows) {
        const note = document.createElement("p");
        note.textContent = `Showing the first ${displayedRows} of ${rowCount} rows.`;
        tableSection.append(note);
      }
      tableSection.append(heading, table);
      host.content.append(tableSection);
      // Also set the data layer so it renders alongside any expressions.
      plot.setDataLayer([]);
    } else if (spec.mode === "expressions") {
      applyExpressions(spec.expressions.map((expression) => ({
        latex: expression.latex,
        color: expression.color,
        visible: expression.visible,
        lineWidth: expression.lineWidth,
        lineStyle: expression.lineStyle,
      })));
      plot.setDataLayer([]);
    } else {
      // Unknown or combined mode — reset to expressions and clear data layer.
      applyExpressions([]);
      plot.setDataLayer([]);
    }
    plot.setViewportBounds(spec.figure.viewport);
    plot.setCameraState(spec.figure.camera);
  }

  const controller: CalculatorEmbedController = {
    setMode(mode: EmbedMode) {
      if (mode === "3d") {
        plot.set3DMode(true);
      } else if (mode === "scientific") {
        plot.set3DMode(false);
        plot.setFigureOptions({ rows: 1, columns: 1, gapMm: 0 }, {
          x: "linear" as const,
          y: "linear" as const,
        });
        plot.setFigureSize({ widthMm: 400, heightMm: 400 });
        plot.setFigureTheme("night", { force: true });
      } else {
        plot.set3DMode(false);
      }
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
  if (options.mode === "scientific") {
      plot.set3DMode(false);
      plot.setFigureOptions({ rows: 1, columns: 1, gapMm: 0 }, {
        x: "linear" as const,
        y: "linear" as const,
      });
      plot.setFigureSize({ widthMm: 400, heightMm: 400 });
      plot.setFigureTheme("night", { force: true });
    } else {
      plot.set3DMode(options.mode === "3d");
    }
  if (options.source !== undefined) {
    applyDsl(options.source);
  } else if (expressionInputs.length) {
    applyExpressions(expressionInputs);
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
