# Desmos 2D DSL support

This is the feature inventory and implementation tracker for the standalone
calculator's `desmos` input. The calculator is a native 2D renderer: it does
not load or call the Desmos API.

The DSL language reference is `NoteBooks-Developers/src/desmos-dsl/DESMOS-2D.md`.
The reference TypeScript compiler is
`NoteBooks-Framework/src/lib/desmos-2d.ts`; neither is changed by this
prototype. This matrix separates syntax accepted by that compiler from
features that the Rust/WASM compiler and canvas actually implement.

## Status key

- **Rendered** — parsed, evaluated, and visibly applied by this calculator.
- **Parsed only** — the Rust DSL compiler can produce the DSL graph state, but
  the native renderer does not yet implement the behavior.
- **Rejected** — the syntax is explicitly unsupported by the 2D DSL compiler.
- **Not implemented** — documented as reserved, planned, or deferred.
- **Out of scope** — belongs to the separate `desmos3d` language or needs
  functionality not yet present in the 2D renderer.

Unsupported native features must continue to produce diagnostics; they must
not be silently ignored or displayed as if they worked.

## DSL authoring UI (outside the compiler)

The calculator loads its local CodeMirror editor only when DSL mode is opened.
The editor provides line numbers, DSL syntax highlighting, completions for
directives and attributes, insertable syntax examples, and inline compiler
diagnostics. Diagnostic actions retain the compiler's symbolic code and
source location and include a categorized explanation; the browser/WASM
compiler does not expose operating-system process exit codes.

Switching from MathLive to DSL converts the current expressions rather than
seeding a separate example. Switching back converts the supported curve,
style, slider, bounds, and theme subset. DSL-only content and imported tables
are not translated into MathLive rows; the original DSL draft remains
recoverable and the UI reports conversion limitations. When MathLive content
changes after a DSL conversion, the previous DSL draft is retained as comments
in the regenerated source. Expression rows can be added from the trailing
blank field and reordered with drag-and-drop or keyboard arrow controls.
These editor and conversion behaviors belong to the standalone calculator;
they do not change either the production DSL compiler or the syntax accepted
by the native compiler.

## Scientific figure export (outside the DSL)

The MathLive editor can arrange expressions in one, two, or four panels and
assign each expression to a panel. Panels share the current viewport and the
selected X/Y scales: linear, base-10 logarithmic, or symmetric-logarithmic.
Pan, zoom, and reset therefore apply to all panels together. Logarithmic views
require positive coordinates and use positive reset bounds. The toolbar also
exports this figure as vector SVG or PDF with configurable 40–1000 mm page
dimensions (default 180 × 110 mm). DPI does not affect vector geometry or text.
PDF text uses the standard Helvetica family and is not embedded. Labels remain
plain text, not LaTeX typesetting. Export is disabled in 3D mode, and DSL mode
remains single-panel. These controls are calculator features, not new syntax
accepted by the production or native Desmos DSL.

MathLive free-variable sliders default to bounds `-10` to `10` and step `0.1`;
their lower bound, upper bound, and step can be edited in the expression
controls. Each slider has a live **Play/Pause** action and playback speed
choices from `0.5×` to `4×`; playback advances by the configured step and
loops to the lower bound. DSL slider bounds and step remain defined by
`slider=(min,max[,step])` in source, and their controls can also play live.
The standalone versioned graph specification preserves expression slider
bounds, step, and values.

The **Animate** control also exports a slider sweep as a local GIF, using 2–60
frames, 20–1000 ms per frame, a maximum frame size of 960 × 720 pixels, and a
20 MB output cap. The selected slider returns to its previous value after
export. GIF export is disabled in 3D mode and is not DSL syntax or a production
compiler feature. EPS remains deferred because the current export does not
embed fonts or typeset labels as LaTeX. MP4 remains deferred because WebCodecs
codec support varies across browsers and devices; the evaluated browser
toolkit would also add a substantial MPL-2.0 dependency.

