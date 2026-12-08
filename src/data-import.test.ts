import { describe, expect, it } from "vitest";
import { parseCsv, parseNpy } from "./data-import";

function makeNpy(
  descriptor: string,
  shape: string,
  values: number[],
  writeValue: (view: DataView, offset: number, value: number) => void,
  fortranOrder = false,
): Uint8Array {
  const prefix = `{'descr': '${descriptor}', 'fortran_order': ${fortranOrder ? "True" : "False"}, 'shape': ${shape}, }`;
  const headerLength = prefix.length + ((16 - ((10 + prefix.length + 1) % 16)) % 16) + 1;
  const header = `${prefix}${" ".repeat(headerLength - prefix.length - 1)}\n`;
  const encodedHeader = new TextEncoder().encode(header);
  const bytes = new Uint8Array(10 + encodedHeader.length + values.length * 4);
  bytes.set([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0]);
  new DataView(bytes.buffer).setUint16(8, encodedHeader.length, true);
  bytes.set(encodedHeader, 10);
  const view = new DataView(bytes.buffer);
  values.forEach((value, index) =>
    writeValue(view, 10 + encodedHeader.length + index * 4, value),
  );
  return bytes;
}

describe("local scientific data import", () => {
  it("parses numeric CSV columns with quoted delimiters and escaped quotes", () => {
    const table = parseCsv(
      '\uFEFFtime,"reading, corrected",note\r\n0,1.25,"first, row"\r\n1,2.5,"say ""yes"""\r\n',
      "measurements.csv",
    );

    expect(table).toEqual({
      columns: [
        { name: "time", values: [0, 1] },
        { name: "reading, corrected", values: [1.25, 2.5] },
      ],
      categoryColumns: [
        { name: "note", values: ["first, row", 'say "yes"'] },
      ],
      ignoredColumns: ["note"],
      rowCount: 2,
      sourceName: "measurements.csv",
      format: "csv",
    });
  });

  it("keeps blank cells as gaps and reports ignored nonnumeric columns", () => {
    expect(parseCsv("x,y\n0,1\n1,\n").columns[1].values).toEqual([1, null]);
    expect(parseCsv("x,y\n0,1\n1,nope")).toMatchObject({
      columns: [{ name: "x", values: [0, 1] }],
      categoryColumns: [{ name: "y", values: ["1", "nope"] }],
      ignoredColumns: ["y"],
    });
    expect(() => parseCsv('x,y\n0,"1')).toThrow(/unclosed quoted field/);
    expect(() => parseCsv("x,x\n0,1")).toThrow(/must be unique/);
    expect(() => parseCsv("x,y\n0,1,2")).toThrow(/more cells than the header/);
  });

  it("imports bounded row-major NumPy matrices", () => {
    const bytes = makeNpy(
      "<f4",
      "(2, 2)",
      [1, 2.5, -3, 4],
      (view, offset, value) => view.setFloat32(offset, value, true),
    );

    const table = parseNpy(bytes, "measurements.npy");

    expect(table).toMatchObject({
      rowCount: 2,
      sourceName: "measurements.npy",
      format: "npy",
      columns: [
        { name: "column_1", values: [1, -3] },
        { name: "column_2", values: [2.5, 4] },
      ],
    });
  });

  it("turns one-dimensional arrays into index/value columns", () => {
    const bytes = makeNpy(
      ">f4",
      "(3,)",
      [1.5, 2.5, 3.5],
      (view, offset, value) => view.setFloat32(offset, value, false),
    );

    expect(parseNpy(bytes).columns).toEqual([
      { name: "index", values: [0, 1, 2] },
      { name: "value", values: [1.5, 2.5, 3.5] },
    ]);
  });

  it("rejects unsupported, non-finite, or truncated NumPy payloads", () => {
    const fortran = makeNpy("<f4", "(1, 1)", [2], (view, offset, value) => {
      view.setFloat32(offset, value, true);
    }, true);
    expect(() => parseNpy(fortran)).toThrow(/Fortran-ordered/);

    const objectArray = makeNpy("|O8", "(1,)", [0], (view, offset, value) => {
      view.setFloat32(offset, value, true);
    });
    expect(() => parseNpy(objectArray)).toThrow(/dtype is unsupported/);

    const nonFinite = makeNpy("<f4", "(1,)", [Number.NaN], (view, offset, value) => {
      view.setFloat32(offset, value, true);
    });
    expect(() => parseNpy(nonFinite)).toThrow(/non-finite number/);

    const truncated = makeNpy("<f4", "(1,)", [2], (view, offset, value) => {
      view.setFloat32(offset, value, true);
    }).slice(0, -1);
    expect(() => parseNpy(truncated)).toThrow(/payload size does not match/);
    expect(() => parseNpy(new Uint8Array([0, 1, 2]))).toThrow(/not a NumPy/);
  });
});
