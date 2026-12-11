import { describe, expect, it } from "vitest";
import {
  createEmbedClient,
  handleEmbedRequest,
  serveEmbedTransport,
  type EmbedTransport,
} from "./embed-bridge";
import {
  createEmbedRequestEnvelope,
  type CalculatorEmbedController,
} from "./embed-api";
import type { GraphSpec } from "./graph-spec";

function sampleSpec(): GraphSpec {
  return {
    version: 1,
    mode: "dsl",
    expressions: [],
    dsl: { source: "y = sin(x)", sliderValues: {} },
    figure: {
      layout: { rows: 1, columns: 1 },
      axisScales: { x: "linear", y: "linear" },
      size: { widthMm: 180, heightMm: 110 },
      theme: "paper",
      appearance: {
        showGrid: true,
        showAxes: true,
        showFrame: false,
        tickDirection: "none",
        showLegend: false,
      },
      viewport: { xMin: -10, xMax: 10, yMin: -6, yMax: 6 },
      is3d: false,
      plane: "xy",
      axes3d: { xLogScale: false, yLogScale: false, zLogScale: false },
    },
  };
}

class MemoryTransport implements EmbedTransport {
  readonly sent: unknown[] = [];
  private listeners = new Set<(envelope: unknown) => void>();

  send(envelope: unknown): void {
    this.sent.push(envelope);
    for (const listener of this.listeners) listener(envelope);
  }

  subscribe(listener: (envelope: unknown) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

function fakeController(): CalculatorEmbedController & {
  calls: string[];
  spec: GraphSpec;
  emitChange(): void;
} {
  const calls: string[] = [];
  const graphChangeListeners = new Set<(spec: GraphSpec) => void>();
  const controller = {
    calls,
    spec: sampleSpec(),
    setMode(mode: string) {
      calls.push(`set-mode:${mode}`);
    },
    setExpressions(expressions: unknown[]) {
      calls.push(`set-expressions:${expressions.length}`);
    },
    setDsl(source: string) {
      calls.push(`set-dsl:${source}`);
    },
    setTheme(theme: string) {
      calls.push(`set-theme:${theme}`);
    },
    setInterfaceTheme(dark: boolean) {
      calls.push(`set-interface-theme:${dark}`);
    },
    getGraphSpec() {
      calls.push("get-graph-spec");
      return controller.spec;
    },
    applyGraphSpec(spec: GraphSpec) {
      calls.push("apply-graph-spec");
      controller.spec = spec;
    },
    onGraphChange(listener: (spec: GraphSpec) => void) {
      graphChangeListeners.add(listener);
      return () => {
        graphChangeListeners.delete(listener);
      };
    },
    destroy() {
      calls.push("destroy");
    },
    emitChange() {
      for (const listener of graphChangeListeners) listener(controller.spec);
    },
  };
  return controller;
}

describe("embed request handling", () => {
  it("applies mode, expressions, DSL, and theme requests", async () => {
    const controller = fakeController();
    await handleEmbedRequest(controller, createEmbedRequestEnvelope("a", "set-mode", { mode: "3d" }));
    await handleEmbedRequest(controller, createEmbedRequestEnvelope("b", "set-expressions", {
      expressions: [{ latex: "y = sin(x)" }],
    }));
    await handleEmbedRequest(controller, createEmbedRequestEnvelope("c", "set-dsl", {
      source: "y = cos(x)",
    }));
    await handleEmbedRequest(controller, createEmbedRequestEnvelope("d", "set-theme", { theme: "night" }));
    await handleEmbedRequest(controller, createEmbedRequestEnvelope("e", "set-interface-theme", {
      dark: true,
    }));
    expect(controller.calls).toEqual([
      "set-mode:3d",
      "set-expressions:1",
      "set-dsl:y = cos(x)",
      "set-theme:night",
      "set-interface-theme:true",
    ]);
  });

  it("returns the graph spec for read requests", async () => {
    const controller = fakeController();
    const response = await handleEmbedRequest(
      controller,
      createEmbedRequestEnvelope("a", "get-graph-spec"),
    );
    expect(response.ok).toBe(true);
    expect((response.result as GraphSpec).mode).toBe("dsl");
  });

  it("rejects invalid payloads with an error message", async () => {
    const controller = fakeController();
    const badMode = await handleEmbedRequest(
      controller,
      createEmbedRequestEnvelope("a", "set-mode", { mode: "4d" }),
    );
    expect(badMode.ok).toBe(false);
    expect(badMode.error).toContain("2d");

    const badSpec = await handleEmbedRequest(
      controller,
      createEmbedRequestEnvelope("b", "apply-graph-spec", { spec: { version: 9 } }),
    );
    expect(badSpec.ok).toBe(false);
    expect(badSpec.error).toContain("graph specification");
  });

  it("waits for asynchronous handlers before replying", async () => {
    const controller = fakeController();
    const order: string[] = [];
    const slow = {
      ...controller,
      async applyGraphSpec(spec: GraphSpec) {
        await Promise.resolve();
        order.push("applied");
        controller.applyGraphSpec(spec);
      },
    };
    const response = await handleEmbedRequest(
      slow,
      createEmbedRequestEnvelope("a", "apply-graph-spec", { spec: controller.spec }),
    );
    order.push("replied");
    expect(response.ok).toBe(true);
    expect(order).toEqual(["applied", "replied"]);
  });

  it("reports handler failures as an error response", async () => {
    const controller = fakeController();
    const failing = {
      ...controller,
      setDsl() {
        throw new Error("DSL compilation failed.");
      },
    };
    const response = await handleEmbedRequest(
      failing,
      createEmbedRequestEnvelope("a", "set-dsl", { source: "y = x" }),
    );
    expect(response.ok).toBe(false);
    expect(response.error).toContain("DSL compilation failed.");
  });

  it("rejects malformed expression lists", async () => {
    const controller = fakeController();
    const response = await handleEmbedRequest(
      controller,
      createEmbedRequestEnvelope("a", "set-expressions", {
        expressions: [{ latex: "y = x" }, { color: "#14748a" }],
      }),
    );
    expect(response.ok).toBe(false);
    expect(response.error).toContain("invalid entries");
    expect(controller.calls).not.toContain("set-expressions:2");
  });
});

describe("embed transport bridge", () => {
  it("serves requests and forwards graph changes to the host", () => {
    const controller = fakeController();
    const transport = new MemoryTransport();
    const stop = serveEmbedTransport(controller, transport);
    expect(transport.sent).toHaveLength(1);

    controller.emitChange();
    const events = transport.sent.filter(
      (message): message is { event: string } =>
        typeof message === "object" && message !== null && "event" in message,
    );
    expect(events.some((event) => event.event === "graph-changed")).toBe(true);
    stop();
  });

  it("answers client requests over a shared transport", async () => {
    const controller = fakeController();
    const transport = new MemoryTransport();
    serveEmbedTransport(controller, transport);
    const client = createEmbedClient(transport);
    const spec = await client.getGraphSpec();
    expect(spec.mode).toBe("dsl");
    client.destroy();
  });
});
