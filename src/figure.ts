import { colorMapGradient, type ColorMapName } from "./color-maps";

export const FIGURE_SCHEMA_VERSION = 1 as const;
export const DEFAULT_FIGURE_SIZE = { widthMm: 180, heightMm: 110 } as const;
export const FIGURE_SIZE_LIMITS_MM = { min: 40, max: 1000 } as const;

export type FigurePoint = { x: number; y: number } | null;
export type FigureAxisScale = "linear" | "log" | "symlog";
export type FigureTheme = "paper" | "night" | "monochrome";
export type FigureTickDirection = "none" | "inside" | "outside";
export type FigureThemeColors = {
  background: string;
  grid: string;
  axis: string;
  text: string;
};

const figureThemes: Record<FigureTheme, FigureThemeColors> = {
  paper: {
    background: "#fbfcf9",
    grid: "#e8edeb",
    axis: "#82938f",
    text: "#71827f",
  },
  night: {
    background: "#14262b",
    grid: "#2a4045",
    axis: "#789097",
    text: "#c4d2d3",
  },
  monochrome: {
    background: "#ffffff",
    grid: "#d8d8d8",
    axis: "#454545",
    text: "#303030",
  },
};

export function getFigureThemeColors(theme: FigureTheme): FigureThemeColors {
  return figureThemes[theme];
}
export type FigureAxis = {
  min: number;
  max: number;
  scale: FigureAxisScale;
  label?: string;
  shareGroup?: string;
};

export type FigureStyle = {
  color: string;
  width: number;
  dash?: "SOLID" | "DASHED" | "DOTTED";
  opacity?: number;
};

export type FigureLabel = {
  text: string;
  orientation?: string;
  offset?: { x: number; y: number };
  arrow?: boolean;
};

export type FigurePrimitive =
  | {
      kind: "line";
      id: string;
      points: FigurePoint[];
      style: FigureStyle;
      label?: FigureLabel & { point: { x: number; y: number } };
    }
  | {
      kind: "region";
      id: string;
      lower: FigurePoint[];
      upper: FigurePoint[];
      style: FigureStyle;
      fillOpacity: number;
      lowerBoundary: boolean;
      upperBoundary: boolean;
      lowerInclusive: boolean;
      upperInclusive: boolean;
    }
  | {
      kind: "marker";
      id: string;
      point: { x: number; y: number };
      style: FigureStyle;
      shape: string;
      size: number;
      label?: FigureLabel;
    }
  | {
      kind: "polygon";
      id: string;
      points: Array<{ x: number; y: number }>;
      style: FigureStyle;
      fillOpacity: number;
    }
  | {
      kind: "errorbar";
      id: string;
      point: { x: number; y: number };
      xError?: number;
      yError?: number;
      style: FigureStyle;
      capSize: number;
    }
  | {
      kind: "vector";
      id: string;
      point: { x: number; y: number };
      style: FigureStyle;
      subdued?: boolean;
      label?: string;
    }
  | {
      kind: "text";
      id: string;
      point: { x: number; y: number };
      text: string;
      color: string;
      orientation?: string;
      offset?: { x: number; y: number };
      arrow?: boolean;
    };

export type FigurePanel = {
  id: string;
  xAxis: FigureAxis;
  yAxis: FigureAxis;
  primitives: FigurePrimitive[];
};

export type FigureLegendItem = {
  label: string;
  color: string;
  width: number;
  dash?: "SOLID" | "DASHED" | "DOTTED";
  marker?: string;
};

export type FigureColorbar = {
  colorMap: ColorMapName;
  min: number;
  max: number;
  label: string;
};

export type FigureDocument = {
  schemaVersion: typeof FIGURE_SCHEMA_VERSION;
  theme?: FigureTheme;
  showGrid?: boolean;
  showAxes?: boolean;
  showFrame?: boolean;
  tickDirection?: FigureTickDirection;
  showLegend?: boolean;
  legend?: FigureLegendItem[];
  colorbar?: FigureColorbar;
  size: { widthMm: number; heightMm: number };
  layout: { rows: number; columns: number; gapMm: number };
  panels: FigurePanel[];
};

const PT_PER_MM = 72 / 25.4;
const PX_PER_MM = 96 / 25.4;
const MAX_PANELS = 16;
const MAX_PRIMITIVES = 20_000;
const MAX_POINTS = 250_000;
const MAX_LEGEND_ITEMS = 16;

function assertFinite(value: number, label: string): void {
  if (!Number.isFinite(value)) throw new Error(`${label} must be finite.`);
}

export function validateFigureSize(size: { widthMm: number; heightMm: number }): void {
  for (const [label, value] of [
    ["Figure width", size.widthMm],
    ["Figure height", size.heightMm],
  ] as const) {
    assertFinite(value, label);
    if (value < FIGURE_SIZE_LIMITS_MM.min || value > FIGURE_SIZE_LIMITS_MM.max) {
      throw new Error(
        `${label} must be between ${FIGURE_SIZE_LIMITS_MM.min} and ${FIGURE_SIZE_LIMITS_MM.max} mm.`,
      );
    }
  }
}

