#!/usr/bin/env python3
"""
Comprehensive Matplotlib Capability Inspector

This script enumerates all matplotlib capabilities and maps them to
NoteBooks-Calculator DSL equivalents. Run this to see the full mapping.
"""

import matplotlib
import matplotlib.pyplot as plt
import matplotlib.axes as maxes
import matplotlib.figure as mfigure
import matplotlib.colors as mcolors
import matplotlib.collections as mcollections
import matplotlib.contour as mcontour
import matplotlib.patches as mpatches
import matplotlib.lines as mlines
import matplotlib.text as mtext
import matplotlib.ticker as mticker
import matplotlib.scale as mscale
import matplotlib.transforms as mtransforms
import matplotlib.cm as mcm
import matplotlib.cbook as mcbook
import matplotlib.path as mpath
import matplotlib.markers as mmarkers
import matplotlib.hatch as mhatch
import matplotlib.backends as mbackends
import matplotlib.projections as mprojections
import numpy as np
import inspect
import json
from typing import Dict, List, Any, Set, Optional

# ─── Categories to inspect ──────────────────────────────────────────────
CATEGORIES = {
    "pyplot_functions": [
        "plot", "scatter", "bar", "barh", "hist", "hist2d", "boxplot", "violinplot",
        "pie", "fill", "fill_between", "fill_betweenx", "stackplot", "stem",
        "step", "errorbar", "hlines", "vlines", "axhline", "axvline", "axhspan",
        "axvspan", "contour", "contourf", "clabel", "pcolor", "pcolormesh",
        "pcolorfast", "matshow", "imshow", "hexbin", "tricontour", "tricontourf",
        "tripcolor", "tripcolor", "quiver", "quiverkey", "streamplot", "barbs",
        "specgram", "psd", "csd", "cohere", "angle_spectrum", "magnitude_spectrum",
        "phase_spectrum", "eventplot", "table", "plot_date", "xcorr", "acorr",
        "annotate", "text", "suptitle", "title", "xlabel", "ylabel", "legend",
        "grid", "xlim", "ylim", "xscale", "yscale", "xticks", "yticks",
        "minorticks_on", "minorticks_off", "rgrids", "thetagrids",
    ],
    "axes_methods": None,  # Will be populated dynamically
    "figure_methods": None,
    "collections": None,
    "color_maps": None,
    "scales": None,
    "projections": None,
    "tickers": None,
    "markers": None,
    "hatches": None,
    "rcparams": None,
    "backends": None,
}

def get_public_methods(cls, prefix_filter=None) -> List[str]:
    """Get all public methods of a class."""
    methods = []
    for name in dir(cls):
        if name.startswith('_'):
            continue
        if prefix_filter and not name.startswith(prefix_filter):
            continue
        attr = getattr(cls, name, None)
        if callable(attr):
            methods.append(name)
    return sorted(methods)

def get_class_attributes(cls) -> List[str]:
    """Get all public attributes of a class."""
    attrs = []
    for name in dir(cls):
        if name.startswith('_'):
            continue
        attr = getattr(cls, name, None)
        if not callable(attr):
            attrs.append(name)
    return sorted(attrs)

def inspect_colormaps() -> Dict[str, List[str]]:
    """Get all available colormaps."""
    # matplotlib 3.11+ uses ColormapRegistry, earlier uses direct attributes
    try:
        # Newer matplotlib (3.7+)
        return {"all": sorted(list(mcm.colormaps.keys()))}
    except AttributeError:
        # matplotlib 3.11.2 - colormaps are attributes without _r suffix
        cmaps = [name for name in dir(mcm)
                 if not name.startswith('_')
                 and not name.endswith('_r')
                 and name[0].islower()
                 and name not in ('colors', 'cmaps_listed', 'datad', 'bivar_cmaps', 'multivar_cmaps', 'mpl')]
        return {"all": sorted(cmaps)}

def inspect_scales() -> List[str]:
    """Get all available scale names."""
    return sorted(mprojections.projection_registry.get_projection_names())

