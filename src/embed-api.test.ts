import { describe, expect, it } from "vitest";
import {
  EMBED_MESSAGE_SOURCE,
  EMBED_PROTOCOL_VERSION,
  createEmbedEventEnvelope,
  createEmbedRequestEnvelope,
  createEmbedResponseEnvelope,
  isEmbedEventEnvelope,
  isEmbedExpressionInput,
  isEmbedRequestEnvelope,
  isEmbedResponseEnvelope,
} from "./embed-api";

describe("embed protocol envelopes", () => {
  it("accepts well-formed request envelopes", () => {
    const envelope = createEmbedRequestEnvelope("request-1", "set-mode", { mode: "3d" });
    expect(isEmbedRequestEnvelope(envelope)).toBe(true);
  });

  it("rejects envelopes from other sources or versions", () => {
    const envelope = createEmbedRequestEnvelope("request-1", "set-mode", { mode: "3d" });
    expect(isEmbedRequestEnvelope({ ...envelope, source: "other-app" })).toBe(false);
    expect(isEmbedRequestEnvelope({ ...envelope, version: EMBED_PROTOCOL_VERSION + 1 })).toBe(false);
    expect(isEmbedRequestEnvelope({ ...envelope, type: "drop-tables" })).toBe(false);
    expect(isEmbedRequestEnvelope({ ...envelope, id: "" })).toBe(false);
  });

  it("round-trips response and event envelopes", () => {
    const response = createEmbedResponseEnvelope("request-1", true, { mode: "2d" });
    expect(isEmbedResponseEnvelope(response)).toBe(true);
    expect(isEmbedResponseEnvelope(createEmbedResponseEnvelope("request-2", false, undefined, "boom")))
      .toBe(true);

    const event = createEmbedEventEnvelope("graph-changed", { version: 1 });
    expect(isEmbedEventEnvelope(event)).toBe(true);
    expect(isEmbedEventEnvelope({ ...event, event: "unknown" })).toBe(false);
  });

  it("keeps the shared message source constant", () => {
    expect(EMBED_MESSAGE_SOURCE).toBe("notebooks-calculator");
  });
});

describe("embed expression inputs", () => {
  it("accepts minimal and complete expressions", () => {
    expect(isEmbedExpressionInput({ latex: "y = sin(x)" })).toBe(true);
    expect(isEmbedExpressionInput({
      id: "expression-1",
      latex: "y = cos(x)",
      color: "#14748a",
      visible: true,
      lineWidth: 2,
      lineStyle: "DASHED",
    })).toBe(true);
  });

  it("rejects invalid expressions", () => {
    expect(isEmbedExpressionInput({ latex: "" })).toBe(false);
    expect(isEmbedExpressionInput({ latex: "y = sin(x)", color: "red" })).toBe(false);
    expect(isEmbedExpressionInput({ latex: "y = sin(x)", lineWidth: 20 })).toBe(false);
    expect(isEmbedExpressionInput({ latex: "y = sin(x)", lineStyle: "WAVY" })).toBe(false);
    expect(isEmbedExpressionInput({ latex: 42 })).toBe(false);
  });
});
