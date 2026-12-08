import type { FigureTheme, FigureTickDirection } from "./figure";

const STORAGE_KEY = "graphing-calculator.figure-styles.v2";
const MAX_SAVED_STYLES = 12;
const MAX_STYLE_NAME = 48;

export type FigureStylePreset = {
  name: string;
  theme: FigureTheme;
  showGrid: boolean;
  showAxes: boolean;
  showFrame: boolean;
  tickDirection: FigureTickDirection;
  showLegend: boolean;
  xAxis?: {
    tickPositions?: number[];
    tickFormatter?: "auto" | "scientific" | "fixed";
    tickPrecision?: number;
    minorTicks?: boolean;
    minorTickCount?: number;
  };
  yAxis?: {
    tickPositions?: number[];
    tickFormatter?: "auto" | "scientific" | "fixed";
    tickPrecision?: number;
    minorTicks?: boolean;
    minorTickCount?: number;
  };
  spines?: Array<{
    side: "top" | "bottom" | "left" | "right";
    visible: boolean;
  }>;
  colorbar?: {
    normalization?: "linear" | "log" | "symlog" | "power";
    gamma?: number;
    extend?: "neither" | "both" | "min" | "max";
  };
};

type StyleStorage = Pick<Storage, "getItem" | "setItem">;
type StyleStorageRemoval = Pick<Storage, "removeItem">;

function isFigureStylePreset(value: unknown): value is FigureStylePreset {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const preset = value as Record<string, unknown>;
  return typeof preset.name === "string" &&
    preset.name.trim().length > 0 &&
    preset.name.length <= MAX_STYLE_NAME &&
    ["paper", "night", "monochrome"].includes(String(preset.theme)) &&
    typeof preset.showGrid === "boolean" &&
    typeof preset.showAxes === "boolean" &&
    typeof preset.showFrame === "boolean" &&
    ["none", "inside", "outside"].includes(String(preset.tickDirection)) &&
    typeof preset.showLegend === "boolean";
}

export function readFigureStylePresets(storage: StyleStorage): FigureStylePreset[] {
  const serialized = storage.getItem(STORAGE_KEY);
  if (serialized === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error("Saved figure styles are corrupted. Clear them before saving another style.");
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length > MAX_SAVED_STYLES ||
    !parsed.every(isFigureStylePreset)
  ) {
    throw new Error("Saved figure styles contain invalid or unsupported settings.");
  }
  const names = new Set<string>();
  for (const preset of parsed) {
    const normalizedName = preset.name.trim().toLocaleLowerCase();
    if (names.has(normalizedName)) {
      throw new Error("Saved figure styles contain duplicate names.");
    }
    names.add(normalizedName);
  }
  return parsed;
}

export function saveFigureStylePreset(
  name: string,
  style: Omit<FigureStylePreset, "name">,
  storage: StyleStorage,
): FigureStylePreset[] {
  const trimmedName = name.trim();
  if (trimmedName.length === 0 || trimmedName.length > MAX_STYLE_NAME) {
    throw new Error(`Style names must contain 1–${MAX_STYLE_NAME} characters.`);
  }
  const presets = readFigureStylePresets(storage);
  const existingIndex = presets.findIndex(
    (preset) => preset.name.toLocaleLowerCase() === trimmedName.toLocaleLowerCase(),
  );
  const saved = { ...style, name: trimmedName };
  if (existingIndex >= 0) {
    presets[existingIndex] = saved;
  } else {
    if (presets.length >= MAX_SAVED_STYLES) {
      throw new Error(`You can save up to ${MAX_SAVED_STYLES} figure styles.`);
    }
    presets.push(saved);
  }
  storage.setItem(STORAGE_KEY, JSON.stringify(presets));
  return presets;
}

export function clearFigureStylePresets(storage: StyleStorageRemoval): void {
  storage.removeItem(STORAGE_KEY);
}
