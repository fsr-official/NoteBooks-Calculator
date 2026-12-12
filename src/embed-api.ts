import type { GraphSpec } from "./graph-spec";
import type { FigureTheme } from "./figure";

/**
 * Wire protocol shared by the in-process embed controller and the
 * postMessage bridge used when the calculator is hosted inside an iframe.
 */
export const EMBED_PROTOCOL_VERSION = 1;
export const EMBED_MESSAGE_SOURCE = "notebooks-calculator";

export type EmbedMode = "2d" | "3d" | "scientific" | "dsl" | "data";

export type EmbedExpressionInput = {
  id?: string;
  latex: string;
  color?: string;
  visible?: boolean;
  lineWidth?: number;
  lineStyle?: "SOLID" | "DASHED" | "DOTTED";
};

export type EmbedRequest =
  | { type: "set-mode"; mode: EmbedMode }
  | { type: "set-expressions"; expressions: EmbedExpressionInput[] }
  | { type: "set-dsl"; source: string }
  | { type: "set-data"; importedData: unknown }
  | { type: "set-theme"; theme: FigureTheme }
  | { type: "set-interface-theme"; dark: boolean }
  | { type: "get-graph-spec" }
  | { type: "apply-graph-spec"; spec: unknown };

export type EmbedRequestType = EmbedRequest["type"];

export type EmbedRequestEnvelope = {
  source: typeof EMBED_MESSAGE_SOURCE;
  version: number;
  id: string;
  type: EmbedRequestType;
  payload: Record<string, unknown>;
};

export type EmbedResponseEnvelope = {
  source: typeof EMBED_MESSAGE_SOURCE;
  version: number;
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
};

export type EmbedEventName = "ready" | "graph-changed" | "error";

export type EmbedEventEnvelope = {
  source: typeof EMBED_MESSAGE_SOURCE;
  version: number;
  event: EmbedEventName;
  payload?: unknown;
};

/**
 * Controller implemented by a mounted calculator. Mutating methods may resolve
 * asynchronously so a host can wait for the graph to be applied before it
 * replies to the caller.
 */
export interface CalculatorEmbedController {
  setMode(mode: EmbedMode): void | Promise<void>;
  setExpressions(expressions: EmbedExpressionInput[]): void | Promise<void>;
  setDsl(source: string): void | Promise<void>;
  setTheme(theme: FigureTheme): void | Promise<void>;
  setInterfaceTheme(dark: boolean): void | Promise<void>;
  getGraphSpec(): GraphSpec;
  applyGraphSpec(spec: GraphSpec): void | Promise<void>;
  onGraphChange(listener: (spec: GraphSpec) => void): () => void;
  destroy(): void;
}

export interface EmbedFrameClient {
  setMode(mode: EmbedMode): void;
  setExpressions(expressions: EmbedExpressionInput[]): void;
  setDsl(source: string): void;
  setTheme(theme: FigureTheme): void;
  setInterfaceTheme(dark: boolean): void;
  getGraphSpec(): Promise<GraphSpec>;
  applyGraphSpec(spec: GraphSpec): void;
  onGraphChange(listener: (spec: GraphSpec) => void): () => void;
  destroy(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const REQUEST_TYPES: EmbedRequestType[] = [
  "set-mode",
  "set-expressions",
  "set-dsl",
  "set-data",
  "set-theme",
  "set-interface-theme",
  "get-graph-spec",
  "apply-graph-spec",
];

function isEmbedMode(value: unknown): value is EmbedMode {
  return value === "2d" || value === "3d" || value === "scientific" || value === "dsl" || value === "data";
}

function isFigureTheme(value: unknown): value is FigureTheme {
  return value === "paper" || value === "night" || value === "monochrome";
}

export function isEmbedExpressionInput(value: unknown): value is EmbedExpressionInput {
  if (!isRecord(value)) return false;
  if (typeof value.latex !== "string" || value.latex.length === 0 || value.latex.length > 4_000) {
    return false;
  }
  if (value.id !== undefined && (typeof value.id !== "string" || value.id.length > 128)) {
    return false;
  }
  if (value.color !== undefined && (typeof value.color !== "string" || !/^#[\da-f]{6}$/i.test(value.color))) {
    return false;
  }
  if (value.visible !== undefined && typeof value.visible !== "boolean") return false;
  if (value.lineWidth !== undefined &&
    (typeof value.lineWidth !== "number" ||
      !Number.isFinite(value.lineWidth) ||
      value.lineWidth < 0.5 ||
      value.lineWidth > 8)) {
    return false;
  }
  if (value.lineStyle !== undefined &&
    !["SOLID", "DASHED", "DOTTED"].includes(String(value.lineStyle))) {
    return false;
  }
  return true;
}

/** Validates an inbound request envelope received over postMessage. */
export function isEmbedRequestEnvelope(value: unknown): value is EmbedRequestEnvelope {
  if (!isRecord(value)) return false;
  if (value.source !== EMBED_MESSAGE_SOURCE) return false;
  if (value.version !== EMBED_PROTOCOL_VERSION) return false;
  if (typeof value.id !== "string" || value.id.length === 0 || value.id.length > 128) return false;
  if (!REQUEST_TYPES.includes(value.type as EmbedRequestType)) return false;
  if (!isRecord(value.payload)) return false;
  return true;
}

/** Validates an outbound response envelope received over postMessage. */
export function isEmbedResponseEnvelope(value: unknown): value is EmbedResponseEnvelope {
  if (!isRecord(value)) return false;
  if (value.source !== EMBED_MESSAGE_SOURCE) return false;
  if (value.version !== EMBED_PROTOCOL_VERSION) return false;
  if (typeof value.id !== "string" || value.id.length === 0) return false;
  if (typeof value.ok !== "boolean") return false;
  if (value.error !== undefined && typeof value.error !== "string") return false;
  return true;
}

/** Validates an event envelope received over postMessage. */
export function isEmbedEventEnvelope(value: unknown): value is EmbedEventEnvelope {
  if (!isRecord(value)) return false;
  if (value.source !== EMBED_MESSAGE_SOURCE) return false;
  if (value.version !== EMBED_PROTOCOL_VERSION) return false;
  return value.event === "ready" || value.event === "graph-changed" || value.event === "error";
}

/** Builds a request envelope for the postMessage transport. */
export function createEmbedRequestEnvelope(
  id: string,
  type: EmbedRequestType,
  payload: Record<string, unknown> = {},
): EmbedRequestEnvelope {
  return {
    source: EMBED_MESSAGE_SOURCE,
    version: EMBED_PROTOCOL_VERSION,
    id,
    type,
    payload,
  };
}

/** Builds a response envelope for the postMessage transport. */
export function createEmbedResponseEnvelope(
  id: string,
  ok: boolean,
  result?: unknown,
  error?: string,
): EmbedResponseEnvelope {
  return {
    source: EMBED_MESSAGE_SOURCE,
    version: EMBED_PROTOCOL_VERSION,
    id,
    ok,
    ...(ok ? { result } : { error: error ?? "The calculator could not complete the request." }),
  };
}

/** Builds an event envelope for the postMessage transport. */
export function createEmbedEventEnvelope(
  event: EmbedEventName,
  payload?: unknown,
): EmbedEventEnvelope {
  return {
    source: EMBED_MESSAGE_SOURCE,
    version: EMBED_PROTOCOL_VERSION,
    event,
    ...(payload === undefined ? {} : { payload }),
  };
}
