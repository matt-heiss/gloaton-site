// The HybridSplits admin dashboard (gloaton.com/admin). Plain JavaScript, no libraries.
//
// Signing in is Supabase Auth's email code, which never makes new accounts here. Everything else
// calls the admin_* database functions, and those refuse anyone who isn't in private.admins, so the
// page holds nothing secret: KEY is the project's public publishable key, the same one the app uses.
"use strict";

const API = "https://cbicbhwrllnuhwlzewby.supabase.co";
const KEY = "sb_publishable_9LLwJLgtcdIBtIZDHXa-VQ_OivgzZRf";
const SESSION_KEY = "hs-admin-session";
const EMAIL_KEY = "hs-admin-email";
// "All" on the Growth tab starts here: the month the backend went live.
const FIRST_DAY = "2026-11-01";
const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERSION = /^[0-9]+(\.[0-9]+){0,2}$/;

// ── Small helpers ────────────────────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);

// Builds an element. Text always goes in as text, never as HTML.
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  setProps(el, props);
  append(el, kids);
  return el;
}
function s(tag, props, ...kids) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  setProps(el, props);
  append(el, kids);
  return el;
}
function setProps(el, props) {
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
}
function append(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
}
const debounce = (fn, ms) => {
  let timer;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
};

const numbers = new Intl.NumberFormat();
const compact = new Intl.NumberFormat(undefined, { notation: "compact" });
const n = (v) => (v == null ? "—" : numbers.format(v));
const plural = (count, one, many) => `${n(count)} ${count === 1 ? one : many}`;
const pct = (part, whole) => (whole ? `${Math.round((100 * part) / whole)}%` : "—");

// Dates without a time are local calendar days ("2026-11-24" is the 24th wherever you are).
const parseDay = (iso) => { const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const isoDay = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const addDays = (date, days) => { const d = new Date(date); d.setDate(d.getDate() + days); return d; };
const fmt = (options) => new Intl.DateTimeFormat(undefined, options);
const dayShort = fmt({ month: "short", day: "numeric" });
const dayYear = fmt({ month: "short", day: "numeric", year: "numeric" });
const dayLong = fmt({ weekday: "short", month: "short", day: "numeric", year: "numeric" });
const monthShort = fmt({ month: "short", year: "numeric" });
const monthLong = fmt({ month: "long", year: "numeric" });
const stamp = fmt({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
function ago(ts) {
  if (!ts) return "—";
  const secs = (Date.now() - new Date(ts).getTime()) / 1000;
  if (secs < 60) return "just now";
  for (const [unit, size] of [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]]) {
    if (secs >= size) return relative.format(-Math.floor(secs / size), unit);
  }
  return "just now";
}
function dayRange(from, to) {
  const a = parseDay(from);
  const b = parseDay(to || from);
  return a.getTime() === b.getTime() ? dayYear.format(a) : dayYear.formatRange(a, b);
}
function eventTime(ts, zone) {
  const options = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" };
  try { return fmt({ ...options, timeZone: zone || ZONE }).format(new Date(ts)); } catch { return fmt(options).format(new Date(ts)); }
}
const regionNames = (() => { try { return new Intl.DisplayNames(undefined, { type: "region" }); } catch { return null; } })();
const capital = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text);

let toastTimer;
function toast(text, bad) {
  const el = $("toast");
  el.textContent = text;
  el.className = bad ? "toast bad" : "toast";
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, bad ? 7000 : 3500);
}

// ── Talking to Supabase ──────────────────────────────────────────────────────────────────

class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}
const SIGNED_OUT = "signed_out";

let session = (() => { try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { return null; } })();
function saveSession(value) {
  session = value;
  if (value) localStorage.setItem(SESSION_KEY, JSON.stringify(value));
  else localStorage.removeItem(SESSION_KEY);
}

async function auth(path, body, jwt) {
  let res;
  try {
    res = await fetch(`${API}/auth/v1/${path}`, {
      method: "POST",
      headers: { apikey: KEY, "Content-Type": "application/json", ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
      body: JSON.stringify(body ?? {}),
    });
  } catch { throw new ApiError("offline", 0); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data.msg || data.error_description || data.message || data.error || `HTTP ${res.status}`,
                       res.status, data.error_code || data.code);
  }
  return data;
}

function keep(data) {
  saveSession({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    email: data.user?.email ?? session?.email ?? "",
  });
}

// A current access token, refreshed a minute before it runs out.
let refreshing = null;
async function accessToken(force) {
  if (!session) throw new ApiError(SIGNED_OUT, 401);
  if (!force && session.expires_at - 60 > Date.now() / 1000) return session.access_token;
  refreshing ??= auth("token?grant_type=refresh_token", { refresh_token: session.refresh_token })
    .then(keep)
    .catch((e) => {
      if (e.status >= 400 && e.status < 500) { saveSession(null); throw new ApiError(SIGNED_OUT, 401); }
      throw e;
    })
    .finally(() => { refreshing = null; });
  await refreshing;
  return session.access_token;
}

// The signed-in account's id, from the token.
function myId() {
  try {
    const part = session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), "="))).sub;
  } catch { return null; }
}

