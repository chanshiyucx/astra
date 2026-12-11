export const THEME_STORAGE_KEY = "theme";

/**
 * Runs before first paint (inlined in <head>): the saved theme, else the OS preference.
 * Keep in sync with `ThemeToggle`.
 */
export const themeScript = `(() => {
  try {
    const saved = localStorage.getItem("${THEME_STORAGE_KEY}");
    const dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  } catch {}
})()`;
