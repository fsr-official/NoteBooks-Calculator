# Production Graphing Calculator Plan

## Goal

Build a standalone, browser-based graphing calculator with its own parser, evaluator, and renderer. It must not depend on the Desmos API. Use the existing Desmos DSL and authored graphs as product requirements and migration fixtures, not as the calculator's internal data model.

## Confirmed product decisions

- Ship the standalone calculator first. Keep the existing NoteBooks reader stable until a native replacement passes its migration gates.
- Use a TypeScript browser UI and a Rust math core compiled to WebAssembly.
- Deliver a production-ready 2D calculator before beginning 3D.
- Do not add graph persistence, accounts, cloud sync, or sharing to v1.
- 3D and NoteBooks production migration are later phases; neither is a v1 release blocker.

## Current baseline

- `mathquill/` contains the MathQuill editor source. MathQuill edits and displays math; it is not the parser, evaluator, or renderer.
- `desmos/` is a local research harness that compiles the DSL and exercises the Desmos API. It is not a native graphing-calculator prototype.
- The Framework's production path compiles `desmos`/`desmos3d` blocks and loads Desmos through server routes. Its current reader also checks API-reported expression errors.
- The sandbox compiler copies differ from the current Framework compilers, and the sandbox and production API script versions differ. Do not treat the sandbox as the canonical compiler or as proof of native-calculator behavior.
- There is no native parser, evaluator, graph renderer, or root package manifest in this repository yet.
- Preserve the existing `mathquill/` and `desmos/` directories as-is while bootstrapping the app. Inspect their licenses and ownership before moving or replacing files.

## Architecture principles

1. Keep the app's expression AST and graph document model independent of Desmos JSON/API state.
2. Keep math evaluation deterministic and sandboxed: parse a defined grammar; never evaluate user input as JavaScript.
3. Keep UI, input-editor integration, math engine, viewport transforms, and rendering behind narrow interfaces.
4. Run expensive sampling in a Web Worker. Send batches to WASM and return typed buffers; do not call across the JS/WASM boundary once per sample.
5. Keep Rust portable: the same crate must support native Rust tests and a browser WASM build.
6. Make unsupported syntax and numeric failures visible and located; never silently draw a misleading graph.
7. Release feature slices only after tests cover the parser/evaluator and the actual browser interaction.

## Phases

### Phase 0 - Product inventory and architecture decisions

**Purpose:** Turn the existing DSL and notes into a testable scope, and resolve the editor/parser boundary before committing to an implementation.

- Inventory production `desmos` and `desmos3d` blocks across the relevant content repositories. Record syntax, capabilities used, edge cases, and which blocks are actively rendered.
- Group the 2D inventory into v1 requirements: explicit functions, named expressions, slider variables, points, styling, graph bounds, tables/data, parametric or polar forms, and any required implicit equations or inequalities.
- Create a feature matrix mapping each DSL construct to a native graph-model concept. Mark unsupported or deferred constructs explicitly.
- Decide the canonical input representation and editor adapter. Spike MathQuill's LaTeX/text output against real examples (fractions, roots, implicit multiplication, functions, subscripts, piecewise expressions); compare MathLive only if the MathQuill adapter cannot meet the required grammar or accessibility needs.
- Choose and document the standalone app shell and build/test commands. Default assumption: a small TypeScript browser app, not a dependency on the Framework app.
- Define v1 browser support, input/keyboard behavior, accessibility target, performance budgets, and release criteria.
- Review MathQuill's MPL-2.0 terms and required notices before bundling or changing its source.

**Tests / evidence**

- An inventory report links every sampled production block to a DSL feature and a planned test fixture.
- A small editor-to-parser spike demonstrates round-trip behavior for representative input; unsupported input produces an explicit diagnostic.
- The app can be built reproducibly without loading Desmos scripts or requiring `DESMOS_API_KEY`.

**Gate:** Agree on the supported v1 grammar and decide whether the existing MathQuill source is retained, replaced, or wrapped. Do not start broad feature work before this decision.

### Phase 1 - Repository foundation and Rust/WASM vertical slice

**Purpose:** Prove that the chosen Rust toolchain works in both native tests and the browser before the graph engine grows.

