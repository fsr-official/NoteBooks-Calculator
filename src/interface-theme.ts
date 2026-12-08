export type InterfaceTheme = "light" | "dark";
export type InterfaceThemePreference = InterfaceTheme | "system";

export function parseInterfaceThemePreference(
  value: string | null,
): InterfaceThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

export function resolveInterfaceTheme(
  preference: InterfaceThemePreference,
  systemTheme: InterfaceTheme,
): InterfaceTheme {
  return preference === "system" ? systemTheme : preference;
}
