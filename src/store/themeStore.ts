import { create } from "zustand";

export type Theme = "dark" | "light";

const THEME_KEY = "control-theme";

interface ThemeStore {
  theme: Theme;
  toggleTheme: () => void;
}

/** The colours themselves live in control.css, keyed on this attribute. */
function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

const savedTheme: Theme = localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
// Applied on import, before the first render, so the app never flashes dark.
applyTheme(savedTheme);

/** Look of the operator's control window only; the projector is unaffected. */
export const useThemeStore = create<ThemeStore>((set, get) => ({
  theme: savedTheme,

  toggleTheme: () => {
    const theme: Theme = get().theme === "light" ? "dark" : "light";
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
    set({ theme });
  },
}));

/** Whether a #rrggbb text colour stands out enough to be read on white
 * (WCAG contrast of at least 3:1). */
export function isReadableOnWhite(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (luminance + 0.05) >= 3;
}
