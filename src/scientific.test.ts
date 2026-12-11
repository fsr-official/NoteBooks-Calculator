import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  backspace, clearAll, clearEntry, clearHistory, evaluate, getState,
  inputConstant, inputDecimal, inputDigit, inputFunction, inputOperator,
  inputParen, recallHistory, setDegreeMode, useAns,
} from "./scientific";

vi.stubGlobal("fetch", vi.fn(async () => new Response(
  readFileSync(new URL("./engine.wasm", import.meta.url)),
  { headers: { "Content-Type": "application/wasm" } },
)));

function digits(value: string): void {
  for (const character of value) {
    if (character === ".") inputDecimal();
    else inputDigit(character);
  }
}

beforeEach(() => {
  clearAll();
  clearHistory();
  setDegreeMode(false);
});

describe("scientific calculator with the native WASM evaluator", () => {
  it("evaluates arithmetic, Ans, and independent decimal operands", async () => {
    digits("1.5");
    inputOperator("+");
    digits("2.25");
    await evaluate();
    expect(getState().display).toBe("3.75");
    inputOperator("*");
    digits("2");
    await evaluate();
    expect(getState().error).toBeNull();
    expect(getState().display).toBe("7.5");
    inputDigit("4");
    expect(getState().display).toBe("4");
    clearEntry();
    useAns();
    expect(getState().display).toBe("7.5");
    expect(getState().history).toHaveLength(2);
  });

  it("evaluates degree-mode and radian-mode trigonometry", async () => {
    setDegreeMode(true);
    inputFunction("sin");
    digits("90");
    inputParen(false);
    await evaluate();
    expect(getState().display).toBe("1");
    clearEntry();
    setDegreeMode(false);
    inputFunction("cos");
    inputConstant("pi");
    inputParen(false);
    await evaluate();
    expect(getState().display).toBe("-1");
  });

  it("evaluates factorial, combinations, permutations, and power prefixes", async () => {
    digits("5");
    inputFunction("factorial");
    await evaluate();
    expect(getState().display).toBe("120");
    clearEntry();
    inputFunction("nCr");
    digits("5");
    inputOperator(",");
    digits("2");
    inputParen(false);
    await evaluate();
    expect(getState().display).toBe("10");
    clearEntry();
    inputFunction("nPr");
    digits("5");
    inputOperator(",");
    digits("2");
    inputParen(false);
    await evaluate();
    expect(getState().display).toBe("20");
    clearEntry();
    inputFunction("exp10");
    digits("3");
    inputParen(false);
    await evaluate();
    expect(getState().display).toBe("1000");
  });

  it("recalls history and recovers from errors without losing prior results", async () => {
    digits("2");
    inputOperator("+");
    digits("2");
    await evaluate();
    recallHistory(0);
    expect(getState().display).toBe("2+2");
    backspace();
    expect(getState().display).toBe("2+");
    inputDigit("3");
    await evaluate();
    expect(getState().display).toBe("5");
    clearAll();
    expect(getState().display).toBe("0");
    expect(getState().history).toHaveLength(2);
    expect(getState().ans).toBe(5);
  });
});
