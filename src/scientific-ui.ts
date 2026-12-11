/**
 * Scientific Calculator UI Component
 * Keyboard-first interface with history, constants, and functions
 */

function requiredElement<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Scientific calculator element ${selector} is missing.`);
  return element;
}
import type { ScientificState } from "./scientific";
import {
  subscribe,
  getState,
  setDegreeMode,
  clearAll,
  clearEntry,
  backspace,
  inputDigit,
  inputDecimal,
  inputOperator,
  inputFunction,
  inputConstant,
  inputParen,
  evaluate,
  useAns,
  recallHistory,
  clearHistory,
  setVariable,
  getVariables,
} from "./scientific";

type Mode = "standard" | "functions" | "constants" | "history";

let currentMode: Mode = "standard";
let historyIndex = -1;
let active = false;

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Calculator root element is missing.");

const scientificPanel = requiredElement<HTMLElement>(app, "#scientific-panel");
const scientificDisplay = requiredElement<HTMLDivElement>(app, "#scientific-display");
const scientificError = requiredElement<HTMLElement>(app, "#scientific-error");
const scientificHistory = requiredElement<HTMLElement>(app, "#scientific-history");
const scientificKeypad = requiredElement<HTMLElement>(app, "#scientific-keypad");
const scientificModeBtns = requiredElement<HTMLElement>(app, "#scientific-mode-btns");

const modeButtons: Record<Mode, HTMLButtonElement> = {
  standard: requiredElement(scientificModeBtns, "[data-mode=standard]"),
  functions: requiredElement(scientificModeBtns, "[data-mode=functions]"),
  constants: requiredElement(scientificModeBtns, "[data-mode=constants]"),
  history: requiredElement(scientificModeBtns, "[data-mode=history]"),
};

function render(): void {
  const state = getState();
  scientificDisplay.textContent = state.display;
  scientificError.textContent = state.error ?? "";
  scientificError.style.display = state.error ? "block" : "none";

  for (const [mode, btn] of Object.entries(modeButtons)) {
    btn.setAttribute("aria-pressed", String(mode === currentMode));
  }

  // Render keypad based on mode
  renderKeypad();

  // Render history
  renderHistory();
}

function renderKeypad(): void {
  scientificKeypad.innerHTML = "";

  const keyConfigs: Record<Mode, Array<{ label: string; action: () => void; class?: string; title?: string }>> = {
    standard: [
      { label: "C", action: clearAll, class: "key-func", title: "Clear All (Esc)" },
      { label: "CE", action: clearEntry, class: "key-func", title: "Clear Entry" },
      { label: "⌫", action: backspace, class: "key-func", title: "Backspace" },
      { label: "Ans", action: useAns, class: "key-func", title: "Previous Answer" },

      { label: "7", action: () => inputDigit("7"), title: "7" },
      { label: "8", action: () => inputDigit("8"), title: "8" },
      { label: "9", action: () => inputDigit("9"), title: "9" },
      { label: "÷", action: () => inputOperator("/"), class: "key-op", title: "Divide (/)" },

      { label: "4", action: () => inputDigit("4"), title: "4" },
      { label: "5", action: () => inputDigit("5"), title: "5" },
      { label: "6", action: () => inputDigit("6"), title: "6" },
      { label: "×", action: () => inputOperator("*"), class: "key-op", title: "Multiply (*)" },

      { label: "1", action: () => inputDigit("1"), title: "1" },
      { label: "2", action: () => inputDigit("2"), title: "2" },
      { label: "3", action: () => inputDigit("3"), title: "3" },
      { label: "−", action: () => inputOperator("-"), class: "key-op", title: "Subtract (-)" },

      { label: "0", action: () => inputDigit("0"), class: "key-wide", title: "0" },
      { label: ".", action: inputDecimal, title: "Decimal (.)" },
      { label: "(", action: () => inputParen(true), class: "key-func", title: "Open Paren" },
      { label: ")", action: () => inputParen(false), class: "key-func", title: "Close Paren" },
      { label: "+", action: () => inputOperator("+"), class: "key-op", title: "Add (+)" },

      { label: "=", action: evaluate, class: "key-equals key-wide", title: "Evaluate (Enter)" },
      { label: "^", action: () => inputOperator("^"), class: "key-op", title: "Power (^)" },
    ],
    functions: [
      { label: "sin", action: () => inputFunction("sin"), class: "key-func", title: "Sine" },
      { label: "cos", action: () => inputFunction("cos"), class: "key-func", title: "Cosine" },
      { label: "tan", action: () => inputFunction("tan"), class: "key-func", title: "Tangent" },
      { label: getState().degreeMode ? "DEG" : "RAD", action: () => setDegreeMode(!getState().degreeMode), class: "key-toggle", title: "Toggle Degrees/Radians" },

      { label: "asin", action: () => inputFunction("asin"), class: "key-func", title: "Arcsine" },
      { label: "acos", action: () => inputFunction("acos"), class: "key-func", title: "Arccosine" },
      { label: "atan", action: () => inputFunction("atan"), class: "key-func", title: "Arctangent" },
      { label: "C", action: clearAll, class: "key-func", title: "Clear All" },

      { label: "sinh", action: () => inputFunction("sinh"), class: "key-func", title: "Hyperbolic Sine" },
      { label: "cosh", action: () => inputFunction("cosh"), class: "key-func", title: "Hyperbolic Cosine" },
      { label: "tanh", action: () => inputFunction("tanh"), class: "key-func", title: "Hyperbolic Tangent" },
      { label: "CE", action: clearEntry, class: "key-func", title: "Clear Entry" },

      { label: "asinh", action: () => inputFunction("asinh"), class: "key-func", title: "Inverse Hyperbolic Sine" },
      { label: "acosh", action: () => inputFunction("acosh"), class: "key-func", title: "Inverse Hyperbolic Cosine" },
      { label: "atanh", action: () => inputFunction("atanh"), class: "key-func", title: "Inverse Hyperbolic Tangent" },
      { label: "⌫", action: backspace, class: "key-func", title: "Backspace" },

      { label: "√", action: () => inputFunction("sqrt"), class: "key-func", title: "Square Root" },
      { label: "x²", action: () => inputOperator("^2"), class: "key-func", title: "Square" },
      { label: "xʸ", action: () => inputOperator("^"), class: "key-func", title: "Power" },
      { label: "1/x", action: () => inputFunction("inv"), class: "key-func", title: "Reciprocal" },

      { label: "ln", action: () => inputFunction("ln"), class: "key-func", title: "Natural Log" },
      { label: "log", action: () => inputFunction("log10"), class: "key-func", title: "Base-10 Log" },
      { label: "log₂", action: () => inputFunction("log2"), class: "key-func", title: "Base-2 Log" },
      { label: "eˣ", action: () => inputFunction("exp"), class: "key-func", title: "Exponential" },

      { label: "=", action: evaluate, class: "key-equals key-wide", title: "Evaluate (Enter)" },
    ],
    constants: [
      { label: "π", action: () => inputConstant("pi"), class: "key-const", title: "Pi (3.14159...)" },
      { label: "e", action: () => inputConstant("e"), class: "key-const", title: "Euler's Number (2.71828...)" },
      { label: "τ", action: () => inputConstant("tau"), class: "key-const", title: "Tau (6.28318...)" },
      { label: "Ans", action: useAns, class: "key-func", title: "Previous Answer" },

      { label: "√2", action: () => { inputConstant("sqrt2"); }, class: "key-const", title: "√2" },
      { label: "φ", action: () => inputConstant("phi"), class: "key-const", title: "Golden Ratio (1.618...)" },
      { label: "γ", action: () => inputConstant("euler_gamma"), class: "key-const", title: "Euler-Mascheroni (0.577...)" },
      { label: "C", action: clearAll, class: "key-func", title: "Clear All" },

      { label: "10ⁿ", action: () => inputFunction("exp10"), class: "key-func", title: "10^n" },
      { label: "2ⁿ", action: () => inputFunction("exp2"), class: "key-func", title: "2^n" },
      { label: "|x|", action: () => inputFunction("abs"), class: "key-func", title: "Absolute Value" },
      { label: "⌫", action: backspace, class: "key-func", title: "Backspace" },

      { label: "n!", action: () => inputFunction("factorial"), class: "key-func", title: "Factorial" },
      { label: "nCr", action: () => inputFunction("nCr"), class: "key-func", title: "Combinations" },
      { label: "nPr", action: () => inputFunction("nPr"), class: "key-func", title: "Permutations" },
      { label: "CE", action: clearEntry, class: "key-func", title: "Clear Entry" },

      { label: "rand", action: () => inputFunction("random"), class: "key-func", title: "Seeded random: random(seed)" },
      { label: "⌊x⌋", action: () => inputFunction("floor"), class: "key-func", title: "Floor" },
      { label: "⌈x⌉", action: () => inputFunction("ceil"), class: "key-func", title: "Ceiling" },
      { label: "round", action: () => inputFunction("round"), class: "key-func", title: "Round" },

      { label: "=", action: evaluate, class: "key-equals key-wide", title: "Evaluate (Enter)" },
    ],
    history: [],
  };

  const keys = keyConfigs[currentMode];
  if (currentMode === "history") {
    scientificKeypad.style.display = "none";
    scientificHistory.style.display = "block";
    return;
  }

  scientificKeypad.style.display = "grid";
  scientificHistory.style.display = "none";

  for (const key of keys) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `sci-key ${key.class ?? ""}`;
    btn.textContent = key.label;
    if (key.title) btn.title = key.title;
    if (key.class === "key-toggle") btn.setAttribute("aria-pressed", String(getState().degreeMode));
    btn.addEventListener("click", key.action);
    scientificKeypad.appendChild(btn);
  }
}

function renderHistory(): void {
  const state = getState();
  if (currentMode !== "history") {
    scientificHistory.style.display = "none";
    return;
  }

  scientificHistory.style.display = "block";
  scientificHistory.innerHTML = "";

  if (state.history.length === 0) {
    scientificHistory.innerHTML = '<div class="sci-history-empty">No history yet</div>';
    return;
  }

  const list = document.createElement("div");
  list.className = "sci-history-list";
  for (let i = 0; i < state.history.length; i++) {
    const entry = state.history[i];
    const item = document.createElement("button");
    item.type = "button";
    item.className = "sci-history-item";
    item.setAttribute("aria-label", `Recall ${entry.expression}, result ${entry.result}`);
    item.innerHTML = `
      <div class="sci-history-expr">${escapeHtml(entry.expression)}</div>
      <div class="sci-history-result">= ${escapeHtml(entry.result)}</div>
    `;
    item.addEventListener("click", () => {
      recallHistory(i);
      setMode("standard");
    });
    list.appendChild(item);
  }
  scientificHistory.appendChild(list);

  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "sci-history-clear";
  clearBtn.textContent = "Clear History";
  clearBtn.addEventListener("click", clearHistory);
  scientificHistory.appendChild(clearBtn);
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function setMode(mode: Mode): void {
  currentMode = mode;
  render();
}

function handleKeyboard(e: KeyboardEvent): void {
  if (!active || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

  // Escape: clear all
  if (e.key === "Escape") {
    e.preventDefault();
    clearAll();
    return;
  }

  // Enter: evaluate
  if (e.key === "Enter" || e.key === "=") {
    e.preventDefault();
    evaluate();
    return;
  }

  // Backspace
  if (e.key === "Backspace") {
    e.preventDefault();
    backspace();
    return;
  }

  // Digits
  if (/^[0-9]$/.test(e.key)) {
    e.preventDefault();
    inputDigit(e.key);
    return;
  }

  // Decimal
  if (e.key === ".") {
    e.preventDefault();
    inputDecimal();
    return;
  }

  // Operators
  if (e.key === "+") { e.preventDefault(); inputOperator("+"); return; }
  if (e.key === "-") { e.preventDefault(); inputOperator("-"); return; }
  if (e.key === "*") { e.preventDefault(); inputOperator("*"); return; }
  if (e.key === "/") { e.preventDefault(); inputOperator("/"); return; }
  if (e.key === "^") { e.preventDefault(); inputOperator("^"); return; }

  // Parentheses
  if (e.key === "(") { e.preventDefault(); inputParen(true); return; }
  if (e.key === ")") { e.preventDefault(); inputParen(false); return; }

  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    const count = getState().history.length;
    if (count === 0) return;
    e.preventDefault();
    historyIndex = e.key === "ArrowUp"
      ? Math.max(0, Math.min(historyIndex + 1, count - 1))
      : Math.max(-1, historyIndex - 1);
    if (historyIndex >= 0) recallHistory(historyIndex);
    return;
  }
}

function init(): void {
  // Mode button listeners
  for (const [mode, btn] of Object.entries(modeButtons)) {
    btn.addEventListener("click", () => setMode(mode as Mode));
  }

  // Keyboard listener
  document.addEventListener("keydown", handleKeyboard);

  // Subscribe to state changes
  subscribe(render);

  // Initial render
  render();
}

function setActive(value: boolean): void {
  active = value;
  if (value) scientificDisplay.focus({ preventScroll: true });
}

export { init, getState, setMode, setActive };
export type { ScientificState };