import { required } from "./assert";
export const themes = [
  {
    id: "warm-paper",
    label: "Warm Paper",
    shiki: "vitesse-light",
    dark: false,
    panel: "#f3f1eb",
    swatch: "#faf9f5",
    accent: "#345f77",
  },
  {
    id: "deep-ink",
    label: "Deep Ink",
    shiki: "vesper",
    dark: true,
    panel: "#0e0e12",
    swatch: "#09090b",
    accent: "#afbef7",
  },
  {
    id: "solar-cream",
    label: "Solar Cream",
    shiki: "solarized-light",
    dark: false,
    panel: "#f5ecd4",
    swatch: "#fdf6e3",
    accent: "#6c5933",
  },
  {
    id: "nord",
    label: "Nord",
    shiki: "nord",
    dark: true,
    panel: "#323a48",
    swatch: "#2e3440",
    accent: "#88c0d0",
  },
  {
    id: "tokyo-night",
    label: "Tokyo Night",
    shiki: "tokyo-night",
    dark: true,
    panel: "#1e2030",
    swatch: "#1a1b26",
    accent: "#92b5ff",
  },
  {
    id: "catppuccin-latte",
    label: "Catppuccin Latte",
    shiki: "catppuccin-latte",
    dark: false,
    panel: "#e8ebf2",
    swatch: "#eff1f5",
    accent: "#7245c7",
  },
  {
    id: "carbon",
    label: "Carbon Black",
    shiki: "poimandres",
    dark: true,
    panel: "#000000",
    swatch: "#000000",
    accent: "#83ddd2",
  },
  {
    id: "pine",
    label: "Pine",
    shiki: "everforest-dark",
    dark: true,
    panel: "#19241e",
    swatch: "#141d19",
    accent: "#c2d88f",
  },
  {
    id: "porcelain",
    label: "Porcelain",
    shiki: "github-light-default",
    dark: false,
    panel: "#f2f5f9",
    swatch: "#fcfdff",
    accent: "#335db7",
  },
  {
    id: "rose-pine",
    label: "Rosé Pine",
    shiki: "rose-pine",
    dark: true,
    panel: "#1f1d2e",
    swatch: "#191724",
    accent: "#ebbcba",
  },
] as const;
export function savedTheme() {
  const saved = localStorage.getItem("theme");
  if (saved === "light") return "warm-paper";
  if (saved === "dark") return "carbon";
  return themes.find((t) => t.id === saved)?.id ?? "system";
}
export function paintTheme(choice: string) {
  const theme =
    themes.find((t) => t.id === choice) ??
    required(
      themes.find(
        (t) =>
          t.id ===
          (matchMedia("(prefers-color-scheme:dark)").matches
            ? "carbon"
            : "warm-paper"),
      ),
      'themes.find(\n      (t) =>\n        t.id ===\n        (matchMedia("(prefers-color-scheme:dark)").matches\n          ? "carbon"\n          : "warm-paper"),\n    )',
    );
  document.documentElement.dataset["theme"] = theme.id;
  document.documentElement.dataset["scheme"] = theme.dark ? "dark" : "light";
  return theme;
}

export function toggleTheme() {
  const now = themes.find(
    (t) => t.id === document.documentElement.dataset["theme"],
  );
  const dark = !now?.dark;
  const id = localStorage.getItem(dark ? "lastDark" : "lastLight");
  return (
    themes.find((t) => t.id === id && t.dark === dark)?.id ??
    (dark ? "carbon" : "warm-paper")
  );
}
