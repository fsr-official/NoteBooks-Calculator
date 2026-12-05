import { auditDesmosState } from "./src/lib/state-audit.js";

const EXAMPLES = {
  "2d": [
    {
      name: "Parametric wave",
      description: "Sliders · presets · table · labels",
      source: [
        "%options expressions=true keypad=true",
        "%settings degreeMode=false xAxisLabel=\"time\" yAxisLabel=\"position\"",
        "%view x=(-1,9) y=(-5,5)",
        "%preset wave color=blue lineWidth=3",
        "%note intro: A slider-driven wave and measured sample points.",
        "@amplitude [slider=(0.5,3,0.1), color=inv]: a=1.5",
        "@frequency [slider=(0.5,3,0.1), color=inv]: k=1",
        "@wave [use=wave, showLabel]: y=a \\sin(k x)",
        "@envelope [color=purple, lineStyle=dashed, lineOpacity=0.65]: y=a",
        "%table measurements",
        "  col latex=x values=(0,1,2,3,4,5) points lines",
        "  col latex=y values=(0,1.26,1.36,0.21,-1.14,-1.44) color=orange",
      ].join("\n"),
    },
    {
      name: "Piecewise motion",
      description: "Piecewise expression · slider · point",
      source: [
        "%options expressions=true keypad=true",
        "%settings xAxisLabel=\"time (s)\" yAxisLabel=\"distance (m)\"",
        "%view x=(-1,12) y=(-2,32)",
        "%preset path color=green lineWidth=4",
        "@switch [slider=(1,8,0.5), color=inv]: t_0=4",
        "@motion [use=path, showLabel]: s(t)=\\left\\{t<t_0:2t, 2t_0+0.5(t-t_0)^2\\right\\}",
        "@marker [color=red, pointSize=10, showLabel, label=\"current position\"]: P=(t_0,s(t_0))",
        "%note model: Change t_0 to move the transition between constant and accelerated motion.",
      ].join("\n"),
    },
    {
      name: "Data and regression",
      description: "Table columns · regression · residuals",
      source: [
        "%options expressions=true keypad=true",
        "%settings xAxisLabel=\"x\" yAxisLabel=\"observed y\"",
        "%view x=(-1,8) y=(-2,20)",
        "%preset data color=orange pointSize=9",
        "%table samples",
        "  col latex=x values=(0,1,2,3,4,5,6) points lines=false",
        "  col latex=y values=(1.1,2.8,5.2,6.9,9.3,10.8,13.2) color=orange",
        "@model [color=blue, lineWidth=3, showLabel]: y_1~m x_1+b",
        "@slope [slider=(1,3,0.1), color=inv]: m=2",
        "@intercept [slider=(-2,3,0.1), color=inv]: b=1",
        "@residual [color=purple]: r_1=y_1-(m x_1+b)",
        "%note regression: Adjust m and b to fit the sample data.",
      ].join("\n"),
    },
  ],
  "3d": [
    {
      name: "Vectors and a surface",
      description: "Axes · vector group · point · mesh surface",
      source: [
        "%view x=(-5,5) y=(-5,5) z=(-3,8)",
        "%preset vectorStyle color=green lineWidth=4",
        "%axes [length=4, labels=(\"x\",\"y\",\"z\"), color=black, lineWidth=2]",
        "%point3 P at=(1,1,1) [color=red, pointSize=9, showLabel]",
        "%vector u [use=vectorStyle, showLabel] from=(0,0,0) to=(2,1,3)",
        "%vectors basis at=(0,0,0) [color=purple, lineWidth=3]",
        "  dir=(1,0,0) id=i",
        "  dir=(0,1,0) id=j",
        "  dir=(0,0,1) id=k",
        "@saddle [fill=0.35, color=blue]: z=0.2(x^2-y^2)",
      ].join("\n"),
    },
    {
      name: "Parametric helix",
      description: "3D parametric curve · slider · bounds",
      source: [
        "%view x=(-5,5) y=(-5,5) z=(-1,14)",
        "%preset helixStyle color=purple lineWidth=4",
        "@turns [slider=(1,5,1), color=inv]: n=3",
        "@helix [use=helixStyle, parametricDomain=(0,2\\pi n), showLabel]: \\left(2\\cos(t),2\\sin(t),0.7t\\right)",
        "%point3 P at=(2,0,0) [color=orange, showLabel]",
        "%vector tangent [color=green, showLabel] at=(2,0,0) dir=(0,2,0.7)",
        "%note helix_note: Increase n to extend the parametric curve.",
      ].join("\n"),
    },
    {
      name: "Parametric surface",
      description: "Two-parameter surface · parametric domain",
      source: [
        "%view x=(-4,4) y=(-4,4) z=(-2,4)",
        "%preset surfaceStyle color=blue fill=0.5",
        "@wave [use=surfaceStyle, uDomain=(-3,3), vDomain=(-3,3)]: \\left(u,v,1.5\\sin\\left(\\sqrt{u^2+v^2}\\right)\\right)",
        "%point3 O at=(0,0,0) [color=red, pointSize=8, showLabel]",
        "%axes [length=3, color=black]",
      ].join("\n"),
    },
  ],
};