The standalone calculator's **Save JSON** and **Load JSON** controls use a
separate versioned graph-spec format. It can preserve MathLive rows, DSL source
and slider values, styling, panels, viewports, 3D camera state, and bounded
imported tables. This persistence format is calculator-only; it does not add
JSON directives or data syntax to either DSL.

## Figure presentation (Phase 5)

The calculator now supports publication-quality figure controls for 2D output,
maintaining parity across the Canvas renderer and SVG/PDF vector export.

### Custom tick positions and formatters

- **Major tick positions**: User-defined numeric positions for X and Y axes via
  `xAxisTickPositions` and `yAxisTickPositions` (%settings). Values are
  comma-separated numbers; positions outside the current viewport are ignored.
- **Tick formatters**: Three modes per axis (`auto`, `scientific`, `fixed`)
  via `xAxisTickFormatter` and `yAxisTickFormatter`. `auto` uses the native
  scale-aware formatter. `scientific` forces exponential notation. `fixed`
  uses fixed-point notation with precision controlled by
  `xAxisTickPrecision` / `yAxisTickPrecision` (0–10 decimal places).
- **Minor ticks**: Optional minor ticks enabled per axis via
  `xAxisMinorTicks` / `yAxisMinorTicks` with configurable interval count
  (`xAxisMinorTickCount` / `yAxisMinorTickCount`, 1–10 subdivisions per
  major interval). Minor ticks render at half the major tick length and use
  the current tick direction (inside/outside).

These settings apply in MathLive mode via the Axis tab of the Figure panel and
in DSL mode via the `%settings` keys above. They are preserved in the graph
spec and style presets.

### Configurable spines

All four spines (top, bottom, left, right) can be shown or hidden independently
via `spineTop`, `spineBottom`, `spineLeft`, `spineRight` (%settings keys).
Spines render at the axis line positions in both Canvas and SVG/PDF output.
The plot frame (`showFrame` in MathLive) is equivalent to showing all four
spines; individual spine controls allow finer publication layouts such as
floating axes or single-sided frames.

### Colorbar normalization

For plots with colorbars (heatmaps, pcolormesh, filled contours, hexbin,
spectrograms, quiver/stream), the colorbar now supports four normalization
types via `colorbarNormalization`:

- `linear` (default) — uniform mapping
- `log` — base-10 logarithmic mapping; requires positive data
- `symlog` — symmetric logarithmic; linear near zero, logarithmic beyond
  a threshold
- `power` — power-law mapping with configurable `colorbarGamma` (default 1.0)

The `colorbarExtend` setting (`neither`, `both`, `min`, `max`) controls
whether out-of-range values show triangular extensions on the colorbar.

All colorbar normalization modes render identically in Canvas and SVG/PDF
export.

### Canvas/SVG/PDF parity

All figure presentation features (custom ticks, minor ticks, spines,
colorbar normalization) produce visually identical output in:
- The live Canvas 2D renderer
- Vector SVG export
- Vector PDF export

This ensures publication figures match the interactive preview exactly.