function safeNumber(value: number): string {
  assertFinite(value, "Figure coordinate");
  return String(Number(value.toFixed(3)));
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&apos;";
    }
  });
}

function axisTransform(value: number, axis: FigureAxis): number {
  if (axis.scale === "log") {
    if (value <= 0) return Number.NaN;
    return Math.log10(value);
  }
  if (axis.scale === "symlog") {
    const threshold = 1;
    return Math.sign(value) * Math.log10(1 + Math.abs(value) / threshold);
  }
  return value;
}

function axisInverse(value: number, axis: FigureAxis): number {
  if (axis.scale === "log") return 10 ** value;
  if (axis.scale === "symlog") {
    const threshold = 1;
    return Math.sign(value) * threshold * (10 ** Math.abs(value) - 1);
  }
  return value;
}

function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const multiplier = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return multiplier * power;
}

function tickValues(axis: FigureAxis, targetCount: number): number[] {
  const minimum = axisTransform(axis.min, axis);
  const maximum = axisTransform(axis.max, axis);
  const range = maximum - minimum;
  if (!Number.isFinite(range) || range <= 0) return [];
  const step = axis.scale === "log" ? 1 : niceStep(range / targetCount);
  const values: number[] = [];
  const first = Math.ceil(minimum / step) * step;
  for (let value = first, count = 0; value <= maximum + step * 1e-8 && count < 500; value += step, count += 1) {
    const tick = axisInverse(value, axis);
    if (Number.isFinite(tick)) values.push(tick);
  }
  return values;
}

function formatTick(value: number): string {
  if (Math.abs(value) < 1e-10) return "0";
  if (Math.abs(value) >= 1e6 || Math.abs(value) < 1e-4) return value.toExponential(1);
  return Number(value.toPrecision(4)).toString();
}

function dashArray(style: FigureStyle): string {
  if (style.dash === "DASHED") return `${style.width * 6} ${style.width * 4}`;
  if (style.dash === "DOTTED") return `${style.width} ${style.width * 2}`;
  return "";
}

function annotationArrowPath(
  anchor: { x: number; y: number },
  label: { x: number; y: number },
  color: string,
): string {
  const dx = label.x - anchor.x;
  const dy = label.y - anchor.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return "";
  const ux = dx / length;
  const uy = dy / length;
  const headLength = Math.min(7, length * 0.4);
  const wing = headLength * 0.55;
  const base = { x: label.x - ux * headLength, y: label.y - uy * headLength };
  const left = { x: base.x - uy * wing, y: base.y + ux * wing };
  const right = { x: base.x + uy * wing, y: base.y - ux * wing };
  return `<path d="M${safeNumber(anchor.x)} ${safeNumber(anchor.y)}L${safeNumber(label.x)} ${safeNumber(label.y)}M${safeNumber(left.x)} ${safeNumber(left.y)}L${safeNumber(label.x)} ${safeNumber(label.y)}L${safeNumber(right.x)} ${safeNumber(right.y)}" fill="none" stroke="${escapeXml(color)}" stroke-width="1.2"/>`;
}

function validateLabel(label: FigureLabel | undefined, id: string): void {
  if (!label) return;
  if (label.text.length > 256) {
    throw new Error(`Label for '${id}' exceeds the 256 character limit.`);
  }
  if (
    label.offset &&
    (!Number.isFinite(label.offset.x) ||
      !Number.isFinite(label.offset.y) ||
      Math.abs(label.offset.x) > 200 ||
      Math.abs(label.offset.y) > 200)
  ) {
    throw new Error(`Label offset for '${id}' must be within 200 px of its data point.`);
  }
}

function validAxis(axis: FigureAxis, label: string): void {
  if (!["linear", "log", "symlog"].includes(axis.scale)) {
    throw new Error(`${label} has an unsupported scale.`);
  }
  assertFinite(axis.min, `${label} minimum`);
  assertFinite(axis.max, `${label} maximum`);
  if (axis.min >= axis.max) throw new Error(`${label} range must increase.`);
  if (axis.scale === "log" && axis.min <= 0) {
    throw new Error(`${label} logarithmic range must be positive.`);
  }
}

