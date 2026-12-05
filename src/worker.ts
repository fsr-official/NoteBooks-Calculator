import {
  loadEngine,
  sampleDesmosDsl,
  sampleExpression,
  type DslDiagnostic,
  type NativeGraphDocument,
} from "./engine";

type ExpressionPlotRequest = {
  kind?: "expressions";
  revision: number;
  expressions: Array<{ id: string; latex: string }>;
  xMin: number;
  xMax: number;
  sampleCount: number;
};

type DslPlotRequest = {
  kind: "desmos-dsl";
  revision: number;
  source: string;
  xMin: number;
  xMax: number;
  sampleCount: number;
};

type PlotRequest = ExpressionPlotRequest | DslPlotRequest;

type PlotResult = {
  id: string;
  samples?: Float64Array;
  error?: string;
};

type WorkerResult = {
  revision: number;
  results?: PlotResult[];
  fatalError?: string;
  dslMode?: boolean;
  graph?: NativeGraphDocument;
  dslDiagnostics?: DslDiagnostic[];
};

const enginePromise = loadEngine(new URL("../engine.wasm", self.location.href).href);

self.addEventListener("message", async (event: MessageEvent<PlotRequest>) => {
  const request = event.data;
  try {
    const engine = await enginePromise;
    if (request.kind === "desmos-dsl") {
      const result = sampleDesmosDsl(
        engine,
        request.source,
        request.xMin,
        request.xMax,
        request.sampleCount,
      );
      const results = result.ok
        ? result.samples.map(({ id, values }) => ({
            id,
            samples: Float64Array.from(values, (value) => value ?? Number.NaN),
          }))
        : [];
      const transfer = results.map((item) => item.samples.buffer as ArrayBuffer);
      self.postMessage(
        {
          revision: request.revision,
          dslMode: true,
          graph: result.ok ? result.output : undefined,
          dslDiagnostics: result.diagnostics,
          results,
        } satisfies WorkerResult,
        { transfer },
      );
      return;
    }

    const results: PlotResult[] = [];
    for (const expression of request.expressions) {
      try {
        const samples = sampleExpression(
          engine,
          expression.latex,
          request.xMin,
          request.xMax,
          request.sampleCount,
        );
        results.push({ id: expression.id, samples });
      } catch (error) {
        results.push({
          id: expression.id,
          error: error instanceof Error ? error.message : "The expression could not be graphed.",
        });
      }
    }
    const transfer = results.flatMap((result) =>
      result.samples ? [result.samples.buffer as ArrayBuffer] : [],
    );
    self.postMessage({ revision: request.revision, results }, { transfer });
  } catch (error) {
    self.postMessage({
      revision: request.revision,
      fatalError: error instanceof Error ? error.message : "The math engine could not start.",
    });
  }
});