- Add an isolated Rust crate for parsing, typed AST construction, validation, and numeric evaluation. Keep browser-specific rendering out of the crate.
- Define versioned, serializable request/result types and structured diagnostics (code, message, source span, expression ID).
- Build the crate for native Rust and WASM using the selected `wasm-bindgen`/`wasm-pack` workflow. Keep generated WASM artifacts reproducible rather than hand-edited.
- Add a minimal TypeScript adapter that loads the WASM module and calls it with a complete expression/batch, not one function call per plotted point.
- Prove JS/WASM input and result types, error handling, cancellation strategy, and transfer of `Float64Array` buffers.
- Establish baseline timing for a simple curve in both native/WASM and a small JS reference evaluator. Rust is part of the planned core, but performance claims must come from measurements.

**Tests**

- `cargo fmt --check`, `cargo clippy`, and `cargo test` on the native crate.
- WASM build smoke test and browser test proving that a known expression returns the expected samples.
- Native-vs-WASM parity tests for values, non-finite results, and diagnostics.
- TypeScript typecheck and a test that confirms no Desmos network/API dependency is requested by the calculator app.

**Gate:** Native tests and browser WASM smoke tests pass in CI with a clean install.

### Phase 2 - Expression grammar and safe evaluator

**Purpose:** Define the calculator's semantics and produce useful values/errors independent of the UI.

- Implement a documented grammar for numeric literals, constants, variables, unary operators, arithmetic, exponentiation, parentheses, and the agreed standard functions.
- Support the v1 expression forms selected in Phase 0: for example `y=f(x)`, bare `f(x)`, assignments/slider variables, points, and named functions.
- Specify precedence, associativity, implicit multiplication, degree/radian behavior, function arity, variable binding, and domain-error behavior.
- Add limits for input length, token count, AST depth, evaluation budget, and number of plotted expressions.
- Evaluate to numeric values and return explicit results for divide-by-zero, invalid domains, overflow, unknown symbols, and malformed/incomplete input.
- Keep LaTeX conversion at a dedicated boundary. The parser must not treat raw MathQuill text as trusted evaluator syntax without normalization and validation.

**Tests**

- Unit tests for every grammar production, precedence boundary, implicit-multiplication decision, and invalid form.
- Property/fuzz tests for parser termination, bounded AST depth, finite-result handling, and never panicking on arbitrary input.
- Golden fixtures derived from the agreed DSL inventory, including MathQuill-generated input where applicable.
- Tests establish that strings resembling JavaScript, function calls outside the grammar, and property access are rejected.

**Gate:** The supported grammar is documented and every accepted or rejected form has a diagnostic test.

### Phase 3 - 2D graph model and coordinate system

**Purpose:** Define one stable internal model and the viewport math used by both rendering and interaction.

- Model expressions, visibility, color/style, parameters/sliders, viewport, and source diagnostics without using Desmos API field names.
- Implement tested world-to-screen and screen-to-world transforms, aspect ratio behavior, units-per-pixel, clipping, and viewport constraints.
- Choose and document grid/tick spacing, axis labels, and behavior around the origin and extreme zoom levels.
- Implement resizing and device-pixel-ratio handling without changing graph coordinates unexpectedly.

**Tests**

- Property tests for transform/inverse-transform consistency and pan/zoom invariants.
- Tests for zero-size containers, extreme bounds, non-finite coordinates, and aspect-ratio changes.
- Browser tests verify the canvas resizes without blur or viewport jumps.

**Gate:** Coordinate transforms are independently tested before graph sampling or pointer interactions depend on them.

### Phase 4 - 2D explicit-function renderer

**Purpose:** Deliver the first genuinely native graph, with predictable quality around poles and discontinuities.

- Render axes, grid, ticks, and multiple `y=f(x)` curves to a high-DPI canvas.
- Implement viewport sampling, clipping, invalid-value gaps, and discontinuity protection so asymptotes are not drawn as false connecting lines.
- Add adaptive refinement where the initial screen-space sample is not sufficient; cap work per frame.
- Keep evaluation/sampling in the Rust/WASM worker and drawing on the browser main thread.
- Use versioned worker messages, stale-request cancellation, and transfer buffers to keep typing/pan/zoom responsive.

**Tests**

- Numeric and geometry tests for lines, polynomials, trig curves, roots, discontinuities, clipping, and out-of-range values.
- Visual regression fixtures for representative views and viewport sizes.
- Browser performance tests measure first render, typing responsiveness, pan/zoom responsiveness, and worker cancellation.
- A graph update cannot overwrite a newer expression/viewport result with stale worker output.

**Gate:** Required 2D curves render correctly in target browsers, including deliberate discontinuity fixtures, within the agreed interaction budget.

### Phase 5 - 2D editor and interactive calculator UX

