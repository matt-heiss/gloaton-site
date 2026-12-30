// "On your wrist": a working Gloaton race on the watch. The screens are drawn here, in the
// app's layout, from a small race model. It opens where the app does, on six equal choices, and
// Race opens the plan. Press to start and for every transition, turn the crown for Splits and
// Totals, undo a press. Race time runs fast, so each segment's target comes up in
// a few seconds; once you're past it, time slows so you can catch up. Behind the watch is a disc of
// dots, one for each moment of the race: white and greys while it's a plan, in colour once it's
// raced. Nothing leaves the page.
(() => {
  const section = document.querySelector(".demo");
  if (!section) return;
  const root = document.documentElement;
  const screen = section.querySelector(".screen");
  const strip = section.querySelector(".demo-strip");
  const STATIONS = ["SkiErg", "Sled Push", "Sled Pull", "Burpee Broad Jumps", "Row", "Farmers Carry", "Sandbag Lunges", "Wall Balls"];
  const GOAL = 5100; // 1:25:00
  const REAL = { r: 5, s: 4.5, x: 2.5 }; // seconds on screen until each kind of segment hits its target
  const FORM = [1.0, 1.02, 1.07, 0.99, 1.05, 0.95, 1.01, 1.03]; // how each run goes against the plan's pace
  const BASE_HR = { r: 166, s: 173, x: 158 };

  // The race: 31 segments read from the strip, scaled so the plan comes to the goal.
  const raw = [...strip.children].map((b) => ({ b, kind: b.classList[0], w: Number(b.style.getPropertyValue("--t")) }));
  const scale = GOAL / raw.reduce((s, x) => s + x.w, 0);
  let runs = 0, stations = 0, roxes = 0;
  const SEGS = raw.map((x, k) => {
    const seg = { ...x, t: Math.round(x.w * scale) };
    if (x.kind === "r") { seg.runNo = ++runs; seg.name = `Run ${runs}`; seg.label = `RUN ${runs}/8`; }
    else if (x.kind === "s") { seg.name = STATIONS[stations++]; seg.label = seg.name.toUpperCase(); }
    else {
      const into = raw[k - 1].kind === "r";
      roxes++;
      seg.name = into ? "Roxzone" : "Roxzone Out";
      seg.row = `Roxzone ${roxes}`;
      seg.label = into ? "ROXZONE IN" : "ROXZONE OUT";
    }
    return seg;
  });
  SEGS[SEGS.length - 1].t += GOAL - SEGS.reduce((s, x) => s + x.t, 0);
  const planAt = [0];
  SEGS.forEach((s) => planAt.push(planAt[planAt.length - 1] + s.t));

  // What Gloaton calls a part outside the watch: lowercase, but names keep their capitals.
  const say = (seg) => /^(SkiErg|Roxzone)/.test(seg.name) ? seg.name.replace(" Out", "") : seg.name.toLowerCase();

  // Formatting, like the watch.
  const pad = (n) => String(Math.floor(n)).padStart(2, "0");
  const clockTime = (s) => { s = Math.max(0, Math.floor(s)); return s >= 3600 ? `${Math.floor(s / 3600)}:${pad((s % 3600) / 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`; };
  const paceText = (s) => `${Math.floor(s / 60)}'${pad(s % 60)}"`;
  const signed = (d) => (Math.abs(d) < 1 ? "±0:00" : (d > 0 ? "+" : "−") + clockTime(Math.abs(d)));
  const timeOfDay = () => { const n = new Date(); return `${n.getHours() % 12 || 12}:${pad(n.getMinutes())}`; };

  // The watch screens.
  const mini = SEGS.map((s) => `<i class="${s.kind}" style="--t:${s.w}"></i>`).join("");
  const ui = document.createElement("div");
  ui.className = "wui";
  ui.setAttribute("aria-hidden", "true");
  ui.innerHTML = `
    <div class="wv wv-home on">
      <div class="w-top"><span class="w-clock"></span><span class="w-info"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.6" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="10" cy="6.2" r="1.3" fill="currentColor"/><path d="M8.4 9.2h1.9v5M8.1 14.3h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span></div>
      <div class="ws-title">Gloaton</div>
      <div class="wh-tiles">
        <span class="wh-tile"><svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="15.4" cy="3.9" r="2.7" fill="currentColor" stroke="none"/><path d="M14.6 9.2 13 16.4M13 16.4l5.2-1.6-.6 5.4M13 16.4l-1 5-3 4.6"/><path d="m14.6 9.6-5.2 1.2-1 4M15 9.8l3.2 2.6 3.6-2.2" stroke-width="2.3"/></svg>Run + HIIT</span>
        <span class="wh-tile wh-long"><svg viewBox="0 0 28 28" aria-hidden="true"><g fill="currentColor" stroke="none"><rect x="-1.6" y="9.4" width="2.9" height="9.2" rx="1.4"/><rect x="2.7" y="5.6" width="5.4" height="16.8" rx="2.3"/><rect x="9.6" y="11.8" width="8.8" height="4.4" rx="0.8"/><rect x="19.9" y="5.6" width="5.4" height="16.8" rx="2.3"/><rect x="26.7" y="9.4" width="2.9" height="9.2" rx="1.4"/></g></svg>Lift Weights</span>
        <span class="wh-tile"><svg viewBox="0 0 28 28" aria-hidden="true"><g fill="currentColor" stroke="none"><circle cx="3.6" cy="6" r="2"/><circle cx="3.6" cy="14" r="2"/><circle cx="3.6" cy="22" r="2"/></g><path d="M9.6 6h15.6M9.6 14h15.6M9.6 22h15.6"/></svg>Sessions</span>
        <span class="wh-tile"><svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="16" r="10.2"/><path d="M14 16V10.4M14 5.6V2.4M10.8 2.2h6.4M21.6 8.2l1.8-1.8"/></svg>Tests</span>
        <button class="wh-tile" type="button" tabindex="-1" data-act="race"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M5 3v22.6"/><path d="M5 4.4c3.4-1.8 6.4-1.2 9.2 0s5.8 1.8 9.2 0v12c-3.4 1.8-6.4 1.2-9.2 0s-5.8-1.8-9.2 0z" fill="currentColor"/><path d="M9.6 6.7h4.2v3.4H9.6zM18 8h4v3.4h-4zM13.8 10.6H18V14h-4.2zM6 10.2h3.6v3.2H6z" fill="#2b2b2b" stroke="none"/></svg>Race</button>
        <span class="wh-tile"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M4.4 10.4a10.4 10.4 0 1 1-.8 4M3 5.4l1.2 5.4 5.4-1M14 8.4V14l3.8 2.8"/></svg>History</span>
      </div>
    </div>
    <div class="wv wv-start">
      <div class="w-top"><button class="w-info w-back" type="button" tabindex="-1" data-act="home"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.4 3.8 6.2 10l6.2 6.2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button><span class="w-clock"></span></div>
      <div class="ws-title">Race</div>
      <div class="ws-card">
        <div class="ws-plan">SINGLES · OPEN MEN <svg class="w-chev" viewBox="0 0 8 14" aria-hidden="true"><path d="M1.2 1.2 6.8 7l-5.6 5.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
        <div class="ws-goal"><small>GOAL</small><b>1:25:00</b></div>
        <div class="w-strip">${mini}</div>
        <div class="ws-meta">32 presses</div>
      </div>
      <button class="ws-start" type="button" tabindex="-1" data-act="press">start</button>
      <div class="ws-hint">The Action button starts too</div>
    </div>
    <div class="wv wv-live">
      <div class="w-top"><span class="w-phase"><i></i><span data-f="phase"></span></span><span class="w-clock"></span></div>
      <div class="wl-time" data-f="seg">0:00</div>
      <div class="wl-mid wl-run"><b data-f="pace">--'--"</b><small>/KM</small></div>
      <div class="wl-mid wl-rox"><small>NEXT →</small><b data-f="next"></b></div>
      <div class="wl-mid wl-station"><div><b data-f="left"></b><small data-f="leftWord">LEFT</small></div><div class="wl-bar"><i data-f="bar"></i></div></div>
      <div class="wl-nudge"><b data-f="nudgeTitle"></b><span data-f="nudgeText"></span></div>
      <div class="wl-delta" data-f="delta"></div>
      <div class="w-strip">${mini}</div>
      <button class="wl-next" type="button" tabindex="-1" data-act="next"><span data-f="nextBtn"></span><svg class="w-chev" viewBox="0 0 8 14" aria-hidden="true"><path d="M1.2 1.2 6.8 7l-5.6 5.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <div class="w-dots"><i class="on"></i><i></i><i></i><i></i></div>
    </div>
    <div class="wv wv-splits">
      <div class="w-top"><span class="w-phase"><i></i>SPLITS</span><span class="w-clock"></span></div>
      <div class="wsp-rows" data-f="rows"></div>
      <div class="w-dots"><i></i><i class="on"></i><i></i><i></i></div>
    </div>
    <div class="wv wv-totals">
      <div class="w-top"><span class="w-phase"><i></i><span data-f="totalsTitle">TOTALS</span></span><span class="w-clock"></span></div>
      <div class="wt-time" data-f="race">0:00</div>
      <div class="w-strip">${mini}</div>
      <dl class="wt-grid">
        <div class="wt-est"><dt data-f="estLabel">EST FINISH</dt><dd data-f="est"></dd></div>
        <div><dt>RUNS</dt><dd data-f="runs"></dd></div>
        <div><dt>STATIONS</dt><dd data-f="stations"></dd></div>
        <div><dt>ROXZONE</dt><dd data-f="roxzone"></dd></div>
        <div><dt>AVG RUN /KM</dt><dd data-f="avg"></dd></div>
        <div><dt>CURRENT PACE</dt><dd data-f="cur"></dd></div>
        <div><dt>HEART RATE</dt><dd data-f="hr"></dd></div>
      </dl>
      <div class="w-dots"><i></i><i></i><i class="on"></i><i></i></div>
    </div>`;
  screen.append(ui);
  section.classList.add("is-live");

  const f = {};
  ui.querySelectorAll("[data-f]").forEach((el) => (f[el.dataset.f] = el));
  const views = { home: ui.querySelector(".wv-home"), start: ui.querySelector(".wv-start"), live: ui.querySelector(".wv-live"), splits: ui.querySelector(".wv-splits"), totals: ui.querySelector(".wv-totals") };
  const miniStrips = [...ui.querySelectorAll(".w-strip")].map((s) => [...s.children]);
  const clocks = [...ui.querySelectorAll(".w-clock")];
  const set = (el, text) => { if (el._v !== text) { el._v = text; el.textContent = text; } };

  // Outside the watch.
  const pressLabel = section.querySelector("[data-press-label]");
  const status = section.querySelector("[data-status]");
  const undoBtn = section.querySelector("[data-undo]");
  const restartBtn = section.querySelector("[data-restart]");
  const action = section.querySelector(".action-btn"), crown = section.querySelector(".crown");
  const bigBlocks = [...strip.children];

  // The disc of dots, on the mark's rising grid, read along its rows from the top.
  const lights = section.querySelector("[data-lights]"), ctx = lights.getContext("2d"), css = getComputedStyle(root);
  const shade = (names) => Object.fromEntries(Object.entries(names).map(([k, v]) => [k, css.getPropertyValue(v).trim()]));
  const PLAN = shade({ r: "--plan-run", s: "--plan-station", x: "--plan-roxzone" }), RACED = shade({ r: "--run", s: "--station", x: "--rox" }), OFF = css.getPropertyValue("--race-off").trim();
  const LAMPS = [], STEP = 0.066;
  for (let j = -18; j <= 18; j++) for (let k = -16; k <= 16; k++) {
    const u = (k + (j % 2 ? 0.5 : 0)) * STEP, v = j * STEP * 0.88;
    if (Math.hypot(u, v) <= 0.975) LAMPS.push([u * 0.8988 + v * 0.4384, v * 0.8988 - u * 0.4384]);
  }
  let lampSize = 0, lampKey = "";
  const paintLights = (force) => {
    // Where the race has got to, in the plan's own time, so a slow part doesn't light the next one early.
    let at = -1;
    if (phase === "finished") at = GOAL;
    else if (phase === "racing") at = planAt[i] + Math.min(SEGS[i].t, elapsed());
    const lit = at < 0 ? -1 : Math.floor((at / GOAL) * LAMPS.length);
    if (!lampSize || (!force && lampKey === String(lit))) return;
    lampKey = String(lit);
    ctx.clearRect(0, 0, lampSize, lampSize);
    const r = STEP * 0.36 * (lampSize / 2);
    let k = 0;
    LAMPS.forEach(([x, y], n) => {
      while (k < SEGS.length - 1 && planAt[k + 1] <= (n / LAMPS.length) * GOAL) k++;
      ctx.fillStyle = lit < 0 ? PLAN[SEGS[k].kind] : n < lit ? RACED[SEGS[k].kind] : OFF;
      ctx.beginPath();
      ctx.arc((1 + x) * (lampSize / 2), (1 + y) * (lampSize / 2), r, 0, 6.2832);
      ctx.fill();
    });
  };
  new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width * Math.min(2, devicePixelRatio || 1));
    if (!w || w === lampSize) return;
    lampSize = lights.width = lights.height = w;
    paintLights(true);
  }).observe(lights);

  // State.
  // `ready` is which screen shows before the race: "home", or "start" once Race is tapped.
  let ready = "home", phase = "ready", i = 0, T = 0, presses = [], view = "live", nudge = null, nudged = new Set();
  let hr = 150, hrSum = 0, hrN = 0, hrMax = 0, finalT = 0, onScreen = false, last = 0;

  const elapsed = () => T - presses[i];
  const deltaNow = () => {
    if (phase === "finished") return finalT - GOAL;
    const seg = SEGS[i];
    return presses[i] - planAt[i] + Math.max(0, elapsed() - seg.t);
  };
  const runPace = (seg) => Math.round(seg.t * FORM[seg.runNo - 1] * (1 + 0.008 * Math.sin(T / 23)));
  const deltaHTML = (d) => Math.abs(d) < 1 ? '<span class="dw">ON GOAL</span>'
    : `<span class="da">${d > 0 ? "▼" : "▲"}</span><span class="dw">${d > 0 ? "BEHIND" : "AHEAD"}</span><b>${clockTime(Math.abs(d))}</b>`;
  const lit = (name) => {
    const c = section.querySelector(`[data-callout="${name}"]`);
    if (!c) return;
    c.classList.remove("lit");
    void c.offsetWidth;
    c.classList.add("lit");
    clearTimeout(c._t);
    c._t = setTimeout(() => c.classList.remove("lit"), 1400);
  };
  const showView = (name) => Object.entries(views).forEach(([k, el]) => el.classList.toggle("on", k === name));

  // Paint the parts that change on a press: strips, splits, labels outside the watch.
  const paintPress = () => {
    const done = phase === "finished" ? SEGS.length : phase === "racing" ? i : -1;
    const paint = (blocks) => blocks.forEach((b, k) => {
      b.classList.toggle("done", k < done);
      b.classList.toggle("now", phase === "racing" && k === i);
    });
    miniStrips.forEach(paint);
    paint(bigBlocks);
    section.classList.toggle("started", phase !== "ready");
    section.classList.toggle("finished", phase === "finished");
    undoBtn.disabled = phase === "ready";
    restartBtn.hidden = phase === "ready";
    if (phase === "ready") {
      pressLabel.textContent = "start the race";
      status.innerHTML = "ready. press <b>0</b> of 32";
    } else if (phase === "finished") {
      pressLabel.textContent = "race again";
      const d = finalT - GOAL;
      status.innerHTML = `<b>${clockTime(finalT)}</b>, ${Math.abs(d) < 1 ? "on target" : `${d > 0 ? "behind" : "ahead"} by ${clockTime(Math.abs(d))}`}. tell everyone.`;
    } else {
      const seg = SEGS[i], next = SEGS[i + 1];
      pressLabel.textContent = next ? `next: ${say(next)}` : "press to finish";
      status.innerHTML = `${say(seg)}. press <b>${i + 1}</b> of 32`;
      views.live.dataset.kind = seg.kind;
      views.live.dataset.next = next ? next.kind : "f";
      set(f.phase, seg.label);
      // In the Roxzone the next segment's name is already on screen, so the button only says Next.
      set(f.nextBtn, !next ? "Finish" : seg.kind === "x" ? "Next" : `Next · ${next.name}`);
      if (seg.kind === "x") {
        set(f.next, next.kind === "r" ? `RUN ${next.runNo}` : next.name.toUpperCase());
        f.next.style.setProperty("--len", String(f.next.textContent.length));
      }
    }
    // Splits, newest first.
    const rows = [];
    for (let k = Math.min(done, SEGS.length) - 1; k >= 0 && rows.length < 5; k--) {
      const s = SEGS[k], took = presses[k + 1] - presses[k];
      const d = took - s.t, cls = Math.abs(d) < 1 ? "" : d > 0 ? "bad" : "good";
      rows.push(`<div class="wsp-row ${s.kind}"><i></i><span>${s.row || s.name}</span><b>${clockTime(took)}</b><em class="${cls}">${signed(d)}</em></div>`);
    }
    f.rows.innerHTML = rows.length ? rows.join("") : '<p class="wsp-empty">Splits appear here as you race.</p>';
  };

  // Paint the parts that tick.
  const paintTick = () => {
    const tod = timeOfDay();
    clocks.forEach((c) => set(c, tod));
    paintLights();
    if (phase === "ready") return;
    const d = deltaNow();
    if (phase === "racing") {
      const seg = SEGS[i], el = elapsed();
      set(f.seg, clockTime(el));
      if (seg.kind === "r") set(f.pace, paceText(runPace(seg)));
      if (seg.kind === "s") {
        const left = seg.t - el;
        set(f.left, clockTime(Math.abs(left)));
        set(f.leftWord, left >= 0 ? "LEFT" : "OVER");
        views.live.classList.toggle("over", left < 0);
        f.bar.style.width = Math.min(100, (el / seg.t) * 100) + "%";
      }
      const html = deltaHTML(d);
      if (f.delta._v !== html) { f.delta._v = html; f.delta.innerHTML = html; }
      f.delta.dataset.state = Math.abs(d) < 1 ? "on" : d > 0 ? "behind" : "ahead";
      // A pacing nudge partway through a run that's off the plan's pace.
      if (seg.kind === "r" && !nudged.has(i) && el > seg.t * 0.4 && Math.abs(FORM[seg.runNo - 1] - 1) > 0.035) {
        nudged.add(i);
        const slow = FORM[seg.runNo - 1] > 1;
        nudge = { until: performance.now() + 2600 };
        set(f.nudgeTitle, slow ? "SPEED UP" : "EASE OFF");
        set(f.nudgeText, `${paceText(runPace(seg))} /km · aim ${paceText(seg.t)}`);
        views.live.dataset.nudge = slow ? "slow" : "fast";
        lit("nudge");
      }
      if (nudge && performance.now() > nudge.until) { nudge = null; delete views.live.dataset.nudge; }
    }
    // Totals.
    const raceT = phase === "finished" ? finalT : T;
    set(f.race, clockTime(raceT));
    set(f.totalsTitle, phase === "finished" ? "finished" : `TOTALS · ${i + 1}/31`);
    set(f.estLabel, phase === "finished" ? "VS GOAL" : "EST FINISH");
    set(f.est, phase === "finished" ? signed(d) : clockTime(GOAL + d));
    let byKind = { r: 0, s: 0, x: 0 }, runDist = 0;
    const upTo = phase === "finished" ? SEGS.length : i;
    for (let k = 0; k < upTo; k++) {
      byKind[SEGS[k].kind] += presses[k + 1] - presses[k];
      if (SEGS[k].kind === "r") runDist += 1;
    }
    if (phase === "racing") {
      const seg = SEGS[i];
      byKind[seg.kind] += elapsed();
      if (seg.kind === "r") runDist += Math.min(1, elapsed() / runPace(seg));
    }
    set(f.runs, clockTime(byKind.r));
    set(f.stations, clockTime(byKind.s));
    set(f.roxzone, clockTime(byKind.x));
    set(f.avg, runDist > 0.05 ? paceText(Math.round(byKind.r / runDist)) : "–");
    set(f.cur, phase === "racing" && SEGS[i].kind === "r" ? paceText(runPace(SEGS[i])) : "–");
    set(f.hr, phase === "finished" ? `${Math.round(hrSum / Math.max(1, hrN))} avg` : String(Math.round(hr)));
  };

  const setView = (name) => {
    view = name;
    if (phase === "ready") showView(ready);
    else if (phase === "finished") showView(view === "splits" ? "splits" : "totals");
    else showView(view);
  };

  // Controls.
  const press = (from) => {
    if (phase === "finished") { restart(); return; }
    if (phase === "ready") {
      phase = "racing"; i = 0; T = 0; presses = [0]; nudged = new Set(); hrSum = hrN = hrMax = 0;
    } else {
      presses.push(T);
      i++;
      nudge = null;
      delete views.live.dataset.nudge;
      if (i >= SEGS.length) { phase = "finished"; finalT = T; i = SEGS.length - 1; }
    }
    action.classList.add("pressed");
    setTimeout(() => action.classList.remove("pressed"), 140);
    if (navigator.vibrate) navigator.vibrate(12);
    lit(from === "tap" ? "tap" : "action");
    view = phase === "finished" ? "totals" : "live";
    paintPress();
    paintTick();
    setView(view);
  };
  const undo = () => {
    if (phase === "ready") return;
    lit("undo");
    if (phase === "finished") { phase = "racing"; T = finalT; i = SEGS.length - 1; presses.pop(); }
    else if (i === 0) { restart(); return; }
    else { presses.pop(); i--; }
    nudge = null;
    delete views.live.dataset.nudge;
    view = "live";
    paintPress(); paintTick(); setView(view);
  };
  const restart = () => {
    ready = "home"; phase = "ready"; i = 0; T = 0; presses = []; view = "live"; nudge = null;
    delete views.live.dataset.nudge;
    paintPress(); paintTick(); setView(view);
  };
  const turn = () => {
    lit("crown");
    crown.classList.remove("turned");
    void crown.offsetWidth;
    crown.classList.add("turned");
    if (phase === "ready") return;
    const order = phase === "finished" ? ["totals", "splits"] : ["live", "splits", "totals"];
    setView(order[(order.indexOf(view) + 1) % order.length]);
  };

  section.querySelectorAll("[data-press]").forEach((b) => b.addEventListener("click", () => press()));
  section.querySelectorAll("[data-crown]").forEach((b) => b.addEventListener("click", turn));
  undoBtn.addEventListener("click", undo);
  restartBtn.addEventListener("click", restart);
  ui.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "race" || act === "home") { ready = act === "race" ? "start" : "home"; setView(view); }
    else if (act) press(act === "next" ? "tap" : undefined);
    else if (e.target.closest(".wh-tile")) {
      // Only Race is open here, so another choice points to it.
      const race = views.home.querySelector("[data-act]");
      race.classList.add("here");
      setTimeout(() => race.classList.remove("here"), 700);
    }
  });
  // Double Tap moves a race on. It doesn't start one.
  screen.addEventListener("dblclick", (e) => { if (phase !== "ready" && !e.target.closest("[data-act]")) press("tap"); });
  section.querySelector(".hot-crown").addEventListener("wheel", (e) => { e.preventDefault(); turn(); }, { passive: false });

  // The clock: time moves only while the race is running, on screen, and not paused.
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; last = 0; }).observe(section);
  const frame = (t) => {
    const dt = last ? Math.min(t - last, 100) / 1000 : 0;
    last = t;
    if (onScreen && phase === "racing" && !document.hidden && !root.classList.contains("paused")) {
      const seg = SEGS[i];
      T += dt * (elapsed() < seg.t ? seg.t / REAL[seg.kind] : 3);
      hr += ((BASE_HR[seg.kind] + 4 * Math.sin(T / 31)) - hr) * Math.min(1, dt * 0.8);
      hrSum += hr; hrN++; hrMax = Math.max(hrMax, hr);
    }
    if (onScreen) paintTick();
    requestAnimationFrame(frame);
  };
  paintPress();
  paintTick();
  setView("live");
  requestAnimationFrame(frame);
})();