async function request(method, path, body, retried) {
  const jwt = await accessToken();
  let res;
  try {
    res = await fetch(`${API}/rest/v1/${path}`, {
      method,
      headers: { apikey: KEY, Authorization: `Bearer ${jwt}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw new ApiError("offline", 0); }
  if (res.status === 401 && !retried) {
    await accessToken(true);
    return request(method, path, body, true);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new ApiError(data?.message || `HTTP ${res.status}`, res.status, data?.code);
  return data;
}
const rpc = (fn, args) => request("POST", `rpc/${fn}`, args || {});
const series = (metric, bucket, from, to) =>
  rpc("admin_series", { metric, bucket, from_day: from, to_day: to, tz: ZONE });

const MESSAGES = {
  offline: "Couldn’t reach the server. Check the connection and try again.",
  not_admin: "This account isn’t an admin.",
  bad_audience: "Something under “Who” isn’t valid.",
  bad_kind: "Pick a kind.",
  message_needs_one_person: "A message goes to one person: pick them under “Who”.",
  bad_text: "The title needs 1–120 characters and the message 1–240.",
  bad_link: "The link isn’t a valid id.",
  duplicate: "You sent this same notification less than 2 minutes ago.",
  not_found: "That list doesn’t exist any more.",
  bad_range: "That range is too long.",
  [SIGNED_OUT]: "You’ve been signed out. Sign in again.",
};
function explain(e) {
  const message = e?.message || String(e);
  if (MESSAGES[message]) return MESSAGES[message];
  if (e?.code === "23505" && /push_lists/.test(message)) return "There’s already a list with that name.";
  return message;
}

// ── Signing in ───────────────────────────────────────────────────────────────────────────

function showGate(step, message) {
  $("app").hidden = true;
  $("gate").hidden = false;
  $("email-form").hidden = step !== "email";
  $("code-form").hidden = step !== "code";
  $("denied").hidden = step !== "denied";
  $("gate-msg").textContent = message || "";
  if (step === "email") {
    $("email").value ||= localStorage.getItem(EMAIL_KEY) || "";
    $("email").focus();
  }
  if (step === "code") $("code").focus();
}

$("email-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const email = $("email").value.trim().toLowerCase();
  const button = ev.submitter;
  if (button) button.disabled = true;
  try {
    await auth("otp", { email, create_user: false });
    localStorage.setItem(EMAIL_KEY, email);
    $("sent-to").textContent = email;
    $("code").value = "";
    showGate("code");
  } catch (e) {
    showGate("email", e.status === 429 ? "Too many codes asked for. Wait a minute and try again."
                    : e.message === "offline" ? MESSAGES.offline : "Couldn’t send a code to that email.");
  } finally {
    if (button) button.disabled = false;
  }
});

$("code-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const button = ev.submitter;
  if (button) button.disabled = true;
  try {
    keep(await auth("verify", { type: "email", email: $("sent-to").textContent, token: $("code").value.trim() }));
    await enter();
  } catch (e) {
    showGate("code", e.message === "offline" ? MESSAGES.offline : "That code didn’t work. Check it, or go back and ask for a new one.");
  } finally {
    if (button) button.disabled = false;
  }
});
$("code-back").addEventListener("click", () => showGate("email"));

for (const button of document.querySelectorAll("[data-sign-out]")) {
  button.addEventListener("click", async () => {
    const jwt = session?.access_token;
    saveSession(null);
    // Only this browser: the same account stays signed in on the phone.
    if (jwt) await auth("logout?scope=local", {}, jwt).catch(() => {});
    location.hash = "";
    location.reload();
  });
}

async function enter() {
  try {
    await rpc("admin_overview");
  } catch (e) {
    if (e.message === SIGNED_OUT) return showGate("email");
    if (e.message === "not_admin") {
      $("denied-who").textContent = session?.email || "This";
      return showGate("denied");
    }
    return showGate("email", explain(e));
  }
  $("gate").hidden = true;
  $("app").hidden = false;
  $("who").textContent = session.email;
  route();
}

// ── Tabs ─────────────────────────────────────────────────────────────────────────────────

const TABS = ["overview", "growth", "calendar", "breakdowns", "people", "send", "lists"];
const LOADERS = {};
const loaded = new Set();

function route() {
  if ($("app").hidden) return;
  const name = location.hash.slice(1);
  const tab = TABS.includes(name) ? name : "overview";
  for (const t of TABS) $(`tab-${t}`).hidden = t !== tab;
  for (const a of document.querySelectorAll(".tabs a")) {
    if (a.getAttribute("href") === `#${tab}`) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (!loaded.has(tab)) {
    loaded.add(tab);
    run(LOADERS[tab], () => loaded.delete(tab));
  }
}
window.addEventListener("hashchange", route);

function run(fn, onError) {
  return Promise.resolve().then(fn).catch((e) => {
    onError?.();
    if (e.message === SIGNED_OUT) return showGate("email", MESSAGES[SIGNED_OUT]);
    toast(explain(e), true);
  });
}

for (const button of document.querySelectorAll("[data-refresh]")) {
  button.addEventListener("click", () => {
    button.disabled = true;
    run(REFRESH[button.dataset.refresh]).finally(() => { button.disabled = false; });
  });
}

for (const button of document.querySelectorAll("dialog [data-close]")) {
  button.addEventListener("click", () => button.closest("dialog").close());
}

// A segmented control: calls onChange with the chosen button's data-v.
function segmented(el, value, onChange) {
  const set = (v) => { for (const b of el.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.v === v)); };
  set(value);
  el.addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b || b.disabled || b.getAttribute("aria-pressed") === "true") return;
    set(b.dataset.v);
    onChange(b.dataset.v);
  });
  return set;
}

function confirmDialog(title, text, okLabel, danger) {
  const dialog = $("confirm");
  const ok = $("confirm-ok");
  $("confirm-title").textContent = title;
  $("confirm-text").textContent = text;
  ok.textContent = okLabel;
  ok.className = danger ? "danger" : "primary";
  dialog.returnValue = "";
  return new Promise((resolve) => {
    const onOk = () => dialog.close("ok");
    const onClose = () => {
      ok.removeEventListener("click", onOk);
      dialog.removeEventListener("close", onClose);
      resolve(dialog.returnValue === "ok");
    };
    ok.addEventListener("click", onOk);
    dialog.addEventListener("close", onClose);
    dialog.showModal();
  });
}

function table(columns, rows, options = {}) {
  if (!rows.length) return h("p", { class: "empty", text: options.empty || "Nothing here yet." });
  return h("table", {},
    h("thead", {}, h("tr", {}, columns.map((c) => h("th", { class: c.num ? "num" : null, scope: "col", text: c.label })))),
    h("tbody", {}, rows.map((row) => {
      const tr = h("tr", { class: options.onRow ? "click" : null }, columns.map((c) => h("td", { class: c.num ? "num" : c.class }, c.cell(row))));
      if (options.onRow) tr.addEventListener("click", (ev) => { if (!ev.target.closest("input, button, a, select")) options.onRow(row, tr); });
      return tr;
    })));
}

// ── Charts ───────────────────────────────────────────────────────────────────────────────
// One series, bars or a line, drawn as SVG to the dataviz skill's specs: 2px line, 4px rounded
// bar ends on the baseline, at least 2px between bars, hairline grid, a tooltip on hover and on
// keyboard focus (arrow keys move it), and a table view with every value.

const watched = new WeakMap();
const resizer = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const item = watched.get(entry.target);
    const width = Math.floor(entry.contentRect.width);
    if (item && width > 0 && width !== item.width) { item.width = width; item.draw(width); }
  }
});

function periodLabel(date, bucket) {
  if (bucket === "month") return monthLong.format(date);
  if (bucket === "week") return `Week of ${dayYear.format(date)}`;
  return dayLong.format(date);
}
const axisLabel = (date, bucket) => (bucket === "month" ? monthShort.format(date) : dayShort.format(date));

function niceTicks(max) {
  if (!(max > 0)) return { ticks: [0, 1], top: 1 };
  const raw = max / 4;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * size).find((v) => v >= raw));
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let t = 0; t <= top + step / 2; t += step) ticks.push(t);
  return { ticks, top };
}

// points: [{date, value}] (value null = no data that period). mode: "bar" or "line".
function chart(box, { title, summary, note, points, bucket, mode, unit, height = 220 }) {
  for (const old of box.querySelectorAll(".plot")) resizer.unobserve(old);
  box.replaceChildren();
  const tableButton = h("button", { class: "ghost small", type: "button", "aria-pressed": "false", text: "Table" });
  const plot = h("div", { class: "plot" });
  const values = h("div", { class: "chart-table", hidden: true },
    table([{ label: bucket === "day" ? "Day" : capital(bucket), cell: (p) => periodLabel(p.date, bucket) },
           { label: capital(unit), num: true, cell: (p) => n(p.value) }], points.slice().reverse()));
  append(box, [
    h("div", { class: "chart-head" }, h("h2", { text: title }), h("span", { class: "chart-sum", text: summary || "" }),
      h("span", { class: "grow" }), tableButton),
    note ? h("p", { class: "chart-note", text: note }) : null,
    plot, values]);
  tableButton.addEventListener("click", () => {
    const show = values.hidden;
    values.hidden = !show;
    tableButton.setAttribute("aria-pressed", String(show));
  });
  watched.set(plot, { width: 0, draw: (width) => drawPlot(plot, width, { title, points, bucket, mode, unit, height }) });
  resizer.observe(plot);
}

