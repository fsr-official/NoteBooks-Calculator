import "mathlive/fonts.css";
import "./style.css";
import { Plot, type PlotExpression } from "./plot";
import type {
  DslDiagnostic,
  NativeGraphDocument,
  NativeTableColumn,
} from "./engine";
import type { AxisScale } from "./viewport";
import type { SeriesPoint } from "./series";
import type { FigureStyle, FigureTheme } from "./figure";
import {
  IMPORT_LIMITS,
  parseCsv,
  parseNpy,
  type ImportedTable,
} from "./data-import";
import {
  buildConfidenceEllipse,
  buildErrorBandPlot,
  buildFillBetweenPlot,
  buildHeatmapPlot,
  buildHistogramPlot,
  buildGroupedBarPlot,
  buildPiePlot,
  buildPcolormeshPlot,
  buildSpectrogramPlot,
  buildContourfPlot,
  buildContourPlot,
  buildTriContourfPlot,
  buildQuiverPlot,
  buildStatisticalPlot,
  buildStreamPlot,
  buildStackPlot,
  buildEventPlot,
  MAX_STATISTICAL_SAMPLES,
  polarToCartesian,
  buildSpectrogramField,
  summarizeSeries,
  ternaryToCartesian,
} from "./series";
import {
  clearFigureStylePresets,
  readFigureStylePresets,
  saveFigureStylePreset,
  type FigureStylePreset,
} from "./style-presets";
import {
  MAX_GRAPH_SPEC_BYTES,
  parseGraphSpec,
  serializeGraphSpec,
  type ImportedPlotType,
  type GraphSpec,
} from "./graph-spec";
import {
  nextSliderValue,
  validateSliderBounds,
  type SliderBounds,
} from "./slider-playback";
import {
  parseInterfaceThemePreference,
  resolveInterfaceTheme,
  type InterfaceTheme,
  type InterfaceThemePreference,
} from "./interface-theme";
import {
  explainDslDiagnostic,
  formatDslDiagnostic,
} from "./dsl-diagnostics";
import type { DslEditorController } from "./dsl-editor";
import {
  appendPreservedDslDraft,
  convertDslDocumentToExpressions,
  convertExpressionsToDsl,
} from "./mode-conversion";
import { announceGraphChange, serveEmbedWindow, type EmbedWindowHandlers } from "./embed-window";

type MathField = HTMLElement & {
  value: string;
  insert: (source: string) => boolean;
};
type ExpressionRow = {
  id: string;
  color: string;
  visible: boolean;
  lineWidth: number;
  lineStyle: NonNullable<PlotExpression["lineStyle"]>;
  annotationText: string;
  annotationArrow: boolean;
  annotationOffset: { x: number; y: number };
  panel: HTMLSelectElement;
  root: HTMLElement;
  field: MathField;
  sliders: HTMLElement;
  sliderControls: Map<string, SliderControl>;
  error: HTMLElement;
  errorMark: HTMLElement;
  orderHandle: HTMLButtonElement;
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
  name: string;
  mode: "dsl" | "expression";
  input: HTMLInputElement;
  output: HTMLOutputElement;
  playButton: HTMLButtonElement;
  speedInput: HTMLSelectElement;
  editableBounds: boolean;
  minInput?: HTMLInputElement;
  maxInput?: HTMLInputElement;
  stepInput?: HTMLInputElement;
  min: number;
  max: number;
  step: string;
};
type AnimationSliderChoice = {
  label: string;
  mode: "dsl" | "expression";
  name: string;
  control: SliderControl;
};

const palette = ["#14748a", "#c45a3d", "#8a63aa", "#4d7f58", "#bd8b28"];
const MAX_DATA_MARKERS = 10_000;
let importedTable: ImportedTable | undefined;
let importedPlot: PlotExpression | undefined;
let ternaryPreviousScales: { x: string; y: string } | undefined;
let polarPreviousScales: { x: string; y: string } | undefined;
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
      <div class="topbar-actions">
        <button class="sidebar-toggle" type="button" aria-label="Expand mode sidebar" aria-expanded="false" aria-controls="mode-sidebar" title="Toggle sidebar (Ctrl+B)">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4h12M4 10h12M4 16h12"/></svg>
        </button>
        <button
          class="appearance-toggle"
          type="button"
          aria-label="Dark mode"
          aria-pressed="false"
          title="Switch to dark mode"
        >
          <svg class="appearance-icon" viewBox="0 0 20 20" aria-hidden="true">
            <path class="moon-icon" d="M16.8 12.9A7.3 7.3 0 0 1 7.1 3.2a7.3 7.3 0 1 0 9.7 9.7Z" />
            <circle class="sun-icon" cx="10" cy="10" r="3" />
            <path class="sun-icon" d="M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4m9.2 9.2L16 16m0-12-1.4 1.4m-9.2 9.2L4 16" />
          </svg>
          <span class="appearance-toggle-label">Dark</span>
        </button>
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
      </div>
    </header>
    <nav class="mobile-view-tabs" aria-label="Calculator view">
      <button type="button" data-mobile-view="graph" aria-pressed="true">Graph</button>
      <button type="button" data-mobile-view="expressions" aria-pressed="false">Expressions</button>
    </nav>
    <div class="workspace">
      <aside id="mode-sidebar" class="sidebar collapsed" aria-label="Calculator modes">
        <nav class="sidebar-nav" aria-label="Mode selection">
          <button type="button" data-calculator-mode="graph-2d" aria-pressed="true" title="Graph 2D (Ctrl+1)">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 17v-2.5l4-4 3 3 4-5V17H3Z"/></svg><span>Graph 2D</span><kbd>Ctrl+1</kbd>
          </button>
          <button type="button" data-calculator-mode="graph-3d" aria-pressed="false" title="Graph 3D (Ctrl+2)">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2 3 6v8l7 4 7-4V6l-7-4Zm0 2.5L15 6.8v7.7L10 17.5 5 14.5V6.8L10 4.5Z"/></svg><span>Graph 3D</span><kbd>Ctrl+2</kbd>
          </button>
          <button type="button" data-calculator-mode="scientific" aria-pressed="false" title="Scientific Calculator (Ctrl+3)">
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="2" width="12" height="16" rx="2"/><path d="M7 5h6M7 9h1m3 0h2M7 12h1m3 0h2M7 15h1m3 0h2"/></svg><span>Scientific</span><kbd>Ctrl+3</kbd>
          </button>
          <button type="button" data-calculator-mode="data" aria-pressed="false" title="Data Import (Ctrl+4)">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8l-4-4Zm0 14H6V4h5v4h4v8ZM8 12h4m-4 2h4"/></svg><span>Data</span><kbd>Ctrl+4</kbd>
          </button>
          <button type="button" data-calculator-mode="dsl" aria-pressed="false" title="DSL Editor (Ctrl+5)">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 5-4 5 4 5m8-10 4 5-4 5m-2-12-4 14"/></svg><span>DSL Editor</span><kbd>Ctrl+5</kbd>
          </button>
          <button type="button" data-calculator-mode="figure" aria-pressed="false" title="Figure Settings (Ctrl+6)">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3h14v14H3V3Zm0 5h14M8 8v9"/></svg><span>Figure Settings</span><kbd>Ctrl+6</kbd>
          </button>
        </nav>
        <div class="sidebar-footer">
          <button id="sidebar-collapse" type="button" aria-label="Expand mode sidebar" title="Expand sidebar (Ctrl+B)">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 4-4 6 4 6M8 10h8"/></svg>
          </button>
        </div>
      </aside>
      <aside class="expressions" aria-label="Expressions">
        <div class="panel-heading">
          <h1>Expressions</h1>
          <div class="panel-actions">
            <button class="import-data-button" type="button" aria-controls="data-import">
              Import data
            </button>
            <button type="button" data-animation-open disabled>Animate</button>
            <button type="button" data-spec-export>Save JSON</button>
            <button type="button" data-spec-import>Load JSON</button>
          </div>
          <input class="graph-spec-file" type="file" accept=".json,application/json" aria-label="Choose a graph specification" hidden>
          <input
            class="data-file-input"
            type="file"
            accept=".csv,.npy,text/csv,application/octet-stream"
            aria-label="Choose a CSV or NumPy data file"
            hidden
          >
        </div>
        <div class="expression-table-wrap">
          <table class="expression-table">
            <thead>
              <tr>
                <th scope="col" class="expression-number-heading">Order</th>
                <th scope="col">Color</th>
                <th scope="col">Expression</th>
              </tr>
            </thead>
            <tbody class="expression-list"></tbody>
          </table>
        </div>
        <section class="imported-data" id="data-import" aria-label="Imported data" hidden>
          <div class="imported-data-heading">
            <h2>Data table</h2>
            <button type="button" class="remove-imported-data">Remove</button>
          </div>
          <p class="imported-data-status" role="status" aria-live="polite"></p>
          <div class="data-column-mapping">
            <label>
              X
              <select aria-label="X data column"></select>
            </label>
            <label>
              Y
              <select aria-label="Y data column"></select>
            </label>
            <label class="imported-second-y-column" hidden>
              Y2
              <select aria-label="Second Y data column"></select>
            </label>
            <label class="imported-category-column" hidden>
              Category labels
              <select aria-label="Category label column"></select>
            </label>
            <label class="imported-third-column" hidden>
              C
              <select aria-label="Third data column"></select>
            </label>
            <label class="imported-field-column imported-z-column" hidden>
              Z
              <select aria-label="Z data column"></select>
            </label>
            <label class="imported-field-column imported-u-column" hidden>
              U
              <select aria-label="U data column"></select>
            </label>
            <label class="imported-field-column imported-v-column" hidden>
              V
              <select aria-label="V data column"></select>
            </label>
            <label>
              Plot
              <select aria-label="Imported data plot type">
                <option value="LINE">Line</option>
                <option value="STEP">Step</option>
                <option value="STEM">Stem</option>
                <option value="BAR">Bar chart (X/Y)</option>
                <option value="GROUPED_BAR">Grouped bars (Y/Y2)</option>
                <option value="STACKED_BAR">Stacked bars (Y/Y2)</option>
                <option value="PIE">Pie chart</option>
                <option value="DONUT">Donut chart</option>
                <option value="FILL_BETWEEN">Fill between (Y/Y2)</option>
                <option value="HISTOGRAM">Histogram (Y values)</option>
                <option value="BOX">Box plot (Y values)</option>
                <option value="VIOLIN">Violin plot (Y values)</option>
                <option value="HEXBIN">Hexbin density (X/Y)</option>
                <option value="CONTOURF">Filled contours (X/Y/Z)</option>
                <option value="CONTOUR">Line contours (X/Y/Z)</option>
                <option value="HEATMAP">Heatmap (X/Y/Z centers)</option>
                <option value="PCOLORMESH">Pcolormesh (X/Y/Z vertices)</option>
                <option value="TRICONTOURF">Triangulated contours (scattered X/Y/Z)</option>
                <option value="SPECTROGRAM">Spectrogram (time/signal)</option>
                <option value="QUIVER">Vector arrows (X/Y/U/V)</option>
                <option value="STREAM">Streamlines (X/Y/U/V)</option>
                <option value="POLAR">Polar (angle/radius)</option>
                <option value="TERNARY">Ternary (A/B/C)</option>
                <option value="ERROR_BAND">Error band (X/Y/size)</option>
                <option value="CONFIDENCE_ELLIPSE">Confidence ellipse (X/Y)</option>
                <option value="STACKPLOT">Stacked area (Y1/Y2/...)</option>
                <option value="EVENTPLOT">Event/raster plot (positions)</option>
              </select>
            </label>
            <label class="imported-histogram-weight" hidden>
              Weights
              <select aria-label="Histogram weight column"></select>
            </label>
            <label class="imported-histogram-option" hidden>
              <input type="checkbox" class="imported-histogram-cumulative" aria-label="Cumulative histogram">
              Cumulative
            </label>
            <label class="imported-histogram-option" hidden>
              <input type="checkbox" class="imported-histogram-density" aria-label="Normalize histogram density">
              Density
            </label>
            <label class="imported-confidence-control" hidden>
              Coverage
              <select aria-label="Confidence ellipse coverage">
                <option value="0.9">90%</option>
                <option value="0.95" selected>95%</option>
                <option value="0.99">99%</option>
              </select>
            </label>
            <label class="imported-marker-toggle">
              Show markers
              <input type="checkbox" class="imported-show-points" checked aria-label="Show imported data markers">
            </label>
            <label>
              Marker
              <select class="imported-point-style" aria-label="Imported data marker style">
                <option value="POINT">Point</option>
                <option value="OPEN">Open circle</option>
                <option value="SQUARE">Square</option>
                <option value="TRIANGLE">Triangle</option>
                <option value="DIAMOND">Diamond</option>
                <option value="CROSS">Cross</option>
                <option value="PLUS">Plus</option>
                <option value="STAR">Star</option>
              </select>
            </label>
            <label class="imported-marker-size">
              Marker size
              <span>
                <input type="range" class="imported-point-size" min="2" max="24" step="1" value="9" aria-label="Imported data marker size">
                <output class="imported-point-size-output">9 px</output>
              </span>
            </label>
            <label>
              Color by
              <select class="imported-color-by" aria-label="Color imported markers by">
                <option value="NONE">None</option>
                <option value="X">X data</option>
                <option value="Y">Y data</option>
              </select>
            </label>
            <label>
              Colormap
              <select class="imported-color-map" aria-label="Imported plot colormap" disabled>
                <option value="viridis">Viridis</option>
                <option value="plasma">Plasma</option>
                <option value="cividis">Cividis</option>
              </select>
            </label>
            <label class="imported-colorbar-toggle">
              <input type="checkbox" class="imported-show-colorbar" aria-label="Show imported data colorbar" disabled>
              Colorbar
            </label>
            <label class="imported-step-control" hidden>
              Step position
              <select aria-label="Step position">
                <option value="PRE">Pre</option>
                <option value="POST">Post</option>
                <option value="MID">Mid</option>
              </select>
            </label>
          </div>
          <button type="button" class="plot-imported-data">Plot selected columns</button>
          <p class="imported-data-summary" aria-live="polite"></p>
          <div class="imported-data-preview"></div>
        </section>
        <section id="dsl-editor" class="dsl-editor" aria-label="Desmos DSL input" hidden>
          <label for="dsl-code-editor">Desmos DSL</label>
          <div id="dsl-code-editor" class="dsl-code-editor"></div>
          <textarea id="dsl-source" aria-hidden="true" hidden></textarea>
          <details class="dsl-syntax-helper">
            <summary>Syntax help and examples</summary>
            <p>Choose an example to insert it at the editor cursor.</p>
            <div class="dsl-example-list">
              <button type="button" data-dsl-example="curve">Curve</button>
              <button type="button" data-dsl-example="slider">Slider</button>
              <button type="button" data-dsl-example="parametric">Parametric</button>
              <button type="button" data-dsl-example="polar">Polar</button>
              <button type="button" data-dsl-example="table">Table</button>
              <button type="button" data-dsl-example="view">View bounds</button>
            </div>
            <p>
              Expressions use <code>@id: math</code>. Use
              <code>%view</code> for bounds and <code>%settings</code> for graph
              options. Completion is available while typing and with
              <kbd>Ctrl</kbd>+<kbd>Space</kbd>.
            </p>
          </details>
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
          <section class="dsl-statistical" aria-label="Statistical series" hidden>
            <h2>Statistical series</h2>
            <div class="dsl-statistical-list"></div>
          </section>
          <section class="dsl-field" aria-label="Field series" hidden>
            <h2>Field series</h2>
            <div class="dsl-field-list"></div>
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
          <div class="export-controls" role="group" aria-label="Export graph">
            <button type="button" data-export="svg">Export SVG</button>
            <button type="button" data-export="pdf">Export PDF</button>
          </div>
          <div class="figure-panel" role="region" aria-label="Figure settings">
            <div class="figure-panel-tabs" role="tablist" aria-label="Figure settings categories">
              <button role="tab" data-figure-tab="general" aria-selected="true" aria-controls="figure-tab-general" type="button">General</button>
              <button role="tab" data-figure-tab="axes" aria-selected="false" aria-controls="figure-tab-axes" type="button">Axes</button>
              <button role="tab" data-figure-tab="spines" aria-selected="false" aria-controls="figure-tab-spines" type="button">Spines</button>
              <button role="tab" data-figure-tab="colorbar" aria-selected="false" aria-controls="figure-tab-colorbar" type="button">Colorbar</button>
              <button role="tab" data-figure-tab="styles" aria-selected="false" aria-controls="figure-tab-styles" type="button">Styles</button>
            </div>
            <div class="figure-panel-content">
              <section id="figure-tab-general" role="tabpanel" aria-labelledby="figure-tab-general" hidden>
                <div class="figure-panel-section">
                  <h3>Size & Layout</h3>
                  <div class="figure-control-row">
                    <label>
                      Width
                      <input aria-label="Figure width in millimeters" data-figure-size="width" type="number" min="40" max="1000" step="1" value="180" required>
                      <span aria-hidden="true">mm</span>
                    </label>
                    <label>
                      Height
                      <input aria-label="Figure height in millimeters" data-figure-size="height" type="number" min="40" max="1000" step="1" value="110" required>
                      <span aria-hidden="true">mm</span>
                    </label>
                  </div>
                  <div class="figure-control-row">
                    <label>
                      Layout
                      <select aria-label="Figure layout" data-figure-layout>
                        <option value="1x1">1 panel</option>
                        <option value="1x2">2 panels</option>
                        <option value="2x2">4 panels</option>
                      </select>
                    </label>
                  </div>
                </div>
                <div class="figure-panel-section">
                  <h3>Theme & Visibility</h3>
                  <div class="figure-control-row">
                    <label>
                      Theme
                      <select aria-label="Figure theme" data-figure-theme>
                        <option value="paper">Paper</option>
                        <option value="night">Night</option>
                        <option value="monochrome">Monochrome</option>
                      </select>
                    </label>
                  </div>
                  <div class="figure-control-row">
                    <label class="figure-toggle">
                      <input aria-label="Show graph grid" data-figure-grid type="checkbox" checked>
                      <span class="toggle-track"><span class="toggle-thumb"></span></span>
                      Grid
                    </label>
                    <label class="figure-toggle">
                      <input aria-label="Show origin axes" data-figure-axes type="checkbox" checked>
                      <span class="toggle-track"><span class="toggle-thumb"></span></span>
                      Axes
                    </label>
                    <label class="figure-toggle">
                      <input aria-label="Show plot frame" data-figure-frame type="checkbox">
                      <span class="toggle-track"><span class="toggle-thumb"></span></span>
                      Frame
                    </label>
                    <label class="figure-toggle">
                      <input aria-label="Show graph legend" data-figure-legend type="checkbox">
                      <span class="toggle-track"><span class="toggle-thumb"></span></span>
                      Legend
                    </label>
                  </div>
                </div>
              </section>
              <section id="figure-tab-axes" role="tabpanel" aria-labelledby="figure-tab-axes" hidden>
                <div class="figure-panel-section">
                  <h3>Scale</h3>
                  <div class="figure-control-row">
                    <label>
                      X axis
                      <select aria-label="X axis scale" data-figure-scale="x">
                        <option value="linear">Linear</option>
                        <option value="log">Log</option>
                        <option value="symlog">Symlog</option>
                      </select>
                    </label>
                    <label>
                      Y axis
                      <select aria-label="Y axis scale" data-figure-scale="y">
                        <option value="linear">Linear</option>
                        <option value="log">Log</option>
                        <option value="symlog">Symlog</option>
                      </select>
                    </label>
                  </div>
                </div>
                <div class="figure-panel-section">
                  <h3>Ticks</h3>
                  <div class="figure-control-row">
                    <label>
                      Direction
                      <select aria-label="Axis tick direction" data-figure-ticks>
                        <option value="none">None</option>
                        <option value="outside">Outside</option>
                        <option value="inside">Inside</option>
                      </select>
                    </label>
                  </div>
                  <div class="figure-control-row">
                    <label class="figure-toggle">
                      <input aria-label="Show X minor ticks" data-figure-x-minor-ticks type="checkbox">
                      <span class="toggle-track"><span class="toggle-thumb"></span></span>
                      X minor ticks
                    </label>
                    <label class="figure-toggle">
                      <input aria-label="Show Y minor ticks" data-figure-y-minor-ticks type="checkbox">
                      <span class="toggle-track"><span class="toggle-thumb"></span></span>
                      Y minor ticks
                    </label>
                  </div>
                  <div class="figure-control-row">
                    <label>
                      Minor count
                      <input aria-label="Minor tick count (subdivisions per major interval)" data-figure-minor-tick-count type="number" min="1" max="10" value="4">
                    </label>
                  </div>
                  <div class="figure-control-row">
                    <label>
                      X tick format
                      <select aria-label="X axis tick format" data-figure-x-tick-format>
                        <option value="auto">Auto</option>
                        <option value="scientific">Scientific</option>
                        <option value="fixed">Fixed</option>
                      </select>
                    </label>
                    <label>
                      Y tick format
                      <select aria-label="Y axis tick format" data-figure-y-tick-format>
                        <option value="auto">Auto</option>
                        <option value="scientific">Scientific</option>
                        <option value="fixed">Fixed</option>
                      </select>
                    </label>
                  </div>
                  <div class="figure-control-row">
                    <label>
                      X precision
                      <input aria-label="X axis tick precision (decimal places for fixed format)" data-figure-x-tick-precision type="number" min="0" max="10" value="2">
                    </label>
                    <label>
                      Y precision
                      <input aria-label="Y axis tick precision (decimal places for fixed format)" data-figure-y-tick-precision type="number" min="0" max="10" value="2">
                    </label>
                  </div>
                  <div class="figure-control-row">
                    <label>
                      X positions
                      <input aria-label="X axis custom tick positions (comma-separated)" data-figure-x-tick-positions type="text" placeholder="e.g., -2, -1, 0, 1, 2">
                    </label>
                    <label>
                      Y positions
                      <input aria-label="Y axis custom tick positions (comma-separated)" data-figure-y-tick-positions type="text" placeholder="e.g., -1, 0, 1">
                    </label>
                  </div>
                  <p class="figure-help-text">Custom positions override automatic ticks. Use with Fixed format for precise control.</p>
                </div>
              </section>
              <section id="figure-tab-spines" role="tabpanel" aria-labelledby="figure-tab-spines" hidden>
                <div class="figure-panel-section">
                  <h3>Spine Visibility</h3>
                  <p class="figure-help-text">Control each spine independently. Frame shows all four; uncheck Frame for custom spine layouts.</p>
                  <div class="figure-spine-grid">
                    <label class="figure-spine-toggle">
                      <input aria-label="Show bottom spine" data-figure-spine-bottom type="checkbox">
                      <span class="spine-icon" data-spine="bottom" aria-hidden="true"></span>
                      <span>Bottom</span>
                    </label>
                    <label class="figure-spine-toggle">
                      <input aria-label="Show top spine" data-figure-spine-top type="checkbox">
                      <span class="spine-icon" data-spine="top" aria-hidden="true"></span>
                      <span>Top</span>
                    </label>
                    <label class="figure-spine-toggle">
                      <input aria-label="Show left spine" data-figure-spine-left type="checkbox">
                      <span class="spine-icon" data-spine="left" aria-hidden="true"></span>
                      <span>Left</span>
                    </label>
                    <label class="figure-spine-toggle">
                      <input aria-label="Show right spine" data-figure-spine-right type="checkbox">
                      <span class="spine-icon" data-spine="right" aria-hidden="true"></span>
                      <span>Right</span>
                    </label>
                  </div>
                  <div class="figure-spine-presets">
                    <button type="button" data-spine-preset="frame" aria-label="Show all spines (Frame)">Frame</button>
                    <button type="button" data-spine-preset="axes" aria-label="Bottom and left only (Axes)">Axes</button>
                    <button type="button" data-spine-preset="none" aria-label="Hide all spines">None</button>
                  </div>
                </div>
              </section>
              <section id="figure-tab-colorbar" role="tabpanel" aria-labelledby="figure-tab-colorbar" hidden>
                <div class="figure-panel-section">
                  <h3>Normalization</h3>
                  <div class="figure-control-row">
                    <label>
                      Type
                      <select aria-label="Colorbar normalization" data-figure-colorbar-normalization>
                        <option value="linear">Linear</option>
                        <option value="log">Log (positive data)</option>
                        <option value="symlog">Symlog</option>
                        <option value="power">Power</option>
                      </select>
                    </label>
                  </div>
                  <div class="figure-control-row" data-colorbar-power>
                    <label>
                      Gamma
                      <input aria-label="Colorbar gamma (power normalization)" data-figure-colorbar-gamma type="number" min="0.1" max="10" step="0.1" value="1">
                    </label>
                  </div>
                  <div class="figure-control-row">
                    <label>
                      Extend
                      <select aria-label="Colorbar extend for out-of-range values" data-figure-colorbar-extend>
                        <option value="neither">Neither</option>
                        <option value="both">Both</option>
                        <option value="min">Min</option>
                        <option value="max">Max</option>
                      </select>
                    </label>
                  </div>
                  <p class="figure-help-text">Applies to heatmaps, pcolormesh, contours, hexbin, spectrograms, quiver/stream. Log requires positive data. Gamma only for Power.</p>
                </div>
              </section>
              <section id="figure-tab-styles" role="tabpanel" aria-labelledby="figure-tab-styles" hidden>
                <div class="figure-panel-section">
                  <h3>Saved Styles</h3>
                  <div class="figure-control-row">
                    <label>
                      Style
                      <select aria-label="Saved figure style" data-style-preset>
                        <option value="">Choose style…</option>
                      </select>
                    </label>
                  </div>
                  <div class="figure-control-row">
                    <label>
                      Name
                      <input aria-label="Figure style name" data-style-name type="text" maxlength="48" placeholder="My publication style">
                    </label>
                  </div>
                  <div class="figure-control-row">
                    <button type="button" data-save-style class="figure-primary-button">Save style</button>
                    <button type="button" data-clear-styles class="figure-secondary-button">Clear all</button>
                  </div>
                  <p class="figure-help-text">Styles save all figure settings including axes, spines, colorbar, and theme. Stored locally in your browser.</p>
                </div>
              </section>
            </div>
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
      <section id="scientific-panel" class="mode-panel" aria-label="Scientific calculator" hidden>
        <div class="scientific-display-wrap">
          <div id="scientific-error" class="scientific-error" role="alert"></div>
          <output id="scientific-display" class="scientific-display" aria-label="Calculator display" tabindex="0">0</output>
        </div>
        <nav id="scientific-mode-btns" class="scientific-mode-btns" aria-label="Calculator keypad">
          <button type="button" data-mode="standard" aria-pressed="true">Standard</button>
          <button type="button" data-mode="functions" aria-pressed="false">Functions</button>
          <button type="button" data-mode="constants" aria-pressed="false">Constants</button>
          <button type="button" data-mode="history" aria-pressed="false">History</button>
        </nav>
        <div id="scientific-keypad" class="scientific-keypad" aria-label="Calculator keypad"></div>
        <div id="scientific-history" class="scientific-history" hidden></div>
      </section>
    </div>
    <dialog class="animation-dialog" aria-labelledby="animation-title">
      <form class="animation-form">
        <h2 id="animation-title">Animate a slider</h2>
        <label>
          Slider
          <select data-animation-slider></select>
        </label>
        <label>
          Frames
          <input data-animation-frames type="number" min="2" max="60" step="1" value="24" required>
        </label>
        <label>
          Frame delay
          <span>
            <input data-animation-delay type="number" min="20" max="1000" step="10" value="80" required>
            ms
          </span>
        </label>
        <p class="animation-limits">
          Sweeps the slider’s full range. Up to 60 frames at 960 × 720 pixels.
        </p>
        <p class="animation-status" data-animation-status role="status" aria-live="polite"></p>
        <div class="animation-actions">
          <button type="button" data-animation-close>Cancel</button>
          <button type="button" data-animation-start>Export GIF</button>
        </div>
      </form>
    </dialog>
  </main>
