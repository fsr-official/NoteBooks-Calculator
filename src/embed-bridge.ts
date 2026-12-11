import type { GraphSpec } from "./graph-spec";
import { isGraphSpec } from "./graph-spec";
import {
  createEmbedEventEnvelope,
  createEmbedRequestEnvelope,
  createEmbedResponseEnvelope,
  isEmbedEventEnvelope,
  isEmbedExpressionInput,
  isEmbedRequestEnvelope,
  isEmbedResponseEnvelope,
  type CalculatorEmbedController,
  type EmbedEventEnvelope,
  type EmbedExpressionInput,
  type EmbedFrameClient,
  type EmbedMode,
  type EmbedRequestEnvelope,
  type EmbedRequestType,
  type EmbedResponseEnvelope,
} from "./embed-api";
import type { FigureTheme } from "./figure";

/** Transport used to exchange protocol envelopes with a remote calculator. */
export interface EmbedTransport {
  send(envelope: EmbedRequestEnvelope | EmbedResponseEnvelope | EmbedEventEnvelope): void;
  subscribe(listener: (envelope: unknown) => void): () => void;
}

function isFigureThemeValue(value: unknown): value is FigureTheme {
  return value === "paper" || value === "night" || value === "monochrome";
}

function isEmbedModeValue(value: unknown): value is EmbedMode {
  return value === "2d" || value === "3d";
}

function readExpressions(payload: Record<string, unknown>): EmbedExpressionInput[] {
  const raw = payload.expressions;
  if (!Array.isArray(raw)) {
    throw new Error("The expression list must be an array.");
  }
  if (!raw.every((entry) => isEmbedExpressionInput(entry))) {
    throw new Error("The expression list contains invalid entries.");
  }
  return raw as EmbedExpressionInput[];
}

/**
 * Serves calculator requests coming from a host document. The returned handler
 * answers a single request envelope and produces a response envelope. Mutating
 * requests are awaited so a host only receives `ok: true` once the calculator
 * has actually applied the change.
 */
