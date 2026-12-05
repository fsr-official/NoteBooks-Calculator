export type WasmEngine = {
  memory: WebAssembly.Memory;
  alloc: (byteLength: number) => number;
  dealloc: (pointer: number, byteLength: number) => void;
  compile_dsl: (sourcePointer: number, sourceLength: number) => number;
  sample_dsl: (
    sourcePointer: number,
    sourceLength: number,
    xMin: number,
    xMax: number,
    sampleCount: number,
  ) => number;
  sample: (
    expressionPointer: number,
    expressionLength: number,
    xMin: number,
    xMax: number,
    outputPointer: number,
    sampleCount: number,
  ) => number;
};

export type GraphExpression = {
  id: string;
  latex?: string;
  type?: "expression" | "text" | "table";
  color?: string;
  hidden?: boolean;
  [key: string]: unknown;
};

export type GraphDocument = {
  expressions: GraphExpression[];
  options?: Record<string, boolean>;
  settings?: Record<string, string | boolean>;
  bounds?: { left: number; right: number; bottom: number; top: number };
};

export type DslDiagnostic = {
  phase: string;
  severity: string;
  code: string;
  message: string;
  line: number;
  col: number;
  id?: string;
  field?: string;
};

export type DesmosDslCompileResult =
  | { ok: true; output: GraphDocument; diagnostics: DslDiagnostic[] }
  | { ok: false; diagnostics: DslDiagnostic[] };

export type NativeGraphDocument = {
  expressions: Array<{
    id: string;
    latex: string;
    color?: string;
    visible: boolean;
  }>;
  bounds?: { left: number; right: number; bottom: number; top: number };
};

