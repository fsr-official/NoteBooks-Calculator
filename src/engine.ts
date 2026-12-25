export type WasmEngine = {
  memory: WebAssembly.Memory;
  alloc: (byteLength: number) => number;
  dealloc: (pointer: number, byteLength: number) => void;
  analyze_expression: (expressionPointer: number, expressionLength: number) => number;
  analyze_3d_expression: (expressionPointer: number, expressionLength: number) => number;
  compile_dsl: (sourcePointer: number, sourceLength: number) => number;
  sample_dsl: (
    sourcePointer: number,
    sourceLength: number,
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    variablesPointer: number,
    variablesLength: number,
    useDocumentBounds: number,
    is3d: number,
    xLogScale: number,
    yLogScale: number,
    zLogScale: number,
    plane: number,
    sampleCount: number,
  ) => number;
  sample_surface: (
    expressionPointer: number,
    expressionLength: number,
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    variablesPointer: number,
    variablesLength: number,
    xLogScale: number,
    yLogScale: number,
    outputPointer: number,
    columns: number,
    rows: number,
  ) => number;
  sample: (
    expressionPointer: number,
    expressionLength: number,
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    variablesPointer: number,
    variablesLength: number,
    xLogScale: number,
    yLogScale: number,
    outputPointer: number,
    sampleCount: number,
    ansPointer: number,
    ansLength: number,
  ) => number;
};

export type GraphExpression = {
  id: string;
  latex?: string;
  type?: "expression" | "text" | "table";
  color?: string;
  hidden?: boolean;
  [key: string]: unknown;
};

export type GraphDocument = {
  expressions: GraphExpression[];
  options?: Record<string, boolean>;
  settings?: Record<string, string | boolean>;
  bounds?: {
    left: number;
    right: number;
    bottom: number;
    top: number;
    zMin?: number;
    zMax?: number;
  };
};

export type DslDiagnostic = {
  phase: string;
  severity: string;
  code: string;
  message: string;
  line: number;
  col: number;
  id?: string;
  field?: string;
};

export type DesmosDslCompileResult =
  | { ok: true; output: GraphDocument; diagnostics: DslDiagnostic[] }
  | { ok: false; diagnostics: DslDiagnostic[] };

export type DslSourceDocument = {
  expressions: unknown[];
  options?: unknown;
  settings?: unknown;
  bounds?: unknown;
};

export type DslSourceCompileResult =
  | { ok: true; output: DslSourceDocument; diagnostics: DslDiagnostic[] }
  | { ok: false; diagnostics: DslDiagnostic[] };

export type NativeGraphSettings = {
  xAxisArrowMode?: "NONE" | "POSITIVE" | "BOTH";
  yAxisArrowMode?: "NONE" | "POSITIVE" | "BOTH";
  xAxisLabel?: string;
  yAxisLabel?: string;
  degreeMode?: boolean;
  theme?: "PAPER" | "NIGHT" | "MONOCHROME";
};

export type NativeGraphOptions = {
  keypad?: boolean;
  zoomButtons?: boolean;
  graphpaper?: boolean;
  expressions?: boolean;
  settingsMenu?: boolean;
  border?: boolean;
  lockViewport?: boolean;
  pointsOfInterest?: boolean;
  singleVariableSolutions?: boolean;
  expressionsCollapsed?: boolean;
};

export type NativeTableColumn = {
  latex: string;
  values: number[];
  color?: string;
  visible: boolean;
  points?: boolean;
  lines?: boolean;
  lineWidth?: number;
  lineStyle?: "SOLID" | "DASHED" | "DOTTED";
  lineOpacity?: number;
  fill?: boolean;
  fillOpacity?: number;
  pointStyle?: "POINT" | "OPEN" | "CROSS" | "SQUARE" | "PLUS" | "TRIANGLE" | "DIAMOND" | "STAR";
  pointSize?: number;
  pointOpacity?: number;
  xError?: number[];
  yError?: number[];
  plotType?: "LINE" | "STEP" | "STEM";
  stepWhere?: "PRE" | "POST" | "MID";
};

export type NativeTableSeries = {
  xLabel: string;
  yLabel: string;
  points: Array<{ x: number; y: number }>;
  categoryLabels?: string[];
  fillSamples?: Array<{ x: number | null; y1: number | null; y2: number | null }>;
  scalarField?: Array<{ x: number; y: number; value: number }>;
  vectorField?: Array<{ x: number; y: number; u: number; v: number }>;
  zLabel?: string;
  color?: string;
  visible: boolean;
  showPoints: boolean;
  showLines: boolean;
  lineWidth?: number;
  lineStyle?: "SOLID" | "DASHED" | "DOTTED";
  lineOpacity?: number;
  pointStyle?: NativeTableColumn["pointStyle"];
  pointSize?: number;
  pointOpacity?: number;
  colorBy?: "X" | "Y";
  colorMap?: "viridis" | "plasma" | "cividis" | "inferno" | "magma" | "turbo" | "hot" | "cool" | "spring" | "summer" | "autumn" | "winter" | "gray" | "bone" | "copper" | "jet" | "rainbow" | "gnuplot" | "gnuplot2" | "cubehelix" | "twilight" | "twilight_shifted";
  showColorbar?: boolean;
  histogram?: {
    cumulative: boolean;
    density: boolean;
    weights?: number[];
    comparisonValues?: number[];
    comparisonWeights?: number[];
    comparisonLabel?: string;
  };
  confidenceLevel?: 0.9 | 0.95 | 0.99;
  xErrors?: number[];
  yErrors?: number[];
  plotType?: "LINE" | "STEP" | "STEM";
  stepWhere?: "PRE" | "POST" | "MID";
  statisticalType?:
    | "BAR"
    | "GROUPED_BAR"
    | "STACKED_BAR"
    | "PIE"
    | "DONUT"
    | "FILL_BETWEEN"
    | "HISTOGRAM"
    | "BOX"
    | "VIOLIN"
    | "HEXBIN"
    | "HEATMAP"
    | "PCOLORMESH"
    | "TRICONTOURF"
    | "SPECTROGRAM"
    | "CONTOURF"
    | "CONTOUR"
    | "QUIVER"
    | "STREAM"
    | "ERROR_BAND"
    | "CONFIDENCE_ELLIPSE"
    | "STACKPLOT"
    | "EVENTPLOT";
  coordinateType?: "TERNARY" | "POLAR";
};