function validateFigure(figure: FigureDocument): void {
  if (figure.schemaVersion !== FIGURE_SCHEMA_VERSION) {
    throw new Error(`Unsupported figure schema version: ${figure.schemaVersion}.`);
  }
  if (figure.theme !== undefined && !Object.hasOwn(figureThemes, figure.theme)) {
    throw new Error(`Unsupported figure theme: ${figure.theme}.`);
  }
  for (const [label, value] of [
    ["Grid visibility", figure.showGrid],
    ["Axis visibility", figure.showAxes],
    ["Frame visibility", figure.showFrame],
    ["Legend visibility", figure.showLegend],
  ] as const) {
    if (value !== undefined && typeof value !== "boolean") {
      throw new Error(`${label} must be a boolean.`);
    }
  }
  if (
    figure.tickDirection !== undefined &&
    !["none", "inside", "outside"].includes(figure.tickDirection)
  ) {
    throw new Error(`Unsupported tick direction: ${figure.tickDirection}.`);
  }
  if (figure.legend !== undefined) {
    if (!Array.isArray(figure.legend) || figure.legend.length > MAX_LEGEND_ITEMS) {
      throw new Error(`Figure legends may contain at most ${MAX_LEGEND_ITEMS} entries.`);
    }
    for (const item of figure.legend) {
      if (
        item.label.length === 0 ||
        item.label.length > 80 ||
        !/^#[\da-f]{6}$/i.test(item.color) ||
        !Number.isFinite(item.width) ||
        item.width < 0.5 ||
        item.width > 8 ||
        (item.dash !== undefined && !["SOLID", "DASHED", "DOTTED"].includes(item.dash)) ||
        (item.marker !== undefined &&
          !["POINT", "OPEN", "CROSS", "SQUARE", "PLUS", "TRIANGLE", "DIAMOND", "STAR"].includes(item.marker))
      ) {
        throw new Error("Figure legend entries have invalid labels or styles.");
      }
    }
  }
  if (
    figure.colorbar !== undefined &&
    (
      !["viridis", "plasma", "cividis"].includes(figure.colorbar.colorMap) ||
      !Number.isFinite(figure.colorbar.min) ||
      !Number.isFinite(figure.colorbar.max) ||
      figure.colorbar.min > figure.colorbar.max ||
      figure.colorbar.label.length > 80
    )
  ) {
    throw new Error("Figure colorbar settings are invalid.");
  }
  validateFigureSize(figure.size);
  const { rows, columns, gapMm } = figure.layout;
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(columns) ||
    rows < 1 ||
    columns < 1 ||
    rows * columns < figure.panels.length ||
    rows * columns > MAX_PANELS ||
    !Number.isFinite(gapMm) ||
    gapMm < 0
  ) {
    throw new Error("Figure layout must fit between one and sixteen panels.");
  }
  if (
    gapMm * (columns - 1) >= figure.size.widthMm ||
    gapMm * (rows - 1) >= figure.size.heightMm
  ) {
    throw new Error("Figure panel gaps leave no space for the panels.");
  }
  if (figure.panels.length === 0 || figure.panels.length > MAX_PANELS) {
    throw new Error("A figure must contain between one and sixteen panels.");
  }
  let primitiveCount = 0;
  let pointCount = 0;
  for (const panel of figure.panels) {
    validAxis(panel.xAxis, `Panel ${panel.id} x-axis`);
    validAxis(panel.yAxis, `Panel ${panel.id} y-axis`);
    primitiveCount += panel.primitives.length;
    for (const primitive of panel.primitives) {
      if (primitive.kind === "line") validateLabel(primitive.label, primitive.id);
      if (primitive.kind === "marker") validateLabel(primitive.label, primitive.id);
      if (primitive.kind === "text") {
        validateLabel(
          { text: primitive.text, offset: primitive.offset, arrow: primitive.arrow },
          primitive.id,
        );
      }
      if (primitive.kind === "line") pointCount += primitive.points.length;
      if (primitive.kind === "region") {
        pointCount += primitive.lower.length + primitive.upper.length;
      }
      if (primitive.kind === "polygon") {
        pointCount += primitive.points.length;
        if (
          primitive.points.length < 3 ||
          !Number.isFinite(primitive.fillOpacity) ||
          primitive.fillOpacity < 0 ||
          primitive.fillOpacity > 1 ||
          primitive.points.some(
            (point) => !Number.isFinite(point.x) || !Number.isFinite(point.y),
          )
        ) {
          throw new Error(`Polygon '${primitive.id}' has invalid geometry or opacity.`);
        }
      }
      if (primitive.kind === "errorbar") {
        pointCount += 1;
        if (
          (primitive.xError !== undefined &&
            (!Number.isFinite(primitive.xError) || primitive.xError < 0)) ||
          (primitive.yError !== undefined &&
            (!Number.isFinite(primitive.yError) || primitive.yError < 0)) ||
          !Number.isFinite(primitive.capSize) ||
          primitive.capSize <= 0
        ) {
          throw new Error(`Error bars for '${primitive.id}' have invalid dimensions.`);
        }
      }
    }
  }
  if (primitiveCount > MAX_PRIMITIVES) {
    throw new Error(`Figure exceeds the ${MAX_PRIMITIVES} primitive export limit.`);
  }
  if (pointCount > MAX_POINTS) {
    throw new Error(`Figure exceeds the ${MAX_POINTS} point export limit.`);
  }
}

function linePath(
  points: FigurePoint[],
  map: (point: { x: number; y: number }) => { x: number; y: number },
  width: number,
  height: number,
): string {
  const commands: string[] = [];
  let penDown = false;
  let previous: { x: number; y: number } | undefined;
  for (const point of points) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      penDown = false;
      previous = undefined;
      continue;
    }
    const position = map(point);
    if (
      !Number.isFinite(position.x) ||
      !Number.isFinite(position.y) ||
      position.x < -width * 8 ||
      position.x > width * 9 ||
      position.y < -height * 8 ||
      position.y > height * 9 ||
      (previous && Math.hypot(position.x - previous.x, position.y - previous.y) > Math.hypot(width, height) * 0.5)
    ) {
      penDown = false;
      previous = undefined;
      if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) continue;
    }
    commands.push(`${penDown ? "L" : "M"}${safeNumber(position.x)} ${safeNumber(position.y)}`);
    penDown = true;
    previous = position;
  }
  return commands.join(" ");
}