`;

const expressionTable = requiredElement<HTMLElement>(app, ".expression-table-wrap");
const expressionList = requiredElement<HTMLTableSectionElement>(app, ".expression-list");
const workspace = requiredElement<HTMLElement>(app, ".workspace");
const calculatorRoot = requiredElement<HTMLElement>(app, ".calculator");
const mobileViewTabs = requiredElement<HTMLElement>(app, ".mobile-view-tabs");
const expressionsPanel = requiredElement<HTMLElement>(app, ".expressions");
const graphPanel = requiredElement<HTMLElement>(app, ".graph-panel");
const scientificPanel = requiredElement<HTMLElement>(app, "#scientific-panel");
const scientificKeypad = requiredElement<HTMLElement>(app, "#scientific-keypad");
const zoomControlButtons = Array.from(
  app.querySelectorAll<HTMLButtonElement>('[data-zoom="in"], [data-zoom="out"]'),
);
const modeSidebar = requiredElement<HTMLElement>(app, "#mode-sidebar");
const modeButtons = Array.from(app.querySelectorAll<HTMLButtonElement>("[data-calculator-mode]"));
const sidebarToggle = requiredElement<HTMLButtonElement>(app, ".sidebar-toggle");
const sidebarCollapse = requiredElement<HTMLButtonElement>(app, "#sidebar-collapse");
const sidebarResizer = requiredElement<HTMLElement>(app, ".sidebar-resizer");
const canvas = requiredElement<HTMLCanvasElement>(app, ".plot-canvas");
const threeContainer = requiredElement<HTMLElement>(app, ".plot-3d");
const status = requiredElement<HTMLElement>(app, ".engine-status");
const appearanceToggle = requiredElement<HTMLButtonElement>(app, ".appearance-toggle");
const appearanceToggleLabel = requiredElement<HTMLElement>(
  appearanceToggle,
  ".appearance-toggle-label",
);
const dslToggle = requiredElement<HTMLButtonElement>(app, ".dsl-toggle");
const dslToggleState = requiredElement<HTMLElement>(dslToggle, ".dsl-toggle-state");
const dslPanel = requiredElement<HTMLElement>(app, ".dsl-editor");
const dslSource = requiredElement<HTMLTextAreaElement>(app, "#dsl-source");
const dslCodeEditorHost = requiredElement<HTMLElement>(app, "#dsl-code-editor");
const dslExampleButtons = Array.from(
  app.querySelectorAll<HTMLButtonElement>("[data-dsl-example]"),
);
const dslCompileButton = requiredElement<HTMLButtonElement>(app, ".dsl-compile");
const dslDiagnostics = requiredElement<HTMLElement>(app, ".dsl-diagnostics");
const dslSliders = requiredElement<HTMLElement>(app, ".dsl-sliders");
const dslNotes = requiredElement<HTMLElement>(app, ".dsl-notes");
const dslNoteList = requiredElement<HTMLElement>(app, ".dsl-note-list");
const dslTables = requiredElement<HTMLElement>(app, ".dsl-tables");
const dslTableList = requiredElement<HTMLElement>(app, ".dsl-table-list");
const dslStatisticalList = requiredElement<HTMLElement>(app, ".dsl-statistical-list");
const dslFieldList = requiredElement<HTMLElement>(app, ".dsl-field-list");
const dimensionToggle = requiredElement<HTMLButtonElement>(app, ".dimension-toggle");
const planeSelect = requiredElement<HTMLSelectElement>(app, ".plane-select select");
const planeControl = requiredElement<HTMLElement>(app, ".plane-select");
const axisScaleControls = requiredElement<HTMLElement>(app, ".axis-scale-controls");
const svgExportButton = requiredElement<HTMLButtonElement>(app, '[data-export="svg"]');
const pdfExportButton = requiredElement<HTMLButtonElement>(app, '[data-export="pdf"]');
const animationOpenButton = requiredElement<HTMLButtonElement>(app, "[data-animation-open]");
const animationDialog = requiredElement<HTMLDialogElement>(app, ".animation-dialog");
const animationSliderInput = requiredElement<HTMLSelectElement>(app, "[data-animation-slider]");
const animationFramesInput = requiredElement<HTMLInputElement>(app, "[data-animation-frames]");
const animationDelayInput = requiredElement<HTMLInputElement>(app, "[data-animation-delay]");
const animationStatus = requiredElement<HTMLElement>(app, "[data-animation-status]");
const animationCloseButton = requiredElement<HTMLButtonElement>(app, "[data-animation-close]");
const animationStartButton = requiredElement<HTMLButtonElement>(app, "[data-animation-start]");
const graphSpecExportButton = requiredElement<HTMLButtonElement>(app, "[data-spec-export]");
const graphSpecImportButton = requiredElement<HTMLButtonElement>(app, "[data-spec-import]");
const graphSpecFileInput = requiredElement<HTMLInputElement>(app, ".graph-spec-file");
const figureLayoutInput = requiredElement<HTMLSelectElement>(app, "[data-figure-layout]");
const figureThemeInput = requiredElement<HTMLSelectElement>(app, "[data-figure-theme]");
const figureStylePresetInput = requiredElement<HTMLSelectElement>(app, "[data-style-preset]");
const figureStyleNameInput = requiredElement<HTMLInputElement>(app, "[data-style-name]");
const saveFigureStyleButton = requiredElement<HTMLButtonElement>(app, "[data-save-style]");
const clearFigureStylesButton = requiredElement<HTMLButtonElement>(app, "[data-clear-styles]");
const figureGridInput = requiredElement<HTMLInputElement>(app, "[data-figure-grid]");
const figureAxesInput = requiredElement<HTMLInputElement>(app, "[data-figure-axes]");
const figureFrameInput = requiredElement<HTMLInputElement>(app, "[data-figure-frame]");
const figureTickInput = requiredElement<HTMLSelectElement>(app, "[data-figure-ticks]");
const figureLegendInput = requiredElement<HTMLInputElement>(app, "[data-figure-legend]");
const figureScaleInputs = {
  x: requiredElement<HTMLSelectElement>(app, '[data-figure-scale="x"]'),
  y: requiredElement<HTMLSelectElement>(app, '[data-figure-scale="y"]'),
};
const figureXTickPositionsInput = requiredElement<HTMLInputElement>(app, "[data-figure-x-tick-positions]");
const figureYTickPositionsInput = requiredElement<HTMLInputElement>(app, "[data-figure-y-tick-positions]");
const figureXTickFormatInput = requiredElement<HTMLSelectElement>(app, "[data-figure-x-tick-format]");
const figureYTickFormatInput = requiredElement<HTMLSelectElement>(app, "[data-figure-y-tick-format]");
const figureXTickPrecisionInput = requiredElement<HTMLInputElement>(app, "[data-figure-x-tick-precision]");
const figureYTickPrecisionInput = requiredElement<HTMLInputElement>(app, "[data-figure-y-tick-precision]");
const figureXMinorTicksInput = requiredElement<HTMLInputElement>(app, "[data-figure-x-minor-ticks]");
const figureYMinorTicksInput = requiredElement<HTMLInputElement>(app, "[data-figure-y-minor-ticks]");
const figureMinorTickCountInput = requiredElement<HTMLInputElement>(app, "[data-figure-minor-tick-count]");
const figureSpineBottomInput = requiredElement<HTMLInputElement>(app, "[data-figure-spine-bottom]");
const figureSpineTopInput = requiredElement<HTMLInputElement>(app, "[data-figure-spine-top]");
const figureSpineLeftInput = requiredElement<HTMLInputElement>(app, "[data-figure-spine-left]");
const figureSpineRightInput = requiredElement<HTMLInputElement>(app, "[data-figure-spine-right]");
const figureColorbarNormalizationInput = requiredElement<HTMLSelectElement>(app, "[data-figure-colorbar-normalization]");
const figureColorbarGammaInput = requiredElement<HTMLInputElement>(app, "[data-figure-colorbar-gamma]");
const figureColorbarExtendInput = requiredElement<HTMLSelectElement>(app, "[data-figure-colorbar-extend]");
const figureSizeInputs = {
  width: requiredElement<HTMLInputElement>(app, '[data-figure-size="width"]'),
  height: requiredElement<HTMLInputElement>(app, '[data-figure-size="height"]'),
};
const figurePanel = requiredElement<HTMLElement>(app, ".figure-panel");
const figureTabButtons = Array.from(app.querySelectorAll<HTMLButtonElement>("[data-figure-tab]"));
const figureTabPanels = Array.from(app.querySelectorAll<HTMLElement>("[role=tabpanel]"));
const figureSpinePresetButtons = Array.from(app.querySelectorAll<HTMLButtonElement>("[data-spine-preset]"));
const figureColorbarPowerRow = requiredElement<HTMLElement>(app, "[data-colorbar-power]");
const figureControls = figurePanel;
let savedFigureStyles: FigureStylePreset[] = [];
const importDataButton = requiredElement<HTMLButtonElement>(app, ".import-data-button");
const dataFileInput = requiredElement<HTMLInputElement>(app, ".data-file-input");
const importedDataPanel = requiredElement<HTMLElement>(app, ".imported-data");
const importedDataStatus = requiredElement<HTMLElement>(app, ".imported-data-status");
const importedDataPreview = requiredElement<HTMLElement>(app, ".imported-data-preview");
const xDataColumn = requiredElement<HTMLSelectElement>(app, '[aria-label="X data column"]');
const yDataColumn = requiredElement<HTMLSelectElement>(app, '[aria-label="Y data column"]');
const y2DataColumn = requiredElement<HTMLSelectElement>(
  app,
  '[aria-label="Second Y data column"]',
);
const categoryDataColumn = requiredElement<HTMLSelectElement>(
  app,
  '[aria-label="Category label column"]',
);
const thirdDataColumn = requiredElement<HTMLSelectElement>(
  app,
  '[aria-label="Third data column"]',
);
const zDataColumn = requiredElement<HTMLSelectElement>(app, '[aria-label="Z data column"]');
const uDataColumn = requiredElement<HTMLSelectElement>(app, '[aria-label="U data column"]');
const vDataColumn = requiredElement<HTMLSelectElement>(app, '[aria-label="V data column"]');
const fieldColumnControls = Array.from(app.querySelectorAll<HTMLElement>(".imported-field-column"));
const zFieldColumnControl = requiredElement<HTMLElement>(app, ".imported-z-column");
const uFieldColumnControl = requiredElement<HTMLElement>(app, ".imported-u-column");
const vFieldColumnControl = requiredElement<HTMLElement>(app, ".imported-v-column");
const thirdColumnControl = requiredElement<HTMLElement>(app, ".imported-third-column");
const secondYColumnControl = requiredElement<HTMLElement>(app, ".imported-second-y-column");
const categoryColumnControl = requiredElement<HTMLElement>(app, ".imported-category-column");
const importedPlotType = requiredElement<HTMLSelectElement>(
  app,
  '[aria-label="Imported data plot type"]',
);
const importedStepControl = requiredElement<HTMLElement>(app, ".imported-step-control");
const importedHistogramWeightControl = requiredElement<HTMLElement>(
  app,
  ".imported-histogram-weight",
);
const importedHistogramWeightColumn = requiredElement<HTMLSelectElement>(
  app,
  '[aria-label="Histogram weight column"]',
);
const importedHistogramControls = Array.from(
  app.querySelectorAll<HTMLElement>(".imported-histogram-option"),
);
const importedHistogramCumulative = requiredElement<HTMLInputElement>(
  app,
  ".imported-histogram-cumulative",
);
const importedHistogramDensity = requiredElement<HTMLInputElement>(
  app,
  ".imported-histogram-density",
);
const importedConfidenceControl = requiredElement<HTMLElement>(
  app,
  ".imported-confidence-control",
);
const importedConfidenceLevel = requiredElement<HTMLSelectElement>(
  app,
'[aria-label="Confidence ellipse coverage"]',
);
const importedDataSummary = requiredElement<HTMLElement>(app, ".imported-data-summary");
const importedStepWhere = requiredElement<HTMLSelectElement>(
  app,
  '[aria-label="Step position"]',
);
const importedShowPoints = requiredElement<HTMLInputElement>(app, ".imported-show-points");
const importedPointStyle = requiredElement<HTMLSelectElement>(app, ".imported-point-style");
const importedPointSize = requiredElement<HTMLInputElement>(app, ".imported-point-size");
const importedPointSizeOutput = requiredElement<HTMLOutputElement>(
  app,
  ".imported-point-size-output",
);
const importedColorBy = requiredElement<HTMLSelectElement>(app, ".imported-color-by");
const importedColorMap = requiredElement<HTMLSelectElement>(app, ".imported-color-map");
const importedShowColorbar = requiredElement<HTMLInputElement>(app, ".imported-show-colorbar");
const plotImportedDataButton = requiredElement<HTMLButtonElement>(app, ".plot-imported-data");
const removeImportedDataButton = requiredElement<HTMLButtonElement>(
  app,
  ".remove-imported-data",
);
const mobileViewButtons = Array.from(
  app.querySelectorAll<HTMLButtonElement>("[data-mobile-view]"),
);
const mobileViewport = window.matchMedia("(max-width: 760px)");
let mobileView: "graph" | "expressions" = "graph";
type CalculatorMode = "graph-2d" | "graph-3d" | "scientific" | "data" | "dsl" | "figure";
let activeCalculatorMode: CalculatorMode = "graph-2d";
let setScientificActive: ((active: boolean) => void) | undefined;
const appearanceMedia = window.matchMedia("(prefers-color-scheme: dark)");
let appearancePreference: InterfaceThemePreference = "system";
let activeAppearance: InterfaceTheme = appearanceMedia.matches ? "dark" : "light";
let updateGraphAppearance: ((dark: boolean) => void) | undefined;

function applyAppearance(theme: InterfaceTheme): void {
  activeAppearance = theme;
  document.documentElement.dataset.interfaceTheme = theme;
  appearanceToggle.setAttribute("aria-pressed", String(theme === "dark"));
  appearanceToggle.title = `Switch to ${theme === "dark" ? "light" : "dark"} mode`;
  appearanceToggle.setAttribute(
    "aria-label",
    `Switch to ${theme === "dark" ? "light" : "dark"} mode`,
  );
  appearanceToggleLabel.textContent = theme === "dark" ? "Light" : "Dark";
  figureThemeInput.title = theme === "dark"
    ? "Dark mode automatically uses the Night graph palette. Your selected graph theme returns in light mode."
    : "";
  updateGraphAppearance?.(theme === "dark");
}

try {
  appearancePreference = parseInterfaceThemePreference(
    window.localStorage.getItem("notebooks-calculator-interface-theme"),
  );
} catch (error) {
  status.textContent = error instanceof Error
    ? `Appearance preference could not be read: ${error.message}`
    : "Appearance preference could not be read.";
  status.classList.add("status-error");
}
applyAppearance(resolveInterfaceTheme(
  appearancePreference,
  appearanceMedia.matches ? "dark" : "light",
));

appearanceMedia.addEventListener("change", (event) => {
  if (appearancePreference === "system") {
    applyAppearance(event.matches ? "dark" : "light");
  }
});

appearanceToggle.addEventListener("click", () => {
  const nextTheme: InterfaceTheme = activeAppearance === "dark" ? "light" : "dark";
  appearancePreference = nextTheme;
  applyAppearance(nextTheme);
  try {
    window.localStorage.setItem("notebooks-calculator-interface-theme", nextTheme);
  } catch (error) {
    status.textContent = error instanceof Error
      ? `Appearance changed but could not be saved: ${error.message}`
      : "Appearance changed but could not be saved.";
    status.classList.add("status-error");
  }
});

let nextId = 1;
const rows: ExpressionRow[] = [];
const dslSliderControls = new Map<string, SliderControl>();
const convertedSliderBounds = new Map<
  string,
  { min: number; max: number; step?: number }
>();
const expressionSliderValues = new Map<string, number>();
let dslCodeEditorPromise: Promise<DslEditorController> | undefined;
let retainedDslSource: string | undefined;
let expressionModeBaseline: string | undefined;
let dslConversionLimitations: string[] = [];

async function ensureDslCodeEditor(): Promise<DslEditorController> {
  if (dslCodeEditorPromise) return dslCodeEditorPromise;
  status.textContent = "Loading DSL editor…";
  status.classList.remove("status-error");
  dslCodeEditorPromise = import("./dsl-editor")
    .then(({ createDslEditor }) => {
      status.textContent = "";
      return createDslEditor(
        dslCodeEditorHost,
        dslSource.value,
        (source) => {
          dslSource.value = source;
        },
        explainDslDiagnostic,
      );
    })
    .catch((error: unknown) => {
      status.textContent = "";
      dslCodeEditorPromise = undefined;
      throw error;
    });
  return dslCodeEditorPromise;
}

const dslExamples: Record<string, string> = {
  curve: "@curve: y=sin(x)",
  slider: "@a [slider=(-5,5,0.1)]: a=1\n@curve: y=a\\sin(x)",
  parametric:
    "@circle [parametricDomain=(0,2\\pi), color=#4d7f58]: \\left(3+\\cos(t),3+\\sin(t)\\right)",
  polar: "@rose [polarDomain=(0,2\\pi), color=#8a63aa]: r=2\\cos(3\\theta)",
  table:
    "%table samples\n  col latex=x_1 values=(-2,-1,0,1,2) points lines\n  col latex=y_1 values=(4,1,0,1,4) color=#8a63aa",
  view: "%view x=(-10,10) y=(-6,6)",
};

function reportDslEditorLoadError(error: unknown): void {
  status.textContent = error instanceof Error
    ? `DSL editor could not load: ${error.message}`
    : "DSL editor could not load.";
  status.classList.add("status-error");
  const existing = app!.querySelector<HTMLElement>(".mode-error-retry");
  if (existing) existing.remove();
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "mode-error-retry";
  retry.textContent = "Retry DSL editor";
  retry.addEventListener("click", () => {
    retry.remove();
    status.classList.remove("status-error");
    status.textContent = "";
    void ensureDslCodeEditor().catch(reportDslEditorLoadError);
  });
  app!.append(retry);
}

// Per-mode error boundary: reports a mode activation failure with a scoped
// message and a retry button that re-attempts the same mode, so a failing 3D,
// scientific, or DSL module degrades gracefully instead of leaving the
// calculator blank (WCAG 2.1 AA).
function reportModeError(mode: string, error: unknown): void {
  status.textContent = `${mode} mode could not be activated: ${error instanceof Error ? error.message : String(error)}`;
  status.classList.add("status-error");
  const existing = app!.querySelector<HTMLElement>(".mode-error-retry");
  if (existing) existing.remove();
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "mode-error-retry";
  retry.textContent = `Retry ${mode}`;
  retry.addEventListener("click", () => {
    retry.remove();
    status.classList.remove("status-error");
    status.textContent = "";
    void setCalculatorMode(mode as CalculatorMode);
  });
  app!.append(retry);
}

// Mode-specific error boundary: wraps rendering in a try/catch that displays
// a friendly error message and provides a retry button. The mode-specific
// reset function is called to clean up state before re-attempting.
function withErrorBoundary<T>(
  render: () => T,
  modeReset: () => void,
  errorMsg: string,
): T | null {
  try {
    return render();
  } catch (error) {
    // Display error state
    status.textContent = error instanceof Error ? `${errorMsg}: ${error.message}` : `${errorMsg}.`;
    status.classList.add("status-error");
    // Add retry UI
    const existingRetry = app?.querySelector<HTMLElement>(".mode-error-retry");
    if (existingRetry) existingRetry.remove();
    const retryBtn = document.createElement("button");
    retryBtn.className = "mode-error-retry";
    retryBtn.textContent = "Retry";
    retryBtn.addEventListener("click", () => {
      modeReset();
      retryBtn.remove();
      status.classList.remove("status-error");
      status.textContent = "";
      // Reset to graph-2d mode on retry
      setCalculatorMode("graph-2d");
    });
    app?.append(retryBtn);
    return null;
  }
}

for (const button of dslExampleButtons) {
  button.addEventListener("click", async () => {
    const example = dslExamples[button.dataset.dslExample ?? ""];
    if (!example) return;
    try {
      const editor = await ensureDslCodeEditor();
      editor.insertSnippet(example);
    } catch (error) {
      reportDslEditorLoadError(error);
    }
  });
}
let animationChoices: AnimationSliderChoice[] = [];
let isGifExporting = false;
let activeSliderPlayback: { control: SliderControl; timer: number } | undefined;
expressionList.inert = true;
expressionList.setAttribute("aria-busy", "true");
let mathLivePromise: Promise<boolean> | undefined;

function ensureMathLive(): Promise<boolean> {
  if (mathLivePromise) return mathLivePromise;

  const initialValues = rows.map((row) => row.field.value);
  expressionList.inert = true;
  expressionList.setAttribute("aria-busy", "true");
  status.textContent = "Loading math editor…";
  mathLivePromise = import("mathlive")
    .then(async () => {
      await customElements.whenDefined("math-field");
      rows.forEach((row, index) => {
        if (
          Object.prototype.hasOwnProperty.call(row.field, "value") &&
          !Reflect.deleteProperty(row.field, "value")
        ) {
          throw new Error("MathLive expression field could not be initialized.");
        }
        row.field.value = initialValues[index] ?? "";
      });
      expressionList.inert = false;
      expressionList.removeAttribute("aria-busy");
      status.textContent = "";
      status.classList.remove("status-error");
      return true;
    })
    .catch((error: unknown) => {
      expressionList.removeAttribute("aria-busy");
      status.textContent = error instanceof Error
        ? `Math editor could not load: ${error.message}`
        : "Math editor could not load. Reload the page to retry.";
      status.classList.add("status-error");
      return false;
    });
  return mathLivePromise;
}

let selectedPlane: "xy" | "xz" | "yz" = "xy";
const axisScaleInputs = {
  x: requiredElement<HTMLInputElement>(axisScaleControls, '[data-axis-scale="x"]'),
  y: requiredElement<HTMLInputElement>(axisScaleControls, '[data-axis-scale="y"]'),
  z: requiredElement<HTMLInputElement>(axisScaleControls, '[data-axis-scale="z"]'),
};

function renderDslFeedback(diagnostics: DslDiagnostic[]): void {
  const diagnosticButtons = diagnostics.map((entry) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `dsl-diagnostic${entry.severity === "warning" ? " is-warning" : ""}`;
    button.textContent = formatDslDiagnostic(entry);
    button.setAttribute(
      "aria-label",
      `Go to line ${entry.line}, column ${entry.col}: ${entry.code}`,
    );
    button.addEventListener("click", () => {
      if (dslCodeEditorPromise) {
        void dslCodeEditorPromise
          .then((editor) => editor.focusDiagnostic(entry.line, entry.col))
          .catch(reportDslEditorLoadError);
      }
    });
    return button;
  });
  const notices = dslConversionLimitations.map((limitation) => {
    const note = document.createElement("p");
    note.className = "dsl-conversion-note";
    note.textContent = limitation;
    return note;
  });
  dslDiagnostics.replaceChildren(...diagnosticButtons, ...notices);

  if (dslCodeEditorPromise) {
    void dslCodeEditorPromise
      .then((editor) => editor.setDiagnostics(diagnostics))
      .catch(reportDslEditorLoadError);
  }

  const errors = diagnostics.filter((entry) => entry.severity === "error").length;
  const warnings = diagnostics.length - errors;
  if (errors) {
    status.textContent = `DSL has ${errors} error${errors === 1 ? "" : "s"}`;
    status.classList.add("status-error");
  } else {
    const messages = [];
    if (warnings) messages.push(`${warnings} DSL warning${warnings === 1 ? "" : "s"}`);
    if (dslConversionLimitations.length) {
      messages.push(`${dslConversionLimitations.length} conversion note${
        dslConversionLimitations.length === 1 ? "" : "s"
      }`);
    }
    status.textContent = messages.join("; ");
    status.classList.remove("status-error");
  }
}

/**
 * Host-facing graph change notifications. The standalone app publishes the
 * current graph specification so a parent page can mirror or persist edits.
 */
const graphChangeListeners = new Set<(spec: GraphSpec) => void>();
let graphChangeTimer: number | undefined;
let lastGraphChangeSignature = "";

function announceGraphChangeNow(): void {
  let spec: GraphSpec;
  try {
    spec = currentGraphSpec();
  } catch {
    return;
  }
  const signature = JSON.stringify(spec);
  if (signature === lastGraphChangeSignature) return;
  lastGraphChangeSignature = signature;
  announceGraphChange(spec);
  for (const listener of [...graphChangeListeners]) {
    try {
      listener(spec);
    } catch {
      // A failing listener must not stop the remaining listeners.
    }
  }
}

function scheduleGraphChange(): void {
  if (graphChangeTimer !== undefined) return;
  graphChangeTimer = window.setTimeout(() => {
    graphChangeTimer = undefined;
    announceGraphChangeNow();
  }, 120);
}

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
    renderDslFeedback(diagnostics);
  },
  (graph) => {
    applyDslUiOptions(graph?.options);
    renderDslSliders(graph);
    renderDslContent(graph);
  },
  (variables) => renderExpressionSliders(variables),
  () => scheduleGraphChange(),
);
updateGraphAppearance = (dark) => plot.setInterfaceTheme(dark);
plot.setInterfaceTheme(activeAppearance === "dark");

let dslUiOptions: NativeGraphDocument["options"];
let dslUiSignature = "";

// Applies the DSL document's `%options` calculator-UI flags to the surrounding
// UI. DSL documents stay authoritative: options re-apply on every graph
// update, and clearing them restores the defaults.
function applyDslUiOptions(options: NativeGraphDocument["options"] | undefined): void {
  const signature = JSON.stringify([
    options?.keypad,
    options?.zoomButtons,
    options?.expressions,
    options?.settingsMenu,
  ]);
  if (signature === dslUiSignature) return;
  dslUiSignature = signature;
  dslUiOptions = options;
  scientificKeypad.hidden = options?.keypad === false;
  for (const button of zoomControlButtons) {
    button.hidden = options?.zoomButtons === false;
  }
  updateMobileView();
  syncFigureControls();
}

function renderDslSliders(graph: NativeGraphDocument | undefined): void {
  if (isGifExporting && !graph) return;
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
  renderSliders(
    dslSliders,
    dslSliderControls,
    sliders,
    (name, value) => plot.setDslVariable(name, value),
    "dsl",
    false,
  );
  updateAnimationControls();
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

  // Render statistical series (histogram, boxplot, violin, ecdf)
  // graph?.statisticalSeries is already NativeStatisticalSeries[] — no filter needed.
  dslStatisticalList.replaceChildren(
    ...(graph?.statisticalSeries ?? []).map((series) => {
      const listItem = document.createElement("div");
      listItem.className = "dsl-statistical-card";
      listItem.setAttribute(
        "aria-label",
        `${series.plotType} statistical series for ${series.sourceId}: ${series.points.length} points`,
      );
      const heading = document.createElement("h3");
      heading.textContent = `${series.plotType} (${series.sourceId})`;
      listItem.append(heading);

      const statsDiv = document.createElement("div");
      statsDiv.className = "dsl-statistical-stats";
      // Display basic stats based on plot type
      if (series.plotType === "HISTOGRAM") {
        const values = series.points.map((p) => p.y).sort((a, b) => a - b);
        const min = values[0];
        const max = values[values.length - 1];
        const median = values[Math.floor(values.length / 2)];
        statsDiv.innerHTML = `<p>Range: [${min}, ${max}]</p><p>Median: ${median.toFixed(2)}</p>`;
      } else if (series.plotType === "BOX") {
        const values = series.points.map((p) => p.y).sort((a, b) => a - b);
        const q1 = values[Math.floor(values.length * 0.25)];
        const median = values[Math.floor(values.length * 0.5)];
        const q3 = values[Math.floor(values.length * 0.75)];
        statsDiv.innerHTML = `<p>Q1: ${q1.toFixed(2)}</p><p>Median: ${median.toFixed(2)}</p><p>Q3: ${q3.toFixed(2)}</p>`;
      } else if (series.plotType === "VIOLIN") {
        const values = series.points.map((p) => p.y).sort((a, b) => a - b);
        const min = values[0];
        const max = values[values.length - 1];
        statsDiv.innerHTML = `<p>Range: [${min}, ${max}]</p>`;
      } else if (series.plotType === "ECDF") {
        const values = series.points.map((p) => p.y).sort((a, b) => a - b);
        statsDiv.innerHTML = `<p>Empirical CDF plotted with ${values.length} points</p>`;
      }
      listItem.append(statsDiv);
      return listItem;
    }),
  );
  dslStatisticalList.hidden = (graph?.statisticalSeries ?? []).length === 0;

  // Render field series (contour, streamplot, quiver)
  // graph?.fieldSeries is already NativeFieldSeries[] — no filter needed.
  dslFieldList.replaceChildren(
    ...(graph?.fieldSeries ?? []).map((series) => {
      const listItem = document.createElement("div");
      listItem.className = "dsl-field-card";
      listItem.setAttribute(
        "aria-label",
        `${series.plotType} field series for ${series.sourceId}: ${series.samples.length} samples`,
      );
      const heading = document.createElement("h3");
      heading.textContent = `${series.plotType} (${series.sourceId})`;
      listItem.append(heading);

      const statsDiv = document.createElement("div");
      statsDiv.className = "dsl-field-stats";
      if (series.plotType === "CONTOUR") {
        statsDiv.innerHTML = `<p>Contour plot with ${series.samples.length} sample points</p>`;
      } else if (series.plotType === "STREAM") {
        statsDiv.innerHTML = `<p>Streamplot with ${series.samples.length} sample points</p>`;
      } else if (series.plotType === "QUIVER") {
        statsDiv.innerHTML = `<p>Quiver plot with ${series.samples.length} sample points</p>`;
      }
      listItem.append(statsDiv);
      return listItem;
    }),
  );
  dslFieldList.hidden = (graph?.fieldSeries ?? []).length === 0;
}

function renderExpressionSliders(
  variables: Array<{ expressionId: string; name: string; value: number }>,
): void {
  if (variables.length === 0 && (isGifExporting || graphPanel.hidden)) return;
  const activeNames = new Set(variables.map(({ name }) => name));
  for (const name of expressionSliderValues.keys()) {
    if (!activeNames.has(name)) expressionSliderValues.delete(name);
  }
  for (const variable of variables) {
    expressionSliderValues.set(variable.name, variable.value);
  }
  for (const row of rows) {
    const rowVariables = variables
      .filter((variable) => variable.expressionId === row.id)
      .map(({ name, value }) => {
        const bounds = convertedSliderBounds.get(name);
        return {
          name,
          value,
          min: bounds?.min ?? -10,
          max: bounds?.max ?? 10,
          step: bounds?.step ?? 0.1,
        };
      });
    renderSliders(
      row.sliders,
      row.sliderControls,
      rowVariables,
      (name, value) => {
        expressionSliderValues.set(name, value);
        plot.setExpressionVariable(name, value);
      },
      "expression",
      true,
    );
  }
  updateAnimationControls();
}

function renderSliders(
  container: HTMLElement,
  controls: Map<string, SliderControl>,
  sliders: SliderItem[],
  onChange: (name: string, value: number) => void,
  mode: SliderControl["mode"],
  editableBounds: boolean,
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
        control.step === step &&
        control.editableBounds === editableBounds
      );
    });

  if (controlsMatch) {
    for (const slider of sliders) {
      const control = controls.get(slider.name)!;
      const value = String(slider.value);
      control.output.textContent = value;
      if (document.activeElement !== control.input) control.input.value = value;
      if (control.minInput && document.activeElement !== control.minInput) {
        control.minInput.value = String(control.min);
      }
      if (control.maxInput && document.activeElement !== control.maxInput) {
        control.maxInput.value = String(control.max);
      }
      if (control.stepInput && document.activeElement !== control.stepInput) {
        control.stepInput.value = control.step;
      }
    }
    return;
  }

  stopSliderPlayback();
  controls.clear();
  container.replaceChildren();
  for (const slider of sliders) {
    const item = document.createElement("div");
    item.className = "parameter-slider";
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

    const settings = document.createElement("div");
    settings.className = "parameter-slider-settings";
    settings.hidden = !editableBounds;
    const minInput = document.createElement("input");
    minInput.type = "number";
    minInput.step = "any";
    minInput.value = String(slider.min);
    minInput.setAttribute("aria-label", `${slider.name} lower bound`);
    const maxInput = document.createElement("input");
    maxInput.type = "number";
    maxInput.step = "any";
    maxInput.value = String(slider.max);
    maxInput.setAttribute("aria-label", `${slider.name} upper bound`);
    const stepInput = document.createElement("input");
    stepInput.type = "number";
    stepInput.min = "0";
    stepInput.step = "any";
    stepInput.value = String(slider.step ?? "");
    stepInput.setAttribute("aria-label", `${slider.name} step`);
    for (const [labelText, control] of [
      ["Min", minInput],
      ["Max", maxInput],
      ["Step", stepInput],
    ] as const) {
      const field = document.createElement("label");
      field.append(document.createTextNode(labelText), control);
      settings.append(field);
    }

    const rangeDescription = document.createElement("span");
    rangeDescription.className = "parameter-slider-range";
    rangeDescription.hidden = editableBounds;

    const actions = document.createElement("div");
    actions.className = "parameter-slider-actions";
    const playButton = document.createElement("button");
    playButton.type = "button";
    playButton.className = "parameter-slider-play";
    playButton.textContent = "Play";
    playButton.setAttribute("aria-pressed", "false");
    playButton.setAttribute("aria-label", `Play ${slider.name} animation`);
    const speedInput = document.createElement("select");
    speedInput.className = "parameter-slider-speed";
    speedInput.setAttribute("aria-label", `${slider.name} animation speed`);
    speedInput.replaceChildren(
      ...[
        ["0.5", "0.5×"],
        ["1", "1×"],
        ["2", "2×"],
        ["4", "4×"],
      ].map(([value, label]) => new Option(label, value)),
    );
    actions.append(playButton, speedInput);

    const control: SliderControl = {
      name: slider.name,
      mode,
      input,
      output,
      playButton,
      speedInput,
      editableBounds,
      ...(editableBounds ? { minInput, maxInput, stepInput } : {}),
      min: slider.min,
      max: slider.max,
      step: String(slider.step ?? "any"),
    };

    input.addEventListener("input", () => {
      output.textContent = input.value;
      onChange(slider.name, input.valueAsNumber);
      status.classList.remove("status-error");
    });
    playButton.addEventListener("click", () => toggleSliderPlayback(control));
    speedInput.addEventListener("change", () => {
      if (activeSliderPlayback?.control === control) startSliderPlayback(control);
    });
    if (editableBounds) {
      const commitBounds = () => {
        const min = minInput.valueAsNumber;
        const max = maxInput.valueAsNumber;
        const step = stepInput.valueAsNumber;
        const error = validateSliderBounds(min, max, step);
        if (error) {
          for (const field of [minInput, maxInput, stepInput]) {
            field.setAttribute("aria-invalid", "true");
            field.setCustomValidity(error);
          }
          status.textContent = `Slider ${slider.name}: ${error}`;
          status.classList.add("status-error");
          return;
        }

        for (const field of [minInput, maxInput, stepInput]) {
          field.removeAttribute("aria-invalid");
          field.setCustomValidity("");
        }
        control.min = min;
        control.max = max;
        control.step = String(step);
        input.min = String(min);
        input.max = String(max);
        input.step = String(step);
        const boundedValue = Math.min(max, Math.max(min, input.valueAsNumber));
        const alignedValue = min + Math.round((boundedValue - min) / step) * step;
        const value = Number(Math.min(max, Math.max(min, alignedValue)).toPrecision(12));
        input.value = String(value);
        output.textContent = input.value;
        convertedSliderBounds.set(slider.name, { min, max, step });
        onChange(slider.name, value);
        status.textContent = "";
        status.classList.remove("status-error");
        updateAnimationControls();
      };
      minInput.addEventListener("change", commitBounds);
      maxInput.addEventListener("change", commitBounds);
      stepInput.addEventListener("change", commitBounds);
      for (const field of [minInput, maxInput, stepInput]) {
        field.addEventListener("input", () => {
          field.removeAttribute("aria-invalid");
          field.setCustomValidity("");
        });
      }
    }

    rangeDescription.textContent =
      `Range ${slider.min} to ${slider.max}; step ${slider.step ?? "auto"}`;
    item.append(heading, input, settings, rangeDescription, actions);
    container.append(item);
    controls.set(slider.name, control);
  }
}

function stopSliderPlayback(control?: SliderControl): void {
  if (!activeSliderPlayback || (control && activeSliderPlayback.control !== control)) return;
  window.clearInterval(activeSliderPlayback.timer);
  activeSliderPlayback.control.playButton.textContent = "Play";
  activeSliderPlayback.control.playButton.setAttribute("aria-pressed", "false");
  activeSliderPlayback.control.playButton.setAttribute(
    "aria-label",
    `Play ${activeSliderPlayback.control.name} animation`,
  );
  activeSliderPlayback = undefined;
}

function startSliderPlayback(control: SliderControl): void {
  stopSliderPlayback();
  if (isGifExporting) return;

  control.playButton.textContent = "Pause";
  control.playButton.setAttribute("aria-pressed", "true");
  control.playButton.setAttribute(
    "aria-label",
    `Pause ${control.name} animation`,
  );
  const speed = Number(control.speedInput.value);
  const interval = Math.max(30, Math.round(120 / speed));
  const timer = window.setInterval(() => {
    const step = control.step === "any"
      ? (control.max - control.min) / 100
      : Number(control.step);
    try {
      control.input.value = String(
        nextSliderValue(control.input.valueAsNumber, {
          min: control.min,
          max: control.max,
          step,
        }),
      );
      control.input.dispatchEvent(new Event("input", { bubbles: true }));
    } catch (error) {
      stopSliderPlayback(control);
      status.textContent = error instanceof Error
        ? error.message
        : "Slider animation stopped because its range is invalid.";
      status.classList.add("status-error");
    }
  }, interval);
  activeSliderPlayback = { control, timer };
}

function toggleSliderPlayback(control: SliderControl): void {
  if (activeSliderPlayback?.control === control) stopSliderPlayback(control);
  else startSliderPlayback(control);
}

function updateAnimationControls(): void {
  if (isGifExporting) return;
  const is3d = dimensionToggle.getAttribute("aria-pressed") === "true";
  animationChoices = dslPanel.hidden
    ? rows.flatMap((row) =>
        [...row.sliderControls].map(([name, control]) => ({
          label: `${name} (${row.id})`,
          mode: "expression" as const,
          name,
          control,
        })),
      )
    : [...dslSliderControls].map(([name, control]) => ({
        label: name,
        mode: "dsl" as const,
        name,
        control,
      }));
  if (
    activeSliderPlayback &&
    !animationChoices.some((choice) => choice.control === activeSliderPlayback?.control)
  ) {
    stopSliderPlayback();
  }
  animationSliderInput.replaceChildren(
    ...animationChoices.map((choice, index) => new Option(choice.label, String(index))),
  );
  animationOpenButton.disabled = is3d || animationChoices.length === 0;
  animationOpenButton.title = is3d
    ? "GIF animation export is available only in 2D mode."
    : animationChoices.length === 0
      ? "Add a slider to animate the graph."
      : "";
}

function updateFigureOptions(): void {
  const [rowsCount, columnsCount] = figureLayoutInput.value.split("x").map(Number);
  const panelCount = rowsCount * columnsCount;
  for (const row of rows) {
    const panelLabel = row.panel.closest(".expression-panel-control");
    if (panelLabel instanceof HTMLLabelElement) panelLabel.hidden = panelCount === 1;
    for (const option of row.panel.options) {
      option.disabled = Number(option.value) > panelCount;
    }
    if (Number(row.panel.value) > panelCount) row.panel.value = "1";
  }
  plot.setFigureOptions(
    { rows: rowsCount, columns: columnsCount, gapMm: panelCount === 1 ? 0 : 4 },
    {
      x: parseAxisScale(figureScaleInputs.x.value),
      y: parseAxisScale(figureScaleInputs.y.value),
    },
  );
}

function updateAxisAppearance(): void {
  const tickDirection = figureTickInput.value;
  if (tickDirection !== "none" && tickDirection !== "inside" && tickDirection !== "outside") {
    throw new Error(`Unsupported axis tick direction: ${tickDirection}.`);
  }
  plot.setAxisAppearance({
    showGrid: figureGridInput.checked,
    showAxes: figureAxesInput.checked,
    showFrame: figureFrameInput.checked,
    tickDirection,
    showLegend: figureLegendInput.checked,
  });
  updateAdvancedAxisOptions();
}

function updateAdvancedAxisOptions(): void {
  const parsePositions = (value: string): number[] | undefined => {
    if (!value.trim()) return undefined;
    return value.split(",").map((s) => parseFloat(s.trim())).filter((n) => Number.isFinite(n));
  };
  plot.setXAxisOptions({
    tickPositions: parsePositions(figureXTickPositionsInput.value),
    tickFormatter: figureXTickFormatInput.value as "auto" | "scientific" | "fixed",
    tickPrecision: parseInt(figureXTickPrecisionInput.value, 10) || 0,
    minorTicks: figureXMinorTicksInput.checked,
    minorTickCount: parseInt(figureMinorTickCountInput.value, 10) || 4,
  });
  plot.setYAxisOptions({
    tickPositions: parsePositions(figureYTickPositionsInput.value),
    tickFormatter: figureYTickFormatInput.value as "auto" | "scientific" | "fixed",
    tickPrecision: parseInt(figureYTickPrecisionInput.value, 10) || 0,
    minorTicks: figureYMinorTicksInput.checked,
    minorTickCount: parseInt(figureMinorTickCountInput.value, 10) || 4,
  });
}

function updateSpineOptions(): void {
  const spines = [];
  if (figureSpineBottomInput.checked) spines.push({ side: "bottom" as const, visible: true });
  if (figureSpineTopInput.checked) spines.push({ side: "top" as const, visible: true });
  if (figureSpineLeftInput.checked) spines.push({ side: "left" as const, visible: true });
  if (figureSpineRightInput.checked) spines.push({ side: "right" as const, visible: true });
  plot.setSpines(spines);
}

function updateColorbarOptions(): void {
  plot.setColorbarOptions({
    normalization: figureColorbarNormalizationInput.value as "linear" | "log" | "symlog" | "power",
    gamma: parseFloat(figureColorbarGammaInput.value) || 1,
    extend: figureColorbarExtendInput.value as "neither" | "both" | "min" | "max",
  });
}

function reportStyleError(error: unknown): void {
  status.textContent = error instanceof Error
    ? error.message
    : "The figure style could not be saved or loaded.";
  status.classList.add("status-error");
}

function renderSavedFigureStyles(selectedName = ""): void {
  figureStylePresetInput.replaceChildren(new Option("Choose style…", ""));
  for (const preset of savedFigureStyles) {
    figureStylePresetInput.add(new Option(preset.name, preset.name));
  }
  figureStylePresetInput.value = selectedName;
}

function loadSavedFigureStyles(): void {
  try {
    savedFigureStyles = readFigureStylePresets(window.localStorage);
    renderSavedFigureStyles();
  } catch (error) {
    reportStyleError(error);
  }
}

function readFigureTheme(): "paper" | "night" | "monochrome" {
  const theme = figureThemeInput.value;
  if (theme === "paper" || theme === "night" || theme === "monochrome") return theme;
  throw new Error(`Unsupported figure theme: ${theme}.`);
}

function readFigureTickDirection(): "none" | "inside" | "outside" {
  const direction = figureTickInput.value;
  if (direction === "none" || direction === "inside" || direction === "outside") {
    return direction;
  }
  throw new Error(`Unsupported axis tick direction: ${direction}.`);
}

function currentFigureStyle(): Omit<FigureStylePreset, "name"> {
  const parsePositions = (value: string): number[] => {
    if (!value.trim()) return [];
    return value.split(",").map((s) => parseFloat(s.trim())).filter((n) => Number.isFinite(n));
  };
  const xAxisPositions = parsePositions(figureXTickPositionsInput.value);
  const yAxisPositions = parsePositions(figureYTickPositionsInput.value);
  return {
    theme: readFigureTheme(),
    showGrid: figureGridInput.checked,
    showAxes: figureAxesInput.checked,
    showFrame: figureFrameInput.checked,
    tickDirection: readFigureTickDirection(),
    showLegend: figureLegendInput.checked,
    xAxis: {
      tickPositions: xAxisPositions.length ? xAxisPositions : undefined,
      tickFormatter: figureXTickFormatInput.value === "auto" ? undefined : figureXTickFormatInput.value as "auto" | "scientific" | "fixed",
      tickPrecision: parseInt(figureXTickPrecisionInput.value, 10) || undefined,
      minorTicks: figureXMinorTicksInput.checked || undefined,
      minorTickCount: parseInt(figureMinorTickCountInput.value, 10) || undefined,
    },
    yAxis: {
      tickPositions: yAxisPositions.length ? yAxisPositions : undefined,
      tickFormatter: figureYTickFormatInput.value === "auto" ? undefined : figureYTickFormatInput.value as "auto" | "scientific" | "fixed",
      tickPrecision: parseInt(figureYTickPrecisionInput.value, 10) || undefined,
      minorTicks: figureYMinorTicksInput.checked || undefined,
      minorTickCount: parseInt(figureMinorTickCountInput.value, 10) || undefined,
    },
    spines: [
      ...(figureSpineBottomInput.checked ? [{ side: "bottom" as const, visible: true }] : []),
      ...(figureSpineTopInput.checked ? [{ side: "top" as const, visible: true }] : []),
      ...(figureSpineLeftInput.checked ? [{ side: "left" as const, visible: true }] : []),
      ...(figureSpineRightInput.checked ? [{ side: "right" as const, visible: true }] : []),
    ],
    colorbar: {
      normalization: figureColorbarNormalizationInput.value === "linear" ? undefined : figureColorbarNormalizationInput.value as "linear" | "log" | "symlog" | "power",
      gamma: parseFloat(figureColorbarGammaInput.value) !== 1 ? parseFloat(figureColorbarGammaInput.value) : undefined,
      extend: figureColorbarExtendInput.value === "neither" ? undefined : figureColorbarExtendInput.value as "neither" | "both" | "min" | "max",
    },
  };
}

function parseAxisScale(value: string): AxisScale {
  if (value === "linear" || value === "log" || value === "symlog") return value;
  throw new Error(`Unsupported axis scale: ${value}`);
}

function isStatisticalPlotType(
  value: string,
): value is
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
  | "CONTOURF"
  | "CONTOUR"
  | "QUIVER"
  | "STREAM"
  | "ERROR_BAND"
  | "CONFIDENCE_ELLIPSE"
  | "STACKPLOT"
  | "EVENTPLOT" {
  return value === "BAR" || value === "GROUPED_BAR" || value === "STACKED_BAR" ||
    value === "PIE" || value === "DONUT" || value === "FILL_BETWEEN" ||
    value === "HISTOGRAM" || value === "BOX" || value === "VIOLIN" ||
    value === "HEXBIN" || value === "HEATMAP" || value === "PCOLORMESH" ||
    value === "TRICONTOURF" || value === "SPECTROGRAM" ||
    value === "CONTOURF" || value === "CONTOUR" || value === "QUIVER" || value === "STREAM" || value === "ERROR_BAND" ||
    value === "CONFIDENCE_ELLIPSE" || value === "STACKPLOT" || value === "EVENTPLOT";
}

function syncFigureControls(is3d = dimensionToggle.getAttribute("aria-pressed") === "true"): void {
  const expressionDisabled = is3d || !dslPanel.hidden;
  const importedDisabled = is3d;
  figurePanel.hidden = expressionDisabled || dslUiOptions?.settingsMenu === false;
  const statisticalPlot = isStatisticalPlotType(importedPlotType.value);
  const colorizedFieldPlot = [
    "CONTOURF", "CONTOUR", "HEATMAP", "PCOLORMESH", "TRICONTOURF", "SPECTROGRAM",
  ].includes(importedPlotType.value);
  const colorbarPlot = importedPlotType.value === "HEXBIN" || colorizedFieldPlot;
  const vectorFieldPlot = importedPlotType.value === "QUIVER" ||
    importedPlotType.value === "STREAM";
  const spectrogramPlot = importedPlotType.value === "SPECTROGRAM";
  const secondYPlot = [
    "GROUPED_BAR", "STACKED_BAR", "FILL_BETWEEN", "HISTOGRAM", "ERROR_BAND",
  ].includes(
    importedPlotType.value,
  );
  const histogramPlot = importedPlotType.value === "HISTOGRAM";
  const confidencePlot = importedPlotType.value === "CONFIDENCE_ELLIPSE";
  const categoryPlot = [
    "BAR", "GROUPED_BAR", "STACKED_BAR", "PIE", "DONUT",
  ].includes(importedPlotType.value);
  const ternaryPlot = importedPlotType.value === "TERNARY" ||
    importedPlot?.tableSeries?.some((series) => series.coordinateType === "TERNARY") === true;
  const polarPlot = importedPlotType.value === "POLAR" ||
    importedPlot?.tableSeries?.some((series) => series.coordinateType === "POLAR") === true;
  for (const control of [
    importedPlotType,
    importedStepWhere,
    y2DataColumn,
    importedHistogramWeightColumn,
    importedHistogramCumulative,
    importedHistogramDensity,
    importedConfidenceLevel,
    categoryDataColumn,
    importedShowPoints,
    importedPointStyle,
    importedPointSize,
    importedColorBy,
    zDataColumn,
    uDataColumn,
    vDataColumn,
  ]) {
    control.disabled = importedDisabled;
    control.title = importedDisabled
      ? "Imported plotting is available only in 2D mode."
      : "";
  }
  if (statisticalPlot) {
    for (const control of [
      importedShowPoints,
      importedPointStyle,
      importedPointSize,
    ]) {
      control.disabled = importedDisabled || !confidencePlot;
      control.title = importedDisabled
        ? "Imported plotting is available only in 2D mode."
        : confidencePlot
          ? ""
          : "Marker styling is unavailable for this statistical plot.";
    }
    importedColorBy.disabled = true;
    importedColorBy.title = "Color mapping is unavailable for statistical plots.";
  }
  if (polarPlot) {
    importedColorBy.disabled = true;
    importedColorBy.title = "Color mapping is unavailable for polar coordinates.";
  }
  zDataColumn.disabled = importedDisabled || !colorizedFieldPlot || spectrogramPlot;
  zDataColumn.title = importedPlotType.value === "TRICONTOURF"
    ? "Choose scattered, distinct X/Y coordinates and a numeric Z column."
    : colorizedFieldPlot && !spectrogramPlot
    ? "Choose Z values for the selected scalar field."
    : "";
  uDataColumn.disabled = importedDisabled || !vectorFieldPlot;
  vDataColumn.disabled = importedDisabled || !vectorFieldPlot;
  for (const control of [uDataColumn, vDataColumn]) {
    control.title = vectorFieldPlot
      ? "Choose vector components on a complete rectilinear grid."
      : "";
  }
  importedColorMap.disabled = importedDisabled ||
    (statisticalPlot && !colorbarPlot) ||
    polarPlot ||
    (!colorbarPlot && importedColorBy.value === "NONE");
  importedShowColorbar.disabled = importedDisabled ||
    (statisticalPlot && !colorbarPlot) ||
    polarPlot ||
    (!colorbarPlot && importedColorBy.value === "NONE");
  for (const input of Object.values(figureScaleInputs)) {
    input.disabled = expressionDisabled || ternaryPlot || polarPlot;
    input.title = ternaryPlot || polarPlot
      ? "Ternary and polar plots use fixed linear axes."
      : "";
  }
  y2DataColumn.disabled = importedDisabled || !secondYPlot;
  importedHistogramWeightColumn.disabled = importedDisabled || !histogramPlot;
  importedHistogramCumulative.disabled = importedDisabled || !histogramPlot;
  importedHistogramDensity.disabled = importedDisabled || !histogramPlot;
  importedConfidenceLevel.disabled = importedDisabled || !confidencePlot;
  categoryDataColumn.disabled = importedDisabled || !categoryPlot;
  secondYColumnControl.hidden = !secondYPlot;
  importedHistogramWeightControl.hidden = !histogramPlot;
  for (const control of importedHistogramControls) control.hidden = !histogramPlot;
  importedConfidenceControl.hidden = !confidencePlot;
  categoryColumnControl.hidden = !categoryPlot ||
    (importedTable?.categoryColumns?.length ?? 0) === 0;
  for (const row of rows) {
    row.panel.disabled = expressionDisabled;
    for (const control of row.root.querySelectorAll<HTMLInputElement>(
      ".expression-annotation-text, .expression-annotation-arrow, .expression-annotation-offset-x, .expression-annotation-offset-y",
    )) {
      control.disabled = expressionDisabled;
      control.title = expressionDisabled
        ? "Annotations are available only in 2D expression mode."
        : "";
    }
  }

  // DSL mode forces a single panel with linear axes; keep layout present but
  // read-only so exported Graph Specs stay valid in every mode.
  figureLayoutInput.disabled = expressionDisabled;
  figureLayoutInput.title = expressionDisabled
    ? "DSL mode uses a single 1×1 panel."
    : "";
}

function updateFigureSize(): boolean {
  if (!figureSizeInputs.width.checkValidity() || !figureSizeInputs.height.checkValidity()) {
    status.textContent = "Figure dimensions must be between 40 and 1000 mm.";
    status.classList.add("status-error");
    return false;
  }
  plot.setFigureSize({
    widthMm: figureSizeInputs.width.valueAsNumber,
    heightMm: figureSizeInputs.height.valueAsNumber,
  });
  status.textContent = "";
  status.classList.remove("status-error");
  return true;
}

function updatePlot(): boolean {
  try {
    // In DSL mode the compiled expressions live in the worker-owned layer;
    // only push expression rows in Expressions mode so DSL curves and the
    // imported-data layer survive every mode switch.
    if (dslPanel.hidden) {
      plot.setExpressions(expressionInputs());
    }
    status.textContent = "";
    status.classList.remove("status-error");
    scheduleGraphChange();
    return true;
  } catch (error) {
    status.textContent = error instanceof Error
      ? error.message
      : "The graph could not be updated.";
    status.classList.add("status-error");
    return false;
  }
}

function makeColumnOption(name: string, value: string): HTMLOptionElement {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = name;
  return option;
}

function renderImportedData(table: ImportedTable): void {
  importedTable = table;
  importedPlot = undefined;
  importedDataPanel.hidden = false;
  xDataColumn.replaceChildren();
  yDataColumn.replaceChildren();
  y2DataColumn.replaceChildren();
  categoryDataColumn.replaceChildren();
  thirdDataColumn.replaceChildren();
  zDataColumn.replaceChildren();
  uDataColumn.replaceChildren();
  vDataColumn.replaceChildren();
  importedHistogramWeightColumn.replaceChildren(
    makeColumnOption("No weights", ""),
  );
  const needsRowIndex = Boolean(table.categoryColumns?.length) ||
    (table.columns.length === 1 && table.columns[0].name !== "index");
  const columns = needsRowIndex
    ? [{
      name: "Row index",
      values: Array.from({ length: table.rowCount }, (_, index) => index),
    }, ...table.columns]
    : table.columns;
  for (const [index, column] of columns.entries()) {
    const isSyntheticIndex = needsRowIndex && index === 0;
    const optionValue = isSyntheticIndex ? "__row_index__" : `column:${column.name}`;
    xDataColumn.append(makeColumnOption(column.name, optionValue));
    yDataColumn.append(makeColumnOption(column.name, optionValue));
    y2DataColumn.append(makeColumnOption(column.name, optionValue));
    thirdDataColumn.append(makeColumnOption(column.name, optionValue));
    zDataColumn.append(makeColumnOption(column.name, optionValue));
    uDataColumn.append(makeColumnOption(column.name, optionValue));
    vDataColumn.append(makeColumnOption(column.name, optionValue));
    importedHistogramWeightColumn.append(makeColumnOption(column.name, optionValue));
    if (isSyntheticIndex) xDataColumn.selectedIndex = index;
    if (index === Math.min(1, columns.length - 1)) {
      yDataColumn.selectedIndex = index;
    }
    if (index === Math.min(2, columns.length - 1)) {
      y2DataColumn.selectedIndex = index;
    }
    if (index === Math.min(2, columns.length - 1)) {
      thirdDataColumn.selectedIndex = index;
    }
    if (index === Math.min(2, columns.length - 1)) zDataColumn.selectedIndex = index;
    if (index === Math.min(2, columns.length - 1)) uDataColumn.selectedIndex = index;
    if (index === Math.min(3, columns.length - 1)) vDataColumn.selectedIndex = index;
  }
  const defaultSecondY = y2DataColumn.selectedIndex === yDataColumn.selectedIndex
    ? ""
    : y2DataColumn.value;
  y2DataColumn.insertBefore(makeColumnOption("Choose a second Y column", ""), y2DataColumn.firstChild);
  y2DataColumn.value = defaultSecondY;
  categoryDataColumn.append(makeColumnOption("Use X values", ""));
  for (const column of table.categoryColumns ?? []) {
    categoryDataColumn.append(makeColumnOption(column.name, column.name));
  }
  if (table.categoryColumns?.length) categoryDataColumn.selectedIndex = 1;
  if (!needsRowIndex) xDataColumn.selectedIndex = 0;
  const skipped = table.ignoredColumns?.length
    ? ` Text columns available for chart labels: ${table.ignoredColumns.join(", ")}.`
    : "";
  importedDataStatus.classList.remove("status-error");
  importedDataStatus.textContent =
    `Loaded ${table.sourceName} with ${table.rowCount} rows.${skipped}`;
  importedDataSummary.textContent = "";

  const preview = document.createElement("table");
  preview.className = "dsl-data-table imported-data-table";
  preview.setAttribute("aria-label", `Preview of ${table.sourceName}`);
  const header = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const column of [...table.columns, ...(table.categoryColumns ?? [])]) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = column.name;
    headerRow.append(cell);
  }
  header.append(headerRow);
  const body = document.createElement("tbody");
  for (let rowIndex = 0; rowIndex < Math.min(table.rowCount, 8); rowIndex += 1) {
    const row = document.createElement("tr");
    for (const column of table.columns) {
      const cell = document.createElement("td");
      const value = column.values[rowIndex];
      cell.textContent = value === null || value === undefined ? "—" : String(value);
      row.append(cell);
    }
    body.append(row);
  }
  preview.append(header, body);
  importedDataPreview.replaceChildren(preview);
  updatePlot();
}

function selectedColumnValues(name: string): Array<number | null> {
  if (!importedTable) return [];
  if (name === "__row_index__") {
    return Array.from({ length: importedTable.rowCount }, (_, index) => index);
  }
  const columnName = name.startsWith("column:") ? name.slice("column:".length) : "";
  return importedTable.columns.find((column) => column.name === columnName)?.values ?? [];
}

function selectedCategoryValues(name: string): string[] {
  if (!importedTable || !name) return [];
  return importedTable.categoryColumns?.find((column) => column.name === name)?.values ?? [];
}

function displayColumnName(value: string): string {
  if (value === "__row_index__") return "row index";
  return value.startsWith("column:") ? value.slice("column:".length) : value;
}

function createTernaryGrid(): NonNullable<PlotExpression["tableSeries"]> {
  const height = Math.sqrt(3) / 2;
  const a = { x: 0, y: 0 };
  const b = { x: 1, y: 0 };
  const c = { x: 0.5, y: height };
  const makeSeries = (
    label: string,
    points: Array<{ x: number; y: number }>,
  ): NonNullable<PlotExpression["tableSeries"]>[number] => ({
    xLabel: label,
    yLabel: label,
    points,
    color: "#71827f",
    visible: true,
    showPoints: false,
    showLines: true,
    lineWidth: 0.8,
    lineOpacity: 0.7,
  });
  const grid = [makeSeries("Ternary frame", [a, b, c, a])];
  for (let index = 1; index < 5; index += 1) {
    const fraction = index / 5;
    grid.push(
      makeSeries(`Ternary A=${fraction}`, [
        { x: 1 - fraction, y: 0 },
        { x: 0.5 * (1 - fraction), y: height * (1 - fraction) },
      ]),
      makeSeries(`Ternary B=${fraction}`, [
        { x: fraction, y: 0 },
        { x: fraction + 0.5 * (1 - fraction), y: height * (1 - fraction) },
      ]),
      makeSeries(`Ternary C=${fraction}`, [
        { x: 0.5 * fraction, y: height * fraction },
        { x: 1 - 0.5 * fraction, y: height * fraction },
      ]),
    );
  }
  return grid;
}

function plotImportedData(): void {
  if (!importedTable) return;
  const plotType = importedPlotType.value;
  importedDataSummary.textContent = "";
  const statisticalPlot = isStatisticalPlotType(plotType);
  const scalarFieldPlot = [
    "CONTOURF", "CONTOUR", "HEATMAP", "PCOLORMESH", "TRICONTOURF",
  ].includes(plotType);
  const spectrogramPlot = plotType === "SPECTROGRAM";
  const vectorPlot = plotType === "QUIVER" || plotType === "STREAM";
  const fieldPlot = scalarFieldPlot || spectrogramPlot || vectorPlot;
  const barPlot = ["BAR", "GROUPED_BAR", "STACKED_BAR"].includes(plotType);
  const groupedBarPlot = plotType === "GROUPED_BAR" || plotType === "STACKED_BAR";
  const piePlot = plotType === "PIE" || plotType === "DONUT";
  const fillBetweenPlot = plotType === "FILL_BETWEEN";
  const errorBandPlot = plotType === "ERROR_BAND";
  const histogramPlot = plotType === "HISTOGRAM";
  const histogramComparison = histogramPlot && y2DataColumn.value !== "";
  const confidenceEllipsePlot = plotType === "CONFIDENCE_ELLIPSE";
  const twoYPlot = groupedBarPlot || fillBetweenPlot || errorBandPlot;
  const ternaryPlot = plotType === "TERNARY";
  const polarPlot = plotType === "POLAR";
  const wasTernary = importedPlot?.tableSeries?.some(
    (series) => series.coordinateType === "TERNARY",
  ) ?? false;
  const wasPolar = importedPlot?.tableSeries?.some(
    (series) => series.coordinateType === "POLAR",
  ) ?? false;
  const xName = xDataColumn.value;
  const yName = yDataColumn.value;
  const y2Name = y2DataColumn.value;
  const weightName = importedHistogramWeightColumn.value;
  const xLabel = displayColumnName(xName);
  const yLabel = displayColumnName(yName);
  const y2Label = displayColumnName(y2Name);
  const categoryName = categoryDataColumn.value;
  if (xName === yName && !histogramPlot) {
    importedDataStatus.textContent = "Choose different columns for X and Y.";
    importedDataStatus.classList.add("status-error");
    return;
  }
  if (
    (twoYPlot && (!y2Name || y2Name === xName || y2Name === yName)) ||
    (histogramComparison && (y2Name === xName || y2Name === yName))
  ) {
    importedDataStatus.textContent = "Choose a distinct second Y data column.";
    importedDataStatus.classList.add("status-error");
    return;
  }
  if (histogramPlot && weightName && (weightName === yName || weightName === y2Name)) {
    importedDataStatus.textContent = "Choose a weight column distinct from the histogram data columns.";
    importedDataStatus.classList.add("status-error");
    return;
  }
  const thirdName = thirdDataColumn.value;
  const zName = zDataColumn.value;
  const uName = uDataColumn.value;
  const vName = vDataColumn.value;
  if (ternaryPlot && (thirdName === xName || thirdName === yName)) {
    importedDataStatus.textContent = "Choose three different columns for ternary values A, B, and C.";
    importedDataStatus.classList.add("status-error");
    return;
  }
  if (
    (scalarFieldPlot && (zName === xName || zName === yName)) ||
    (vectorPlot &&
      (uName === xName || uName === yName || vName === xName || vName === yName || uName === vName))
  ) {
    importedDataStatus.textContent = scalarFieldPlot
      ? "Choose different columns for X, Y, and Z."
      : "Choose four different columns for X, Y, U, and V.";
    importedDataStatus.classList.add("status-error");
    return;
  }
  if (
    (fieldPlot || polarPlot || barPlot || piePlot || fillBetweenPlot || histogramPlot ||
      errorBandPlot || confidenceEllipsePlot) &&
    (figureScaleInputs.x.value !== "linear" || figureScaleInputs.y.value !== "linear")
  ) {
    importedDataStatus.textContent = barPlot
      ? "Bar plots require linear X and Y axes."
      : piePlot
        ? "Pie and donut charts require linear X and Y axes."
        : fillBetweenPlot
          ? "Fill-between plots require linear X and Y axes."
        : histogramPlot
          ? "Histograms require linear X and Y axes."
        : errorBandPlot || confidenceEllipsePlot
          ? "Error bands and confidence ellipses require linear X and Y axes."
          : polarPlot
            ? "Polar plots require linear Cartesian axes."
            : spectrogramPlot
            ? "Spectrograms require linear time and frequency axes."
            : scalarFieldPlot
              ? "Scalar field plots require linear X and Y axes."
              : "Vector field plots require linear X and Y axes.";
    importedDataStatus.classList.add("status-error");
    return;
  }
  const xValues = selectedColumnValues(xName);
  const yValues = selectedColumnValues(yName);
  const y2Values = twoYPlot ? selectedColumnValues(y2Name) : [];
  const comparisonValues = histogramComparison ? selectedColumnValues(y2Name) : [];
  const weightValues = histogramPlot && weightName ? selectedColumnValues(weightName) : [];
  const categoryValues = selectedCategoryValues(categoryName);
  const thirdValues = ternaryPlot ? selectedColumnValues(thirdName) : [];
  const zValues = scalarFieldPlot ? selectedColumnValues(zName) : [];
  const uValues = vectorPlot ? selectedColumnValues(uName) : [];
  const vValues = vectorPlot ? selectedColumnValues(vName) : [];
  const points: Array<{ x: number; y: number }> = [];
  const secondPoints: Array<{ x: number; y: number }> = [];
  const categoryLabels: string[] = [];
  const fillSamples: Array<{ x: number | null; y1: number | null; y2: number | null }> = [];
  const scalarField: Array<{ x: number; y: number; value: number }> = [];
  const vectorField: Array<{ x: number; y: number; u: number; v: number }> = [];
  const histogramWeights: number[] = [];
  const histogramComparisonValues: number[] = [];
  const histogramComparisonWeights: number[] = [];
  const errorMagnitudes: number[] = [];
  let missingRows = 0;
  for (let index = 0; index < importedTable.rowCount; index += 1) {
    const x = xValues[index];
    const y = yValues[index];
    const y2 = twoYPlot ? y2Values[index] : null;
    const histogramComparisonValue = histogramComparison ? comparisonValues[index] : null;
    const rawWeight = weightName ? weightValues[index] : 1;
    if (histogramPlot && weightName && (rawWeight === null || rawWeight === undefined)) {
      missingRows += 1;
      continue;
    }
    if (histogramPlot && typeof rawWeight === "number" && rawWeight < 0) {
      importedDataStatus.textContent =
        `Histogram weights must be non-negative (row ${index + 2}).`;
      importedDataStatus.classList.add("status-error");
      return;
    }
    if (
      histogramComparison &&
      (typeof histogramComparisonValue !== "number" ||
        !Number.isFinite(histogramComparisonValue))
    ) {
      missingRows += 1;
      continue;
    }
    if (groupedBarPlot) {
      if (x === null || !Number.isFinite(x)) {
        missingRows += 1;
        continue;
      }
      const firstValue = y !== null && Number.isFinite(y) ? y : 0;
      const secondValue = y2 !== null && Number.isFinite(y2) ? y2 : 0;
      if (y === null || y2 === null) missingRows += 1;
      points.push({ x, y: firstValue });
      secondPoints.push({ x, y: secondValue });
      categoryLabels.push(categoryValues[index] || String(x));
      continue;
    }
    if (fillBetweenPlot) {
      const validX = x !== null && Number.isFinite(x);
      const firstValue = y !== null && Number.isFinite(y) ? y : null;
      const secondValue = y2 !== null && Number.isFinite(y2) ? y2 : null;
      fillSamples.push({
        x: validX ? x : null,
        y1: firstValue,
        y2: secondValue,
      });
      if (!validX || firstValue === null || secondValue === null) missingRows += 1;
      if (validX) {
        points.push({ x, y: firstValue ?? 0 });
        secondPoints.push({ x, y: secondValue ?? 0 });
      }
      continue;
    }
    if (
      (plotType !== "HISTOGRAM" && (x === null || !Number.isFinite(x))) ||
      y === null ||
      !Number.isFinite(y)
    ) {
      missingRows += 1;
      continue;
    }
    if (errorBandPlot) {
      if (y2 === null || !Number.isFinite(y2) || y2 < 0) {
        importedDataStatus.textContent =
          `Error-band sizes must be present, finite, and non-negative (row ${index + 2}).`;
        importedDataStatus.classList.add("status-error");
        return;
      }
      errorMagnitudes.push(y2);
    }
    const pointX = x !== null && Number.isFinite(x) ? x : index;
    if (histogramPlot) {
      const weight = typeof rawWeight === "number" ? rawWeight : 1;
      histogramWeights.push(weight);
      if (histogramComparison) {
        histogramComparisonValues.push(Number(histogramComparisonValue));
        histogramComparisonWeights.push(weight);
      }
    }
    if (piePlot) {
      points.push({ x: pointX, y });
      categoryLabels.push(categoryValues[index] || String(pointX));
      continue;
    }
    if (ternaryPlot) {
      const third = thirdValues[index];
      if (third === null || third === undefined || !Number.isFinite(third)) {
        missingRows += 1;
        continue;
      }
      try {
        points.push(ternaryToCartesian(pointX, y, third));
      } catch (error) {
        importedDataStatus.textContent =
          `${error instanceof Error ? error.message : "Invalid ternary values"} (row ${index + 2}).`;
        importedDataStatus.classList.add("status-error");
        return;
      }
    } else if (polarPlot) {
      try {
        points.push(polarToCartesian(pointX, y));
      } catch (error) {
        importedDataStatus.textContent =
          `${error instanceof Error ? error.message : "Invalid polar values"} (row ${index + 2}).`;
        importedDataStatus.classList.add("status-error");
        return;
      }
    } else {
      points.push({ x: pointX, y });
    }
    if (barPlot) categoryLabels.push(categoryValues[index] || String(pointX));
    if (scalarFieldPlot) {
      const value = zValues[index];
      if (value === null || value === undefined || !Number.isFinite(value)) {
        missingRows += 1;
      } else {
        scalarField.push({ x: pointX, y, value });
      }
    } else if (vectorPlot) {
      const u = uValues[index];
      const v = vValues[index];
      if (
        u === null || u === undefined || v === null || v === undefined ||
        !Number.isFinite(u) || !Number.isFinite(v)
      ) {
        missingRows += 1;
      } else {
        vectorField.push({ x: pointX, y, u, v });
      }
    }
  }
  if (points.length === 0) {
    importedDataStatus.textContent = "The selected columns have no matching numeric rows.";
    importedDataStatus.classList.add("status-error");
    return;
  }

  const stepWhere = importedStepWhere.value;
  const requestedMarkers = importedShowPoints.checked;
  if (![
    "LINE",
    "STEP",
    "STEM",
    "BAR",
    "GROUPED_BAR",
    "STACKED_BAR",
    "PIE",
    "DONUT",
    "FILL_BETWEEN",
    "HISTOGRAM",
    "BOX",
    "VIOLIN",
    "HEXBIN",
    "HEATMAP",
    "PCOLORMESH",
    "TRICONTOURF",
    "SPECTROGRAM",
    "CONTOURF",
    "QUIVER",
    "STREAM",
    "POLAR",
    "TERNARY",
    "ERROR_BAND",
    "CONFIDENCE_ELLIPSE",
  ].includes(plotType)) {
    importedDataStatus.textContent = "Choose a supported plot type.";
    importedDataStatus.classList.add("status-error");
    return;
  }
  if (statisticalPlot && points.length > MAX_STATISTICAL_SAMPLES) {
    importedDataStatus.textContent =
      `Statistical plots are limited to ${MAX_STATISTICAL_SAMPLES} samples.`;
    importedDataStatus.classList.add("status-error");
    return;
  }
  if (spectrogramPlot) {
    try {
      scalarField.push(...buildSpectrogramField(points));
    } catch (error) {
      importedDataStatus.textContent = error instanceof Error
        ? error.message
        : "The spectrogram could not be calculated.";
      importedDataStatus.classList.add("status-error");
      return;
    }
  }
  if (statisticalPlot) {
    try {
      if (plotType === "CONTOURF") {
        buildContourfPlot(scalarField, { color: palette[0], width: 1.5 }, readImportedColorMap());
      } else if (plotType === "HEATMAP") {
        buildHeatmapPlot(scalarField, { color: palette[0], width: 1.5 }, readImportedColorMap());
      } else if (plotType === "PCOLORMESH") {
        buildPcolormeshPlot(
          scalarField,
          { color: palette[0], width: 1.5 },
          readImportedColorMap(),
        );
      } else if (plotType === "TRICONTOURF") {
        buildTriContourfPlot(
          scalarField,
          { color: palette[0], width: 1.5 },
          readImportedColorMap(),
        );
      } else if (spectrogramPlot) {
        buildSpectrogramPlot(
          scalarField,
          { color: palette[0], width: 1.5 },
          readImportedColorMap(),
        );
      } else if (vectorPlot) {
        const style = { color: palette[0], width: 1.5 };
        if (plotType === "QUIVER") buildQuiverPlot(vectorField, style);
        else buildStreamPlot(vectorField, style);
      } else if (groupedBarPlot) {
        buildGroupedBarPlot(
          [
            { points, style: { color: palette[0], width: 1.5 } },
            { points: secondPoints, style: { color: palette[1], width: 1.5 } },
          ],
          plotType === "STACKED_BAR",
          categoryLabels,
        );
      } else if (fillBetweenPlot) {
        buildFillBetweenPlot(fillSamples, { color: palette[0], width: 1.5 });
      } else if (histogramPlot) {
        buildHistogramPlot([
          {
            values: points.map((point) => point.y),
            ...(weightName ? { weights: histogramWeights } : {}),
            style: { color: palette[0], width: 1.5 },
          },
          ...(histogramComparison
            ? [{
              values: histogramComparisonValues,
              weights: histogramComparisonWeights,
              style: { color: palette[1], width: 1.5 },
            }]
            : []),
        ], 0, {
          cumulative: importedHistogramCumulative.checked,
          density: importedHistogramDensity.checked,
        });
      } else if (errorBandPlot) {
        buildErrorBandPlot(points, errorMagnitudes, {
          color: palette[0],
          width: 1.5,
        });
      } else if (confidenceEllipsePlot) {
        const confidenceLevel = Number(importedConfidenceLevel.value);
        if (confidenceLevel !== 0.9 && confidenceLevel !== 0.95 && confidenceLevel !== 0.99) {
          throw new Error("Choose a supported confidence level.");
        }
        buildConfidenceEllipse(points, confidenceLevel, {
          color: palette[0],
          width: 1.5,
        });
      } else if (plotType === "CONTOUR") {
        buildContourPlot(scalarField, { color: palette[0], width: 1.5 }, readImportedColorMap());
      } else if (plotType === "STACKPLOT") {
        // STACKPLOT expects multiple Y columns - we'll use third, z, u, v as additional series
        const stackSeries: Array<{ points: SeriesPoint[]; style: FigureStyle }> = [
          { points, style: { color: palette[0], width: 1.5 } },
        ];
        const additionalColumns = [thirdDataColumn, zDataColumn, uDataColumn, vDataColumn];
        for (let i = 0; i < additionalColumns.length; i += 1) {
          const colValue = additionalColumns[i].value;
          if (colValue && colValue !== xName && colValue !== yName && colValue !== y2Name) {
            const additionalPoints = selectedColumnValues(colValue).map((v, idx) => ({
              x: points[idx]?.x ?? idx,
              y: v ?? 0,
            }));
            stackSeries.push({
              points: additionalPoints,
              style: { color: palette[(i + 1) % palette.length], width: 1.5 },
            });
          }
        }
        buildStackPlot(stackSeries);
      } else if (plotType === "EVENTPLOT") {
        // EVENTPLOT expects multiple columns of event positions
        const eventPositions: number[][] = [points.map(p => p.x)];
        const additionalColumns = [yDataColumn, thirdDataColumn, zDataColumn, uDataColumn, vDataColumn];
        for (let i = 0; i < additionalColumns.length; i += 1) {
          const colValue = additionalColumns[i].value;
          if (colValue && colValue !== xName) {
            const positions = selectedColumnValues(colValue).filter((v): v is number => v !== null && Number.isFinite(v));
            if (positions.length > 0) eventPositions.push(positions);
          }
        }
        const viewport = plot.getViewportBounds();
        const lineLength = Math.min(viewport.xMax - viewport.xMin, viewport.yMax - viewport.yMin) * 0.1;
        buildEventPlot(eventPositions, "horizontal", lineLength, { color: palette[0], width: 1.5 });
      } else if (piePlot) {
        const viewport = plot.getViewportBounds();
        buildPiePlot(
          points,
          categoryLabels,
          plotType === "DONUT",
          viewport.xMax - viewport.xMin,
          viewport.yMax - viewport.yMin,
          figureSizeInputs.width.valueAsNumber / figureSizeInputs.height.valueAsNumber,
          { color: palette[0], width: 1.5 },
        );
      } else {
        buildStatisticalPlot(
          points,
          plotType as "BAR" | "HISTOGRAM" | "BOX" | "VIOLIN" | "HEXBIN",
          20,
          0,
          undefined,
          readImportedColorMap(),
          categoryLabels,
        );
      }
    } catch (error) {
      importedDataStatus.textContent = error instanceof Error
        ? error.message
        : "The statistical plot could not be calculated.";
      importedDataStatus.classList.add("status-error");
      return;
    }
  }
  const commonSeries = {
    visible: true,
    showPoints: false,
    showLines: false,
    lineWidth: 1.5,
  };
  const tableSeries: NonNullable<PlotExpression["tableSeries"]> = [];
  if (groupedBarPlot) {
    tableSeries.push(
      {
        ...commonSeries,
        xLabel: categoryName || xLabel,
        yLabel,
        points,
        color: palette[0],
        statisticalType: plotType as "GROUPED_BAR" | "STACKED_BAR",
        categoryLabels,
      },
      {
        ...commonSeries,
        xLabel: categoryName || xLabel,
        yLabel: y2Label,
        points: secondPoints,
        color: palette[1],
      },
    );
  } else if (fillBetweenPlot) {
    tableSeries.push(
      {
        ...commonSeries,
        xLabel,
        yLabel,
        points,
        color: palette[0],
        statisticalType: "FILL_BETWEEN",
        fillSamples,
      },
      {
        ...commonSeries,
        xLabel,
        yLabel: y2Label,
        points: secondPoints,
        color: palette[1],
      },
    );
  } else {
    tableSeries.push({
      xLabel: ternaryPlot ? "B fraction" : polarPlot ? "Cartesian X" : xLabel,
      yLabel: ternaryPlot ? "C fraction" : polarPlot ? "Cartesian Y" : yLabel,
      points,
      color: palette[0],
      visible: true,
      showPoints: !statisticalPlot && requestedMarkers && points.length <= MAX_DATA_MARKERS,
      showLines: !statisticalPlot && plotType !== "STEM",
      pointStyle: readImportedPointStyle(),
      pointSize: importedPointSize.valueAsNumber,
      ...(statisticalPlot
        ? {
          statisticalType: plotType as
            | "BAR"
            | "PIE"
            | "DONUT"
            | "HISTOGRAM"
            | "BOX"
            | "VIOLIN"
            | "HEXBIN"
            | "HEATMAP"
            | "PCOLORMESH"
            | "TRICONTOURF"
            | "SPECTROGRAM"
            | "CONTOURF"
            | "QUIVER"
            | "STREAM"
            | "ERROR_BAND"
            | "CONFIDENCE_ELLIPSE",
          ...(categoryLabels.length ? { categoryLabels } : {}),
          ...(scalarFieldPlot
            ? { scalarField, zLabel: displayColumnName(zName) }
            : {}),
          ...(vectorPlot ? { vectorField } : {}),
          ...(histogramPlot
            ? {
              histogram: {
                cumulative: importedHistogramCumulative.checked,
                density: importedHistogramDensity.checked,
                ...(weightName ? { weights: histogramWeights } : {}),
                ...(histogramComparison
                  ? {
                    comparisonValues: histogramComparisonValues,
                    comparisonWeights: histogramComparisonWeights,
                    comparisonLabel: y2Label,
                  }
                  : {}),
              },
            }
            : {}),
          ...(errorBandPlot ? { yErrors: errorMagnitudes } : {}),
          ...(confidenceEllipsePlot
            ? {
              confidenceLevel: Number(importedConfidenceLevel.value) as
                | 0.9
                | 0.95
                | 0.99,
            }
            : {}),
          ...(spectrogramPlot
            ? { scalarField, zLabel: "Magnitude (dB)" }
            : {}),
        }
        : {
          plotType: plotType === "STEP" || plotType === "STEM" ? plotType : "LINE",
        ...(ternaryPlot
          ? { coordinateType: "TERNARY" as const }
          : polarPlot
          ? { coordinateType: "POLAR" as const }
          : {}),
        }),
      ...(plotType === "STEP" && (stepWhere === "POST" || stepWhere === "MID")
        ? { stepWhere }
        : {}),
    });
  }
  importedPlot = {
    id: "imported-data",
    latex: "",
    color: palette[0],
    visible: true,
    tableSeries: [
      ...tableSeries,
      ...(ternaryPlot ? createTernaryGrid() : []),
    ],
  };
  if (polarPlot && !wasPolar) {
    polarPreviousScales = {
      x: figureScaleInputs.x.value,
      y: figureScaleInputs.y.value,
    };
    figureScaleInputs.x.value = "linear";
    figureScaleInputs.y.value = "linear";
    updateFigureOptions();
  } else if (!polarPlot && wasPolar) {
    if (polarPreviousScales) {
      figureScaleInputs.x.value = polarPreviousScales.x;
      figureScaleInputs.y.value = polarPreviousScales.y;
    }
    polarPreviousScales = undefined;
    updateFigureOptions();
  }
  const enteringTernary = ternaryPlot && !wasTernary;
  const leavingTernary = !ternaryPlot && wasTernary;
  if (enteringTernary) {
    ternaryPreviousScales = {
      x: figureScaleInputs.x.value,
      y: figureScaleInputs.y.value,
    };
    figureScaleInputs.x.value = "linear";
    figureScaleInputs.y.value = "linear";
    updateFigureOptions();
  } else if (leavingTernary) {
    if (ternaryPreviousScales) {
      figureScaleInputs.x.value = ternaryPreviousScales.x;
      figureScaleInputs.y.value = ternaryPreviousScales.y;
    }
    ternaryPreviousScales = undefined;
    updateFigureOptions();
  }
  updateImportedMarkerStyle();
  plot.setDataLayer(importedPlot ? [importedPlot] : []);
  status.textContent = "";
  status.classList.remove("status-error");
  scheduleGraphChange();
  if (enteringTernary) {
    plot.setViewportBounds({ xMin: -0.08, xMax: 1.08, yMin: -0.08, yMax: 0.94 });
  } else if (leavingTernary && !polarPlot) {
    plot.resetView();
  }
  importedDataStatus.classList.remove("status-error");
  let plotDescription = "";
  if (plotType === "HISTOGRAM") {
    plotDescription = histogramComparison
      ? " The histogram compares Y and Y2 using shared bins."
      : " The histogram bins Y values; X values are ignored.";
    if (weightName) plotDescription += ` Weighted by ${displayColumnName(weightName)}.`;
    if (importedHistogramCumulative.checked) plotDescription += " Counts are cumulative.";
    if (importedHistogramDensity.checked) plotDescription += " Heights are normalized as density.";
  } else if (barPlot) {
    plotDescription = plotType === "BAR"
      ? " Bars use zero as their baseline."
      : ` ${plotType === "STACKED_BAR" ? "Stacked" : "Grouped"} bars compare ${yLabel} and ${y2Label}.`;
  } else if (piePlot) {
    plotDescription = ` Slice size represents ${yLabel}; negative values are not allowed.`;
  } else if (fillBetweenPlot) {
    plotDescription = ` Shading marks the region between ${yLabel} and ${y2Label}.`;
  } else if (plotType === "HEXBIN") {
    plotDescription = " Hexbin color encodes X/Y point count.";
  } else if (plotType === "HEATMAP") {
    plotDescription =
      ` Heatmap values are centered on the selected X/Y coordinates (${displayColumnName(zName)}).`;
  } else if (plotType === "PCOLORMESH") {
    plotDescription =
      ` Each pcolormesh cell spans adjacent X/Y vertices and uses the mean corner ${displayColumnName(zName)} value.`;
  } else if (plotType === "TRICONTOURF") {
    plotDescription =
      ` Z values are linearly interpolated over a bounded Delaunay triangulation (${displayColumnName(zName)}).`;
  } else if (spectrogramPlot) {
    plotDescription =
      " A Hann-window short-time Fourier transform shows signal magnitude in dB; time samples must be evenly spaced.";
  } else if (plotType === "BOX" || plotType === "VIOLIN") {
    plotDescription = ` The ${plotType.toLowerCase()} summarizes Y values at the median X position.`;
  } else if (plotType === "POLAR") {
    plotDescription = " X is angle in radians and Y is a non-negative radius.";
  } else if (plotType === "TERNARY") {
    plotDescription = " X, Y, and C are normalized A, B, and C values in a ternary triangle.";
  } else if (errorBandPlot) {
    plotDescription = ` Shading spans Y ± ${y2Label} (non-negative half-width).`;
  } else if (confidenceEllipsePlot) {
    plotDescription =
      ` Ellipse approximates ${Number(importedConfidenceLevel.value) * 100}% bivariate-normal coverage.`;
  } else if (plotType === "CONTOURF") {
    plotDescription = ` Z values are interpolated over the structured X/Y grid (${displayColumnName(zName)}).`;
  } else if (plotType === "QUIVER" || plotType === "STREAM") {
    plotDescription =
      ` The vector field uses ${displayColumnName(uName)} and ${displayColumnName(vName)} on a structured X/Y grid.`;
  }
  importedDataStatus.textContent =
    `Plotted ${points.length} numeric pairs from ${importedTable.sourceName}.` +
    plotDescription +
    (missingRows > 0 ? ` Skipped ${missingRows} row(s) with missing values.` : "") +
    (requestedMarkers && points.length > MAX_DATA_MARKERS
      ? ` Point markers are hidden above ${MAX_DATA_MARKERS} samples.`
      : "");
  const summary = summarizeSeries(points);
  const supportsCorrelation = [
    "LINE", "STEP", "STEM", "HEXBIN", "ERROR_BAND", "CONFIDENCE_ELLIPSE",
  ].includes(plotType);
  const correlation = !supportsCorrelation || summary.correlation === undefined
    ? ""
    : `; Pearson r=${summary.correlation.toFixed(3)}`;
  const summaryLabel = histogramPlot ? "Y (unweighted)" : "Plotted Y";
  importedDataSummary.textContent =
    `${summaryLabel}: mean ${summary.mean.toPrecision(4)}, SD ${summary.standardDeviation.toPrecision(4)}, ` +
    `range ${summary.minimum.toPrecision(4)} to ${summary.maximum.toPrecision(4)}, ` +
    `n=${summary.count}${correlation}`;
  if (histogramComparison && histogramComparisonValues.length > 0) {
    const comparisonSummary = summarizeSeries(
      histogramComparisonValues.map((y, index) => ({ x: index, y })),
    );
    importedDataSummary.textContent +=
      `; Y2 (unweighted) mean ${comparisonSummary.mean.toPrecision(4)}, ` +
      `SD ${comparisonSummary.standardDeviation.toPrecision(4)}, n=${comparisonSummary.count}`;
  }
  mobileView = "graph";
  updateMobileView();
}

function readImportedPointStyle(): NonNullable<NativeTableColumn["pointStyle"]> {
  switch (importedPointStyle.value) {
    case "POINT":
    case "OPEN":
    case "CROSS":
    case "SQUARE":
    case "PLUS":
    case "TRIANGLE":
    case "DIAMOND":
    case "STAR":
      return importedPointStyle.value;
    default:
      throw new Error(`Unsupported imported marker style: ${importedPointStyle.value}.`);
  }
}

function readImportedColorMap(): NonNullable<
  NonNullable<PlotExpression["tableSeries"]>[number]["colorMap"]
> {
  switch (importedColorMap.value) {
    case "viridis":
    case "plasma":
    case "cividis":
      return importedColorMap.value;
    default:
      throw new Error(`Unsupported imported data colormap: ${importedColorMap.value}.`);
  }
}

function updateImportedMarkerStyle(): void {
  const pointSize = importedPointSize.valueAsNumber;
  importedPointSizeOutput.value = `${pointSize} px`;
  importedPointSizeOutput.textContent = importedPointSizeOutput.value;
  const colorBy = importedColorBy.value;
  if (colorBy !== "NONE" && colorBy !== "X" && colorBy !== "Y") {
    throw new Error(`Unsupported imported color dimension: ${colorBy}.`);
  }
  const colorMap = readImportedColorMap();
  const is3d = dimensionToggle.getAttribute("aria-pressed") === "true";
  const unavailable = is3d;
  const series = importedPlot?.tableSeries?.[0];
  const fieldColorbar = [
    "CONTOURF", "HEATMAP", "PCOLORMESH", "TRICONTOURF", "SPECTROGRAM",
  ].includes(series?.statisticalType ?? "");
  importedColorMap.disabled = unavailable || (colorBy === "NONE" && !fieldColorbar);
  importedShowColorbar.disabled = unavailable || (colorBy === "NONE" && !fieldColorbar);
  if (!series) return;
  const showPoints = importedShowPoints.checked;
  const pointStyle = readImportedPointStyle();
  const statisticalPlot = series.statisticalType !== undefined;
  const polarPlot = series.coordinateType === "POLAR";
  const hexbinPlot = series.statisticalType === "HEXBIN";
  series.showPoints =
    (!statisticalPlot || series.statisticalType === "CONFIDENCE_ELLIPSE") &&
    showPoints &&
    series.points.length <= MAX_DATA_MARKERS;
  series.pointStyle = pointStyle;
  series.pointSize = pointSize;
  series.colorBy =
    statisticalPlot || polarPlot || colorBy === "NONE" ? undefined : colorBy;
  series.colorMap = colorMap;
  series.showColorbar =
    importedShowColorbar.checked &&
    !polarPlot &&
    (hexbinPlot || fieldColorbar ||
      (!statisticalPlot && colorBy !== "NONE" && series.showPoints));
  syncFigureControls();
  if (dslPanel.hidden) {
    plot.setExpressionAppearance(expressionInputs());
  } else {
    // DSL mode: only the imported-data appearance changed, so redraw without
    // replacing the worker-owned expression set (that would wipe DSL curves).
    plot.redraw();
  }
  importedDataStatus.classList.remove("status-error");
  if (showPoints && series.points.length > MAX_DATA_MARKERS) {
    importedDataStatus.textContent = `Markers and colorbar are hidden above ${MAX_DATA_MARKERS} samples.`;
  } else {
    const colorDescription = colorBy === "NONE" ? "" : `; colored by ${colorBy} with ${colorMap}`;
    importedDataStatus.textContent =
      `Updated imported data markers (${pointStyle.toLowerCase()}, ${pointSize} px${colorDescription}).`;
  }
}

importDataButton.addEventListener("click", () => dataFileInput.click());
dataFileInput.addEventListener("change", async () => {
  const file = dataFileInput.files?.[0];
  if (!file) return;
  try {
    if (file.size > IMPORT_LIMITS.fileBytes) {
      throw new Error(`Data files must be no larger than ${IMPORT_LIMITS.fileBytes / 1024 / 1024} MB.`);
    }
    const lowerName = file.name.toLowerCase();
    const bytes = await file.arrayBuffer();
    if (lowerName.endsWith(".npy")) {
      renderImportedData(parseNpy(bytes, file.name));
    } else if (lowerName.endsWith(".csv")) {
      const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      renderImportedData(parseCsv(source, file.name));
    } else {
      throw new Error("Choose a CSV or NumPy .npy file.");
    }
  } catch (error) {
    importedDataPanel.hidden = false;
    importedDataStatus.classList.add("status-error");
    importedDataStatus.textContent =
      error instanceof Error ? error.message : "The data file could not be imported.";
  } finally {
    dataFileInput.value = "";
  }
});
importedPlotType.addEventListener("change", () => {
  importedStepControl.hidden = importedPlotType.value !== "STEP";
  thirdColumnControl.hidden = importedPlotType.value !== "TERNARY";
  importedHistogramWeightControl.hidden = importedPlotType.value !== "HISTOGRAM";
  for (const control of importedHistogramControls) {
    control.hidden = importedPlotType.value !== "HISTOGRAM";
  }
  importedConfidenceControl.hidden = importedPlotType.value !== "CONFIDENCE_ELLIPSE";
  const scalarFieldType = [
    "CONTOURF", "HEATMAP", "PCOLORMESH", "TRICONTOURF",
  ].includes(importedPlotType.value);
  const vectorFieldType = ["QUIVER", "STREAM"].includes(importedPlotType.value);
  for (const control of fieldColumnControls) {
    control.hidden = !scalarFieldType && !vectorFieldType;
  }
  zFieldColumnControl.hidden = !scalarFieldType;
  uFieldColumnControl.hidden = !vectorFieldType;
  vFieldColumnControl.hidden = !vectorFieldType;
  syncFigureControls();
});
importedShowPoints.addEventListener("change", updateImportedMarkerStyle);
importedPointStyle.addEventListener("change", updateImportedMarkerStyle);
importedPointSize.addEventListener("input", updateImportedMarkerStyle);
importedColorBy.addEventListener("change", updateImportedMarkerStyle);
importedColorMap.addEventListener("change", updateImportedMarkerStyle);
importedShowColorbar.addEventListener("change", updateImportedMarkerStyle);
for (const control of [
  importedHistogramWeightColumn,
  importedHistogramCumulative,
  importedHistogramDensity,
  importedConfidenceLevel,
]) {
  control.addEventListener("change", () => {
    if (importedTable) plotImportedData();
  });
}
plotImportedDataButton.addEventListener("click", plotImportedData);
removeImportedDataButton.addEventListener("click", () => {
  importedTable = undefined;
  importedPlot = undefined;
  importedDataPanel.hidden = true;
  importedDataStatus.textContent = "";
  importedDataSummary.textContent = "";
  importedDataPreview.replaceChildren();
  plot.setDataLayer([]);
  updatePlot();
});

function updateMobileView(): void {
  const isMobile = mobileViewport.matches;
  const scientific = activeCalculatorMode === "scientific";
  scientificPanel.hidden = !scientific;
  sidebarResizer.hidden = scientific;
  expressionsPanel.hidden =
    scientific || (isMobile && mobileView === "graph") || dslUiOptions?.expressions === false;
  graphPanel.hidden = scientific || (isMobile && mobileView === "expressions");
  workspace.classList.toggle("scientific-active", scientific);
  calculatorRoot.classList.toggle("scientific-active", scientific);
  mobileViewTabs.hidden = scientific;
  for (const button of mobileViewButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.mobileView === mobileView));
  }
}

for (const button of mobileViewButtons) {
  button.addEventListener("click", () => {
    const view = button.dataset.mobileView;
    if (view === "graph" || view === "expressions") {
      mobileView = view;
      updateMobileView();
    }
  });
}
mobileViewport.addEventListener("change", updateMobileView);
updateMobileView();

function expressionInputs() {
  const expressions = rows
    .filter((row) => row.field.value.trim().length > 0)
    .map((row) => ({
      id: row.id,
      latex: row.field.value,
      color: row.color,
      visible: row.visible,
      lineWidth: row.lineWidth,
      lineStyle: row.lineStyle,
      showLabel: row.annotationText.trim().length > 0,
      label: row.annotationText.trim(),
      labelArrow: row.annotationArrow,
      labelOffset: row.annotationOffset,
      panelIndex: Number(row.panel.value) - 1,
    }));
  // In DSL mode, imported data is kept in the separate data layer in plot.ts,
  // so we do NOT append it here — that would cause double rendering.
  // The combined set (expressions + dataLayer) is used in plot.ts rendering.
  return expressions;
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

function refreshExpressionRowLabels(): void {
  rows.forEach((row, position) => {
    const number = position + 1;
    row.orderHandle.textContent = String(number);
    row.orderHandle.setAttribute(
      "aria-label",
      `Move expression ${number}. Use Up or Down arrow to reorder.`,
    );
    row.field.setAttribute("aria-label", `Expression ${number}`);
    row.root
      .querySelector<HTMLButtonElement>(".remove-expression")
      ?.setAttribute("aria-label", `Remove expression ${number}`);
    row.colorTrigger.setAttribute(
      "aria-label",
      `Expression ${number} color and visibility, ${row.visible ? "visible" : "hidden"}`,
    );
  });
}

function moveExpressionTo(row: ExpressionRow, targetIndex: number): void {
  const sourceIndex = rows.indexOf(row);
  if (sourceIndex < 0 || targetIndex === sourceIndex) return;
  rows.splice(sourceIndex, 1);
  const destination = Math.min(Math.max(0, targetIndex), rows.length);
  rows.splice(destination, 0, row);
  expressionList.insertBefore(row.root, rows[destination + 1]?.root ?? null);
  refreshExpressionRowLabels();
  updatePlot();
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
      <button class="expression-order-handle" type="button" draggable="true"></button>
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
        <label>
          Line
          <select class="expression-line-style" aria-label="Expression line style">
            <option value="SOLID">Solid</option>
            <option value="DASHED">Dashed</option>
            <option value="DOTTED">Dotted</option>
          </select>
        </label>
        <label>
          Width
          <span class="expression-line-width-control">
            <input class="expression-line-width" type="range" min="0.5" max="8" step="0.5" value="2.5" aria-label="Expression line width">
            <output class="expression-line-width-output">2.5 px</output>
          </span>
        </label>
        <label class="expression-annotation-label">
          Annotation
          <input class="expression-annotation-text" type="text" maxlength="120" placeholder="Label this graph" aria-label="Expression annotation text">
        </label>
        <label class="expression-annotation-arrow-label">
          Arrow to data
          <input class="expression-annotation-arrow" type="checkbox" aria-label="Draw arrow to annotation point">
        </label>
        <div class="expression-annotation-offset">
          <label>
            Offset x
            <input class="expression-annotation-offset-x" type="number" min="-200" max="200" step="1" value="12" required aria-label="Annotation horizontal offset in pixels">
          </label>
          <label>
            Offset y
            <input class="expression-annotation-offset-y" type="number" min="-200" max="200" step="1" value="-12" required aria-label="Annotation vertical offset in pixels">
          </label>
        </div>
      </div>
    </td>
    <td class="expression-cell">
      <div class="expression-field-row">
        <math-field class="math-input" virtual-keyboard-mode="manual"></math-field>
        <span class="expression-error-mark" role="img" aria-label="" title="" hidden>!</span>
        <button class="remove-expression" type="button" aria-label="Remove expression">×</button>
      </div>
      <label class="expression-panel-control">
        Panel
        <select class="expression-panel-select" aria-label="Expression panel">
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3</option>
          <option value="4">4</option>
        </select>
      </label>
      <div class="expression-error" aria-live="polite"></div>
      <div class="expression-sliders"></div>
      <div class="variable-shortcuts" role="group" aria-label="Insert graph variable">
        <button type="button" data-variable="x" aria-label="Insert x">x</button>
        <button type="button" data-variable="y" aria-label="Insert y">y</button>
      </div>
    </td>
  `;
  const field = root.querySelector("math-field") as MathField | null;
  const expressionCell = root.querySelector<HTMLElement>(".expression-cell");
  const panel = root.querySelector<HTMLSelectElement>(".expression-panel-select");
  const remove = root.querySelector<HTMLButtonElement>(".remove-expression");
  const colorTrigger = root.querySelector<HTMLButtonElement>(".expression-color-trigger");
  const colorMenu = root.querySelector<HTMLElement>(".expression-color-menu");
  const colorPicker = root.querySelector<HTMLInputElement>(".expression-color-picker");
  const colorHex = root.querySelector<HTMLInputElement>(".expression-color-hex");
  const lineStyleInput = root.querySelector<HTMLSelectElement>(".expression-line-style");
  const lineWidthInput = root.querySelector<HTMLInputElement>(".expression-line-width");
  const lineWidthOutput = root.querySelector<HTMLOutputElement>(".expression-line-width-output");
  const annotationTextInput = root.querySelector<HTMLInputElement>(".expression-annotation-text");
  const annotationArrowInput = root.querySelector<HTMLInputElement>(".expression-annotation-arrow");
  const annotationOffsetXInput = root.querySelector<HTMLInputElement>(".expression-annotation-offset-x");
  const annotationOffsetYInput = root.querySelector<HTMLInputElement>(".expression-annotation-offset-y");
  const visibilityAction = root.querySelector<HTMLButtonElement>(".expression-visibility-action");
  const insertX = root.querySelector<HTMLButtonElement>('[data-variable="x"]');
  const insertY = root.querySelector<HTMLButtonElement>('[data-variable="y"]');
  const sliders = root.querySelector<HTMLElement>(".expression-sliders");
  const error = root.querySelector<HTMLElement>(".expression-error");
  const errorMark = root.querySelector<HTMLElement>(".expression-error-mark");
  const orderHandle = root.querySelector<HTMLButtonElement>(".expression-order-handle");
  if (
    !field ||
    !expressionCell ||
    !panel ||
    !remove ||
    !colorTrigger ||
    !colorMenu ||
    !colorPicker ||
    !colorHex ||
    !lineStyleInput ||
    !lineWidthInput ||
    !lineWidthOutput ||
    !annotationTextInput ||
    !annotationArrowInput ||
    !annotationOffsetXInput ||
    !annotationOffsetYInput ||
    !visibilityAction ||
    !insertX ||
    !insertY ||
    !sliders ||
    !error ||
    !errorMark ||
    !orderHandle
  ) {
    throw new Error("Expression row could not be created.");
  }

  const readLineStyle = (): NonNullable<PlotExpression["lineStyle"]> => {
    switch (lineStyleInput.value) {
      case "SOLID":
      case "DASHED":
      case "DOTTED":
        return lineStyleInput.value;
      default:
        throw new Error(`Unsupported expression line style: ${lineStyleInput.value}.`);
    }
  };

  field.value = latex;
  field.setAttribute("aria-label", `Expression ${rows.length + 1}`);
  remove.setAttribute("aria-label", `Remove expression ${rows.length + 1}`);
  colorTrigger.setAttribute("aria-label", `Expression ${rows.length + 1} color and visibility`);
  orderHandle.textContent = String(rows.length + 1);
  orderHandle.setAttribute(
    "aria-label",
    `Move expression ${rows.length + 1}. Use Up or Down arrow to reorder.`,
  );
  const row = {
    id,
    color,
    visible: true,
    lineWidth: Number(lineWidthInput.value),
    lineStyle: readLineStyle(),
    annotationText: "",
    annotationArrow: false,
    annotationOffset: {
      x: annotationOffsetXInput.valueAsNumber,
      y: annotationOffsetYInput.valueAsNumber,
    },
    panel,
    root,
    field,
    sliders,
    sliderControls: new Map<string, SliderControl>(),
    error,
    errorMark,
    orderHandle,
    colorTrigger,
    colorMenu,
    colorPicker,
    colorHex,
    visibilityAction,
  };
  rows.push(row);
  expressionList.append(root);
  colorPicker.value = color;
  root.style.setProperty("--curve-color", color);
  const updateStyle = () => {
    row.lineStyle = readLineStyle();
    row.lineWidth = lineWidthInput.valueAsNumber;
    lineWidthOutput.value = `${row.lineWidth} px`;
    lineWidthOutput.textContent = lineWidthOutput.value;
    plot.setExpressionAppearance(expressionInputs());
  };
  const updateAnnotation = () => {
    const validOffsetX = annotationOffsetXInput.checkValidity();
    const validOffsetY = annotationOffsetYInput.checkValidity();
    if (!validOffsetX || !validOffsetY) {
      annotationOffsetXInput.setAttribute("aria-invalid", String(!validOffsetX));
      annotationOffsetYInput.setAttribute("aria-invalid", String(!validOffsetY));
      status.textContent = "Annotation offsets must be between -200 and 200 pixels.";
      status.classList.add("status-error");
      return;
    }
    annotationOffsetXInput.removeAttribute("aria-invalid");
    annotationOffsetYInput.removeAttribute("aria-invalid");
    row.annotationText = annotationTextInput.value;
    row.annotationArrow = annotationArrowInput.checked;
    row.annotationOffset = {
      x: annotationOffsetXInput.valueAsNumber,
      y: annotationOffsetYInput.valueAsNumber,
    };
    status.textContent = "";
    status.classList.remove("status-error");
    plot.setExpressionAppearance(expressionInputs());
  };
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
  const appendTrailingExpression = () => {
    if (rows[rows.length - 1] === row && !field.value.trim()) {
      addExpression("", false);
    }
  };
  field.addEventListener("focus", appendTrailingExpression);
  field.addEventListener("pointerdown", appendTrailingExpression);
  expressionCell.addEventListener("pointerdown", (event) => {
    if (
      event.target instanceof Element &&
      event.target.closest("button, input, select, textarea")
    ) {
      return;
    }
    appendTrailingExpression();
  });
  orderHandle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const position = rows.indexOf(row);
    const nextPosition = position + (event.key === "ArrowUp" ? -1 : 1);
    if (nextPosition < 0 || nextPosition >= rows.length) return;
    moveExpressionTo(row, nextPosition);
    row.orderHandle.focus();
  });
  orderHandle.addEventListener("dragstart", (event) => {
    if (!event.dataTransfer) return;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", row.id);
    root.classList.add("is-dragging");
  });
  orderHandle.addEventListener("dragend", () => {
    for (const expression of rows) expression.root.classList.remove("is-dragging", "drop-target");
  });
  root.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types.includes("text/plain")) return;
    event.preventDefault();
    root.classList.add("drop-target");
  });
  root.addEventListener("dragleave", (event) => {
    if (event.relatedTarget instanceof Node && root.contains(event.relatedTarget)) return;
    root.classList.remove("drop-target");
  });
  root.addEventListener("drop", (event) => {
    event.preventDefault();
    root.classList.remove("drop-target");
    const sourceId = event.dataTransfer?.getData("text/plain");
    const moving = rows.find((candidate) => candidate.id === sourceId);
    if (!moving || moving === row) return;
    const after = event.clientY > root.getBoundingClientRect().top + root.getBoundingClientRect().height / 2;
    let position = rows.indexOf(row) + (after ? 1 : 0);
    if (rows.indexOf(moving) < position) position -= 1;
    moveExpressionTo(moving, position);
  });
  panel.addEventListener("change", updatePlot);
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
    refreshExpressionRowLabels();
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
  lineStyleInput.addEventListener("change", updateStyle);
  lineWidthInput.addEventListener("input", updateStyle);
  annotationTextInput.addEventListener("input", updateAnnotation);
  annotationArrowInput.addEventListener("change", updateAnnotation);
  annotationOffsetXInput.addEventListener("change", updateAnnotation);
  annotationOffsetYInput.addEventListener("change", updateAnnotation);
  syncFigureControls();
  if (shouldUpdatePlot) updatePlot();
}