export type NativeGraphDocument = {
  expressions: Array<{
    id: string;
    latex: string;
    curveKind?: "parametric" | "polar" | "implicit" | "inequality";
    domain?: { min: number; max: number };
    xDomain?: { min: number; max: number };
    yDomain?: { min: number; max: number };
    zDomain?: { min: number; max: number };
    plane?: "xy" | "xz" | "yz";
    independentVariable?: "x" | "y";
    variableName?: string;
    initialValue?: number;
    sliderBounds?: { min: number; max: number; step?: number };
    color?: string;
    lineWidth?: number;
    lineStyle?: "SOLID" | "DASHED" | "DOTTED";
    lineOpacity?: number;
    fill?: boolean;
    fillOpacity?: number;
    point?: { x: number; y: number };
    point3?: { x: number; y: number; z: number };
    vector?: { x: number; y: number };
    vector3?: {
      from: { x: number; y: number; z: number };
      to: { x: number; y: number; z: number };
    };
    transformedVector?: { x: number; y: number };
    text?: string;
    tableColumns?: NativeTableColumn[];
    tableSeries?: NativeTableSeries[];
    pointStyle?: "POINT" | "OPEN" | "CROSS" | "SQUARE" | "PLUS" | "TRIANGLE" | "DIAMOND" | "STAR";
    pointSize?: number;
    pointOpacity?: number;
    showLabel?: boolean;
    label?: string;
    labelScale?: number;
    labelOrientation?: "DEFAULT" | "ABOVE" | "BELOW" | "LEFT" | "RIGHT";
    visible: boolean;
  }>;
  settings?: NativeGraphSettings;
  options?: NativeGraphOptions;
  bounds?: {
    left: number;
    right: number;
    bottom: number;
    top: number;
    zMin?: number;
    zMax?: number;
  };
  // Rust serializes these with `#[serde(rename_all = "camelCase")]` and skips
  // them when empty, so they are optional camelCase fields on the JS side.
  statisticalSeries?: NativeStatisticalSeries[];
  fieldSeries?: NativeFieldSeries[];
};

export type NativeFieldSample = {
  x: number;
  y: number;
  value?: number;
  u?: number;
  v?: number;
};

export type NativeStatisticalSeries = {
  plotType: "HISTOGRAM" | "BOX" | "VIOLIN" | "ECDF";
  sourceId: string;        // id of the %table expression
  xLabel: string;
  yLabel: string;
  points: Array<{ x: number; y: number }>;
  weights?: Array<number>;
  bins?: number;
  visible: boolean;
  color?: string;
};

export type NativeFieldSeries = {
  plotType: "CONTOUR" | "STREAM" | "QUIVER";
  sourceId: string;        // id of the %table expression
  samples: Array<NativeFieldSample>;
  levels?: number;
  visible: boolean;
  color?: string;
};