function drawPlot(plot, W, { title, points, bucket, mode, unit, height }) {
  plot.replaceChildren();
  const H = height, top = 10, bottom = 24, right = 6;
  const count = points.length;
  const max = Math.max(0, ...points.map((p) => p.value ?? 0));
  const { ticks, top: yTop } = niceTicks(max);
  const left = Math.max(28, 10 + 7 * compact.format(yTop).length);
  const iw = Math.max(W - left - right, 10);
  const ih = H - top - bottom;
  const band = iw / Math.max(count, 1);
  const x = (i) => left + band * (i + 0.5);
  const y = (v) => top + ih - (v / yTop) * ih;

  const last = points.at(-1);
  const svg = s("svg", {
    viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", tabindex: "0",
    "aria-label": `${title}. ${count} ${bucket}s${last ? `; latest ${n(last.value)}` : ""}. Use the arrow keys to read each ${bucket}, or show the table.`,
  });
  const grid = s("g", { class: "grid" });
  for (const t of ticks) {
    grid.append(s("line", { x1: left, x2: W - right, y1: y(t), y2: y(t) }));
    svg.append(s("text", { x: left - 6, y: y(t) + 3.5, "text-anchor": "end", text: compact.format(t) }));
  }
  svg.prepend(grid);
  const labelEvery = Math.max(1, Math.ceil(count / Math.max(1, Math.floor(iw / 76))));
  for (let i = count - 1; i >= 0; i -= labelEvery) {
    svg.append(s("text", { x: x(i), y: H - 6, "text-anchor": "middle", text: axisLabel(points[i].date, bucket) }));
  }

  if (mode === "bar") {
    const gap = Math.min(Math.max(band * 0.25, 2), 14);
    const width = Math.max(band - gap, 1);
    points.forEach((p, i) => {
      if (!p.value) return;
      const x0 = x(i) - width / 2;
      const y0 = y(p.value);
      const height = top + ih - y0;
      const r = Math.min(4, width / 2, height);
      svg.append(s("path", {
        class: "bar", "data-i": i,
        d: `M${x0},${top + ih}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + width - r}Q${x0 + width},${y0} ${x0 + width},${y0 + r}V${top + ih}Z`,
      }));
    });
  } else {
    let d = "";
    let pen = false;
    points.forEach((p, i) => {
      if (p.value == null) { pen = false; return; }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
      pen = true;
    });
    svg.append(s("path", { class: "line", d }));
    // A lone point has no line to show it.
    points.forEach((p, i) => {
      const alone = p.value != null && points[i - 1]?.value == null && points[i + 1]?.value == null;
      if (alone) svg.append(s("circle", { class: "dot", cx: x(i), cy: y(p.value), r: 4 }));
    });
  }
  svg.append(s("line", { class: "baseline", x1: left, x2: W - right, y1: top + ih, y2: top + ih }));

  const cross = s("line", { class: "cross", y1: top, y2: top + ih, visibility: "hidden" });
  const dot = s("circle", { class: "dot", r: 4, visibility: "hidden" });
  if (mode === "line") svg.append(cross, dot);
  const tip = h("div", { class: "tip", hidden: true });
  plot.append(svg, tip);

  let current = -1;
  const hide = () => {
    current = -1;
    tip.hidden = true;
    cross.setAttribute("visibility", "hidden");
    dot.setAttribute("visibility", "hidden");
    svg.querySelector(".bar.on")?.classList.remove("on");
  };
  const show = (i) => {
    if (i < 0 || i >= count) return hide();
    current = i;
    const p = points[i];
    svg.querySelector(".bar.on")?.classList.remove("on");
    svg.querySelector(`.bar[data-i="${i}"]`)?.classList.add("on");
    if (mode === "line") {
      cross.setAttribute("x1", x(i));
      cross.setAttribute("x2", x(i));
      cross.setAttribute("visibility", "visible");
      if (p.value != null) {
        dot.setAttribute("cx", x(i));
        dot.setAttribute("cy", y(p.value));
        dot.setAttribute("visibility", "visible");
      } else dot.setAttribute("visibility", "hidden");
    }
    tip.replaceChildren(
      h("div", { class: "tip-value" }, h("span", { class: "tip-key" }), p.value == null ? "No data" : `${n(p.value)} ${unit}`),
      h("div", { class: "tip-label", text: periodLabel(p.date, bucket) }));
    tip.hidden = false;
    const tipWidth = tip.offsetWidth;
    const scale = svg.getBoundingClientRect().width / W || 1;
    let at = x(i) * scale + 12;
    if (at + tipWidth > plot.clientWidth) at = x(i) * scale - 12 - tipWidth;
    tip.style.left = `${Math.max(0, at)}px`;
    tip.style.top = "0px";
  };
  svg.addEventListener("pointermove", (ev) => {
    const box = svg.getBoundingClientRect();
    const px = ((ev.clientX - box.left) * W) / box.width;
    if (px < left || px > W - right) return hide();
    show(Math.min(count - 1, Math.floor((px - left) / band)));
  });
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("focus", () => show(current >= 0 ? current : count - 1));
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", (ev) => {
    const moves = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: count - 1 };
    if (ev.key in moves) { ev.preventDefault(); show(Math.max(0, Math.min(count - 1, moves[ev.key]))); }
    if (ev.key === "Escape") hide();
  });
}

const toPoints = (data) => data.points.map((p) => ({
  date: parseDay(p.period),
  value: p.value ?? (data.aggregate === "sum" ? 0 : null),
}));
const total = (points) => points.reduce((sum, p) => sum + (p.value || 0), 0);

// ── Overview ─────────────────────────────────────────────────────────────────────────────

LOADERS.overview = async () => {
  const today = new Date();
  const from = isoDay(addDays(today, -29));
  const to = isoDay(today);
  const [o, signups, workouts] = await Promise.all([
    rpc("admin_overview"), series("signups", "day", from, to), series("workouts", "day", from, to),
  ]);
  const tiles = [
    ["Accounts", o.accounts, `+${n(o.accounts_7d)} in the last 7 days`],
    ["Community profiles", o.profiles, `${pct(o.profiles, o.accounts)} of accounts`],
    ["Active accounts, 7 days", o.active_accounts_7d, `${n(o.active_accounts_30d)} in 30 days`],
    ["Active installs, 7 days", o.active_installs_7d, `${n(o.active_installs_30d)} in 30 days · ${n(o.installs)} ever`],
    ["Workouts", o.workouts, `+${n(o.workouts_7d)} in the last 7 days`],
    ["Races recorded, 7 days", o.races_recorded_7d, "Received from the watch"],
    ["Upcoming races", o.upcoming_races, plural(o.race_entries, "entry", "entries")],
    ["Upcoming events", o.upcoming_events, `${n(o.upcoming_rsvps)} going or maybe`],
    ["Connections", o.connections, "Accepted"],
    ["Push-ready accounts", o.push_accounts, `${n(o.announcement_optins)} want announcements`],
    ["Open reports", o.open_reports, "Waiting for moderation"],
    ["Sent, 30 days", o.broadcasts_30d, "Notifications from here, not tests"],
  ];
  $("tiles").replaceChildren(...tiles.map(([label, value, sub]) =>
    h("div", { class: "tile" }, h("span", { class: "tile-label", text: label }),
      h("span", { class: "tile-value", text: n(value) }), h("span", { class: "tile-sub", text: sub }))));
  $("overview-asof").textContent = `As of ${stamp.format(new Date(o.as_of))}`;
  for (const [box, data, title, unit] of [[$("mini-signups"), signups, "Sign-ups", "sign-ups"],
                                         [$("mini-workouts"), workouts, "Workouts", "workouts"]]) {
    const points = toPoints(data);
    chart(box, { title, summary: `${n(total(points))} in the last 30 days`, points, bucket: "day", mode: "bar", unit });
  }
};

// ── Growth ───────────────────────────────────────────────────────────────────────────────