function markerShape(
  shape: string,
  x: number,
  y: number,
  radius: number,
  color: string,
  opacity: number,
): string {
  const common = `stroke="${escapeXml(color)}" stroke-width="${safeNumber(Math.max(1, radius / 3))}" opacity="${safeNumber(opacity)}"`;
  const fill = shape === "OPEN" || shape === "CROSS" || shape === "PLUS" ? "none" : escapeXml(color);
  if (shape === "POINT" || shape === "OPEN") {
    return `<circle cx="${safeNumber(x)}" cy="${safeNumber(y)}" r="${safeNumber(radius)}" fill="${fill}" ${common}/>`;
  }
  if (shape === "SQUARE") {
    return `<rect x="${safeNumber(x - radius)}" y="${safeNumber(y - radius)}" width="${safeNumber(radius * 2)}" height="${safeNumber(radius * 2)}" fill="${fill}" ${common}/>`;
  }
  if (shape === "CROSS" || shape === "PLUS") {
    const paths = shape === "CROSS"
      ? `M${safeNumber(x - radius)} ${safeNumber(y - radius)}L${safeNumber(x + radius)} ${safeNumber(y + radius)}M${safeNumber(x + radius)} ${safeNumber(y - radius)}L${safeNumber(x - radius)} ${safeNumber(y + radius)}`
      : `M${safeNumber(x - radius)} ${safeNumber(y)}L${safeNumber(x + radius)} ${safeNumber(y)}M${safeNumber(x)} ${safeNumber(y - radius)}L${safeNumber(x)} ${safeNumber(y + radius)}`;
    return `<path d="${paths}" fill="none" ${common}/>`;
  }
  const vertices = shape === "TRIANGLE" ? 3 : shape === "DIAMOND" ? 4 : 10;
  const rotation = shape === "DIAMOND" ? Math.PI / 4 : -Math.PI / 2;
  const coords = Array.from({ length: vertices }, (_, index) => {
    const vertexRadius = shape === "STAR" && index % 2 === 1 ? radius * 0.45 : radius;
    const angle = rotation + (index * Math.PI * 2) / vertices;
    return `${safeNumber(x + Math.cos(angle) * vertexRadius)},${safeNumber(y + Math.sin(angle) * vertexRadius)}`;
  }).join(" ");
  return `<polygon points="${coords}" fill="${fill}" ${common}/>`;
}