def inspect_projections() -> List[str]:
    """Get all available projections."""
    return sorted(mprojections.projection_registry.get_projection_names())

def inspect_tickers() -> Dict[str, List[str]]:
    """Get all ticker locators and formatters."""
    locators = [name for name in dir(mticker) if not name.startswith('_') and 'Locator' in name]
    formatters = [name for name in dir(mticker) if not name.startswith('_') and 'Formatter' in name]
    return {"locators": sorted(locators), "formatters": sorted(formatters)}

def inspect_markers() -> Dict[str, Any]:
    """Get all marker styles."""
    all_names = [str(k) for k in mmarkers.MarkerStyle.markers.keys()]
    return {
        "filled": sorted(list(mmarkers.MarkerStyle.filled_markers)),
        "fillstyles": sorted(list(mmarkers.MarkerStyle.fillstyles)),
        "all_names": sorted(all_names),
    }

def inspect_hatches() -> List[str]:
    """Get all hatch patterns."""
    return sorted([cls.__name__ for cls in mhatch._hatch_types])

def inspect_rcparams() -> Dict[str, Any]:
    """Get all matplotlib rcParams."""
    rc = matplotlib.rcParams
    return {
        "all_keys": sorted(list(rc.keys())),
        "by_category": {},
    }

def inspect_backends() -> List[str]:
    """Get all available backends."""
    return sorted(mbackends.registry.backend_registry.list_builtin())

def inspect_axes_methods() -> List[str]:
    """Get all Axes methods."""
    return get_public_methods(maxes.Axes)

def inspect_figure_methods() -> List[str]:
    """Get all Figure methods."""
    return get_public_methods(mfigure.Figure)

def inspect_collections() -> List[str]:
    """Get all collection types."""
    collections = []
    for name in dir(mcollections):
        if not name.startswith('_'):
            attr = getattr(mcollections, name, None)
            if inspect.isclass(attr) and issubclass(attr, mcollections.Collection):
                collections.append(name)
    return sorted(collections)