const METRICS = [
  ["People", "signups", "Sign-ups", "sign-ups", "New accounts, by the day they were made."],
  ["People", "profiles", "Community profiles", "profiles", "Profiles set up in Community, by the day they were made."],
  ["People", "sign_ins", "Sign-ins", "sign-ins", "Each sign-in on a device. Sessions that ended are gone from the database, so older periods undercount."],
  ["People", "active_accounts", "Active accounts", "accounts", "Accounts that used the app that day, from the nightly snapshot, which starts the day this dashboard went live. Weeks and months show the daily average."],
  ["App", "app_opens", "App opens", "opens", "From the anonymous usage counts (iPhone app 1.1 and later)."],
  ["App", "active_installs", "Active installs", "installs", "Installs that sent usage counts in the period (1.1 and later). Never joined to accounts."],
  ["App", "workouts", "Workouts", "workouts", "Workouts synced to accounts, by the day they were done."],
  ["App", "races_recorded", "Races recorded", "races", "Races received from the watch (usage counts, 1.1 and later)."],
  ["App", "sessions_recorded", "Training sessions recorded", "sessions", "Training sessions received from the watch (usage counts, 1.1 and later)."],
  ["App", "tests_done", "Tests done", "tests", "Fitness tests finished (usage counts, 1.1 and later)."],
  ["Community", "events_created", "Events created", "events", "By the day they were made. For event dates, see Calendar."],
  ["Community", "rsvps", "RSVPs", "RSVPs", "Going or maybe, by the day of each person’s latest answer."],
  ["Community", "race_entries", "Race entries", "entries", "People adding a race they’re entered in."],
  ["Community", "connections", "Connections", "connections", "Accepted connections, by the day they were accepted."],
  ["Community", "posts", "Posts and replies", "posts", "Board posts and replies."],
  ["Community", "shares", "Shared races and bests", "shares", "Races and bests shared to Community."],
  ["Push", "push_accounts", "Push-ready accounts", "accounts", "Accounts with a device registered for notifications, from the nightly snapshot. Each period shows its last day."],
  ["Push", "announcement_optins", "Announcement opt-ins", "people", "People with News & Announcements on, from the nightly snapshot. Each period shows its last day."],
  ["Push", "pushes_sent", "Notifications sent", "notifications", "Every notification sent that day, Community and from here, from the nightly snapshot."],
].map(([group, id, name, unit, note]) => ({ group, id, name, unit, note }));

const growth = { metric: "signups", range: "90", bucket: "week", view: "period" };
let growthSeq = 0;
let setGrowthView = null;

LOADERS.growth = async () => {
  if (!setGrowthView) {
    const select = $("g-metric");
    for (const group of [...new Set(METRICS.map((m) => m.group))]) {
      select.append(h("optgroup", { label: group },
        METRICS.filter((m) => m.group === group).map((m) => h("option", { value: m.id, text: m.name }))));
    }
    select.value = growth.metric;
    select.addEventListener("change", () => { growth.metric = select.value; run(drawGrowth); });
    segmented($("g-range"), growth.range, (v) => { growth.range = v; run(drawGrowth); });
    segmented($("g-bucket"), growth.bucket, (v) => { growth.bucket = v; run(drawGrowth); });
    setGrowthView = segmented($("g-view"), growth.view, (v) => { growth.view = v; run(drawGrowth); });
  }
  await drawGrowth();
};

async function drawGrowth() {
  const seq = ++growthSeq;
  const metric = METRICS.find((m) => m.id === growth.metric);
  const today = new Date();
  const from = growth.range === "all" ? FIRST_DAY : isoDay(addDays(today, -(Number(growth.range) - 1)));
  const data = await series(metric.id, growth.bucket, from, isoDay(today));
  if (seq !== growthSeq) return;
  const sums = data.aggregate === "sum";
  const totalButton = $("g-view").querySelector('[data-v="total"]');
  totalButton.disabled = !sums;
  totalButton.title = sums ? "" : "Only for counts of things that happen";
  if (!sums && growth.view === "total") { growth.view = "period"; setGrowthView("period"); }
  const running = growth.view === "total";
  let points = toPoints(data);
  const inRange = total(points);
  if (running) {
    let sum = data.base;
    points = points.map((p) => ({ ...p, value: (sum += p.value) }));
  }
  const latest = [...points].reverse().find((p) => p.value != null)?.value;
  chart($("g-chart"), {
    title: running ? `${metric.name}, running total` : `${metric.name} by ${growth.bucket}`,
    summary: sums ? `${n(inRange)} in this range · ${n(data.base + inRange)} in all` : latest == null ? "No data yet" : `Latest ${n(latest)}`,
    note: metric.note,
    points,
    bucket: growth.bucket,
    mode: running || data.aggregate === "average" || data.aggregate === "last" ? "line" : "bar",
    unit: metric.unit,
    height: 320,
  });
}

// ── Calendar ─────────────────────────────────────────────────────────────────────────────

const calendarView = { range: "next180", bucket: "week" };
let calendarSeq = 0;
let calendarReady = false;

function calendarRange() {
  const today = new Date();
  const [direction, days] = [calendarView.range.slice(0, 4), Number(calendarView.range.slice(4))];
  return direction === "next" ? [today, addDays(today, days - 1)] : [addDays(today, -(days - 1)), today];
}

LOADERS.calendar = async () => {
  if (!calendarReady) {
    calendarReady = true;
    segmented($("c-range"), calendarView.range, (v) => { calendarView.range = v; run(LOADERS.calendar); });
    segmented($("c-bucket"), calendarView.bucket, (v) => { calendarView.bucket = v; run(LOADERS.calendar); });
  }
  const seq = ++calendarSeq;
  const [from, to] = calendarRange().map(isoDay);
  const [events, races, listing] = await Promise.all([
    series("event_dates", calendarView.bucket, from, to),
    series("race_dates", calendarView.bucket, from, to),
    rpc("admin_calendar", { from_day: from, to_day: to }),
  ]);
  if (seq !== calendarSeq) return;
  const eventPoints = toPoints(events);
  const racePoints = toPoints(races);
  chart($("c-events-chart"), {
    title: "Events by date", summary: plural(total(eventPoints), "event", "events"),
    note: "By the day each starts, in your time zone. Cancelled events aren’t counted.",
    points: eventPoints, bucket: calendarView.bucket, mode: "bar", unit: "events",
  });
  chart($("c-races-chart"), {
    title: "Races by date", summary: plural(total(racePoints), "race", "races"),
    note: "By each race’s first day.",
    points: racePoints, bucket: calendarView.bucket, mode: "bar", unit: "races",
  });

  $("c-races").replaceChildren(table([
    { label: "Date", cell: (r) => dayRange(r.starts_on, r.ends_on) },
    { label: "Race", cell: (r) => [r.name, r.venue ? h("span", { class: "sub", text: r.venue }) : null] },
    { label: "Place", cell: (r) => [r.place || "", r.country_code ? h("span", { class: "sub", text: r.country_code }) : null] },
    { label: "Entrants", num: true, cell: (r) => n(r.entrants) },
    { label: "Events", num: true, cell: (r) => n(r.events) },
    { label: "", cell: (r) => r.entrants ? h("button", { class: "ghost small", type: "button", text: "Notify entrants",
        onclick: () => composeFor({ kind: "update", race_id: r.id, race_label: r.name }) }) : null },
  ], listing.races, { empty: "No races in this range." }));

  $("c-events").replaceChildren(table([
    { label: "When", cell: (e) => eventTime(e.starts_at, e.time_zone) },
    { label: "Event", cell: (e) => [e.title, e.host ? h("span", { class: "sub", text: `Hosted by @${e.host}` }) : null] },
    { label: "Place", cell: (e) => e.place || "" },
    { label: "Going", num: true, cell: (e) => n(e.going) },
    { label: "Maybe", num: true, cell: (e) => n(e.maybe) },
    { label: "Capacity", num: true, cell: (e) => (e.capacity ? n(e.capacity) : "—") },
    { label: "", cell: (e) => [
        e.cancelled ? h("span", { class: "pill bad", text: "Cancelled" }) : null,
        e.hidden ? h("span", { class: "pill bad", text: "Hidden" }) : null,
        e.visibility && e.visibility !== "public" ? h("span", { class: "pill", text: capital(e.visibility) }) : null,
        !e.cancelled && e.going + e.maybe > 0 ? h("button", { class: "ghost small", type: "button", text: "Notify",
          onclick: () => composeFor({ kind: "update", event_id: e.id, event_label: e.title }) }) : null,
      ] },
  ], listing.events, { empty: "No events in this range." }));
};

