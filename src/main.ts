import "mathlive";
import "mathlive/fonts.css";
import "./style.css";
import { Plot } from "./plot";
import type { NativeGraphDocument, NativeTableColumn } from "./engine";

type MathField = HTMLElement & {
  value: string;
  insert: (source: string) => boolean;
};
type ExpressionRow = {
  id: string;
  color: string;
  visible: boolean;
  root: HTMLElement;
  field: MathField;
  sliders: HTMLElement;
  sliderControls: Map<string, SliderControl>;
  error: HTMLElement;
  errorMark: HTMLElement;
  colorTrigger: HTMLButtonElement;
  colorMenu: HTMLElement;
  colorPicker: HTMLInputElement;
  colorHex: HTMLInputElement;
  visibilityAction: HTMLButtonElement;
};
type SliderExpression = NativeGraphDocument["expressions"][number] & {
  variableName: string;
  sliderBounds: NonNullable<NativeGraphDocument["expressions"][number]["sliderBounds"]>;
};
type SliderItem = { name: string; value: number; min: number; max: number; step?: number };
type SliderControl = {
  input: HTMLInputElement;
  output: HTMLOutputElement;
  min: number;
  max: number;
  step: string;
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
      <button
        class="dsl-toggle"
        type="button"
        role="switch"
        aria-label="DSL mode"
        aria-checked="false"
        aria-controls="dsl-editor"
      >
        <span>DSL</span>
        <span class="dsl-switch-track" aria-hidden="true"><span></span></span>
        <span class="dsl-toggle-state">Off</span>
      </button>
    </header>
    <div class="workspace">
      <aside class="expressions" aria-label="Expressions">
        <div class="panel-heading">
          <h1>Expressions</h1>
        </div>
        <div class="expression-table-wrap">
          <table class="expression-table">
            <thead>
              <tr>
                <th scope="col" class="expression-number-heading">Sl No</th>
                <th scope="col">Color</th>
                <th scope="col">Expression</th>
              </tr>
            </thead>
            <tbody class="expression-list"></tbody>
          </table>
        </div>
        <section id="dsl-editor" class="dsl-editor" aria-label="Desmos DSL input" hidden>
          <label for="dsl-source">Desmos DSL</label>
          <textarea id="dsl-source" spellcheck="false">@curve [color=#14748a]: y=sin(x)
@parabola [color=#c45a3d]: y=x^2
@circle [parametricDomain=(0,2\\pi), color=#4d7f58]: \\left(3+\\cos(t),3+\\sin(t)\\right)
@rose [polarDomain=(0,2\\pi), color=#8a63aa]: r=2\\cos(3\\theta)
%note hint: Hex colors use the #rrggbb format.
%table samples
  col latex=x_1 values=(-2,-1,0,1,2) points lines
  col latex=y_1 values=(4,1,0,1,4) color=#8a63aa</textarea>
          <div class="dsl-actions">
            <button class="dsl-compile" type="button">Graph DSL</button>
          </div>
          <div class="dsl-diagnostics" role="status" aria-live="polite"></div>
          <section class="dsl-notes" aria-label="DSL notes" hidden>
            <h2>Notes</h2>
            <div class="dsl-note-list"></div>
          </section>
          <section class="dsl-tables" aria-label="DSL table data" hidden>
            <h2>Table data</h2>
            <div class="dsl-table-list"></div>
          </section>
          <div class="dsl-sliders" role="group" aria-label="DSL parameters"></div>
        </section>
        <div class="engine-status" role="status" aria-live="polite"></div>
      </aside>
      <div
        class="sidebar-resizer"
        role="separator"
        aria-label="Resize expressions sidebar"
        aria-orientation="vertical"
        aria-valuemin="300"
        aria-valuemax="620"
        aria-valuenow="390"
        tabindex="0"
      ></div>
      <section class="graph-panel" aria-label="Graph">
        <div class="graph-toolbar">
          <div class="view-controls" role="group" aria-label="Graph controls">
            <button type="button" data-zoom="in" aria-label="Zoom in">+</button>
            <button type="button" data-zoom="out" aria-label="Zoom out">−</button>
            <span class="control-rule"></span>
            <button type="button" data-reset aria-label="Reset graph view">Reset</button>
          </div>
          <div class="dimension-controls">
            <button type="button" class="dimension-toggle" aria-pressed="false">3D</button>
            <label class="plane-select" hidden>
              Plane
              <select aria-label="Plane for 2D plots">
                <option value="xy">XY</option>
                <option value="xz">XZ</option>
                <option value="yz">YZ</option>
              </select>
            </label>
            <fieldset class="axis-scale-controls" hidden>
              <legend>Log scale</legend>
              <label><input type="checkbox" data-axis-scale="x"> X</label>
              <label><input type="checkbox" data-axis-scale="y"> Y</label>
              <label><input type="checkbox" data-axis-scale="z"> Z</label>
            </fieldset>
          </div>
        </div>
        <div class="plot-wrap">
          <canvas
            class="plot-canvas"
            aria-label="Graph. Use arrow keys to pan, plus and minus to zoom, and Home to reset."
            aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown + - Home"
            aria-describedby="graph-keyboard-help"
            role="img"
            tabindex="0"
          ></canvas>
          <div class="plot-3d" aria-label="3D graph" hidden></div>
          <p id="graph-keyboard-help" class="visually-hidden">
            Arrow keys pan the graph. Plus and minus zoom. Home resets the view.
          </p>
        </div>
      </section>
    </div>
  </main>
`;

const expressionTable = requiredElement<HTMLElement>(app, ".expression-table-wrap");
const expressionList = requiredElement<HTMLTableSectionElement>(app, ".expression-list");
const workspace = requiredElement<HTMLElement>(app, ".workspace");
const sidebarResizer = requiredElement<HTMLElement>(app, ".sidebar-resizer");
const canvas = requiredElement<HTMLCanvasElement>(app, ".plot-canvas");
const threeContainer = requiredElement<HTMLElement>(app, ".plot-3d");
const status = requiredElement<HTMLElement>(app, ".engine-status");
const dslToggle = requiredElement<HTMLButtonElement>(app, ".dsl-toggle");
const dslToggleState = requiredElement<HTMLElement>(dslToggle, ".dsl-toggle-state");
const dslPanel = requiredElement<HTMLElement>(app, ".dsl-editor");
const dslSource = requiredElement<HTMLTextAreaElement>(app, "#dsl-source");
const dslCompileButton = requiredElement<HTMLButtonElement>(app, ".dsl-compile");
const dslDiagnostics = requiredElement<HTMLElement>(app, ".dsl-diagnostics");
const dslSliders = requiredElement<HTMLElement>(app, ".dsl-sliders");
const dslNotes = requiredElement<HTMLElement>(app, ".dsl-notes");
const dslNoteList = requiredElement<HTMLElement>(app, ".dsl-note-list");
const dslTables = requiredElement<HTMLElement>(app, ".dsl-tables");
const dslTableList = requiredElement<HTMLElement>(app, ".dsl-table-list");
const dimensionToggle = requiredElement<HTMLButtonElement>(app, ".dimension-toggle");
const planeSelect = requiredElement<HTMLSelectElement>(app, ".plane-select select");
const planeControl = requiredElement<HTMLElement>(app, ".plane-select");
const axisScaleControls = requiredElement<HTMLElement>(app, ".axis-scale-controls");

let nextId = 1;
const rows: ExpressionRow[] = [];
const dslSliderControls = new Map<string, SliderControl>();
let selectedPlane: "xy" | "xz" | "yz" = "xy";
const axisScaleInputs = {
  x: requiredElement<HTMLInputElement>(axisScaleControls, '[data-axis-scale="x"]'),
  y: requiredElement<HTMLInputElement>(axisScaleControls, '[data-axis-scale="y"]'),
  z: requiredElement<HTMLInputElement>(axisScaleControls, '[data-axis-scale="z"]'),
};
const plot = new Plot(
  canvas,
  threeContainer,
  (diagnostics) => {
    for (const row of rows) {
      const message = diagnostics.get(row.id);
      row.error.textContent = message ?? "";
      row.errorMark.hidden = !message;
      row.errorMark.title = message ?? "";
      row.errorMark.setAttribute(
        "aria-label",
        message ? `Expression error: ${message}` : "",
      );
      row.root.classList.toggle("has-error", Boolean(message));
    }
    status.textContent = diagnostics.size ? "Check the highlighted expression." : "";
    status.classList.toggle("status-error", diagnostics.size > 0);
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
        : "";
      status.classList.remove("status-error");
    }
  },
  (graph) => {
    renderDslSliders(graph);
    renderDslContent(graph);
  },
  (variables) => renderExpressionSliders(variables),
);

function renderDslSliders(graph: NativeGraphDocument | undefined): void {
  const sliders: SliderItem[] = (graph?.expressions ?? []).filter(
    (expression): expression is SliderExpression =>
      Boolean(expression.variableName && expression.sliderBounds),
  ).map((expression) => ({
    name: expression.variableName,
    value: expression.initialValue ?? expression.sliderBounds.min,
    min: expression.sliderBounds.min,
    max: expression.sliderBounds.max,
    step: expression.sliderBounds.step,
  }));
  renderSliders(dslSliders, dslSliderControls, sliders, (name, value) => {
    plot.setDslVariable(name, value);
  });
}

function renderDslContent(graph: NativeGraphDocument | undefined): void {
  const notes = (graph?.expressions ?? []).filter(
    (expression): expression is typeof expression & { text: string } =>
      typeof expression.text === "string",
  );
  dslNoteList.replaceChildren(
    ...notes.map((note) => {
      const paragraph = document.createElement("p");
      paragraph.textContent = note.text;
      return paragraph;
    }),
  );
  dslNotes.hidden = notes.length === 0;

  const tables = (graph?.expressions ?? []).filter(
    (expression): expression is typeof expression & { tableColumns: NativeTableColumn[] } =>
      Array.isArray(expression.tableColumns),
  );
  dslTableList.replaceChildren(
    ...tables.map((tableExpression) => {
      const card = document.createElement("article");
      card.className = "dsl-table-card";
      const heading = document.createElement("h3");
      heading.textContent = tableExpression.id;
      card.append(heading);

      const table = document.createElement("table");
      table.className = "dsl-data-table";
      table.setAttribute("aria-label", `Values for table ${tableExpression.id}`);
      const header = document.createElement("thead");
      const headerRow = document.createElement("tr");
      for (const column of tableExpression.tableColumns) {
        const cell = document.createElement("th");
        cell.scope = "col";
        cell.textContent = column.latex;
        if (column.color) cell.style.borderBottomColor = column.color;
        if (!column.visible) cell.classList.add("is-hidden-column");
        headerRow.append(cell);
      }
      header.append(headerRow);
      const body = document.createElement("tbody");
      const rowCount = Math.max(...tableExpression.tableColumns.map((column) => column.values.length));
      const displayedRows = Math.min(rowCount, 100);
      for (let rowIndex = 0; rowIndex < displayedRows; rowIndex += 1) {
        const row = document.createElement("tr");
        for (const column of tableExpression.tableColumns) {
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
      card.append(table);
      if (rowCount > displayedRows) {
        const note = document.createElement("p");
        note.textContent = `Showing the first ${displayedRows} of ${rowCount} rows.`;
        card.append(note);
      }
      return card;
    }),
  );
  dslTables.hidden = tables.length === 0;
}

function renderExpressionSliders(
  variables: Array<{ expressionId: string; name: string; value: number }>,
): void {
  for (const row of rows) {
    const rowVariables = variables
      .filter((variable) => variable.expressionId === row.id)
      .map(({ name, value }) => ({ name, value, min: -10, max: 10, step: 0.1 }));
    renderSliders(row.sliders, row.sliderControls, rowVariables, (name, value) => {
      plot.setExpressionVariable(name, value);
    });
  }
}

function renderSliders(
  container: HTMLElement,
  controls: Map<string, SliderControl>,
  sliders: SliderItem[],
  onChange: (name: string, value: number) => void,
): void {
  const controlsMatch =
    sliders.length === controls.size &&
    sliders.every((expression) => {
      const control = controls.get(expression.name);
      const step = String(expression.step ?? "any");
      return (
        control !== undefined &&
        control.min === expression.min &&
        control.max === expression.max &&
        control.step === step
      );
    });

  if (controlsMatch) {
    for (const slider of sliders) {
      const control = controls.get(slider.name)!;
      const value = String(slider.value);
      control.output.textContent = value;
      if (document.activeElement !== control.input) control.input.value = value;
    }
    return;
  }

  controls.clear();
  container.replaceChildren();
  for (const slider of sliders) {
    const label = document.createElement("label");
    label.className = "parameter-slider";
    const heading = document.createElement("span");
    heading.className = "parameter-slider-heading";
    const name = document.createElement("strong");
    name.textContent = slider.name;
    const output = document.createElement("output");
    output.textContent = String(slider.value);
    heading.append(name, output);

    const input = document.createElement("input");
    input.type = "range";
    input.min = String(slider.min);
    input.max = String(slider.max);
    input.step = String(slider.step ?? "any");
    input.value = String(slider.value);
    input.setAttribute("aria-label", `${slider.name} slider`);
    input.addEventListener("input", () => {
      output.textContent = input.value;
      onChange(slider.name, input.valueAsNumber);
      status.classList.remove("status-error");
    });
    label.append(heading, input);
    container.append(label);
    controls.set(slider.name, {
      input,
      output,
      min: slider.min,
      max: slider.max,
      step: String(slider.step ?? "any"),
    });
  }
}

function updatePlot(): void {
  plot.setExpressions(expressionInputs());
  status.textContent = "";
  status.classList.remove("status-error");
}

function expressionInputs() {
  return rows
    .filter((row) => row.field.value.trim().length > 0)
    .map((row) => ({
      id: row.id,
      latex: row.field.value,
      color: row.color,
      visible: row.visible,
    }));
}

let activeColorMenu: { menu: HTMLElement; trigger: HTMLButtonElement } | undefined;

function closeColorMenu(restoreFocus = false): void {
  if (!activeColorMenu) return;
  const { menu, trigger } = activeColorMenu;
  menu.hidden = true;
  trigger.setAttribute("aria-expanded", "false");
  activeColorMenu = undefined;
  if (restoreFocus) trigger.focus();
}

document.addEventListener("pointerdown", (event) => {
  if (!activeColorMenu) return;
  const target = event.target;
  if (
    target instanceof Node &&
    !activeColorMenu.menu.contains(target) &&
    !activeColorMenu.trigger.contains(target)
  ) {
    closeColorMenu();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && activeColorMenu) {
    event.preventDefault();
    closeColorMenu(true);
  }
});

function addExpression(latex = "", shouldUpdatePlot = true): void {
  const id = `expression-${nextId++}`;
  const color = palette[(rows.length + palette.length) % palette.length];
  const root = document.createElement("tr");
  root.className = "expression-row";
  root.innerHTML = `
    <td class="expression-index-cell">
      <span class="expression-index"></span>
    </td>
    <td class="expression-color-cell">
      <button class="expression-color-trigger" type="button" aria-haspopup="dialog" aria-expanded="false">
        <span class="expression-color-swatch" aria-hidden="true"></span>
      </button>
      <div class="expression-color-menu" role="dialog" aria-label="Expression color and visibility" hidden>
        <button class="expression-visibility-action" type="button"></button>
        <label class="expression-color-picker-label">
          Pick color
          <input class="expression-color-picker" type="color" aria-label="Pick graph color">
        </label>
        <label class="expression-color-hex-label">
          Hex
          <input class="expression-color-hex" type="text" value="${color}" maxlength="7" spellcheck="false" aria-label="Hex graph color">
        </label>
      </div>
    </td>
    <td class="expression-cell">
      <div class="expression-field-row">
        <math-field class="math-input" virtual-keyboard-mode="manual"></math-field>
        <span class="expression-error-mark" role="img" aria-label="" title="" hidden>!</span>
        <button class="remove-expression" type="button" aria-label="Remove expression">×</button>
      </div>
      <div class="expression-error" aria-live="polite"></div>
      <div class="expression-sliders"></div>
      <div class="variable-shortcuts" role="group" aria-label="Insert graph variable">
        <button type="button" data-variable="x" aria-label="Insert x">x</button>
        <button type="button" data-variable="y" aria-label="Insert y">y</button>
      </div>
    </td>
  `;
  const field = root.querySelector("math-field") as MathField | null;
  const remove = root.querySelector<HTMLButtonElement>(".remove-expression");
  const colorTrigger = root.querySelector<HTMLButtonElement>(".expression-color-trigger");
  const colorMenu = root.querySelector<HTMLElement>(".expression-color-menu");
  const colorPicker = root.querySelector<HTMLInputElement>(".expression-color-picker");
  const colorHex = root.querySelector<HTMLInputElement>(".expression-color-hex");
  const visibilityAction = root.querySelector<HTMLButtonElement>(".expression-visibility-action");
  const insertX = root.querySelector<HTMLButtonElement>('[data-variable="x"]');
  const insertY = root.querySelector<HTMLButtonElement>('[data-variable="y"]');
  const sliders = root.querySelector<HTMLElement>(".expression-sliders");
  const error = root.querySelector<HTMLElement>(".expression-error");
  const errorMark = root.querySelector<HTMLElement>(".expression-error-mark");
  const index = root.querySelector<HTMLElement>(".expression-index");
  if (
    !field ||
    !remove ||
    !colorTrigger ||
    !colorMenu ||
    !colorPicker ||
    !colorHex ||
    !visibilityAction ||
    !insertX ||
    !insertY ||
    !sliders ||
    !error ||
    !errorMark ||
    !index
  ) {
    throw new Error("Expression row could not be created.");
  }

  field.value = latex;
  field.setAttribute("aria-label", `Expression ${rows.length + 1}`);
  remove.setAttribute("aria-label", `Remove expression ${rows.length + 1}`);
  colorTrigger.setAttribute("aria-label", `Expression ${rows.length + 1} color and visibility`);
  const row = {
    id,
    color,
    visible: true,
    root,
    field,
    sliders,
    sliderControls: new Map<string, SliderControl>(),
    error,
    errorMark,
    colorTrigger,
    colorMenu,
    colorPicker,
    colorHex,
    visibilityAction,
  };
  rows.push(row);
  index.textContent = String(rows.length);
  expressionList.append(root);
  colorPicker.value = color;
  root.style.setProperty("--curve-color", color);
  const renderColorControls = () => {
    colorHex.value = row.color;
    colorPicker.value = row.color;
    colorTrigger.dataset.hidden = String(!row.visible);
    colorTrigger.setAttribute(
      "aria-label",
      `Expression ${rows.indexOf(row) + 1} color and visibility, ${row.visible ? "visible" : "hidden"}`,
    );
    visibilityAction.textContent = row.visible ? "Hide graph" : "Show graph";
  };
  const setColor = (value: string) => {
    if (!/^#[\da-f]{6}$/i.test(value)) return;
    row.color = value.toLowerCase();
    root.style.setProperty("--curve-color", row.color);
    renderColorControls();
    plot.setExpressionAppearance(expressionInputs());
  };
  const openMenu = (event: Event) => {
    if (event.type === "contextmenu") event.preventDefault();
    closeColorMenu();
    const bounds = colorTrigger.getBoundingClientRect();
    colorMenu.hidden = false;
    colorTrigger.setAttribute("aria-expanded", "true");
    const menuWidth = colorMenu.offsetWidth;
    const menuHeight = colorMenu.offsetHeight;
    colorMenu.style.left = `${Math.max(8, Math.min(bounds.left, window.innerWidth - menuWidth - 8))}px`;
    colorMenu.style.top = `${Math.max(8, Math.min(bounds.bottom + 4, window.innerHeight - menuHeight - 8))}px`;
    activeColorMenu = { menu: colorMenu, trigger: colorTrigger };
    visibilityAction.focus();
  };
  renderColorControls();

  field.addEventListener("input", () => {
    error.textContent = "";
    errorMark.hidden = true;
    errorMark.title = "";
    errorMark.setAttribute("aria-label", "");
    root.classList.remove("has-error");
    if (rows[rows.length - 1] === row && field.value.trim()) {
      addExpression("", false);
    }
    updatePlot();
  });
  for (const [button, variable] of [
    [insertX, "x"],
    [insertY, "y"],
  ] as const) {
    button.addEventListener("click", () => {
      field.focus();
      field.insert(`\\,${variable}`);
    });
  }
  remove.addEventListener("click", () => {
    rows.splice(rows.indexOf(row), 1);
    root.remove();
    rows.forEach((remaining, position) => {
      const rowIndex = remaining.root.querySelector<HTMLElement>(".expression-index");
      if (rowIndex) rowIndex.textContent = String(position + 1);
      remaining.field.setAttribute("aria-label", `Expression ${position + 1}`);
      remaining.root
        .querySelector<HTMLButtonElement>(".remove-expression")
        ?.setAttribute("aria-label", `Remove expression ${position + 1}`);
      remaining.root
        .querySelector<HTMLButtonElement>(".expression-color-trigger")
        ?.setAttribute(
          "aria-label",
          `Expression ${position + 1} color and visibility, ${remaining.visible ? "visible" : "hidden"}`,
        );
    });
    if (!rows.length || rows[rows.length - 1].field.value.trim()) {
      addExpression("", false);
    }
    updatePlot();
  });
  colorTrigger.addEventListener("click", openMenu);
  colorTrigger.addEventListener("contextmenu", openMenu);
  visibilityAction.addEventListener("click", () => {
    row.visible = !row.visible;
    renderColorControls();
    closeColorMenu();
    updatePlot();
  });
  colorPicker.addEventListener("input", () => {
    setColor(colorPicker.value);
  });
  colorHex.addEventListener("input", () => {
    if (/^#[\da-f]{6}$/i.test(colorHex.value)) setColor(colorHex.value);
  });
  colorHex.addEventListener("change", () => {
    renderColorControls();
  });
  if (shouldUpdatePlot) updatePlot();
}

function showDslEditor(show: boolean): void {
  dslPanel.hidden = !show;
  expressionTable.hidden = show;
  dslToggle.setAttribute("aria-checked", String(show));
  dslToggleState.textContent = show ? "On" : "Off";
  if (show) {
    dslDiagnostics.textContent = "";
    renderDslContent(undefined);
    renderDslSliders(undefined);
    plot.setDsl(dslSource.value);
    status.textContent = "Compiling…";
    status.classList.remove("status-error");
  } else {
    dslDiagnostics.textContent = "";
    updatePlot();
  }
}

dslToggle.addEventListener("click", () => showDslEditor(dslPanel.hasAttribute("hidden")));
dslCompileButton.addEventListener("click", () => {
  dslDiagnostics.textContent = "";
  plot.setDsl(dslSource.value);
  status.textContent = "Compiling…";
  status.classList.remove("status-error");
});
app.querySelector<HTMLButtonElement>('[data-zoom="in"]')?.addEventListener("click", () => plot.zoom(0.8));
app.querySelector<HTMLButtonElement>('[data-zoom="out"]')?.addEventListener("click", () => plot.zoom(1.25));
app.querySelector<HTMLButtonElement>("[data-reset]")?.addEventListener("click", () => plot.resetView());
dimensionToggle.addEventListener("click", () => {
  const is3d = dimensionToggle.getAttribute("aria-pressed") !== "true";
  dimensionToggle.setAttribute("aria-pressed", String(is3d));
  dimensionToggle.textContent = is3d ? "2D" : "3D";
  dimensionToggle.setAttribute("aria-label", is3d ? "Switch to 2D view" : "Switch to 3D view");
  planeControl.hidden = !is3d;
  axisScaleControls.hidden = !is3d;
  plot.set3DMode(is3d);
});
const update3DOptions = () => {
  selectedPlane = planeSelect.value as typeof selectedPlane;
  plot.set3DOptions(selectedPlane, {
    xLogScale: axisScaleInputs.x.checked,
    yLogScale: axisScaleInputs.y.checked,
    zLogScale: axisScaleInputs.z.checked,
  });
};
planeSelect.addEventListener("change", update3DOptions);
for (const input of Object.values(axisScaleInputs)) {
  input.addEventListener("change", update3DOptions);
}

let sidebarWidth = 390;
let resizingPointer: number | undefined;

function resizeSidebar(width: number): void {
  const maximum = Math.max(300, Math.min(620, workspace.clientWidth - 328));
  sidebarWidth = Math.max(300, Math.min(maximum, width));
  workspace.style.setProperty("--sidebar-width", `${sidebarWidth}px`);
  sidebarResizer.setAttribute("aria-valuemax", String(maximum));
  sidebarResizer.setAttribute("aria-valuenow", String(Math.round(sidebarWidth)));
}

sidebarResizer.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || window.matchMedia("(max-width: 760px)").matches) return;
  resizingPointer = event.pointerId;
  sidebarResizer.setPointerCapture(event.pointerId);
  event.preventDefault();
});
sidebarResizer.addEventListener("pointermove", (event) => {
  if (event.pointerId === resizingPointer) resizeSidebar(event.clientX - workspace.getBoundingClientRect().left);
});
sidebarResizer.addEventListener("pointerup", (event) => {
  if (event.pointerId !== resizingPointer) return;
  resizingPointer = undefined;
  if (sidebarResizer.hasPointerCapture(event.pointerId)) {
    sidebarResizer.releasePointerCapture(event.pointerId);
  }
});
sidebarResizer.addEventListener("pointercancel", () => {
  resizingPointer = undefined;
});
sidebarResizer.addEventListener("keydown", (event) => {
  const step = event.shiftKey ? 48 : 16;
  if (event.key === "ArrowLeft") {
    resizeSidebar(sidebarWidth - step);
  } else if (event.key === "ArrowRight") {
    resizeSidebar(sidebarWidth + step);
  } else if (event.key === "Home") {
    resizeSidebar(300);
  } else if (event.key === "End") {
    resizeSidebar(620);
  } else {
    return;
  }
  event.preventDefault();
});
window.addEventListener("resize", () => resizeSidebar(sidebarWidth));
resizeSidebar(sidebarWidth);

addExpression("\\sin(x)");
addExpression("", false);