Local CSV and NumPy `.npy` files can also be imported in MathLive mode and
mapped to numeric X/Y columns. Files are capped at 10 MB, CSV at 100,000 rows
and 128 columns, and NumPy at 1,000,000 cells. Blank CSV cells become gaps;
nonnumeric CSV columns are retained for chart category labels. NumPy accepts one- and
two-dimensional numeric arrays with supported 32/64-bit float or up-to-32-bit
integer dtypes. Imported data is local to the browser and is not yet a DSL
construct. In MathLive mode, imported X/Y values can also be drawn as
single-series bars; each X position must be distinct and both axes must be
linear. Grouped and stacked bars compare two selected Y columns and can label
categories from a retained text column. Pie/donut charts use non-negative Y
values for 2–32 labeled slices. Fill-between plots shade the region between two
Y columns at strictly increasing X positions, split crossings, and leave gaps
at missing samples. These plot families require linear axes, are limited to
100,000 rows, and are not DSL constructs. Imported Y values can also be
summarized as automatic-bin histograms, Tukey box plots, or Gaussian-kernel
violin plots. Histograms support shared bins across two Y columns, optional
non-negative weights, cumulative counts, and per-series density normalization;
missing weight rows are skipped, while negative or zero-total weights are
rejected. Paired X/Y data also supports bounded hexbin density with a count colorbar.
Error bands use Y2 as a non-negative symmetric half-width. Confidence ellipses
show estimated bivariate-normal coverage at 90%, 95%, or 99% and require
nonzero variation in both coordinates. The imported-data panel reports
descriptive summaries and Pearson correlation for applicable paired plots;
these are summaries, not inferential tests.
These are 2D-only UI features, limited to 100,000 source samples; they are not
accepted by the native or production DSL. Imported pairs can also be
interpreted as polar angle/radius values (radians, non-negative radius) and
drawn on a circular polar grid with degree-labeled spokes. Polar views preserve
equal X/Y scale and require linear axes. Three distinct non-negative columns
can instead be normalized into a ternary triangle. These coordinate plots are
local MathLive-mode features, not DSL syntax.

Structured imported grids support filled contours, heatmaps, pcolormesh, and
quiver/stream plots. Each requires a complete rectilinear grid with every X/Y
pair exactly once and 2–24 unique positions per axis (at most 576 samples);
missing or duplicate cells are rejected. Heatmap values are centered on their
coordinates with edges inferred from neighboring positions. Pcolormesh values
are placed at grid vertices and each cell uses the mean of its four corner
values. Filled contours use eight piecewise-linear bands. Triangulated contours
accept up to 1,000 scattered, distinct, non-collinear X/Y/Z samples and
interpolate over a Delaunay triangulation without extrapolating beyond its
convex hull.

Spectrograms compute a local Hann-window short-time Fourier transform from
192–8,192 strictly increasing, evenly spaced time/signal samples. They use a
fixed 128-sample window, a 64-sample hop, single-sided magnitude in decibels,
and at most 20,000 output cells. Scalar fields, vector fields, and
spectrograms support the selected color maps and optional colorbars; all these
plots require linear axes, are limited to 2D, and are not DSL constructs.
Quiver arrows are scaled to grid spacing; streamlines use bounded integration
and seed counts.

## Native 3D mode

The standalone calculator now has a separate Three.js renderer, selected with
the **3D** control. This is a native extension of the calculator DSL, not an
implementation of the production `desmos3d` compiler or Desmos API:

```text
@bowl [xDomain=(-5,5), yDomain=(-5,5), color=#14748a]: z=(x^2+y^2)/10
@trace [plane=xz, color=#c45a3d]: y=sin(x)
```

In 3D mode, `z=f(x,y)` creates a bounded surface. `xDomain`, `yDomain`, and
optional `zDomain` use finite numeric `(min,max)` pairs; absent x/y domains use
the current graph view. `zDomain` clips sampled surface values. A 2D curve,
parametric path, point, vector, complex number, or table can set
`plane=xy|xz|yz`; otherwise it uses the toolbar's selected plane. The X, Y,
and Z toolbar controls independently enable base-10 logarithmic axes, which
require positive domain minima and omit non-positive plotted coordinates.
Surface sampling is capped at 128×128 points. Implicit surfaces and
inequality volumes are not supported.

The native DSL also accepts 3D geometry directives that are not part of the
production `desmos3d` language:

```text
%point3 peak at=(1,2,3) [color=#14748a, showLabel]
%vector force dir=(1,0,2) [color=#c45a3d]
%vector shifted at=(1,2,0) dir=(0,1,2)
%vector segment from=(-1,0,0) to=(1,2,3)
%view z=(-2,8)
```

`%point3` requires one `at=(x,y,z)` tuple. `%vector` accepts exactly one of
`dir=(dx,dy,dz)`, `at=(x,y,z) dir=(dx,dy,dz)`, or
`from=(x,y,z) to=(x,y,z)`. Coordinate expressions may use shared scalar
definitions and sliders, but must be finite and independent of graph `x` and
`y`. In 3D mode, `%view` may specify any subset of `x`, `y`, and `z` ranges;
omitted axes retain the current view. Each provided range must have finite
increasing bounds. The native renderer plots points and vector arrows directly
in 3D and does not route these constructs through the Desmos API.

