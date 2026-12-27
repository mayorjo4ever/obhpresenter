import { useThemeStore } from "../../store/themeStore";

/** Switches the control window between the dark and white looks. */
export default function ThemeButton() {
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);

  return (
    <button
      className="btn"
      onClick={toggleTheme}
      title="Changes this window only, not the projector"
    >
      {theme === "light" ? "Dark mode" : "White mode"}
    </button>
  );
}