**Purpose:** Make the graph engine usable as a calculator rather than a rendering demo.

- Build the expression list: add, edit, reorder if needed, hide/show, delete, and assign stable IDs/colors.
- Integrate the selected math editor behind an adapter. Preserve cursor/edit state while updating expressions; do not re-create the editor on every graph redraw.
- Add slider controls for supported scalar parameters, with min/max/step validation and smooth graph updates.
- Add pointer pan, wheel/pinch zoom, reset/home, keyboard navigation, and appropriate focus behavior.
- Provide visible parse/evaluation errors next to the relevant expression and accessible labels/status announcements.
- Make the layout usable on narrow/mobile screens and support reduced motion where applicable.
- Do not add persistence in v1: calculator state is session-only and resets on reload.

**Tests**

- Component/unit tests for expression row lifecycle, slider bounds, errors, focus, and keyboard operations.
- Browser E2E: enter a function, add a second expression, hide/delete one, adjust a slider, pan, zoom, reset, and recover from invalid syntax.
- Accessibility checks for keyboard-only use, labels, focus order, contrast, and screen-reader error/status text.
- Responsive browser tests at agreed mobile/tablet/desktop breakpoints.

**Gate:** A user can perform the core workflow with keyboard and pointer, and no edit or slider interaction blocks the UI.

### Phase 6 - Remaining v1 2D mathematics and content compatibility

**Purpose:** Implement the 2D feature set justified by the real note corpus rather than cloning every Desmos feature by default.

- Add the selected forms from the inventory, likely including parametric and polar curves, data points/tables, and 2D vector/point display.
- If required for v1, implement implicit curves and inequalities using a tested grid algorithm (for example marching squares) with adaptive refinement and bounded work. Keep this separate from explicit-function sampling.
- Add numerical tools such as roots, intersections, or integrals only when included in the agreed v1 feature matrix; keep algorithms and precision/error behavior explicit.
- Add an importer/adapter from the supported 2D DSL subset into the app's internal graph model. Raw DSL/LaTeX is input to a conversion boundary, not the native graph state.
- Report unsupported DSL constructs as actionable migration errors; never silently omit them.

**Tests**

- Unit and property tests for each new geometry/evaluation mode, including degenerate and boundary cases.
- Golden tests against a reviewed corpus of production 2D blocks. Compare graph semantics and critical values, not Desmos JSON.
- Browser visual tests for parametric/polar paths, data points, and any implicit/inequality rendering selected for v1.
- Import tests prove stable IDs, slider definitions, bounds, styles, and diagnostics survive conversion.

**Gate:** Every production 2D block selected for migration has a native fixture and a reviewed rendering result.

### Phase 7 - 2D production hardening and v1 release

**Purpose:** Release the standalone 2D app safely and establish ongoing quality checks.

- Complete browser/device matrix, keyboard/accessibility checks, memory/resource limits, and error-boundary behavior.
- Add worker timeouts/cancellation and expression/point-count caps; define behavior when resource limits are reached.
- Review dependencies, licenses, generated WASM, source maps, content security policy, and deployment configuration.
- Ensure user expressions never reach `eval`, `new Function`, or an unintended network/service endpoint.
- Add CI for Rust native tests, WASM build, TypeScript checks/lint, unit tests, browser E2E, and production build.
- Document supported syntax and known limitations in user-facing help.
- Deploy the standalone app without Desmos API routes, API keys, or third-party calculator scripts.

**Tests / release evidence**

- CI is green from a clean checkout and deployment artifact is reproducible.
- Playwright E2E and accessibility suite pass in supported browsers.
- Performance and resource-budget checks pass on a representative low-powered device.
- Network inspection confirms no Desmos API request or API key is required.
- Release checklist includes rollback for the standalone deployment; production Notes remain unchanged.

**Gate:** Product owner signs off on feature matrix, accessible interaction, error handling, performance, and deployment evidence.

### Phase 8 - Staged NoteBooks 2D migration

**Purpose:** Reuse the native calculator in NoteBooks only after the standalone 2D implementation is reliable.

- Review the complete production 2D DSL corpus and map each construct to the native importer/model.
- Keep the existing DSL compiler and Desmos renderer intact while preparing a separate integration adapter. Do not silently change Markdown rendering semantics.
- Propose the Framework/Developers changes separately and get the required approval before changing the MDX pipeline or reader.
- Add an opt-in/controlled migration path for 2D blocks, with clear errors and a rollback path during rollout.
- Compare native output against reviewed fixtures and expected mathematical behavior; avoid treating Desmos state JSON as the oracle.
- Migrate only blocks that pass; leave unsupported blocks on the existing path until explicitly approved for removal.