// ── Breakdowns ───────────────────────────────────────────────────────────────────────────

const DIMENSIONS = [
  ["app_versions", "App versions", "Installs seen in the last 30 days, by the version they last used."],
  ["device_versions", "Push devices by app version", "Devices registered for notifications. Versions before 1.2 don’t report theirs."],
  ["regions", "Regions", "Installs seen in the last 30 days, by the phone’s Region setting."],
  ["states", "Home states and provinces", "Community profiles, by their home."],
  ["divisions", "Divisions", "Community profiles."],
  ["workout_kinds", "Workout kinds", "Every synced workout."],
  ["sign_in_methods", "Sign-in methods", "Accounts, by each way they can sign in."],
];

function breakdownLabel(dimension, label) {
  if (label === "—" || label == null) return "Not set";
  if (dimension === "regions") {
    try { return `${regionNames?.of(label) ?? label} (${label})`; } catch { return label; }
  }
  if (dimension === "divisions") return label.split(" · ").map((part) => (part === "—" ? "Not set" : capital(part))).join(" · ");
  if (dimension === "sign_in_methods" || dimension === "workout_kinds") return capital(label);
  return label;
}

LOADERS.breakdowns = async () => {
  const results = await Promise.all(DIMENSIONS.map(([id]) => rpc("admin_breakdown", { dimension: id })));
  $("breakdowns").replaceChildren(...DIMENSIONS.map(([id, title, note], i) => {
    let rows = results[i];
    const sum = total(rows);
    if (rows.length > 12) {
      const rest = rows.slice(11);
      rows = [...rows.slice(0, 11), { label: `Other (${rest.length})`, value: total(rest), other: true }];
    }
    const max = Math.max(1, ...rows.map((r) => r.value));
    return h("div", { class: "card" },
      h("div", { class: "chart-head" }, h("h2", { text: title }), h("span", { class: "chart-sum", text: `${n(sum)} in all` })),
      h("p", { class: "chart-note", text: note }),
      rows.length
        ? h("div", { class: "bars", role: "table", "aria-label": title }, rows.map((r) => {
            const label = r.other ? r.label : breakdownLabel(id, r.label);
            const fill = h("span", { class: "b-fill" });
            // Set through the CSSOM: the page's CSP allows no style attributes.
            fill.style.width = `${(100 * r.value) / max}%`;
            return h("div", { class: "b-row", role: "row" },
              h("span", { class: "b-label", role: "cell", title: label, text: label }),
              h("span", { class: "b-track", role: "cell" }, fill),
              h("span", { class: "num", role: "cell", text: n(r.value) }),
              h("span", { class: "num b-share", role: "cell", text: pct(r.value, sum) }));
          }))
        : h("p", { class: "empty", text: "Nothing yet." }));
  }));
};

// ── People ───────────────────────────────────────────────────────────────────────────────

const people = { rows: [], selected: new Set(), seq: 0, ready: false };
const known = new Map(); // user_id → the latest admin_find_users row seen
let lists = null;

async function getLists(force) {
  if (!lists || force) lists = await rpc("admin_lists");
  return lists;
}
// Fills every list picker on the page after the lists change.
async function refreshListPickers(force) {
  const all = await getLists(force);
  const fill = (select, first, extra) => {
    const value = select.value;
    select.replaceChildren(h("option", { value: "", text: first }), ...all.map((l) => h("option", { value: l.id, text: l.name })),
                           extra ? h("option", { value: "new", text: "New list…" }) : null);
    if ([...select.options].some((o) => o.value === value)) select.value = value;
  };
  fill($("p-list-pick"), "Pick a list", true);
  fill($("person-list"), "Pick a list", true);
  fill($("a-list"), "Any list or none");
}

const personName = (p) => p.display_name || (p.handle ? `@${p.handle}` : p.email || p.phone || "No name");

async function addToList(choice, ids) {
  if (!choice || !ids.length) return;
  if (choice === "new") {
    const name = prompt("Name for the new list")?.trim();
    if (!name) return;
    await rpc("admin_save_list", { list_id: null, name, user_ids: ids });
    toast(`Made “${name}” with ${plural(ids.length, "person", "people")}`);
  } else {
    const list = (await getLists(true)).find((l) => l.id === choice);
    if (!list) throw new ApiError("not_found");
    const members = [...new Set([...list.user_ids, ...ids])];
    await rpc("admin_save_list", { list_id: list.id, name: list.name, user_ids: members });
    toast(`Added to “${list.name}” (${plural(members.length, "person", "people")} now)`);
  }
  await refreshListPickers(true);
  if (loaded.has("lists")) await LOADERS.lists();
}

LOADERS.people = async () => {
  if (!people.ready) {
    people.ready = true;
    $("p-search").addEventListener("input", debounce(() => run(searchPeople), 250));
    $("p-add-to-list").addEventListener("click", () => run(async () => {
      await addToList($("p-list-pick").value, [...people.selected]);
      people.selected.clear();
      await searchPeople();
    }));
    await refreshListPickers();
  }
  await searchPeople();
};

async function searchPeople() {
  const seq = ++people.seq;
  const q = $("p-search").value.trim();
  const rows = await rpc("admin_find_users", { q, page_size: 100 });
  if (seq !== people.seq) return;
  people.rows = rows;
  for (const r of rows) known.set(r.user_id, r);
  $("p-note").textContent = q
    ? `${plural(rows.length, "account", "accounts")} found${rows.length === 100 ? " (the first 100)" : ""}.`
    : `The newest ${plural(rows.length, "account", "accounts")}. Search to find anyone else.`;
  renderPeople();
}

function renderPeople() {
  const selection = people.selected;
  const updateSelection = () => {
    $("p-selection").hidden = selection.size === 0;
    $("p-selected").textContent = `${selection.size} selected`;
  };
  $("p-results").replaceChildren(table([
    { label: "", cell: (p) => h("input", { type: "checkbox", "aria-label": `Select ${personName(p)}`, checked: selection.has(p.user_id),
        onchange: (ev) => { if (ev.target.checked) selection.add(p.user_id); else selection.delete(p.user_id); updateSelection(); } }) },
    { label: "Person", cell: (p) => [personName(p), h("span", { class: "sub", text: p.handle ? `@${p.handle}` : "No Community profile" })] },
    { label: "Email", class: "clip", cell: (p) => p.email || p.phone || "—" },
    { label: "Home", cell: (p) => p.place || "—" },
    { label: "Joined", cell: (p) => dayYear.format(new Date(p.joined)) },
    { label: "Last active", cell: (p) => ago(p.last_active) },
    { label: "Devices", num: true, cell: (p) => [n(p.devices), p.devices ? h("span", { class: "sub", text: p.app_versions.join(", ") }) : null] },
    { label: "Workouts", num: true, cell: (p) => n(p.workouts) },
    { label: "", cell: (p) => [
        p.announcements ? h("span", { class: "pill", text: "News on" }) : null,
        p.suspended ? h("span", { class: "pill bad", text: "Suspended" }) : null,
        p.hidden ? h("span", { class: "pill bad", text: "Hidden" }) : null,
      ] },
  ], people.rows, { empty: "No one matches.", onRow: (p) => openPerson(p) }));
  updateSelection();
}

