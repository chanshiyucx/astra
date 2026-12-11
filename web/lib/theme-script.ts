export const THEME_STORAGE_KEY = "theme";

/**
 * Runs before first paint (inlined in <head>): the saved variant, else the OS preference.
 * Keep in sync with `ThemeToggle`.
 */
export const themeScript = `(() => {
  try {
    const saved = localStorage.getItem("${THEME_STORAGE_KEY}");
    const dark = saved ? saved === "moon" : matchMedia("(prefers-color-scheme: dark)").matches;
    document.documentElement.dataset.theme = dark ? "moon" : "dawn";
  } catch {}
})()`;
