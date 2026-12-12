import type { GraphSpec } from "./graph-spec";
import { isGraphSpec } from "./graph-spec";
import {
  createEmbedEventEnvelope,
  isEmbedRequestEnvelope,
  type CalculatorEmbedController,
  type EmbedExpressionInput,
  type EmbedMode,
  type EmbedRequestEnvelope,
} from "./embed-api";
import { handleEmbedRequest, type EmbedTransport } from "./embed-bridge";

/** Event dispatched by the standalone app whenever the graph changes. */
export const EMBED_CHANGE_EVENT = "notebooks-calculator:graph-changed";

export type EmbedWindowHandlers = {
  getGraphSpec(): GraphSpec;
  applyGraphSpec(spec: GraphSpec): void | Promise<void>;
  setMode(mode: EmbedMode): void | Promise<void>;
  setExpressions(expressions: EmbedExpressionInput[]): void | Promise<void>;
  setDsl(source: string): void | Promise<void>;
  setTheme(theme: "paper" | "night" | "monochrome"): void | Promise<void>;
  setInterfaceTheme(dark: boolean): void | Promise<void>;
  onGraphChange(listener: (spec: GraphSpec) => void): () => void;
};

export type EmbedWindowOptions = {
  /** Window that listens for request envelopes. Defaults to the current window. */
  source?: Window;
  /**
   * Window that receives `ready` and `graph-changed` events. Defaults to the
   * parent frame when the calculator runs inside an iframe, otherwise the
   * window that first sent a request.
   */
  target?: Window;
  /** Origin used for outgoing messages. Defaults to `*`. */
  targetOrigin?: string;
};

function ambientWindow(): Window | undefined {
  return typeof window === "undefined" ? undefined : window;
}

/**
 * Connects the standalone calculator to a parent document over postMessage so
 * a host page can drive the app and receive graph changes back.
 *
 * Requests are always answered to the window that sent them. Lifecycle events
 * (`ready`, `graph-changed`) are sent to the host window, which is the parent
 * frame for an iframe-hosted calculator and the requesting window otherwise.
 */
export function serveEmbedWindow(
  handlers: EmbedWindowHandlers,
  options: EmbedWindowOptions = {},
): () => void {
  const ambient = ambientWindow();
  const source = options.source ?? ambient;
  if (!source) {
    throw new Error("serveEmbedWindow needs a window that can receive messages.");
  }
  const targetOrigin = options.targetOrigin ?? "*";
  const parentWindow = ambient && ambient.parent !== ambient ? ambient.parent : undefined;
  let hostWindow: Window | undefined = options.target ?? parentWindow;
  const announced = new Set<Window>();

  const post = (target: Window, envelope: unknown): void => {
    try {
      target.postMessage(envelope, targetOrigin);
    } catch {
      // A closed host frame must never break the calculator.
    }
  };

  const adapter: CalculatorEmbedController = {
    setMode: (mode) => handlers.setMode(mode),
    setExpressions: (expressions) => handlers.setExpressions(expressions),
    setDsl: (source) => handlers.setDsl(source),
    setTheme: (theme) => handlers.setTheme(theme),
    setInterfaceTheme: (dark) => handlers.setInterfaceTheme(dark),
    getGraphSpec: () => handlers.getGraphSpec(),
    applyGraphSpec: (spec) => handlers.applyGraphSpec(spec),
    onGraphChange: handlers.onGraphChange,
    destroy: () => {},
  };

  const onMessage = (event: MessageEvent) => {
    if (!isEmbedRequestEnvelope(event.data)) return;
    const envelope = event.data as EmbedRequestEnvelope;
    const requester = (event.source as Window | null) ?? undefined;
    if (requester && !announced.has(requester)) {
      announced.add(requester);
      hostWindow ??= requester;
      post(requester, createEmbedEventEnvelope("ready"));
    }
    void handleEmbedRequest(adapter, envelope).then((response) => {
      if (requester) {
        post(requester, response);
      } else {
        post(source, response);
      }
    });
  };

  const stopGraphChanges = handlers.onGraphChange((spec) => {
    post(hostWindow ?? source, createEmbedEventEnvelope("graph-changed", spec));
  });

  source.addEventListener("message", onMessage);
  post(hostWindow ?? source, createEmbedEventEnvelope("ready"));

  return () => {
    source.removeEventListener("message", onMessage);
    stopGraphChanges();
  };
}

/** Dispatches a graph-change event on the current window. */
export function announceGraphChange(spec: GraphSpec): void {
  const ambient = ambientWindow();
  if (!ambient || !isGraphSpec(spec)) return;
  ambient.dispatchEvent(new CustomEvent<GraphSpec>(EMBED_CHANGE_EVENT, { detail: spec }));
}

/** Creates a transport that talks to a calculator hosted in an iframe. */
export function createFrameTransport(frame: HTMLIFrameElement): EmbedTransport {
  return {
    send(envelope) {
      frame.contentWindow?.postMessage(envelope, "*");
    },
    subscribe(listener) {
      const handler = (event: MessageEvent) => {
        if (event.source !== frame.contentWindow) return;
        listener(event.data);
      };
      window.addEventListener("message", handler);
      return () => window.removeEventListener("message", handler);
    },
  };
}
