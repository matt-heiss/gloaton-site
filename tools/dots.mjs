// Words, the mark and the dotted edge, drawn as plain SVG on the app's own grids
// (Shared/Wordmark.swift, Shared/DotNumber.swift and Shared/BrandMark.swift). No fonts.
//   node tools/dots.mjs word "find your people."   prints the words for a .dots heading
//   node tools/dots.mjs mark 10.5                  prints the mark (5.6 from 90 px, 10.5 from 50, 14 below)
//   node tools/dots.mjs edge                       prints img/dots-edge.svg
// Each letter is a <g> with --i, its place in the line, so home.css can light them in order.
const GRID = { // [row it starts on, rows]; '#' is a dot
  a: [2, " ### ", "    #", " ####", "#   #", " ####"], d: [0, "    #", "    #", " ####", "#   #", "#   #", "#   #", " ####"],
  e: [2, " ### ", "#   #", "#####", "#    ", " ### "], f: [0, "  ##", " #  ", "####", " #  ", " #  ", " #  ", " #  "],
  g: [2, " ####", "#   #", "#   #", "#   #", " ####", "    #", " ### "], h: [0, "#    ", "#    ", "#### ", "#   #", "#   #", "#   #", "#   #"],
  i: [0, "#", " ", "#", "#", "#", "#", "#"], k: [0, "#    ", "#    ", "#   #", "#  # ", "###  ", "#  # ", "#   #"], l: [0, "#", "#", "#", "#", "#", "#", "#"], n: [2, "#### ", "#   #", "#   #", "#   #", "#   #"],
  o: [2, " ### ", "#   #", "#   #", "#   #", " ### "], p: [2, "#### ", "#   #", "#   #", "#   #", "#### ", "#    ", "#    "],
  r: [2, "# ##", "##  ", "#   ", "#   ", "#   "], t: [0, " #  ", " #  ", "####", " #  ", " #  ", " #  ", "  ##"],
  u: [2, "#   #", "#   #", "#   #", "#   #", " ####"], v: [2, "#   #", "#   #", "#   #", " # # ", "  #  "],
  y: [2, "#   #", "#   #", "#   #", "#   #", " ####", "    #", " ### "], "'": [0, "#", "#"], ".": [6, "#"],
};
export function words(line) {
  let i = 0;
  return line.split(" ").map((word) => {
    let x = 0;
    const letters = [...word].map((ch) => {
      const [top, ...rows] = GRID[ch];
      const dots = rows.flatMap((row, y) => [...row].map((c, dx) => (c === "#" ? `M${(x + dx) * 10 + 0.4} ${(top + y) * 10 + 5}a4.6 4.6 0 1 0 9.2 0a4.6 4.6 0 1 0-9.2 0` : "")));
      x += rows[0].length + 1;
      return `<path style="--i:${i++}" d="${dots.join("")}"/>`;
    });
    return `<svg style="--c:${x - 1}" viewBox="0 0 ${(x - 1) * 10} 90">${letters.join("")}</svg>`;
  }).join("");
}
const n = (v) => +v.toFixed(2), A = (26 * Math.PI) / 180, C = Math.cos(A), S = Math.sin(A);
export function mark(p = 10.5, { hi = p === 14 ? 0.42 : 0.45, lo = p === 14 ? 0.24 : 0.13, R = 49 } = {}) {
  const rows = Math.floor((R - p * 0.2) / p), out = [];
  for (let k = 0; k < rows; k++) {
    const d = (k + 0.72) * p, r = p * (hi - ((hi - lo) * k) / (rows - 1));
    for (let i = -10; i <= 10; i++) {
      const u = (i + (k % 2 ? 0.5 : 0)) * p;
      if (Math.hypot(u, d) <= R - r * 0.75) out.push(`<circle cx="${n(50 + u * C + d * S)}" cy="${n(50 - u * S + d * C)}" r="${n(r)}"/>`);
    }
  }
  return `<svg class="mark" viewBox="0 0 100 100" aria-hidden="true"><path d="M${n(50 - C * R)} ${n(50 + S * R)}A${R} ${R} 0 0 1 ${n(50 + C * R)} ${n(50 - S * R)}Z"/>${out.join("")}</svg>`;
}
export function edge() { // black running out into white: rows of dots that shrink, tiled across
  const step = 16, rows = 11, out = [];
  for (let k = 0; k < rows; k++) {
    const r = n(step * (0.62 - (0.56 * k) / (rows - 1))), y = n(k * step * 0.87);
    for (const x of k % 2 ? [0, step] : [step / 2]) out.push(`<circle cx="${x}" cy="${y}" r="${r}"/>`);
  }
  const h = Math.ceil(rows * step * 0.87);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${step}" height="${h}" viewBox="0 0 ${step} ${h}">${out.join("")}</svg>\n`;
}
const [, me, what, arg] = process.argv;
if (me && me.endsWith("dots.mjs")) console.log(what === "word" ? words(arg) : what === "mark" ? mark(Number(arg || 10.5)) : edge().trim());
