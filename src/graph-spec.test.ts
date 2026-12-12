import { describe, expect, it } from "vitest";
import {
  MAX_GRAPH_SPEC_BYTES,
  parseGraphSpec,
  serializeGraphSpec,
  type GraphSpec,
} from "./graph-spec";

const spec: GraphSpec = {
  version: 1,
  mode: "expressions",
  expressions: [{
    latex: "y=x^2",
    color: "#087c87",
    visible: true,
    lineWidth: 2,
    lineStyle: "DASHED",
    annotationText: "parabola",
    annotationArrow: false,
    annotationOffset: { x: 12, y: -12 },
    panelIndex: 0,
    sliderValues: { a: 2 },
    sliderBounds: { a: { min: -2, max: 2, step: 0.5 } },
  }],
  figure: {
    layout: { rows: 1, columns: 1 },
    axisScales: { x: "linear", y: "symlog" },
    size: { widthMm: 180, heightMm: 110 },
    theme: "paper",
    appearance: {
      showGrid: true,
      showAxes: true,
      showFrame: false,
      tickDirection: "none",
      showLegend: false,
    },
    viewport: { xMin: -10, xMax: 10, yMin: -6, yMax: 6 },
    is3d: false,
    plane: "xy",
    axes3d: { xLogScale: false, yLogScale: false, zLogScale: false },
  },
};

function importedPlotSpec(
  plotType: NonNullable<GraphSpec["importedData"]>["plotType"],
  columns: Array<{ name: string; values: Array<number | null> }>,
): GraphSpec {
  const rowCount = columns[0]?.values.length ?? 0;
  return {
    ...spec,
    figure: {
      ...spec.figure,
      axisScales: { x: "linear", y: "linear" },
    },
    importedData: {
      table: { columns, rowCount, sourceName: "field.csv", format: "csv" },
      xColumn: columns[0]?.name ?? "",
      yColumn: columns[1]?.name ?? "",
      thirdColumn: columns[2]?.name ?? "",
      zColumn: columns[2]?.name ?? "",
      uColumn: columns[3]?.name ?? "",
      vColumn: columns[4]?.name ?? "",
      plotType,
      stepWhere: "PRE",
      showPoints: false,
      pointStyle: "POINT",
      pointSize: 9,
      colorBy: "NONE",
      colorMap: "viridis",
      showColorbar: true,
    },
  };
}