function renderPrimitive(
  primitive: FigurePrimitive,
  map: (point: { x: number; y: number }) => { x: number; y: number },
  plotWidth: number,
  plotHeight: number,
): string {
  const color = escapeXml(primitive.kind === "text" ? primitive.color : primitive.style.color);
  if (primitive.kind === "text") {
    const position = map(primitive.point);
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return "";
    const textPosition = {
      x: position.x + (primitive.offset?.x ?? 0),
      y: position.y + (primitive.offset?.y ?? 0),
    };
    const attrs = primitive.orientation === "ABOVE"
      ? `text-anchor="middle" dominant-baseline="auto"`
      : primitive.orientation === "BELOW"
        ? `text-anchor="middle" dominant-baseline="hanging"`
        : primitive.orientation === "LEFT"
          ? `text-anchor="end" dominant-baseline="middle"`
          : `text-anchor="start" dominant-baseline="middle"`;
    const arrow = primitive.arrow ? annotationArrowPath(position, textPosition, color) : "";
    return `${arrow}<text x="${safeNumber(textPosition.x)}" y="${safeNumber(textPosition.y)}" ${attrs} fill="${color}" font-family="Helvetica, Arial, sans-serif" font-size="12">${escapeXml(primitive.text)}</text>`;
  }
  if (primitive.kind === "polygon") {
    const points = primitive.points.map(map);
    if (points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
      return "";
    }
    const path = points.map((point, index) =>
      `${index === 0 ? "M" : "L"}${safeNumber(point.x)} ${safeNumber(point.y)}`,
    ).join(" ") + " Z";
    return `<path d="${path}" fill="${color}" fill-opacity="${safeNumber(primitive.fillOpacity)}" stroke="${color}" stroke-width="${safeNumber(primitive.style.width)}" stroke-opacity="${safeNumber(primitive.style.opacity ?? 1)}" stroke-linejoin="round"/>`;
  }
  const dash = dashArray(primitive.style);
  const dashAttribute = dash ? ` stroke-dasharray="${escapeXml(dash)}"` : "";
  const opacity = primitive.style.opacity ?? 1;
  const style = `fill="none" stroke="${color}" stroke-width="${safeNumber(primitive.style.width)}" stroke-opacity="${safeNumber(opacity)}" stroke-linejoin="round" stroke-linecap="${primitive.style.dash === "DOTTED" ? "round" : "butt"}"${dashAttribute}`;
  if (primitive.kind === "errorbar") {
    const center = map(primitive.point);
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) return "";
    const segments: string[] = [];
    if (primitive.yError && primitive.yError > 0) {
      const lower = map({ x: primitive.point.x, y: primitive.point.y - primitive.yError });
      const upper = map({ x: primitive.point.x, y: primitive.point.y + primitive.yError });
      if ([lower.x, lower.y, upper.x, upper.y].every(Number.isFinite)) {
        segments.push(
          `M${safeNumber(center.x)} ${safeNumber(lower.y)}V${safeNumber(upper.y)}`,
          `M${safeNumber(center.x - primitive.capSize)} ${safeNumber(lower.y)}H${safeNumber(center.x + primitive.capSize)}`,
          `M${safeNumber(center.x - primitive.capSize)} ${safeNumber(upper.y)}H${safeNumber(center.x + primitive.capSize)}`,
        );
      }
    }
    if (primitive.xError && primitive.xError > 0) {
      const lower = map({ x: primitive.point.x - primitive.xError, y: primitive.point.y });
      const upper = map({ x: primitive.point.x + primitive.xError, y: primitive.point.y });
      if ([lower.x, lower.y, upper.x, upper.y].every(Number.isFinite)) {
        segments.push(
          `M${safeNumber(lower.x)} ${safeNumber(center.y)}H${safeNumber(upper.x)}`,
          `M${safeNumber(lower.x)} ${safeNumber(center.y - primitive.capSize)}V${safeNumber(center.y + primitive.capSize)}`,
          `M${safeNumber(upper.x)} ${safeNumber(center.y - primitive.capSize)}V${safeNumber(center.y + primitive.capSize)}`,
        );
      }
    }
    return segments.length ? `<path d="${segments.join(" ")}" ${style}/>` : "";
  }
  if (primitive.kind === "line") {
    const path = linePath(primitive.points, map, plotWidth, plotHeight);
    const line = path ? `<path d="${path}" ${style}/>` : "";
    if (!primitive.label) return line;
    const position = map(primitive.label.point);
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return line;
    const textPosition = {
      x: position.x + (primitive.label.offset?.x ?? 0),
      y: position.y + (primitive.label.offset?.y ?? 0),
    };
    const arrow = primitive.label.arrow
      ? annotationArrowPath(position, textPosition, color)
      : "";
    return `${line}${arrow}<text x="${safeNumber(textPosition.x)}" y="${safeNumber(textPosition.y)}" fill="${color}" font-family="Helvetica, Arial, sans-serif" font-size="12" text-anchor="middle" dominant-baseline="middle">${escapeXml(primitive.label.text)}</text>`;
  }
  if (primitive.kind === "region") {
    const segments: string[] = [];
    let start = 0;
    const count = Math.min(primitive.lower.length, primitive.upper.length);
    for (let index = 0; index <= count; index += 1) {
      const lower = primitive.lower[index];
      const upper = primitive.upper[index];
      const isValid = index < count && lower !== null && upper !== null;
      if (isValid && index < count) continue;
      const end = index - 1;
      if (end > start) {
        const lowerMapped = primitive.lower.slice(start, end + 1).map((point) => point && map(point));
        const upperMapped = primitive.upper.slice(start, end + 1).map((point) => point && map(point));
        if (lowerMapped.every(Boolean) && upperMapped.every(Boolean)) {
          const points = [
            ...lowerMapped as Array<{ x: number; y: number }>,
            ...[...upperMapped as Array<{ x: number; y: number }>].reverse(),
          ];
          const d = points.map((point, pointIndex) =>
            `${pointIndex ? "L" : "M"}${safeNumber(point.x)} ${safeNumber(point.y)}`,
          ).join(" ") + " Z";
          segments.push(`<path d="${d}" fill="${color}" fill-opacity="${safeNumber(primitive.fillOpacity)}" stroke="none"/>`);
        }
      }
      start = index + 1;
    }
    const boundaries = [
      [primitive.lower, primitive.lowerBoundary, primitive.lowerInclusive],
      [primitive.upper, primitive.upperBoundary, primitive.upperInclusive],
    ] as const;
    for (const [points, visible, inclusive] of boundaries) {
      if (!visible) continue;
      const d = linePath(points, map, plotWidth, plotHeight);
      if (d) {
        const boundaryDash = inclusive
          ? dashAttribute
          : ` stroke-dasharray="${safeNumber(primitive.style.width * 6)} ${safeNumber(primitive.style.width * 4)}"`;
        const boundaryStyle = `fill="none" stroke="${color}" stroke-width="${safeNumber(primitive.style.width)}" stroke-opacity="${safeNumber(opacity)}" stroke-linejoin="round" stroke-linecap="butt"${boundaryDash}`;
        segments.push(`<path d="${d}" ${boundaryStyle}/>`);
      }
    }
    return segments.join("");
  }
  if (primitive.kind === "marker") {
    const position = map(primitive.point);
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return "";
    const marker = markerShape(
      primitive.shape,
      position.x,
      position.y,
      primitive.size / 2,
      primitive.style.color,
      primitive.style.opacity ?? 1,
    );
    if (!primitive.label) return marker;
    const textPosition = {
      x: position.x + (primitive.label.offset?.x ?? 0),
      y: position.y + (primitive.label.offset?.y ?? 0),
    };
    const placement = primitive.label.orientation === "ABOVE"
      ? `x="${safeNumber(textPosition.x)}" y="${safeNumber(textPosition.y - primitive.size / 2 - 5)}" text-anchor="middle" dominant-baseline="auto"`
      : primitive.label.orientation === "BELOW"
        ? `x="${safeNumber(textPosition.x)}" y="${safeNumber(textPosition.y + primitive.size / 2 + 5)}" text-anchor="middle" dominant-baseline="hanging"`
        : primitive.label.orientation === "LEFT"
          ? `x="${safeNumber(textPosition.x - primitive.size / 2 - 5)}" y="${safeNumber(textPosition.y)}" text-anchor="end" dominant-baseline="middle"`
          : `x="${safeNumber(textPosition.x + primitive.size / 2 + 5)}" y="${safeNumber(textPosition.y)}" text-anchor="start" dominant-baseline="middle"`;
    const arrow = primitive.label.arrow
      ? annotationArrowPath(position, textPosition, color)
      : "";
    return `${marker}${arrow}<text ${placement} fill="${color}" font-family="Helvetica, Arial, sans-serif" font-size="12">${escapeXml(primitive.label.text)}</text>`;
  }
  const origin = map({ x: 0, y: 0 });
  const tip = map(primitive.point);
  if (![origin.x, origin.y, tip.x, tip.y].every(Number.isFinite)) return "";
  const dx = tip.x - origin.x;
  const dy = tip.y - origin.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return `<circle cx="${safeNumber(tip.x)}" cy="${safeNumber(tip.y)}" r="3" fill="${color}" opacity="${safeNumber(opacity)}"/>`;
  }
  const headSize = 8;
  const angle = Math.atan2(dy, dx);
  const wing = 0.48;
  const arrowPoints = [
    `${safeNumber(tip.x)},${safeNumber(tip.y)}`,
    `${safeNumber(tip.x - headSize * Math.cos(angle - wing))},${safeNumber(tip.y - headSize * Math.sin(angle - wing))}`,
    `${safeNumber(tip.x - headSize * Math.cos(angle + wing))},${safeNumber(tip.y - headSize * Math.sin(angle + wing))}`,
  ].join(" ");
  const lineOpacity = opacity * (primitive.subdued ? 0.4 : 1);
  const vectorDash = primitive.subdued ? ` stroke-dasharray="5 4"` : dashAttribute;
  const line = `<path d="M${safeNumber(origin.x)} ${safeNumber(origin.y)} L${safeNumber(tip.x)} ${safeNumber(tip.y)}" fill="none" stroke="${color}" stroke-width="${safeNumber(primitive.style.width)}" stroke-opacity="${safeNumber(lineOpacity)}"${vectorDash}/>`;
  const arrow = primitive.subdued ? "" : `<polygon points="${arrowPoints}" fill="${color}" fill-opacity="${safeNumber(lineOpacity)}"/>`;
  const label = primitive.label
    ? `<text x="${safeNumber(tip.x + 5)}" y="${safeNumber(tip.y - 5)}" fill="${color}" font-family="Helvetica, Arial, sans-serif" font-size="12">${escapeXml(primitive.label)}</text>`
    : "";
  return `${line}${arrow}${label}`;
}

