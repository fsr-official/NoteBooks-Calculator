export type ImportedColumn = {
  name: string;
  values: Array<number | null>;
};

export type ImportedCategoryColumn = {
  name: string;
  values: string[];
};

export type ImportedTable = {
  columns: ImportedColumn[];
  categoryColumns?: ImportedCategoryColumn[];
  ignoredColumns?: string[];
  rowCount: number;
  sourceName: string;
  format: "csv" | "npy";
};

export const IMPORT_LIMITS = {
  fileBytes: 10 * 1024 * 1024,
  rows: 100_000,
  columns: 128,
  cells: 1_000_000,
} as const;

function assertSize(byteLength: number): void {
  if (byteLength > IMPORT_LIMITS.fileBytes) {
    throw new Error(`Data files must be no larger than ${IMPORT_LIMITS.fileBytes / 1024 / 1024} MB.`);
  }
}

function parseCsvRows(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let quoteClosed = false;

  const pushField = () => {
    row.push(field);
    field = "";
    quoteClosed = false;
  };
  const pushRow = () => {
    pushField();
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
    row = [];
  };

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
          quoteClosed = true;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (quoteClosed && character !== "," && character !== "\r" && character !== "\n") {
      throw new Error("CSV contains characters after a closing quote.");
    }
    if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === '"') {
      throw new Error("CSV contains a quote inside an unquoted field.");
    } else if (character === ",") {
      pushField();
    } else if (character === "\r" || character === "\n") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      pushRow();
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  if (field.length > 0 || row.length > 0 || quoteClosed) pushRow();
  return rows;
}

export function parseCsv(source: string, sourceName = "data.csv"): ImportedTable {
  assertSize(new TextEncoder().encode(source).byteLength);
  const normalized = source.replace(/^\uFEFF/, "");
  const rows = parseCsvRows(normalized);
  if (rows.length < 2) throw new Error("CSV needs a header and at least one data row.");
  if (rows.length - 1 > IMPORT_LIMITS.rows) {
    throw new Error(`CSV exceeds the ${IMPORT_LIMITS.rows} row limit.`);
  }

  const headers = rows[0].map((header) => header.trim());
  if (headers.length > IMPORT_LIMITS.columns) {
    throw new Error(`CSV exceeds the ${IMPORT_LIMITS.columns} column limit.`);
  }
  if (headers.some((header) => !header)) throw new Error("CSV column names cannot be empty.");
  if (new Set(headers).size !== headers.length) throw new Error("CSV column names must be unique.");

  const rawColumns = headers.map(() => [] as string[]);
  for (const [rowIndex, row] of rows.slice(1).entries()) {
    if (row.length > headers.length) {
      throw new Error(`CSV row ${rowIndex + 2} has more cells than the header.`);
    }
    for (let columnIndex = 0; columnIndex < headers.length; columnIndex += 1) {
      rawColumns[columnIndex].push(row[columnIndex]?.trim() ?? "");
    }
  }

  const columns: ImportedColumn[] = [];
  const categoryColumns: ImportedCategoryColumn[] = [];
  const ignoredColumns: string[] = [];
  for (const [index, rawValues] of rawColumns.entries()) {
    const values: Array<number | null> = [];
    let numeric = true;
    for (const cell of rawValues) {
      if (!cell) {
        values.push(null);
        continue;
      }
      const value = Number(cell);
      if (!Number.isFinite(value)) {
        numeric = false;
      } else {
        values.push(value);
      }
    }
    if (numeric) {
      columns.push({ name: headers[index], values });
    } else {
      ignoredColumns.push(headers[index]);
      categoryColumns.push({ name: headers[index], values: rawValues });
    }
  }
  if (columns.length === 0) throw new Error("CSV must contain at least one numeric column.");

  return {
    columns,
    ...(categoryColumns.length > 0 ? { categoryColumns } : {}),
    ...(ignoredColumns.length > 0 ? { ignoredColumns } : {}),
    rowCount: rows.length - 1,
    sourceName,
    format: "csv",
  };
}

type NpyType = {
  size: number;
  read: (view: DataView, offset: number, littleEndian: boolean) => number;
};

const npyTypes: Record<string, NpyType> = {
  f4: { size: 4, read: (view, offset, little) => view.getFloat32(offset, little) },
  f8: { size: 8, read: (view, offset, little) => view.getFloat64(offset, little) },
  i1: { size: 1, read: (view, offset) => view.getInt8(offset) },
  u1: { size: 1, read: (view, offset) => view.getUint8(offset) },
  i2: { size: 2, read: (view, offset, little) => view.getInt16(offset, little) },
  u2: { size: 2, read: (view, offset, little) => view.getUint16(offset, little) },
  i4: { size: 4, read: (view, offset, little) => view.getInt32(offset, little) },
  u4: { size: 4, read: (view, offset, little) => view.getUint32(offset, little) },
};