const modeInput = document.querySelector("#mode");
const exampleInput = document.querySelector("#example");
const sourceInput = document.querySelector("#source");
const renderButton = document.querySelector("#render");
const checkButton = document.querySelector("#check");
const resetButton = document.querySelector("#reset");
const readStateButton = document.querySelector("#read-state");
const copyStateButton = document.querySelector("#copy-state");
const downloadStateButton = document.querySelector("#download-state");
const diagnosticsOutput = document.querySelector("#diagnostics");
const diagnosticBanner = document.querySelector("#diagnostic-banner");
const compiledOutput = document.querySelector("#compiled");
const actualStateOutput = document.querySelector("#actual-state");
const auditSummaryOutput = document.querySelector("#audit-summary");
const auditFindingsOutput = document.querySelector("#audit-findings");
const compiledLabel = document.querySelector("#compiled-label");
const statusChip = document.querySelector("#status");
const apiState = document.querySelector("#api-state");
const calculatorElement = document.querySelector("#calculator");
const renderSummary = document.querySelector("#render-summary");
const sourceStatus = document.querySelector("#source-status");
const sourceMetrics = document.querySelector("#source-metrics");
const compiledCopyButton = document.querySelector('[data-copy="compiled"]');
const fullscreenButton = document.querySelector("#fullscreen");

let calculator = null;
let activeApiScript = null;
let sourceIsDirty = false;
let latestRenderRequest = 0;
let actualStateJson = "";
let expectedOutput = null;

function currentExamples() {
  return EXAMPLES[modeInput.value] ?? EXAMPLES["2d"];
}

function setStatus(status, state = "neutral") {
  statusChip.textContent = status;
  statusChip.dataset.state = state;
}

function showDiagnostics(message, state = "neutral") {
  diagnosticsOutput.textContent = message;
  diagnosticBanner.dataset.state = state;
  setStatus(
    state === "success" ? "Rendered" : state === "warning" ? "Rendered · API gaps" : state === "error" ? "Needs attention" : "Ready",
    state,
  );
}

function updateSourceMetrics() {
  const lines = sourceInput.value.split("\n").length;
  sourceMetrics.textContent = `${lines} lines · ${sourceInput.value.length} chars`;
  if (sourceIsDirty) {
    sourceStatus.textContent = "Unsaved edits";
    sourceStatus.dataset.dirty = "true";
  } else {
    sourceStatus.textContent = "Example loaded";
    sourceStatus.dataset.dirty = "false";
  }
}

function populateExamples(preferredName) {
  const examples = currentExamples();
  exampleInput.replaceChildren(...examples.map((example) => {
    const option = document.createElement("option");
    option.value = example.name;
    option.textContent = example.name;
    return option;
  }));
  const selected = examples.find((example) => example.name === preferredName) ?? examples[0];
  exampleInput.value = selected.name;
  sourceInput.value = selected.source;
  sourceIsDirty = false;
  updateSourceMetrics();
  renderSummary.textContent = "Waiting for a render";
  showDiagnostics(`${selected.description}. Ready to compile and render.`);
}