export type NativeDslSampleResult =
  | {
      ok: true;
      output: NativeGraphDocument;
      samples: Array<{ id: string; values: Array<number | null> }>;
      diagnostics: DslDiagnostic[];
    }
  | { ok: false; samples: []; diagnostics: DslDiagnostic[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDiagnostic(value: unknown): value is DslDiagnostic {
  return (
    isRecord(value) &&
    typeof value.phase === "string" &&
    typeof value.severity === "string" &&
    typeof value.code === "string" &&
    typeof value.message === "string" &&
    typeof value.line === "number" &&
    typeof value.col === "number" &&
    (value.id === undefined || typeof value.id === "string") &&
    (value.field === undefined || typeof value.field === "string")
  );
}

function isGraphDocument(value: unknown): value is GraphDocument {
  if (!isRecord(value) || !Array.isArray(value.expressions)) return false;
  if (
    !value.expressions.every(
      (expression) => isRecord(expression) && typeof expression.id === "string",
    )
  ) {
    return false;
  }
  if (
    value.options !== undefined &&
    (!isRecord(value.options) ||
      !Object.values(value.options).every((option) => typeof option === "boolean"))
  ) {
    return false;
  }
  if (
    value.settings !== undefined &&
    (!isRecord(value.settings) ||
      !Object.values(value.settings).every(
        (setting) => typeof setting === "string" || typeof setting === "boolean",
      ))
  ) {
    return false;
  }
  if (value.bounds !== undefined) {
    const bounds = value.bounds;
    if (
      !isRecord(bounds) ||
      !["left", "right", "bottom", "top"].every(
        (key) => typeof bounds[key] === "number",
      )
    ) {
      return false;
    }
  }
  return true;
}

function isNativeGraphDocument(value: unknown): value is NativeGraphDocument {
  if (
    !isRecord(value) ||
    !Array.isArray(value.expressions) ||
    !value.expressions.every(
      (expression) =>
        isRecord(expression) &&
        typeof expression.id === "string" &&
        typeof expression.latex === "string" &&
        typeof expression.visible === "boolean" &&
        (expression.color === undefined || typeof expression.color === "string"),
    )
  ) {
    return false;
  }
  if (value.bounds === undefined) return true;
  const bounds = value.bounds;
  return (
    isRecord(bounds) &&
    ["left", "right", "bottom", "top"].every(
      (key) => typeof bounds[key] === "number",
    )
  );
}

function isNativeDslSampleResult(value: unknown): value is NativeDslSampleResult {
  if (
    !isRecord(value) ||
    typeof value.ok !== "boolean" ||
    !Array.isArray(value.samples) ||
    !Array.isArray(value.diagnostics) ||
    !value.diagnostics.every(isDiagnostic)
  ) {
    return false;
  }
  if (!value.ok) return value.samples.length === 0;
  return (
    isNativeGraphDocument(value.output) &&
    value.samples.every(
      (sample) =>
        isRecord(sample) &&
        typeof sample.id === "string" &&
        Array.isArray(sample.values) &&
        sample.values.every(
          (number) => number === null || (typeof number === "number" && Number.isFinite(number)),
        ),
    )
  );
}

function parseDslCompileResult(value: unknown): DesmosDslCompileResult {
  if (
    !isRecord(value) ||
    typeof value.ok !== "boolean" ||
    !Array.isArray(value.diagnostics) ||
    !value.diagnostics.every(isDiagnostic)
  ) {
    throw new Error("The Rust DSL compiler returned an invalid response.");
  }
  if (value.ok) {
    if (!isGraphDocument(value.output)) {
      throw new Error("The Rust DSL compiler returned an invalid graph document.");
    }
    return { ok: true, output: value.output, diagnostics: value.diagnostics };
  }
  return { ok: false, diagnostics: value.diagnostics };
}

export async function loadEngine(url: string): Promise<WasmEngine> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load the math engine (${response.status}).`);
  }
  const { instance } = await WebAssembly.instantiateStreaming(response, {});
  const exports = instance.exports as unknown as Partial<WasmEngine>;
  if (
    !(exports.memory instanceof WebAssembly.Memory) ||
    typeof exports.alloc !== "function" ||
    typeof exports.dealloc !== "function" ||
    typeof exports.compile_dsl !== "function" ||
    typeof exports.sample_dsl !== "function" ||
    typeof exports.sample !== "function"
  ) {
    throw new Error("The math engine exports are incomplete.");
  }
  return exports as WasmEngine;
}

export function compileDesmosDsl(
  engine: WasmEngine,
  source: string,
): DesmosDslCompileResult {
  const encoded = new TextEncoder().encode(source);
  const sourcePointer = engine.alloc(encoded.length);
  let resultPointer = 0;
  let resultByteLength: number | undefined;

  try {
    new Uint8Array(engine.memory.buffer, sourcePointer, encoded.length).set(encoded);
    resultPointer = engine.compile_dsl(sourcePointer, encoded.length);
    if (!resultPointer) {
      throw new Error("The Rust DSL compiler could not allocate its result.");
    }
    const dataView = new DataView(engine.memory.buffer, resultPointer, 4);
    const jsonLength = dataView.getUint32(0, true);
    resultByteLength = jsonLength + 4;
    if (resultByteLength > engine.memory.buffer.byteLength - resultPointer) {
      throw new Error("The Rust DSL compiler returned an invalid result length.");
    }
    const bytes = new Uint8Array(engine.memory.buffer, resultPointer + 4, jsonLength);
    const decoded: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return parseDslCompileResult(decoded);
  } finally {
    if (resultPointer && resultByteLength !== undefined) {
      engine.dealloc(resultPointer, resultByteLength);
    }
    engine.dealloc(sourcePointer, encoded.length);
  }
}

export function sampleDesmosDsl(
  engine: WasmEngine,
  source: string,
  xMin: number,
  xMax: number,
  sampleCount: number,
): NativeDslSampleResult {
  const encoded = new TextEncoder().encode(source);
  const sourcePointer = engine.alloc(encoded.length);
  let resultPointer = 0;
  let resultByteLength: number | undefined;

  try {
    new Uint8Array(engine.memory.buffer, sourcePointer, encoded.length).set(encoded);
    resultPointer = engine.sample_dsl(
      sourcePointer,
      encoded.length,
      xMin,
      xMax,
      sampleCount,
    );
    if (!resultPointer) {
      throw new Error("The Rust DSL compiler could not allocate its result.");
    }
    const dataView = new DataView(engine.memory.buffer, resultPointer, 4);
    const jsonLength = dataView.getUint32(0, true);
    resultByteLength = jsonLength + 4;
    if (resultByteLength > engine.memory.buffer.byteLength - resultPointer) {
      throw new Error("The Rust DSL compiler returned an invalid result length.");
    }
    const bytes = new Uint8Array(engine.memory.buffer, resultPointer + 4, jsonLength);
    const decoded: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!isNativeDslSampleResult(decoded)) {
      throw new Error("The native graph compiler returned an invalid response.");
    }
    return decoded;
  } finally {
    if (resultPointer && resultByteLength !== undefined) {
      engine.dealloc(resultPointer, resultByteLength);
    }
    engine.dealloc(sourcePointer, encoded.length);
  }
}

export function sampleExpression(
  engine: WasmEngine,
  expression: string,
  xMin: number,
  xMax: number,
  sampleCount: number,
): Float64Array {
  const encoded = new TextEncoder().encode(expression);
  const expressionPointer = engine.alloc(encoded.length);
  const outputByteLength = sampleCount * Float64Array.BYTES_PER_ELEMENT;
  const outputAllocationLength = outputByteLength + Float64Array.BYTES_PER_ELEMENT - 1;
  const outputAllocation = engine.alloc(outputAllocationLength);
  const outputPointer = Math.ceil(outputAllocation / Float64Array.BYTES_PER_ELEMENT) *
    Float64Array.BYTES_PER_ELEMENT;

  try {
    new Uint8Array(engine.memory.buffer, expressionPointer, encoded.length).set(encoded);
    const errorCode = engine.sample(
      expressionPointer,
      encoded.length,
      xMin,
      xMax,
      outputPointer,
      sampleCount,
    );
    if (errorCode !== 0) {
      throw new Error(
        errorCode === 3
          ? "The graph range is invalid."
          : "This expression is incomplete or not supported yet.",
      );
    }
    return new Float64Array(engine.memory.buffer, outputPointer, sampleCount).slice();
  } finally {
    engine.dealloc(outputAllocation, outputAllocationLength);
    engine.dealloc(expressionPointer, encoded.length);
  }
}
