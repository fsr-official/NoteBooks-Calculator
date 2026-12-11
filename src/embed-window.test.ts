import { describe, expect, it } from "vitest";
import { serveEmbedWindow, type EmbedWindowHandlers } from "./embed-window";
import { createEmbedRequestEnvelope, type EmbedEventEnvelope } from "./embed-api";
import type { GraphSpec } from "./graph-spec";

type Listener = (event: MessageEvent) => void;

class FakeWindow {
  readonly sent: unknown[] = [];
  parent: FakeWindow = this;
  private listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(data: unknown): void {
    this.sent.push(data);
  }

  emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event as MessageEvent);
    }
  }

  events(): EmbedEventEnvelope[] {
    return this.sent.filter(
      (message): message is EmbedEventEnvelope =>
        typeof message === "object" && message !== null && "event" in message,
    );
  }

  responses(): Array<{ ok: boolean; id: string; result?: unknown; error?: string }> {
    return this.sent.filter(
      (message): message is { ok: boolean; id: string; result?: unknown; error?: string } =>
        typeof message === "object" && message !== null && "ok" in message,
    );
  }
}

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
      theme: "night",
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

function fakeHandlers(): EmbedWindowHandlers & {
  calls: string[];
  emitChange(): void;
} {
  const calls: string[] = [];
  const listeners = new Set<(spec: GraphSpec) => void>();
  const spec = sampleSpec();
  return {
    calls,
    getGraphSpec() {
      calls.push("get-graph-spec");
      return spec;
    },
    applyGraphSpec(next) {
      calls.push("apply-graph-spec");
      expect(next.version).toBe(1);
    },
    setMode(mode) {
      calls.push(`set-mode:${mode}`);
    },
    setExpressions(expressions) {
      calls.push(`set-expressions:${expressions.length}`);
    },
    setDsl(source) {
      calls.push(`set-dsl:${source}`);
    },
    setTheme(theme) {
      calls.push(`set-theme:${theme}`);
    },
    setInterfaceTheme(dark) {
      calls.push(`set-interface-theme:${dark}`);
    },
    onGraphChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emitChange() {
      for (const listener of listeners) listener(spec);
    },
  };
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("embed window bridge", () => {
  it("answers a request to the window that sent it", async () => {
    const app = new FakeWindow();
    const host = new FakeWindow();
    const handlers = fakeHandlers();
    serveEmbedWindow(handlers, { source: app as unknown as Window });

    app.emit("message", {
      data: createEmbedRequestEnvelope("req-1", "set-mode", { mode: "3d" }),
      source: host,
    });
    await flush();

    expect(host.responses()).toHaveLength(1);
    expect(host.responses()[0].id).toBe("req-1");
    expect(host.responses()[0].ok).toBe(true);
    expect(handlers.calls).toContain("set-mode:3d");
  });

  it("sends lifecycle events to the host target instead of the listening window", () => {
    const app = new FakeWindow();
    const host = new FakeWindow();
    const handlers = fakeHandlers();
    serveEmbedWindow(handlers, {
      source: app as unknown as Window,
      target: host as unknown as Window,
    });

    expect(app.events()).toHaveLength(0);
    expect(host.events().some((event) => event.event === "ready")).toBe(true);

    handlers.emitChange();
    const changed = host.events().filter((event) => event.event === "graph-changed");
    expect(changed).toHaveLength(1);
    expect((changed[0].payload as GraphSpec).mode).toBe("dsl");
    expect(app.events()).toHaveLength(0);
  });

  it("promotes the requesting window to host when no target is configured", async () => {
    const app = new FakeWindow();
    const host = new FakeWindow();
    const handlers = fakeHandlers();
    serveEmbedWindow(handlers, { source: app as unknown as Window });

    app.emit("message", {
      data: createEmbedRequestEnvelope("req-1", "get-graph-spec"),
      source: host,
    });
    await flush();

    handlers.emitChange();
    expect(host.events().some((event) => event.event === "ready")).toBe(true);
    expect(host.events().some((event) => event.event === "graph-changed")).toBe(true);
  });

  it("stops answering and announcing after the bridge is closed", async () => {
    const app = new FakeWindow();
    const host = new FakeWindow();
    const handlers = fakeHandlers();
    const stop = serveEmbedWindow(handlers, {
      source: app as unknown as Window,
      target: host as unknown as Window,
    });

    stop();
    app.emit("message", {
      data: createEmbedRequestEnvelope("req-1", "set-mode", { mode: "2d" }),
      source: host,
    });
    await flush();
    handlers.emitChange();

    expect(host.responses()).toHaveLength(0);
    expect(host.events().some((event) => event.event === "graph-changed")).toBe(false);
  });
});
