import { describe, expect, it, vi } from "vitest";
import { sampleDesmosDsl, sampleExpression, type WasmEngine } from "./engine";

function createEngine(sampleResult = 0) {
  const memory = new WebAssembly.Memory({ initial: 1 });
  let nextPointer = 64;
  const engine = {
    memory,
    alloc: (byteLength: number) => {
      const pointer = nextPointer;
      nextPointer += byteLength;
      return pointer;
    },
    dealloc: vi.fn(),
    analyze_expression: vi.fn(() => 0),
    analyze_3d_expression: vi.fn(() => 0),
    compile_dsl: vi.fn(() => 0),
    sample_dsl: vi.fn(() => 0),
    sample_surface: vi.fn(() => 0),
    sample: vi.fn((...args: Parameters<WasmEngine["sample"]>) => {
      const outputPointer = args[10];
      const sampleCount = args[11];
      const ansPointer = args[12];
      const ansLength = args[13];
      if (ansLength) {
        expect(ansPointer % Float64Array.BYTES_PER_ELEMENT).toBe(0);
        expect([...new Float64Array(memory.buffer, ansPointer, ansLength)]).toEqual([
          4,
          5,
          6,
        ]);
      }
      new Float64Array(memory.buffer, outputPointer, sampleCount).set([1, 2, 3]);
      return sampleResult;
    }),
  } satisfies WasmEngine;
  return engine;
}

describe("Rust expression sampling bridge", () => {
  it("passes aligned previous-row Ans samples to WebAssembly", () => {
    const engine = createEngine();
    const sampled = sampleExpression(
      engine,
      "y=Ans+x",
      -1,
      1,
      -1,
      1,
      3,
      {},
      false,
      false,
      Float64Array.from([4, 5, 6]),
    );

    expect([...sampled.values]).toEqual([1, 2, 3]);
    expect(engine.sample).toHaveBeenCalledOnce();
    expect(engine.dealloc).toHaveBeenCalledTimes(4);
  });

  it("rejects mismatched Ans sample counts and explains missing prior values", () => {
    const engine = createEngine(6);
    expect(() =>
      sampleExpression(engine, "y=Ans+x", -1, 1, -1, 1, 3, {}, false, false, new Float64Array(2)),
    ).toThrow(/match the graph sample count/);
    expect(() => sampleExpression(engine, "y=Ans+x", -1, 1, -1, 1, 3)).toThrow(
      /preceding visible expression row/,
    );
    expect(engine.sample).toHaveBeenCalledOnce();
  });
});

describe("native options passthrough", () => {
  it("preserves the graph options object emitted by the native compiler", () => {
    const payload = {
      ok: true,
      output: {
        expressions: [{ id: "line", latex: "y=x", visible: true }],
        options: {
          keypad: false,
          zoomButtons: true,
          graphpaper: false,
          border: true,
          lockViewport: true,
          expressions: false,
          settingsMenu: true,
        },
      },
      samples: [],
      diagnostics: [],
    };
    const memory = new WebAssembly.Memory({ initial: 1 });
    let nextPointer = 64;
    const engine = {
      memory,
      alloc: (byteLength: number) => {
        const pointer = nextPointer;
        nextPointer += byteLength;
        return pointer;
      },
      dealloc: vi.fn(),
      analyze_expression: vi.fn(() => 0),
      analyze_3d_expression: vi.fn(() => 0),
      compile_dsl: vi.fn(() => 0),
      sample_dsl: vi.fn(() => {
        const bytes = new TextEncoder().encode(JSON.stringify(payload));
        const pointer = nextPointer;
        nextPointer += 4 + bytes.length;
        new DataView(memory.buffer).setUint32(pointer, bytes.length, true);
        new Uint8Array(memory.buffer, pointer + 4, bytes.length).set(bytes);
        return pointer;
      }),
      sample_surface: vi.fn(() => 0),
      sample: vi.fn(() => 0),
    } satisfies WasmEngine;

    const result = sampleDesmosDsl(engine, "y=x", -1, 1, -1, 1, 3);

    if (!result.ok) throw new Error("expected an ok result");
    expect(result.output.options).toEqual({
      keypad: false,
      zoomButtons: true,
      graphpaper: false,
      border: true,
      lockViewport: true,
      expressions: false,
      settingsMenu: true,
    });
  });
});
