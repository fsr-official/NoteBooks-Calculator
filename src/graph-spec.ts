import type { ImportedTable } from "./data-import";
import type { FigureTheme, FigureTickDirection } from "./figure";
import type { AxisScale } from "./viewport";

export const GRAPH_SPEC_VERSION = 1;
export const MAX_GRAPH_SPEC_BYTES = 10 * 1024 * 1024;
const MAX_EXPRESSIONS = 100;
const MAX_DSL_SOURCE_CHARS = 1_000_000;

export type ImportedPlotType =
  | "LINE"
  | "STEP"
  | "STEM"
  | "HISTOGRAM"
  | "BOX"
  | "VIOLIN"
  | "HEXBIN"
  | "CONTOURF"
  | "QUIVER"
  | "STREAM"
  | "POLAR"
  | "TERNARY";

export type GraphSpec = {
  version: 1;
  mode: "expressions" | "dsl";
  expressions: Array<{
    latex: string;
    color: string;
    visible: boolean;
    lineWidth: number;
    lineStyle: "SOLID" | "DASHED" | "DOTTED";
    annotationText: string;
    annotationArrow: boolean;
    annotationOffset: { x: number; y: number };
    panelIndex: number;
    sliderValues: Record<string, number>;
  }>;
  dsl?: {
    source: string;
    sliderValues: Record<string, number>;
  };
  importedData?: {
    table: ImportedTable;
    xColumn: string;
    yColumn: string;
    thirdColumn: string;
    zColumn: string;
    uColumn: string;
    vColumn: string;
    plotType: ImportedPlotType;
    stepWhere: "PRE" | "POST" | "MID";
    showPoints: boolean;
    pointStyle: "POINT" | "OPEN" | "SQUARE" | "TRIANGLE" | "DIAMOND" | "CROSS" | "PLUS" | "STAR";
    pointSize: number;
    colorBy: "NONE" | "X" | "Y";
    colorMap: "viridis" | "plasma" | "cividis";
    showColorbar: boolean;
  };
  figure: {
    layout: { rows: number; columns: number };
    axisScales: { x: AxisScale; y: AxisScale };
    size: { widthMm: number; heightMm: number };
    theme: FigureTheme;
    appearance: {
      showGrid: boolean;
      showAxes: boolean;
      showFrame: boolean;
      tickDirection: FigureTickDirection;
      showLegend: boolean;
    };
    viewport: { xMin: number; xMax: number; yMin: number; yMax: number };
    is3d: boolean;
    plane: "xy" | "xz" | "yz";
    axes3d: { xLogScale: boolean; yLogScale: boolean; zLogScale: boolean };
    camera?: {
      position: [number, number, number];
      target: [number, number, number];
    };
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isBoundedString(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.length <= maximum;
}

function isSliderMap(value: unknown): value is Record<string, number> {
  return isRecord(value) &&
    Object.keys(value).length <= 100 &&
    Object.entries(value).every(([name, amount]) =>
      name.length > 0 && name.length <= 64 && isFiniteNumber(amount)
    );
}

function isImportedTable(value: unknown): value is ImportedTable {
  if (!isRecord(value) || !Array.isArray(value.columns)) return false;
  if (
    !Number.isInteger(value.rowCount) ||
    (value.rowCount as number) < 0 ||
    (value.rowCount as number) > 100_000 ||
    value.columns.length === 0 ||
    value.columns.length > 128 ||
    (value.rowCount as number) * value.columns.length > 1_000_000 ||
    !isBoundedString(value.sourceName, 256) ||
    (value.format !== "csv" && value.format !== "npy")
  ) {
    return false;
  }
  const names = new Set<string>();
  const columnsValid = value.columns.every((column) => {
    if (
      !isRecord(column) ||
      !isBoundedString(column.name, 128) ||
      column.name.trim().length === 0 ||
      !Array.isArray(column.values) ||
      column.values.length !== value.rowCount ||
      !column.values.every((cell) => cell === null || isFiniteNumber(cell))
    ) {
      return false;
    }
    if (names.has(column.name)) return false;
    names.add(column.name);
    return true;
  });
  return columnsValid &&
    (value.ignoredColumns === undefined ||
      (Array.isArray(value.ignoredColumns) &&
        value.ignoredColumns.length <= 128 &&
        value.ignoredColumns.every((column) => isBoundedString(column, 128))));
}

function isExpression(value: unknown): value is GraphSpec["expressions"][number] {
  if (!isRecord(value) || !isRecord(value.annotationOffset)) return false;
  return isBoundedString(value.latex, 4_000) &&
    typeof value.visible === "boolean" &&
    typeof value.annotationArrow === "boolean" &&
    isBoundedString(value.annotationText, 120) &&
    typeof value.color === "string" &&
    /^#[\da-f]{6}$/i.test(value.color) &&
    isFiniteNumber(value.lineWidth) &&
    value.lineWidth >= 0.5 &&
    value.lineWidth <= 8 &&
    ["SOLID", "DASHED", "DOTTED"].includes(String(value.lineStyle)) &&
    isFiniteNumber(value.annotationOffset.x) &&
    Math.abs(value.annotationOffset.x) <= 200 &&
    isFiniteNumber(value.annotationOffset.y) &&
    Math.abs(value.annotationOffset.y) <= 200 &&
    Number.isInteger(value.panelIndex) &&
    (value.panelIndex as number) >= 0 &&
    (value.panelIndex as number) <= 3 &&
    isSliderMap(value.sliderValues);
}

function isImportedData(value: unknown): value is NonNullable<GraphSpec["importedData"]> {
  if (!isRecord(value)) return false;
  const columnNames = [
    value.xColumn,
    value.yColumn,
    value.thirdColumn,
    value.zColumn,
    value.uColumn,
    value.vColumn,
  ];
  if (
    !isImportedTable(value.table) ||
    !columnNames.every((name) => isBoundedString(name, 128)) ||
    ![
      "LINE", "STEP", "STEM", "HISTOGRAM", "BOX", "VIOLIN", "HEXBIN",
      "CONTOURF", "QUIVER", "STREAM", "POLAR", "TERNARY",
    ].includes(String(value.plotType)) ||
    !["PRE", "POST", "MID"].includes(String(value.stepWhere)) ||
    typeof value.showPoints !== "boolean" ||
    ![
      "POINT", "OPEN", "SQUARE", "TRIANGLE", "DIAMOND", "CROSS", "PLUS", "STAR",
    ].includes(String(value.pointStyle)) ||
    !isFiniteNumber(value.pointSize) ||
    value.pointSize < 2 ||
    value.pointSize > 24 ||
    !["NONE", "X", "Y"].includes(String(value.colorBy)) ||
    !["viridis", "plasma", "cividis"].includes(String(value.colorMap)) ||
    typeof value.showColorbar !== "boolean"
  ) {
    return false;
  }
  const table = value.table;
  const selectedValues = (name: string): Array<number | null> =>
    name === "__row_index__"
      ? Array.from({ length: table.rowCount }, (_, index) => index)
      : table.columns.find((column) => column.name === name)?.values ?? [];
  const xValues = selectedValues(value.xColumn as string);
  const yValues = selectedValues(value.yColumn as string);
  if (
    xValues.length !== table.rowCount ||
    yValues.length !== table.rowCount ||
    value.xColumn === value.yColumn
  ) {
    return false;
  }
  const plotType = value.plotType as ImportedPlotType;
  const supportsColorbar = plotType === "HEXBIN" ||
    plotType === "CONTOURF" ||
    (!["HISTOGRAM", "BOX", "VIOLIN", "QUIVER", "STREAM"].includes(plotType) &&
      value.colorBy !== "NONE" &&
      value.showPoints === true);
  if (value.showColorbar === true && !supportsColorbar) return false;
  const distinctColumns = plotType === "TERNARY"
    ? [value.xColumn, value.yColumn, value.thirdColumn]
    : plotType === "CONTOURF"
    ? [value.xColumn, value.yColumn, value.zColumn]
    : plotType === "QUIVER" || plotType === "STREAM"
    ? [value.xColumn, value.yColumn, value.uColumn, value.vColumn]
    : [];
  if (new Set(distinctColumns).size !== distinctColumns.length) return false;
  if (plotType === "CONTOURF" || plotType === "QUIVER" || plotType === "STREAM") {
    const xGrid = new Set<number>();
    const yGrid = new Set<number>();
    const coordinates = new Set<string>();
    for (let index = 0; index < table.rowCount; index += 1) {
      const x = xValues[index];
      const y = yValues[index];
      if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
        return false;
      }
      xGrid.add(x);
      yGrid.add(y);
      coordinates.add(`${x}\u0000${y}`);
    }
    if (
      xGrid.size < 2 ||
      yGrid.size < 2 ||
      xGrid.size > 24 ||
      yGrid.size > 24 ||
      xGrid.size * yGrid.size !== table.rowCount ||
      coordinates.size !== table.rowCount
    ) {
      return false;
    }
    const requiredFieldColumns = plotType === "CONTOURF"
      ? [value.zColumn as string]
      : [value.uColumn as string, value.vColumn as string];
    if (
      requiredFieldColumns.some((name) =>
        selectedValues(name).length !== table.rowCount ||
        selectedValues(name).some((cell) => cell === null)
      )
    ) {
      return false;
    }
  } else if (plotType === "TERNARY") {
    const third = selectedValues(value.thirdColumn as string);
    if (
      third.length !== table.rowCount ||
      xValues.some((a, index) => a === null || yValues[index] === null || third[index] === null) ||
      xValues.some((a, index) => (a as number) < 0 || (yValues[index] as number) < 0 ||
        (third[index] as number) < 0 ||
        (a as number) + (yValues[index] as number) + (third[index] as number) <= 0)
    ) {
      return false;
    }
  } else if (plotType === "POLAR") {
    if (
      !xValues.some((x, index) => x !== null && yValues[index] !== null) ||
      yValues.some((radius, index) =>
        xValues[index] !== null && radius !== null && radius < 0
      )
    ) {
      return false;
    }
  }
  return xValues.some((x, index) => x !== null && yValues[index] !== null);
}

function isCamera(value: unknown): value is NonNullable<GraphSpec["figure"]["camera"]> {
  if (!isRecord(value) || !Array.isArray(value.position) || !Array.isArray(value.target)) {
    return false;
  }
  const position = value.position as unknown[];
  const target = value.target as unknown[];
  return position.length === 3 &&
    target.length === 3 &&
    [...position, ...target].every(
      (component) => isFiniteNumber(component) && Math.abs(component) <= 2_000,
    ) &&
    position.some((component, index) => component !== target[index]);
}

export function isGraphSpec(value: unknown): value is GraphSpec {
  if (!isRecord(value) || !isRecord(value.figure)) return false;
  const figure = value.figure;
  const layout = figure.layout;
  const scales = figure.axisScales;
  const size = figure.size;
  const appearance = figure.appearance;
  const viewport = figure.viewport;
  const axes3d = figure.axes3d;
  if (
    value.version !== GRAPH_SPEC_VERSION ||
    (value.mode !== "expressions" && value.mode !== "dsl") ||
    !Array.isArray(value.expressions) ||
    value.expressions.length > MAX_EXPRESSIONS ||
    !value.expressions.every(isExpression) ||
    (value.mode === "dsl" &&
      (!isRecord(value.dsl) ||
        !isBoundedString(value.dsl.source, MAX_DSL_SOURCE_CHARS) ||
        !isSliderMap(value.dsl.sliderValues) ||
        value.expressions.length > 0)) ||
    (value.mode === "expressions" && value.dsl !== undefined) ||
    (value.importedData !== undefined && value.mode !== "expressions") ||
    !isRecord(layout) ||
    !Number.isInteger(layout.rows) ||
    !Number.isInteger(layout.columns) ||
    (layout.rows as number) < 1 ||
    (layout.columns as number) < 1 ||
    (layout.rows as number) * (layout.columns as number) > 4 ||
    !isRecord(scales) ||
    !["linear", "log", "symlog"].includes(String(scales.x)) ||
    !["linear", "log", "symlog"].includes(String(scales.y)) ||
    !isRecord(size) ||
    !isFiniteNumber(size.widthMm) ||
    size.widthMm < 40 ||
    size.widthMm > 1000 ||
    !isFiniteNumber(size.heightMm) ||
    size.heightMm < 40 ||
    size.heightMm > 1000 ||
    !["paper", "night", "monochrome"].includes(String(figure.theme)) ||
    !isRecord(appearance) ||
    typeof appearance.showGrid !== "boolean" ||
    typeof appearance.showAxes !== "boolean" ||
    typeof appearance.showFrame !== "boolean" ||
    !["none", "inside", "outside"].includes(String(appearance.tickDirection)) ||
    typeof appearance.showLegend !== "boolean" ||
    !isRecord(viewport) ||
    ![viewport.xMin, viewport.xMax, viewport.yMin, viewport.yMax].every(isFiniteNumber) ||
    typeof figure.is3d !== "boolean" ||
    !["xy", "xz", "yz"].includes(String(figure.plane)) ||
    !isRecord(axes3d) ||
    typeof axes3d.xLogScale !== "boolean" ||
    typeof axes3d.yLogScale !== "boolean" ||
    typeof axes3d.zLogScale !== "boolean" ||
    (figure.camera !== undefined && !isCamera(figure.camera))
  ) {
    return false;
  }
  const xMin = viewport.xMin;
  const xMax = viewport.xMax;
  const yMin = viewport.yMin;
  const yMax = viewport.yMax;
  const is3d = figure.is3d === true;
  const positiveXRange =
    axes3d.xLogScale === true ||
    (figure.plane === "yz" && axes3d.yLogScale === true);
  const positiveYRange =
    axes3d.yLogScale === true ||
    (figure.plane !== "xy" && axes3d.zLogScale === true);
  if (
    !isFiniteNumber(xMin) ||
    !isFiniteNumber(xMax) ||
    !isFiniteNumber(yMin) ||
    !isFiniteNumber(yMax) ||
    xMin >= xMax ||
    yMin >= yMax ||
    (scales.x === "log" && xMin <= 0) ||
    (scales.y === "log" && yMin <= 0) ||
    (is3d && positiveXRange && xMin <= 0) ||
    (is3d && positiveYRange && yMin <= 0)
  ) {
    return false;
  }
  if (
    value.mode === "dsl" &&
    ((layout.rows as number) !== 1 ||
      (layout.columns as number) !== 1 ||
      scales.x !== "linear" ||
      scales.y !== "linear")
  ) {
    return false;
  }
  if (
    value.expressions.some(
      (expression) => expression.panelIndex >= (layout.rows as number) * (layout.columns as number),
    )
  ) {
    return false;
  }
  if (value.importedData !== undefined) {
    const data = value.importedData;
    if (!isImportedData(data)) return false;
    if (
      ["CONTOURF", "QUIVER", "STREAM"].includes(data.plotType) &&
      (scales.x !== "linear" || scales.y !== "linear")
    ) {
      return false;
    }
    if (
      [data.xColumn, data.yColumn].some(
      (name) =>
        name !== "__row_index__" &&
        !data.table.columns.some((column) => column.name === name),
      ) ||
      [
        data.thirdColumn,
        data.zColumn,
        data.uColumn,
        data.vColumn,
      ].some((name) =>
        name !== "__row_index__" &&
        !data.table.columns.some((column) => column.name === name)
      )
    ) {
      return false;
    }
  }
  return true;
}

export function serializeGraphSpec(value: unknown): string {
  if (!isGraphSpec(value)) {
    throw new Error("The graph contains invalid or unsupported settings.");
  }
  const serialized = JSON.stringify(value, null, 2);
  if (new TextEncoder().encode(serialized).byteLength > MAX_GRAPH_SPEC_BYTES) {
    throw new Error(`Graph specifications are limited to ${MAX_GRAPH_SPEC_BYTES / 1024 / 1024} MB.`);
  }
  return serialized;
}

export function parseGraphSpec(source: string): GraphSpec {
  if (new TextEncoder().encode(source).byteLength > MAX_GRAPH_SPEC_BYTES) {
    throw new Error(`Graph specifications are limited to ${MAX_GRAPH_SPEC_BYTES / 1024 / 1024} MB.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new Error("The graph specification is not valid JSON.");
  }
  if (!isGraphSpec(parsed)) {
    throw new Error(`The graph specification has invalid data or an unsupported version (expected ${GRAPH_SPEC_VERSION}).`);
  }
  return parsed;
}
