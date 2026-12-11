/**
 * Scientific Calculator Engine
 * Reuses the Rust/WASM evaluator for standalone expression evaluation
 */

import { loadEngine, sampleDesmosDsl, type WasmEngine } from "./engine";

let enginePromise: Promise<WasmEngine> | undefined;

function getEngine(): Promise<WasmEngine> {
  enginePromise ??= loadEngine(new URL("./engine.wasm", import.meta.url).href)
    .catch((error: unknown) => {
      enginePromise = undefined;
      throw error;
    });
  return enginePromise;
}

export interface ScientificHistoryEntry {
  expression: string;
  result: string;
  timestamp: number;
}

export interface ScientificState {
  display: string;
  history: ScientificHistoryEntry[];
  ans: number | null;
  degreeMode: boolean;
  variables: Map<string, number>;
  error: string | null;
}

const MAX_HISTORY = 100;
const MAX_DISPLAY_LENGTH = 50;

function createInitialState(): ScientificState {
  return {
    display: "0",
    history: [],
    ans: null,
    degreeMode: false,
    variables: new Map(),
    error: null,
  };
}

let state = createInitialState();
let startNewEntry = false;
let listeners: Array<(state: ScientificState) => void> = [];

export function subscribe(listener: (state: ScientificState) => void): () => void {
  listeners.push(listener);
  return () => {
    listeners = listeners.filter((l) => l !== listener);
  };
}

function notify(): void {
  for (const listener of listeners) {
    listener({ ...state });
  }
}

function formatResult(value: number): string {
  if (!Number.isFinite(value)) {
    return value > 0 ? "∞" : value < 0 ? "-∞" : "NaN";
  }
  // Use toPrecision for large/small numbers, otherwise fixed notation
  if (Math.abs(value) >= 1e10 || (Math.abs(value) < 1e-4 && value !== 0)) {
    return value.toPrecision(10);
  }
  // Avoid floating point artifacts
  const rounded = Math.round(value * 1e12) / 1e12;
  return String(rounded);
}

function addToHistory(expression: string, result: string): void {
  state.history.unshift({ expression, result, timestamp: Date.now() });
  if (state.history.length > MAX_HISTORY) {
    state.history.pop();
  }
}

export function getState(): ScientificState {
  return { ...state };
}

export function setDegreeMode(enabled: boolean): void {
  state.degreeMode = enabled;
  notify();
}

export function clearError(): void {
  state.error = null;
  notify();
}

export function clearAll(): void {
  state = {
    ...createInitialState(),
    history: state.history,
    ans: state.ans,
    variables: state.variables,
  };
  startNewEntry = false;
  notify();
}

export function clearEntry(): void {
  state.display = "0";
  state.error = null;
  startNewEntry = false;
  notify();
}

export function backspace(): void {
  startNewEntry = false;
  state.error = null;
  if (state.display.length <= 1 || (state.display.length === 2 && state.display.startsWith("-"))) {
    state.display = "0";
  } else {
    state.display = state.display.slice(0, -1);
  }
  notify();
}

export function inputDigit(digit: string): void {
  if (state.error || startNewEntry) {
    state.error = null;
    state.display = "0";
  }
  startNewEntry = false;
  if (state.display === "0" || state.display === "-0") {
    state.display = state.display === "-0" ? `-${digit}` : digit;
  } else if (state.display.length < MAX_DISPLAY_LENGTH) {
    state.display += digit;
  }
  notify();
}

export function inputDecimal(): void {
  if (state.error || startNewEntry) {
    state.error = null;
    state.display = "0";
  }
  startNewEntry = false;
  const operand = state.display.split(/[+\-*/^(),]/).at(-1) ?? "";
  if (!operand.includes(".")) {
    state.display += ".";
    notify();
  }
}

export function inputOperator(op: string): void {
  if (state.error) return;
  startNewEntry = false;
  const lastChar = state.display.slice(-1);
  if ("+-*/^".includes(lastChar) && !(op === "-" && "*/^".includes(lastChar))) {
    state.display = state.display.slice(0, -1) + op;
  } else {
    state.display += op;
  }
  notify();
}

export function inputFunction(fn: string): void {
  if (state.error || startNewEntry) {
    state.error = null;
    state.display = "0";
  }
  startNewEntry = false;
  if (fn === "factorial") {
    if (/^[0-9).!]$/.test(state.display.slice(-1))) state.display += "!";
    notify();
    return;
  }
  const prefixes: Record<string, string> = {
    inv: "1/(",
    exp10: "10^(",
    exp2: "2^(",
  };
  const prefix = prefixes[fn] ?? `${fn}(`;
  if (state.display === "0") {
    state.display = prefix;
  } else {
    const lastChar = state.display.slice(-1);
    state.display += `${/[A-Za-z0-9_).!]/.test(lastChar) ? "*" : ""}${prefix}`;
  }
  notify();
}