function expressionModeSource(): import("./mode-conversion").ExpressionModeSource[] {
  const source = rows
    .filter((row) => row.field.value.trim().length > 0)
    .map((row) => ({
      id: row.id,
      latex: row.field.value,
      color: row.color,
      visible: row.visible,
      lineWidth: row.lineWidth,
      lineStyle: row.lineStyle,
      panelIndex: Number(row.panel.value) - 1,
      annotationText: row.annotationText,
      annotationArrow: row.annotationArrow,
      annotationOffset: { ...row.annotationOffset },
      sliders: [...row.sliderControls].map(([name, control]) => ({
        name,
        value: control.input.valueAsNumber,
        min: control.min,
        max: control.max,
        step: control.step,
      })),
    }));
  const knownSliders = new Set(source.flatMap((expression) =>
    expression.sliders.map(({ name }) => name)
  ));
  if (source[0]) {
    for (const [name, value] of expressionSliderValues) {
      if (knownSliders.has(name)) continue;
      const bounds = convertedSliderBounds.get(name);
      source[0].sliders.push({
        name,
        value,
        min: bounds?.min ?? -10,
        max: bounds?.max ?? 10,
        step: String(bounds?.step ?? 0.1),
      });
    }
  }
  return source;
}

function expressionModeSignature(): string {
  const source = expressionModeSource();
  const expressions = source.map(({ sliders: _sliders, ...expression }) => expression);
  const sliderBounds = source.flatMap(({ id, sliders }) =>
    sliders.map(({ name, min, max, step }) => ({ id, name, min, max, step }))
  );
  return JSON.stringify([
    expressions,
    sliderBounds,
    [...expressionSliderValues].sort(([left], [right]) => left.localeCompare(right)),
  ]);
}