## Document syntax

| Syntax | Meaning | 2D compiler | Native calculator |
|---|---|---|---|
| `@id` | Id matching `[A-Za-z0-9_]+`; numeric-looking ids are strings, `auto_` is reserved, duplicates are errors | Parsed and validated | Same |
| `@id [key=value]: LaTeX` | Expression with metadata | Parsed | **Rendered** for supported explicit or implicit graphs and rendered attributes below |
| `@id:` followed by the next non-empty body line | Multiline expression body | Parsed | Same expression limits as above |
| `LaTeX` without a header | Expression with generated `auto_N` id | Parsed | **Rendered** for supported explicit or implicit graphs |
| `// comment` | Whole-line comment | Parsed | Parsed |
| whitespace followed by `// comment` | Trailing comment, outside quoted values | Parsed | Parsed |
| Quoted values and nested `(...)`, `{...}` in attributes/directives | Keep separators inside values | Parsed | Parsed |
| `[flag]`, `[flag=true]`, `[flag=false]` | Boolean attribute | Parsed | Only listed rendered attributes are applied |
| `[use=name]` | Expand a previously declared preset | Parsed | Expanded; each result still needs native support |
| Duplicate/reserved ids, unknown keys, invalid ranges/enums | Compile diagnostics | Validated | Same diagnostics |

LaTeX is preserved verbatim by the DSL compiler. The native evaluator supports
one-variable explicit functions of `x` or `y`: `y=f(x)` and plain `f(x)` draw
horizontal curves; `x=f(y)` and plain `f(y)` draw vertical curves. Equations
involving both variables, such as `x^2+y^2=1`, are sampled as implicit contour
paths within the current viewport using marching squares. In 3D mode, these
remain planar paths on the selected graph plane; they are not implicit
surfaces. With `parametricDomain`, a coordinate pair in `t` is sampled as a
path; with `polarDomain`, a radius expression `r=f(\theta)` is converted to
Cartesian points. Constants default to `y=f(x)`, while expressions involving
both `x` and `y` that are not equations remain unsupported. Supported terms
include `x`, `y`, `pi`, `tau`, `e`, parentheses, implicit multiplication,
unary `+`/`-`, `+ - * / ^`, and the following functions:

`sin`, `cos`, `tan`, `sec`, `csc`, `cot`, `asin`/`arcsin`, `acos`/`arccos`,
`atan`/`arctan`, `sinh`, `cosh`, `tanh`, `asinh`, `acosh`, `atanh`, `exp`,
`ln`, `log`/`log10`, `log2`, `sqrt`, `abs`, `floor`, `ceil`, `round`, `trunc`,
and `sign`.

Trigonometric functions use radians unless `%settings degreeMode=true` is set.
Fractions, roots, and named functions in MathLive LaTeX form are supported
where they lower to this evaluator grammar. Parametric and polar expressions
can also depend on shared DSL definitions; `t` and `\theta` are reserved for
their respective curve parameters. DSL graphs can define shared scalar
variables (`a=1`) and slider variables (`a=1` with `slider=(min,max[,step])`);
definitions may depend on earlier or later definitions, and dependent curves
are resampled when a slider changes. Fixed points with constant coordinates,
such as `P=(1,\frac{3}{2})`, and points depending on shared scalar definitions
or sliders are rendered. Shared scalar definitions may call previously
defined named functions. Points depending on graph coordinates and lists are
not native-renderable yet; passing those lines through the general DSL
compiler does not make them supported graphs.

