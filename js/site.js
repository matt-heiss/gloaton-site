// Small behaviours for every page here and on go.gloaton.com (keep the two copies the same). Plain
// JavaScript, no libraries, nothing fetched. Things arrive once and then stay still; with Reduce
// Motion on, they're simply there.
(() => {
  const root = document.documentElement;
  const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  if (motion) root.classList.add("motion");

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

  // Arrivals: these get "in" once, when they come into view. [data-lights-on] also numbers its items.
  if (motion) {
    $$("[data-lights-on]").forEach((group) => [...group.children].forEach((c, i) => c.style.setProperty("--i", i)));
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("in");
        io.unobserve(e.target);
      }
    }, { rootMargin: "0px 0px -12% 0px", threshold: 0.12 });
    $$("[data-reveal], [data-lights-on], [data-dots]").forEach((el) => io.observe(el));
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