function applyConvertedDslExpression(
  expression: import("./mode-conversion").ConvertedDslExpression,
  row: ExpressionRow,
): void {
  row.color = expression.color ?? row.color;
  row.visible = expression.visible;
  row.lineWidth = expression.lineWidth;
  row.lineStyle = expression.lineStyle;
  row.annotationText = expression.label ?? "";
  row.panel.value = "1";
  row.root.style.setProperty("--curve-color", row.color);
  row.colorPicker.value = row.color;
  row.colorHex.value = row.color;
  row.colorTrigger.dataset.hidden = String(!row.visible);
  row.visibilityAction.textContent = row.visible ? "Hide graph" : "Show graph";
  row.colorTrigger.setAttribute(
    "aria-label",
    `Expression ${rows.indexOf(row) + 1} color and visibility, ${row.visible ? "visible" : "hidden"}`,
  );
  requiredElement<HTMLInputElement>(row.root, ".expression-line-style").value = row.lineStyle;
  const widthInput = requiredElement<HTMLInputElement>(row.root, ".expression-line-width");
  widthInput.value = String(row.lineWidth);
  const widthOutput = requiredElement<HTMLOutputElement>(
    row.root,
    ".expression-line-width-output",
  );
  widthOutput.value = `${row.lineWidth} px`;
  widthOutput.textContent = widthOutput.value;
  requiredElement<HTMLInputElement>(row.root, ".expression-annotation-text").value =
    row.annotationText;
}

function dslRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

async function showDslEditor(
  show: boolean,
  dslOptions?: { sliderValues?: Record<string, number>; applyBounds?: boolean },
  forceMode = false,
): Promise<void> {
  if (show === !dslPanel.hidden && !forceMode) return;

  if (show) {
    if (!forceMode) {
      if (retainedDslSource !== undefined) {
        if (expressionModeSignature() === expressionModeBaseline) {
          dslSource.value = retainedDslSource;
          dslConversionLimitations = [];
        } else {
          const conversion = convertExpressionsToDsl(expressionModeSource());
          dslSource.value = appendPreservedDslDraft(
            conversion.source,
            retainedDslSource,
          );
          dslConversionLimitations = [...conversion.limitations];
        }
      } else if (!dslSource.value.trim()) {
        const conversion = convertExpressionsToDsl(expressionModeSource());
        dslSource.value = conversion.source;
        dslConversionLimitations = [...conversion.limitations];
      } else {
        dslConversionLimitations = [];
      }
      // Imported data stays available in DSL mode through the data layer.
      if (importedTable) {
        dslConversionLimitations.push(
          "Imported data is available in both DSL and Expressions mode.",
        );
      }
    }

    const editor = await ensureDslCodeEditor();
    editor.setValue(dslSource.value);
    editor.setDiagnostics([]);
    dslDiagnostics.replaceChildren();
    dslPanel.hidden = false;
    expressionTable.hidden = true;
    // In DSL mode, the import button stays enabled and the panel stays visible
    // so the user can still access imported data through the data layer.
    if (!dslPanel.hidden) {
      importDataButton.disabled = false;
      importedDataPanel.hidden = false;
    } else {
      importDataButton.disabled = true;
      importedDataPanel.hidden = true;
    }
    syncFigureControls();
    dslToggle.setAttribute("aria-checked", "true");
    dslToggleState.textContent = "On";
    renderDslContent(undefined);
    renderDslSliders(undefined);
    plot.setDsl(dslSource.value, dslOptions);
    // DSL mode forces a single panel with linear axes; keep the figure
    // controls in sync so exported specs stay valid in DSL mode.
    figureLayoutInput.value = "1x1";
    figureScaleInputs.x.value = "linear";
    figureScaleInputs.y.value = "linear";
    updateFigureOptions();
    status.textContent = "Compiling…";
    status.classList.remove("status-error");
  } else {
    let limitations: string[] = [];
    if (!forceMode) {
      const source = dslSource.value;
      const result = await plot.compileDsl(source);
      if (!result.ok) {
        dslConversionLimitations = [];
        renderDslFeedback(result.diagnostics);
        return;
      }

      const conversion = convertDslDocumentToExpressions(result.output, palette);
      limitations = [...conversion.limitations];
      if (conversion.expressions.length > 0) {
        if (!(await ensureMathLive())) {
          throw new Error("MathLive could not load, so the DSL graph was not converted.");
        }
        resetExpressionRows();
        for (const expression of conversion.expressions) {
          addExpression(expression.latex, false);
          applyConvertedDslExpression(expression, rows[rows.length - 1]);
        }
        addExpression("", false);

        convertedSliderBounds.clear();
        const sliderValues: Record<string, number> = {};
        for (const slider of conversion.sliders) {
          convertedSliderBounds.set(slider.name, {
            min: slider.min,
            max: slider.max,
            ...(slider.step !== undefined ? { step: slider.step } : {}),
          });
          sliderValues[slider.name] =
            dslSliderControls.get(slider.name)?.input.valueAsNumber ?? slider.value;
        }
        expressionSliderValues.clear();
        for (const [name, value] of Object.entries(sliderValues)) {
          expressionSliderValues.set(name, value);
        }
        plot.setExpressionSliderValues(sliderValues);
      } else {
        limitations.push(
          "No MathLive-compatible curves were found; existing Expressions rows were preserved.",
        );
      }
      if (importedTable) {
        limitations.push("Imported data was preserved and restored in Expressions mode.");
      }

      retainedDslSource = source;
      dslConversionLimitations = limitations;
      expressionModeBaseline = expressionModeSignature();
      const bounds = dslRecord(result.output.bounds);
      const xMin = bounds?.left;
      const xMax = bounds?.right;
      const yMin = bounds?.bottom;
      const yMax = bounds?.top;
      if (
        typeof xMin === "number" &&
        Number.isFinite(xMin) &&
        typeof xMax === "number" &&
        Number.isFinite(xMax) &&
        typeof yMin === "number" &&
        Number.isFinite(yMin) &&
        typeof yMax === "number" &&
        Number.isFinite(yMax)
      ) {
        figureScaleInputs.x.value = "linear";
        figureScaleInputs.y.value = "linear";
        plot.setViewportBounds({
          xMin,
          xMax,
          yMin,
          yMax,
        });
      }
      const settings = dslRecord(result.output.settings);
      if (typeof settings?.theme === "string") {
        const theme = settings.theme.toLowerCase();
        if (theme === "paper" || theme === "night" || theme === "monochrome") {
          figureThemeInput.value = theme;
          plot.setFigureTheme(theme);
        }
      }
    } else {
      dslConversionLimitations = [];
    }

    dslPanel.hidden = true;
    expressionTable.hidden = false;
    importDataButton.disabled = false;
    importedDataPanel.hidden = !importedTable;
    dslToggle.setAttribute("aria-checked", "false");
    dslToggleState.textContent = "Off";
    applyDslUiOptions(undefined);
    updateFigureOptions();
    syncFigureControls();
    updatePlot();
    dslDiagnostics.replaceChildren();
    if (!forceMode && limitations.length) {
      status.textContent = limitations.join(" ");
      status.classList.remove("status-error");
    }
  }
  updateAnimationControls();
}