The evaluator supports bounded list literals (`[1,2,3]`), inclusive
`range(start,end[,step])`, one-based indexing, and `nth(list,index)`. The
`sum`, `product`, `mean`, `median`, population `stdev`, and `count` reducers
accept lists and ranges; list/range results are capped at 4,096 values. List
values can be used as reducer inputs but are not renderable point coordinates.
Selected scalar helpers also work in supported expressions:
`percentof(part,whole)`, `slope(xs,ys)`, `intercept(xs,ys)`, and `r2(xs,ys)`.
The common `normalpdf/cdf`, `binomialpdf/cdf`, and `uniformpdf/cdf`
functions are available; binomial trial counts are capped at 1,024.
`random(seed)` and `normalrandom(seed)` are deterministic for the supplied
finite seed. Postfix `%` converts a percentage to a fraction, and explicit
LaTeX degree suffixes such as `30^{\circ}` are honored independently of the
DSL degree-mode setting.

`Ans` is a MathLive-mode feature only: in 2D it samples the preceding visible
curve at matching positions and requires both rows to use the same independent
axis. It is not a DSL variable or a free-variable slider. Symbolic derivative
notation remains unsupported; no numerical derivative approximation is
presented as symbolic differentiation.

The native 2D renderer supports piecewise expressions with comparison
conditions and an optional fallback value. A piecewise expression without a
matching case or fallback evaluates to no plotted value. Inequality regions
support `y` bounded by one comparison or a monotone chain of two comparisons;
their bounds may use shared variables, named functions, and sliders. Curly
domain restrictions may constrain the plotted axis and may include
comparison conditions over the plotted axis (for example `x^2<=a^2`) or
variable-only comparison conditions, such as a slider-controlled visibility
condition. Inequality regions are shaded natively in 2D; 3D inequality
volumes remain unsupported and produce a diagnostic. Bounded summations,
definite integrals, factorials, binomial coefficients, base-2/base-10
logarithms, and powered trigonometric functions are supported by the native
evaluator. `\operatorname{sequence}` expressions are sampled as discrete
points; their integer bounds are limited to 4,096 points. Standalone MathLive
fields also create sliders for free variables,
with a default value of `1` and bounds
from `-10` to `10`; for example, `a\sin(x)` and `a\sin(fx)` expose `a` and `f`.

The calculator also has native-only vector and complex-number extensions, not
part of the production 2D DSL reference. `[vector]` and `[complex]` expressions
take a coordinate pair and draw an arrow from the origin. A complex pair
`(a,b)` represents `a+bi`. Add `matrix=(a,b,c,d)` to apply the row-major matrix
`[[a,b],[c,d]]` to that column vector; the graph shows the source arrow faintly
and dashed, and the transformed arrow in the expression color. Coordinates,
matrix entries, and shared slider variables are evaluated by the Rust engine.
Shared vector definitions may also use coordinate pairs, scalar multiplication
or division, vector addition/subtraction, and `.x`/`.y` component access. These
definitions can depend on other scalar or vector definitions and feed ordinary
curves and their domain restrictions.

## Expression attributes

Aliases: `colour` → `color`, `drag` → `dragMode`, `inv` → `hidden`.
`color=inv` also means hidden. Inline values override `%preset` values.