function disposeCalculator() {
  calculator?.destroy?.();
  calculator = null;
  readStateButton.disabled = true;
  copyStateButton.disabled = true;
  downloadStateButton.disabled = true;
  actualStateJson = "";
  expectedOutput = null;
  actualStateOutput.textContent = "Render a graph, then read back the calculator state.";
  auditSummaryOutput.textContent = "Render a graph to compare its compiled expressions with calculator state.";
  auditSummaryOutput.dataset.state = "neutral";
  auditFindingsOutput.replaceChildren();
  calculatorElement.replaceChildren();
  calculatorElement.classList.remove("has-calculator");
}

function invalidatePendingRender() {
  latestRenderRequest += 1;
  renderButton.disabled = false;
  checkButton.disabled = false;
}

function hasWebGL() {
  const canvas = document.createElement("canvas");
  try {
    const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    const loseContext = context?.getExtension("WEBGL_lose_context");
    loseContext?.loseContext();
    return Boolean(context);
  } catch (error) {
    console.error("Could not check WebGL support.", error);
    return false;
  }
}

async function loadDesmosApi(path) {
  if (window.Desmos && !window.Desmos.__notebooksUnavailable) return window.Desmos;
  if (activeApiScript) return activeApiScript;

  activeApiScript = (async () => {
    apiState.dataset.state = "loading";
    apiState.innerHTML = '<span class="state-dot"></span>Loading calculator API…';
    const response = await fetch(path);
    const scriptText = await response.text();
    if (!response.ok) {
      let message = `Desmos API request failed (HTTP ${response.status}).`;
      try {
        const detail = JSON.parse(scriptText);
        if (typeof detail.error === "string") message = detail.error;
      } catch {
        // Keep the HTTP status message when the server does not return JSON.
      }
      throw new Error(message);
    }

    const script = document.createElement("script");
    script.dataset.desmosSandbox = "true";
    script.textContent = scriptText;
    document.head.append(script);
    script.remove();

    if (!window.Desmos || window.Desmos.__notebooksUnavailable) {
      throw new Error("The API script loaded but did not expose the Desmos calculator.");
    }
    apiState.dataset.state = "ready";
    apiState.innerHTML = '<span class="state-dot"></span>Calculator API ready';
    return window.Desmos;
  })().finally(() => {
    activeApiScript = null;
  });

  return activeApiScript;
}

function renderErrors(errors) {
  return errors.map((error) =>
    `${error.line !== undefined ? `Line ${error.line}:${error.col ?? 1} ` : ""}${error.code}: ${error.message}`,
  ).join("\n");
}

function requireMethod(instance, name, needed) {
  if (needed && typeof instance?.[name] !== "function") {
    throw new Error(`This calculator does not expose ${name}(), which this graph needs.`);
  }
}

function captureApiWarnings(applyState) {
  const messages = [];
  const originalWarn = console.warn;
  console.warn = (...args) => {
    const message = args.map((arg) => arg instanceof Error ? arg.message : String(arg)).join(" ");
    if (/unrecognized setting|deprecated|invalid expression|expression error/i.test(message)) {
      messages.push(message);
    }
    originalWarn.apply(console, args);
  };
  try {
    applyState();
  } finally {
    console.warn = originalWarn;
  }
  return [...new Set(messages)];
}

