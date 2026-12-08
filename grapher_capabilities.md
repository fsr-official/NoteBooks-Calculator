# Graphing Calculator Capability Status

This document compares the standalone NoteBooks Graphing Calculator with the
capability inventories in [Desmos capabilities](./desmos_capabilities.md) and
[Matplotlib capabilities](./matplotlib_capabilities.md). It describes features
implemented in this calculator, not feature parity with either product.

The calculator is a local-first TypeScript and Rust/WASM application. It does
not call the Desmos API, run Python, or change the production NoteBooks DSL.
“Implemented” means available in the calculator; DSL-specific support and
limitations are tracked in [DSL_SUPPORT.md](./DSL_SUPPORT.md).

## Status key

- **Implemented** — supported in the standalone calculator.
- **Partial** — a useful subset is available, with the limits noted.
- **Not implemented** — not currently available as a calculator feature.

## What the calculator implements

| Area | Available capabilities |
|---|---|
| Expressions and math | Editable MathLive expressions; explicit functions of `x` or `y`; supported mathematical functions; implicit multiplication; named/shared DSL definitions and functions; sliders; piecewise expressions; bounded sums, products, and definite integrals. |
| Curves and regions | 2D explicit and implicit curves, parametric and polar-coordinate curves, sequences, and supported inequality regions. The DSL compiler reports unsupported expressions rather than silently treating them as successfully graphed. |
| Data and tables | Local CSV and supported NumPy `.npy` import, numeric X/Y column mapping, retained CSV category columns, paired table series, points and lines, single/grouped/stacked bars, step and stem plots, and symmetric X/Y error bars. |
| Statistical and field plots | Pie/donut charts, fill-between/error-band regions, weighted and two-series histograms, cumulative/density normalization, Tukey box plots, Gaussian-kernel violins, confidence ellipses, descriptive summaries, Pearson correlation, hexbin density, filled contours, heatmaps, pcolormesh cells, scattered-data triangulated contours, Hann-window spectrograms, quiver arrows, and streamlines for bounded imported data. |
| Coordinate transforms | Imported angle/radius plots on a true circular polar grid with equal aspect and degree-labeled spokes, plus ternary plots from three non-negative data columns. |
| 3D | Native Three.js surfaces, planar curves and table series, points, vectors, orbit/zoom, and independent logarithmic axes. This is a calculator-native extension, not Desmos 3D API or production `desmos3d` parity. |
| View and styling | Pan and zoom in 2D; 1-, 2-, and 4-panel figures with a shared viewport; linear, log, and symlog axes; paper, night, and monochrome themes; line and marker styling; labels and 2D annotations; legends, selected colormaps, colorbars, grid/frame/axis controls, and local style presets. **Custom tick positions and formatters (auto, scientific, fixed with configurable precision), minor ticks with configurable count, per-spine visibility (top, bottom, left, right), and colorbar normalization (linear, log, symlog, power) with gamma and extend controls. All styling features maintain Canvas/SVG/PDF parity.** |
| Sliders and animation | Editable slider bounds and step, live playback with speed choices, and bounded slider-sweep GIF export in 2D. |
| Import, save, and export | Versioned JSON graph save/load, vector SVG/PDF export with physical dimensions, and bounded local CSV/NumPy import. Graph data and computation remain in the browser. |
| Authoring and interaction | MathLive and a lazy-loaded CodeMirror DSL editor with syntax help, completions, diagnostics, mode conversion, expression-row creation and reordering, and responsive graph-first mobile views. |
| Evaluator functions | Arithmetic, powers, trigonometric and hyperbolic functions, logarithms, roots, rounding, bounded lists/ranges and reducers, percent-of, regression statistics, selected probability distributions, seeded random values, and explicit angle units. See the [prototype grammar](./README.md#prototype-grammar). |

These features have different availability by input mode. For example,
statistical plots, imported-data transforms, multi-panel figures, and some
styling controls are MathLive/imported-data features rather than native DSL
constructs. Consult [DSL_SUPPORT.md](./DSL_SUPPORT.md) for the exact DSL
rendering and parsing status.

## Desmos capability comparison

| Desmos capability family | Status | What is available or still missing |
|---|---|---|
| Derivatives and calculus | **Partial** | Bounded definite integrals and sum/product expressions are supported by the native evaluator. Symbolic differentiation, derivative notation as a graph operation, and general symbolic calculus are not implemented. |
| Lists and list operations | **Partial** | Bounded list literals, inclusive ranges, one-based indexing, `nth`, and selected reducers including unambiguous reducer dot calls are implemented. Slicing, filtering, and the broader Desmos list API are not implemented. |
| Programming and computation | **Partial** | Shared definitions, named functions, sliders, and deterministic seeded random functions are available. In 2D MathLive mode, `Ans` samples the preceding visible curve when both rows use the same independent axis; it is not available in DSL or 3D mode. Desmos compiler functions and the broader dot-call API are not implemented. |
| Probability and statistics | **Partial** | Imported-data histograms, box/violin plots, and hexbin density are available, along with normal, binomial, and uniform PDF/CDF functions. Other distributions and general random-variable sampling are not implemented. |
| Geometry and display | **Partial** | Colors, curve/point styling, labels, vectors, complex pairs, and matrix transforms are supported in documented subsets. A general geometry construction system and mixed-fraction display feature are not implemented. |
| Data analysis | **Partial** | Imported tables, descriptive Y summaries, Pearson correlation for paired plots, linear-regression slope/intercept/R² helpers, and `percentof` are available. General regression models and inferential tests are not implemented. |
| Trigonometry | **Partial** | Radians are the default, DSL degree mode is available, and explicit LaTeX degree suffixes are honored. Other angle-multiplier and unit-conversion behaviors are not implemented. |
| Unsupported or fragile bindings | **Not implemented** | Desmos-internal, unsupported, or undocumented bindings are not part of this calculator's interface. |

## Matplotlib gallery comparison

| Matplotlib gallery family | Status | What is available or still missing |
|---|---|---|
| Lines, points, and markers | **Partial** | Function curves, parametric/polar-coordinate paths, imported scatter/table points, step/stem plots, single/grouped/stacked bars, text category labels, line styles, and selected marker styles are available. Event collections and the broader Matplotlib artist/collection system are not implemented. |
| Filled areas and regions | **Partial** | DSL inequality regions, renderer-generated filled statistical/contour geometry, and imported two-series fill-between regions are available. Masked-area, hatch, and arbitrary user-authored patch workflows are not implemented. |
| Images, meshes, and contours | **Partial** | Heatmaps, vertex-based pcolormesh, eight-band filled contours, bounded Delaunay triangulated contours, and spectrograms are available. Rectilinear fields are limited to 24 positions per axis, triangulated fields to 1,000 scattered points, and spectrograms to 20,000 cells. General image transforms, arbitrary mesh APIs, and raster/image-file plotting are not implemented. |
| Statistical plots | **Partial** | Symmetric error bars, single/grouped/stacked bars, pie/donut charts, fill-between/error-band regions, weighted two-series histograms with shared bins, cumulative counts, density normalization, Tukey box plots, Gaussian-kernel violins, bivariate-normal coverage ellipses, descriptive summaries, Pearson correlation, hexbin density, and a bounded Hann-window spectrogram are available. Other spectral transforms, inferential tests, and the wider statistics gallery are not implemented. |
| Pie and polar charts | **Partial** | Imported pie/donut charts and angle/radius samples on a true equal-aspect polar grid are available. Polar bars/error bars, angular unit controls, and richer pie styling are not implemented. |
| Subplots and axes | **Partial** | One, two, or four panels can share a viewport and axis scales; imported polar data has a dedicated circular projection. Independent panel navigation, nested or variable-size layouts, inset axes, twin/secondary axes, broken axes, other projections, and multiple figure management are not implemented. |
| Ticks and scales | **Partial** | Linear, logarithmic, and symlog scales with custom tick positions and formatters (auto, scientific, fixed with configurable precision), minor ticks with configurable count, and inside/outside tick direction are available. Date/time axes, logit/arcsinh/custom scales, and full per-side tick placement are not implemented. |
| Spines and figure appearance | **Partial** | Grid, origin axes, plot frame, per-spine visibility control (top, bottom, left, right), paper/night/monochrome themes, and saved style presets are available. Arbitrary spine placement/formatting, dropped or floating axes, and Matplotlib style-sheet compatibility are not implemented. |
| Text, labels, and legends | **Partial** | Axis labels, plain-text labels, data-anchored 2D annotations, arrows, legends, and selected colorbars are available. TeX/LaTeX typesetting in graph labels, font loading/embedding, advanced text layout, custom legend artists, and the full annotation API are not implemented. |
| Shapes and collections | **Partial** | Points, vectors/arrows, curve paths, and generated polygons/regions are supported. A general user-authored shape/patch API, Bézier paths, hatching, path effects, and collection-based artist system are not implemented. |
| Color and colormaps | **Partial** | Viridis, Plasma, and Cividis are used for selected imported-data and field plots, with optional colorbars. Colorbar normalization supports linear, log, symlog, and power scales with configurable gamma and extend (neither, both, min, max). User-defined colormaps, full alpha/artist color control, and Matplotlib color APIs are not implemented. |
| 3D plotting | **Partial** | Surfaces, curves on planes, points, vectors, tables, orbit controls, and log axes are available. 3D bars, voxels/volumes, arbitrary projections, 3D figure export, and the broader Matplotlib 3D gallery are not implemented. |
| Animation and widgets | **Partial** | Slider bounds, live play/pause, playback speeds, and bounded 2D GIF export are available. MP4 and 3D animation export, range sliders, selectors, cursors, picking, and GUI-widget/event frameworks are not implemented. |
| Pyplot and Python ecosystem | **Not implemented** | The calculator is a browser application, not a Python plotting library. Matplotlib's `pyplot`, artist/object API, Python integrations, desktop GUI backends, WebAgg, and unit-conversion ecosystem are not provided. |
| Specialty plots and miscellaneous gallery | **Not implemented** | Radar, Sankey, geographic/projection-specific, medical/scientific specialty plots, and the long tail of gallery examples are not currently available. |

## Important export and mode limits

- SVG and PDF are vector exports in 2D. Exporting a 3D view is not supported.
- PDF uses standard Helvetica text; fonts are not embedded and labels are plain
  text rather than LaTeX-rendered math.
- GIF export is bounded and limited to 2D. EPS and MP4 are deferred.
- DSL mode has its own documented subset. Some features above are UI-level
  MathLive or imported-data functionality and do not add DSL syntax.
- Limits on imported files, tables, fields, figures, and animations are
  enforced by the application; see the [README](./README.md) and
  [DSL support inventory](./DSL_SUPPORT.md).

## Reference inventories

- [Desmos capability families](./desmos_capabilities.md)
- [Matplotlib gallery capability families](./matplotlib_capabilities.md)
- [Native DSL support and implementation status](./DSL_SUPPORT.md)