| Attribute | Accepted values / result | 2D compiler | Native calculator |
|---|---|---|---|
| `color` / `colour` | `red`, `blue`, `green`, `purple`, `orange`, `black`, or `#rrggbb` | Parsed | **Rendered** |
| `hidden` / `inv` | Boolean; hide the expression | Parsed | **Rendered** |
| `lineWidth` | Positive number | Parsed | **Rendered** |
| `lineStyle` | `solid`, `dashed`, `dotted` | Parsed | **Rendered** |
| `lineOpacity` | Number from 0 to 1 | Parsed | **Rendered** |
| `slider=(min,max[,step])` | LaTeX-string slider bounds | Parsed | **Rendered** for numeric scalar definitions; the optional step controls the native range input |
| `drag` / `dragMode` | `none`, `x`, `y`, `xy`, `auto` | Parsed | Parsed only; draggable points not implemented |
| `showLabel` | Boolean; defaults label to expression id | Parsed | **Rendered** for explicit, parametric, and polar curves and fixed points |
| `label` | String | Parsed | **Rendered** as plain canvas text |
| `labelSize` | String | Parsed | **Rendered** for positive numeric values as a text-scale factor; other values produce a warning |
| `labelOrientation` | `default`, `above`, `below`, `left`, `right` | Parsed | **Rendered** for curve and point labels |
| `pointStyle` | `point`, `open`, `cross`, `square`, `plus`, `triangle`, `diamond`, `star` | Parsed | **Rendered** for fixed points |
| `pointSize` | Positive number | Parsed | **Rendered** as point diameter in CSS pixels |
| `pointOpacity` | Number from 0 to 1 | Parsed | **Rendered** for fixed points |
| `vector` | Boolean; coordinate pair becomes an origin-based arrow | Native-only extension | **Rendered** |
| `complex` | Boolean; pair `(a,b)` represents `a+bi` and becomes an origin-based arrow | Native-only extension | **Rendered** |
| `matrix` | Four entries `(a,b,c,d)` for row-major `[[a,b],[c,d]]`; applies to a vector or complex pair | Native-only extension | **Rendered** with source and result arrows |
| `fill` | Boolean | Parsed | Parsed only; inequality regions are defined by comparison syntax |
| `fillOpacity` | Number from 0 to 1 | Parsed | Parsed only; inequality regions use native renderer styling |
| `parametricDomain=(min,max)` | LaTeX-string domain; pair uses parameter `t` | Parsed | **Rendered** as a sampled path |
| `polarDomain=(min,max)` | LaTeX-string angle domain; radius uses `r=f(\theta)` | Parsed | **Rendered** as a sampled path |
| `plane` | `xy`, `xz`, or `yz`; selects the plane for a 2D plot in 3D mode | Parsed | **Rendered** in 3D; warns in 2D |
| `xDomain`, `yDomain` | Finite numeric `(min,max)` bounds for `z=f(x,y)` | Parsed | **Rendered** for 3D surfaces |
| `zDomain` | Finite numeric `(min,max)` clip range for a surface | Parsed | **Rendered** for 3D surfaces |
| `secret` | Boolean | Parsed | Parsed only; no expression-list visibility model |
| `use=name` | Previously declared `%preset` | Parsed | Expanded; individual values must be supported |
| `domain=(min,max)` | Generic domain (not valid in 2D DSL) | **Rejected**; use `parametricDomain` or `polarDomain` | — |
| `folder=name` | Folder reference | **Rejected** by the 2D compiler | — |

Slider bounds and scalar definitions are evaluated by the native Rust engine.
Bounds and initial values must be finite numeric expressions; a slider's
initial value and any override must stay within its bounds. Cycles, undefined
references, duplicate definitions, and slider attributes on non-definitions
are errors rather than silently ignored values.

## Block directives

| Directive | Syntax and purpose | 2D compiler | Native calculator |
|---|---|---|---|
| `%preset` | `%preset name key=value ...`; reusable attributes declared before use; presets cannot use `use` or `folder` | Parsed | Expanded; unsupported values remain warnings |
| `%view` | `%view x=(left,right) y=(bottom,top)` in 2D; in native 3D any subset of x/y/z ranges | Parsed and validated | **Rendered** as the initial viewport |
| `%point3` | `%point3 id at=(x,y,z) [attrs]`; native-only 3D point | Not part of 2D compiler | **Rendered** with scalar definitions and sliders |
| `%vector` | `%vector id dir=(dx,dy,dz)`, `at` + `dir`, or `from` + `to`; native-only 3D vector | Not part of 2D compiler | **Rendered** as a 3D arrow |
| `%options` | Boolean calculator UI flags listed below | Parsed | Keys listed as Applied below are honored by the native calculator UI; the remaining recognised keys are stored on the graph document; unrecognised keys are named in a warning |
| `%settings` | Axis labels/arrows and degree-mode settings listed below | Parsed | **Rendered** for all documented 2D keys |
| `%note` | `%note id: plain text` | Parsed to a text expression | **Rendered** as plain text in the DSL panel |
| `%table` | `%table id`, followed by indented `col key=value ...` rows | Parsed to a table expression | **Rendered** as data and paired numeric x/y series |
| `%folder` | Folder serialization | **Rejected** | — |
| `%const` | Reserved compile-time constant substitution | **Rejected / not implemented** | — |
| `%expect` | Runtime expectation assertions | **Rejected / deferred** | — |
| `%verify` | Runtime verification mode | **Rejected / deferred** | — |
| `%image` | Image insertion | **Out of scope** in the 2D DSL v1 reference | — |