async function compile(mode, source) {
  const response = await fetch("/api/compile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, source }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `Compiler request failed (HTTP ${response.status}).`);
  return result;
}

async function checkSyntax() {
  checkButton.disabled = true;
  showDiagnostics("Checking DSL syntax…");
  try {
    const result = await compile(modeInput.value, sourceInput.value);
    if (!result.ok) {
      compiledOutput.textContent = renderErrors(result.diagnostics);
      compiledLabel.textContent = "Compilation diagnostics";
      compiledCopyButton.disabled = false;
      showDiagnostics(renderErrors(result.diagnostics), "error");
      return;
    }
    compiledOutput.textContent = JSON.stringify(result.output, null, 2);
    compiledLabel.textContent = "DSL → API state";
    compiledCopyButton.disabled = false;
    showDiagnostics(
      `${result.output.expressions.length} expression(s) compiled successfully. The calculator API was not called.`,
      "success",
    );
  } catch (error) {
    showDiagnostics(error instanceof Error ? error.message : String(error), "error");
  } finally {
    checkButton.disabled = false;
  }
}

function showResultPanel(panelName) {
  document.querySelectorAll(".result-tab").forEach((tab) => {
    const active = tab.dataset.panel === panelName;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".result-content").forEach((panel) => {
    const active = panel.id === panelName;
    panel.classList.toggle("is-active", active);
    panel.hidden = !active;
  });
}

function updateAuditPanel(actualState, expressionAnalysis) {
  const audit = auditDesmosState(expectedOutput, actualState, expressionAnalysis);
  const { errors, warnings, info } = audit.counts;
  const state = errors ? "error" : warnings ? "warning" : "success";
  const summary = errors || warnings || info
    ? `Audit found ${errors} error(s), ${warnings} warning(s), and ${info} informational item(s).`
    : "Audit passed: all compared compiled values match the calculator read-back.";
  auditSummaryOutput.textContent = summary;
  auditSummaryOutput.dataset.state = state;
  auditFindingsOutput.replaceChildren(...audit.findings.map((finding) => {
    const item = document.createElement("li");
    item.className = "audit-finding";
    item.dataset.severity = finding.severity;
    const label = document.createElement("strong");
    label.textContent = `${finding.severity.toUpperCase()} · ${finding.code}`;
    item.append(label, document.createElement("br"), document.createTextNode(finding.message));
    if (finding.field) {
      const field = document.createElement("code");
      field.textContent = ` [${finding.field}]`;
      item.append(field);
    }
    return item;
  }));
  return audit;
}

async function readCalculatorState() {
  const instance = calculator;
  if (!instance || typeof instance.getState !== "function") {
    actualStateOutput.textContent = "This calculator API does not expose getState().";
    return null;
  }
  try {
    const state = instance.getState();
    actualStateJson = JSON.stringify(state, null, 2);
    actualStateOutput.textContent = actualStateJson;
    copyStateButton.disabled = false;
    downloadStateButton.disabled = false;
    const expectedIds = (expectedOutput?.expressions ?? [])
      .filter((expression) => expression.type !== "text" && expression.type !== "table")
      .map((expression) => expression.id);
    const deadline = Date.now() + 2500;
    let expressionAnalysis = instance.expressionAnalysis;
    while (
      expressionAnalysis
      && !expectedIds.every((id) => Object.hasOwn(expressionAnalysis, id))
      && Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (instance !== calculator) return null;
      expressionAnalysis = instance.expressionAnalysis;
    }
    if (instance !== calculator) return null;
    const audit = expectedOutput
      ? updateAuditPanel(state, expressionAnalysis)
      : null;
    showResultPanel("audit-panel");
    if (audit) {
      showDiagnostics(
        auditSummaryOutput.textContent,
        audit.counts.errors ? "error" : audit.counts.warnings ? "warning" : "success",
      );
    }
    return audit;
  } catch (error) {
    actualStateOutput.textContent = error instanceof Error ? error.message : String(error);
    auditSummaryOutput.textContent = "Could not audit the calculator state.";
    auditSummaryOutput.dataset.state = "error";
    auditFindingsOutput.replaceChildren();
    showResultPanel("audit-panel");
    showDiagnostics("Could not read the calculator state. See the Calculator state tab for details.", "error");
    return null;
  }
}

async function render() {
  const renderId = ++latestRenderRequest;
  const runtimeWarnings = [];
  renderButton.disabled = true;
  checkButton.disabled = true;
  disposeCalculator();
  actualStateOutput.textContent = "Render a graph, then read back the calculator state.";
  compiledOutput.textContent = "";
  compiledCopyButton.disabled = true;
  readStateButton.disabled = true;
  showResultPanel("compiled-panel");
  showDiagnostics("Compiling source…");

  try {
    const mode = modeInput.value;
    const result = await compile(mode, sourceInput.value);
    if (renderId !== latestRenderRequest) return;
    if (!result.ok) {
      compiledOutput.textContent = renderErrors(result.diagnostics);
      compiledLabel.textContent = "Compilation diagnostics";
      showDiagnostics(renderErrors(result.diagnostics), "error");
      return;
    }
    expectedOutput = result.output;
    compiledOutput.textContent = JSON.stringify(result.output, null, 2);
    compiledLabel.textContent = "DSL → API state";
    compiledCopyButton.disabled = false;
    showDiagnostics("Source compiled. Loading the calculator API…");

    let instance;
    if (mode === "2d") {
      const desmos = await loadDesmosApi("/api/desmos.js");
      if (renderId !== latestRenderRequest) return;
      if (typeof desmos.GraphingCalculator !== "function") {
        throw new Error("This API build does not expose GraphingCalculator().");
      }
      instance = desmos.GraphingCalculator(calculatorElement, result.output.options);
      calculator = instance;
      requireMethod(instance, "setExpressions", true);
      requireMethod(instance, "updateSettings", Boolean(result.output.settings));
      requireMethod(instance, "setMathBounds", Boolean(result.output.bounds));
      runtimeWarnings.push(...captureApiWarnings(() => {
        if (result.output.settings) instance.updateSettings(result.output.settings);
        instance.setExpressions(result.output.expressions);
        if (result.output.bounds) instance.setMathBounds(result.output.bounds);
      }));
    } else {
      const desmos = await loadDesmosApi("/api/desmos3d.js");
      if (renderId !== latestRenderRequest) return;
      if (typeof desmos.Calculator3D !== "function") {
        const detail = desmos.enabledFeatures?.Calculator3D === false
          ? "This API key does not have the 3D calculator enabled."
          : "This API build does not expose Calculator3D().";
        throw new Error(detail);
      }
      if (!hasWebGL()) throw new Error("WebGL is unavailable. Desmos 3D needs WebGL.");

      instance = desmos.Calculator3D(calculatorElement, result.output.options);
      calculator = instance;
      requireMethod(instance, "setExpressions", true);
      requireMethod(instance, "updateSettings", Boolean(result.output.settings));
      requireMethod(instance, "setMathBounds", Boolean(result.output.bounds));
      if (result.output.camera && typeof instance.setCamera !== "function") {
        runtimeWarnings.push("%camera was not applied: this Desmos 3D calculator does not expose setCamera().");
      }
      if (result.output.zDragIds.length) {
        const dragModes = desmos.DragModes;
        if (!dragModes || !["Z", "XZ", "YZ", "XYZ"].every((key) => key in dragModes)) {
          runtimeWarnings.push(`3D drag modes were not confirmed by the API for: ${result.output.zDragIds.join(", ")}.`);
        }
      }
      runtimeWarnings.push(...captureApiWarnings(() => {
        if (result.output.settings) instance.updateSettings(result.output.settings);
        instance.setExpressions(result.output.expressions);
        if (result.output.bounds) instance.setMathBounds(result.output.bounds);
        if (result.output.camera && typeof instance.setCamera === "function") instance.setCamera(result.output.camera);
      }));
    }

    if (renderId !== latestRenderRequest) {
      disposeCalculator();
      return;
    }
    calculatorElement.classList.add("has-calculator");
    instance.resize?.();
    readStateButton.disabled = typeof instance.getState !== "function";
    const count = result.output.expressions.length;
    renderSummary.textContent = `${mode.toUpperCase()} · ${count} expressions`;
    const audit = typeof instance.getState === "function" ? await readCalculatorState() : null;
    if (renderId !== latestRenderRequest) return;
    sourceIsDirty = false;
    updateSourceMetrics();
    showDiagnostics([
      `${count} expression(s) sent to Desmos. Use “State audit” for the comparison and “Calculator state” for raw API output.`,
      ...(audit && (audit.counts.errors || audit.counts.warnings || audit.counts.info)
        ? [auditSummaryOutput.textContent]
        : []),
      ...runtimeWarnings,
    ].join("\n"), audit?.counts.errors ? "error" : runtimeWarnings.length || audit?.counts.warnings ? "warning" : "success");
  } catch (error) {
    if (renderId !== latestRenderRequest) return;
    disposeCalculator();
    console.error("Desmos sandbox render failed.", error);
    apiState.dataset.state = "error";
    apiState.innerHTML = '<span class="state-dot"></span>API unavailable';
    renderSummary.textContent = "Render failed";
    showDiagnostics(error instanceof Error ? error.message : String(error), "error");
  } finally {
    if (renderId === latestRenderRequest) {
      renderButton.disabled = false;
      checkButton.disabled = false;
    }
  }
}

modeInput.addEventListener("change", () => {
  invalidatePendingRender();
  disposeCalculator();
  populateExamples();
  compiledOutput.textContent = "Compiled expression state will appear here.";
  compiledLabel.textContent = "DSL → API state";
  showResultPanel("compiled-panel");
});

exampleInput.addEventListener("change", () => {
  invalidatePendingRender();
  disposeCalculator();
  populateExamples(exampleInput.value);
  showResultPanel("compiled-panel");
});

resetButton.addEventListener("click", () => {
  const example = currentExamples().find((item) => item.name === exampleInput.value);
  if (!example) return;
  sourceInput.value = example.source;
  sourceIsDirty = false;
  updateSourceMetrics();
  showDiagnostics(`${example.description}. Example restored.`);
});

sourceInput.addEventListener("input", () => {
  invalidatePendingRender();
  sourceIsDirty = true;
  updateSourceMetrics();
});

renderButton.addEventListener("click", () => void render());
checkButton.addEventListener("click", () => void checkSyntax());
readStateButton.addEventListener("click", readCalculatorState);

document.querySelectorAll(".result-tab").forEach((tab) => {
  tab.addEventListener("click", () => showResultPanel(tab.dataset.panel));
});

document.querySelectorAll("[data-copy]").forEach((button) => {
  button.addEventListener("click", async () => {
    const target = button.dataset.copy === "compiled" ? compiledOutput.textContent : actualStateJson;
    try {
      await navigator.clipboard.writeText(target ?? "");
      const previous = button.textContent;
      button.textContent = "Copied";
      setTimeout(() => { button.textContent = previous; }, 1200);
    } catch (error) {
      showDiagnostics(error instanceof Error ? `Clipboard unavailable: ${error.message}` : "Clipboard unavailable.", "error");
    }
  });
});

copyStateButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(actualStateJson);
    copyStateButton.textContent = "Copied";
    setTimeout(() => { copyStateButton.textContent = "Copy JSON"; }, 1200);
  } catch (error) {
    showDiagnostics(error instanceof Error ? `Clipboard unavailable: ${error.message}` : "Clipboard unavailable.", "error");
  }
});

downloadStateButton.addEventListener("click", () => {
  if (!actualStateJson) return;
  const blob = new Blob([actualStateJson], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `desmos-${modeInput.value}-state.json`;
  link.click();
  URL.revokeObjectURL(url);
});

fullscreenButton.addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) await calculatorElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch (error) {
    showDiagnostics(error instanceof Error ? error.message : "Could not expand calculator.", "error");
  }
});

window.addEventListener("fullscreenchange", () => calculator?.resize?.());
window.addEventListener("resize", () => calculator?.resize?.());
sourceInput.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    void render();
  }
});

populateExamples();
fetch("/api/status")
  .then((response) => response.json())
  .then((status) => {
    apiState.dataset.state = status.apiKeyConfigured ? "ready" : "error";
    apiState.innerHTML = status.apiKeyConfigured
      ? '<span class="state-dot"></span>API key ready'
      : '<span class="state-dot"></span>API key missing';
  })
  .catch(() => {
    apiState.dataset.state = "error";
    apiState.innerHTML = '<span class="state-dot"></span>Local server unavailable';
  });
