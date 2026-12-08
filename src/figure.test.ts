import { describe, expect, it } from "vitest";
import {
  figurePdfPageSize,
  renderFigureSvg,
  type FigureDocument,
} from "./figure";
import { lightenGraphColor } from "./graph-colors";

function makeFigure(): FigureDocument {
  return {
    schemaVersion: 1,
    size: { widthMm: 180, heightMm: 110 },
    layout: { rows: 1, columns: 1, gapMm: 0 },
    panels: [{
      id: "main",
      xAxis: { min: -2, max: 2, scale: "linear", label: "time & distance" },
      yAxis: { min: -1, max: 1, scale: "linear" },
      primitives: [{
        kind: "line",
        id: "sine",
        points: [{ x: -2, y: 0 }, null, { x: 2, y: 1 }],
        style: { color: "#14748a", width: 2, dash: "DASHED" },
      }, {
        kind: "errorbar",
        id: "uncertainty",
        point: { x: 0, y: 0.5 },
        xError: 0.25,
        yError: 0.5,
        style: { color: "#4d7f58", width: 1.5 },
        capSize: 4,
      }, {
        kind: "vector",
        id: "force",
        point: { x: 1, y: 0.5 },
        style: { color: "#c45a3d", width: 2 },
        label: "F < 2",
      }],
    }],
  };
}

