# Matplotlib Capabilities

This document catalogs the plotting and visualization capabilities demonstrated in the official Matplotlib example gallery. It covers Matplotlib 3.11.2 and is organized by the gallery's feature categories.

Source: [Matplotlib Examples Gallery](https://matplotlib.org/stable/gallery/index.html)

## Overview

Matplotlib is a Python plotting library for creating static, animated, and interactive visualizations. Its gallery demonstrates capabilities ranging from basic line charts to 3D surfaces, animations, GUI embedding, custom units, and interactive widgets.

## Lines, Bars, and Markers

- Line plots, including configurable line styles, dashes, joins, caps, and markers.
- Marker customization, including marker reference, `markevery`, multicolored lines, and path effects.
- Infinite horizontal and vertical reference lines.
- Bar charts: grouped, stacked, labeled, individually colored, gradient-filled, horizontal, and broken bars.
- Hat graphs and bar charts with gradients.
- Scatter plots, including multivariate marker mapping, legends, masked values, and scatter-plus-histogram layouts.
- Stair and step plots.
- Filled areas: polygons, `fill_between`, vertical fills, and logical-mask shading.
- Stack plots and streamgraphs.
- Event collections, event plots, timelines, and horizontal/vertical lines.
- Stem plots.
- Categorical-variable plotting.
- Masked and NaN-aware plotting.
- Spectrum representations.

## Images, Contours, and Fields

- Image display with `imshow`, including masked images, resampling, interpolation, alpha blending, transparency, shading, clipping, placement, and relative sizing.
- Multiple images sharing one colorbar.
- Coordinate formatter customization.
- Pseudo-color visualizations with `pcolor`, `pcolormesh`, nonuniform grids, and `QuadMesh`.
- Triangulated plotting: `triplot`, `tripcolor`, tricontours, smooth contours, gradients, and interpolation.
- Contour plots for regular and irregular data, with labels, filled contours, logarithmic color scales, hatching, corner masking, and optimization-space visualization.
- Vector fields using quiver plots, quiver keys, wind barbs, and streamplots.
- Colormap range adjustment and normalization, including symmetric logarithmic normalization.
- Annotated heatmaps.
- Affine image transforms.
- Matrix visualization with `matshow` and sparse-structure visualization with `spy`.
- Spectrograms, barcodes, bounding-box images, figure images, and image watermarks.

## Statistics

- Error bars, including custom specifications, subsampling, limits, and upper/lower bounds.
- Confidence ellipses for two-dimensional datasets.
- Error bands around curves.
- Histograms with multiple types, bins, density, weights, multiple datasets, side-by-side layouts, and bihistograms.
- Cumulative distributions.
- Hexagonal binning.
- Time-series histograms.
- Box plots with custom artists and fill colors; separate statistical calculation and plotting.
- Violin plots and box-versus-violin comparisons.
- Cross-correlation, autocorrelation, power spectral density, cross spectral density, and signal coherence.

## Pie and Polar Charts

- Pie charts, bar-of-pie charts, nested pies, labeled pies, and donut charts.
- Polar bar charts, polar line plots, polar error bars, polar legends, and polar scatter plots.

## Subplots, Axes, and Figures

- Multiple subplots with `plt.subplots` and object-oriented Axes management.
- Flexible layouts using `GridSpec`, variable sizes and spacing, nested grids, and `subplot2grid`.
- Combining subplots and controlling layout with constrained or tight layout.
- Fine control of subplot spacing, margins, resizing, and programmatic adjustment.
- Adjacent subplots and view-limit control using margins and sticky edges.
- Equal aspect ratios and custom Axes box aspect.
- Multiple figure management.
- Figure sizing in different units, figure subfigures, and custom Figure subclasses.
- Inverted axes and plots with different scales on the same Axes.
- Multiple y-axes, twin Axes, secondary axes, and spine control.
- Aligned labels and titles, custom label positions, and figure-level titles and axis labels.
- Zoom insets, broken axes, geographic projections, and regions spanning multiple Axes.

## Ticks

- Automatic and manual tick positioning.
- Major and minor ticks.
- Tick and label placement on any side of an Axes.
- Centered, rotated, and multilevel/nested tick labels.
- Built-in and custom tick formatters and locators.
- Currency, engineering notation, SI prefixes, and magnitude formatting.
- Date and time tick formatting, including `ConciseDateFormatter`, recurrence rules, custom time-series formats, and epoch handling.
- Colorbar tick labeling.
- Figure and Axes appearance customization.
- Fixes for excessive tick density.

## Scales

- Linear, logarithmic, log-log, logit, symmetric logarithmic, and arcsinh scales.
- Custom user-defined scales.
- Data normalization exploration.
- Control of aspect ratio on log-log plots.

## Spines

- Customizable plot borders (spines).
- Spine placement, removal, and dropped-spine layouts.
- Centered spines with arrowheads.

## Text, Labels, and Annotations

- Text styling, alignment, multiline text, wrapping, rotation, and dictionary-based property control.
- Text in data coordinates and text used as a path.
- Annotations with arrows, brackets, angle annotations, polar annotations, and custom arrow styles.
- Text boxes, subplot labels, artist-based annotations, and scale-invariant labels.
- Legends: standard, predefined-label, custom-composed, and figure-level legends.
- Font configuration, TTF font loading, font tables, and font-family control.
- Mathematical text with Mathtext, TeX/LaTeX rendering, STIX fonts, Unicode minus signs, and font effects.
- Titles, watermarks, and nested artists.

## Shapes and Collections

- Arrows, lines, polygons, regular polygons, circles, wedges, ellipses, donuts, and fancy boxes.
- Compound paths, Bézier curves, `PathPatch` objects, and scatter plots.
- Hatch patterns and hatch colors.
- Efficient batch rendering with `LineCollection`, `EllipseCollection`, and other collections.
- Artist reference and intersection detection.

## Color

- Named colors, color sequences, property-cycle colors, and color-by-value plotting.
- Colorbars, including histogram-based colorbars.
- Colormap reference, custom colormaps, colormap color extraction, and alpha/transparency control.

## Style Sheets

- Prebuilt visual styles, including Bayesian Methods for Hackers, dark background, FiveThirtyEight, ggplot, grayscale, Petroff, and Solarized Light.
- A style-sheet reference for reusable appearance settings.

## Pyplot Interface

- Quick procedural plotting through `pyplot`.
- Basic plots and multi-subplot figures using the pyplot interface.

## 3D Plotting

- 3D bar charts, 2D bars in different planes, surfaces, wireframes, scatter plots, stems, contours, and filled contours.
- Contour projection, profile projection, hillshading, and custom surface shading.
- 3D error bars, line fills, histograms, images, intersecting planes, parametric curves, and attractors such as the Lorenz system.
- Mixed 2D and 3D Axes in one figure.
- Text annotations, flat objects, polygons, projection types, quiver fields, rotation, and logarithmic/symmetric-log scales in 3D.
- Triangular 3D contours and surfaces.
- Voxel and volumetric plots, including RGB-colored and cylindrical-coordinate voxels.
- Animated 3D wireframes.

## `axes_grid1`

- Axes dividers and grids for complex image or multi-panel layouts.
- Horizontal and vertical dividers.
- RGB channel visualization.
- Colorbars attached through `AxesDivider`, including per-row and per-column colorbars.
- Fixed-size Axes, fixed-aspect image grids, inset locators, and inset Axes.
- Parasite Axes for shared or supplementary axes.
- Histograms aligned with scatter plots.
- Anchored artists and custom axis lines.

## `axisartist`

- Custom axis direction, line styles, tick-label alignment, and tick-label direction.
- Curvilinear grids and floating axes.
- Parasite Axes.
- Custom spines, axis lines, padding, and tick direction control.

## Animation

- Animated line plots, decaying signals, histograms, and pyplot-based animations.
- Bayesian updates, double-pendulum simulations, rain simulations, oscilloscopes, and random walks.
- Animation from precomputed image lists and frame grabbing.
- Multi-Axes animations, pause/resume controls, timers, and GIF export.
- Animated 3D visualizations.

## Widgets

- GUI-agnostic interactive controls.
- Buttons, check buttons, radio buttons, radio-button grids, sliders, range sliders, text boxes, and span selectors.
- Cursors, annotated cursors, and multicursors.
- Rectangle, ellipse, and polygon selectors.
- Selection of data indices from collections.

## Event Handling

- A GUI-neutral event system for portable interactive applications.
- Mouse movement, clicks, scrolling, key presses, figure/Axes enter-and-leave events, and close events.
- Cross-hair cursors, data browsers, interactive functions, lasso selection, legend picking, and object picking.
- Path and polygon editing.
- Timers, view-limit events, linked zooming across Axes, and triangle-finding events.

## GUI and Web Embedding

- Embedding Matplotlib in desktop GUI frameworks: PyQt/PySide, PyGObject/GTK, Tkinter, and wxPython.
- Navigation toolbars and direct use of the Matplotlib object-oriented API in embedded applications.
- Web embedding through WebAgg and Flask application servers.
- SVG interactivity such as tooltips and histogram SVG output.
- Tool managers, figure hooks, spreadsheets, math text in wx, and cursor integration.

## Units

- Physical-unit-aware plotting.
- Annotations, bars, grouped bars, ellipses, and basic unit handling.
- Radian ticks, inch/centimeter conversion, and custom unit systems.

## Miscellaneous

- Anchored artists and artist intersection detection.
- Manual contours, coordinate reports, custom projections, and `rc` customization.
- AGG filters, ribbon boxes, spiral fills, object search with `findobj`, font indexing, and font properties.
- Histogram construction from rectangles and polygon collections.
- Hyperlinks, keyword-driven plotting, logos, multipage PDFs, multiprocessing, and packed-bubble charts.
- Path effects, rasterization for vector output, SVG filters, tables, ticked strokes, transform offsets, and z-order control.

## Showcase

- Figure anatomy reference.
- Advanced rendering examples, including shaded and power-normalized visuals.
- Pan/zoom behavior across overlapping Axes.
- Long time-series stock-price visualization.
- XKCD-style visual styling.
- Integral-as-area visualization.

## Specialty Plots

- Hillshading and topographic hillshading.
- Anscombe's quartet.
- Hinton diagrams.
- Ishikawa diagrams.
- Left-ventricle bullseye plots.
- MRI with EEG visualization.
- Radar, spider, or star charts.
- Sankey diagrams and long connection chains.
- Rankine power-cycle diagrams.
- SkewT-logP meteorological diagrams using custom transforms and projections.

## Downloadable Examples

The official gallery also provides downloadable archives containing all examples as Python source code and Jupyter notebooks.
