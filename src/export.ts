import { jsPDF } from "jspdf";
import "svg2pdf.js";
import { figurePdfPageSize, type FigureDocument } from "./figure";

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadSvg(svg: string, filename = "graph.svg"): void {
  downloadBlob(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), filename);
}

export async function downloadPdf(
  svg: string,
  figure: FigureDocument,
  filename = "graph.pdf",
): Promise<void> {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (parsed.querySelector("parsererror") || parsed.documentElement.localName !== "svg") {
    throw new Error("The SVG export could not be parsed for PDF conversion.");
  }
  const { widthPt, heightPt } = figurePdfPageSize(figure);
  const pdf = new jsPDF({
    orientation: widthPt >= heightPt ? "landscape" : "portrait",
    unit: "pt",
    format: [widthPt, heightPt],
    compress: true,
  });
  await pdf.svg(parsed.documentElement, {
    x: 0,
    y: 0,
    width: widthPt,
    height: heightPt,
    loadImages: false,
    loadExternalStyleSheets: false,
  });
  pdf.save(filename);
}
