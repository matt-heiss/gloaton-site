// Motion and small behaviours for the home page. Plain JavaScript, no libraries, nothing fetched.
// With Reduce Motion on it only keeps the header's current section in step; nothing moves. The pause button stops everything that moves on its own.
(() => {
  const root = document.documentElement;
  const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  if (motion) root.classList.add("motion");

  // Pause: one switch for the hero watch, the floating devices and the marquee (WCAG 2.2.2).
  let paused = false;
  try { paused = localStorage.getItem("hs-motion") === "paused"; } catch {}
  const setPaused = (value) => {
    paused = value;
    root.classList.toggle("paused", value);
    $$("[data-motion-toggle]").forEach((b) => b.setAttribute("aria-pressed", String(value)));
    try { value ? localStorage.setItem("hs-motion", "paused") : localStorage.removeItem("hs-motion"); } catch {}
  };
  setPaused(paused);
  $$("[data-motion-toggle]").forEach((b) => b.addEventListener("click", () => setPaused(!paused)));

  // App Store campaign links, so App Store Connect (App Analytics › Acquisition › Campaigns) shows
  // which page, poster or post brought an install. Each link carries its own ct in the HTML.
  // ?src=<slug> on the page's address (a poster's QR code, a post) replaces it on every App Store
  // link on the page; only lowercase letters, digits and hyphens, up to 40. On a phone or tablet, a
  // link marked data-app-store (the header's Get the app) goes straight to the App Store, with its
  // own ct, instead of down to the download section and its QR code.
  {
    const param = new URLSearchParams(location.search).get("src");
    const src = param && /^[a-z0-9-]{1,40}$/.test(param) ? param : null;
    const store = (ct) => "https://apps.apple.com/app/apple-store/id6840206697?pt=129833012&ct=" + ct + "&mt=8";
    if (matchMedia("(pointer: coarse)").matches) $$("a[data-app-store]").forEach((a) => (a.href = store(a.dataset.appStore)));
    if (src) {
      $$('a[href^="https://apps.apple.com/"]').forEach((a) => {
        const url = new URL(a.href);
        url.searchParams.set("ct", src);
        a.href = url.href;
      });
    }
  }

  // Count a race time up from zero, like the race clock.
  const parse = (t) => t.split(":").reduce((s, n) => s * 60 + Number(n), 0);
  const format = (s) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60);
    return h + ":" + String(m).padStart(2, "0") + ":" + String(x).padStart(2, "0");
  };
  const countUp = (el) => {
    const end = parse(el.dataset.count), start = performance.now(), ms = 1800;
    const step = (now) => {
      const p = Math.min((now - start) / ms, 1), eased = 1 - Math.pow(2, -10 * p);
      el.textContent = format(p === 1 ? end : end * eased);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  // Reveals: [data-reveal] fades up, [data-in] just gets "in"; children of [data-stagger] follow one another.
  if (motion) {
    $$("[data-stagger]").forEach((group) => [...group.children].forEach((c, i) => c.style.setProperty("--d", i * 80 + "ms")));
    $$("[data-count]").forEach((el) => (el.textContent = format(0)));
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("in");
        io.unobserve(e.target);
        if (e.target.dataset.count) countUp(e.target);
      }
    }, { rootMargin: "0px 0px -10% 0px", threshold: 0.1 });
    $$("[data-reveal], [data-in], [data-count]").forEach((el) => io.observe(el));
  }

  // Hero: the watch steps through a race, and the light behind it takes the segment's colour.
  const stage = document.querySelector(".hero-stage");
  if (stage && motion) {
    const screens = $$(".screen[data-screens] img", stage);
    const tones = (stage.dataset.tones || "").split(",");
    let k = 0, onScreen = true;
    const show = (n) => {
      screens.forEach((im, j) => im.classList.toggle("on", j === n));
      if (tones[n]) stage.style.setProperty("--tone", tones[n]);
    };
    show(0);
    new IntersectionObserver(([e]) => (onScreen = e.isIntersecting)).observe(stage);
    setInterval(() => {
      if (paused || !onScreen || document.hidden) return;
      k = (k + 1) % screens.length;
      show(k);
    }, 2800);

    // Tilt toward the pointer; the watch, nearer, moves more than the phone.
    if (fine) {
      const hero = stage.closest(".hero");
      let raf = 0, px = 0, py = 0;
      hero.addEventListener("pointermove", (ev) => {
        const r = stage.getBoundingClientRect();
        px = Math.max(-1, Math.min(1, (ev.clientX - r.left - r.width / 2) / r.width));
        py = Math.max(-1, Math.min(1, (ev.clientY - r.top - r.height / 2) / r.height));
        raf ||= requestAnimationFrame(() => {
          raf = 0;
          stage.style.setProperty("--px", px.toFixed(3));
          stage.style.setProperty("--py", py.toFixed(3));
        });
      });
      hero.addEventListener("pointerleave", () => {
        stage.style.setProperty("--px", "0");
        stage.style.setProperty("--py", "0");
      });
    }
  }

  // The marquee drifts, speeds up with the scroll, and turns round when you scroll back up.
  const marquee = document.querySelector("[data-marquee]");
  if (marquee && motion) {
    const track = marquee.querySelector(".marquee-track"), set = track.firstElementChild;
    let width = set.offsetWidth, x = 0, dir = -1, boost = 0, lastY = scrollY, last = 0, running = false;
    new ResizeObserver(() => (width = set.offsetWidth)).observe(set);
    addEventListener("scroll", () => {
      const dy = scrollY - lastY;
      lastY = scrollY;
      if (dy) dir = dy > 0 ? -1 : 1;
      boost = Math.min(boost + Math.abs(dy) * 8, 1200);
    }, { passive: true });
    const frame = (t) => {
      if (!running) return;
      const dt = last ? Math.min(t - last, 64) / 1000 : 0;
      last = t;
      if (!paused) {
        x += dir * (36 + boost) * dt;
        if (x <= -width) x += width;
        if (x > 0) x -= width;
        track.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
      }
      boost *= Math.pow(0.03, dt);
      requestAnimationFrame(frame);
    };
    new IntersectionObserver(([e]) => {
      running = e.isIntersecting;
      last = 0;
      if (running) requestAnimationFrame(frame);
    }).observe(marquee);
  }

  // Spotlight cards follow the pointer.
  if (fine) {
    document.addEventListener("pointermove", (ev) => {
      const card = ev.target.closest && ev.target.closest(".spot");
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", ev.clientX - r.left + "px");
      card.style.setProperty("--my", ev.clientY - r.top + "px");
    }, { passive: true });
  }

  // Magnetic buttons lean toward the pointer.
  if (fine && motion) {
    $$("[data-magnetic]").forEach((el) => {
      el.addEventListener("pointermove", (ev) => {
        const r = el.getBoundingClientRect();
        el.style.translate = `${((ev.clientX - r.left - r.width / 2) * 0.2).toFixed(1)}px ${((ev.clientY - r.top - r.height / 2) * 0.3).toFixed(1)}px`;
      });
      el.addEventListener("pointerleave", () => (el.style.translate = ""));
    });
  }

  // The header marks the section you're reading. Plan stays marked through Review.
  const links = $$('.nav-links a[href^="#"]');
  if (links.length) {
    const targets = links.map((a) => [a, [a.getAttribute("href").slice(1), ...(a.dataset.also || "").split(" ")]
      .map((id) => id && document.getElementById(id)).filter(Boolean)]);
    let raf = 0;
    const spy = () => {
      raf = 0;
      const line = innerHeight * 0.4;
      for (const [a, els] of targets) {
        const on = els.some((el) => { const r = el.getBoundingClientRect(); return r.top <= line && r.bottom > line; });
        on ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current");
      }
    };
    addEventListener("scroll", () => (raf ||= requestAnimationFrame(spy)), { passive: true });
    spy();
  }
})();