function renderLegend(
  items: FigureLegendItem[],
  x: number,
  y: number,
  theme: FigureThemeColors,
): string {
  if (items.length === 0) return "";
  const width = Math.min(180, Math.max(92, ...items.map((item) => item.label.length * 6.4 + 42)));
  const height = items.length * 18 + 10;
  const output = [
    `<rect x="${safeNumber(x)}" y="${safeNumber(y)}" width="${safeNumber(width)}" height="${safeNumber(height)}" rx="3" fill="${theme.background}" fill-opacity="0.94" stroke="${theme.axis}" stroke-width="0.7"/>`,
  ];
  items.forEach((item, index) => {
    const centerY = y + 14 + index * 18;
    const dash = dashArray({ color: item.color, width: item.width, dash: item.dash });
    const dashAttribute = dash ? ` stroke-dasharray="${escapeXml(dash)}"` : "";
    output.push(`<path d="M${safeNumber(x + 8)} ${safeNumber(centerY)}H${safeNumber(x + 28)}" fill="none" stroke="${escapeXml(item.color)}" stroke-width="${safeNumber(item.width)}"${dashAttribute}/>`);
    if (item.marker) {
      output.push(markerShape(item.marker, x + 18, centerY, 3.2, item.color, 1));
    }
    output.push(`<text x="${safeNumber(x + 34)}" y="${safeNumber(centerY + 4)}" fill="${theme.text}" font-family="Helvetica, Arial, sans-serif" font-size="11">${escapeXml(item.label)}</text>`);
  });
  return output.join("");
}