export function inputConstant(name: string): void {
  if (state.error || startNewEntry) {
    state.error = null;
    state.display = "0";
  }
  startNewEntry = false;
  const constants: Record<string, string> = {
    pi: "pi",
    e: "e",
    tau: "tau",
    sqrt2: String(Math.SQRT2),
    phi: String((1 + Math.sqrt(5)) / 2),
    euler_gamma: "0.5772156649015329",
    ans: "Ans",
  };
  const value = constants[name.toLowerCase()];
  if (!value) return;

  if (state.display === "0") {
    state.display = value;
  } else {
    const lastChar = state.display.slice(-1);
    state.display += `${/[A-Za-z0-9_).!]/.test(lastChar) ? "*" : ""}${value}`;
  }
  notify();
}

export function inputParen(open: boolean): void {
  if (state.error || startNewEntry) {
    state.error = null;
    state.display = "0";
  }
  startNewEntry = false;
  const char = open ? "(" : ")";
  if (state.display === "0") {
    state.display = char;
  } else {
    const lastChar = state.display.slice(-1);
    if (open && /[A-Za-z0-9_).!]/.test(lastChar)) {
      state.display += "*" + char;
    } else if (!open) {
      const openCount = (state.display.match(/\(/g) ?? []).length;
      const closeCount = (state.display.match(/\)/g) ?? []).length;
      if (openCount <= closeCount || !/[A-Za-z0-9_).!]/.test(lastChar)) return;
      state.display += char;
    } else {
      state.display += char;
    }
  }
  notify();
}

export async function evaluate(): Promise<void> {
  if (state.error || state.display === "0") return;
  const expression = state.display;
  const evaluableExpression = state.ans === null
    ? expression
    : expression.replace(/\bAns\b/g, `(${state.ans})`);
  const definitions = [...state.variables].map(([name, value], index) =>
    `@scientific_variable_${index}: ${name}=${value}`
  );

  try {
    const engine = await getEngine();
    const result = sampleDesmosDsl(
      engine,
      [
        `%settings degreeMode=${state.degreeMode}`,
        ...definitions,
        `@result: y=${evaluableExpression}`,
      ].join("\n"),
      0,
      1,
      -1,
      1,
      2,
      {},
      false,
    );
    if (!result.ok) {
      const message = result.diagnostics
        .filter((diagnostic) => diagnostic.severity === "error")
        .map((diagnostic) => diagnostic.message)
        .join("; ");
      throw new Error(message || "Evaluation failed");
    }
    const value = result.samples.find((sample) => sample.id === "result")?.values[0];
    if (value === null || value === undefined || !Number.isFinite(value)) {
      throw new Error("The expression has no finite numeric result");
    }
    // Ignore a stale async result if the user cleared or edited the display.
    if (state.display !== expression) return;
    const formatted = formatResult(value);
    addToHistory(expression, formatted);
    state.ans = value;
    state.display = formatted;
    state.error = null;
    startNewEntry = true;
  } catch (error) {
    if (state.display !== expression) return;
    state.error = error instanceof Error ? error.message : "Evaluation failed";
  }
  notify();
}

export function useAns(): void {
  if (state.ans === null) return;
  if (state.error || startNewEntry) {
    state.error = null;
    state.display = "0";
  }
  startNewEntry = false;
  const ansStr = formatResult(state.ans);
  if (state.display === "0") {
    state.display = ansStr;
  } else {
    const lastChar = state.display.slice(-1);
    if ("0123456789)".includes(lastChar)) {
      state.display += "*" + ansStr;
    } else {
      state.display += ansStr;
    }
  }
  state.error = null;
  notify();
}

export function recallHistory(index: number): void {
  if (index < 0 || index >= state.history.length) return;
  state.display = state.history[index].expression;
  state.error = null;
  startNewEntry = false;
  notify();
}

export function clearHistory(): void {
  state.history = [];
  notify();
}

export function setVariable(name: string, value: number): void {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(name) || !Number.isFinite(value)) {
    throw new Error("Variables need a valid identifier and a finite numeric value.");
  }
  state.variables.set(name, value);
  notify();
}

export function getVariable(name: string): number | undefined {
  return state.variables.get(name);
}

export function getVariables(): Map<string, number> {
  return new Map(state.variables);
}