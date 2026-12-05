import "mathlive";
import "mathlive/fonts.css";
import "./style.css";
import { Plot } from "./plot";

type MathField = HTMLElement & { value: string };
type ExpressionRow = {
  id: string;
  color: string;
  root: HTMLElement;
  field: MathField;
  error: HTMLElement;
};

const palette = ["#14748a", "#c45a3d", "#8a63aa", "#4d7f58", "#bd8b28"];
const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Calculator root element is missing.");

function requiredElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Calculator element ${selector} is missing.`);
  return element;
}

app.innerHTML = `
  <main class="calculator">
    <header class="topbar">
      <a class="wordmark" href="/" aria-label="Graphing Calculator home">
        <span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>
        <span>Graphing Calculator</span>
      </a>
      <p class="engine-note"><span class="engine-dot"></span>Running locally · Rust + WebAssembly</p>
    </header>
    <div class="workspace">
      <aside class="expressions" aria-label="Expressions">
        <div class="panel-heading">
          <div>
            <h1>Expressions</h1>
            <p>Type a function to see its shape.</p>
          </div>
          <div class="panel-actions">
            <button class="dsl-toggle" type="button" aria-label="Open Desmos DSL editor">DSL</button>
            <button class="add-expression" type="button" aria-label="Add expression">+</button>
          </div>
        </div>
        <div class="expression-list"></div>
        <section class="dsl-editor" aria-label="Desmos DSL input" hidden>
          <label for="dsl-source">Desmos DSL</label>
          <textarea id="dsl-source" spellcheck="false">@curve [color=blue]: y=sin(x)
@parabola [color=red]: y=x^2</textarea>
          <div class="dsl-actions">
            <button class="dsl-compile" type="button">Graph DSL</button>
            <button class="dsl-close" type="button">Math fields</button>
          </div>
          <div class="dsl-diagnostics" role="status" aria-live="polite"></div>
        </section>
        <div class="syntax-note">
          <span class="note-mark">i</span>
          <p>Try <code>x^2</code>, <code>\\exp(x)</code>, or <code>\\arcsin(x)</code>.</p>
        </div>
        <div class="engine-status" role="status" aria-live="polite">Starting math engine…</div>
      </aside>
      <section class="graph-panel" aria-label="Graph">
        <div class="graph-toolbar">
          <span class="view-label">2D graph</span>
          <div class="view-controls" aria-label="Graph controls">
            <button type="button" data-zoom="in" aria-label="Zoom in">+</button>
            <button type="button" data-zoom="out" aria-label="Zoom out">−</button>
            <span class="control-rule"></span>
            <button type="button" data-reset>Home</button>
          </div>
        </div>
        <div class="plot-wrap">
          <canvas class="plot-canvas" aria-label="Plot of the entered expressions" role="img"></canvas>
          <div class="canvas-hint">
            Drag to pan <span class="hint-separator">·</span>
            <span class="desktop-hint">Scroll to zoom</span>
            <span class="mobile-hint">Pinch to zoom</span>
          </div>
        </div>
        <div class="graph-footer"><span>y</span><span>Pan and zoom to explore</span><span>x</span></div>
      </section>
    </div>
    <footer class="footer"><span>Expressions are evaluated on this device.</span><span>No Desmos API · no account · no saved data</span></footer>
  </main>
