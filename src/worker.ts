import {
  analyze3DExpression,
  analyzeExpression,
  loadEngine,
  sampleDesmosDsl,
  sampleExpression,
  sampleSurface,
  type DslDiagnostic,
  type NativeGraphDocument,
} from "./engine";
import engineWasmUrl from "./engine.wasm?url";

type ExpressionPlotRequest = {
  kind?: "expressions";
  revision: number;
  expressions: Array<{ id: string; latex: string; visible: boolean }>;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  sampleCount: number;
  sliderValues: Record<string, number>;
  is3d: boolean;
  xLogScale: boolean;
  yLogScale: boolean;
  zLogScale: boolean;
  plane: "xy" | "xz" | "yz";
};

type DslPlotRequest = {
  kind: "desmos-dsl";
  revision: number;
  source: string;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  sampleCount: number;
  sliderValues: Record<string, number>;
  useDocumentBounds: boolean;
  is3d: boolean;
  xLogScale: boolean;
  yLogScale: boolean;
  zLogScale: boolean;
  plane: "xy" | "xz" | "yz";
};

type PlotRequest = ExpressionPlotRequest | DslPlotRequest;

type PlotResult = {
  id: string;
  independentVariable?: "x" | "y";
  plane?: "xy" | "xz" | "yz";
  variables?: string[];
  samples?: Float64Array;
  path?: Float64Array;
  pathKind?: "parametric" | "polar" | "implicit" | "sequence";
  surface?: {
    xValues: Float64Array;
    yValues: Float64Array;
    zValues: Float64Array;
    columns: number;
    rows: number;
  };
  region?: {
    xValues: Float64Array;
    lowerValues: Float64Array;
    upperValues: Float64Array;
    lowerBoundary: boolean;
    upperBoundary: boolean;
    lowerInclusive: boolean;
    upperInclusive: boolean;
  };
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

const enginePromise = loadEngine(engineWasmUrl);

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
        request.yMin,
        request.yMax,
        request.sampleCount,
        request.sliderValues,
        request.useDocumentBounds,
        {
          is3d: request.is3d,
          xLogScale: request.xLogScale,
          yLogScale: request.yLogScale,
          zLogScale: request.zLogScale,
          plane: request.plane,
        },
      );
      const results: PlotResult[] = result.ok
        ? [
            ...result.samples.map(({ id, independentVariable, values }) => ({
              id,
              independentVariable,
              plane:
                result.output.expressions.find((expression) => expression.id === id)?.plane ??
                request.plane,
              samples: Float64Array.from(values, (value) => value ?? Number.NaN),
            })),
            ...(result.paths ?? []).map(({ id, kind, points }) => ({
              id,
              pathKind: kind,
              path: Float64Array.from(
                points.flatMap((point) => point ? [point.x, point.y] : [Number.NaN, Number.NaN]),
              ),
              plane:
                result.output.expressions.find((expression) => expression.id === id)?.plane ??
                request.plane,
            })),
            ...(result.surfaces ?? []).map(({ id, xValues, yValues, zValues }) => ({
              id,
              plane: "xy" as const,
              surface: {
                xValues: Float64Array.from(xValues),
                yValues: Float64Array.from(yValues),
                zValues: Float64Array.from(zValues, (value) => value ?? Number.NaN),
                columns: xValues.length,
                rows: yValues.length,
              },
            })),
            ...(result.regions ?? []).map((region) => ({
              id: region.id,
              region: {
                xValues: Float64Array.from(region.xValues),
                lowerValues: Float64Array.from(
                  region.lowerValues,
                  (value) => value ?? Number.NaN,
                ),
                upperValues: Float64Array.from(
                  region.upperValues,
                  (value) => value ?? Number.NaN,
                ),
                lowerBoundary: region.lowerBoundary,
                upperBoundary: region.upperBoundary,
                lowerInclusive: region.lowerInclusive,
                upperInclusive: region.upperInclusive,
              },
            })),
          ]
        : [];
      const transfer = results.flatMap((item) =>
        [
          ...(item.samples ? [item.samples.buffer as ArrayBuffer] : []),
          ...(item.path ? [item.path.buffer as ArrayBuffer] : []),
          ...(item.surface
            ? [
                item.surface.xValues.buffer as ArrayBuffer,
                item.surface.yValues.buffer as ArrayBuffer,
                item.surface.zValues.buffer as ArrayBuffer,
              ]
            : []),
          ...(item.region
            ? [
                item.region.xValues.buffer as ArrayBuffer,
                item.region.lowerValues.buffer as ArrayBuffer,
                item.region.upperValues.buffer as ArrayBuffer,
              ]
            : []),
        ],
      );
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
        const analysis = request.is3d
          ? analyze3DExpression(engine, expression.latex)
          : { ...analyzeExpression(engine, expression.latex), kind: "curve" as const };
        if (!expression.visible) {
          results.push({ id: expression.id, variables: analysis.variables });
          continue;
        }
        const variableValues: Record<string, number> = {};
        for (const name of analysis.variables) {
          variableValues[name] = request.sliderValues[name] ?? 1;
        }
        if (analysis.kind === "surface") {
          const columns = 64;
          const rows = 64;
          const zValues = sampleSurface(
            engine,
            expression.latex,
            request.xMin,
            request.xMax,
            request.yMin,
            request.yMax,
            columns,
            rows,
            variableValues,
            request.xLogScale,
            request.yLogScale,
          );
          const xValues = Float64Array.from({ length: columns }, (_, index) =>
            request.xLogScale
              ? 10 ** (Math.log10(request.xMin) +
                ((Math.log10(request.xMax) - Math.log10(request.xMin)) * index) / (columns - 1))
              : request.xMin + ((request.xMax - request.xMin) * index) / (columns - 1),
          );
          const yValues = Float64Array.from({ length: rows }, (_, index) =>
            request.yLogScale
              ? 10 ** (Math.log10(request.yMin) +
                ((Math.log10(request.yMax) - Math.log10(request.yMin)) * index) / (rows - 1))
              : request.yMin + ((request.yMax - request.yMin) * index) / (rows - 1),
          );
          for (let index = 0; index < zValues.length; index += 1) {
            if (request.zLogScale && zValues[index] <= 0) zValues[index] = Number.NaN;
          }
          results.push({
            id: expression.id,
            variables: analysis.variables,
            surface: { xValues, yValues, zValues, columns, rows },
          });
          continue;
        }
        const xAxisLog = request.plane === "yz" ? request.yLogScale : request.xLogScale;
        const yAxisLog = request.plane === "xy" ? request.yLogScale : request.zLogScale;
        const { values, independentVariable } = sampleExpression(
          engine,
          expression.latex,
          request.xMin,
          request.xMax,
          request.yMin,
          request.yMax,
          request.sampleCount,
          variableValues,
          xAxisLog,
          yAxisLog,
        );
        results.push({
          id: expression.id,
          variables: analysis.variables,
          independentVariable,
          samples: values,
          plane: request.plane,
        });
      } catch (error) {
        results.push({
          id: expression.id,
          error: error instanceof Error ? error.message : "The expression could not be graphed.",
        });
      }
    }
    const transfer = results.flatMap((result) =>
      result.samples
        ? [result.samples.buffer as ArrayBuffer]
        : result.path
          ? [result.path.buffer as ArrayBuffer]
          : result.surface
            ? [
                result.surface.xValues.buffer as ArrayBuffer,
                result.surface.yValues.buffer as ArrayBuffer,
                result.surface.zValues.buffer as ArrayBuffer,
              ]
          : [],
    );
    self.postMessage({ revision: request.revision, results }, { transfer });
  } catch (error) {
    self.postMessage({
      revision: request.revision,
      fatalError: error instanceof Error ? error.message : "The math engine could not start.",
    });
  }
});
