import { Plot } from "./plot";
import type { DslDiagnostic, NativeGraphDocument } from "./engine";

type GraphMode = "2d" | "3d";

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

export function mountNativeGraph(
  container: HTMLElement,
  source: string,
  mode: GraphMode,
): () => void {
  const figure = document.createElement("div");
  figure.className = "native-graph";
  container.dataset.renderState = "loading";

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

  const plot = new Plot(
    canvas,
    threeContainer,
    (diagnostics) => {
      const messages = [...diagnostics].map(([id, message]) => `${id}: ${message}`);
      status.textContent = messages.join("\n");
      status.hidden = messages.length === 0;
      status.dataset.severity = "error";
    },
    (message) => {
      status.textContent = message;
      status.hidden = false;
      status.dataset.severity = "error";
      container.dataset.renderState = "error";
    },
    (diagnostics) => {
      status.textContent = formatDiagnostics(diagnostics);
      status.hidden = diagnostics.length === 0;
      status.dataset.severity = diagnostics.some(({ severity }) => severity === "error")
        ? "error"
        : "warning";
    },
    (graph) => {
      renderGraphContent(content, graph, plot);
      container.dataset.renderState = graph ? "ready" : "error";
    },
  );

  plot.set3DMode(mode === "3d");
  plot.setDsl(source);
  zoomIn.addEventListener("click", () => plot.zoom(0.8));
  zoomOut.addEventListener("click", () => plot.zoom(1.25));
  reset.addEventListener("click", () => plot.resetView());

  return () => {
    plot.destroy();
    figure.remove();
  };
}