describe("figure export model", () => {
  it("writes exact physical dimensions and keeps graph geometry as SVG vectors", () => {
    const svg = renderFigureSvg(makeFigure());

    expect(svg).toContain('width="180mm" height="110mm"');
    expect(svg).toContain("<path d=");
    expect(svg).toContain("<polygon points=");
    expect(svg).toContain('stroke="#4d7f58" stroke-width="1.5"');
    expect(svg).toContain("time &amp; distance");
    expect(svg).toContain("F &lt; 2");
    expect(svg).not.toContain("<image");
  });

  it("preserves line pattern and width in SVG output", () => {
    const svg = renderFigureSvg(makeFigure());

    expect(svg).toContain('stroke-width="2"');
    expect(svg).toContain('stroke-dasharray="12 8"');
  });

  it("renders polar grids with concentric rings, radial spokes, and a circular aspect", () => {
    const figure = makeFigure();
    figure.panels[0].projection = "polar";
    figure.panels[0].xAxis.label = "Angle (degrees)";
    figure.panels[0].yAxis.label = "Radius";
    const svg = renderFigureSvg(figure);

    expect(svg).toContain("<circle");
    expect(svg).toContain("30°");
    expect(svg).toContain("Angle (degrees)");
    expect(svg).not.toContain('font-size="11">-2</text>');
  });

  it("rejects polar projection on logarithmic axes", () => {
    const figure = makeFigure();
    figure.panels[0].projection = "polar";
    figure.panels[0].xAxis.scale = "log";
    figure.panels[0].xAxis.min = 1;
    figure.panels[0].xAxis.max = 2;
    expect(() => renderFigureSvg(figure)).toThrow(/unsupported projection or axis scale/);
  });

  it("exports data-anchored annotations with pixel offsets and arrows", () => {
    const figure = makeFigure();
    figure.panels[0].primitives.push({
      kind: "text",
      id: "peak-note",
      point: { x: 1, y: 0.5 },
      text: "Peak",
      color: "#14748a",
      offset: { x: 18, y: -12 },
      arrow: true,
    });

    const svg = renderFigureSvg(figure);

    expect(svg).toContain(">Peak</text>");
    expect(svg).toContain('stroke="#14748a" stroke-width="1.2"');
  });

  it("lays out panels in the declared grid", () => {
    const figure = makeFigure();
    figure.layout = { rows: 1, columns: 2, gapMm: 4 };
    figure.panels.push({ ...figure.panels[0], id: "second" });

    const svg = renderFigureSvg(figure);

    expect(svg.match(/<clipPath /g)).toHaveLength(2);
    expect(svg).toContain('id="figure-panel-1-clip"');
  });

  it("converts physical millimeters to PDF points", () => {
    const size = figurePdfPageSize(makeFigure());
    expect(size.widthPt).toBeCloseTo(180 * 72 / 25.4, 10);
    expect(size.heightPt).toBeCloseTo(110 * 72 / 25.4, 10);
  });

  it("uses configured physical dimensions for SVG and PDF output", () => {
    const figure = makeFigure();
    figure.size = { widthMm: 240, heightMm: 160 };

    expect(renderFigureSvg(figure)).toContain('width="240mm" height="160mm"');
    const pageSize = figurePdfPageSize(figure);
    expect(pageSize.widthPt).toBeCloseTo(240 * 72 / 25.4, 10);
    expect(pageSize.heightPt).toBeCloseTo(160 * 72 / 25.4, 10);
  });

  it("uses the selected theme for plot field, grid, axes, and labels", () => {
    const figure = makeFigure();
    figure.theme = "night";

    const svg = renderFigureSvg(figure);

    expect(svg).toContain('fill="#14262b"');
    expect(svg).toContain('stroke="#2a4045"');
    expect(svg).toContain('stroke="#789097"');
    expect(svg).toContain('fill="#c4d2d3"');
    expect(svg).toContain(`stroke="${lightenGraphColor("#14748a")}" stroke-width="2"`);
    const line = figure.panels[0].primitives[0];
    expect(line.kind).toBe("line");
    if (line.kind === "line") expect(line.style.color).toBe("#14748a");
  });

  it("lightens marker fills and strokes for a night graph", () => {
    const figure = makeFigure();
    figure.theme = "night";
    figure.panels[0].primitives.push({
      kind: "marker",
      id: "observation",
      point: { x: 0, y: 0 },
      style: { color: "#14748a", width: 1.5 },
      shape: "DIAMOND",
      size: 8,
    });

    const svg = renderFigureSvg(figure);
    const color = lightenGraphColor("#14748a");

    expect(svg).toContain(`<polygon points="`);
    expect(svg).toContain(`fill="${color}" stroke="${color}"`);
  });

  it("lightens color-map stops and legend colors for a night graph", () => {
    const figure = makeFigure();
    figure.theme = "night";
    figure.colorbar = { colorMap: "viridis", min: 0, max: 1, label: "value" };
    figure.showLegend = true;
    figure.legend = [{
      label: "Series",
      color: "#c45a3d",
      width: 2,
      dash: "SOLID",
    }];

    const svg = renderFigureSvg(figure);

    expect(svg).toContain(`stop-color="${lightenGraphColor("#440154")}"`);
    expect(svg).toContain(`stroke="${lightenGraphColor("#c45a3d")}" stroke-width="2"`);
  });

  it("omits grid and origin axes when disabled while keeping tick labels", () => {
    const figure = makeFigure();
    figure.showGrid = false;
    figure.showAxes = false;

    const svg = renderFigureSvg(figure);

    expect(svg).not.toContain('stroke="#e8edeb"');
    expect(svg).not.toContain('stroke="#82938f"');
    expect(svg).toContain('fill="#71827f"');
  });

  it("renders a frame, positioned ticks, and styled legend entries", () => {
    const figure = makeFigure();
    figure.showFrame = true;
    figure.tickDirection = "outside";
    figure.showLegend = true;
    figure.legend = [{
      label: "Observed data",
      color: "#14748a",
      width: 2,
      dash: "DASHED",
      marker: "DIAMOND",
    }];

    const svg = renderFigureSvg(figure);

    expect(svg).toContain('fill="none" stroke="#82938f" stroke-width="1"');
    expect(svg).toContain('stroke-dasharray="12 8"');
    expect(svg).toContain(">Observed data</text>");
    expect(svg).toContain("<polygon points=");
  });

  it("renders a bounded vector colorbar with endpoint labels", () => {
    const figure = makeFigure();
    figure.colorbar = {
      colorMap: "viridis",
      min: -2,
      max: 8,
      label: "measurement",
    };

    const svg = renderFigureSvg(figure);

    expect(svg).toContain('id="figure-colorbar-0"');
    expect(svg).toContain('stop-color="#440154"');
    expect(svg).toContain('stop-color="#fde725"');
    expect(svg).toContain(">measurement</text>");
    expect(svg).toContain(">8</text>");
    expect(svg).toContain(">-2</text>");
  });

  it("renders filled statistical plot polygons as vector geometry", () => {
    const figure = makeFigure();
    figure.panels[0].primitives.push({
      kind: "polygon",
      id: "histogram-bin",
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 3 },
        { x: 0, y: 3 },
      ],
      style: { color: "#14748a", width: 1.5 },
      fillOpacity: 0.24,
    });

    const svg = renderFigureSvg(figure);

    expect(svg).toContain('fill-opacity="0.24"');
    expect(svg).toContain('stroke="#14748a" stroke-width="1.5"');
    expect(svg).not.toContain("<image");
  });

  it("rejects malformed filled plot polygons", () => {
    const figure = makeFigure();
    figure.panels[0].primitives.push({
      kind: "polygon",
      id: "invalid",
      points: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      style: { color: "#14748a", width: 1 },
      fillOpacity: 1.2,
    });

    expect(() => renderFigureSvg(figure)).toThrow(/invalid geometry or opacity/);
  });

  it("rejects unsupported tick settings and invalid legend entries", () => {
    const invalidTicks = makeFigure();
    invalidTicks.tickDirection = "diagonal" as FigureDocument["tickDirection"];
    expect(() => renderFigureSvg(invalidTicks)).toThrow(/Unsupported tick direction/);

    const invalidLegend = makeFigure();
    invalidLegend.legend = [{ label: "Invalid", color: "red", width: 2 }];
    expect(() => renderFigureSvg(invalidLegend)).toThrow(/invalid labels or styles/);

    const invalidColorbar = makeFigure();
    invalidColorbar.colorbar = { colorMap: "plasma", min: 4, max: 3, label: "value" };
    expect(() => renderFigureSvg(invalidColorbar)).toThrow(/colorbar settings are invalid/);
  });

  it("rejects invalid logarithmic bounds and overfull layouts", () => {
    const invalidAxis = makeFigure();
    invalidAxis.panels[0].xAxis = { min: 0, max: 2, scale: "log" };
    expect(() => renderFigureSvg(invalidAxis)).toThrow(/logarithmic range must be positive/);

    const invalidLayout = makeFigure();
    invalidLayout.layout = { rows: 1, columns: 2, gapMm: 181 };
    expect(() => renderFigureSvg(invalidLayout)).toThrow(/gaps leave no space/);

    const invalidSize = makeFigure();
    invalidSize.size.widthMm = 1001;
    expect(() => renderFigureSvg(invalidSize)).toThrow(/between 40 and 1000 mm/);
  });

  it("rejects negative error magnitudes", () => {
    const figure = makeFigure();
    const errorbar = figure.panels[0].primitives.find(
      (primitive) => primitive.kind === "errorbar",
    );
    if (errorbar?.kind === "errorbar") errorbar.yError = -1;
    expect(() => renderFigureSvg(figure)).toThrow(/invalid dimensions/);
  });

  it("rejects annotation offsets beyond the bounded export range", () => {
    const figure = makeFigure();
    figure.panels[0].primitives.push({
      kind: "text",
      id: "off-page-note",
      point: { x: 1, y: 0.5 },
      text: "Note",
      color: "#14748a",
      offset: { x: 201, y: 0 },
      arrow: true,
    });

    expect(() => renderFigureSvg(figure)).toThrow(/within 200 px/);
  });
});