# ─── Matplotlib to DSL Mapping ──────────────────────────────────────────
MATPLOTLIB_TO_DSL = {
    # Basic plotting
    "plot": {
        "dsl_equivalent": "@id: y = f(x)  OR  @id [color=..., lineWidth=..., lineStyle=...]: f(x)",
        "dsl_directives": ["@id", "color", "lineWidth", "lineStyle", "lineOpacity", "showLabel", "label"],
        "notes": "Explicit functions y=f(x) or implicit equations x^2+y^2=1",
        "coverage": "full",
    },
    "scatter": {
        "dsl_equivalent": "%table id\n  x values=(...)  y values=(...)  points=true  lines=false  pointStyle=point",
        "dsl_directives": ["%table", "pointStyle", "pointSize", "pointOpacity", "color"],
        "notes": "Use table with points=true, lines=false",
        "coverage": "full",
    },
    "bar": {
        "dsl_equivalent": "Not directly in DSL; use MathLive import + bar plot type",
        "dsl_directives": [],
        "notes": "Bar plots are MathLive imported-data feature, not DSL",
        "coverage": "mathlive_only",
    },
    "barh": {
        "dsl_equivalent": "Not in DSL; horizontal bars via MathLive import",
        "dsl_directives": [],
        "notes": "MathLive import supports grouped/stacked bars",
        "coverage": "mathlive_only",
    },
    "hist": {
        "dsl_equivalent": "MathLive import + histogram plot type",
        "dsl_directives": [],
        "notes": "Supports cumulative, density, weighted histograms",
        "coverage": "mathlive_only",
    },
    "hist2d": {
        "dsl_equivalent": "MathLive import + hexbin or heatmap",
        "dsl_directives": [],
        "notes": "Hexbin for density, heatmap for structured grids",
        "coverage": "mathlive_only",
    },
    "boxplot": {
        "dsl_equivalent": "MathLive import + box plot type",
        "dsl_directives": [],
        "notes": "Tukey box plots from imported Y values",
        "coverage": "mathlive_only",
    },
    "violinplot": {
        "dsl_equivalent": "MathLive import + violin plot type",
        "dsl_directives": [],
        "notes": "Gaussian-kernel violin plots from imported Y values",
        "coverage": "mathlive_only",
    },
    "pie": {
        "dsl_equivalent": "MathLive import + pie/donut plot type",
        "dsl_directives": [],
        "notes": "2-32 slices with category labels",
        "coverage": "mathlive_only",
    },
    "fill": {
        "dsl_equivalent": "Inequality regions: y > f(x) {x < 3} OR piecewise",
        "dsl_directives": ["fill (implicit via inequality)", "fillOpacity (renderer styling)"],
        "notes": "Inequality regions shade areas between curves",
        "coverage": "full",
    },
    "fill_between": {
        "dsl_equivalent": "MathLive import + fill-between plot type",
        "dsl_directives": [],
        "notes": "Shades region between two Y columns at increasing X",
        "coverage": "mathlive_only",
    },
    "stackplot": {
        "dsl_equivalent": "Not directly supported",
        "dsl_directives": [],
        "notes": "Could approximate with multiple fill regions",
        "coverage": "partial",
    },
    "stem": {
        "dsl_equivalent": "%table id\n  x values=(...)  y values=(...)  plotType=stem",
        "dsl_directives": ["%table", "plotType=stem", "stepWhere"],
        "notes": "Stem plots join each sample to zero (or baseline on log scale)",
        "coverage": "full",
    },
    "step": {
        "dsl_equivalent": "%table id\n  x values=(...)  y values=(...)  plotType=step  stepWhere=pre|post|mid",
        "dsl_directives": ["%table", "plotType=step", "stepWhere"],
        "notes": "Step plots with pre/post/mid alignment",
        "coverage": "full",
    },
    "errorbar": {
        "dsl_equivalent": "%table id\n  x values=(...)  y values=(...)  xError=(...)  yError=(...)",
        "dsl_directives": ["%table", "xError", "yError"],
        "notes": "Symmetric uncertainty bars in 2D and selected 3D plane",
        "coverage": "full",
    },
    "hlines/vlines": {
        "dsl_equivalent": "Horizontal/vertical lines via equations: y = c or x = c",
        "dsl_directives": ["@id: y = constant  OR  @id: x = constant"],
        "notes": "Use constant functions or implicit equations",
        "coverage": "full",
    },
    "axhline/axvline": {
        "dsl_equivalent": "Same as hlines/vlines",
        "dsl_directives": [],
        "notes": "Constant functions",
        "coverage": "full",
    },
    "axhspan/axvspan": {
        "dsl_equivalent": "Inequality regions with constant bounds",
        "dsl_directives": ["y > c1 {y < c2}"],
        "notes": "Shade horizontal/vertical spans via inequalities",
        "coverage": "full",
    },
    "contour": {
        "dsl_equivalent": "Implicit equations: x^2 + y^2 = 1  OR  MathLive import + contourf",
        "dsl_directives": [],
        "notes": "DSL: implicit equality contours. MathLive: structured grid contours",
        "coverage": "partial",
    },
    "contourf": {
        "dsl_equivalent": "MathLive import + contourf (TRICONTOURF for unstructured)",
        "dsl_directives": [],
        "notes": "Filled contours with 8 bands; requires structured grid or triangulation",
        "coverage": "mathlive_only",
    },
    "pcolor/pcolormesh": {
        "dsl_equivalent": "MathLive import + pcolormesh/heatmap",
        "dsl_directives": [],
        "notes": "Requires complete rectilinear grid; pcolormesh uses cell vertices",
        "coverage": "mathlive_only",
    },
    "imshow/matshow": {
        "dsl_equivalent": "MathLive import + heatmap",
        "dsl_directives": [],
        "notes": "Heatmap values centered on coordinates with edges inferred",
        "coverage": "mathlive_only",
    },
    "hexbin": {
        "dsl_equivalent": "MathLive import + hexbin plot type",
        "dsl_directives": [],
        "notes": "Hexbin density with count colorbar; up to 100k samples",
        "coverage": "mathlive_only",
    },
    "tricontour/tricontourf": {
        "dsl_equivalent": "MathLive import + TRICONTOURF",
        "dsl_directives": [],
        "notes": "Triangulated contours: up to 1000 scattered non-collinear samples",
        "coverage": "mathlive_only",
    },
    "tripcolor": {
        "dsl_equivalent": "MathLive import + TRICONTOURF",
        "dsl_directives": [],
        "notes": "Delaunay triangulation interpolation",
        "coverage": "mathlive_only",
    },
    "quiver": {
        "dsl_equivalent": "MathLive import + quiver plot type",
        "dsl_directives": [],
        "notes": "Vector field on structured grid; arrows scaled to grid spacing",
        "coverage": "mathlive_only",
    },
    "streamplot": {
        "dsl_equivalent": "MathLive import + stream plot type",
        "dsl_directives": [],
        "notes": "Streamlines with bounded integration and seed counts",
        "coverage": "mathlive_only",
    },
    "barbs": {
        "dsl_equivalent": "Not supported",
        "dsl_directives": [],
        "notes": "Wind barb plots not implemented",
        "coverage": "none",
    },
    "specgram/psd/csd/cohere": {
        "dsl_equivalent": "MathLive import + spectrogram",
        "dsl_directives": [],
        "notes": "Hann-window STFT; 192-8192 samples; 128-sample window, 64 hop",
        "coverage": "mathlive_only",
    },
    "eventplot": {
        "dsl_equivalent": "Not directly supported",
        "dsl_directives": [],
        "notes": "Could use stem plots for event markers",
        "coverage": "partial",
    },
    "table": {
        "dsl_equivalent": "%table id ...",
        "dsl_directives": ["%table", "col", "latex", "values", "color", "points", "lines"],
        "notes": "Full table support with paired x/y columns, styling, up to 4096 rows",
        "coverage": "full",
    },
    "plot_date": {
        "dsl_equivalent": "Not directly; dates as numeric values",
        "dsl_directives": [],
        "notes": "Convert dates to numeric timestamps",
        "coverage": "partial",
    },
    "annotate": {
        "dsl_equivalent": "@id [showLabel, label=..., labelOrientation=...]: f(x)",
        "dsl_directives": ["showLabel", "label", "labelSize", "labelOrientation"],
        "notes": "Curve labels with orientation; MathLive has annotation arrows/offsets",
        "coverage": "full",
    },
    "text": {
        "dsl_equivalent": "%note id: plain text",
        "dsl_directives": ["%note"],
        "notes": "Plain text notes rendered in DSL panel",
        "coverage": "full",
    },
    "suptitle/title/xlabel/ylabel": {
        "dsl_equivalent": "%settings xAxisLabel=... yAxisLabel=...",
        "dsl_directives": ["%settings xAxisLabel", "%settings yAxisLabel"],
        "notes": "Axis labels beside positive ends of axes",
        "coverage": "full",
    },
    "legend": {
        "dsl_equivalent": "Automatic from expression labels (showLabel) or table column labels",
        "dsl_directives": ["showLabel", "label"],
        "notes": "Legend shows in figure export when enabled",
        "coverage": "full",
    },
    "grid": {
        "dsl_equivalent": "%settings showGrid=true  (deferred in DSL reference)",
        "dsl_directives": ["%settings showGrid (deferred)"],
        "notes": "Grid visibility controlled via figure panel in MathLive mode",
        "coverage": "partial",
    },
    "xlim/ylim": {
        "dsl_equivalent": "%view x=(left,right) y=(bottom,top)",
        "dsl_directives": ["%view"],
        "notes": "Sets initial viewport",
        "coverage": "full",
    },
    "xscale/yscale": {
        "dsl_equivalent": "%settings xAxisScale=log|linear|symlog  (deferred in DSL reference)",
        "dsl_directives": ["%settings xAxisScale/yAxisScale (deferred)"],
        "notes": "Scale controlled via figure panel in MathLive mode; linear/log/symlog",
        "coverage": "partial",
    },
    "xticks/yticks": {
        "dsl_equivalent": "%settings xAxisTickPositions=... yAxisTickPositions=...",
        "dsl_directives": ["%settings xAxisTickPositions", "yAxisTickPositions",
                          "xAxisTickFormatter", "yAxisTickFormatter",
                          "xAxisTickPrecision", "yAxisTickPrecision",
                          "xAxisMinorTicks", "yAxisMinorTicks",
                          "xAxisMinorTickCount", "yAxisMinorTickCount"],
        "notes": "Full custom tick control: positions, format (auto/scientific/fixed), precision, minor ticks",
        "coverage": "full",
    },
    "minorticks_on/off": {
        "dsl_equivalent": "%settings xAxisMinorTicks=true yAxisMinorTicks=true",
        "dsl_directives": ["%settings xAxisMinorTicks", "yAxisMinorTicks", "xAxisMinorTickCount", "yAxisMinorTickCount"],
        "notes": "Minor ticks with configurable count (1-10 subdivisions)",
        "coverage": "full",
    },
    "rgrids/thetagrids": {
        "dsl_equivalent": "Polar mode: polar grid with degree-labeled spokes",
        "dsl_directives": [],
        "notes": "Polar plots available in MathLive mode only (not DSL)",
        "coverage": "mathlive_only",
    },
    # 3D
    "plot3d": {
        "dsl_equivalent": "@id [xDomain=..., yDomain=..., plane=xy|xz|yz]: z = f(x,y)",
        "dsl_directives": ["@id", "xDomain", "yDomain", "zDomain", "plane", "color"],
        "notes": "Native 3D surface plots with bounded domains; up to 128x128 samples",
        "coverage": "native_3d",
    },
    # Axis styling
    "set_axisbelow": {
        "dsl_equivalent": "Layer order handled by renderer",
        "dsl_directives": [],
        "notes": "Canvas renderer handles layering",
        "coverage": "implicit",
    },
    "set_facecolor": {
        "dsl_equivalent": "%settings theme=paper|night|monochrome",
        "dsl_directives": ["%settings theme"],
        "notes": "Three built-in themes",
        "coverage": "full",
    },
    "set_xlabel/set_ylabel": {
        "dsl_equivalent": "%settings xAxisLabel=... yAxisLabel=...",
        "dsl_directives": ["%settings xAxisLabel", "yAxisLabel"],
        "notes": "Axis labels",
        "coverage": "full",
    },
    "set_title": {
        "dsl_equivalent": "No direct figure title in DSL; use %note",
        "dsl_directives": ["%note"],
        "notes": "Notes rendered in DSL panel",
        "coverage": "partial",
    },
    # Spines
    "spines": {
        "dsl_equivalent": "%settings spineTop=true spineBottom=true spineLeft=true spineRight=true",
        "dsl_directives": ["%settings spineTop", "spineBottom", "spineLeft", "spineRight"],
        "notes": "Independent control of all four spines",
        "coverage": "full",
    },
    # Colorbar
    "colorbar": {
        "dsl_equivalent": "%settings colorbarNormalization=linear|log|symlog|power colorbarGamma=... colorbarExtend=...",
        "dsl_directives": ["%settings colorbarNormalization", "colorbarGamma", "colorbarExtend"],
        "notes": "Four normalization types with gamma and extend options",
        "coverage": "full",
    },
    # Colormaps
    "colormaps": {
        "dsl_equivalent": "Imported data: colorMap=viridis|plasma|cividis",
        "dsl_directives": ["colorMap"],
        "notes": "Three perceptually uniform colormaps for field plots",
        "coverage": "partial",
    },
}

