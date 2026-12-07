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

describe("versioned graph specifications", () => {
  it("round-trips an expression graph with figure and slider state", () => {
    const serialized = serializeGraphSpec(spec);
    expect(parseGraphSpec(serialized)).toEqual(spec);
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
});