dslToggle.addEventListener("click", () => {
  void showDslEditor(dslPanel.hasAttribute("hidden")).catch(reportDslEditorLoadError);
});
dslCompileButton.addEventListener("click", () => {
  void ensureDslCodeEditor()
    .then((editor) => {
      editor.setDiagnostics([]);
      dslDiagnostics.replaceChildren();
      plot.setDsl(dslSource.value);
    })
    .catch(reportDslEditorLoadError);
  status.textContent = "Compiling…";
  status.classList.remove("status-error");
});
app.querySelector<HTMLButtonElement>('[data-zoom="in"]')?.addEventListener("click", () => plot.zoom(0.8));
app.querySelector<HTMLButtonElement>('[data-zoom="out"]')?.addEventListener("click", () => plot.zoom(1.25));
app.querySelector<HTMLButtonElement>("[data-reset]")?.addEventListener("click", () => plot.resetView());

function graphSpecColumnValue(select: HTMLSelectElement): string {
  if (select.value === "__row_index__") return select.value;
  return select.value.startsWith("column:") ? select.value.slice("column:".length) : "";
}

function selectGraphSpecColumn(select: HTMLSelectElement, name: string): void {
  select.value = name === "__row_index__" ? name : `column:${name}`;
}

function currentGraphSpec(): GraphSpec {
  const dimension = plot.get3DState();
  const [layoutRows, layoutColumns] = figureLayoutInput.value.split("x").map(Number);
  const mode = dslPanel.hidden ? "expressions" : "dsl";
  const expressions = mode === "expressions"
    ? rows
      .filter((row) => row.field.value.trim().length > 0)
      .map((row) => ({
        latex: row.field.value,
        color: row.color,
        visible: row.visible,
        lineWidth: row.lineWidth,
        lineStyle: row.lineStyle,
        annotationText: row.annotationText,
        annotationArrow: row.annotationArrow,
        annotationOffset: { ...row.annotationOffset },
        panelIndex: Number(row.panel.value) - 1,
        sliderValues: Object.fromEntries(
          [...row.sliderControls].map(([name, control]) => [name, control.input.valueAsNumber]),
        ),
        ...(row.sliderControls.size > 0
          ? {
            sliderBounds: Object.fromEntries(
              [...row.sliderControls].map(([name, control]) => [
                name,
                { min: control.min, max: control.max, step: Number(control.step) },
              ]),
            ),
          }
          : {}),
      }))
    : [];
  const seriesColorBy = importedPlot?.tableSeries?.[0]?.colorBy;
  const importedColorByValue: "NONE" | "X" | "Y" = seriesColorBy === "X"
    ? "X"
    : seriesColorBy === "Y"
    ? "Y"
    : "NONE";
  // In v2.7, importedData is available in both modes through the data layer.
  const importedData = importedTable &&
      !dimension.is3d &&
      importedPlot?.tableSeries?.[0]
    ? {
      table: importedTable,
      xColumn: graphSpecColumnValue(xDataColumn),
      yColumn: graphSpecColumnValue(yDataColumn),
      ...(y2DataColumn.value
        ? { y2Column: graphSpecColumnValue(y2DataColumn) }
        : {}),
      ...(importedPlotType.value === "HISTOGRAM" && importedHistogramWeightColumn.value
        ? { histogramWeightColumn: graphSpecColumnValue(importedHistogramWeightColumn) }
        : {}),
      ...(importedPlotType.value === "HISTOGRAM"
        ? {
          histogramCumulative: importedHistogramCumulative.checked,
          histogramDensity: importedHistogramDensity.checked,
        }
        : {}),
      ...(importedPlotType.value === "CONFIDENCE_ELLIPSE"
        ? { confidenceLevel: Number(importedConfidenceLevel.value) as 0.9 | 0.95 | 0.99 }
        : {}),
      categoryColumn: categoryDataColumn.value,
      thirdColumn: graphSpecColumnValue(thirdDataColumn),
      zColumn: graphSpecColumnValue(zDataColumn),
      uColumn: graphSpecColumnValue(uDataColumn),
      vColumn: graphSpecColumnValue(vDataColumn),
      plotType: importedPlotType.value as ImportedPlotType,
      stepWhere: importedStepWhere.value as "PRE" | "POST" | "MID",
      showPoints: importedShowPoints.checked,
      pointStyle: readImportedPointStyle(),
      pointSize: importedPointSize.valueAsNumber,
      colorBy: importedColorByValue,
      colorMap: readImportedColorMap(),
      showColorbar: importedPlot.tableSeries[0].showColorbar ?? false,
    }
    : undefined;
  return {
    version: 1,
    mode,
    expressions,
    ...(mode === "dsl" || dslSource.value.trim()
      ? {
        dsl: {
          source: dslSource.value,
          sliderValues: Object.fromEntries(
            [...dslSliderControls].map(([name, control]) => [name, control.input.valueAsNumber]),
          ),
        },
      }
      : {}),
    ...(importedData ? { importedData } : {}),
    figure: {
      layout: mode === "dsl"
        ? { rows: 1, columns: 1 }
        : { rows: layoutRows, columns: layoutColumns },
      axisScales: {
        x: mode === "dsl" ? "linear" : parseAxisScale(figureScaleInputs.x.value),
        y: mode === "dsl" ? "linear" : parseAxisScale(figureScaleInputs.y.value),
      },
      size: {
        widthMm: figureSizeInputs.width.valueAsNumber,
        heightMm: figureSizeInputs.height.valueAsNumber,
      },
      theme: readFigureTheme(),
      appearance: {
        showGrid: figureGridInput.checked,
        showAxes: figureAxesInput.checked,
        showFrame: figureFrameInput.checked,
        tickDirection: readFigureTickDirection(),
        showLegend: figureLegendInput.checked,
      },
      xAxis: {
        tickPositions: figureXTickPositionsInput.value.trim()
          ? figureXTickPositionsInput.value.split(",").map((s) => parseFloat(s.trim())).filter((n) => Number.isFinite(n))
          : undefined,
        tickFormatter: figureXTickFormatInput.value === "auto"
          ? undefined
          : (figureXTickFormatInput.value as "auto" | "scientific" | "fixed"),
        tickPrecision: parseInt(figureXTickPrecisionInput.value, 10) || undefined,
        minorTicks: figureXMinorTicksInput.checked || undefined,
        minorTickCount: parseInt(figureMinorTickCountInput.value, 10) || undefined,
      },
      yAxis: {
        tickPositions: figureYTickPositionsInput.value.trim()
          ? figureYTickPositionsInput.value.split(",").map((s) => parseFloat(s.trim())).filter((n) => Number.isFinite(n))
          : undefined,
        tickFormatter: figureYTickFormatInput.value === "auto"
          ? undefined
          : (figureYTickFormatInput.value as "auto" | "scientific" | "fixed"),
        tickPrecision: parseInt(figureYTickPrecisionInput.value, 10) || undefined,
        minorTicks: figureYMinorTicksInput.checked || undefined,
        minorTickCount: parseInt(figureMinorTickCountInput.value, 10) || undefined,
      },
      spines: [
        ...(figureSpineBottomInput.checked ? [{ side: "bottom" as const, visible: true }] : []),
        ...(figureSpineTopInput.checked ? [{ side: "top" as const, visible: true }] : []),
        ...(figureSpineLeftInput.checked ? [{ side: "left" as const, visible: true }] : []),
        ...(figureSpineRightInput.checked ? [{ side: "right" as const, visible: true }] : []),
      ],
      colorbar: {
        normalization: figureColorbarNormalizationInput.value === "linear"
          ? undefined
          : (figureColorbarNormalizationInput.value as "linear" | "log" | "symlog" | "power"),
        gamma: parseFloat(figureColorbarGammaInput.value) !== 1 ? parseFloat(figureColorbarGammaInput.value) : undefined,
        extend: figureColorbarExtendInput.value === "neither"
          ? undefined
          : (figureColorbarExtendInput.value as "neither" | "both" | "min" | "max"),
      },
      viewport: plot.getViewportBounds(),
      is3d: dimension.is3d,
      plane: dimension.plane,
      axes3d: dimension.axes,
      ...(dimension.camera ? { camera: dimension.camera } : {}),
    },
  };
}