def generate_report() -> Dict[str, Any]:
    """Generate the full inspection report."""
    report = {
        "matplotlib_version": matplotlib.__version__,
        "categories": {},
        "dsl_mapping": MATPLOTLIB_TO_DSL,
        "dsl_coverage_summary": {},
    }

    # Populate categories
    report["categories"]["pyplot_functions"] = CATEGORIES["pyplot_functions"]
    report["categories"]["axes_methods"] = inspect_axes_methods()
    report["categories"]["figure_methods"] = inspect_figure_methods()
    report["categories"]["collections"] = inspect_collections()
    report["categories"]["colormaps"] = inspect_colormaps()["all"]
    report["categories"]["scales"] = inspect_scales()
    report["categories"]["projections"] = inspect_projections()
    report["categories"]["tickers"] = inspect_tickers()
    report["categories"]["markers"] = inspect_markers()
    report["categories"]["hatches"] = inspect_hatches()
    report["categories"]["rcparams"] = sorted(list(matplotlib.rcParams.keys()))
    report["categories"]["backends"] = inspect_backends()

    # Coverage summary
    coverage_counts = {"full": 0, "partial": 0, "mathlive_only": 0, "native_3d": 0, "none": 0}
    for func, info in MATPLOTLIB_TO_DSL.items():
        cov = info.get("coverage", "none")
        if cov in coverage_counts:
            coverage_counts[cov] += 1
    report["dsl_coverage_summary"] = coverage_counts

    return report

