import { required } from "./assert";
// Shiki palettes are designed for their own backgrounds. Preserve the source
// color when readable and move just the low-contrast shades toward ink.
function rgb(hex: string) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
function luminance([r = 0, g = 0, b = 0]: number[]) {
  function linear(c: number) {
    const n = c / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
export function readableOn(bg: string, dark: boolean) {
  const cache = new Map<string, string>(),
    base = rgb(bg),
    lum = luminance(base);
  return (hex: string) => {
    if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) return "inherit";
    const known = cache.get(hex);
    if (known) return known;
    const opacity = hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1;
    const fg = rgb(hex).map((c, i) =>
      Math.round(c * opacity + required(base[i], "base[i]") * (1 - opacity)),
    );
    const ratio = (t: number[]) => {
      const l = luminance(t);
      return (Math.max(l, lum) + 0.05) / (Math.min(l, lum) + 0.05);
    };
    let result = fg;
    if (ratio(fg) < 4.65) {
      let lo = 0,
        hi = 1;
      for (let n = 0; n < 9; n++) {
        const t = (lo + hi) / 2;
        const next = fg.map((c) =>
          Math.round(c * (1 - t) + (dark ? 255 : 0) * t),
        );
        if (ratio(next) < 4.65) lo = t;
        else {
          hi = t;
          result = next;
        }
      }
    }
    const value =
      "#" + result.map((c) => c.toString(16).padStart(2, "0")).join("");
    cache.set(hex, value);
    return value;
  };
}