function renderColorbar(
  colorbar: FigureColorbar,
  x: number,
  y: number,
  theme: FigureThemeColors,
  id: number,
): string {
  const gradientId = `figure-colorbar-${id}`;
  const stops = colorMapGradient(colorbar.colorMap)
    .map((color, index, colors) =>
      `<stop offset="${safeNumber((index / (colors.length - 1)) * 100)}%" stop-color="${escapeXml(color)}"/>`,
    )
    .join("");
  const barHeight = 84;
  return [
    `<defs><linearGradient id="${gradientId}" x1="0%" y1="100%" x2="0%" y2="0%">${stops}</linearGradient></defs>`,
    `<text x="${safeNumber(x + 24)}" y="${safeNumber(y - 6)}" fill="${theme.text}" font-family="Helvetica, Arial, sans-serif" font-size="10" text-anchor="end">${escapeXml(colorbar.label)}</text>`,
    `<rect x="${safeNumber(x)}" y="${safeNumber(y)}" width="12" height="${barHeight}" fill="url(#${gradientId})" stroke="${theme.axis}" stroke-width="0.6"/>`,
    `<text x="${safeNumber(x - 4)}" y="${safeNumber(y + 4)}" fill="${theme.text}" font-family="Helvetica, Arial, sans-serif" font-size="9" text-anchor="end">${escapeXml(formatTick(colorbar.max))}</text>`,
    `<text x="${safeNumber(x - 4)}" y="${safeNumber(y + barHeight)}" fill="${theme.text}" font-family="Helvetica, Arial, sans-serif" font-size="9" text-anchor="end">${escapeXml(formatTick(colorbar.min))}</text>`,
  ].join("");
}

function renderPanel(
  panel: FigurePanel,
  theme: FigureThemeColors,
  showGrid: boolean,
  showAxes: boolean,
  showFrame: boolean,
  tickDirection: FigureTickDirection,
  legend: FigureLegendItem[] | undefined,
  colorbar: FigureColorbar | undefined,
  offsetX: number,
  offsetY: number,
  cellWidth: number,
  cellHeight: number,
  id: number,
): string {
  const margins = { left: 48, right: 12, top: 16, bottom: 36 };
  const plotWidth = Math.max(1, cellWidth - margins.left - margins.right);
  const plotHeight = Math.max(1, cellHeight - margins.top - margins.bottom);
  const plotX = offsetX + margins.left;
  const plotY = offsetY + margins.top;
  const minX = axisTransform(panel.xAxis.min, panel.xAxis);
  const maxX = axisTransform(panel.xAxis.max, panel.xAxis);
  const minY = axisTransform(panel.yAxis.min, panel.yAxis);
  const maxY = axisTransform(panel.yAxis.max, panel.yAxis);
  if (![minX, maxX, minY, maxY].every(Number.isFinite)) {
    throw new Error(`Panel ${panel.id} has an invalid axis range.`);
  }
  const map = (point: { x: number; y: number }) => {
    const x = axisTransform(point.x, panel.xAxis);
    const y = axisTransform(point.y, panel.yAxis);
    return {
      x: plotX + ((x - minX) / (maxX - minX)) * plotWidth,
      y: plotY + plotHeight - ((y - minY) / (maxY - minY)) * plotHeight,
    };
  };
  const clipId = `figure-panel-${id}-clip`;
  const output: string[] = [
    `<defs><clipPath id="${clipId}"><rect x="${safeNumber(plotX)}" y="${safeNumber(plotY)}" width="${safeNumber(plotWidth)}" height="${safeNumber(plotHeight)}"/></clipPath></defs>`,
  ];
  const xTicks = tickValues(panel.xAxis, Math.max(2, Math.floor(plotWidth / 86)));
  const yTicks = tickValues(panel.yAxis, Math.max(2, Math.floor(plotHeight / 62)));
  output.push(`<rect x="${safeNumber(plotX)}" y="${safeNumber(plotY)}" width="${safeNumber(plotWidth)}" height="${safeNumber(plotHeight)}" fill="${theme.background}"/>`);
  if (showGrid) {
    for (const tick of xTicks) {
      const point = map({ x: tick, y: panel.yAxis.min });
      output.push(`<path d="M${safeNumber(point.x)} ${safeNumber(plotY)}V${safeNumber(plotY + plotHeight)}" stroke="${theme.grid}" stroke-width="1"/>`);
    }
    for (const tick of yTicks) {
      const point = map({ x: panel.xAxis.min, y: tick });
      output.push(`<path d="M${safeNumber(plotX)} ${safeNumber(point.y)}H${safeNumber(plotX + plotWidth)}" stroke="${theme.grid}" stroke-width="1"/>`);
    }
  }
  for (const tick of xTicks) {
    const point = map({ x: tick, y: panel.yAxis.min });
    output.push(`<text x="${safeNumber(point.x + 4)}" y="${safeNumber(plotY + plotHeight - 4)}" fill="${theme.text}" font-family="Helvetica, Arial, sans-serif" font-size="11">${escapeXml(formatTick(tick))}</text>`);
  }
  for (const tick of yTicks) {
    const point = map({ x: panel.xAxis.min, y: tick });
    output.push(`<text x="${safeNumber(plotX - 7)}" y="${safeNumber(point.y + 4)}" fill="${theme.text}" font-family="Helvetica, Arial, sans-serif" font-size="11" text-anchor="end">${escapeXml(formatTick(tick))}</text>`);
  }
  if (showAxes) {
    if (panel.xAxis.min <= 0 && panel.xAxis.max >= 0) {
      const axis = map({ x: 0, y: 0 });
      output.push(`<path d="M${safeNumber(axis.x)} ${safeNumber(plotY)}V${safeNumber(plotY + plotHeight)}" stroke="${theme.axis}" stroke-width="1.3"/>`);
    }
    if (panel.yAxis.min <= 0 && panel.yAxis.max >= 0) {
      const axis = map({ x: 0, y: 0 });
      output.push(`<path d="M${safeNumber(plotX)} ${safeNumber(axis.y)}H${safeNumber(plotX + plotWidth)}" stroke="${theme.axis}" stroke-width="1.3"/>`);
    }
  }
  if (tickDirection !== "none") {
    const tickSize = 4;
    const horizontalAxisY = showAxes && panel.yAxis.min <= 0 && panel.yAxis.max >= 0
      ? map({ x: 0, y: 0 }).y
      : plotY + plotHeight;
    const verticalAxisX = showAxes && panel.xAxis.min <= 0 && panel.xAxis.max >= 0
      ? map({ x: 0, y: 0 }).x
      : plotX;
    const inside = tickDirection === "inside";
    for (const tick of xTicks) {
      if (tick === 0) continue;
      const x = map({ x: tick, y: panel.yAxis.min }).x;
      const edgeY = inside ? horizontalAxisY - tickSize : horizontalAxisY + tickSize;
      output.push(`<path d="M${safeNumber(x)} ${safeNumber(horizontalAxisY)}V${safeNumber(edgeY)}" stroke="${theme.axis}" stroke-width="1"/>`);
    }
    for (const tick of yTicks) {
      if (tick === 0) continue;
      const y = map({ x: panel.xAxis.min, y: tick }).y;
      const edgeX = inside ? verticalAxisX + tickSize : verticalAxisX - tickSize;
      output.push(`<path d="M${safeNumber(verticalAxisX)} ${safeNumber(y)}H${safeNumber(edgeX)}" stroke="${theme.axis}" stroke-width="1"/>`);
    }
  }
  if (showFrame) {
    output.push(`<rect x="${safeNumber(plotX)}" y="${safeNumber(plotY)}" width="${safeNumber(plotWidth)}" height="${safeNumber(plotHeight)}" fill="none" stroke="${theme.axis}" stroke-width="1"/>`);
  }
  output.push(`<g clip-path="url(#${clipId})">`);
  for (const primitive of panel.primitives) {
    output.push(renderPrimitive(primitive, map, plotWidth, plotHeight));
  }
  output.push("</g>");
  if (panel.xAxis.label) {
    output.push(`<text x="${safeNumber(plotX + plotWidth)}" y="${safeNumber(offsetY + cellHeight - 5)}" fill="${theme.text}" font-family="Helvetica, Arial, sans-serif" font-size="11" text-anchor="end">${escapeXml(panel.xAxis.label)}</text>`);
  }
  if (panel.yAxis.label) {
    output.push(`<text x="${safeNumber(offsetX + 8)}" y="${safeNumber(plotY + 10)}" fill="${theme.text}" font-family="Helvetica, Arial, sans-serif" font-size="11">${escapeXml(panel.yAxis.label)}</text>`);
  }
  if (legend) {
    output.push(renderLegend(
      legend,
      plotX + plotWidth - Math.min(180, Math.max(92, ...legend.map((item) => item.label.length * 6.4 + 42))) - 8,
      plotY + 8,
      theme,
    ));
  }
  if (colorbar) {
    output.push(renderColorbar(
      colorbar,
      plotX + plotWidth - 16,
      plotY + plotHeight - 106,
      theme,
      id,
    ));
  }
  return output.join("");
}

