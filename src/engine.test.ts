import { describe, expect, it, vi } from "vitest";
import { sampleExpression, type WasmEngine } from "./engine";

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