function downloadGraphSpec(serialized: string): void {
  const url = URL.createObjectURL(
    new Blob([serialized], { type: "application/json;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "graph-spec.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function resetExpressionRows(): void {
  rows.splice(0, rows.length);
  expressionList.replaceChildren();
  nextId = 1;
}

function applyExpressionSpec(expression: GraphSpec["expressions"][number], row: ExpressionRow): void {
  row.color = expression.color;
  row.visible = expression.visible;
  row.lineWidth = expression.lineWidth;
  row.lineStyle = expression.lineStyle;
  row.annotationText = expression.annotationText;
  row.annotationArrow = expression.annotationArrow;
  row.annotationOffset = { ...expression.annotationOffset };
  row.panel.value = String(expression.panelIndex + 1);
  row.root.style.setProperty("--curve-color", row.color);
  row.colorPicker.value = row.color;
  row.colorHex.value = row.color;
  row.colorTrigger.dataset.hidden = String(!row.visible);
  row.colorTrigger.setAttribute(
    "aria-label",
    `Expression ${rows.indexOf(row) + 1} color and visibility, ${row.visible ? "visible" : "hidden"}`,
  );
  row.visibilityAction.textContent = row.visible ? "Hide graph" : "Show graph";
  const lineStyle = requiredElement<HTMLSelectElement>(row.root, ".expression-line-style");
  const lineWidth = requiredElement<HTMLInputElement>(row.root, ".expression-line-width");
  const lineWidthOutput = requiredElement<HTMLOutputElement>(
    row.root,
    ".expression-line-width-output",
  );
  lineStyle.value = row.lineStyle;
  lineWidth.value = String(row.lineWidth);
  lineWidthOutput.value = `${row.lineWidth} px`;
  lineWidthOutput.textContent = lineWidthOutput.value;
  requiredElement<HTMLInputElement>(row.root, ".expression-annotation-text").value =
    row.annotationText;
  requiredElement<HTMLInputElement>(row.root, ".expression-annotation-arrow").checked =
    row.annotationArrow;
  requiredElement<HTMLInputElement>(row.root, ".expression-annotation-offset-x").value =
    String(row.annotationOffset.x);
  requiredElement<HTMLInputElement>(row.root, ".expression-annotation-offset-y").value =
    String(row.annotationOffset.y);
}

function applyImportedDataSpec(data: NonNullable<GraphSpec["importedData"]>): void {
  renderImportedData(data.table);
  selectGraphSpecColumn(xDataColumn, data.xColumn);
  selectGraphSpecColumn(yDataColumn, data.yColumn);
  selectGraphSpecColumn(y2DataColumn, data.y2Column ?? "");
  categoryDataColumn.value = data.categoryColumn ?? "";
  selectGraphSpecColumn(thirdDataColumn, data.thirdColumn);
  selectGraphSpecColumn(zDataColumn, data.zColumn);
  selectGraphSpecColumn(uDataColumn, data.uColumn);
  selectGraphSpecColumn(vDataColumn, data.vColumn);
  importedPlotType.value = data.plotType;
  importedStepWhere.value = data.stepWhere;
  importedShowPoints.checked = data.showPoints;
  importedPointStyle.value = data.pointStyle;
  importedPointSize.value = String(data.pointSize);
  importedColorBy.value = data.colorBy;
  importedColorMap.value = data.colorMap;
  importedShowColorbar.checked = data.showColorbar;
  selectGraphSpecColumn(importedHistogramWeightColumn, data.histogramWeightColumn ?? "");
  importedHistogramCumulative.checked = data.histogramCumulative ?? false;
  importedHistogramDensity.checked = data.histogramDensity ?? false;
  importedConfidenceLevel.value = String(data.confidenceLevel ?? 0.95);
  importedPlotType.dispatchEvent(new Event("change"));
  plotImportedData();
  if (!importedPlot || importedDataStatus.classList.contains("status-error")) {
    throw new Error(importedDataStatus.textContent || "The imported plot could not be restored.");
  }
}

async function applyGraphSpec(spec: GraphSpec): Promise<void> {
  const sliderValues: Record<string, number> = {};
  const sliderBounds = new Map<string, SliderBounds>();
  for (const expression of spec.expressions) {
    for (const [name, value] of Object.entries(expression.sliderValues)) {
      if (sliderValues[name] !== undefined && sliderValues[name] !== value) {
        throw new Error(`The graph has conflicting saved values for slider "${name}".`);
      }
      sliderValues[name] = value;
    }
    for (const [name, bounds] of Object.entries(expression.sliderBounds ?? {})) {
      const existing = sliderBounds.get(name);
      if (
        existing &&
        (existing.min !== bounds.min || existing.max !== bounds.max || existing.step !== bounds.step)
      ) {
        throw new Error(`The graph has conflicting saved bounds for slider "${name}".`);
      }
      sliderBounds.set(name, bounds);
    }
  }
  for (const [name, bounds] of sliderBounds) {
    const value = sliderValues[name];
    if (value !== undefined && (value < bounds.min || value > bounds.max)) {
      throw new Error(`The saved value for slider "${name}" is outside its bounds.`);
    }
  }
  if (spec.mode === "expressions" && !(await ensureMathLive())) {
    throw new Error("MathLive could not load, so the graph specification was not applied.");
  }
  importedTable = undefined;
  importedPlot = undefined;
  importedDataPanel.hidden = true;
  resetExpressionRows();
  retainedDslSource = undefined;
  expressionModeBaseline = undefined;
  dslConversionLimitations = [];
  convertedSliderBounds.clear();
  for (const [name, bounds] of sliderBounds) {
    convertedSliderBounds.set(name, bounds);
  }
  expressionSliderValues.clear();
  dslSource.value = spec.dsl?.source ?? "";

  figureLayoutInput.value = `${spec.figure.layout.rows}x${spec.figure.layout.columns}`;
  figureScaleInputs.x.value = spec.figure.axisScales.x;
  figureScaleInputs.y.value = spec.figure.axisScales.y;
  figureThemeInput.value = spec.figure.theme;
  figureSizeInputs.width.value = String(spec.figure.size.widthMm);
  figureSizeInputs.height.value = String(spec.figure.size.heightMm);
  figureGridInput.checked = spec.figure.appearance.showGrid;
  figureAxesInput.checked = spec.figure.appearance.showAxes;
  figureFrameInput.checked = spec.figure.appearance.showFrame;
  figureTickInput.value = spec.figure.appearance.tickDirection;
  figureLegendInput.checked = spec.figure.appearance.showLegend;
  if (spec.figure.xAxis) {
    figureXTickPositionsInput.value = (spec.figure.xAxis.tickPositions ?? []).join(", ");
    figureXTickFormatInput.value = spec.figure.xAxis.tickFormatter ?? "auto";
    figureXTickPrecisionInput.value = String(spec.figure.xAxis.tickPrecision ?? "");
    figureXMinorTicksInput.checked = !!spec.figure.xAxis.minorTicks;
    figureMinorTickCountInput.value = String(spec.figure.xAxis.minorTickCount ?? 4);
  }
  if (spec.figure.yAxis) {
    figureYTickPositionsInput.value = (spec.figure.yAxis.tickPositions ?? []).join(", ");
    figureYTickFormatInput.value = spec.figure.yAxis.tickFormatter ?? "auto";
    figureYTickPrecisionInput.value = String(spec.figure.yAxis.tickPrecision ?? "");
    figureYMinorTicksInput.checked = !!spec.figure.yAxis.minorTicks;
  }
  if (spec.figure.spines) {
    figureSpineBottomInput.checked = spec.figure.spines.some((s) => s.side === "bottom" && s.visible);
    figureSpineTopInput.checked = spec.figure.spines.some((s) => s.side === "top" && s.visible);
    figureSpineLeftInput.checked = spec.figure.spines.some((s) => s.side === "left" && s.visible);
    figureSpineRightInput.checked = spec.figure.spines.some((s) => s.side === "right" && s.visible);
  }
  if (spec.figure.colorbar) {
    figureColorbarNormalizationInput.value = spec.figure.colorbar.normalization ?? "linear";
    figureColorbarGammaInput.value = String(spec.figure.colorbar.gamma ?? 1);
    figureColorbarExtendInput.value = spec.figure.colorbar.extend ?? "neither";
  }
  planeSelect.value = spec.figure.plane;
  selectedPlane = spec.figure.plane;
  axisScaleInputs.x.checked = spec.figure.axes3d.xLogScale;
  axisScaleInputs.y.checked = spec.figure.axes3d.yLogScale;
  axisScaleInputs.z.checked = spec.figure.axes3d.zLogScale;
  updateFigureOptions();
  updateAxisAppearance();
  plot.setFigureTheme(spec.figure.theme);
  if (!updateFigureSize()) throw new Error("The graph figure size is invalid.");
  plot.set3DOptions(spec.figure.plane, spec.figure.axes3d);
  setDimensionMode(spec.figure.is3d);

  if (spec.mode === "dsl") {
    await showDslEditor(true, {
      sliderValues: spec.dsl?.sliderValues,
      applyBounds: false,
    }, true);
    if (spec.importedData) {
      // Restore imported data into the data layer so it survives DSL mode
      // and is rendered alongside DSL expressions. Replay through the shared
      // plot path so the spec's column choices and plot type round-trip.
      renderImportedData(spec.importedData.table);
      const imported = spec.importedData;
      selectGraphSpecColumn(xDataColumn, imported.xColumn);
      selectGraphSpecColumn(yDataColumn, imported.yColumn);
      if (imported.y2Column) selectGraphSpecColumn(y2DataColumn, imported.y2Column);
      if (imported.categoryColumn) selectGraphSpecColumn(categoryDataColumn, imported.categoryColumn);
      selectGraphSpecColumn(thirdDataColumn, imported.thirdColumn ?? "__row_index__");
      selectGraphSpecColumn(zDataColumn, imported.zColumn ?? "__row_index__");
      selectGraphSpecColumn(uDataColumn, imported.uColumn ?? "__row_index__");
      selectGraphSpecColumn(vDataColumn, imported.vColumn ?? "__row_index__");
      if (imported.histogramWeightColumn) {
        selectGraphSpecColumn(importedHistogramWeightColumn, imported.histogramWeightColumn);
      }
      importedPlotType.value = imported.plotType;
      importedStepWhere.value = imported.stepWhere;
      importedShowPoints.checked = imported.showPoints;
      importedPointStyle.value = imported.pointStyle;
      importedPointSize.value = String(imported.pointSize);
      importedColorBy.value = imported.colorBy;
      importedColorMap.value = imported.colorMap;
      importedShowColorbar.checked = imported.showColorbar;
      importedHistogramCumulative.checked = !!imported.histogramCumulative;
      importedHistogramDensity.checked = !!imported.histogramDensity;
      importedConfidenceLevel.value = String(imported.confidenceLevel ?? 0.95);
      plotImportedData();
    } else {
      plot.setDataLayer([]);
    }
  } else {
    await showDslEditor(false, undefined, true);
    for (const expression of spec.expressions) {
      addExpression(expression.latex, false);
      applyExpressionSpec(expression, rows[rows.length - 1]);
    }
    for (const [name, value] of Object.entries(sliderValues)) {
      expressionSliderValues.set(name, value);
    }
    addExpression("", false);
    plot.setExpressionSliderValues(sliderValues);
    if (spec.importedData) applyImportedDataSpec(spec.importedData);
    else updatePlot();
  }
  plot.setViewportBounds(spec.figure.viewport);
  plot.setCameraState(spec.figure.camera);
  if (spec.mode === "expressions" && spec.dsl?.source) {
    retainedDslSource = spec.dsl.source;
    expressionModeBaseline = expressionModeSignature();
  }
  status.textContent = "Graph specification loaded.";
  status.classList.remove("status-error");
}

graphSpecExportButton.addEventListener("click", () => {
  try {
    downloadGraphSpec(serializeGraphSpec(currentGraphSpec()));
    status.textContent = "Graph specification saved.";
    status.classList.remove("status-error");
  } catch (error) {
    status.textContent = error instanceof Error
      ? error.message
      : "The graph specification could not be saved.";
    status.classList.add("status-error");
  }
});
graphSpecImportButton.addEventListener("click", () => graphSpecFileInput.click());
graphSpecFileInput.addEventListener("change", async () => {
  const file = graphSpecFileInput.files?.[0];
  if (!file) return;
  try {
    if (file.size > MAX_GRAPH_SPEC_BYTES) {
      throw new Error(
        `Graph specifications are limited to ${MAX_GRAPH_SPEC_BYTES / 1024 / 1024} MB.`,
      );
    }
    await applyGraphSpec(parseGraphSpec(await file.text()));
  } catch (error) {
    status.textContent = error instanceof Error
      ? error.message
      : "The graph specification could not be loaded.";
    status.classList.add("status-error");
  } finally {
    graphSpecFileInput.value = "";
  }
});

async function exportGraph(format: "svg" | "pdf"): Promise<void> {
  if (!updateFigureSize()) return;
  const buttons = [svgExportButton, pdfExportButton];
  if (buttons.some((button) => button.disabled)) return;
  buttons.forEach((button) => { button.disabled = true; });
  try {
    const { figure, svg } = plot.exportFigure();
    const dimensions = `${figure.size.widthMm} × ${figure.size.heightMm} mm`;
    const exporter = await import("./export");
    if (format === "svg") {
      exporter.downloadSvg(svg);
      status.textContent = `SVG exported at ${dimensions}.`;
    } else {
      await exporter.downloadPdf(svg, figure);
      status.textContent = `Vector PDF exported at ${dimensions}.`;
    }
    status.classList.remove("status-error");
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "The graph could not be exported.";
    status.classList.add("status-error");
  } finally {
    const is3d = dimensionToggle.getAttribute("aria-pressed") === "true";
    buttons.forEach((button) => { button.disabled = is3d; });
  }
}

function openAnimationDialog(): void {
  stopSliderPlayback();
  updateAnimationControls();
  animationStatus.textContent = "";
  if (animationChoices.length === 0 || animationOpenButton.disabled) return;
  animationDialog.showModal();
}

async function exportSliderGif(): Promise<void> {
  stopSliderPlayback();
  const choice = animationChoices[Number(animationSliderInput.value)];
  if (!choice) {
    animationStatus.textContent = "Choose an available slider.";
    return;
  }
  if (!animationFramesInput.reportValidity() || !animationDelayInput.reportValidity()) return;

  const input = choice.control.input;
  const previousValue = input.value;
  let failure: unknown;
  isGifExporting = true;
  animationStartButton.disabled = true;
  animationCloseButton.disabled = true;
  animationSliderInput.disabled = true;
  animationFramesInput.disabled = true;
  animationDelayInput.disabled = true;

  try {
    const { BoundedGifEncoder, buildSliderFrameValues } = await import("./animation");
    const values = buildSliderFrameValues(
      choice.control.min,
      choice.control.max,
      animationFramesInput.valueAsNumber,
      choice.control.step,
    );
    const encoder = new BoundedGifEncoder(animationDelayInput.valueAsNumber);
    for (const [index, value] of values.entries()) {
      input.value = String(value);
      const frameValue = input.valueAsNumber;
      await plot.renderSliderFrame(choice.mode, choice.name, frameValue);
      input.value = String(frameValue);
      choice.control.output.textContent = input.value;
      const frame = await plot.captureAnimationFrame();
      encoder.addFrame(frame.data, frame.width, frame.height);
      animationStatus.textContent = `Rendering frame ${index + 1} of ${values.length}…`;
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }

    const bytes = encoder.finish();
    const buffer = new ArrayBuffer(bytes.length);
    new Uint8Array(buffer).set(bytes);
    const url = URL.createObjectURL(new Blob([buffer], { type: "image/gif" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "graph-animation.gif";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  } catch (error) {
    failure = error;
  } finally {
    input.value = previousValue;
    try {
      await plot.renderSliderFrame(choice.mode, choice.name, input.valueAsNumber);
    } catch (error) {
      failure ??= error;
    }
    input.value = previousValue;
    choice.control.output.textContent = previousValue;
    isGifExporting = false;
    animationStartButton.disabled = false;
    animationCloseButton.disabled = false;
    animationSliderInput.disabled = false;
    animationFramesInput.disabled = false;
    animationDelayInput.disabled = false;
    updateAnimationControls();
  }

  if (failure) {
    animationStatus.textContent = failure instanceof Error
      ? failure.message
      : "The GIF could not be exported.";
    status.textContent = animationStatus.textContent;
    status.classList.add("status-error");
    return;
  }
  animationDialog.close();
  animationStatus.textContent = "GIF exported. The slider was restored.";
  status.textContent = "GIF exported; the slider value was restored.";
  status.classList.remove("status-error");
}

svgExportButton.addEventListener("click", () => { void exportGraph("svg"); });
pdfExportButton.addEventListener("click", () => { void exportGraph("pdf"); });
animationOpenButton.addEventListener("click", openAnimationDialog);
animationStartButton.addEventListener("click", () => { void exportSliderGif(); });
animationCloseButton.addEventListener("click", () => animationDialog.close());
animationDialog.addEventListener("cancel", (event) => {
  if (isGifExporting) event.preventDefault();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopSliderPlayback();
});
figureSizeInputs.width.addEventListener("change", () => { updateFigureSize(); });
figureSizeInputs.height.addEventListener("change", () => { updateFigureSize(); });
dimensionToggle.addEventListener("click", () => {
  setDimensionMode(dimensionToggle.getAttribute("aria-pressed") !== "true");
});

function setDimensionMode(is3d: boolean): void {
  if ((dimensionToggle.getAttribute("aria-pressed") === "true") === is3d) return;
  dimensionToggle.setAttribute("aria-pressed", String(is3d));
  dimensionToggle.textContent = is3d ? "2D" : "3D";
  dimensionToggle.setAttribute("aria-label", is3d ? "Switch to 2D view" : "Switch to 3D view");
  planeControl.hidden = !is3d;
  axisScaleControls.hidden = !is3d;
  syncFigureControls(is3d);
  svgExportButton.disabled = is3d;
  pdfExportButton.disabled = is3d;
  for (const button of [svgExportButton, pdfExportButton]) {
    button.title = is3d ? "SVG and PDF export are currently available only in 2D mode." : "";
  }
  updateAnimationControls();
  if (
    importedPlot?.tableSeries?.some((series) =>
      series.statisticalType || series.coordinateType === "POLAR"
    )
  ) {
    importedDataStatus.textContent = is3d
      ? "Statistical, field, and polar plots are available only in 2D mode."
      : "Imported statistical, field, or polar plot restored in 2D mode.";
    importedDataStatus.classList.remove("status-error");
  }
  plot.set3DMode(is3d);
}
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
figureLayoutInput.addEventListener("change", () => {
  updateFigureOptions();
  plot.setExpressionAppearance(expressionInputs());
});
figureThemeInput.addEventListener("change", () => {
  try {
    plot.setFigureTheme(readFigureTheme());
  } catch (error) {
    reportStyleError(error);
  }
});
for (const input of [figureGridInput, figureAxesInput]) {
  input.addEventListener("change", updateAxisAppearance);
}
for (const input of [figureFrameInput, figureTickInput, figureLegendInput]) {
  input.addEventListener("change", updateAxisAppearance);
}
for (const input of [
  figureXTickPositionsInput,
  figureYTickPositionsInput,
  figureXTickFormatInput,
  figureYTickFormatInput,
  figureXTickPrecisionInput,
  figureYTickPrecisionInput,
  figureXMinorTicksInput,
  figureYMinorTicksInput,
  figureMinorTickCountInput,
]) {
  input.addEventListener("change", updateAdvancedAxisOptions);
  input.addEventListener("input", updateAdvancedAxisOptions);
}
for (const input of [
  figureSpineBottomInput,
  figureSpineTopInput,
  figureSpineLeftInput,
  figureSpineRightInput,
]) {
  input.addEventListener("change", updateSpineOptions);
}
for (const input of [
  figureColorbarNormalizationInput,
  figureColorbarGammaInput,
  figureColorbarExtendInput,
]) {
  input.addEventListener("change", updateColorbarOptions);
  input.addEventListener("input", updateColorbarOptions);
}

// Tab switching
function showFigureTab(tabName: string): void {
  for (const button of figureTabButtons) {
    const isActive = button.dataset.figureTab === tabName;
    button.setAttribute("aria-selected", String(isActive));
    if (isActive) button.setAttribute("active", "");
    else button.removeAttribute("active");
  }
  for (const panel of figureTabPanels) {
    panel.hidden = panel.id !== `figure-tab-${tabName}`;
  }
}
for (const button of figureTabButtons) {
  button.addEventListener("click", () => {
    showFigureTab(button.dataset.figureTab ?? "general");
  });
}

// Spine preset buttons
function applySpinePreset(preset: string): void {
  switch (preset) {
    case "frame":
      figureSpineBottomInput.checked = true;
      figureSpineTopInput.checked = true;
      figureSpineLeftInput.checked = true;
      figureSpineRightInput.checked = true;
      break;
    case "axes":
      figureSpineBottomInput.checked = true;
      figureSpineTopInput.checked = false;
      figureSpineLeftInput.checked = true;
      figureSpineRightInput.checked = false;
      break;
    case "none":
      figureSpineBottomInput.checked = false;
      figureSpineTopInput.checked = false;
      figureSpineLeftInput.checked = false;
      figureSpineRightInput.checked = false;
      break;
  }
  updateSpineOptions();
}
for (const button of figureSpinePresetButtons) {
  button.addEventListener("click", () => {
    applySpinePreset(button.dataset.spinePreset ?? "frame");
  });
}

// Colorbar gamma conditional display
function updateColorbarGammaVisibility(): void {
  const isPower = figureColorbarNormalizationInput.value === "power";
  figureColorbarPowerRow.hidden = !isPower;
}
figureColorbarNormalizationInput.addEventListener("change", updateColorbarGammaVisibility);
updateColorbarGammaVisibility();

figureStylePresetInput.addEventListener("change", () => {
  const preset = savedFigureStyles.find(
    (style) => style.name === figureStylePresetInput.value,
  );
  if (!preset) return;
  figureThemeInput.value = preset.theme;
  figureGridInput.checked = preset.showGrid;
  figureAxesInput.checked = preset.showAxes;
  figureFrameInput.checked = preset.showFrame;
  figureTickInput.value = preset.tickDirection;
  figureLegendInput.checked = preset.showLegend;
  if (preset.xAxis) {
    figureXTickPositionsInput.value = (preset.xAxis.tickPositions ?? []).join(", ");
    figureXTickFormatInput.value = preset.xAxis.tickFormatter ?? "auto";
    figureXTickPrecisionInput.value = String(preset.xAxis.tickPrecision ?? "");
    figureXMinorTicksInput.checked = !!preset.xAxis.minorTicks;
    figureMinorTickCountInput.value = String(preset.xAxis.minorTickCount ?? 4);
  }
  if (preset.yAxis) {
    figureYTickPositionsInput.value = (preset.yAxis.tickPositions ?? []).join(", ");
    figureYTickFormatInput.value = preset.yAxis.tickFormatter ?? "auto";
    figureYTickPrecisionInput.value = String(preset.yAxis.tickPrecision ?? "");
    figureYMinorTicksInput.checked = !!preset.yAxis.minorTicks;
  }
  if (preset.spines) {
    figureSpineBottomInput.checked = preset.spines.some((s) => s.side === "bottom" && s.visible);
    figureSpineTopInput.checked = preset.spines.some((s) => s.side === "top" && s.visible);
    figureSpineLeftInput.checked = preset.spines.some((s) => s.side === "left" && s.visible);
    figureSpineRightInput.checked = preset.spines.some((s) => s.side === "right" && s.visible);
  }
  if (preset.colorbar) {
    figureColorbarNormalizationInput.value = preset.colorbar.normalization ?? "linear";
    figureColorbarGammaInput.value = String(preset.colorbar.gamma ?? 1);
    figureColorbarExtendInput.value = preset.colorbar.extend ?? "neither";
  }
  updateColorbarGammaVisibility();
  plot.setFigureTheme(preset.theme);
  updateAxisAppearance();
  updateAdvancedAxisOptions();
  updateSpineOptions();
  updateColorbarOptions();
  status.textContent = `Applied figure style “${preset.name}”.`;
  status.classList.remove("status-error");
});
saveFigureStyleButton.addEventListener("click", () => {
  try {
    const name = figureStyleNameInput.value;
    const updatesExisting = savedFigureStyles.some(
      (preset) => preset.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase(),
    );
    savedFigureStyles = saveFigureStylePreset(
      name,
      currentFigureStyle(),
      window.localStorage,
    );
    renderSavedFigureStyles(name.trim());
    status.textContent = `${updatesExisting ? "Updated" : "Saved"} figure style “${name.trim()}”.`;
    status.classList.remove("status-error");
  } catch (error) {
    reportStyleError(error);
  }
});
clearFigureStylesButton.addEventListener("click", () => {
  try {
    clearFigureStylePresets(window.localStorage);
    savedFigureStyles = [];
    renderSavedFigureStyles();
    status.textContent = "Saved figure styles cleared.";
    status.classList.remove("status-error");
  } catch (error) {
    reportStyleError(error);
  }
});
loadSavedFigureStyles();
for (const input of Object.values(figureScaleInputs)) {
  input.addEventListener("change", updateFigureOptions);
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

function setSidebarExpanded(expanded: boolean): void {
  if (mobileViewport.matches) {
    modeSidebar.classList.toggle("open", expanded);
    sidebarToggle.setAttribute("aria-expanded", String(expanded));
    sidebarToggle.setAttribute("aria-label", expanded ? "Close mode sidebar" : "Open mode sidebar");
    return;
  }
  modeSidebar.classList.toggle("expanded", expanded);
  modeSidebar.classList.toggle("collapsed", !expanded);
  workspace.classList.toggle("sidebar-expanded", expanded);
  sidebarToggle.setAttribute("aria-expanded", String(expanded));
  sidebarToggle.setAttribute("aria-label", expanded ? "Collapse mode sidebar" : "Expand mode sidebar");
  sidebarCollapse.setAttribute("aria-label", expanded ? "Collapse mode sidebar" : "Expand mode sidebar");
  sidebarCollapse.title = `${expanded ? "Collapse" : "Expand"} sidebar (Ctrl+B)`;
}

function syncModeButtons(): void {
  for (const button of modeButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.calculatorMode === activeCalculatorMode));
  }
}

function setCalculatorMode(mode: CalculatorMode): void {
  try {
    activeCalculatorMode = mode;
    setScientificActive?.(mode === "scientific");
    syncModeButtons();
  } catch (error) {
    reportModeError(mode, error);
  }

  // Wrap mode-specific rendering in error boundary for WCAG AA graceful degradation
  const modeReset = () => {
    // Reset mode-dependent state; called on retry
    if (mode === "graph-3d") {
      if (!dslPanel.hidden) void showDslEditor(false).catch(reportDslEditorLoadError);
      setDimensionMode(true);
      mobileView = "graph";
    } else {
      setDimensionMode(false);
      if (mode === "dsl") {
        mobileView = "expressions";
        void showDslEditor(true).catch(reportDslEditorLoadError);
      } else if (mode === "data" || mode === "figure") {
        mobileView = mode === "data" ? "expressions" : "graph";
        void showDslEditor(false).then(() => {
          if (activeCalculatorMode !== mode) return;
          if (mode === "data") {
            importedDataPanel.hidden = false;
            importedDataStatus.textContent = importedTable
              ? "Choose columns and a plot type, or import another file."
              : "Choose Import data to load a CSV or NumPy file.";
            importDataButton.focus({ preventScroll: true });
          } else {
            figurePanel.hidden = dslUiOptions?.settingsMenu === false;
            const selectedTab = figureTabButtons.find((button) => button.getAttribute("aria-selected") === "true");
            selectedTab?.focus({ preventScroll: true });
          }
        }).catch(reportDslEditorLoadError);
      } else {
        mobileView = "graph";
      }
    }
    updateMobileView();
  }
  if (mobileViewport.matches) setSidebarExpanded(false);
}

for (const button of modeButtons) {
  button.addEventListener("click", () => {
    const mode = button.dataset.calculatorMode as CalculatorMode | undefined;
    if (mode) setCalculatorMode(mode);
  });
  button.addEventListener("keydown", (event) => {
    const index = modeButtons.indexOf(button);
    let next: number | undefined;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % modeButtons.length;
    if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (index - 1 + modeButtons.length) % modeButtons.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = modeButtons.length - 1;
    if (next !== undefined) {
      event.preventDefault();
      modeButtons[next].focus();
    }
  });
}
sidebarToggle.addEventListener("click", () => {
  setSidebarExpanded(mobileViewport.matches
    ? !modeSidebar.classList.contains("open")
    : !modeSidebar.classList.contains("expanded"));
});
sidebarCollapse.addEventListener("click", () => {
  setSidebarExpanded(mobileViewport.matches ? false : !modeSidebar.classList.contains("expanded"));
});
document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
  if (event.key.toLowerCase() === "b") {
    event.preventDefault();
    setSidebarExpanded(mobileViewport.matches
      ? !modeSidebar.classList.contains("open")
      : !modeSidebar.classList.contains("expanded"));
    return;
  }
  const mode = modeButtons[Number(event.key) - 1]?.dataset.calculatorMode as CalculatorMode | undefined;
  if (mode) {
    event.preventDefault();
    setCalculatorMode(mode);
  }
});
mobileViewport.addEventListener("change", () => {
  modeSidebar.classList.remove("open");
  const expanded = modeSidebar.classList.contains("expanded");
  sidebarToggle.setAttribute("aria-expanded", "false");
  sidebarToggle.setAttribute("aria-label", mobileViewport.matches ? "Open mode sidebar" : "Expand mode sidebar");
  if (!mobileViewport.matches) setSidebarExpanded(expanded);
});

/**
 * Host-facing handlers for the postMessage protocol. A parent page can drive
 * the standalone app the same way NoteBooks-Local drives the embedded build.
 */
type EmbedExpressionPayload = {
  latex: string;
  color?: string;
  visible?: boolean;
  lineWidth?: number;
  lineStyle?: "SOLID" | "DASHED" | "DOTTED";
};

async function applyEmbedExpressions(expressions: EmbedExpressionPayload[]): Promise<void> {
  if (!dslPanel.hidden) {
    await showDslEditor(false, undefined, true);
  }
  if (!(await ensureMathLive())) {
    throw new Error("MathLive could not load, so the expressions were not applied.");
  }
  resetExpressionRows();
  for (const [index, expression] of expressions.entries()) {
    addExpression(expression.latex, false);
    const row = rows[rows.length - 1];
    applyExpressionSpec({
      latex: expression.latex,
      color: expression.color ?? palette[index % palette.length],
      visible: expression.visible ?? true,
      lineWidth: expression.lineWidth ?? 2.5,
      lineStyle: expression.lineStyle ?? "SOLID",
      annotationText: "",
      annotationArrow: false,
      annotationOffset: { x: 0, y: 0 },
      panelIndex: 0,
      sliderValues: {},
    }, row);
  }
  addExpression("", false);
  updatePlot();
}

async function applyEmbedDsl(source: string): Promise<void> {
  dslSource.value = source;
  dslConversionLimitations = [];
  await showDslEditor(true, undefined, true);
}

function applyEmbedTheme(theme: FigureTheme): void {
  figureThemeInput.value = theme;
  try {
    plot.setFigureTheme(theme);
  } catch (error) {
    reportStyleError(error);
  }
  scheduleGraphChange();
}

const embedWindowHandlers: EmbedWindowHandlers = {
  getGraphSpec: () => currentGraphSpec(),
  applyGraphSpec: async (spec) => {
    await applyGraphSpec(spec);
    scheduleGraphChange();
  },
  setMode: (mode) => {
    setDimensionMode(mode === "3d");
    scheduleGraphChange();
  },
  setExpressions: (expressions) => applyEmbedExpressions(
    expressions.map((expression) => ({
      latex: expression.latex,
      ...(expression.color ? { color: expression.color } : {}),
      ...(expression.visible === undefined ? {} : { visible: expression.visible }),
      ...(expression.lineWidth === undefined ? {} : { lineWidth: expression.lineWidth }),
      ...(expression.lineStyle ? { lineStyle: expression.lineStyle } : {}),
    })),
  ),
  setDsl: (source) => applyEmbedDsl(source),
  setTheme: (theme) => applyEmbedTheme(theme),
  setInterfaceTheme: (dark) => {
    applyAppearance(dark ? "dark" : "light");
    scheduleGraphChange();
  },
  onGraphChange: (listener) => {
    graphChangeListeners.add(listener);
    return () => {
      graphChangeListeners.delete(listener);
    };
  },
};

addExpression("", false);
updateFigureOptions();
serveEmbedWindow(embedWindowHandlers);
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    void ensureMathLive();
  });
});