**Tests**

- Cross-repository corpus tests for every migrated 2D block and regression tests for existing block rendering.
- Reader E2E covers initialization, errors, cleanup/navigation, theme, resize, and no stale graphs.
- Deployment smoke test verifies the native reader path works without a Desmos key for migrated content.
- Rollback test proves existing content remains readable during staged rollout.

**Gate:** No 2D production content is cut over without corpus coverage, review, and a tested rollback.

### Phase 9 - 3D requirements and technical spike

**Purpose:** Begin 3D only after 2D v1 is stable; settle rendering and math scope before implementation.

- Audit actual `desmos3d` blocks and prioritize vectors, points, axes, parametric curves/surfaces, bounds, and other demonstrated needs.
- Select a native rendering path (WebGL2 or an appropriate browser rendering library) through a small tested spike. Keep the math model separate from the 3D renderer.
- Specify camera, coordinate conventions, clipping, depth behavior, picking/dragging, and low-end-device behavior.
- Decide whether 3D math sampling stays in the Rust/WASM worker and what geometry/buffer representation crosses to the renderer.
- Defer implicit 3D surfaces and advanced visualization unless required by the content inventory and performance evidence.

**Tests / evidence**

- Browser/device spike renders one point, vector, curve, and bounded surface without calling Desmos.
- Record compatibility, accessibility, memory, and performance constraints before approving full 3D work.

**Gate:** Approve a bounded 3D feature matrix and renderer design. 3D remains out of v1 until then.

### Phase 10 - Native 3D implementation

**Purpose:** Add the approved 3D subset with a tested Rust math path and native rendering.

- Implement 3D expressions and geometry generation for the approved points, vectors, axes, curves, and surfaces.
- Add camera controls, viewport bounds, resize handling, depth-aware picking, and interaction affordances required by the feature matrix.
- Keep geometry generation bounded and cancellable; avoid blocking the UI during expensive surfaces.
- Surface unsupported expressions and device/GPU limitations in the relevant graph block.

**Tests**

- Rust tests for 3D coordinate transforms and generated geometry, including degeneracies.
- WASM/native parity tests and worker cancellation/resource-limit tests.
- Browser visual, interaction, resize, and device-loss tests across supported browsers/devices.
- Performance and memory budgets for representative large surfaces.

**Gate:** All approved 3D fixtures render and interact correctly on supported devices with explicit fallback/errors elsewhere.

### Phase 11 - NoteBooks 3D migration and Desmos retirement

**Purpose:** Complete the transition without leaving unsupported production content behind.

- Extend the DSL-to-native adapter for the approved 3D subset and produce migration diagnostics for unsupported constructs.
- Migrate 3D note blocks behind a separate rollout gate; retain the old renderer until the full required corpus passes.
- Review and approve any Framework/Developers pipeline or reader modifications before implementation.
- Remove Desmos API routes/dependencies and secret configuration only after the required 2D and 3D content has passed native parity and rollout checks.
- Update operational documentation and ensure future content is authored against the native graph model/adapter.

**Tests / release evidence**

- Full 2D/3D content corpus passes parser, semantic, and browser rendering checks.
- Reader navigation/cleanup, theme, error reporting, and rollback paths pass E2E.
- Production build and deployment operate with no Desmos API key or Desmos script request.
- No active production content depends on an unsupported DSL feature at cutover.

**Gate:** Do not decommission the existing Desmos-backed path until all required content has an approved native rendering and rollback plan.

## Deferred beyond the first 2D release

- 3D (Phases 9-11).
- Saving, export/import, share links, accounts, cloud sync, and collaboration.
- Regression/statistics, symbolic algebra, CAS, and advanced numerical analysis unless prioritized by product evidence.
- GPU expression evaluation or a second optimized backend until profiling proves the Rust/WASM worker is insufficient.

## Definition of production-ready

- Supported grammar and feature matrix are documented and match behavior.
- Inputs are safely parsed with bounded work and explicit diagnostics.
- Rust native and WASM behavior agree on the tested corpus.
- UI remains responsive under the published expression/sample limits.
- Core workflows work by keyboard and pointer on supported screen sizes.
- Accessibility, browser compatibility, error recovery, and deployment checks pass in CI.
- The v1 app makes no Desmos API calls and requires no Desmos API key.
- No graph persistence is implied: reload/reset behavior is documented.
