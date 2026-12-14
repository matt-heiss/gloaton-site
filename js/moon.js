// The moon: a lit ball drawn in dots, on the rising 26° grid the Gloaton mark is cut on. Its light
// turns toward the pointer, and comes on once as the page opens. It only draws while something is
// changing. With Reduce Motion on it's drawn once and stays still.
(() => {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const A = (26 * Math.PI) / 180, C = Math.cos(A), S = Math.sin(A), P = 0.0303; // step between dots, in radii

  const dots = [];
  for (let j = -42; j <= 42; j++) for (let i = -42; i <= 42; i++) {
    const u = (i + (j % 2 ? 0.5 : 0)) * P, v = j * P * 0.87;
    if (Math.hypot(u, v) > 0.955) continue;
    const x = u * C + v * S, y = -u * S + v * C, nx = x / 0.96, ny = y / 0.96;
    dots.push({ x, y, nx, ny, nz: Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)), row: (v + 1) / 2,
      sea: 1 + 0.13 * Math.sin(nx * 9 + 1.3 * Math.sin(ny * 7)) * Math.sin(ny * 8 + nx * 3) });
  }

  document.querySelectorAll("[data-moon]").forEach((canvas) => {
    const low = canvas.dataset.moon === "low", ctx = canvas.getContext("2d");
    const rest = low ? [0, -0.8] : [0.28, -0.66];
    let light = [...rest], aim = [...rest], on = still ? 1 : 0, size = 0, raf = 0, last = 0, seen = false;

    const draw = () => {
      const [lx, ly] = light, lz = low ? 0.06 : 0.5, r0 = size / 2; // the low one is lit from behind its edge
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      for (const d of dots) {
        if (d.row > on) continue; // rows come on from the top
        const l = Math.max(0, d.nx * lx + d.ny * ly + d.nz * lz) * d.sea;
        const r = P * 0.5 * Math.min(0.94, Math.sqrt(Math.max(l, 0.006))) * r0;
        if (r < 0.28) continue;
        const x = (1 + d.x) * r0, y = (1 + d.y) * r0;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, 6.2832);
      }
      ctx.fill();
    };
    const tick = (t) => {
      const dt = Math.min(64, t - (last || t)) / 1000;
      last = t;
      on = Math.min(1, on + dt / 1.1);
      const k = 1 - Math.pow(0.02, dt);
      light = light.map((v, i) => v + (aim[i] - v) * k);
      draw();
      const moving = on < 1 || Math.hypot(aim[0] - light[0], aim[1] - light[1]) > 0.004;
      raf = seen && moving ? requestAnimationFrame(tick) : 0;
      if (!raf) last = 0;
    };
    const wake = () => { if (seen && !still && !raf) raf = requestAnimationFrame(tick); };

    new ResizeObserver(([e]) => {
      const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(e.contentRect.width * dpr);
      if (!w || w === size) return;
      size = canvas.width = canvas.height = w;
      draw();
      wake();
    }).observe(canvas);
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }).observe(canvas);

    if (fine && !still) {
      const area = canvas.parentElement;
      area.addEventListener("pointermove", (ev) => {
        const r = canvas.getBoundingClientRect();
        const x = (ev.clientX - r.left - r.width / 2) / innerWidth, y = (ev.clientY - r.top - r.height / 2) / innerHeight;
        const len = Math.max(1, Math.hypot(x, y) * 1.25);
        aim = [(x * 1.25) / len, Math.min(0.5, (y * 1.25) / len)];
        wake();
      }, { passive: true });
      area.addEventListener("pointerleave", () => { aim = [...rest]; wake(); });
    }
  });
})();
