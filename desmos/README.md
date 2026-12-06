# Desmos DSL Sandbox

A localhost-only test page for the custom Desmos 2D and 3D syntax. It uses local copies of the framework compilers and sends compiled graph state to the Desmos calculator for preview.

Requires Node.js 22.18 or newer.

## Run it

From this directory:

```sh
pnpm install
pnpm run dev
```

Open <http://127.0.0.1:4173>, choose **Desmos 2D** or **Desmos 3D**, select one of the multi-feature examples, and press **Render graph**. Use **Check syntax** to compile without contacting Desmos. After rendering, **State audit** compares compiled expression IDs, content, known fields, table columns, settings, and viewport bounds with the actual `getState()` response. **Calculator state** shows the raw response and lets you copy or download it as JSON. Extra state entries are informational; missing/changed content and fields are reported separately.

The playground currently includes three examples for each renderer. Render-time API warnings are shown separately from compiler diagnostics. The 3D calculator does not expose a `setCamera()` method in the tested API build, so `%camera` is reported as unapplied rather than being presented as successful. The tested 3D API also drops surface `domain`, `surface`, `mesh`, and `arrowSize` fields and ignores `showZAxis`, `showPlane`, and `zAxisLabel`; the compiler now rejects these rather than silently sending ineffective state. Use `uDomain`/`vDomain` for parametric surfaces; they map to the 3D API's separate u/v domain fields. The 3D API currently drops the upper `sliderBounds.max` value; this remains visible as a state-audit warning in the helix example.

The audit also reads Desmos' `expressionAnalysis` after it becomes available and reports expression errors alongside state mismatches. This is limited to errors the API exposes; settings absent from the returned state are marked unverifiable rather than assumed to have been ignored. Synchronous API warnings remain visible in the render diagnostics.

The local server reads `DESMOS_API_KEY` from `.env.local` and proxies the Desmos v1.11 calculator script. The key stays server-side; do not copy it into browser code or share the development server. The server binds to `127.0.0.1`.

The compiler source is copied from `NoteBooks-Framework/src/lib/` so it can be tested independently here. If compiler changes are made in the framework, copy the updated `desmos-2d.ts` and `desmos-3d.ts` into `src/lib/` before comparing behavior.

The 3D DSL is experimental. A successful compile does not prove that every generated field is preserved; review both the state audit and API warnings before treating fields as supported. Run the playground's local audit tests with `pnpm test`.