export async function handleEmbedRequest(
  controller: CalculatorEmbedController,
  envelope: EmbedRequestEnvelope,
): Promise<EmbedResponseEnvelope> {
  const { id, type, payload } = envelope;
  try {
    switch (type) {
      case "set-mode": {
        if (!isEmbedModeValue(payload.mode)) {
          throw new Error("The calculator mode must be '2d' or '3d'.");
        }
        await controller.setMode(payload.mode);
        return createEmbedResponseEnvelope(id, true, { mode: payload.mode });
      }
      case "set-expressions": {
        const expressions = readExpressions(payload);
        await controller.setExpressions(expressions);
        return createEmbedResponseEnvelope(id, true, { count: expressions.length });
      }
      case "set-dsl": {
        if (typeof payload.source !== "string") {
          throw new Error("The DSL source must be a string.");
        }
        await controller.setDsl(payload.source);
        return createEmbedResponseEnvelope(id, true);
      }
      case "set-theme": {
        if (!isFigureThemeValue(payload.theme)) {
          throw new Error("The figure theme must be 'paper', 'night', or 'monochrome'.");
        }
        await controller.setTheme(payload.theme);
        return createEmbedResponseEnvelope(id, true, { theme: payload.theme });
      }
      case "set-interface-theme": {
        if (typeof payload.dark !== "boolean") {
          throw new Error("The interface theme flag must be a boolean.");
        }
        await controller.setInterfaceTheme(payload.dark);
        return createEmbedResponseEnvelope(id, true, { dark: payload.dark });
      }
      case "get-graph-spec": {
        const spec = controller.getGraphSpec();
        return createEmbedResponseEnvelope(id, true, spec);
      }
      case "apply-graph-spec": {
        if (!isGraphSpec(payload.spec)) {
          throw new Error("The graph specification has invalid data or an unsupported version.");
        }
        await controller.applyGraphSpec(payload.spec as GraphSpec);
        return createEmbedResponseEnvelope(id, true);
      }
      default: {
        throw new Error(`The calculator does not support the "${String(type)}" request.`);
      }
    }
  } catch (error) {
    return createEmbedResponseEnvelope(
      id,
      false,
      undefined,
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * Wires a mounted calculator to a postMessage transport so a host document can
 * drive it with the protocol in `embed-api.ts`.
 */
export function serveEmbedTransport(
  controller: CalculatorEmbedController,
  transport: EmbedTransport,
): () => void {
  const unsubscribe = transport.subscribe((message) => {
    if (!isEmbedRequestEnvelope(message)) return;
    void handleEmbedRequest(controller, message).then((response) => {
      transport.send(response);
    });
  });
  const stopGraphChanges = controller.onGraphChange((spec) => {
    transport.send(createEmbedEventEnvelope("graph-changed", spec));
  });
  transport.send(createEmbedEventEnvelope("ready"));
  return () => {
    stopGraphChanges();
    unsubscribe();
  };
}

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

/**
 * Creates a host-side client that talks to a calculator over a transport.
 */
export function createEmbedClient(transport: EmbedTransport): EmbedFrameClient {
  const pending = new Map<string, PendingRequest>();
  const graphChangeListeners = new Set<(spec: GraphSpec) => void>();
  let requestCounter = 0;
  let destroyed = false;

  const unsubscribe = transport.subscribe((message) => {
    if (isEmbedResponseEnvelope(message)) {
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      if (message.ok) {
        request.resolve(message.result);
      } else {
        request.reject(new Error(message.error ?? "The calculator could not complete the request."));
      }
      return;
    }
    if (isEmbedEventEnvelope(message) && message.event === "graph-changed") {
      if (!isGraphSpec(message.payload)) return;
      for (const listener of graphChangeListeners) listener(message.payload);
    }
  });

  function request(type: EmbedRequestType, payload: Record<string, unknown> = {}): Promise<unknown> {
    if (destroyed) {
      return Promise.reject(new Error("The calculator client was closed."));
    }
    requestCounter += 1;
    const id = `request-${requestCounter}`;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      transport.send(createEmbedRequestEnvelope(id, type, payload));
    });
  }

  return {
    setMode(mode: EmbedMode) {
      void request("set-mode", { mode });
    },
    setExpressions(expressions: EmbedExpressionInput[]) {
      void request("set-expressions", { expressions });
    },
    setDsl(source: string) {
      void request("set-dsl", { source });
    },
    setTheme(theme: FigureTheme) {
      void request("set-theme", { theme });
    },
    setInterfaceTheme(dark: boolean) {
      void request("set-interface-theme", { dark });
    },
    getGraphSpec() {
      return request("get-graph-spec").then((result) => {
        if (!isGraphSpec(result)) {
          throw new Error("The calculator returned an invalid graph specification.");
        }
        return result;
      });
    },
    applyGraphSpec(spec: GraphSpec) {
      void request("apply-graph-spec", { spec });
    },
    onGraphChange(listener: (spec: GraphSpec) => void) {
      graphChangeListeners.add(listener);
      return () => {
        graphChangeListeners.delete(listener);
      };
    },
    destroy() {
      destroyed = true;
      pending.clear();
      graphChangeListeners.clear();
      unsubscribe();
    },
  };
}

/** Creates a transport that exchanges envelopes with an iframe's window. */
export function createWindowTransport(
  target: Window,
  targetOrigin: string,
  sourceWindow: Window = window,
): EmbedTransport {
  return {
    send(envelope) {
      target.postMessage(envelope, targetOrigin);
    },
    subscribe(listener) {
      const handler = (event: MessageEvent) => {
        if (event.source !== target && event.source !== sourceWindow) return;
        listener(event.data);
      };
      sourceWindow.addEventListener("message", handler);
      return () => sourceWindow.removeEventListener("message", handler);
    },
  };
}