### `%options` keys

Boolean flags. In native mode the recognised keys are parsed and stored on the
graph document; the keys marked **Applied** also change the calculator UI. The
remaining recognised-but-unapplied keys are preserved silently. Keys outside
this list are named in a `W_NATIVE_OPTIONS_UNSUPPORTED` warning.

| Key | Native calculator behaviour |
|---|---|
| `keypad` | **Applied** — hides the calculator keypad when `false` |
| `zoomButtons` | **Applied** — hides the zoom in/out toolbar buttons when `false` |
| `graphpaper` | **Applied** — toggles the background grid |
| `border` | **Applied** — toggles the border drawn around the plot |
| `expressions` | **Applied** — hides the expressions panel when `false` |
| `settingsMenu` | **Applied** — hides the figure settings panel when `false` |
| `lockViewport` | **Applied** — disables pan, wheel/pinch zoom, keyboard pan/zoom, and view reset |
| `pointsOfInterest` | Stored only (no native UI to toggle yet) |
| `singleVariableSolutions` | Stored only (no native UI to toggle yet) |
| `expressionsCollapsed` | Stored only (no native collapsed state yet) |
| `expressionsTopbar`, `images`, `folders`, `administerSecretFolders`, `authorFeatures` | Not supported — named in `W_NATIVE_OPTIONS_UNSUPPORTED` |

### `%settings` keys

| Key | Accepted values | Native calculator |
|---|---|---|
| `xAxisArrowMode`, `yAxisArrowMode` | `none`, `positive`, `both` | **Rendered** as axis arrowheads |
| `xAxisLabel`, `yAxisLabel` | String | **Rendered** beside the positive ends of the axes |
| `degreeMode` | Boolean | **Rendered**; affects direct and inverse trigonometric functions in DSL expressions |
| `theme` | `paper`, `night`, `monochrome` | **Rendered** in 2D canvas and SVG/PDF output |
| `xAxisTickPositions` | Comma-separated numbers | **Rendered**; custom major tick positions for X axis |
| `yAxisTickPositions` | Comma-separated numbers | **Rendered**; custom major tick positions for Y axis |
| `xAxisTickFormatter` | `auto`, `scientific`, `fixed` | **Rendered**; tick label format for X axis |
| `yAxisTickFormatter` | `auto`, `scientific`, `fixed` | **Rendered**; tick label format for Y axis |
| `xAxisTickPrecision` | Integer 0–10 | **Rendered**; decimal places for fixed formatter on X axis |
| `yAxisTickPrecision` | Integer 0–10 | **Rendered**; decimal places for fixed formatter on Y axis |
| `xAxisMinorTicks` | Boolean | **Rendered**; enable minor ticks on X axis |
| `yAxisMinorTicks` | Boolean | **Rendered**; enable minor ticks on Y axis |
| `xAxisMinorTickCount` | Integer 1–10 | **Rendered**; number of minor tick intervals on X axis |
| `yAxisMinorTickCount` | Integer 1–10 | **Rendered**; number of minor tick intervals on Y axis |
| `spineTop`, `spineBottom`, `spineLeft`, `spineRight` | Boolean | **Rendered**; visibility of each spine |
| `colorbarNormalization` | `linear`, `log`, `symlog`, `power` | **Rendered**; colorbar normalization type |
| `colorbarGamma` | Positive number | **Rendered**; gamma for power normalization (default 1) |
| `colorbarExtend` | `neither`, `both`, `min`, `max` | **Rendered**; colorbar extension for out-of-range values |

