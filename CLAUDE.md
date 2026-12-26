# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

All commands run from this directory (`NoteBooks-Calculator`). The workspace rule is to use pnpm everywhere — read `package.json`; do not assume script names.

- `pnpm install` — install dependencies (pnpm 12.18, frozen lockfile in CI)
- `pnpm run dev` — builds the Rust/WASM engine (`scripts/build-wasm.mjs`, requires `cargo` with the `wasm32-unknown-unknown` target) and starts Vite on 127.0.0.1
- `pnpm run build` — `build:wasm && tsc --noEmit && vite build`
- `pnpm run typecheck` — `tsc --noEmit`
- `pnpm test` — `vitest run` over `src/**/*.test.ts`. Run one file: `pnpm test src/engine.test.ts`; filter tests: `pnpm test -t "test name"`
- `pnpm run test:rust` — `cargo test --manifest-path engine/Cargo.toml`

CI (`.github/workflows/ci.yml`) runs a matrix: `rust-test`, `wasm-build`, `ts-check`, `vitest`, `playwright` (build + `test-ui-revamp.test.js` against Chromium), and `size-check` — the gzipped `dist/index.js` must stay under 500 KB.

## Architecture

Two expression engines share one Rust/WASM core.

- **Rust/WASM engine** (`engine/Cargo.toml`, `engine/src/lib.rs`, `engine/src/desmos_dsl.rs`): a math expression parser/evaluator (MathLive LaTeX subset: `x`/`y`, constants, trig/hyperbolic/inverse functions, lists and ranges, reducers, regressions, distributions, piecewise, integrals, user functions) and a native Desmos-style DSL compiler (`@id [attrs]: math`, `%view`, `%settings`, `%table`, `%note`, sliders). `lib.rs` exposes a C ABI over shared WebAssembly memory — `alloc/dealloc` plus `compile_dsl`, `sample_dsl`, `sample`, `sample_surface`, `analyze_expression`, `analyze_3d_expression` — with JSON in/out prefixed by a 4-byte length. `scripts/build-wasm.mjs` builds `wasm32-unknown-unknown --release` and copies `engine.wasm` into `src/`.
- **TypeScript app** (`src/`): `src/plot.ts` owns the 2D canvas plotter and the Three.js 3D renderer, plus worker-based sampling and DSL sampling. `src/main.ts` is the application shell — DOM, mode sidebar (graph-2d/3d, scientific, data, DSL, figure), expression rows with sliders, MathLive loading, figure panel (size/theme/axes/spines/colorbar/styles), GIF animation export, SVG/PDF export. `src/graph-spec.ts` defines Graph Spec v1 (versioned, validated on load, 10 MB cap, embedded table data). Data import (CSV/NumPy with limits, 20+ plot types) lives in `src/data-import.ts` and `src/series.ts`.
- **Modes**: expressions (MathLive rows), DSL (native compiler, single panel), 3D (surfaces on XY/XZ/YZ planes), data (imported tables), scientific keypad. Modes fail with an error boundary and retry button rather than blanking the app.
- **Embedding**: `src/embed.ts` exports `mountCalculator(container, options)` returning a controller (`getGraphSpec`, `applyGraphSpec`, `onGraphChange`, `destroy`, `setMode`, `setExpressions`, `setDsl`, `setTheme`, `setInterfaceTheme`). `src/embed-api.ts` is the versioned `postMessage` protocol (`{ source: "notebooks-calculator", version, id, type, payload }`: `set-mode`, `set-expressions`, `set-dsl`, `set-theme`, `set-interface-theme`, `get-graph-spec`, `apply-graph-spec`). Host: NoteBooks-Local mounts one calculator per `desmos`/`desmos3d` fenced block.

## Conventions

- Tests are colocated: `src/<module>.test.ts` (vitest). `engine.test.ts` mocks `WasmEngine` — keep the mock in sync with the WASM ABI. Rust unit tests live in `engine/src/lib.rs` and `engine/src/desmos_dsl.rs`.
- `src/engine.wasm` is a checked-in build artifact: regenerate with `pnpm run build:wasm` after any Rust change; never hand-edit it.
- `main` is production (workspace rule): work on a task branch, never commit to `main` directly. Each child repo has its own git root — commit here, not in the workspace root.

## Docs to read first

- `README.md` — local dev requirements (Node 20.19+, pnpm, Rust + wasm target), prototype grammar, DSL prototype, graph specs, embedding, figure export, local data import, and the checks section.
- `DSL_SUPPORT.md` — authoritative supported DSL subset and native-only extensions.
- `plans/INDEX.md` and `plans/registry.json` — workspace plan home; CALC-V2 (v2.8 production hardening, complete 2026-12-15). Do not revive or bump the v2 line without CALC-V2 sign-off; see `../plans/calculator-v2.md`.

## Browser testing

Never use the Playwright MCP tools for click-by-click inspection (project rule). Write a single self-contained Node or Python Playwright script that navigates, interacts, asserts, and dumps console errors/screenshot in one pass, run it once via Bash, using an existing local browser binary (`channel: 'chrome'` or system Chromium) rather than `npx playwright install`.