def print_summary(report: Dict[str, Any]):
    """Print a human-readable summary."""
    print("=" * 80)
    print("MATPLOTLIB CAPABILITY INSPECTION REPORT")
    print("=" * 80)
    print(f"\nMatplotlib version: {report['matplotlib_version']}")
    print(f"\nDSL Coverage Summary:")
    for k, v in report["dsl_coverage_summary"].items():
        print(f"  {k}: {v}")

    print(f"\nTotal pyplot functions inspected: {len(report['categories']['pyplot_functions'])}")
    print(f"Total Axes methods: {len(report['categories']['axes_methods'])}")
    print(f"Total Figure methods: {len(report['categories']['figure_methods'])}")
    print(f"Total Collections: {len(report['categories']['collections'])}")
    print(f"Total Colormaps: {len(report['categories']['colormaps'])}")
    print(f"Total Projections: {len(report['categories']['projections'])}")
    print(f"Total Ticker types: {len(report['categories']['tickers']['locators'])} locators, {len(report['categories']['tickers']['formatters'])} formatters")
    print(f"Total Markers: {len(report['categories']['markers']['all_names'])}")
    print(f"Total Hatches: {len(report['categories']['hatches'])}")
    print(f"Total rcParams: {len(report['categories']['rcparams'])}")
    print(f"Total Backends: {len(report['categories']['backends'])}")

    print("\n" + "=" * 80)
    print("KEY MATPLOTLIB → DSL MAPPINGS")
    print("=" * 80)

    for func, info in sorted(MATPLOTLIB_TO_DSL.items()):
        cov = info.get("coverage", "unknown")
        print(f"\n• {func} [{cov}]")
        print(f"  DSL: {info['dsl_equivalent']}")
        if info['dsl_directives']:
            print(f"  Directives: {', '.join(info['dsl_directives'])}")
        print(f"  Notes: {info['notes']}")

if __name__ == "__main__":
    report = generate_report()
    print_summary(report)

    # Save JSON report
    with open("matplotlib_inspection_report.json", "w") as f:
        # Convert non-serializable items
        serializable = {
            "matplotlib_version": report["matplotlib_version"],
            "dsl_mapping": report["dsl_mapping"],
            "dsl_coverage_summary": report["dsl_coverage_summary"],
            "categories": {k: v for k, v in report["categories"].items()
                          if k != "markers" or isinstance(v, dict)},
        }
        json.dump(serializable, f, indent=2, default=str)
    print("\n\nFull report saved to matplotlib_inspection_report.json")