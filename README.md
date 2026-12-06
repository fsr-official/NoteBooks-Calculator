# Graphing Calculator Prototype

Standalone TypeScript and Rust/WASM graphing-calculator prototype. It does not
load the Desmos API or send expressions to a server. Existing `desmos/` and
`mathquill/` directories are research material and are not part of this app.

## Run locally

Requirements: Node.js 20.19+ and Rust with the `wasm32-unknown-unknown` target.

```sh
pnpm install
pnpm run dev
```

Open the localhost URL printed by Vite. The page starts with `sin(x)`; add
expressions, edit them in MathLive, drag to pan, scroll or pinch to zoom, and
select Home to reset the view.

To test on a phone connected to the same trusted Wi-Fi/LAN:

```sh
LAN_HOST=100.111.150.48 pnpm run dev:lan --port 4173 --strictPort
```

The LAN command binds only to the selected RFC1918 or shared-overlay IPv4
interface. Open the URL printed by Vite on a device with access to that LAN or
tailnet. Set `LAN_HOST` to the desired interface when the machine has multiple
network interfaces. The dev server is unauthenticated; keep it on a trusted
network and do not port-forward it to the internet.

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
with a `-10` to `10` range. Unsupported or incomplete expressions show an
error instead of being evaluated as JavaScript.

## Desmos DSL prototype

Select **DSL** in the expression panel to compile a DSL block through Rust
WASM. The complete 2D syntax and native-renderer support status are tracked in
[DSL_SUPPORT.md](./DSL_SUPPORT.md). The calculator preserves the existing
`@id [attributes]: LaTeX` syntax and renders explicit functions and fixed
points. Supported styling includes named colors and hexadecimal `#rrggbb`
colors, visibility, line and point styles, opacity, labels, and point sizes.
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
%note values: The table's paired x_1 and y_1 columns are plotted as points.
%table samples
  col latex=x_1 values=(-2,-1,0,1,2) points lines
  col latex=y_1 values=(4,1,0,1,4) color=#8a63aa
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

The current native plotting slice has no implicit curves, inequalities, or
persistence. Sampling is bounded and runs in a worker; 2D drawing uses a
high-DPI canvas, while 3D surfaces and curves use the separate Three.js
renderer. Neither renderer calls the Desmos API.

## Checks

```sh
pnpm test
pnpm run test:rust
pnpm run build
```