`;

const expressionList = requiredElement<HTMLElement>(app, ".expression-list");
const canvas = requiredElement<HTMLCanvasElement>(app, ".plot-canvas");
const status = requiredElement<HTMLElement>(app, ".engine-status");
const addButton = requiredElement<HTMLButtonElement>(app, ".add-expression");
const dslToggle = requiredElement<HTMLButtonElement>(app, ".dsl-toggle");
const dslPanel = requiredElement<HTMLElement>(app, ".dsl-editor");
const dslSource = requiredElement<HTMLTextAreaElement>(app, "#dsl-source");
const dslCompileButton = requiredElement<HTMLButtonElement>(app, ".dsl-compile");
const dslCloseButton = requiredElement<HTMLButtonElement>(app, ".dsl-close");
const dslDiagnostics = requiredElement<HTMLElement>(app, ".dsl-diagnostics");
const syntaxNote = requiredElement<HTMLElement>(app, ".syntax-note");

let nextId = 1;
const rows: ExpressionRow[] = [];
const plot = new Plot(
  canvas,
  (diagnostics) => {
    for (const row of rows) {
      const message = diagnostics.get(row.id);
      row.error.textContent = message ?? "";
      row.root.classList.toggle("has-error", Boolean(message));
    }
    status.textContent = diagnostics.size
      ? `${diagnostics.size} expression${diagnostics.size === 1 ? "" : "s"} need attention`
      : "Graph is up to date";
  },
  (message) => {
    status.textContent = message;
    status.classList.add("status-error");
  },
  (diagnostics) => {
    dslDiagnostics.textContent = diagnostics
      .map((entry) => `Line ${entry.line}:${entry.col} ${entry.code}: ${entry.message}`)
      .join("\n");
    const errors = diagnostics.filter((entry) => entry.severity === "error").length;
    const warnings = diagnostics.length - errors;
    if (errors) {
      status.textContent = `DSL has ${errors} error${errors === 1 ? "" : "s"}`;
      status.classList.add("status-error");
    } else {
      status.textContent = warnings
        ? `DSL graphed with ${warnings} warning${warnings === 1 ? "" : "s"}`
        : "DSL graph is up to date";
      status.classList.remove("status-error");
    }
  },
);

function updatePlot(): void {
  plot.setExpressions(
    rows.map((row) => ({
      id: row.id,
      latex: row.field.value,
      color: row.color,
      visible: true,
    })),
  );
  status.textContent = "Updating graph…";
  status.classList.remove("status-error");
}

function addExpression(latex = ""): void {
  const id = `expression-${nextId++}`;
  const color = palette[(rows.length + palette.length) % palette.length];
  const root = document.createElement("article");
  root.className = "expression-row";
  root.innerHTML = `
    <div class="expression-topline">
      <span class="expression-index"></span>
      <button class="remove-expression" type="button" aria-label="Remove expression">×</button>
    </div>
    <math-field class="math-input" virtual-keyboard-mode="manual"></math-field>
    <div class="expression-error" aria-live="polite"></div>
  `;
  const field = root.querySelector("math-field") as MathField | null;
  const remove = root.querySelector<HTMLButtonElement>(".remove-expression");
  const error = root.querySelector<HTMLElement>(".expression-error");
  const index = root.querySelector<HTMLElement>(".expression-index");
  if (!field || !remove || !error || !index) throw new Error("Expression row could not be created.");

  field.value = latex;
  field.setAttribute("aria-label", `Expression ${rows.length + 1}`);
  root.style.setProperty("--curve-color", color);
  const row = { id, color, root, field, error };
  rows.push(row);
  index.textContent = String(rows.length);
  expressionList.append(root);
  field.addEventListener("input", updatePlot);
  remove.addEventListener("click", () => {
    rows.splice(rows.indexOf(row), 1);
    root.remove();
    rows.forEach((remaining, position) => {
      const rowIndex = remaining.root.querySelector<HTMLElement>(".expression-index");
      if (rowIndex) rowIndex.textContent = String(position + 1);
      remaining.field.setAttribute("aria-label", `Expression ${position + 1}`);
    });
    updatePlot();
  });
  updatePlot();
}

function showDslEditor(show: boolean): void {
  dslPanel.hidden = !show;
  expressionList.hidden = show;
  addButton.hidden = show;
  syntaxNote.hidden = show;
  if (show) {
    dslDiagnostics.textContent = "";
    plot.setDsl(dslSource.value);
    status.textContent = "Compiling DSL in Rust…";
    status.classList.remove("status-error");
  } else {
    dslDiagnostics.textContent = "";
    updatePlot();
  }
}

addButton.addEventListener("click", () => addExpression());
dslToggle.addEventListener("click", () => showDslEditor(true));
dslCloseButton.addEventListener("click", () => showDslEditor(false));
dslCompileButton.addEventListener("click", () => {
  dslDiagnostics.textContent = "";
  plot.setDsl(dslSource.value);
  status.textContent = "Compiling DSL in Rust…";
  status.classList.remove("status-error");
});
app.querySelector<HTMLButtonElement>('[data-zoom="in"]')?.addEventListener("click", () => plot.zoom(0.8));
app.querySelector<HTMLButtonElement>('[data-zoom="out"]')?.addEventListener("click", () => plot.zoom(1.25));
app.querySelector<HTMLButtonElement>("[data-reset]")?.addEventListener("click", () => plot.resetView());

addExpression("\\sin(x)");