describe("versioned graph specifications", () => {
  it("round-trips an expression graph with figure and slider state", () => {
    const serialized = serializeGraphSpec(spec);
    expect(parseGraphSpec(serialized)).toEqual(spec);
  });

  it("accepts older version-1 graphs without slider bounds and rejects invalid settings", () => {
    const { sliderBounds: _sliderBounds, ...olderExpression } = spec.expressions[0];
    const olderSpec = { ...spec, expressions: [olderExpression] };
    expect(parseGraphSpec(serializeGraphSpec(olderSpec))).toEqual(olderSpec);

    expect(() => serializeGraphSpec({
      ...spec,
      expressions: [{
        ...spec.expressions[0],
        sliderBounds: { a: { min: 2, max: 1, step: 0.1 } },
      }],
    })).toThrow(/invalid or unsupported/);
    expect(() => serializeGraphSpec({
      ...spec,
      expressions: [{
        ...spec.expressions[0],
        sliderValues: { a: 3 },
      }],
    })).toThrow(/invalid or unsupported/);
  });

  it("preserves an inactive DSL draft alongside the expression graph", () => {
    const withDslDraft: GraphSpec = {
      ...spec,
      dsl: {
        source: "@curve: y=x\n%view x=(-5,5) y=(-5,5)",
        sliderValues: { a: 2 },
      },
    };
    expect(parseGraphSpec(serializeGraphSpec(withDslDraft))).toEqual(withDslDraft);
  });

  it("carries imported data alongside DSL source in the same specification", () => {
    const dslWithData: GraphSpec = {
      ...spec,
      mode: "dsl",
      expressions: [],
      dsl: { source: "y=sin(x)", sliderValues: {} },
      figure: {
        ...spec.figure,
        layout: { rows: 1, columns: 1 },
        axisScales: { x: "linear", y: "linear" },
      },
      importedData: {
        table: {
          columns: [
            { name: "x", values: [1, 2, 3] },
            { name: "y", values: [4, 5, 6] },
          ],
          rowCount: 3,
          sourceName: "scatter.csv",
          format: "csv",
        },
        xColumn: "x",
        yColumn: "y",
        thirdColumn: "__row_index__",
        zColumn: "__row_index__",
        uColumn: "__row_index__",
        vColumn: "__row_index__",
        plotType: "LINE",
        stepWhere: "PRE",
        showPoints: true,
        pointStyle: "POINT",
        pointSize: 9,
        colorBy: "Y",
        colorMap: "viridis",
        showColorbar: true,
      },
    };
    expect(parseGraphSpec(serializeGraphSpec(dslWithData))).toEqual(dslWithData);

    // DSL mode still requires linear scales for data-backed plot families.
    expect(() => serializeGraphSpec({
      ...dslWithData,
      figure: { ...dslWithData.figure, axisScales: { x: "log", y: "linear" } },
    })).toThrow(/invalid or unsupported/);

    // DSL mode still forbids expression rows.
    expect(() => serializeGraphSpec({
      ...dslWithData,
      expressions: spec.expressions,
    })).toThrow(/invalid or unsupported/);
  });

  it("rejects malformed, unsupported, or oversized specifications", () => {
    expect(() => parseGraphSpec("{")).toThrow(/valid JSON/);
    expect(() => parseGraphSpec(JSON.stringify({ ...spec, version: 2 })))
      .toThrow(/unsupported version/);
    expect(() => serializeGraphSpec({
      ...spec,
      figure: { ...spec.figure, viewport: { ...spec.figure.viewport, xMin: Infinity } },
    })).toThrow(/invalid or unsupported/);
    expect(() => parseGraphSpec(" ".repeat(MAX_GRAPH_SPEC_BYTES + 1)))
      .toThrow(/limited to 10 MB/);
  });

  it("validates embedded imported table dimensions and numeric cells", () => {
    const withData: GraphSpec = {
      ...spec,
      importedData: {
        table: {
          columns: [
            { name: "x", values: [0, 1] },
            { name: "y", values: [2, Number.NaN] },
          ],
          rowCount: 2,
          sourceName: "sample.csv",
          format: "csv",
        },
        xColumn: "x",
        yColumn: "y",
        thirdColumn: "y",
        zColumn: "y",
        uColumn: "x",
        vColumn: "y",
        plotType: "LINE",
        stepWhere: "PRE",
        showPoints: true,
        pointStyle: "POINT",
        pointSize: 9,
        colorBy: "NONE",
        colorMap: "viridis",
        showColorbar: false,
      },
    };
    expect(() => serializeGraphSpec(withData)).toThrow(/invalid or unsupported/);
  });

  it("round-trips basic bar-chart imports and rejects duplicate category positions", () => {
    const barSpec: GraphSpec = {
      ...spec,
      figure: {
        ...spec.figure,
        axisScales: { x: "linear", y: "linear" },
      },
      importedData: {
        table: {
          columns: [
            { name: "x", values: [0, 1, 2] },
            { name: "y", values: [3, -1, 2] },
          ],
          rowCount: 3,
          sourceName: "bars.csv",
          format: "csv",
        },
        xColumn: "x",
        yColumn: "y",
        thirdColumn: "y",
        zColumn: "y",
        uColumn: "x",
        vColumn: "y",
        plotType: "BAR",
        stepWhere: "PRE",
        showPoints: false,
        pointStyle: "POINT",
        pointSize: 9,
        colorBy: "NONE",
        colorMap: "viridis",
        showColorbar: false,
      },
    };
    expect(parseGraphSpec(serializeGraphSpec(barSpec))).toEqual(barSpec);
    expect(() => serializeGraphSpec({
      ...barSpec,
      importedData: {
        ...barSpec.importedData!,
        table: {
          ...barSpec.importedData!.table,
          columns: [
            { name: "x", values: [0, 0, 2] },
            { name: "y", values: [3, -1, 2] },
          ],
        },
      },
    })).toThrow(/invalid or unsupported/);
    expect(() => serializeGraphSpec({
      ...barSpec,
      figure: { ...barSpec.figure, axisScales: { x: "linear", y: "log" } },
    })).toThrow(/invalid or unsupported/);
  });

  it("round-trips bounded heatmap, pcolormesh, triangulated, and spectrogram mappings", () => {
    const gridColumns = [
      { name: "x", values: [0, 1, 0, 1] },
      { name: "y", values: [0, 0, 1, 1] },
      { name: "z", values: [0, 1, 1, 2] },
      { name: "u", values: [1, 1, 1, 1] },
      { name: "v", values: [0, 0, 0, 0] },
    ];
    for (const plotType of ["HEATMAP", "PCOLORMESH"] as const) {
      const fieldSpec = importedPlotSpec(plotType, gridColumns);
      expect(parseGraphSpec(serializeGraphSpec(fieldSpec))).toEqual(fieldSpec);
    }

    const triangulated = importedPlotSpec("TRICONTOURF", [
      { name: "x", values: [0, 2, 0, 0.6] },
      { name: "y", values: [0, 0, 2, 0.8] },
      { name: "z", values: [0, 2, 2, 1.4] },
      { name: "u", values: [1, 1, 1, 1] },
      { name: "v", values: [0, 0, 0, 0] },
    ]);
    expect(parseGraphSpec(serializeGraphSpec(triangulated))).toEqual(triangulated);
    expect(() => serializeGraphSpec(importedPlotSpec("TRICONTOURF", [
      { name: "x", values: [0, 1, 2] },
      { name: "y", values: [0, 0, 0] },
      { name: "z", values: [1, 2, 3] },
      { name: "u", values: [1, 1, 1] },
      { name: "v", values: [0, 0, 0] },
    ]))).toThrow(/invalid or unsupported/);

    const spectrogram = importedPlotSpec("SPECTROGRAM", [
      { name: "time", values: Array.from({ length: 192 }, (_, index) => index / 64) },
      { name: "signal", values: Array.from({ length: 192 }, (_, index) => Math.sin(index)) },
      { name: "z", values: Array.from({ length: 192 }, () => 0) },
      { name: "u", values: Array.from({ length: 192 }, () => 1) },
      { name: "v", values: Array.from({ length: 192 }, () => 0) },
    ]);
    expect(parseGraphSpec(serializeGraphSpec(spectrogram))).toEqual(spectrogram);
  });

  it("round-trips multi-series and fill imports with optional category labels", () => {
    const dataSpec: GraphSpec = {
      ...spec,
      figure: {
        ...spec.figure,
        axisScales: { x: "linear", y: "linear" },
      },
      importedData: {
        table: {
          columns: [
            { name: "x", values: [0, 1] },
            { name: "left", values: [2, -1] },
            { name: "right", values: [3, -2] },
          ],
          categoryColumns: [{ name: "group", values: ["North", "South"] }],
          rowCount: 2,
          sourceName: "groups.csv",
          format: "csv",
        },
        xColumn: "x",
        yColumn: "left",
        y2Column: "right",
        categoryColumn: "group",
        thirdColumn: "left",
        zColumn: "left",
        uColumn: "x",
        vColumn: "right",
        plotType: "STACKED_BAR",
        stepWhere: "PRE",
        showPoints: false,
        pointStyle: "POINT",
        pointSize: 9,
        colorBy: "NONE",
        colorMap: "viridis",
        showColorbar: false,
      },
    };

    expect(parseGraphSpec(serializeGraphSpec(dataSpec))).toEqual(dataSpec);
    expect(parseGraphSpec(serializeGraphSpec({
      ...dataSpec,
      importedData: { ...dataSpec.importedData!, plotType: "FILL_BETWEEN" },
    }))).toMatchObject({
      importedData: {
        plotType: "FILL_BETWEEN",
        y2Column: "right",
        categoryColumn: "group",
      },
    });
    expect(() => serializeGraphSpec({
      ...dataSpec,
      importedData: { ...dataSpec.importedData!, y2Column: "left" },
    })).toThrow(/invalid or unsupported/);
  });

  it("accepts embedded field grids and rejects incomplete coordinates", () => {
    const withGrid: GraphSpec = {
      ...spec,
      figure: {
        ...spec.figure,
        axisScales: { x: "linear", y: "linear" },
      },
      importedData: {
        table: {
          columns: [
            { name: "x", values: [0, 1, 0, 1] },
            { name: "y", values: [0, 0, 1, 1] },
            { name: "z", values: [0, 1, 1, 2] },
            { name: "u", values: [1, 1, 1, 1] },
            { name: "v", values: [0, 0, 0, 0] },
          ],
          rowCount: 4,
          sourceName: "field.csv",
          format: "csv",
        },
        xColumn: "x",
        yColumn: "y",
        thirdColumn: "z",
        zColumn: "z",
        uColumn: "u",
        vColumn: "v",
        plotType: "CONTOURF",
        stepWhere: "PRE",
        showPoints: false,
        pointStyle: "POINT",
        pointSize: 9,
        colorBy: "NONE",
        colorMap: "viridis",
        showColorbar: true,
      },
    };
    expect(parseGraphSpec(serializeGraphSpec(withGrid))).toEqual(withGrid);
    const invalidGrid: GraphSpec = {
      ...withGrid,
      importedData: {
        ...withGrid.importedData!,
        table: {
          ...withGrid.importedData!.table,
          columns: withGrid.importedData!.table.columns.map((column) =>
            column.name === "y" ? { ...column, values: [0, 0, 0, 1] } : column
          ),
        },
      },
    };
    expect(() => serializeGraphSpec(invalidGrid)).toThrow(/invalid or unsupported/);
  });

  it("round-trips weighted histogram options and validates statistical plot mappings", () => {
    const histogramSpec: GraphSpec = {
      ...spec,
      figure: {
        ...spec.figure,
        axisScales: { x: "linear", y: "linear" },
      },
      importedData: {
        table: {
          columns: [
            { name: "x", values: [0, 1, 2] },
            { name: "values", values: [1, 2, 3] },
            { name: "comparison", values: [3, 2, 1] },
            { name: "weight", values: [1, 2, 1] },
          ],
          rowCount: 3,
          sourceName: "weighted.csv",
          format: "csv",
        },
        xColumn: "x",
        yColumn: "values",
        y2Column: "comparison",
        histogramWeightColumn: "weight",
        histogramCumulative: true,
        histogramDensity: true,
        thirdColumn: "values",
        zColumn: "values",
        uColumn: "x",
        vColumn: "values",
        plotType: "HISTOGRAM",
        stepWhere: "PRE",
        showPoints: false,
        pointStyle: "POINT",
        pointSize: 9,
        colorBy: "NONE",
        colorMap: "viridis",
        showColorbar: false,
      },
    };
    expect(parseGraphSpec(serializeGraphSpec(histogramSpec))).toEqual(histogramSpec);
    expect(() => serializeGraphSpec({
      ...histogramSpec,
      importedData: {
        ...histogramSpec.importedData!,
        table: {
          ...histogramSpec.importedData!.table,
          columns: [
            ...histogramSpec.importedData!.table.columns.slice(0, 3),
            { name: "weight", values: [1, -2, 1] },
          ],
        },
      },
    })).toThrow(/invalid or unsupported/);
    expect(parseGraphSpec(serializeGraphSpec({
      ...histogramSpec,
      importedData: {
        ...histogramSpec.importedData!,
        table: {
          ...histogramSpec.importedData!.table,
          columns: [
            { name: "x", values: [0, 1, 2] },
            { name: "values", values: [1, 3, 2] },
            { name: "comparison", values: [3, 2, 1] },
            { name: "weight", values: [1, 2, 1] },
          ],
        },
        y2Column: "comparison",
        histogramWeightColumn: undefined,
        histogramCumulative: undefined,
        histogramDensity: undefined,
        confidenceLevel: 0.99,
        plotType: "CONFIDENCE_ELLIPSE",
      },
    }))).toMatchObject({
      importedData: { plotType: "CONFIDENCE_ELLIPSE", confidenceLevel: 0.99 },
    });
  });
});