export function renderFigureSvg(figure: FigureDocument): string {
  validateFigure(figure);
  const { widthMm, heightMm } = figure.size;
  const theme = getFigureThemeColors(figure.theme ?? "paper");
  const width = widthMm * PX_PER_MM;
  const height = heightMm * PX_PER_MM;
  const columns = figure.layout.columns;
  const rows = figure.layout.rows;
  const gap = figure.layout.gapMm * PX_PER_MM;
  const cellWidth = (width - gap * (columns - 1)) / columns;
  const cellHeight = (height - gap * (rows - 1)) / rows;
  const panels = figure.panels.map((panel, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return renderPanel(
      panel,
      theme,
      figure.showGrid !== false,
      figure.showAxes !== false,
      figure.showFrame === true,
      figure.tickDirection ?? "none",
      index === 0 && figure.showLegend ? figure.legend : undefined,
      index === 0 ? figure.colorbar : undefined,
      column * (cellWidth + gap),
      row * (cellHeight + gap),
      cellWidth,
      cellHeight,
      index,
    );
  }).join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${safeNumber(widthMm)}mm" height="${safeNumber(heightMm)}mm" viewBox="0 0 ${safeNumber(width)} ${safeNumber(height)}" role="img" aria-label="Scientific graph">`,
    `<rect width="${safeNumber(width)}" height="${safeNumber(height)}" fill="${theme.background}"/>`,
    panels,
    "</svg>",
  ].join("");
}

export function figurePdfPageSize(figure: FigureDocument): { widthPt: number; heightPt: number } {
  validateFigure(figure);
  return {
    widthPt: figure.size.widthMm * PT_PER_MM,
    heightPt: figure.size.heightMm * PT_PER_MM,
  };
}
