import { describe, expect, it } from "vitest";
import {
  parseInterfaceThemePreference,
  resolveInterfaceTheme,
} from "./interface-theme";

describe("interface appearance", () => {
  it("uses the system appearance until a valid preference is saved", () => {
    expect(parseInterfaceThemePreference(null)).toBe("system");
    expect(parseInterfaceThemePreference("unknown")).toBe("system");
    expect(resolveInterfaceTheme("system", "dark")).toBe("dark");
    expect(resolveInterfaceTheme("system", "light")).toBe("light");
  });

  it("resolves an explicit appearance independently of the system setting", () => {
    expect(parseInterfaceThemePreference("dark")).toBe("dark");
    expect(parseInterfaceThemePreference("light")).toBe("light");
    expect(resolveInterfaceTheme("dark", "light")).toBe("dark");
    expect(resolveInterfaceTheme("light", "dark")).toBe("light");
  });
});