let shownPerson = null;
function openPerson(p) {
  shownPerson = p;
  $("person-name").textContent = personName(p);
  const fact = (label, ...value) => [h("dt", { text: label }), h("dd", {}, ...value)];
  $("person-facts").replaceChildren(
    ...fact("Handle", p.handle ? `@${p.handle}` : "No Community profile"),
    ...fact("Email", p.email || "—"),
    p.phone ? fact("Phone", p.phone) : [],
    ...fact("Account id", h("code", { text: p.user_id }), " ",
            h("button", { class: "plain", type: "button", text: "Copy",
                          onclick: () => navigator.clipboard.writeText(p.user_id).then(() => toast("Copied")) })),
    ...fact("Joined", `${dayYear.format(new Date(p.joined))} (${ago(p.joined)})`),
    ...fact("Last active", ago(p.last_active)),
    ...fact("Signs in with", p.methods.map(capital).join(", ") || "—"),
    ...fact("Home", p.place || "—"),
    ...fact("Division", [p.division, p.category].filter(Boolean).map(capital).join(" · ") || "—"),
    ...fact("Devices", p.devices ? `${p.devices} · app ${p.app_versions.join(", ")}` : "None registered, so pushes can’t reach them"),
    ...fact("News & Announcements", p.announcements ? "On" : "Off"),
    ...fact("Workouts", n(p.workouts)),
    ...fact("Lists", p.lists.length ? p.lists.join(", ") : "None"),
    p.suspended || p.hidden ? fact("Moderation", [p.suspended ? "Suspended" : null, p.hidden ? "Profile hidden" : null].filter(Boolean).join(", ")) : [],
  );
  $("person-message").disabled = !p.devices;
  $("person-message").title = p.devices ? "" : "No device registered";
  run(() => refreshListPickers());
  $("person").showModal();
}
$("person-message").addEventListener("click", () => {
  $("person").close();
  composeFor({ kind: "message", person: shownPerson });
});
$("person-add").addEventListener("click", () => run(async () => {
  await addToList($("person-list").value, [shownPerson.user_id]);
  const [fresh] = await rpc("admin_find_users", { q: shownPerson.user_id, page_size: 1 });
  if (fresh) { known.set(fresh.user_id, fresh); openPerson(fresh); }
}));

// ── Send ─────────────────────────────────────────────────────────────────────────────────

const KIND_NOTES = {
  message: "To one person: about their account, or something they asked you about. It reaches them whatever their notification settings, as long as they have a device registered.",
  update: "Service news for a group: a change to a race or event, or an app update people need. Never promotion. Updates to a race’s entrants or an event’s RSVPs skip people who turned off Event Invites.",
  announcement: "News, features, anything promotional. Apple only allows these with opt-in (App Review Guideline 4.5.4), so they reach only people who turned on News & Announcements, a switch that arrives in iPhone app 1.2.",
};
const KIND_NAMES = { message: "message", update: "update", announcement: "announcement" };
const send = { kind: "update", person: null, count: 0, valid: false, seq: 0, setKind: null };
const ref = { races: [], events: [], places: new Map() };
let sendSetup = null;

const ensureSend = () => (sendSetup ??= setUpSend().catch((e) => { sendSetup = null; throw e; }));

LOADERS.send = async () => {
  await ensureSend();
  await loadHistory();
};

function ensureOption(select, value, label) {
  if (value && ![...select.options].some((o) => o.value === value)) select.append(h("option", { value, text: label || value }));
}

async function setUpSend() {
  const today = new Date();
  const [calendar, places] = await Promise.all([
    rpc("admin_calendar", { from_day: isoDay(addDays(today, -60)), to_day: isoDay(addDays(today, 365)) }),
    request("GET", "places?select=id,name,kind,parent_id&order=name.asc"),
    refreshListPickers(),
  ]);
  ref.races = calendar.races;
  ref.events = calendar.events.filter((e) => !e.cancelled);
  for (const p of places) ref.places.set(p.id, p);

  const raceOption = (r) => h("option", { value: r.id, text: `${r.name} · ${dayRange(r.starts_on, r.ends_on)} · ${plural(r.entrants, "entrant", "entrants")}` });
  const eventOption = (e) => h("option", { value: e.id, text: `${e.title} · ${dayYear.format(new Date(e.starts_at))} · ${n(e.going)} going` });
  $("a-race").replaceChildren(h("option", { value: "", text: "Any race or none" }), ...ref.races.map(raceOption));
  $("a-event").replaceChildren(h("option", { value: "", text: "Any event or none" }), ...ref.events.map(eventOption));
  $("s-link-event").replaceChildren(h("option", { value: "", text: "Pick an event" }), ...ref.events.map(eventOption));
  const placeName = (p) => {
    if (p.kind === "metro") return `${p.name}, ${ref.places.get(p.parent_id)?.name ?? ""}`;
    if (p.kind === "region") return `${p.name}, ${p.id.slice(0, 2).toUpperCase()}`;
    return p.name;
  };
  const group = (label, kind) => h("optgroup", { label },
    places.filter((p) => p.kind === kind).map((p) => h("option", { value: p.id, text: placeName(p) })));
  $("a-place").replaceChildren(h("option", { value: "", text: "Anywhere" }),
    group("Countries", "country"), group("States and provinces", "region"), group("Cities", "metro"));

  send.setKind = segmented($("s-kind"), send.kind, (v) => setKind(v));
  setKind(send.kind);

  const recount = debounce(() => refreshReach(), 300);
  for (const id of ["a-race", "a-event", "a-place", "a-division", "a-category", "a-list"]) $(id).addEventListener("change", recount);
  for (const id of ["a-joined", "a-inactive", "a-version"]) $(id).addEventListener("input", recount);
  $("a-event").addEventListener("change", () => { $("a-rsvp").hidden = !$("a-event").value; });
  $("a-rsvp").addEventListener("change", recount);
  for (const id of ["s-title", "s-body", "s-link-id"]) $(id).addEventListener("input", preview);
  $("s-link").addEventListener("change", () => {
    if ($("s-link").value === "event_id" && !$("s-link-event").value && $("a-event").value) {
      ensureOption($("s-link-event"), $("a-event").value, $("a-event").selectedOptions[0]?.textContent);
      $("s-link-event").value = $("a-event").value;
    }
    preview();
  });
  $("s-link-event").addEventListener("change", preview);
  $("s-person-search").addEventListener("input", debounce(() => run(findRecipient), 250));
  $("s-test").addEventListener("click", () => run(() => submit(true)));
  $("s-send").addEventListener("click", () => run(() => submit(false)));
  preview();
}

function setKind(kind) {
  send.kind = kind;
  send.setKind?.(kind);
  $("s-kind-note").textContent = KIND_NOTES[kind];
  $("s-person").hidden = kind !== "message";
  $("s-group").hidden = kind === "message";
  renderRecipient();
  refreshReach();
}