`showGrid`, `showXAxis`, `showYAxis`, `polarMode`, `xAxisScale`, and
`yAxisScale` are deferred in the 2D reference and are not accepted settings.

### `%table` column keys

`latex`, `values=(...)`, `color`/`colour`, `hidden`, `points`, `lines`,
`lineStyle`, `lineWidth`, `lineOpacity`, `pointStyle`, `pointSize`,
`pointOpacity`, `xError`, `yError`, `plotType`, `stepWhere`, `drag`/`dragMode`.
The deprecated `columnMode` is not accepted. Add `xError=(...)` to an x column
and `yError=(...)` to a y column; each tuple must contain one non-negative
magnitude per paired point. These render symmetric uncertainty bars in 2D and
the selected plotting plane in 3D (without end caps in 3D). `plotType` accepts
`line`, `step`, or `stem` and may be specified on either paired column; paired
values must agree. `stepWhere` accepts `pre`, `post`, or `mid` for step series
and defaults to `pre`. Step plots draw lines by default; `lines=false` disables
them. Stem plots join each sample to zero, or to a positive baseline when the
plotted value axis is logarithmic (the visible lower bound in 2D and 1 in 3D).
The native renderer pairs columns by matching labels (`x`, `y`, `x_1`, `y_1`,
and so on), plots finite numeric values, and supports point/line styling,
visibility, and hexadecimal colors. Paired columns must have the same number
of values and no more than 4,096 rows. Draggable table points remain unsupported
and produce a warning.

## Implementation sequence

Keep each item independently testable. Update the status tables when a feature
is actually rendered; parsing or metadata preservation alone is not completion.

1. **Curve styling** — `lineWidth`, `lineStyle`, and `lineOpacity`. Implemented
   in this increment.
2. **Graph settings and options** — documented axis labels/arrows and
   degree-mode settings are implemented; the calculator UI option keys with a
   native UI counterpart (`keypad`, `zoomButtons`, `graphpaper`, `border`,
   `expressions`, `settingsMenu`, `lockViewport`) are applied by the native
   renderer, and the rest remain stored or warned about.
3. **Points and labels** — fixed point expressions, `pointStyle`, `pointSize`,
   `pointOpacity`, `showLabel`, `label`, `labelSize`, and `labelOrientation`.
   Implemented in this increment; dependent points and draggable points remain
   unsupported.
4. **Definitions and sliders** — shared variables, slider bounds, and
   dependency-aware resampling. Implemented in this increment; named slider
   controls are shown in DSL mode.
5. **Tables and notes** — implemented for paired numeric x/y columns, table
   point/line styling, and plain-text notes. Tables are shown in the DSL panel
   and plotted; previews display up to 100 rows. Hexadecimal `#rrggbb` colors
   are accepted for curves, points, and table columns.
6. **Parametric and polar curves** — sample coordinate pairs over
   `parametricDomain` and `r=f(\theta)` over `polarDomain`, resolve shared
   definitions, and draw the resulting paths. Implemented in this increment.
7. **Vectors, complex numbers, and matrix transforms** — draw origin-based
   vectors and complex pairs; apply row-major 2×2 matrices to vectors and
   display both the source and transformed arrows. Implemented in this
   increment.
8. **Regions and implicit graphs** — implicit equality contours, 2D inequality
   regions, piecewise expressions, and scalar or plotted-axis domain conditions
   are rendered with native sampling.
9. **Sequences, aggregates, and vector definitions** — discrete sequences,
   bounded sums, definite integrals, and shared vector definitions with
   component access are implemented and covered by the stored corpus fixtures.
10. **Remaining DSL semantics** — `secret`, additional settings, and any
   verification constructs only after their behavior is defined and testable.

The separate production `desmos3d` compiler and API remain outside this
prototype. Do not treat the native extensions above as production DSL parity.
