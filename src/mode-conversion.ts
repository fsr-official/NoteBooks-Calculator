export type ExpressionSliderSource = {
  name: string;
  value: number;
  min: number;
  max: number;
  step: string;
};

export type ExpressionModeSource = {
  id: string;
  latex: string;
  color: string;
  visible: boolean;
  lineWidth: number;
  lineStyle: "SOLID" | "DASHED" | "DOTTED";
  panelIndex: number;
  annotationText: string;
  annotationArrow: boolean;
  annotationOffset: { x: number; y: number };
  sliders: ExpressionSliderSource[];
};

export type ConvertedDslExpression = {
  id: string;
  latex: string;
  color?: string;
  visible: boolean;
  lineWidth: number;
  lineStyle: "SOLID" | "DASHED" | "DOTTED";
  label?: string;
};

export type DslSliderSource = {
  name: string;
  value: number;
  min: number;
  max: number;
  step?: number;
};

export type DslToExpressionResult = {
  expressions: ConvertedDslExpression[];
  sliders: DslSliderSource[];
  limitations: string[];
};

const namedColors: Record<string, string> = {
  black: "#000000",
  blue: "#2d70b3",
  green: "#388c46",
  orange: "#ff7f0e",
  purple: "#6042a6",
  red: "#c74440",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function normalizeColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const color = value.toLowerCase();
  if (/^#[\da-f]{6}$/.test(color)) return color;
  return namedColors[color];
}

function normalizeLineStyle(value: unknown): ConvertedDslExpression["lineStyle"] {
  const style = typeof value === "string" ? value.toUpperCase() : "";
  return style === "DASHED" || style === "DOTTED" ? style : "SOLID";
}

function expressionDefinitionName(latex: string): string | undefined {
  const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*[^=]/.exec(latex);
  if (!match || match[1] === "x" || match[1] === "y") return undefined;
  return match[1];
}

function isDslOnlyExpression(expression: Record<string, unknown>): string | undefined {
  if (expression.type === "text") return "text notes";
  if (expression.type === "table") return "table data";
  if (
    expression.point !== undefined ||
    expression.point3 !== undefined ||
    expression.vector !== undefined ||
    expression.vector3 !== undefined ||
    expression.transformedVector !== undefined
  ) {
    return "native point or vector geometry";
  }
  if (
    expression.tableColumns !== undefined ||
    expression.tableSeries !== undefined
  ) {
    return "DSL table data";
  }
  if (
    expression.curveKind === "parametric" ||
    expression.curveKind === "polar"
  ) {
    return `${String(expression.curveKind)} curves`;
  }
  if (
    expression.plane !== undefined &&
    expression.plane !== "xy"
  ) {
    return `expressions on the ${String(expression.plane)} plane`;
  }
  if (
    expression.xDomain !== undefined ||
    expression.yDomain !== undefined ||
    expression.zDomain !== undefined
  ) {
    return "surface domain restrictions";
  }
  return undefined;
}

export type ConvertibleDslDocument = {
  expressions: unknown[];
  bounds?: unknown;
  settings?: unknown;
  options?: unknown;
};

export function convertDslDocumentToExpressions(
  document: ConvertibleDslDocument,
  fallbackColors: string[],
): DslToExpressionResult {
  const expressions: ConvertedDslExpression[] = [];
  const sliders: DslSliderSource[] = [];
  const limitations: string[] = [];

  for (const [index, value] of document.expressions.entries()) {
    if (!isRecord(value)) {
      limitations.push(`Expression ${index + 1}: the DSL compiler returned invalid graph data.`);
      continue;
    }
    const rawExpression = value;
    const id = typeof rawExpression.id === "string" ? rawExpression.id : `expression_${index + 1}`;
    const omitted = isDslOnlyExpression(rawExpression);
    if (omitted) {
      limitations.push(`${id}: ${omitted} remain in the preserved DSL source.`);
      continue;
    }

    const latex = typeof rawExpression.latex === "string" ? rawExpression.latex : undefined;
    if (typeof latex !== "string" || latex.trim() === "") {
      limitations.push(`${id}: no MathLive expression is available.`);
      continue;
    }

    const definitionName = expressionDefinitionName(latex);
    if (definitionName) {
      const bounds = rawExpression.sliderBounds;
      const value = finiteNumber(rawExpression.initialValue) ??
        finiteNumber(latex.slice(latex.indexOf("=") + 1));
      if (isRecord(bounds)) {
        const min = finiteNumber(bounds.min);
        const max = finiteNumber(bounds.max);
        if (min !== undefined && max !== undefined && value !== undefined && min < max) {
          const step = finiteNumber(bounds.step);
          sliders.push({
            name: definitionName,
            value,
            min,
            max,
            ...(step !== undefined && step > 0 ? { step } : {}),
          });
        } else {
          limitations.push(
            `${id}: slider bounds or value are not plain numbers and remain in the preserved DSL source.`,
          );
        }
      } else if (value !== undefined) {
        sliders.push({ name: definitionName, value, min: -10, max: 10, step: 0.1 });
        limitations.push(
          `${id}: the fixed DSL constant becomes an adjustable MathLive slider initialized to ${value}.`,
        );
      } else {
        limitations.push(
          `${id}: this shared definition is preserved in DSL because its value cannot become a MathLive slider.`,
        );
      }
      continue;
    }
    if (typeof rawExpression.variableName === "string") {
      limitations.push(`${id}: named functions remain in the preserved DSL source.`);
      continue;
    }

    const color = normalizeColor(rawExpression.color);
    if (rawExpression.color !== undefined && !color) {
      limitations.push(`${id}: its color is not available in MathLive mode.`);
    }
    const lineWidth = finiteNumber(rawExpression.lineWidth) ?? 2.5;
    if (lineWidth < 0.5 || lineWidth > 8) {
      limitations.push(
        `${id}: line width ${lineWidth} is outside the MathLive control range and was clamped.`,
      );
    }
    expressions.push({
      id,
      latex,
      ...(color ? { color } : { color: fallbackColors[index % fallbackColors.length] }),
      visible: rawExpression.hidden !== true && rawExpression.visible !== false,
      lineWidth: Math.min(8, Math.max(0.5, lineWidth)),
      lineStyle: normalizeLineStyle(rawExpression.lineStyle),
      ...(rawExpression.label === undefined
        ? {}
        : { label: String(rawExpression.label) }),
    });
  }

  if (isRecord(document.bounds)) {
    limitations.push("DSL view bounds are applied to the graph before conversion.");
  }
  if (isRecord(document.settings) && Object.keys(document.settings).length) {
    limitations.push("DSL-only graph settings remain in the preserved DSL source.");
  }
  if (isRecord(document.options) && Object.keys(document.options).length) {
    limitations.push("DSL graph options remain in the preserved DSL source.");
  }

  return { expressions, sliders, limitations };
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) throw new Error("Slider values must be finite.");
  return String(value);
}