function parseShape(header: string): number[] {
  const shapeMatch = header.match(/['"]shape['"]\s*:\s*\(([^)]*)\)/);
  if (!shapeMatch) throw new Error("NumPy header is missing a valid shape.");
  const dimensions = shapeMatch[1]
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map(Number);
  if (
    (dimensions.length !== 1 && dimensions.length !== 2) ||
    dimensions.some((dimension) => !Number.isSafeInteger(dimension) || dimension < 1)
  ) {
    throw new Error("NumPy arrays must be one- or two-dimensional with positive sizes.");
  }
  if (dimensions[0] > IMPORT_LIMITS.rows || (dimensions[1] ?? 2) > IMPORT_LIMITS.columns) {
    throw new Error("NumPy array exceeds the supported row or column limit.");
  }
  if (dimensions.reduce((total, value) => total * value, 1) > IMPORT_LIMITS.cells) {
    throw new Error(`NumPy array exceeds the ${IMPORT_LIMITS.cells} cell limit.`);
  }
  return dimensions;
}

export function parseNpy(
  input: ArrayBuffer | Uint8Array,
  sourceName = "data.npy",
): ImportedTable {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  assertSize(bytes.byteLength);
  const magic = [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59];
  if (magic.some((byte, index) => bytes[index] !== byte)) {
    throw new Error("File is not a NumPy .npy array.");
  }
  if (bytes.length < 10) throw new Error("NumPy file has a truncated header.");

  const majorVersion = bytes[6];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let headerLength: number;
  let dataOffset: number;
  if (majorVersion === 1) {
    headerLength = view.getUint16(8, true);
    dataOffset = 10 + headerLength;
  } else if (majorVersion === 2 || majorVersion === 3) {
    if (bytes.length < 12) throw new Error("NumPy file has a truncated header.");
    headerLength = view.getUint32(8, true);
    dataOffset = 12 + headerLength;
  } else {
    throw new Error(`NumPy format version ${majorVersion} is not supported.`);
  }
  if (dataOffset > bytes.length) throw new Error("NumPy file has a truncated header.");

  const header = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(
    majorVersion === 1 ? 10 : 12,
    dataOffset,
  ));
  const descriptor = header.match(/['"]descr['"]\s*:\s*['"]([^'"]+)['"]/);
  if (!descriptor) throw new Error("NumPy header is missing a valid numeric dtype.");
  const fortranOrder = header.match(/['"]fortran_order['"]\s*:\s*(True|False)/);
  if (!fortranOrder) throw new Error("NumPy header is missing the array order.");
  if (fortranOrder[1] === "True") {
    throw new Error("Fortran-ordered NumPy arrays are not supported.");
  }

  const dtype = descriptor[1].match(/^([<>=|]?)([fiu])([1248])$/);
  if (!dtype) throw new Error("NumPy dtype is unsupported; use 32/64-bit floats or up-to-32-bit integers.");
  const typeCode = `${dtype[2]}${dtype[3]}`;
  const type = npyTypes[typeCode];
  if (!type) throw new Error("NumPy dtype is unsupported; use 32/64-bit floats or up-to-32-bit integers.");
  const endian = dtype[1];
  const littleEndian = endian === "<" || endian === "|" ||
    (endian === "=" && new Uint8Array(new Uint16Array([1]).buffer)[0] === 1);
  const shape = parseShape(header);
  const rowCount = shape[0];
  const columnCount = shape.length === 1 ? 1 : shape[1];
  const cellCount = rowCount * columnCount;
  if (dataOffset + cellCount * type.size !== bytes.byteLength) {
    throw new Error("NumPy payload size does not match the declared shape and dtype.");
  }

  const columns = Array.from({ length: columnCount }, (_, columnIndex) => ({
    name: shape.length === 1 ? "value" : `column_${columnIndex + 1}`,
    values: [] as number[],
  }));
  for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
    for (let columnIndex = 0; columnIndex < columnCount; columnIndex += 1) {
      const flatIndex = rowIndex * columnCount + columnIndex;
      const value = type.read(view, dataOffset + flatIndex * type.size, littleEndian);
      if (!Number.isFinite(value)) {
        throw new Error(`NumPy data contains a non-finite number at row ${rowIndex + 1}.`);
      }
      columns[columnIndex].values.push(value);
    }
  }

  if (shape.length === 1) {
    columns.unshift({
      name: "index",
      values: Array.from({ length: rowCount }, (_, index) => index),
    });
  }
  return { columns, rowCount, sourceName, format: "npy" };
}