function renderRecipient() {
  const p = send.person;
  $("s-person-chosen").replaceChildren(p
    ? h("div", { class: "chosen" },
        h("span", { class: "grow" }, h("strong", { text: personName(p) }), h("span", { class: "sub", text: [p.handle ? `@${p.handle}` : null, p.email].filter(Boolean).join(" · ") })),
        h("button", { class: "plain", type: "button", text: "Change", onclick: () => { send.person = null; renderRecipient(); refreshReach(); $("s-person-search").focus(); } }))
    : "");
  $("s-person-search").closest(".field").hidden = !!p;
  $("s-person-results").hidden = !!p;
}

async function findRecipient() {
  const q = $("s-person-search").value.trim();
  if (!q) { $("s-person-results").replaceChildren(); return; }
  const rows = await rpc("admin_find_users", { q, page_size: 8 });
  for (const r of rows) known.set(r.user_id, r);
  $("s-person-results").replaceChildren(...(rows.length ? rows.map((p) =>
    h("div", { class: "pick" },
      h("span", { class: "grow" }, personName(p), h("span", { class: "sub", text: [p.handle ? `@${p.handle}` : null, p.email, plural(p.devices, "device", "devices")].filter(Boolean).join(" · ") })),
      h("button", { class: "ghost small", type: "button", text: "Choose",
                    onclick: () => { send.person = p; $("s-person-search").value = ""; $("s-person-results").replaceChildren(); renderRecipient(); refreshReach(); } })))
    : [h("p", { class: "muted small", text: "No one matches." })]));
}

// The audience as admin_send_push wants it, or null when something in it isn't valid yet.
function audience() {
  if (send.kind === "message") return send.person ? { user_id: send.person.user_id } : null;
  const a = {};
  const value = (id) => $(id).value.trim();
  if (value("a-race")) a.race_id = value("a-race");
  if (value("a-event")) {
    a.event_id = value("a-event");
    a.rsvp = [...$("a-rsvp").querySelectorAll("input:checked")].map((i) => i.value);
  }
  if (value("a-place")) a.place_id = value("a-place");
  if (value("a-division")) a.division = value("a-division");
  if (value("a-category")) a.category = value("a-category");
  for (const [id, key] of [["a-joined", "joined_days"], ["a-inactive", "inactive_days"]]) {
    if (!value(id)) continue;
    const days = Number(value(id));
    if (!Number.isInteger(days) || days < 1 || days > 9999) return null;
    a[key] = days;
  }
  if (value("a-version")) {
    if (!VERSION.test(value("a-version"))) return null;
    a.app_version_below = value("a-version");
  }
  if (value("a-list")) a.list_id = value("a-list");
  return a;
}

async function refreshReach() {
  const seq = ++send.seq;
  const a = audience();
  send.count = 0;
  send.valid = !!a;
  const reach = $("s-reach");
  if (!a) {
    reach.textContent = send.kind === "message" ? "Pick the person to send it to." : "Fix the field outlined in red.";
    return updateButtons();
  }
  reach.textContent = "Counting…";
  updateButtons();
  try {
    const c = await rpc("admin_audience_count", { audience: a, kind: send.kind });
    if (seq !== send.seq) return;
    send.count = c.will_receive;
    const lines = [];
    if (send.kind === "message") {
      lines.push(c.with_device ? "It will reach their registered devices." : "They have no device registered, so it can’t reach them.");
    } else {
      lines.push(h("strong", { text: n(c.will_receive) }), ` ${c.will_receive === 1 ? "person" : "people"} will get it. `,
                 `${plural(c.matching, "account matches", "accounts match")}; ${n(c.with_device)} of them have a device registered.`);
      if (c.with_device > c.will_receive) {
        lines.push(" ", send.kind === "announcement"
          ? "The rest haven’t turned on News & Announcements (or are suspended)."
          : "The rest have Event Invites off (or are suspended).");
      }
      if (!Object.keys(a).length) lines.push(h("br"), " No filters: this goes to everyone it may reach.");
    }
    reach.replaceChildren(...lines);
  } catch (e) {
    if (seq !== send.seq) return;
    send.valid = false;
    reach.textContent = explain(e);
  }
  updateButtons();
}

// The link as admin_send_push wants it ({} for none), or null when it isn't valid yet.
function link() {
  const key = $("s-link").value;
  if (!key) return {};
  const id = key === "event_id" ? $("s-link-event").value : $("s-link-id").value.trim().toLowerCase();
  return UUID.test(id) ? { [key]: id } : null;
}

function preview() {
  const title = $("s-title").value.trim();
  const body = $("s-body").value.trim();
  $("pv-title").textContent = title || "Title";
  $("pv-title").classList.toggle("placeholder", !title);
  $("pv-body").textContent = body || "Message";
  $("pv-body").classList.toggle("placeholder", !body);
  $("s-title-count").textContent = `${$("s-title").value.length}/120`;
  $("s-body-count").textContent = `${$("s-body").value.length}/240`;
  const key = $("s-link").value;
  $("s-link-event-field").hidden = key !== "event_id";
  $("s-link-id-field").hidden = !key || key === "event_id";
  $("s-link-id-label").textContent = key === "thread_id" ? "Post id" : "Account id (from People)";
  updateButtons();
}

function updateButtons() {
  const ready = $("s-title").value.trim() && $("s-body").value.trim() && link() !== null;
  $("s-test").disabled = !ready;
  $("s-send").disabled = !(ready && send.valid && send.count > 0);
  $("s-send").textContent = send.valid && send.count > 0 ? `Send to ${plural(send.count, "person", "people")}…` : "Send";
}

async function submit(test) {
  const title = $("s-title").value.trim();
  const body = $("s-body").value.trim();
  let a = audience();
  if (test) {
    // A test goes only to you, so the audience only has to be one the server accepts.
    if (send.kind === "message") a = { user_id: myId() };
    else a ??= {};
  } else {
    const ok = await confirmDialog(
      `Send this ${KIND_NAMES[send.kind]} to ${plural(send.count, "person", "people")}?`,
      `“${title}” goes out now and can’t be taken back.`, "Send");
    if (!ok) return;
  }
  const button = test ? $("s-test") : $("s-send");
  button.disabled = true;
  $("s-result").textContent = test ? "Sending a test…" : "Sending…";
  try {
    const result = await rpc("admin_send_push", { kind: send.kind, audience: a, title, body, link: link(), test });
    if (test) {
      $("s-result").textContent = result.recipients
        ? "Test sent to your devices."
        : "Nothing sent: this account has no device registered. Sign in to the iPhone app with it and allow notifications.";
    } else {
      $("s-result").textContent = `Queued for ${plural(result.recipients, "person", "people")}. Delivery counts show under Sent in a few seconds.`;
      toast("Sent");
      $("s-title").value = "";
      $("s-body").value = "";
      preview();
    }
    await loadHistory();
    setTimeout(() => run(loadHistory), 6000);
  } catch (e) {
    $("s-result").textContent = explain(e);
    throw e;
  } finally {
    updateButtons();
  }
}

// Opens the Send tab ready to go to one person, a race's entrants, an event's RSVPs or a list.
async function composeFor(prefill) {
  location.hash = "#send";
  await run(async () => {
    await ensureSend();
    for (const id of ["a-race", "a-event", "a-place", "a-division", "a-category", "a-list", "a-joined", "a-inactive", "a-version"]) $(id).value = "";
    $("a-rsvp").hidden = true;
    if (prefill.kind === "message") send.person = prefill.person;
    if (prefill.race_id) { ensureOption($("a-race"), prefill.race_id, prefill.race_label); $("a-race").value = prefill.race_id; }
    if (prefill.event_id) {
      ensureOption($("a-event"), prefill.event_id, prefill.event_label);
      $("a-event").value = prefill.event_id;
      $("a-rsvp").hidden = false;
    }
    if (prefill.list_id) { await refreshListPickers(true); $("a-list").value = prefill.list_id; }
    setKind(prefill.kind);
    $("s-title").focus();
  });
}