function dslId(value: string, index: number): string {
  const normalized = value.replace(/[^A-Za-z0-9_]/g, "_");
  const safe = /^[A-Za-z_]/.test(normalized) ? normalized : `expression_${normalized}`;
  return safe.startsWith("auto_") ? `expression_${safe}` : safe || `expression_${index + 1}`;
}

export function convertExpressionsToDsl(expressions: ExpressionModeSource[]): {
  source: string;
  limitations: string[];
} {
  const limitations: string[] = [];
  const sliderDefinitions = new Map<string, ExpressionSliderSource>();
  const seenIds = new Set<string>();

  for (const expression of expressions) {
    for (const slider of expression.sliders) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(slider.name)) {
        limitations.push(
          `Slider "${slider.name}" cannot be represented by the native DSL and remains in MathLive mode.`,
        );
        continue;
      }
      const existing = sliderDefinitions.get(slider.name);
      if (
        existing &&
        (existing.value !== slider.value ||
          existing.min !== slider.min ||
          existing.max !== slider.max ||
          existing.step !== slider.step)
      ) {
        limitations.push(
          `Slider "${slider.name}" has conflicting controls; the first control is used in DSL mode.`,
        );
        continue;
      }
      sliderDefinitions.set(slider.name, slider);
    }
  }

  const lines: string[] = [];
  for (const [name, slider] of sliderDefinitions) {
    if (!Number.isFinite(slider.min) || !Number.isFinite(slider.max) || slider.min >= slider.max) {
      limitations.push(`Slider "${name}" has a range that cannot be represented in DSL mode.`);
      continue;
    }
    const step = slider.step === "any" ? undefined : Number(slider.step);
    const range = `(${formatNumber(slider.min)},${formatNumber(slider.max)}${
      step !== undefined && Number.isFinite(step) && step > 0 ? `,${formatNumber(step)}` : ""
    })`;
    lines.push(`@slider_${name} [slider=${range}]: ${name}=${formatNumber(slider.value)}`);
  }

  for (const [index, expression] of expressions.entries()) {
    const latex = expression.latex.trim();
    if (!latex) continue;
    const id = dslId(expression.id, index);
    const uniqueId = seenIds.has(id) ? `${id}_${index + 1}` : id;
    seenIds.add(uniqueId);
    const attributes = [
      `color=${expression.color}`,
      `lineWidth=${formatNumber(expression.lineWidth)}`,
      `lineStyle=${expression.lineStyle.toLowerCase()}`,
      ...(!expression.visible ? ["hidden=true"] : []),
    ];
    lines.push(`@${uniqueId} [${attributes.join(", ")}]: ${latex}`);

    if (expression.panelIndex !== 0) {
      limitations.push(
        `${expression.id}: panel assignment is not available in DSL mode; it was flattened into one graph.`,
      );
    }
    if (expression.annotationText || expression.annotationArrow) {
      limitations.push(
        `${expression.id}: the MathLive data annotation is retained only when returning to Expressions mode.`,
      );
    }
    if (expression.annotationOffset.x !== 12 || expression.annotationOffset.y !== -12) {
      limitations.push(
        `${expression.id}: the annotation offset is retained only when returning to Expressions mode.`,
      );
    }
  }

  return { source: lines.join("\n"), limitations };
}

export function appendPreservedDslDraft(source: string, previousSource: string): string {
  if (!previousSource.trim()) return source;
  const preserved = previousSource
    .split(/\r?\n/)
    .map((line) => `// ${line}`)
    .join("\n");
  const prefix = source.trim() ? `${source.trimEnd()}\n\n` : "";
  return `${prefix}// Preserved DSL draft (not executed after expression edits):\n${preserved}`;
}
