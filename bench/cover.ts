// Deterministic engraved panorama for the sample article.
import { required } from "../src/lib/assert";
const parts = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="292" viewBox="0 0 720 146"><defs><pattern id="dots" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".52" fill="#756855" opacity=".33"/></pattern></defs><rect width="720" height="146" fill="#f1ede2"/><rect width="720" height="146" fill="url(#dots)"/><circle cx="511" cy="62" r="37" fill="#486881"/>',
];
const g = (x: number, m: number, w: number) =>
  Math.exp(-((x - m) ** 2) / (w * w));
for (let layer = 0; layer < 3; layer++) {
  const d = (x: number, t: number) => {
    const a = x + t * 30 * Math.sin(x / 72 + layer * 2);
    const y = required(
      [
        84 -
          25 * g(a, 16, 72) -
          45 * g(a, 340, 100) -
          20 * g(a, 650, 72) +
          4 * Math.sin(a / 25),
        101 -
          53 * g(a, 130, 106) -
          16 * g(a, 332, 100) -
          40 * g(a, 599, 89) +
          5 * Math.cos(a / 37),
        124 -
          29 * g(a, -15, 88) -
          23 * g(a, 252, 110) -
          41 * g(a, 750, 168) +
          6 * Math.sin(a / 62),
      ][layer],
      "landscape layer",
    );
    return (
      y +
      (175 - y) * t +
      Math.sin(a / 19 + t * 6) * 2.4 +
      Math.cos(a / 8 + t * 3) * 0.72
    );
  };
  const n = required([32, 42, 51][layer], "landscape density");
  for (let i = 0; i < n; i++) {
    const t = i / n;
    let path = "M";
    for (let x = 0; x <= 720; x += 4)
      path += x + " " + d(x, t).toFixed(1) + " ";
    parts.push(
      '<path d="' +
        path +
        (i === 0 ? "V160H0Z" : "") +
        '" stroke="' +
        ["#847968", "#524e42", "#2c2b24"][layer] +
        '" stroke-width="' +
        [0.59, 0.68, 0.82][layer] +
        '" fill="' +
        (i === 0 ? "#f1ede2" : "none") +
        '"/>',
    );
  }
}
parts.push("</svg>");
await Bun.write("public/kern-ridges.svg", parts.join(""));
export {};
