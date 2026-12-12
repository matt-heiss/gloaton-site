// Motion and small behaviours for the home page. Plain JavaScript, no libraries, nothing fetched.
// With Reduce Motion on it only keeps the header's current section in step; nothing moves. The pause button stops everything that moves on its own.
(() => {
  const root = document.documentElement;
  const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  if (motion) root.classList.add("motion");

  // Pause: one switch for the hero's floating phones and the marquee (WCAG 2.2.2).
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

  // Reveals: [data-reveal] fades up, [data-in] just gets "in"; children of [data-stagger] follow one another.
  if (motion) {
    $$("[data-stagger]").forEach((group) => [...group.children].forEach((c, i) => c.style.setProperty("--d", i * 80 + "ms")));
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("in");
        io.unobserve(e.target);
      }
    }, { rootMargin: "0px 0px -10% 0px", threshold: 0.1 });
    $$("[data-reveal], [data-in]").forEach((el) => io.observe(el));
  }

  // Hero: the phones tilt toward the pointer; the front one moves more than the one behind.
  const stage = document.querySelector(".hero-stage");
  if (stage && motion && fine) {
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

  // The header marks the section you're reading. A link's data-also names the section after it that it also stands for.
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
