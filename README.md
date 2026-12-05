# Graphing Calculator Prototype

Standalone TypeScript and Rust/WASM graphing-calculator prototype. It does not
load the Desmos API or send expressions to a server. Existing `desmos/` and
`mathquill/` directories are research material and are not part of this app.

## Run locally

Requirements: Node.js 20.19+ and Rust with the `wasm32-unknown-unknown` target.

```sh
npm install
npm run dev
```

Open the localhost URL printed by Vite. The page starts with `sin(x)`; add
expressions, edit them in MathLive, drag to pan, scroll or pinch to zoom, and
select Home to reset the view.

To test on a phone connected to the same trusted Wi-Fi/LAN:

```sh
npm run dev:lan
```

The LAN command binds to a private IPv4 interface and Vite prints the Network
URL. Open that URL on the phone. If the machine has multiple private network
interfaces, set `LAN_HOST` to the desired interface address. The dev server is
unauthenticated; keep it on a trusted LAN and do not port-forward it to the
internet.

## Prototype grammar

The Rust evaluator currently supports `x`, numeric constants, `pi`, `tau`, `e`,
parentheses, implicit multiplication, `+`, `-`, `*`, `/`, powers, and the
functions `sin`, `cos`, `tan`, `sec`, `csc`, `cot`, `asin`/`arcsin`,
`acos`/`arccos`, `atan`/`arctan`, `sinh`, `cosh`, `tanh`, `asinh`, `acosh`,
`atanh`, `exp`, `ln`, `log`/`log10`, `log2`, `sqrt`, `abs`, `floor`, `ceil`,
`round`, `trunc`, and `sign`. Trigonometric functions use radians. MathLive
fractions, square roots, and named functions are parsed from their LaTeX form.
Unsupported or incomplete expressions show an error instead of being
evaluated as JavaScript.

## Desmos DSL prototype

Select **DSL** in the expression panel to compile a DSL block through Rust
WASM. The compiler preserves the existing `@id [attributes]: LaTeX` syntax,
plain LaTeX lines, `%view`, `%preset`, `%options`, `%settings`, `%note`, and
`%table` declarations. For example:

```text
%view x=(-8,8) y=(-4,10)
@curve [color=blue]: y=sin(x)
@parabola [color=red]: y=x^2
```

The compiler returns structured, line-numbered diagnostics and a graph
document. The native renderer currently supports explicit single-variable
functions only; tables, notes, unsupported LaTeX, and Desmos-only rendering
attributes are reported rather than silently discarded. The production
TypeScript compiler and Desmos reader have not been replaced.

The current native plotting slice has no sliders, implicit curves, inequalities,
persistence, or DSL feature parity beyond the documented prototype subset.
Sampling is bounded and runs in a worker; drawing and viewport interaction use
a high-DPI canvas.

## Checks

```sh
npm test
npm run test:rust
npm run build
```