function describeAudience(a) {
  const parts = [];
  if (a.user_id) { const p = known.get(a.user_id); parts.push(p ? personName(p) : "One person"); }
  if (a.race_id) parts.push(`Entered in ${ref.races.find((r) => r.id === a.race_id)?.name ?? a.race_id}`);
  if (a.event_id) {
    const event = ref.events.find((e) => e.id === a.event_id);
    parts.push(`${(a.rsvp ?? ["going", "maybe"]).map(capital).join("/")} for ${event?.title ?? "an event"}`);
  }
  if (a.place_id) parts.push(`Home in ${ref.places.get(a.place_id)?.name ?? a.place_id}`);
  if (a.division) parts.push(capital(a.division));
  if (a.category) parts.push(capital(a.category));
  if (a.joined_days) parts.push(`Joined in the last ${a.joined_days} days`);
  if (a.inactive_days) parts.push(`Inactive ${a.inactive_days}+ days`);
  if (a.app_version_below) parts.push(`App older than ${a.app_version_below}`);
  if (a.list_id) parts.push(`List “${lists?.find((l) => l.id === a.list_id)?.name ?? "deleted"}”`);
  return parts.length ? parts.join(" · ") : "Everyone";
}

async function loadHistory() {
  const rows = await rpc("admin_broadcasts", { page_size: 50 });
  const unknown = [...new Set(rows.map((b) => b.audience.user_id).filter((id) => id && !known.has(id)))];
  if (unknown.length) {
    for (const p of await rpc("admin_find_users", { q: "", page_size: 200, ids: unknown })) known.set(p.user_id, p);
  }
  $("s-history").replaceChildren(table([
    { label: "Sent", cell: (b) => [stamp.format(new Date(b.created_at)), b.sent_by ? h("span", { class: "sub", text: b.sent_by }) : null] },
    { label: "Kind", cell: (b) => [capital(b.kind), b.test ? h("span", { class: "sub", text: "Test" }) : null] },
    { label: "Notification", cell: (b) => [h("strong", { text: b.title }), h("span", { class: "sub", text: b.body })] },
    { label: "To", cell: (b) => (b.test ? "You (test)" : describeAudience(b.audience)) },
    { label: "People", num: true, cell: (b) => n(b.recipients) },
    { label: "Delivered", num: true, cell: (b) => {
        if (!b.finished_at && b.recipients > 0) return "Sending…";
        return [plural(b.devices_sent, "device", "devices"),
                b.devices_failed ? h("span", { class: "sub", text: `${n(b.devices_failed)} failed` }) : null];
      } },
  ], rows, { empty: "Nothing sent from here yet." }));
}

// ── Lists ────────────────────────────────────────────────────────────────────────────────

const editing = { id: null, members: new Map(), ready: false };

LOADERS.lists = async () => {
  if (!editing.ready) {
    editing.ready = true;
    $("l-new").addEventListener("click", () => run(() => editList(null)));
    $("l-search").addEventListener("input", debounce(() => run(findMembers), 250));
    $("l-save").addEventListener("click", () => run(saveList));
    $("l-delete").addEventListener("click", () => run(deleteList));
    $("l-send").addEventListener("click", () => composeFor({ kind: "update", list_id: editing.id }));
  }
  const all = await getLists(true);
  $("l-index").replaceChildren(table([
    { label: "List", cell: (l) => l.name },
    { label: "People", num: true, cell: (l) => n(l.user_ids.length) },
    { label: "Changed", cell: (l) => ago(l.updated_at) },
  ], all, {
    empty: "No lists yet. Make one with New list, or pick people on the People tab and add them to a new list.",
    onRow: (l) => run(() => editList(l)),
  }));
  markEditing();
};

function markEditing() {
  const rows = $("l-index").querySelectorAll("tbody tr");
  (lists || []).forEach((l, i) => rows[i]?.classList.toggle("on", l.id === editing.id));
}

async function editList(list) {
  editing.id = list?.id ?? null;
  editing.members = new Map();
  $("l-name").value = list?.name ?? "";
  $("l-editor").hidden = false;
  $("l-search").value = "";
  $("l-results").replaceChildren();
  if (list?.user_ids.length) {
    const rows = await rpc("admin_find_users", { q: "", page_size: 200, ids: list.user_ids });
    for (const r of rows) { editing.members.set(r.user_id, r); known.set(r.user_id, r); }
  }
  renderMembers();
  markEditing();
  if (!list) $("l-name").focus();
}

function renderMembers() {
  const members = [...editing.members.values()];
  $("l-count").textContent = `(${members.length})`;
  $("l-members").replaceChildren(table([
    { label: "Person", cell: (p) => [personName(p), h("span", { class: "sub", text: p.email || "" })] },
    { label: "Devices", num: true, cell: (p) => n(p.devices) },
    { label: "", cell: (p) => h("button", { class: "plain", type: "button", text: "Remove",
        onclick: () => { editing.members.delete(p.user_id); renderMembers(); } }) },
  ], members, { empty: "No one yet. Add people below." }));
  $("l-delete").hidden = !editing.id;
  $("l-send").disabled = !editing.id;
}

async function findMembers() {
  const q = $("l-search").value.trim();
  if (!q) { $("l-results").replaceChildren(); return; }
  const rows = await rpc("admin_find_users", { q, page_size: 10 });
  $("l-results").replaceChildren(...(rows.length ? rows.map((p) => {
    const add = h("button", { class: "ghost small", type: "button", text: editing.members.has(p.user_id) ? "Added" : "Add",
                              disabled: editing.members.has(p.user_id) });
    add.addEventListener("click", () => { editing.members.set(p.user_id, p); add.textContent = "Added"; add.disabled = true; renderMembers(); });
    return h("div", { class: "pick" },
      h("span", { class: "grow" }, personName(p), h("span", { class: "sub", text: [p.handle ? `@${p.handle}` : null, p.email].filter(Boolean).join(" · ") })),
      add);
  }) : [h("p", { class: "muted small", text: "No one matches." })]));
}

async function saveList() {
  const name = $("l-name").value.trim();
  if (!name) { $("l-name").focus(); throw new Error("Give the list a name."); }
  editing.id = await rpc("admin_save_list", { list_id: editing.id, name, user_ids: [...editing.members.keys()] });
  toast(`Saved “${name}”`);
  await LOADERS.lists();
  await refreshListPickers(true);
  renderMembers();
}

async function deleteList() {
  const list = lists.find((l) => l.id === editing.id);
  if (!list) return;
  const ok = await confirmDialog(`Delete “${list.name}”?`, "The people on it stay; only the list goes.", "Delete", true);
  if (!ok) return;
  await rpc("admin_delete_list", { list_id: list.id });
  editing.id = null;
  $("l-editor").hidden = true;
  toast(`Deleted “${list.name}”`);
  await LOADERS.lists();
  await refreshListPickers(true);
}

// ── Refresh buttons, then start ──────────────────────────────────────────────────────────

const REFRESH = {
  overview: LOADERS.overview,
  breakdowns: LOADERS.breakdowns,
  history: loadHistory,
};

if (session) enter(); else showGate("email");
