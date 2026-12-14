# NoteBooks Graphing Calculator

An independent, local-first graphing calculator built with TypeScript and
Rust/WASM. Expressions, imported data, and exports stay in the browser; the app
does not call the Desmos API or send graph data to a server. This is a
standalone prototype, not a replacement for the production NoteBooks reader
or its DSL compiler.

## What it can do

- Plot editable MathLive expressions in 2D and 3D, with pan, zoom, and sliders.
- Compile native Desmos-style DSL blocks through the Rust/WASM engine. The
  supported subset and native-only extensions are documented in
  [DSL_SUPPORT.md](./DSL_SUPPORT.md).
- Import bounded CSV and NumPy data, and save or load versioned graph JSON.
- Build multi-panel 2D figures and export vector SVG/PDF or bounded slider
  animations as GIF.
- Plot statistical and gridded data, with features and mode limits described
  below.
- Use a system-aware light or dark interface, with a saved manual preference
  independent of the graph and export theme.

The `desmos/` and `mathquill/` directories are research material, not runtime
dependencies of the calculator.

## Contents

- [Run locally](#run-locally)
- [Prototype grammar](#prototype-grammar)
- [Desmos DSL prototype](#desmos-dsl-prototype)
- [Graph specifications](#graph-specifications)
- [Figure export](#figure-export)
- [Local data import](#local-data-import)
- [Checks](#checks)

## Run locally

Requirements: Node.js 20.19 or newer, pnpm, and Rust with the
`wasm32-unknown-unknown` target.

```sh
pnpm install
pnpm run dev
```

The development command builds the WebAssembly engine, then starts Vite on
localhost. Open the printed URL. The page starts with an empty expression row;
enter an expression to plot it. Drag to pan, scroll or pinch to zoom, and
select **Home** to reset the view.

To test on a phone connected to the same trusted Wi-Fi/LAN:

```sh
LAN_HOST=192.168.1.50 pnpm run dev:lan --port 4173 --strictPort
```

The LAN command binds only to the selected RFC1918 or shared-overlay IPv4
interface. Open the URL printed by Vite on a device with access to that LAN or
tailnet. Set `LAN_HOST` to the desired interface when the machine has multiple
network interfaces. The dev server is unauthenticated; keep it on a trusted
network and do not port-forward it to the internet.

For Tailscale, the dedicated command discovers this device's Tailscale IPv4
address and binds only to that interface:

```sh
pnpm run dev:tailnet
```

Open the printed address on a device in the same tailnet. For a built,
read-only version, run `pnpm run build` and then `pnpm run preview:tailnet`.
Both commands require the Tailscale CLI to be installed and connected. The
servers are unauthenticated, so use tailnet access controls to limit who can
reach them; neither command binds to all network interfaces.

Use the **3D** control above the graph to switch to the native Three.js plot.
MathLive expressions such as `z=x^2+y^2` render as surfaces; ordinary 2D
expressions are placed on the selected XY, XZ, or YZ plane. Drag to orbit and
scroll to zoom. The independent X, Y, and Z log controls use base 10 and omit
non-positive coordinates. In DSL mode, bounded surfaces and per-expression
planes use the native extensions documented in [DSL_SUPPORT.md](./DSL_SUPPORT.md).

## Prototype grammar

The Rust evaluator currently supports `x` and `y` as independent variables,
numeric constants, `pi`, `tau`, `e`,
parentheses, implicit multiplication, `+`, `-`, `*`, `/`, powers, and the
functions `sin`, `cos`, `tan`, `sec`, `csc`, `cot`, `asin`/`arcsin`,
`acos`/`arccos`, `atan`/`arctan`, `sinh`, `cosh`, `tanh`, `asinh`, `acosh`,
`atanh`, `exp`, `ln`, `log`/`log10`, `log2`, `sqrt`, `abs`, `floor`, `ceil`,
`round`, `trunc`, and `sign`. Trigonometric functions use radians by default; in DSL
mode, `%settings degreeMode=true` switches direct and inverse trigonometric
functions to degrees. MathLive fractions, square roots, and named functions
are parsed from their LaTeX form. Both `x=cos y` and `cos y` plot a vertical
function of `y`; `y=cos x` and `cos x` plot a horizontal function of `x`.
Free variables in MathLive expressions create sliders, so `y=a\sin(x)` and
`y=a\sin(fx)` expose `a` and `f` as adjustable parameters. They start at `1`
with a `-10` to `10` range and `0.1` step; edit these bounds and step under the
slider. Use **Play** to loop a slider continuously and choose a playback speed
from `0.5×` to `4×`. DSL sliders take their bounds and step from the
`slider=(min,max[,step])` attribute.

The evaluator also supports bounded list literals (`[1,2,3]`), inclusive
`range(start,end[,step])`, one-based indexing (`list[2]` or `nth(list,2)`),
and `sum`, `product`, `mean`, `median`, population `stdev`, and `count`
reducers. Reducers accept lists and ranges; list construction and ranges are
capped at 4,096 values. The unambiguous dot-call forms include
`[1,2,3].mean()`. Regression helpers `slope(xs,ys)`, `intercept(xs,ys)`, and
`r2(xs,ys)` require equal-length lists with at least two finite pairs.

`normalpdf/cdf(x,mean,sd)`, `binomialpdf/cdf(k,n,p)`, and
`uniformpdf/cdf(x,lower,upper)` provide common distribution calculations;
binomial trials are capped at 1,024. `percentof(20,50)` returns 10, and a
postfix `%` converts a value to its fractional form. Trigonometric inputs can
carry an explicit LaTeX degree suffix such as `30^{\circ}` regardless of the
selected DSL degree mode. `random(seed)` and `normalrandom(seed)` are
deterministic for a given finite seed, so a saved expression reproduces its
values.

In 2D MathLive mode, `Ans` samples the preceding visible expression row at
matching sample positions and can be used to build a dependent curve. The
preceding row must be a valid visible curve using the same independent axis;
hidden rows do not replace it. `Ans` is not a slider and is not supported in 3D
or DSL rows. Derivative notation remains unsupported; the calculator does not
silently substitute a numerical approximation for symbolic differentiation.

## Desmos DSL prototype

Select **DSL** in the expression panel to compile a DSL block through Rust
WASM. The complete 2D syntax and native-renderer support status are tracked in
[DSL_SUPPORT.md](./DSL_SUPPORT.md). The calculator preserves the existing
`@id [attributes]: LaTeX` syntax and renders explicit functions and fixed
points. Supported styling includes named colors and hexadecimal `#rrggbb`
colors, visibility, line and point styles, opacity, labels, and point sizes.
The local CodeMirror editor loads when DSL mode opens and provides line
numbers, syntax highlighting, completions, and compiler diagnostics with
line-specific guidance. Use **Syntax help and examples** to insert a starter
construct at the editor cursor. Entering DSL mode converts the current
MathLive expressions instead of replacing them with a demo. Switching back
converts supported curves, styles, sliders, bounds, and themes. DSL-only
directives and imported data are not discarded: unsupported DSL content stays
in the preserved source, and imported tables remain available in Expressions
mode. If MathLive expressions change before switching back, the previous DSL
draft is retained as comments and conversion limitations are reported.
Focusing the trailing blank MathLive field adds another row; drag rows or use
the Up/Down keys on their order controls to rearrange them.
For example:

```text
%view x=(-8,8) y=(-4,10)
@curve [color=#14748a]: y=sin(x)
@parabola [color=#c45a3d]: y=x^2
@vertical [color=purple]: x=cos y
@circle [parametricDomain=(0,2\pi), color=#4d7f58]: \left(3+\cos(t),3+\sin(t)\right)
@rose [polarDomain=(0,2\pi), color=#8a63aa]: r=2\cos(3\theta)
@vertex [color=green, pointStyle=diamond, pointSize=10, showLabel]: V=(0,0)
@vector [vector, color=#14748a, showLabel]: \left(2,1\right)
@rotated [vector, matrix=(0,-1,1,0), color=#c45a3d, showLabel]: \left(2,1\right)
@complex [complex, color=#8a63aa, showLabel, label="2+i"]: \left(2,1\right)
%note values: Error bars show symmetric measurement uncertainty.
%table samples
  col latex=x_1 values=(-2,-1,0,1,2) xError=(0.1,0.1,0.1,0.1,0.1) points lines
  col latex=y_1 values=(4,1,0,1,4) yError=(0.2,0.2,0.3,0.2,0.2) color=#8a63aa
```

The compiler returns structured, line-numbered diagnostics and a graph
document. Curves support explicit single-variable functions, parametric
coordinate pairs over a `t` domain, and polar radius expressions over a
`\theta` domain. Points must have constant coordinates. DSL definitions such as
`@a [slider=(0,5,0.1)]: a=1` create shared variables and a slider; dependent
definitions and curves are recomputed as the slider changes. Numeric table
columns with matching x/y labels are shown in the DSL panel and plotted, and
plain-text notes are displayed there. Dependent or draggable points and other unimplemented features are reported
rather than silently discarded. Native-only `[vector]` and `[complex]` rows
render coordinate pairs as origin-based arrows. The `matrix=(a,b,c,d)`
attribute applies `[[a,b],[c,d]]` to that vector and displays the input as a
faint dashed arrow alongside the transformed result. A complex pair `(a,b)`
represents `a+bi`. These extensions are specific to this calculator and are
not part of the production Desmos DSL. The
production TypeScript compiler and Desmos reader have not been replaced.

The current native plotting slice has no implicit curves or inequalities.
Sampling is bounded and runs in a worker; native DSL support for those
features is tracked in [DSL_SUPPORT.md](./DSL_SUPPORT.md). 2D drawing uses a
high-DPI canvas, while 3D surfaces and curves use the separate Three.js
renderer. Neither renderer calls the Desmos API.

## Graph specifications

Use **Save JSON** and **Load JSON** to preserve or restore a graph. Version 1
stores MathLive expressions and their styles/annotations, DSL source and slider
values, figure layout and axes, viewport and 3D camera state, and bounded
imported CSV/NumPy table data with its column mapping and plot settings.
Imported table values are embedded in the file, so a saved graph does not
depend on the original data file. Specifications are validated on load and
limited to 10 MB; imported tables remain capped at 100,000 rows and 1,000,000
cells. Files from unsupported versions or with invalid values are rejected.

## Embedding the calculator

The package exposes two integration paths.

`notebooks-graphing-calculator/embed` mounts the calculator directly in a
host page and returns a controller:

```js
import { mountCalculator } from "notebooks-graphing-calculator/embed";

const controller = mountCalculator(container, {
  source: "y = sin(x)",       // or expressions: [{ latex: "y = sin(x)" }]
  mode: "2d",                 // "2d" or "3d"
  theme: "night",             // "paper", "night", or "monochrome"
  interfaceTheme: "dark",     // "light" or "dark"
});

const spec = controller.getGraphSpec();      // Graph Spec v1
controller.applyGraphSpec(spec);             // restore a saved graph
const stop = controller.onGraphChange((next) => save(next));
controller.destroy();
```

The standalone app also answers a parent page over `postMessage`. The protocol
lives in `notebooks-graphing-calculator/embed-api` and is versioned:

| Request | Payload | Effect |
| --- | --- | --- |
| `set-mode` | `{ mode: "2d" \| "3d" }` | Switch between 2D and 3D |
| `set-expressions` | `{ expressions: [{ latex, color?, visible?, lineWidth?, lineStyle? }] }` | Replace the expression rows |
| `set-dsl` | `{ source }` | Replace the DSL document |
| `set-theme` | `{ theme: "paper" \| "night" \| "monochrome" }` | Change the figure palette |
| `set-interface-theme` | `{ dark: boolean }` | Change the interface appearance |
| `get-graph-spec` | – | Return the current Graph Spec v1 |
| `apply-graph-spec` | `{ spec }` | Restore a Graph Spec v1 |

Every request carries `{ source: "notebooks-calculator", version, id, type,
payload }` and is answered with `{ ok, result?, error? }`. The calculator emits
`ready` when it starts and `graph-changed` whenever the graph changes; both
events are sent to the host window, which is the parent frame for an
iframe-hosted calculator.

A host should attach its message listener before it appends the iframe. If the
listener is attached later, the first request still receives a `ready` event in
reply, so a host can treat that as its handshake. Requests sent before the
calculator has finished starting are dropped, so a host should repeat a request
until it is answered.

Hosts that render inside a dark document can pass a figure theme together with
`interfaceTheme: "dark"`. The figure keeps the requested palette while the rest
of the interface stays dark.

### NoteBooks-Local

NoteBooks-Local mounts the calculator for every `desmos` and `desmos3d` fence
and adds a small action row under each graph:

- **Save spec** downloads the live Graph Spec as `graph-spec.json`.
- **Load spec** applies a Graph Spec that was edited elsewhere, which is how a
  graph edited in the standalone calculator is carried back into the note.
- **Reset** restores the graph to the note's own source.

The live state of each graph is also kept in `localStorage` under
`notebooks-local:graph-spec:v1:<note path>:<mode>:<source hash>`, so an
adjusted graph survives re-rendering the note. The note's Markdown is never
rewritten; the fenced source stays the source of truth.

A fence may request a figure theme with `theme=paper|night|monochrome`:

````markdown
```desmos theme=paper height=480
y = sin(x)
```
````

## Figure export

The 2D toolbar can arrange expressions in one, two, or four panels and export
the current figure as SVG or PDF. Use each expression's **Panel** selector to
choose where it appears. Panels share the current view and selected X/Y axis
scales, so pan, zoom, and reset stay synchronized. Linear, base-10 logarithmic,
and symmetric-logarithmic scales are available; log axes require positive
values and reset to a positive range. DSL mode retains its single-panel
behavior.

Choose the **Paper**, **Night**, or **Monochrome** theme for the graph field,
grid, axes, and labels. The same theme is carried into SVG/PDF output. DSL
graphs can set `%settings theme=paper|night|monochrome`.
The interface appearance control in the top bar is separate: it follows the
operating-system preference until changed, then saves that choice locally.
In dark interface mode, the graph and its SVG/PDF/GIF output automatically use
the Night background and lighten expression, data, and colormap colors while
preserving their hue. Stored source colors and the selected figure theme remain
unchanged and return when the interface is switched back to light mode.
Use the **Grid** and **Axes** checkboxes to hide or restore the grid and
origin-axis lines in both the live graph and vector exports. **Frame** toggles
the plot border; **Tick direction** places ticks inside or outside the frame.
The **Legend** toggle shows visible expression and imported-series names.
Save a figure-style preset to keep the current theme and axis appearance in
this browser; presets can be applied or cleared from the same controls.

Open an expression's color control to adjust its line color, visibility,
solid/dashed/dotted pattern, and width. These appearance settings apply to the
live graph and vector export.

The same control adds a 2D annotation to an expression's visible curve or
point. Set its text, optional arrow, and horizontal/vertical screen offset
(bounded to ±200 px); the annotation follows its data anchor as the view
changes and is retained in SVG/PDF export. Annotation editing is disabled in
3D and DSL modes.

Both exports are vector-based and use the physical page dimensions set in the
**Size** controls (40–1000 mm per side; defaults to 180 × 110 mm). SVG records
these dimensions in millimeters and PDF converts them to points. DPI does not
change vector dimensions or text size; it will apply only if rasterized content
is introduced later. The versioned figure model in `src/figure.ts` represents
the dimensions, panels, and their axis ranges/scales.

Use **Play** beside a slider for live looping, or **Animate** in the expression
panel to export a slider sweep as a GIF. Choose a slider, frame count (2–60),
and frame delay (20–1000 ms); the export uses the slider's configured range and
restores its previous value when finished. Graph specifications preserve
expression slider bounds and step along with their current values.
GIF frames are captured from the live 2D plot at up to 960 × 720 pixels and
the output is capped at 20 MB. GIF encoding is local and uses the MIT-licensed
`gifenc` package. Animation export is disabled in 3D mode.

Table data can include symmetric measurement uncertainty with `xError` and
`yError` tuples on their matching table columns. Each error tuple must have one
non-negative value per sample. Error bars appear in the live graph, 3D plane
plots, and SVG/PDF exports; 3D bars are rendered without end caps.

Set `plotType=step` on either paired column to draw a step series; use
`stepWhere=pre`, `post`, or `mid` to choose where transitions occur (default
`pre`). Set `plotType=stem` to draw each sample from the zero baseline with its
marker. On logarithmic axes, stems use a positive baseline (the visible lower
bound in 2D and 1 in 3D).

## Local data import

Use **Import data** to load CSV files or numeric NumPy `.npy` arrays in the
browser. Files are limited to 10 MB, CSV input to 100,000 rows and 128 columns,
and NumPy arrays to 1,000,000 cells. CSV requires unique headers; numeric
columns are offered for X/Y mapping, blank cells become gaps, and text columns
are available as category labels. NumPy input accepts one- or two-dimensional arrays,
32/64-bit floats and integers up to 32 bits; object arrays, Fortran order, and
other dtypes are rejected. Imported values stay local. Choose marker
visibility, shape, and size for imported series. For large data sets, markers
are omitted above 10,000 samples while the line remains plotted. The
**Color by** control maps marker color to X or Y using Viridis, Plasma, or
Cividis; the optional colorbar is included in SVG/PDF output. This colors
markers only, leaving the series line color unchanged.

The imported-data **Plot** menu offers single-series, grouped, and stacked
bars; pie and donut charts; fill-between regions; histograms; Tukey box plots;
Gaussian-kernel violin plots; hexbin density; error bands; confidence
ellipses; heatmaps; pcolormesh; triangulated contours; and spectrograms. Bars
use distinct numeric X
positions, can use text-column categories as labels, extend from zero, and
require linear axes. Grouped and stacked bars compare two Y columns; missing Y
values are treated as zero and missing X positions are skipped. Pie and donut
charts use non-negative Y values, support 2–32 slices, and label slices from a
text column or their X values. Fill-between uses two Y columns at strictly
increasing X positions; missing samples create gaps, and crossings are split
so the filled polygons do not self-intersect. Histograms ignore X and bin Y
values automatically (Sturges' rule, capped at 80 shared bins). Histogram
controls support non-negative weights, an optional comparison Y2 column,
cumulative counts, and per-series density normalization; missing weights skip
that row, while negative or all-zero weights are rejected. Box and violin plots
use the median X value as their category position; hexbin color encodes X/Y
point count and can show a colorbar. Chart descriptions and validation errors
are announced through the imported-data status region. Statistical plots are
limited to 100,000 samples and are available in 2D only.

An **Error band** uses Y2 as a non-negative symmetric half-width and shades
`Y ± Y2` across distinct X positions. A **Confidence ellipse** draws an
estimated bivariate-normal coverage contour at 90%, 95%, or 99%; it requires
variation in both X and Y. The data panel also reports bounded descriptive
statistics and Pearson correlation for paired plots where the axes represent
the original X/Y measurements. These summaries are descriptive, not an
inferential test.

For gridded measurements, **Filled contours** maps a selected Z column onto
X/Y with eight color bands; **Vector arrows** and **Streamlines** use selected
U/V columns. These plots require a complete rectilinear grid with each X/Y
coordinate exactly once and 2–24 distinct values per axis (at most 576
samples). Missing cells, duplicate coordinates, and non-linear axes are
rejected with an explanation. **Heatmap** treats each Z value as centered on
its X/Y sample and infers cell edges from neighboring coordinates;
**Pcolormesh** treats X/Y samples as vertices and colors each quadrilateral by
the mean of its four Z corners. **Triangulated contours** accept up to 1,000
scattered, distinct, non-collinear X/Y/Z samples and interpolate within a
Delaunay triangulation; they do not extrapolate beyond its convex hull. These
scalar fields share the selected perceptually uniform colormap and optional
colorbar and remain vector geometry in SVG/PDF output.

**Spectrogram** computes a Hann-window short-time Fourier transform locally.
Its time column must contain 192–8,192 strictly increasing, evenly spaced
samples; the fixed 128-sample window advances by 64 samples, and color encodes
single-sided magnitude in decibels. Structured image and vector fields are
limited to 24 positions per axis; spectrogram output is limited to 20,000
cells. Scalar-field, vector, and spectrogram plots require linear axes and are
2D-only. Streamlines use bounded integration, and vector arrows are scaled to
the grid spacing.

The same menu includes coordinate plots: **Polar** treats X as an angle in
radians and Y as a non-negative radius, draws data on a circular polar grid,
and labels angular spokes in degrees. Its linear axes preserve equal scale, so
the grid remains circular while resizing or exporting. **Ternary** uses three
distinct non-negative columns (X=A, Y=B, C=third column), normalizes each row
to an equilateral triangle, and draws a reference grid. Rows with missing
values are skipped and reported; invalid negative or zero-sum ternary samples
are rejected. Ternary and polar views use fixed linear axes.

PDF conversion uses `svg2pdf.js` and jsPDF locally in the browser. Text is
exported as text using PDF's standard Helvetica family, not embedded fonts;
expression labels are plain text rather than LaTeX-rendered math. Export is
currently disabled in 3D mode. Independent panel navigation, inset/twin axes,
custom tick formatting, font embedding, and 3D export remain future work.

EPS export is intentionally deferred: the current figure output does not
provide embedded fonts or LaTeX-rendered labels, so a PostScript conversion
would not meet the intended publication-fidelity requirement. MP4 export is
also deferred: browser video encoders depend on WebCodecs and codec support
that varies by browser/device, while the evaluated browser toolkit is a
substantial MPL-2.0 dependency. GIF is the supported animation format for now.

## v2 Feature Matrix

| Feature | Graph 2D | Graph 3D | Scientific | Data import | DSL Editor | Figure |
| --- | --- | --- | --- | --- | --- | --- |
| MathLive expressions (`y = sin(x)`) | ✓ | ✓ | — | — | — | — |
| Rust/WASM DSL compiler (`@id: math`) | — | — | — | — | ✓ | — |
| Native 3D surfaces & curves (Three.js) | — | ✓ | — | — | — | — |
| CSV / NumPy data import | ✓ | ✓\* | — | ✓ | — | — |
| Statistical, field & vector plots | ✓ | — | — | — | ✓ | — |
| Multi-panel figures (1, 2, 4 panels) | ✓ | — | — | — | — | ✓ |
| SVG / PDF vector export | ✓ | — | — | — | — | — |
| Slider playback & GIF animation | ✓ | — | — | — | ✓ | — |
| Scientific keypad, constants & history | — | — | ✓ | — | — | — |
| Light / dark interface (saved preference) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

\* 3D import is limited to XY / XZ / YZ plane plots.

## Migrating from Desmos

This calculator is local-first: it does not call the Desmos API and does not send graph data to a server. Expression syntax overlaps with Desmos, but a few concepts map differently:

| Desmos | This calculator |
| --- | --- |
| Free variables auto-become sliders | Free variables in MathLive expressions create sliders; in DSL use `@a [slider=(min,max,step)]: a=1` |
| `0 <= t <= 1` parametric domain | `parametricDomain=(0,2\pi)` attribute or `%view` bounds |
| Polar `r = f(\theta)` domain | `polarDomain=(0,2\pi)` attribute |
| Table UI columns | Import CSV/NumPy, or `%table` blocks in DSL |
| Implicit curves & inequalities | Not supported (native 2D plotting slice) |
| Derivative notation | Not supported; no silent numerical substitution |
| `polyfit` / `corrcoef` UI | `slope(xs,ys)`, `intercept(xs,ys)`, `r2(xs,ys)` reducers |
| `export image` | SVG / PDF export from the 2D toolbar; GIF animation from sliders |
| Desmos account / cloud sync | None — save as Graph Spec JSON or use localStorage |

### Expression entry
Enter a MathLive expression such as `y = sin(x)` in a row and press Enter. Free variables (`a`, `f`, …) become adjustable sliders starting at `[-10, 10]` with a `0.1` step. In DSL mode, open the DSL editor and compile a block such as:

```
%view x=(-8,8) y=(-4,10)
@curve [color=#14748a]: y=sin(x)
@a [slider=(-5,5,0.1)]: a=1
@curve: y=a\sin(x)
```

### Graph spec
Save and restore graphs with **Save JSON** / **Load JSON** (Graph Spec v1). A saved spec bundles expressions, DSL source, slider values, figure layout, viewport, 3D camera state, and imported table data — it does not depend on the original data file. The supported DSL subset and native-only extensions are documented in [DSL_SUPPORT.md](./DSL_SUPPORT.md).

### What's intentionally not ported
Implicit curves, inequalities, derivative notation, regression wizards, activities, classroom mode, and Desmos account features are out of scope.

## Checks

```sh
pnpm test
pnpm run test:rust
pnpm run typecheck
pnpm run build
```

`pnpm run build` builds the WebAssembly engine, runs the TypeScript compiler,
and creates the production bundle. The focused frontend tests and Rust engine
tests can also be run separately with the commands above.