export type NativeDslSampleResult =
  | {
      ok: true;
      output: NativeGraphDocument;
      samples: Array<{
        id: string;
        independentVariable: "x" | "y";
        values: Array<number | null>;
      }>;
      paths?: Array<{
        id: string;
        kind: "parametric" | "polar" | "implicit" | "sequence";
        points: Array<{ x: number; y: number } | null>;
      }>;
      surfaces?: Array<{
        id: string;
        xValues: number[];
        yValues: number[];
        zValues: Array<number | null>;
      }>;
      regions?: Array<{
        id: string;
        xValues: number[];
        lowerValues: Array<number | null>;
        upperValues: Array<number | null>;
        lowerBoundary: boolean;
        upperBoundary: boolean;
        lowerInclusive: boolean;
        upperInclusive: boolean;
      }>;
      diagnostics: DslDiagnostic[];
    }
  | { ok: false; samples: []; diagnostics: DslDiagnostic[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHistogramSettings(value: unknown, pointCount: number): boolean {
  if (!isRecord(value)) return false;
  const validWeights = (weights: unknown, expectedCount: number) =>
    Array.isArray(weights) &&
    weights.length === expectedCount &&
    weights.every((weight) =>
      typeof weight === "number" && Number.isFinite(weight) && weight >= 0
    );
  const comparisonValues = value.comparisonValues;
  return typeof value.cumulative === "boolean" &&
    typeof value.density === "boolean" &&
    (value.weights === undefined || validWeights(value.weights, pointCount)) &&
    (value.comparisonLabel === undefined ||
      (typeof value.comparisonLabel === "string" && value.comparisonLabel.length <= 128)) &&
    (comparisonValues === undefined ||
      (Array.isArray(comparisonValues) &&
        comparisonValues.length <= 100_000 &&
        comparisonValues.every((sample) =>
          typeof sample === "number" && Number.isFinite(sample)
        ))) &&
    (value.comparisonWeights === undefined ||
      (Array.isArray(comparisonValues) &&
        validWeights(value.comparisonWeights, comparisonValues.length)));
}

function isGraphBounds(value: unknown): value is NonNullable<GraphDocument["bounds"]> {
  if (!isRecord(value)) return false;
  const axisPairs = [
    ["left", "right"],
    ["bottom", "top"],
    ["zMin", "zMax"],
  ] as const;
  let hasAxisBounds = false;
  for (const [minimumKey, maximumKey] of axisPairs) {
    const minimum = value[minimumKey];
    const maximum = value[maximumKey];
    if (minimum === undefined && maximum === undefined) continue;
    if (
      typeof minimum !== "number" ||
      !Number.isFinite(minimum) ||
      typeof maximum !== "number" ||
      !Number.isFinite(maximum) ||
      minimum >= maximum
    ) {
      return false;
    }
    hasAxisBounds = true;
  }
  return hasAxisBounds;
}

function isDiagnostic(value: unknown): value is DslDiagnostic {
  return (
    isRecord(value) &&
    typeof value.phase === "string" &&
    typeof value.severity === "string" &&
    typeof value.code === "string" &&
    typeof value.message === "string" &&
    typeof value.line === "number" &&
    typeof value.col === "number" &&
    (value.id === undefined || typeof value.id === "string") &&
    (value.field === undefined || typeof value.field === "string")
  );
}

function isNativeTableColumn(value: unknown): value is NativeTableColumn {
  const lineStyles = ["SOLID", "DASHED", "DOTTED"];
  const pointStyles = ["POINT", "OPEN", "CROSS", "SQUARE", "PLUS", "TRIANGLE", "DIAMOND", "STAR"];
  const colorMaps = ["viridis", "plasma", "cividis"];
  const plotTypes = ["LINE", "STEP", "STEM"];
  const stepPositions = ["PRE", "POST", "MID"];
  return (
    isRecord(value) &&
    typeof value.latex === "string" &&
    Array.isArray(value.values) &&
    value.values.every((item) => typeof item === "number" && Number.isFinite(item)) &&
    (value.color === undefined || typeof value.color === "string") &&
    typeof value.visible === "boolean" &&
    (value.points === undefined || typeof value.points === "boolean") &&
    (value.lines === undefined || typeof value.lines === "boolean") &&
    (value.lineWidth === undefined ||
      (typeof value.lineWidth === "number" &&
        Number.isFinite(value.lineWidth) &&
        value.lineWidth > 0)) &&
    (value.lineStyle === undefined ||
      (typeof value.lineStyle === "string" && lineStyles.includes(value.lineStyle))) &&
    (value.lineOpacity === undefined ||
      (typeof value.lineOpacity === "number" &&
        Number.isFinite(value.lineOpacity) &&
        value.lineOpacity >= 0 &&
        value.lineOpacity <= 1)) &&
    (value.pointStyle === undefined ||
      (typeof value.pointStyle === "string" && pointStyles.includes(value.pointStyle))) &&
    (value.pointSize === undefined ||
      (typeof value.pointSize === "number" &&
        Number.isFinite(value.pointSize) &&
        value.pointSize > 0)) &&
    (value.pointOpacity === undefined ||
      (typeof value.pointOpacity === "number" &&
        Number.isFinite(value.pointOpacity) &&
        value.pointOpacity >= 0 &&
        value.pointOpacity <= 1)) &&
    (value.colorBy === undefined || value.colorBy === "X" || value.colorBy === "Y") &&
    (value.colorMap === undefined ||
      (typeof value.colorMap === "string" && colorMaps.includes(value.colorMap))) &&
    (value.showColorbar === undefined || typeof value.showColorbar === "boolean") &&
    (value.xError === undefined ||
      (Array.isArray(value.xError) &&
        value.xError.every((error) => typeof error === "number" && Number.isFinite(error) && error >= 0))) &&
    (value.yError === undefined ||
      (Array.isArray(value.yError) &&
        value.yError.every((error) => typeof error === "number" && Number.isFinite(error) && error >= 0))) &&
    (value.plotType === undefined ||
      (typeof value.plotType === "string" && plotTypes.includes(value.plotType))) &&
    (value.stepWhere === undefined ||
      (typeof value.stepWhere === "string" && stepPositions.includes(value.stepWhere)))
  );
}

function isNativeTableSeries(value: unknown): value is NativeTableSeries {
  const lineStyles = ["SOLID", "DASHED", "DOTTED"];
  const pointStyles = ["POINT", "OPEN", "CROSS", "SQUARE", "PLUS", "TRIANGLE", "DIAMOND", "STAR"];
  const plotTypes = ["LINE", "STEP", "STEM"];
  const stepPositions = ["PRE", "POST", "MID"];
  return (
    isRecord(value) &&
    typeof value.xLabel === "string" &&
    typeof value.yLabel === "string" &&
    Array.isArray(value.points) &&
    (value.categoryLabels === undefined ||
      (Array.isArray(value.categoryLabels) &&
        value.categoryLabels.length <= 10_000 &&
        value.categoryLabels.every((label) =>
          typeof label === "string" && label.length <= 256
        ))) &&
    (value.fillSamples === undefined ||
      (Array.isArray(value.fillSamples) &&
        value.fillSamples.length <= 100_000 &&
        value.fillSamples.every((sample) =>
          isRecord(sample) &&
          (sample.x === null || (typeof sample.x === "number" && Number.isFinite(sample.x))) &&
          (sample.y1 === null || (typeof sample.y1 === "number" && Number.isFinite(sample.y1))) &&
          (sample.y2 === null || (typeof sample.y2 === "number" && Number.isFinite(sample.y2)))
        ))) &&
    value.points.every(
      (point) =>
        isRecord(point) &&
        typeof point.x === "number" &&
        Number.isFinite(point.x) &&
        typeof point.y === "number" &&
        Number.isFinite(point.y),
    ) &&
    (value.scalarField === undefined ||
      (Array.isArray(value.scalarField) &&
        value.scalarField.length <= 100_000 &&
        value.scalarField.every(
          (sample) =>
            isRecord(sample) &&
            typeof sample.x === "number" &&
            Number.isFinite(sample.x) &&
            typeof sample.y === "number" &&
            Number.isFinite(sample.y) &&
            typeof sample.value === "number" &&
            Number.isFinite(sample.value),
        ))) &&
    (value.vectorField === undefined ||
      (Array.isArray(value.vectorField) &&
        value.vectorField.length <= 100_000 &&
        value.vectorField.every(
          (sample) =>
            isRecord(sample) &&
            typeof sample.x === "number" &&
            Number.isFinite(sample.x) &&
            typeof sample.y === "number" &&
            Number.isFinite(sample.y) &&
            typeof sample.u === "number" &&
            Number.isFinite(sample.u) &&
            typeof sample.v === "number" &&
            Number.isFinite(sample.v),
        ))) &&
    (value.zLabel === undefined || typeof value.zLabel === "string") &&
    (value.color === undefined || typeof value.color === "string") &&
    typeof value.visible === "boolean" &&
    typeof value.showPoints === "boolean" &&
    typeof value.showLines === "boolean" &&
    (value.lineWidth === undefined ||
      (typeof value.lineWidth === "number" &&
        Number.isFinite(value.lineWidth) &&
        value.lineWidth > 0)) &&
    (value.lineStyle === undefined ||
      (typeof value.lineStyle === "string" && lineStyles.includes(value.lineStyle))) &&
    (value.lineOpacity === undefined ||
      (typeof value.lineOpacity === "number" &&
        Number.isFinite(value.lineOpacity) &&
        value.lineOpacity >= 0 &&
        value.lineOpacity <= 1)) &&
    (value.pointStyle === undefined ||
      (typeof value.pointStyle === "string" && pointStyles.includes(value.pointStyle))) &&
    (value.pointSize === undefined ||
      (typeof value.pointSize === "number" &&
        Number.isFinite(value.pointSize) &&
        value.pointSize > 0)) &&
    (value.pointOpacity === undefined ||
      (typeof value.pointOpacity === "number" &&
        Number.isFinite(value.pointOpacity) &&
        value.pointOpacity >= 0 &&
        value.pointOpacity <= 1)) &&
    (value.xErrors === undefined ||
      (Array.isArray(value.xErrors) &&
        value.xErrors.length === value.points.length &&
        value.xErrors.every((error) =>
          typeof error === "number" && Number.isFinite(error) && error >= 0,
        ))) &&
    (value.yErrors === undefined ||
      (Array.isArray(value.yErrors) &&
        value.yErrors.length === value.points.length &&
        value.yErrors.every((error) =>
          typeof error === "number" && Number.isFinite(error) && error >= 0,
        ))) &&
    (value.histogram === undefined ||
      isHistogramSettings(value.histogram, value.points.length)) &&
    (value.confidenceLevel === undefined ||
      value.confidenceLevel === 0.9 ||
      value.confidenceLevel === 0.95 ||
      value.confidenceLevel === 0.99) &&
    (value.plotType === undefined ||
      (typeof value.plotType === "string" && plotTypes.includes(value.plotType))) &&
    (value.statisticalType === undefined ||
      [
        "BAR",
        "GROUPED_BAR",
        "STACKED_BAR",
        "PIE",
        "DONUT",
        "FILL_BETWEEN",
        "HISTOGRAM",
        "BOX",
        "VIOLIN",
        "HEXBIN",
        "HEATMAP",
        "PCOLORMESH",
        "TRICONTOURF",
        "SPECTROGRAM",
        "CONTOURF",
        "QUIVER",
        "STREAM",
        "ERROR_BAND",
        "CONFIDENCE_ELLIPSE",
      ].includes(String(value.statisticalType))) &&
    (value.coordinateType === undefined ||
      value.coordinateType === "TERNARY" ||
      value.coordinateType === "POLAR") &&
    (value.stepWhere === undefined ||
      (typeof value.stepWhere === "string" && stepPositions.includes(value.stepWhere)))
  );
}

function isNativeDomain(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.min === "number" &&
    Number.isFinite(value.min) &&
    typeof value.max === "number" &&
    Number.isFinite(value.max) &&
    value.min < value.max
  );
}

function isGraphDocument(value: unknown): value is GraphDocument {
  if (!isRecord(value) || !Array.isArray(value.expressions)) return false;
  if (
    !value.expressions.every(
      (expression) => isRecord(expression) && typeof expression.id === "string",
    )
  ) {
    return false;
  }
  if (
    value.options !== undefined &&
    (!isRecord(value.options) ||
      !Object.values(value.options).every((option) => typeof option === "boolean"))
  ) {
    return false;
  }
  if (
    value.settings !== undefined &&
    (!isRecord(value.settings) ||
      !Object.values(value.settings).every(
        (setting) => typeof setting === "string" || typeof setting === "boolean",
      ))
  ) {
    return false;
  }
  if (value.bounds !== undefined) {
    if (!isGraphBounds(value.bounds)) return false;
  }
  return true;
}

function isNativeGraphDocument(value: unknown): value is NativeGraphDocument {
  const pointStyles = ["POINT", "OPEN", "CROSS", "SQUARE", "PLUS", "TRIANGLE", "DIAMOND", "STAR"];
  const labelOrientations = ["DEFAULT", "ABOVE", "BELOW", "LEFT", "RIGHT"];
  if (
    !isRecord(value) ||
    !Array.isArray(value.expressions) ||
    !value.expressions.every(
      (expression) =>
        isRecord(expression) &&
        typeof expression.id === "string" &&
        typeof expression.latex === "string" &&
        (expression.curveKind === undefined ||
          expression.curveKind === "parametric" ||
        expression.curveKind === "polar" ||
        expression.curveKind === "implicit" ||
        expression.curveKind === "inequality") &&
        (expression.domain === undefined ||
          isNativeDomain(expression.domain)) &&
        (expression.xDomain === undefined || isNativeDomain(expression.xDomain)) &&
        (expression.yDomain === undefined || isNativeDomain(expression.yDomain)) &&
        (expression.zDomain === undefined || isNativeDomain(expression.zDomain)) &&
        (expression.plane === undefined ||
          expression.plane === "xy" ||
          expression.plane === "xz" ||
          expression.plane === "yz") &&
          (expression.variableName === undefined || typeof expression.variableName === "string") &&
          (expression.initialValue === undefined ||
            (typeof expression.initialValue === "number" &&
              Number.isFinite(expression.initialValue))) &&
          (expression.sliderBounds === undefined ||
            (isRecord(expression.sliderBounds) &&
              typeof expression.sliderBounds.min === "number" &&
              Number.isFinite(expression.sliderBounds.min) &&
              typeof expression.sliderBounds.max === "number" &&
              Number.isFinite(expression.sliderBounds.max) &&
              expression.sliderBounds.min < expression.sliderBounds.max &&
              (expression.sliderBounds.step === undefined ||
                (typeof expression.sliderBounds.step === "number" &&
                  Number.isFinite(expression.sliderBounds.step) &&
                  expression.sliderBounds.step > 0)))) &&
        (expression.independentVariable === undefined ||
          expression.independentVariable === "x" ||
          expression.independentVariable === "y") &&
        typeof expression.visible === "boolean" &&
        (expression.color === undefined || typeof expression.color === "string") &&
        (expression.lineWidth === undefined ||
          (typeof expression.lineWidth === "number" &&
            Number.isFinite(expression.lineWidth) &&
            expression.lineWidth > 0)) &&
        (expression.lineStyle === undefined ||
          expression.lineStyle === "SOLID" ||
          expression.lineStyle === "DASHED" ||
          expression.lineStyle === "DOTTED") &&
        (expression.lineOpacity === undefined ||
          (typeof expression.lineOpacity === "number" &&
            Number.isFinite(expression.lineOpacity) &&
            expression.lineOpacity >= 0 &&
            expression.lineOpacity <= 1)) &&
        (expression.fill === undefined || typeof expression.fill === "boolean") &&
        (expression.fillOpacity === undefined ||
          (typeof expression.fillOpacity === "number" &&
            Number.isFinite(expression.fillOpacity) &&
            expression.fillOpacity >= 0 &&
            expression.fillOpacity <= 1)) &&
        (expression.point === undefined ||
          (isRecord(expression.point) &&
            typeof expression.point.x === "number" &&
            Number.isFinite(expression.point.x) &&
            typeof expression.point.y === "number" &&
            Number.isFinite(expression.point.y))) &&
        (expression.point3 === undefined ||
          (isRecord(expression.point3) &&
            typeof expression.point3.x === "number" &&
            Number.isFinite(expression.point3.x) &&
            typeof expression.point3.y === "number" &&
            Number.isFinite(expression.point3.y) &&
            typeof expression.point3.z === "number" &&
            Number.isFinite(expression.point3.z))) &&
        (expression.vector === undefined ||
          (isRecord(expression.vector) &&
            typeof expression.vector.x === "number" &&
            Number.isFinite(expression.vector.x) &&
            typeof expression.vector.y === "number" &&
            Number.isFinite(expression.vector.y))) &&
        (expression.vector3 === undefined ||
          (isRecord(expression.vector3) &&
            isRecord(expression.vector3.from) &&
            isRecord(expression.vector3.to) &&
            [expression.vector3.from, expression.vector3.to].every(
              (point) =>
                typeof point.x === "number" &&
                Number.isFinite(point.x) &&
                typeof point.y === "number" &&
                Number.isFinite(point.y) &&
                typeof point.z === "number" &&
                Number.isFinite(point.z),
            ))) &&
        (expression.transformedVector === undefined ||
          (isRecord(expression.transformedVector) &&
            typeof expression.transformedVector.x === "number" &&
            Number.isFinite(expression.transformedVector.x) &&
            typeof expression.transformedVector.y === "number" &&
            Number.isFinite(expression.transformedVector.y))) &&
        (expression.text === undefined || typeof expression.text === "string") &&
        (expression.tableColumns === undefined ||
          (Array.isArray(expression.tableColumns) &&
            expression.tableColumns.every(isNativeTableColumn))) &&
        (expression.tableSeries === undefined ||
          (Array.isArray(expression.tableSeries) &&
            expression.tableSeries.every(isNativeTableSeries))) &&
        (expression.pointStyle === undefined ||
          (typeof expression.pointStyle === "string" &&
            pointStyles.includes(expression.pointStyle))) &&
        (expression.pointSize === undefined ||
          (typeof expression.pointSize === "number" &&
            Number.isFinite(expression.pointSize) &&
            expression.pointSize > 0)) &&
        (expression.pointOpacity === undefined ||
          (typeof expression.pointOpacity === "number" &&
            Number.isFinite(expression.pointOpacity) &&
            expression.pointOpacity >= 0 &&
            expression.pointOpacity <= 1)) &&
        (expression.showLabel === undefined || typeof expression.showLabel === "boolean") &&
        (expression.label === undefined || typeof expression.label === "string") &&
        (expression.labelScale === undefined ||
          (typeof expression.labelScale === "number" &&
            Number.isFinite(expression.labelScale) &&
            expression.labelScale > 0)) &&
        (expression.labelOrientation === undefined ||
          (typeof expression.labelOrientation === "string" &&
            labelOrientations.includes(expression.labelOrientation))),
    )
  ) {
    return false;
  }
  if (value.settings !== undefined) {
    const settings = value.settings;
    const arrowModes = ["NONE", "POSITIVE", "BOTH"];
    if (
      !isRecord(settings) ||
      (settings.xAxisArrowMode !== undefined &&
        (typeof settings.xAxisArrowMode !== "string" ||
          !arrowModes.includes(settings.xAxisArrowMode))) ||
      (settings.yAxisArrowMode !== undefined &&
        (typeof settings.yAxisArrowMode !== "string" ||
          !arrowModes.includes(settings.yAxisArrowMode))) ||
      (settings.xAxisLabel !== undefined && typeof settings.xAxisLabel !== "string") ||
      (settings.yAxisLabel !== undefined && typeof settings.yAxisLabel !== "string") ||
      (settings.degreeMode !== undefined && typeof settings.degreeMode !== "boolean") ||
      (settings.theme !== undefined &&
        (typeof settings.theme !== "string" ||
          !["PAPER", "NIGHT", "MONOCHROME"].includes(settings.theme)))
    ) {
      return false;
    }
  }
  if (value.bounds === undefined || value.bounds === null) return true;
  return isGraphBounds(value.bounds);
}

function isNativeDslSampleResult(value: unknown): value is NativeDslSampleResult {
  if (
    !isRecord(value) ||
    typeof value.ok !== "boolean" ||
    !Array.isArray(value.samples) ||
    !Array.isArray(value.diagnostics) ||
    !value.diagnostics.every(isDiagnostic)
  ) {
    return false;
  }
  if (!value.ok) return value.samples.length === 0;
  return (
    isNativeGraphDocument(value.output) &&
    value.samples.every(
      (sample) =>
        isRecord(sample) &&
        typeof sample.id === "string" &&
        (sample.independentVariable === "x" || sample.independentVariable === "y") &&
        Array.isArray(sample.values) &&
        sample.values.every(
          (number) => number === null || (typeof number === "number" && Number.isFinite(number)),
        ),
    ) &&
    (value.paths === undefined ||
      (Array.isArray(value.paths) &&
        value.paths.every(
          (path) =>
            isRecord(path) &&
            typeof path.id === "string" &&
            (path.kind === "parametric" ||
              path.kind === "polar" ||
              path.kind === "implicit" ||
              path.kind === "sequence") &&
            Array.isArray(path.points) &&
            path.points.every(
              (point) =>
                point === null ||
                (isRecord(point) &&
                  typeof point.x === "number" &&
                  Number.isFinite(point.x) &&
                  typeof point.y === "number" &&
                  Number.isFinite(point.y)),
            ),
        ))) &&
    (value.surfaces === undefined ||
      (Array.isArray(value.surfaces) &&
        value.surfaces.every(
          (surface) =>
            isRecord(surface) &&
            typeof surface.id === "string" &&
            Array.isArray(surface.xValues) &&
            surface.xValues.every((number) => typeof number === "number" && Number.isFinite(number)) &&
            Array.isArray(surface.yValues) &&
            surface.yValues.every((number) => typeof number === "number" && Number.isFinite(number)) &&
            Array.isArray(surface.zValues) &&
            surface.zValues.length === surface.xValues.length * surface.yValues.length &&
            surface.zValues.every(
              (number) => number === null || (typeof number === "number" && Number.isFinite(number)),
            ),
        ))) &&
    (value.regions === undefined ||
      (Array.isArray(value.regions) &&
        value.regions.every(
          (region) =>
            isRecord(region) &&
            typeof region.id === "string" &&
            Array.isArray(region.xValues) &&
            region.xValues.every((number) => typeof number === "number" && Number.isFinite(number)) &&
            Array.isArray(region.lowerValues) &&
            region.lowerValues.length === region.xValues.length &&
            region.lowerValues.every(
              (number) => number === null || (typeof number === "number" && Number.isFinite(number)),
            ) &&
            Array.isArray(region.upperValues) &&
            region.upperValues.length === region.xValues.length &&
            region.upperValues.every(
              (number) => number === null || (typeof number === "number" && Number.isFinite(number)),
            ) &&
            typeof region.lowerBoundary === "boolean" &&
            typeof region.upperBoundary === "boolean" &&
            typeof region.lowerInclusive === "boolean" &&
            typeof region.upperInclusive === "boolean",
        )))
  );
}

function parseDslCompileResult(value: unknown): DesmosDslCompileResult {
  if (
    !isRecord(value) ||
    typeof value.ok !== "boolean" ||
    !Array.isArray(value.diagnostics) ||
    !value.diagnostics.every(isDiagnostic)
  ) {
    throw new Error("The Rust DSL compiler returned an invalid response.");
  }
  if (value.ok) {
    if (!isGraphDocument(value.output)) {
      throw new Error("The Rust DSL compiler returned an invalid graph document.");
    }
    return { ok: true, output: value.output, diagnostics: value.diagnostics };
  }
  return { ok: false, diagnostics: value.diagnostics };
}

export async function loadEngine(url: string): Promise<WasmEngine> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not load the math engine (${response.status}).`);
  }
  const { instance } = await WebAssembly.instantiateStreaming(response, {});
  const exports = instance.exports as unknown as Partial<WasmEngine>;
  if (
    !(exports.memory instanceof WebAssembly.Memory) ||
    typeof exports.alloc !== "function" ||
    typeof exports.dealloc !== "function" ||
    typeof exports.analyze_expression !== "function" ||
    typeof exports.analyze_3d_expression !== "function" ||
    typeof exports.compile_dsl !== "function" ||
    typeof exports.sample_dsl !== "function" ||
    typeof exports.sample_surface !== "function" ||
    typeof exports.sample !== "function"
  ) {
    throw new Error("The math engine exports are incomplete.");
  }
  return exports as WasmEngine;
}

export function analyzeExpression(
  engine: WasmEngine,
  expression: string,
): { independentVariable: "x" | "y"; variables: string[]; usesAns: boolean } {
  const encoded = new TextEncoder().encode(expression);
  const expressionPointer = engine.alloc(encoded.length);
  let resultPointer = 0;
  let resultByteLength: number | undefined;

  try {
    new Uint8Array(engine.memory.buffer, expressionPointer, encoded.length).set(encoded);
    resultPointer = engine.analyze_expression(expressionPointer, encoded.length);
    if (!resultPointer) {
      throw new Error("The Rust math engine could not analyze the expression.");
    }
    const dataView = new DataView(engine.memory.buffer, resultPointer, 4);
    const jsonLength = dataView.getUint32(0, true);
    resultByteLength = jsonLength + 4;
    if (resultByteLength > engine.memory.buffer.byteLength - resultPointer) {
      throw new Error("The Rust math engine returned an invalid expression analysis.");
    }
    const bytes = new Uint8Array(engine.memory.buffer, resultPointer + 4, jsonLength);
    const decoded: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (
      !isRecord(decoded) ||
      decoded.ok !== true ||
      (decoded.independentVariable !== "x" && decoded.independentVariable !== "y") ||
      !Array.isArray(decoded.variables) ||
      !decoded.variables.every((name) => typeof name === "string") ||
      typeof decoded.usesAns !== "boolean"
    ) {
      throw new Error("This expression is incomplete or not supported yet.");
    }
    return {
      independentVariable: decoded.independentVariable,
      variables: decoded.variables,
      usesAns: decoded.usesAns,
    };
  } finally {
    if (resultPointer && resultByteLength !== undefined) {
      engine.dealloc(resultPointer, resultByteLength);
    }
    engine.dealloc(expressionPointer, encoded.length);
  }
}

export function analyze3DExpression(
  engine: WasmEngine,
  expression: string,
): {
  kind: "curve" | "surface";
  independentVariable?: "x" | "y";
  variables: string[];
  usesAns: boolean;
} {
  const encoded = new TextEncoder().encode(expression);
  const expressionPointer = engine.alloc(encoded.length);
  let resultPointer = 0;
  let resultByteLength: number | undefined;

  try {
    new Uint8Array(engine.memory.buffer, expressionPointer, encoded.length).set(encoded);
    resultPointer = engine.analyze_3d_expression(expressionPointer, encoded.length);
    if (!resultPointer) {
      throw new Error("The Rust math engine could not analyze the expression.");
    }
    const dataView = new DataView(engine.memory.buffer, resultPointer, 4);
    const jsonLength = dataView.getUint32(0, true);
    resultByteLength = jsonLength + 4;
    if (resultByteLength > engine.memory.buffer.byteLength - resultPointer) {
      throw new Error("The Rust math engine returned an invalid expression analysis.");
    }
    const bytes = new Uint8Array(engine.memory.buffer, resultPointer + 4, jsonLength);
    const decoded: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (
      !isRecord(decoded) ||
      decoded.ok !== true ||
      (decoded.kind !== "surface" && decoded.kind !== "curve") ||
      (decoded.kind === "curve" &&
        decoded.independentVariable !== "x" &&
        decoded.independentVariable !== "y") ||
      (decoded.kind === "surface" &&
        decoded.independentVariable !== undefined &&
        decoded.independentVariable !== null) ||
      !Array.isArray(decoded.variables) ||
      !decoded.variables.every((name) => typeof name === "string") ||
      typeof decoded.usesAns !== "boolean"
    ) {
      throw new Error("This expression is incomplete or not supported yet.");
    }
    const independentVariable =
      decoded.independentVariable === "x" || decoded.independentVariable === "y"
        ? decoded.independentVariable
        : undefined;
    return {
      kind: decoded.kind,
      independentVariable,
      variables: decoded.variables,
      usesAns: decoded.usesAns,
    };
  } finally {
    if (resultPointer && resultByteLength !== undefined) {
      engine.dealloc(resultPointer, resultByteLength);
    }
    engine.dealloc(expressionPointer, encoded.length);
  }
}

export function compileDesmosDsl(
  engine: WasmEngine,
  source: string,
): DesmosDslCompileResult {
  const encoded = new TextEncoder().encode(source);
  const sourcePointer = engine.alloc(encoded.length);
  let resultPointer = 0;
  let resultByteLength: number | undefined;

  try {
    new Uint8Array(engine.memory.buffer, sourcePointer, encoded.length).set(encoded);
    resultPointer = engine.compile_dsl(sourcePointer, encoded.length);
    if (!resultPointer) {
      throw new Error("The Rust DSL compiler could not allocate its result.");
    }
    const dataView = new DataView(engine.memory.buffer, resultPointer, 4);
    const jsonLength = dataView.getUint32(0, true);
    resultByteLength = jsonLength + 4;
    if (resultByteLength > engine.memory.buffer.byteLength - resultPointer) {
      throw new Error("The Rust DSL compiler returned an invalid result length.");
    }
    const bytes = new Uint8Array(engine.memory.buffer, resultPointer + 4, jsonLength);
    const decoded: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return parseDslCompileResult(decoded);
  } finally {
    if (resultPointer && resultByteLength !== undefined) {
      engine.dealloc(resultPointer, resultByteLength);
    }
    engine.dealloc(sourcePointer, encoded.length);
  }
}

export function sampleDesmosDsl(
  engine: WasmEngine,
  source: string,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  sampleCount: number,
  sliderValues: Record<string, number> = {},
  useDocumentBounds = true,
  options: {
    is3d?: boolean;
    xLogScale?: boolean;
    yLogScale?: boolean;
    zLogScale?: boolean;
    plane?: "xy" | "xz" | "yz";
  } = {},
): NativeDslSampleResult {
  const encoded = new TextEncoder().encode(source);
  const encodedVariables = new TextEncoder().encode(JSON.stringify(sliderValues));
  const sourcePointer = engine.alloc(encoded.length);
  const variablesPointer = engine.alloc(encodedVariables.length);
  let resultPointer = 0;
  let resultByteLength: number | undefined;

  try {
    new Uint8Array(engine.memory.buffer, sourcePointer, encoded.length).set(encoded);
    new Uint8Array(engine.memory.buffer, variablesPointer, encodedVariables.length).set(
      encodedVariables,
    );
    resultPointer = engine.sample_dsl(
      sourcePointer,
      encoded.length,
      xMin,
      xMax,
      yMin,
      yMax,
      variablesPointer,
      encodedVariables.length,
      useDocumentBounds ? 1 : 0,
      options.is3d ? 1 : 0,
      options.xLogScale ? 1 : 0,
      options.yLogScale ? 1 : 0,
      options.zLogScale ? 1 : 0,
      options.plane === "xz" ? 1 : options.plane === "yz" ? 2 : 0,
      sampleCount,
    );
    if (!resultPointer) {
      throw new Error("The Rust DSL compiler could not allocate its result.");
    }
    const dataView = new DataView(engine.memory.buffer, resultPointer, 4);
    const jsonLength = dataView.getUint32(0, true);
    resultByteLength = jsonLength + 4;
    if (resultByteLength > engine.memory.buffer.byteLength - resultPointer) {
      throw new Error("The Rust DSL compiler returned an invalid result length.");
    }
    const bytes = new Uint8Array(engine.memory.buffer, resultPointer + 4, jsonLength);
    const decoded: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!isNativeDslSampleResult(decoded)) {
      throw new Error("The native graph compiler returned an invalid response.");
    }
    return decoded;
  } finally {
    if (resultPointer && resultByteLength !== undefined) {
      engine.dealloc(resultPointer, resultByteLength);
    }
    engine.dealloc(sourcePointer, encoded.length);
    engine.dealloc(variablesPointer, encodedVariables.length);
  }
}

export function sampleExpression(
  engine: WasmEngine,
  expression: string,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  sampleCount: number,
  sliderValues: Record<string, number> = {},
  xLogScale = false,
  yLogScale = false,
  ansValues?: Float64Array,
): { values: Float64Array; independentVariable: "x" | "y" } {
  if (ansValues && ansValues.length !== sampleCount) {
    throw new Error("Ans samples must match the graph sample count.");
  }
  const encoded = new TextEncoder().encode(expression);
  const encodedVariables = new TextEncoder().encode(JSON.stringify(sliderValues));
  const expressionPointer = engine.alloc(encoded.length);
  const variablesPointer = engine.alloc(encodedVariables.length);
  const outputByteLength = sampleCount * Float64Array.BYTES_PER_ELEMENT;
  const outputAllocationLength = outputByteLength + Float64Array.BYTES_PER_ELEMENT - 1;
  const outputAllocation = engine.alloc(outputAllocationLength);
  const outputPointer = Math.ceil(outputAllocation / Float64Array.BYTES_PER_ELEMENT) *
    Float64Array.BYTES_PER_ELEMENT;
  const ansByteLength = (ansValues?.length ?? 0) * Float64Array.BYTES_PER_ELEMENT;
  const ansAllocationLength = ansValues
    ? ansByteLength + Float64Array.BYTES_PER_ELEMENT - 1
    : 0;
  const ansAllocation = ansValues ? engine.alloc(ansAllocationLength) : 0;
  const ansPointer = ansValues
    ? Math.ceil(ansAllocation / Float64Array.BYTES_PER_ELEMENT) * Float64Array.BYTES_PER_ELEMENT
    : 0;

  try {
    new Uint8Array(engine.memory.buffer, expressionPointer, encoded.length).set(encoded);
    new Uint8Array(engine.memory.buffer, variablesPointer, encodedVariables.length).set(
      encodedVariables,
    );
    if (ansValues) {
      new Float64Array(engine.memory.buffer, ansPointer, ansValues.length).set(ansValues);
    }
    const errorCode = engine.sample(
      expressionPointer,
      encoded.length,
      xMin,
      xMax,
      yMin,
      yMax,
      variablesPointer,
      encodedVariables.length,
      xLogScale ? 1 : 0,
      yLogScale ? 1 : 0,
      outputPointer,
      sampleCount,
      ansPointer,
      ansValues?.length ?? 0,
    );
    if (errorCode !== 0 && errorCode !== 4) {
      throw new Error(
        errorCode === 3
          ? "The graph range is invalid."
          : errorCode === 5
            ? "Slider values must be finite numbers."
          : errorCode === 6
            ? "Ans needs a preceding visible expression row."
          : "This expression is incomplete or not supported yet.",
      );
    }
    return {
      values: new Float64Array(engine.memory.buffer, outputPointer, sampleCount).slice(),
      independentVariable: errorCode === 4 ? "y" : "x",
    };
  } finally {
    engine.dealloc(outputAllocation, outputAllocationLength);
    if (ansValues) {
      engine.dealloc(ansAllocation, ansAllocationLength);
    }
    engine.dealloc(variablesPointer, encodedVariables.length);
    engine.dealloc(expressionPointer, encoded.length);
  }
}

export function sampleSurface(
  engine: WasmEngine,
  expression: string,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  columns: number,
  rows: number,
  sliderValues: Record<string, number> = {},
  xLogScale = false,
  yLogScale = false,
): Float64Array {
  const encoded = new TextEncoder().encode(expression);
  const encodedVariables = new TextEncoder().encode(JSON.stringify(sliderValues));
  const expressionPointer = engine.alloc(encoded.length);
  const variablesPointer = engine.alloc(encodedVariables.length);
  const sampleCount = columns * rows;
  const outputByteLength = sampleCount * Float64Array.BYTES_PER_ELEMENT;
  const outputAllocationLength = outputByteLength + Float64Array.BYTES_PER_ELEMENT - 1;
  const outputAllocation = engine.alloc(outputAllocationLength);
  const outputPointer =
    Math.ceil(outputAllocation / Float64Array.BYTES_PER_ELEMENT) *
    Float64Array.BYTES_PER_ELEMENT;

  try {
    new Uint8Array(engine.memory.buffer, expressionPointer, encoded.length).set(encoded);
    new Uint8Array(engine.memory.buffer, variablesPointer, encodedVariables.length).set(
      encodedVariables,
    );
    const errorCode = engine.sample_surface(
      expressionPointer,
      encoded.length,
      xMin,
      xMax,
      yMin,
      yMax,
      variablesPointer,
      encodedVariables.length,
      xLogScale ? 1 : 0,
      yLogScale ? 1 : 0,
      outputPointer,
      columns,
      rows,
    );
    if (errorCode !== 0) {
      throw new Error(
        errorCode === 3
          ? "The surface range is invalid."
          : errorCode === 5
            ? "Slider values must be finite numbers."
            : "This surface is incomplete or not supported yet.",
      );
    }
    return new Float64Array(engine.memory.buffer, outputPointer, sampleCount).slice();
  } finally {
    engine.dealloc(outputAllocation, outputAllocationLength);
    engine.dealloc(variablesPointer, encodedVariables.length);
    engine.dealloc(expressionPointer, encoded.length);
  }
}
