// The Gloaton admin dashboard (gloaton.com/admin). Plain JavaScript, no libraries.
//
// Signing in is Supabase Auth's email code, which never makes new accounts here. Everything else
// calls the admin_* database functions, and those refuse anyone who isn't in private.admins, so the
// page holds nothing secret: KEY is the project's public publishable key, the same one the app uses.
"use strict";

const API = "https://cbicbhwrllnuhwlzewby.supabase.co";
const KEY = "sb_publishable_9LLwJLgtcdIBtIZDHXa-VQ_OivgzZRf";
// A MapKit JS token, made on Apple's developer site (Certificates, Identifiers & Profiles › Services
// › Maps › Tokens: type MapKit JS, restricted to the domain gloaton.com). It goes in the page, like
// KEY, so only ever paste a domain-restricted token here, never a private key. Gyms in our own gym
// list, or named by their managers, show our name anywhere. The rest are stored by Apple place ID
// only, so with a token the Gyms tab looks their names up and shows every gym on an Apple map;
// while it's empty, those show by place ID with a link to Apple Maps. See "Gym names" below.
const MAPKIT_TOKEN = "";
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
  note_too_long: "A note can be up to 500 characters.",
  claim_not_pending: "Someone already decided that claim. Refresh to see it.",
  gym_managers_are_18_plus: "Their profile says they’re under 18, and gym managers must be 18 or older. Decline it instead.",
  not_gym_manager: "They aren’t a manager of that gym any more. Refresh to see.",
  bad_merge: "Pick two different gyms that both still exist.",
  application_not_found: "That application is gone. Refresh to see.",
  already_decided: "Someone already decided that application. Refresh to see it.",
  bad_credential_label: "The badge wording needs 1–120 characters.",
  bad_months: "A badge lasts 1–24 months.",
  coach_profile_not_found: "They have no coach section now, so there’s nothing to badge. Decline it instead.",
  badge_not_found: "They don’t have a badge now. Refresh to see.",
  near_me_not_live: "Near Me needs a database update that isn’t live yet (discovery). Until it is, there’s nothing to show or turn on here; the other tabs work as before.",
  place_not_found: "That metro isn’t one of our places any more. Refresh to see.",
  gym_list_not_live: "The gym list needs a database update that isn’t live yet (gym list). Until it is, there’s nothing to link here; the rest of the tab works as before.",
  already_linked: "Another gym already uses that entry in our gym list. Merge the two gyms instead.",
  bad_gym: "That gym or gym list entry doesn’t exist any more. Refresh to see.",
  bad_search: "A gym list search can be up to 60 characters.",
  not_a_metro: "Only a metro’s map can be turned on, not a state’s or a country’s.",
  [SIGNED_OUT]: "You’ve been signed out. Sign in again.",
};
function explain(e) {
  const message = e?.message || String(e);
  if (MESSAGES[message]) return MESSAGES[message];
  // PostgREST can't find a function: a dashboard change is out before its database update.
  if (e?.code === "PGRST202") return "This needs a database update that isn’t live yet (admin_gyms_coaches).";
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
    setNavCounts(await rpc("admin_overview"));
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

const TABS = ["overview", "growth", "calendar", "breakdowns", "people", "gyms", "coaches", "near-me", "send", "lists"];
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

// A change that needs a second look: `body` says what happens and may hold fields; OK stays off
// while `valid()` is false (checked on every input). Resolves true for OK.
function actDialog({ title, body, okLabel, danger, valid }) {
  const dialog = $("act");
  const ok = $("act-ok");
  $("act-title").textContent = title;
  $("act-body").replaceChildren(...[body].flat(Infinity).filter(Boolean));
  ok.textContent = okLabel;
  ok.className = danger ? "danger" : "primary";
  const check = () => { ok.disabled = valid ? !valid() : false; };
  check();
  dialog.returnValue = "";
  return new Promise((resolve) => {
    const onOk = () => { if (!ok.disabled) dialog.close("ok"); };
    const onClose = () => {
      ok.removeEventListener("click", onOk);
      dialog.removeEventListener("input", check);
      dialog.removeEventListener("close", onClose);
      resolve(dialog.returnValue === "ok");
    };
    ok.addEventListener("click", onOk);
    dialog.addEventListener("input", check);
    dialog.addEventListener("close", onClose);
    dialog.showModal();
  });
}

// An optional note for actDialog: { el, value() }.
function noteField(label, hint) {
  const input = h("textarea", { maxlength: "500", rows: "2" });
  return {
    el: h("label", { class: "field" }, h("span", { class: "field-top" }, label, h("span", { class: "muted", text: hint || "" })), input),
    value: () => input.value.trim() || null,
    input,
  };
}

// The notification a decision sends, as it will read.
const willRead = (lead, text) => h("p", { class: "quote" }, h("span", { class: "muted", text: `${lead} ` }), `“${text}”`);

const fact = (label, ...value) => [h("dt", { text: label }), h("dd", {}, ...value)];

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
  const tile = ([label, value, sub, link]) =>
    h(link ? "a" : "div", { class: link ? "tile link" : "tile", href: link },
      h("span", { class: "tile-label", text: label }),
      h("span", { class: "tile-value", text: n(value) }), h("span", { class: "tile-sub", text: sub }));
  $("tiles").replaceChildren(...tiles.map(tile));
  // 2.0: the database update that adds these may not be live yet.
  $("tiles-2-box").hidden = !("gyms" in o);
  if ("gyms" in o) {
    $("tiles-2").replaceChildren(...[
      ["Gyms", o.gyms, o.hidden_gyms ? `${n(o.hidden_gyms)} hidden` : "Someone trains here, or a club or event names it"],
      ["Gyms with members", o.gyms_with_members, `${n(o.gyms_5_members)} with 5 or more`],
      // 2.4: up to 3 gyms each. Shown once that database update is live (counts include hidden profiles).
      ...("people_with_gyms" in o ? [
        ["People with a gym", o.people_with_gyms, `${n(o.people_with_several_gyms)} with 2 or more`],
      ] : []),
      ["Managed gyms", o.managed_gyms, "With at least one manager"],
      ["Gym claims waiting", o.pending_gym_claims, "Open the queue", "#gyms"],
      ["Coach sections", o.coach_sections, o.hidden_coach_sections ? `${n(o.hidden_coach_sections)} hidden` : "On Community profiles"],
      ["Verified coaches", o.verified_coaches, "With a badge that hasn’t ended"],
      ["Coaching links", o.coach_links, `${plural(o.coaches_3_athletes, "coach has", "coaches have")} 3 or more athletes`],
      ["Badge applications waiting", o.pending_coach_applications, "Open the queue", "#coaches"],
    ].map(tile));
  }
  // 2.1: messages (coaching and connections), once their database update is live. Counts only,
  // never any text. A request accepted this week may have been sent up to 30 days ago, so the two
  // request counts aren't shown as a share of each other.
  $("tiles-3-box").hidden = !("chat_messages_7d" in o);
  if ("chat_messages_7d" in o) {
    $("tiles-3").replaceChildren(...[
      ["Messages, 7 days", o.chat_messages_7d, "Coaching and connections"],
      ["Both ways, 7 days", o.chats_both_ways_7d, "Conversations with messages from both people"],
      ["Links with messages, 30 days", o.coach_links_messaged_30d,
       o.coach_links ? `${pct(o.coach_links_messaged_30d, o.coach_links)} of active coaching links` : "No active coaching links"],
      ...("chat_requests_7d" in o ? [
        ["Message requests, 7 days", o.chat_requests_7d, "First messages to connections"],
        ["Requests accepted, 7 days", o.chat_requests_accepted_7d, "Accepted, or answered with a reply"],
      ] : []),
    ].map(tile));
  }
  // 2.2: splits and plans with a coach, once their database update is live. Counts only, never a
  // race's splits, a plan or a note. "Used" counts plans sent in the same 30 days, so it is a share
  // of "sent". A race is kept only while its athlete has Send My Splits on for some coach.
  $("tiles-4-box").hidden = !("splits_athletes" in o);
  if ("splits_athletes" in o) {
    const used = (count, sent) => (sent ? `${n(count)} used (${pct(count, sent)})` : "From coaches to athletes");
    $("tiles-4").replaceChildren(...[
      ["Send My Splits on", o.splits_athletes, "Athletes, for at least one coach"],
      ["Links with Send My Splits", o.splits_links,
       o.coach_links ? `${pct(o.splits_links, o.coach_links)} of active coaching links` : "No active coaching links"],
      ["Races sent to coaches, 30 days", o.coach_race_splits_30d, `${n(o.coach_race_splits)} kept in all`],
      ["Race plans sent, 30 days", o.coach_plans_sent_30d, used(o.coach_plans_used_30d, o.coach_plans_sent_30d)],
      ["Sessions sent, 30 days", o.coach_sessions_sent_30d, used(o.coach_sessions_used_30d, o.coach_sessions_sent_30d)],
    ].filter(([, value]) => value !== undefined).map(tile));
  }
  setNavCounts(o);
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
// Opens someone's details from anywhere they're named by account id.
async function openProfile(userId) {
  const [p] = await rpc("admin_find_users", { q: userId, page_size: 1 });
  if (!p) throw new Error("That account doesn’t exist any more.");
  known.set(p.user_id, p);
  openPerson(p);
}
function openPerson(p) {
  shownPerson = p;
  $("person-name").textContent = personName(p);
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

// ── Queue counts on the tabs ─────────────────────────────────────────────────────────────

function setNavCount(tab, count, what) {
  const badge = $(`nav-${tab}`);
  badge.hidden = !count;
  badge.textContent = count ? n(count) : "";
  const link = badge.closest("a");
  if (count) link.setAttribute("aria-label", `${capital(tab)}, ${n(count)} ${what} waiting`);
  else link.removeAttribute("aria-label");
}
function setNavCounts(o) {
  if ("pending_gym_claims" in o) setNavCount("gyms", o.pending_gym_claims, "claims");
  if ("pending_coach_applications" in o) setNavCount("coaches", o.pending_coach_applications, "applications");
}

// Where a list function the database doesn't have yet would go, a line saying so.
function missing(listId, noteId, e) {
  if (noteId) $(noteId).textContent = "";
  $(listId).replaceChildren(h("p", { class: "empty", text: explain(e) }));
}

// Loads a list, and if that fails says why in the list itself (a toast alone would leave it blank).
// Gives undefined then. isCurrent() is false once a newer load has started.
async function loadList(listId, noteId, isCurrent, call) {
  try {
    return await call();
  } catch (e) {
    if (e.message === SIGNED_OUT) throw e;
    if (isCurrent()) missing(listId, noteId, e);
    return undefined;
  }
}

// A link to a page someone gave us (already checked to be https by the database), host first.
function outLink(url, label) {
  let parsed = null;
  try { parsed = new URL(url); } catch { /* shown as text */ }
  if (!parsed || parsed.protocol !== "https:") return h("span", { text: url });
  const rest = `${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}`;
  return h("a", { href: parsed.href, target: "_blank", rel: "noopener noreferrer", class: "out" },
    label ?? [h("strong", { text: parsed.host }), rest ? h("span", { class: "muted", text: rest }) : null], " ↗");
}
const pill = (text, bad) => h("span", { class: bad ? "pill bad" : "pill", text });

// ── Gym names: our gym list first, then Apple Maps ───────────────────────────────────────
// A gym has its own id and up to two links: an Apple place ID ("" when it isn't on Apple Maps, as
// for a gym made on Android) and an entry in our gym list (Overture Maps' open place data, loaded
// monthly). A gym in the list, or one its managers have named, has a name, address and point of
// our own, which admin_gym_names gives by gym id; those may show anywhere, with the credit "Gym
// data from Overture Maps" once in each view that shows them (data-credit).
// For the rest, Apple's terms don't let us keep Map Data (names, addresses, coordinates). With
// MAPKIT_TOKEN set, their names are looked up here with MapKit JS, held in memory for this visit
// only, and shown only with an Apple map of the same gyms, as the terms ask ("if You surface an
// address result …, You must display the corresponding map"): the Gyms tab, the gym sheet and the
// merge sheet each have one. A gym on Apple Maps keeps Apple's marker there; a gym with only our
// point gets a marker at it. Without a token, or if Apple Maps can't be reached, those gyms show by
// place ID and our city for them, with a link that opens them in Apple Maps. The Coaches tab has
// no map, so it shows only our names. Everything here is keyed by the gym's own id, never by a
// place ID, since "" isn't one.

const ours = {
  status: "unknown", // then "live", or "not_live" until the gym list's database update is out
  gyms: new Map(),   // gym id → its admin_gym_names row
};

// Our names for these gyms (anything with an id), in one call per load. A missing function or a
// failed call never stops a list: its gyms fall back to Apple Maps or the place ID.
async function loadOurNames(gyms) {
  if (ours.status === "not_live") return;
  const ids = [...new Set(gyms.filter(Boolean).map((g) => g.id))].slice(0, 500);
  if (!ids.length) return;
  try {
    for (const r of (await rpc("admin_gym_names", { gyms: ids })) || []) ours.gyms.set(r.id, r);
    ours.status = "live";
  } catch (e) {
    if (e.message === SIGNED_OUT) throw e;
    if (e?.code === "PGRST202") ours.status = "not_live";
    else toast(`Couldn’t get our gym names: ${explain(e)}`, true);
  }
  renderNamesNote();
  fillNames();
}

const MAPKIT_URL = "https://cdn.apple-mapkit.com/mk/6/mapkit.core.js";
const LOOKUPS_AT_ONCE = 6;
const apple = {
  status: MAPKIT_TOKEN ? "idle" : "off", // then loading → ready, or failed
  failure: null,
  load: null,
  kit: null,
  lookup: null,
  places: new Map(),  // place ID → { name, address, coordinate }, or null when Apple Maps has none
  waiting: new Map(), // place ID → its lookup
  queue: [],
  running: 0,
  maps: new Map(),    // element id → { map, markers: Map(gym id → annotation), seq }
};

const appleMapsURL = (placeId) => `https://maps.apple.com/place?place-id=${encodeURIComponent(placeId)}`;
// "Apple Maps ↗" for a gym on Apple Maps; words, never a link, for one that isn't.
const appleLink = (g) => (g.apple_place_id
  ? h("a", { href: appleMapsURL(g.apple_place_id), target: "_blank", rel: "noopener noreferrer", class: "nowrap", text: "Apple Maps ↗" })
  : h("span", { class: "nowrap", text: "Not on Apple Maps" }));

function loadMapKit() {
  apple.load ??= new Promise((resolve, reject) => {
    apple.status = "loading";
    if (window.mapkit) return resolve(window.mapkit);
    const script = document.createElement("script");
    script.src = MAPKIT_URL;
    script.crossOrigin = "anonymous";
    script.addEventListener("load", () => (window.mapkit ? resolve(window.mapkit) : reject(new Error("mapkit_missing"))), { once: true });
    script.addEventListener("error", () => reject(new Error("mapkit_unreachable")), { once: true });
    document.head.append(script);
  }).then(async (kit) => {
    // A bad or expired token, or one for another domain, comes back as an error event.
    kit.addEventListener("error", (event) => mapKitFailed(event?.status || "token refused"));
    kit.init({ authorizationCallback: (done) => done(MAPKIT_TOKEN), language: navigator.language });
    await kit.load(["services", "map", "annotations"]);
    apple.kit = kit;
    apple.lookup = new kit.PlaceLookup();
    if (apple.status === "loading") apple.status = "ready";
    return kit;
  });
  apple.load.catch((e) => mapKitFailed(e?.message === "mapkit_unreachable" ? "couldn’t load MapKit JS" : null));
  return apple.load;
}

function mapKitFailed(why) {
  if (apple.status === "failed") return;
  apple.status = "failed";
  apple.failure = why || null;
  for (const { map } of apple.maps.values()) map?.destroy?.(); // null until a map was made
  apple.maps.clear();
  apple.places.clear();
  $("gyms-map-side").hidden = true;
  $("gym-map").hidden = true;
  $("merge-map").hidden = true;
  renderNamesNote();
  fillNames();
}

function renderNamesNote() {
  const lines = [];
  if (ours.status === "not_live") {
    lines.push("Our own gym names need a database update that isn’t live yet (gym list), so gyms show as they did before it.");
  }
  const why = apple.status === "off"
    ? "Gyms we have no name for show by Apple place ID until the dashboard has a MapKit JS token (MAPKIT_TOKEN in admin.js)."
    : apple.status === "failed"
      ? `Couldn’t get gym names from Apple Maps${apple.failure ? ` (${apple.failure})` : ""}, so gyms we have no name for show by place ID.`
      : "";
  if (why) lines.push(`${why} Use “Apple Maps ↗” beside a gym to see which one it is.`);
  const note = $("names-note");
  note.hidden = !lines.length;
  note.textContent = lines.join(" ");
}

// Looks a place up, at most LOOKUPS_AT_ONCE at a time. Resolves to the place or null.
function lookUp(placeId) {
  if (apple.places.has(placeId)) return Promise.resolve(apple.places.get(placeId));
  if (!apple.waiting.has(placeId)) {
    apple.waiting.set(placeId, new Promise((resolve) => { apple.queue.push({ placeId, resolve }); pumpLookups(); })
      .finally(() => apple.waiting.delete(placeId)));
  }
  return apple.waiting.get(placeId);
}
function pumpLookups() {
  while (apple.running < LOOKUPS_AT_ONCE && apple.queue.length) {
    const { placeId, resolve } = apple.queue.shift();
    apple.running += 1;
    Promise.resolve()
      .then(() => apple.lookup.getPlace(placeId))
      .then((p) => ({ name: p.name, address: p.formattedAddress || "", coordinate: p.coordinate }), () => null)
      .then((found) => {
        if (apple.status === "ready") apple.places.set(placeId, found);
        apple.running -= 1;
        resolve(found);
        pumpLookups();
      });
  }
}

// What the page shows for a gym ({ id, apple_place_id }): { name, address, from } with `from` one
// of "list", "managers" or "apple". Undefined while nothing is known; null when Apple Maps doesn't
// know its place ID any more and we have no name. withApple false: our names only.
function shownPlace(g, withApple = true) {
  const our = ours.gyms.get(g.id);
  if (our?.name) {
    // admin_gym_names gives the managers' name or the list's in one column. A gym that isn't in the
    // list but is on Apple Maps has a name only from its managers (unlinking clears the list's).
    // named_by_managers, if the database adds it, tells them apart for a gym in the list too.
    const managers = our.named_by_managers ?? (!our.listed && our.on_apple_maps);
    return { name: our.name, address: our.address || "", from: managers ? "managers" : "list" };
  }
  if (!withApple || !g.apple_place_id || apple.status !== "ready") return undefined;
  const place = apple.places.get(g.apple_place_id);
  return place && { name: place.name, address: place.address, from: "apple" };
}
const gymRef = (el, key) => ({ id: el.dataset[key], apple_place_id: el.dataset.appleId || "" });

// A gym's name: ours, else Apple's, else its place ID, or "Not on Apple Maps" for a gym without
// one. fillNames() updates them.
function gymName(g) {
  const el = h(MAPKIT_TOKEN ? "button" : "span", {
    class: "gym-name", type: MAPKIT_TOKEN ? "button" : null, "data-gym": g.id, "data-apple-id": g.apple_place_id || "",
    onclick: MAPKIT_TOKEN ? (ev) => focusGym(g.id, ev.target.closest("dialog")) : null,
  });
  paintName(el);
  return el;
}
// The address line under a name, empty until there's one.
const gymAddress = (g) => paintAddress(h("span", { class: "gym-address", "data-address-of": g.id, "data-apple-id": g.apple_place_id || "" }));
// Where a gym's name comes from, in words, for the gym sheet.
const gymSource = (g) => paintSource(h("span", { "data-source-of": g.id, "data-apple-id": g.apple_place_id || "" }));

function paintName(el) {
  const g = gymRef(el, "gym");
  const place = shownPlace(g);
  el.textContent = place?.name || g.apple_place_id || "Not on Apple Maps";
  el.classList.toggle("id", !place && !!g.apple_place_id);
  el.classList.toggle("muted", !place && !g.apple_place_id);
  el.title = place === null ? "Apple Maps doesn’t know this place ID any more" : place && MAPKIT_TOKEN ? "Show on the map" : "";
  return el;
}
function paintAddress(el) {
  const place = shownPlace(gymRef(el, "addressOf"));
  el.textContent = place?.address ? `${place.address} · ` : place === null ? "Not in Apple Maps now · " : "";
  return el;
}
const SOURCES = { list: "From our gym list", managers: "Named by its managers", apple: "From Apple Maps" };
function paintSource(el) {
  const place = shownPlace(gymRef(el, "sourceOf"));
  el.textContent = place ? SOURCES[place.from] : "—";
  return el;
}
function fillNames() {
  for (const el of document.querySelectorAll("[data-gym]")) paintName(el);
  for (const el of document.querySelectorAll("[data-address-of]")) paintAddress(el);
  for (const el of document.querySelectorAll("[data-source-of]")) paintSource(el);
  // The credit shows once our names do.
  const credited = [...ours.gyms.values()].some((r) => r.name);
  for (const el of document.querySelectorAll("[data-credit]")) el.hidden = !credited;
}

// A gym as the lists show it: name, then address, our city for it, and Apple Maps.
const gymBlock = (g, placeText) => [
  gymName(g),
  h("span", { class: "sub" }, gymAddress(g), placeText || "", placeText ? " · " : "", appleLink(g)),
];

// Shows these gyms on the map in element `id` (made the first time), with their names filled in on
// the page. Does nothing without MapKit; hides that map if Apple Maps fails.
async function showOnMap(id, gyms) {
  if (apple.status === "off" || apple.status === "failed") return;
  const box = $(id);
  const entry = apple.maps.get(id) ?? { map: null, markers: new Map(), seq: 0 };
  apple.maps.set(id, entry);
  const seq = ++entry.seq;
  const kit = await loadMapKit().catch(() => null);
  if (!kit || apple.status !== "ready") return;
  const list = [...new Map(gyms.filter(Boolean).map((g) => [g.id, g])).values()];
  const found = await Promise.all(list.map((g) => (g.apple_place_id ? lookUp(g.apple_place_id) : null)));
  if (seq !== entry.seq || apple.status !== "ready") return;
  fillNames();
  const side = id === "gyms-map" ? $("gyms-map-side") : box;
  side.hidden = false;
  entry.map ??= new kit.Map(box, { showsPointsOfInterest: true, isRotationEnabled: false, showsCompass: kit.FeatureVisibility?.Hidden });
  entry.map.removeAnnotations(entry.map.annotations);
  entry.markers = new Map();
  const markers = [];
  list.forEach((g, i) => {
    // Apple's own point for a gym on Apple Maps; ours for a gym that isn't (or that Apple dropped).
    const our = ours.gyms.get(g.id);
    const coordinate = found[i]?.coordinate
      ?? (our?.latitude != null && our?.longitude != null ? new kit.Coordinate(our.latitude, our.longitude) : null);
    if (!coordinate) return;
    const shown = shownPlace(g);
    const marker = new kit.MarkerAnnotation(coordinate, { title: shown?.name || "", subtitle: shown?.address || "", data: { gymId: g.id } });
    entry.markers.set(g.id, marker);
    markers.push(marker);
  });
  if (markers.length) entry.map.showItems(markers, { animate: false, padding: new kit.Padding(56, 56, 56, 56) });
}

// Selects a gym's marker on the map beside the name that was clicked.
function focusGym(gymId, dialog) {
  const id = dialog?.id === "gym" ? "gym-map" : dialog?.id === "merge" ? "merge-map" : "gyms-map";
  const entry = apple.maps.get(id);
  const marker = entry?.markers.get(gymId);
  if (!marker) return;
  entry.map.selectedAnnotation = marker;
  entry.map.setCenterAnimated(marker.coordinate);
  if (id === "gyms-map") $("gyms-map-side").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// ── Gyms ─────────────────────────────────────────────────────────────────────────────────

const gymsView = {
  claims: "pending", filter: "all", ready: false, claimSeq: 0, gymSeq: 0, issueSeq: 0,
  claimRows: [], gymRows: [], issueRows: [],
};
const CLAIMS_EMPTY = { pending: "No claims waiting.", approved: "No approved claims in the last 90 days.", declined: "No declined claims in the last 90 days." };

LOADERS.gyms = async () => {
  if (!gymsView.ready) {
    gymsView.ready = true;
    segmented($("gc-status"), gymsView.claims, (v) => { gymsView.claims = v; run(loadClaims); });
    segmented($("g-filter"), gymsView.filter, (v) => { gymsView.filter = v; run(loadGyms); });
    $("g-search").addEventListener("input", debounce(() => run(loadGyms), 250));
    renderNamesNote();
  }
  await ensurePlaces().catch(() => {}); // only for "Chicago, Illinois" labels
  await reloadGyms();
};
// Everything on the Gyms tab, after a change to a gym.
const reloadGyms = () => Promise.all([loadClaims(), loadIssues(), loadGyms()]);

function refreshGymsMap() {
  const gyms = [...gymsView.claimRows.map((c) => c.gym), ...gymsView.issueRows, ...gymsView.gymRows];
  run(() => showOnMap("gyms-map", gyms));
}

// The dashboard's row for one gym (admin_gyms finds a gym by its id), or null.
async function gymRow(id) {
  const rows = await rpc("admin_gyms", { q: id, filter: "all", page_size: 5 });
  return rows.find((r) => r.id === id) || null;
}

async function loadClaims() {
  const seq = ++gymsView.claimSeq;
  const status = gymsView.claims;
  const rows = await loadList("gc-list", null, () => seq === gymsView.claimSeq, () => rpc("admin_gym_claims", { status }));
  if (rows === undefined || seq !== gymsView.claimSeq) return;
  gymsView.claimRows = rows;
  if (status === "pending") setNavCount("gyms", rows.length, "claims");
  $("gc-list").replaceChildren(...(rows.length ? rows.map(claimCard) : [h("p", { class: "empty", text: CLAIMS_EMPTY[status] })]));
  await loadOurNames(rows.map((c) => c.gym));
  refreshGymsMap();
}

function claimCard(c) {
  const who = c.claimer;
  const pending = c.status === "pending";
  const name = personName(who);
  return h("article", { class: who.under_18 && pending ? "item alert" : "item" },
    h("div", { class: "item-head" },
      h("div", { class: "grow" }, gymBlock(c.gym, c.gym.place)),
      h("div", { class: "pills" },
        pending ? null : pill(capital(c.status), c.status === "declined"),
        c.gym.hidden_at ? pill("Gym hidden", true) : null)),
    who.under_18
      ? h("p", { class: "warn", role: "note" }, h("strong", { text: "Under 18. " }),
          "Their profile’s birth year says they’re under 18, and gym managers must be 18 or older, so this claim can’t be approved.")
      : null,
    h("dl", { class: "facts item-facts" },
      ...fact("Who", h("strong", { text: name }), who.handle && name !== `@${who.handle}` ? ` @${who.handle}` : "",
        h("span", { class: "sub" }, `Profile since ${dayYear.format(new Date(who.created_at))}`,
          who.suspended_at ? " · " : "", who.suspended_at ? h("span", { class: "error", text: "Suspended" }) : null)),
      ...fact("Role", c.role),
      ...fact("Contact", c.contact.includes("@") ? h("a", { href: `mailto:${c.contact}`, text: c.contact }) : outLink(c.contact)),
      c.note ? fact("Their note", c.note) : [],
      ...fact("18 or older", c.adult_confirmed_at
        ? `Confirmed ${dayYear.format(new Date(c.adult_confirmed_at))}`
        : h("span", { class: "error", text: "Not confirmed (claimed before the check)" })),
      ...fact("Trains here", who.trains_here ? "Yes, they train here" : "No"),
      ...fact("The gym", `${plural(c.gym.members, "member", "members")} · ${plural(c.gym.managers, "manager", "managers")}`),
      ...fact("Sent", `${dayYear.format(new Date(c.created_at))} (${ago(c.created_at)})`),
      pending ? [] : fact(capital(c.status), dayYear.format(new Date(c.decided_at)),
        c.decision_note ? h("span", { class: "sub", text: `Note: ${c.decision_note}` }) : null)),
    h("div", { class: "row" },
      pending ? h("button", {
        class: "primary", type: "button", text: "Approve…", disabled: who.under_18,
        title: who.under_18 ? "Gym managers must be 18 or older" : null,
        onclick: () => run(() => decideClaim(c, true)),
      }) : null,
      pending ? h("button", { class: "danger", type: "button", text: "Decline…", onclick: () => run(() => decideClaim(c, false)) }) : null,
      h("button", { class: "ghost", type: "button", text: "Profile", onclick: () => run(() => openProfile(who.user_id)) })));
}

async function decideClaim(c, approve) {
  const who = c.claimer.handle ? `@${c.claimer.handle}` : personName(c.claimer);
  const note = noteField("Note", "Optional; only moderators see it");
  const ok = await actDialog({
    title: approve ? `Make ${who} a manager?` : `Decline ${who}’s claim?`,
    body: [
      h("p", {}, approve ? "Of " : "To run ", gymName(c.gym), ` (${c.gym.place || "no city"}), as “${c.role}”.`,
        approve ? " They can then edit its page: the description, website, Instagram and official club." : ""),
      note.el,
      willRead("They’ll get a notification:", approve
        ? "You can now edit your gym's page in Gloaton."
        : "We couldn't confirm you run this gym, so we haven't added you as a manager."),
    ],
    okLabel: approve ? "Approve" : "Decline",
    danger: !approve,
  });
  if (!ok) return;
  await rpc("admin_decide_gym_claim", { claim: c.id, approve, note: note.value() });
  toast(approve ? `${who} is a manager now` : `Declined ${who}’s claim`);
  await reloadGyms();
}

// The gym list: gyms in use that aren't in our list, or whose entry is gone from its latest
// monthly load (admin_gym_list_issues, up to 200). Each can be linked to its entry, or merged into
// the gym that already has it.
const ISSUES = { not_linked: "Not in our gym list", gone: "Gone from the latest gym list" };

async function loadIssues() {
  const seq = ++gymsView.issueSeq;
  const rows = await loadList("gl-list", "gl-note", () => seq === gymsView.issueSeq, () => rpc("admin_gym_list_issues").catch((e) => {
    // PostgREST can't find the function: this part is out before its database update.
    throw e?.code === "PGRST202" ? new ApiError("gym_list_not_live", e.status, e.code) : e;
  }));
  if (rows === undefined || seq !== gymsView.issueSeq) return;
  gymsView.issueRows = rows;
  $("gl-note").textContent = !rows.length ? "" : `${plural(rows.length, "gym", "gyms")}${rows.length === 200 ? " (the first 200)" : ""}, the most members first.`;
  $("gl-list").replaceChildren(table([
    { label: "Gym", class: "gym-cell", cell: (g) => gymBlock(g, placeLabel(g.place_id, null)) },
    { label: "Issue", cell: (g) => (g.issue === "gone" ? h("span", { class: "error", text: ISSUES.gone }) : ISSUES[g.issue] || g.issue) },
    { label: "Members", num: true, cell: (g) => n(g.members) },
    { label: "", class: "nowrap", cell: (g) => h("button", { class: "ghost small", type: "button", text: "Link…", onclick: () => run(() => startLink(g)) }) },
  ], rows, {
    empty: "Nothing to link: every gym in use is in our gym list.",
    onRow: (g) => run(() => openGymById(g.id)),
  }));
  await loadOurNames(rows);
  refreshGymsMap();
}

async function loadGyms() {
  const seq = ++gymsView.gymSeq;
  const q = $("g-search").value.trim();
  const rows = await loadList("g-list", "g-note", () => seq === gymsView.gymSeq,
    () => rpc("admin_gyms", { q, filter: gymsView.filter, page_size: 100 }));
  if (rows === undefined || seq !== gymsView.gymSeq) return;
  gymsView.gymRows = rows;
  const [one, many] = { all: ["gym", "gyms"], managed: ["managed gym", "managed gyms"], hidden: ["hidden gym", "hidden gyms"] }[gymsView.filter];
  $("g-note").textContent = !rows.length ? "" : `${plural(rows.length, one, many)}${rows.length === 100 ? " (the first 100)" : ""}${q ? " found" : ""}, the most members first.`;
  $("g-list").replaceChildren(table([
    { label: "Gym", class: "gym-cell", cell: (g) => gymBlock(g, placeLabel(g.place_id, g.place)) },
    { label: "Members", num: true, cell: (g) => n(g.members) },
    { label: "Managers", cell: (g) => (g.managers.length
        ? h("div", { class: "chips" }, g.managers.map((m) => managerChip(g, m)))
        : h("span", { class: "muted", text: "None" })) },
    { label: "Claims", num: true, cell: (g) => (g.pending_claims ? h("strong", { text: n(g.pending_claims) }) : "0") },
    { label: "Clubs", num: true, cell: (g) => n(g.clubs) },
    { label: "Coaches", num: true, cell: (g) => n(g.coaches) },
    { label: "Events", num: true, cell: (g) => n(g.upcoming_events) },
    { label: "", class: "nowrap", cell: (g) => [
        g.hidden_at ? pill("Hidden", true) : null,
        g.unused_since ? pill("Unused") : null,
        h("button", { class: "ghost small", type: "button", text: "Merge…", onclick: () => run(() => startMerge(g)) }),
      ] },
  ], rows, {
    empty: q ? "No gym matches." : gymsView.filter === "all" ? "No gyms yet." : `No ${many}.`,
    onRow: (g) => run(() => openGym(g)),
  }));
  await loadOurNames(rows);
  refreshGymsMap();
}

function managerChip(g, m) {
  const label = m.handle ? `@${m.handle}` : personName(m);
  return h("span", { class: "chip" },
    h("button", { class: "plain", type: "button", text: label, title: "Profile", onclick: () => run(() => openProfile(m.user_id)) }),
    m.under_18 ? h("span", { class: "error", text: "Under 18", title: "Their birth year now says they’re under 18" }) : null,
    m.suspended_at ? h("span", { class: "error", text: "Suspended" }) : null,
    h("button", { class: "plain danger-text", type: "button", text: "Remove", "aria-label": `Remove ${label} as a manager`,
                  onclick: () => run(() => removeManager(g, m)) }));
}

async function removeManager(g, m) {
  const who = m.handle ? `@${m.handle}` : personName(m);
  const note = noteField("Note", "Optional; only moderators see it");
  const ok = await actDialog({
    title: `Remove ${who} as a manager?`,
    body: [
      h("p", {}, "Of ", gymName(g), ` (${placeLabel(g.place_id, g.place)}). They can’t edit its page any more. `,
        "They aren’t sent a notification, and they could ask again with a new claim."),
      note.el,
    ],
    okLabel: "Remove",
    danger: true,
  });
  if (!ok) return;
  await rpc("admin_remove_gym_manager", { gym: g.id, person: m.user_id, note: note.value() });
  if ($("gym").open) $("gym").close();
  toast(`Removed ${who}`);
  await loadGyms();
}

async function openGymById(id) {
  const g = await gymRow(id);
  if (!g) throw new ApiError("bad_gym");
  await openGym(g);
}

async function openGym(g) {
  await loadOurNames([g]);
  const our = ours.gyms.get(g.id); // undefined until the gym list's database update is live
  const copy = (value) => h("button", { class: "plain", type: "button", text: "Copy",
    onclick: () => navigator.clipboard.writeText(value).then(() => toast("Copied")) });
  $("gym-title").replaceChildren(gymName(g));
  $("gym-facts").replaceChildren(
    ...fact("Where", gymAddress(g), placeLabel(g.place_id, g.place), " · ", appleLink(g)),
    ...fact("Name", gymSource(g)),
    ...(our ? fact("Our gym list", our.list_gone
      ? h("span", { class: "error", text: "Linked, but gone from the latest gym list" })
      : our.listed ? "Linked" : "Not linked") : []),
    ...fact("Apple place ID", g.apple_place_id ? [h("code", { text: g.apple_place_id }), " ", copy(g.apple_place_id)] : "Not on Apple Maps"),
    ...fact("Gym id", h("code", { text: g.id }), " ", copy(g.id)),
    ...fact("Members", `${n(g.members)} (not counting hidden or suspended profiles)`),
    ...fact("Managers", g.managers.length ? h("div", { class: "chips" }, g.managers.map((m) => managerChip(g, m))) : "None"),
    ...fact("Claims waiting", n(g.pending_claims)),
    ...fact("Named by", `${plural(g.clubs, "club", "clubs")} · ${plural(g.upcoming_events, "upcoming event", "upcoming events")} · ${plural(g.coaches, "coach", "coaches")}`),
    ...fact("Description", g.description || "—"),
    ...fact("Website", g.website ? outLink(g.website) : "—"),
    ...fact("Instagram", g.instagram ? outLink(`https://www.instagram.com/${g.instagram}/`, `@${g.instagram}`) : "—"),
    ...fact("Official club", g.official_club?.name || "—"),
    ...fact("First picked by", g.first_picked_by ? `@${g.first_picked_by}` : "—"),
    ...fact("Added", `${dayYear.format(new Date(g.created_at))} (${ago(g.created_at)})`),
    ...(g.hidden_at ? fact("Hidden", h("span", { class: "error", text: `Since ${dayYear.format(new Date(g.hidden_at))}` })) : []),
    ...(g.unused_since ? fact("Unused", `Since ${dayYear.format(new Date(g.unused_since))}: nothing names it, so it’s deleted after 30 days`) : []),
  );
  $("gym-actions").replaceChildren(...[
    h("button", { class: "ghost", type: "button", text: "Merge into another gym…", onclick: () => { $("gym").close(); run(() => startMerge(g)); } }),
    our && (!our.listed || our.list_gone)
      ? h("button", { class: "ghost", type: "button", text: our.listed ? "Link to another entry…" : "Link to our gym list…",
                      onclick: () => { $("gym").close(); run(() => startLink(g)); } })
      : null,
    our?.listed ? h("button", { class: "danger", type: "button", text: "Unlink from our gym list…", onclick: () => run(() => unlinkGym(g)) }) : null,
  ].filter(Boolean));
  if (!$("gym").open) $("gym").showModal();
  run(() => showOnMap("gym-map", [g]));
}

// Linking a gym to its entry in our gym list: search the list near the gym's city, pick the entry,
// then Link with an optional note. An entry another gym already uses can't be linked twice
// (already_linked): the two are one gym, so the sheet offers to merge them instead.
const linking = { gym: null, seq: 0, ready: false };

function startLink(g) {
  if (!linking.ready) {
    linking.ready = true;
    $("link-search").addEventListener("input", debounce(() => run(findListEntries), 250));
  }
  linking.gym = g;
  $("link-gym").replaceChildren(h("div", {}, gymBlock(g, placeLabel(g.place_id, g.place))));
  $("link-search").value = "";
  $("link-note").textContent = "";
  $("link-results").replaceChildren();
  if (!$("link").open) $("link").showModal();
  $("link-search").focus();
  // With no words, the entries nearest the city's centre, the ones people use first.
  return findListEntries();
}

async function findListEntries() {
  const g = linking.gym;
  const seq = ++linking.seq;
  const q = $("link-search").value.trim();
  const rows = await rpc("search_gyms", { query: q, near: g.place_id, max_results: 25 });
  if (seq !== linking.seq) return;
  const near = placeLabel(g.place_id, g.place);
  $("link-note").textContent = rows.length
    ? `In our gym list near ${near}: the ones people train at first, then the nearest to the centre.`
    : q ? `Nothing in our gym list near ${near} matches.` : `Our gym list has nothing near ${near}.`;
  $("link-results").replaceChildren(...rows.map((r) => {
    const current = r.gym_id === g.id;
    const taken = !!r.gym_id && !current;
    return h("div", { class: "pick" },
      h("span", { class: "grow" },
        h("span", { class: "gym-name", text: r.name }),
        h("span", { class: "sub", text: [r.address, r.members ? plural(r.members, "member", "members") : null].filter(Boolean).join(" · ") || "No address" }),
        current ? h("span", { class: "sub", text: "This gym’s entry now" })
          : taken ? h("span", { class: "sub", text: "Another gym already uses this entry" }) : null),
      current ? null : taken
        ? h("button", { class: "ghost small", type: "button", text: "Merge…", title: "Merge this gym and the one that uses the entry",
                        onclick: () => run(() => mergeFromLink(g, r.gym_id)) })
        : h("button", { class: "primary small", type: "button", text: "Link…", onclick: () => run(() => linkGym(g, r)) }));
  }));
}

async function linkGym(g, entry) {
  const our = ours.gyms.get(g.id);
  const note = noteField("Note", "Optional; only moderators see it");
  const ok = await actDialog({
    title: "Link this gym to our gym list?",
    body: [
      h("dl", { class: "facts" },
        ...fact("Gym", gymName(g), h("span", { class: "sub", text: placeLabel(g.place_id, g.place) })),
        ...fact("Entry", h("strong", { text: entry.name }), entry.address ? h("span", { class: "sub", text: entry.address }) : null)),
      h("p", { text: "It takes the entry’s name, address and point, and each monthly load of the list keeps them up to date. "
        + `A name its managers chose still shows first.${our?.listed ? " It stops using the entry it has now." : ""} `
        + "Its Apple place ID, members, clubs and page don’t change." }),
      note.el,
    ],
    okLabel: "Link",
  });
  if (!ok) return;
  try {
    await rpc("admin_link_gym", { gym: g.id, list_entry: entry.list_id, note: note.value() });
  } catch (e) {
    // Another gym took the entry since the search: show it again, with Merge… this time.
    if (e.message === "already_linked") run(findListEntries);
    throw e;
  }
  $("link").close();
  toast(`Linked to ${entry.name}`);
  await reloadGyms();
}

// The gym being linked and the gym that already has the entry are the same place: merge them,
// starting with the one being linked as the duplicate ("Swap them" turns that round).
async function mergeFromLink(g, otherId) {
  const [from, into] = await Promise.all([gymRow(g.id), gymRow(otherId)]);
  if (!from || !into) throw new ApiError("bad_gym");
  $("link").close();
  await loadOurNames([from, into]);
  startMerge(from, into);
}

async function unlinkGym(g) {
  const note = noteField("Note", "Optional; only moderators see it");
  const ok = await actDialog({
    title: "Unlink this gym from our gym list?",
    body: [
      h("p", {}, gymName(g), ` (${placeLabel(g.place_id, g.place)}).`),
      h("p", { text: g.apple_place_id
        ? "It’s on Apple Maps, so it keeps its Apple place ID but loses the name, address and point from our gym list. A name its managers chose stays."
        : "It isn’t on Apple Maps, so it keeps the name, address and point it has now, but the monthly load of the list stops updating them." }),
      note.el,
    ],
    okLabel: "Unlink",
    danger: true,
  });
  if (!ok) return;
  await rpc("admin_unlink_gym", { gym: g.id, note: note.value() });
  if ($("gym").open) $("gym").close();
  toast("Unlinked");
  await reloadGyms();
}

// Merging: pick the gym to keep, look at both, then merge. The duplicate goes away.
const merging = { from: null, into: null, seq: 0, ready: false };

// With `into`, straight to the review of those two.
function startMerge(g, into) {
  if (!merging.ready) {
    merging.ready = true;
    $("merge-search").addEventListener("input", debounce(() => run(() => findMergeTargets($("merge-search").value.trim())), 250));
    $("merge-back").addEventListener("click", () => run(() => startMerge(merging.from)));
    $("merge-swap").addEventListener("click", () => reviewMerge(merging.into, merging.from));
    $("merge-ok").addEventListener("click", () => run(mergeNow));
  }
  merging.from = g;
  merging.into = null;
  $("merge-dup").replaceChildren(h("span", { class: "grow" }, gymPick(g)));
  $("merge-search").value = "";
  $("merge-results").replaceChildren();
  $("merge-note").value = "";
  $("merge-pick").hidden = false;
  $("merge-review").hidden = true;
  if (!$("merge").open) $("merge").showModal();
  if (into) return reviewMerge(g, into);
  $("merge-search").focus();
  // Duplicates are usually in the same city, so start with those.
  return findMergeTargets(g.place_id, true);
}

const gymPick = (g) => [
  ...gymBlock(g, placeLabel(g.place_id, g.place)),
  h("span", { class: "sub", text: `${plural(g.members, "member", "members")} · ${plural(g.managers.length, "manager", "managers")} · ${plural(g.clubs, "club", "clubs")} · ${plural(g.coaches, "coach", "coaches")}${g.hidden_at ? " · hidden" : ""}` }),
];

async function findMergeTargets(q, sameCity) {
  const seq = ++merging.seq;
  const rows = q ? await rpc("admin_gyms", { q, filter: "all", page_size: 30 }) : [];
  if (seq !== merging.seq) return;
  const options = rows.filter((r) => r.id !== merging.from.id);
  $("merge-results").replaceChildren(
    ...(sameCity && options.length ? [h("p", { class: "muted small", text: `Other gyms in ${placeLabel(merging.from.place_id, merging.from.place)}:` })] : []),
    ...(options.length
      ? options.map((r) => h("div", { class: "pick" }, h("span", { class: "grow" }, gymPick(r)),
          h("button", { class: "ghost small", type: "button", text: "Keep this one", onclick: () => reviewMerge(merging.from, r) })))
      : [h("p", { class: "muted small", text: q ? (sameCity ? "No other gyms in the same city. Search for one." : "No other gym matches.") : "" })]));
  await loadOurNames([merging.from, ...options]);
  if (seq !== merging.seq) return;
  await showOnMap("merge-map", [merging.from, ...options]);
}

function reviewMerge(from, into) {
  merging.seq += 1; // a search still loading doesn't redraw the map under the review
  merging.from = from;
  merging.into = into;
  $("merge-from").replaceChildren(...gymPick(from));
  $("merge-into").replaceChildren(...gymPick(into));
  $("merge-pick").hidden = true;
  $("merge-review").hidden = false;
  run(() => showOnMap("merge-map", [from, into]));
}

async function mergeNow() {
  const button = $("merge-ok");
  button.disabled = true;
  try {
    await rpc("admin_merge_gyms", { from_gym: merging.from.id, into_gym: merging.into.id, note: $("merge-note").value.trim() || null });
  } finally {
    button.disabled = false;
  }
  $("merge").close();
  toast("Merged");
  await reloadGyms();
}

// ── Coaches ──────────────────────────────────────────────────────────────────────────────

const coachesView = { apps: "pending", filter: "verified", ready: false, appSeq: 0, coachSeq: 0 };
const APPS_EMPTY = {
  pending: "No applications waiting.", approved: "No approved applications in the last 90 days.",
  declined: "No declined applications in the last 90 days.", all: "No applications in the last 90 days.",
};
const MODES = { in_person: "In person", online: "Online" };
// The badge's end date as the coach's notification writes it (private.badge_date: "4 Dec 2027", UTC).
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const badgeDate = (d) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

LOADERS.coaches = async () => {
  if (!coachesView.ready) {
    coachesView.ready = true;
    segmented($("ca-status"), coachesView.apps, (v) => { coachesView.apps = v; run(loadApplications); });
    segmented($("co-filter"), coachesView.filter, (v) => { coachesView.filter = v; run(loadCoaches); });
    $("co-search").addEventListener("input", debounce(() => run(loadCoaches), 250));
  }
  await Promise.all([loadApplications(), loadCoaches()]);
};

async function loadApplications() {
  const seq = ++coachesView.appSeq;
  const status = coachesView.apps;
  const rows = await loadList("ca-list", null, () => seq === coachesView.appSeq,
    () => rpc("admin_coach_applications", { status: status === "all" ? null : status, page_size: 100 }));
  if (rows === undefined || seq !== coachesView.appSeq) return;
  if (status === "pending") setNavCount("coaches", rows.length, "applications");
  $("ca-list").replaceChildren(...(rows.length ? rows.map(applicationCard) : [h("p", { class: "empty", text: APPS_EMPTY[status] })]));
}

const hasBadge = (c) => !!c.verified_until && new Date(c.verified_until) > new Date();

function applicationCard(a) {
  const c = a.coach;
  const pending = a.status === "pending";
  return h("article", { class: "item" },
    h("div", { class: "item-head" },
      h("div", { class: "grow" }, h("strong", { text: personName(c) }),
        h("span", { class: "sub", text: [c.handle ? `@${c.handle}` : null, c.email, c.place].filter(Boolean).join(" · ") })),
      h("div", { class: "pills" },
        pending ? null : pill(capital(a.status), a.status === "declined"),
        c.suspended_at ? pill("Suspended", true) : null,
        c.has_section ? null : pill("No coach section", true),
        c.hidden_at ? pill("Section hidden", true) : null,
        hasBadge(c) ? pill(`Verified until ${dayYear.format(new Date(c.verified_until))}`) : null,
        a.applications > 1 ? pill(`${n(a.applications)} applications`) : null)),
    pending && !c.has_section
      ? h("p", { class: "warn", role: "note" }, h("strong", { text: "No coach section. " }),
          "They’ve removed it, so there’s nothing to put a badge on. Decline this, or wait for them to add it again.")
      : null,
    h("dl", { class: "facts item-facts" },
      ...fact("Credential", h("strong", { text: a.credential })),
      ...fact("Issued by", a.issuer),
      ...fact("Check it at", outLink(a.evidence_url)),
      a.note ? fact("Their note", a.note) : [],
      ...fact("Sent", `${dayYear.format(new Date(a.created_at))} (${ago(a.created_at)})`),
      c.has_section ? fact("Their section", c.headline,
        c.credentials ? h("span", { class: "sub", text: `Credentials, as they put it: ${c.credentials}` }) : null,
        c.website || c.instagram ? h("span", { class: "sub" },
          c.website ? outLink(c.website) : null, c.website && c.instagram ? " · " : null,
          c.instagram ? outLink(`https://www.instagram.com/${c.instagram}/`, `@${c.instagram}`) : null) : null) : [],
      pending ? [] : fact(capital(a.status), `${dayYear.format(new Date(a.decided_at))}${a.decided_by ? ` by ${a.decided_by}` : ""}`,
        a.decision_note ? h("span", { class: "sub", text: `Note sent: ${a.decision_note}` }) : null)),
    h("div", { class: "row" },
      pending ? h("button", {
        class: "primary", type: "button", text: "Approve…", disabled: !c.has_section,
        title: c.has_section ? null : "They have no coach section", onclick: () => run(() => decideApplication(a, true)),
      }) : null,
      pending ? h("button", { class: "danger", type: "button", text: "Decline…", onclick: () => run(() => decideApplication(a, false)) }) : null,
      !pending && hasBadge(c) ? h("button", { class: "danger", type: "button", text: "Revoke badge…", onclick: () => run(() => revokeBadge(c)) }) : null,
      h("button", { class: "ghost", type: "button", text: "Profile", onclick: () => run(() => openProfile(c.user_id)) })));
}

async function decideApplication(a, approve) {
  const c = a.coach;
  const who = c.handle ? `@${c.handle}` : personName(c);
  const note = noteField("Note to the coach", "Optional; it goes in their notification");
  const preview = willRead("They’ll get a notification:", "");
  const wording = h("input", { value: a.credential, maxlength: "120", autocomplete: "off", spellcheck: "false" });
  const months = h("input", { type: "number", min: "1", max: "24", step: "1", value: "12", inputmode: "numeric" });
  const monthsOk = () => /^[0-9]+$/.test(months.value) && Number(months.value) >= 1 && Number(months.value) <= 24;
  const until = () => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + Number(months.value)); return d; };
  const update = () => {
    const extra = note.value() ? ` ${note.value()}` : "";
    preview.lastChild.textContent = approve
      ? `“You're a Verified Coach until ${monthsOk() ? badgeDate(until()) : "…"}.${extra}”`
      : `“We couldn't verify your credential.${extra}”`;
  };
  for (const input of [note.input, wording, months]) input.addEventListener("input", update);
  update();
  const ok = await actDialog({
    title: approve ? `Give ${who} the Verified badge?` : `Decline ${who}’s application?`,
    body: approve
      ? [h("p", { text: "Their coach section shows the badge in these words, and while they’re taking athletes they’re listed in the Coaches directory and on their gym’s page." }),
         h("label", { class: "field" }, "Badge wording (what the badge says)", wording),
         h("label", { class: "field" }, "Months (1–24)", months),
         note.el, preview]
      : [h("p", { text: `For “${a.credential}” from ${a.issuer}. ${c.has_section ? "Their coach section stays, marked “Not checked”, and they" : "They"} can apply again.` }),
         note.el, preview],
    okLabel: approve ? "Approve" : "Decline",
    danger: !approve,
    valid: approve ? () => wording.value.trim().length >= 1 && wording.value.trim().length <= 120 && monthsOk() : null,
  });
  if (!ok) return;
  await rpc("admin_decide_coach_application", approve
    ? { application: a.id, approve: true, credential_label: wording.value.trim(), months: Number(months.value), note: note.value() }
    : { application: a.id, approve: false, note: note.value() });
  toast(approve ? `${who} is a Verified Coach now` : `Declined ${who}’s application`);
  await Promise.all([loadApplications(), loadCoaches()]);
}

async function revokeBadge(c) {
  const who = c.handle ? `@${c.handle}` : personName(c);
  const note = noteField("Note to the coach", "Optional; it goes in their notification");
  const preview = willRead("They’ll get a notification:", "Your Verified badge was removed.");
  note.input.addEventListener("input", () => {
    preview.lastChild.textContent = `“Your Verified badge was removed.${note.value() ? ` ${note.value()}` : ""}”`;
  });
  const ok = await actDialog({
    title: `Take ${who}’s Verified badge away?`,
    body: [
      h("p", { text: `“${c.verified_credential}”, until ${dayYear.format(new Date(c.verified_until))}. Their coach section stays, marked “Not checked”, and they leave the Coaches directory. They can apply again.` }),
      note.el, preview,
    ],
    okLabel: "Revoke badge",
    danger: true,
  });
  if (!ok) return;
  await rpc("admin_revoke_coach_badge", { person: c.user_id, note: note.value() });
  toast(`Took ${who}’s badge away`);
  await Promise.all([loadCoaches(), loadApplications()]);
}

function badgeCell(c) {
  if (!hasBadge(c)) return h("span", { class: "muted", text: c.verified_until ? "Ended" : "Not checked" });
  const days = Math.ceil((new Date(c.verified_until) - Date.now()) / 86400000);
  return [c.verified_credential,
    h("span", { class: "sub" }, `Until ${dayYear.format(new Date(c.verified_until))}`,
      days <= 30 ? h("span", { class: "error", text: ` · ends in ${plural(days, "day", "days")}` }) : null)];
}

async function loadCoaches() {
  const seq = ++coachesView.coachSeq;
  const q = $("co-search").value.trim();
  const rows = await loadList("co-list", "co-note", () => seq === coachesView.coachSeq,
    () => rpc("admin_coaches", { q, filter: coachesView.filter, page_size: 100 }));
  if (rows === undefined || seq !== coachesView.coachSeq) return;
  await loadOurNames(rows.map((c) => c.gym));
  if (seq !== coachesView.coachSeq) return;
  const [one, many, order] = {
    verified: ["verified coach", "verified coaches", "the badge ending soonest first"],
    all: ["coach section", "coach sections", "the newest first"],
    hidden: ["hidden coach section", "hidden coach sections", "the newest first"],
  }[coachesView.filter];
  $("co-note").textContent = !rows.length ? "" : `${plural(rows.length, one, many)}${rows.length === 100 ? " (the first 100)" : ""}${q ? " matching" : ""}, ${order}.`;
  $("co-list").replaceChildren(table([
    { label: "Coach", cell: (c) => [personName(c), h("span", { class: "sub", text: [c.handle ? `@${c.handle}` : null, c.email].filter(Boolean).join(" · ") })] },
    { label: "Section", cell: (c) => [c.headline,
        h("span", { class: "sub", text: [c.modes.map((m) => MODES[m] || m).join(", "), c.accepting ? null : "Not taking athletes"].filter(Boolean).join(" · ") })] },
    { label: "Badge", cell: badgeCell },
    { label: "Athletes", num: true, cell: (c) => [n(c.athletes), c.requests ? h("span", { class: "sub", text: `${n(c.requests)} asking` }) : null] },
    { label: "Gym", cell: (c) => {
        if (!c.gym) return "—";
        // No Apple map here, so only our names: Apple's would need one.
        const name = shownPlace(c.gym, false)?.name;
        return [name || c.gym.place || "—", h("span", { class: "sub" }, name && c.gym.place ? `${c.gym.place} · ` : "", appleLink(c.gym))];
      } },
    { label: "", class: "nowrap", cell: (c) => [
        c.hidden_at ? pill("Section hidden", true) : null,
        c.suspended_at ? pill("Suspended", true) : null,
        c.profile_hidden_at ? pill("Profile hidden", true) : null,
        c.under_18 ? pill("Under 18", true) : null,
        c.pending_application ? pill("Applying") : null,
        hasBadge(c) ? h("button", { class: "ghost small", type: "button", text: "Revoke badge…", onclick: () => run(() => revokeBadge(c)) }) : null,
      ] },
  ], rows, {
    empty: q ? "No coach matches." : { verified: "No verified coaches.", all: "No coach sections yet.", hidden: "No hidden coach sections." }[coachesView.filter],
    onRow: (c) => run(() => openProfile(c.user_id)),
  }));
}

// ── Near Me ──────────────────────────────────────────────────────────────────────────────
// 2.3: each metro's counts against the bar (admin_discovery) and the switch that turns its map on
// or off (admin_set_discovery). Counts and metro names only, so no Apple map is needed here. The bar
// comes from the database, which keeps it in one place. Until that database update is live, the tab
// says so and nothing else.

const nearMe = { filter: "all", ready: false, seq: 0, bar: {}, rows: [], busy: new Set() };
const METRO_FILTERS = { all: () => true, on: (m) => m.discovery_enabled, bar: (m) => m.meets_bar };

LOADERS["near-me"] = async () => {
  if (!nearMe.ready) {
    nearMe.ready = true;
    segmented($("nm-filter"), nearMe.filter, (v) => { nearMe.filter = v; renderMetros(); });
    $("nm-search").addEventListener("input", debounce(renderMetros, 150));
  }
  await ensurePlaces().catch(() => {}); // only for "Chicago, Illinois" labels
  await loadMetros();
};

async function loadMetros() {
  const seq = ++nearMe.seq;
  const data = await loadList("nm-list", "nm-note", () => seq === nearMe.seq, () => rpc("admin_discovery").catch((e) => {
    // PostgREST can't find the function: this tab is out before its database update.
    throw e?.code === "PGRST202" ? new ApiError("near_me_not_live", e.status, e.code) : e;
  }));
  if (seq !== nearMe.seq) return;
  const ok = data !== undefined;
  for (const id of ["nm-about", "nm-controls", "nm-key"]) $(id).hidden = !ok;
  if (!ok) {
    nearMe.rows = [];
    $("nm-tiles").replaceChildren();
    $("nm-asof").textContent = "";
    return;
  }
  nearMe.bar = data.bar || {};
  nearMe.rows = data.metros || [];
  $("nm-asof").textContent = data.as_of ? `As of ${stamp.format(new Date(data.as_of))}` : "";
  $("nm-bar").textContent = `The bar: ${barText(nearMe.bar)}.`;
  renderMetros();
}

const gymsText = (count) => plural(count, "listed gym", "listed gyms");
const coachesText = (count) => plural(count, "verified coach at a gym", "verified coaches at gyms");
const barText = (bar) => [bar.listed_gyms == null ? null : gymsText(bar.listed_gyms),
  bar.verified_coaches_at_gyms == null ? null : coachesText(bar.verified_coaches_at_gyms)].filter(Boolean).join(" and ") || "none set";
const metroTitle = (m) => placeLabel(m.place_id, m.name);

// A count against the bar, "3 / 5", with a tick once it's there.
function against(value, bar) {
  if (bar == null) return n(value);
  return h("span", { class: value >= bar ? "vs met" : "vs" },
    h("strong", { text: n(value) }), h("span", { class: "muted", text: ` / ${n(bar)}` }));
}

function renderNearMeTiles() {
  const rows = nearMe.rows;
  const on = rows.filter((m) => m.discovery_enabled);
  const meets = rows.filter((m) => m.meets_bar);
  const waiting = meets.filter((m) => !m.discovery_enabled).length;
  const people = rows.reduce((sum, m) => sum + (m.profiles || 0), 0);
  const peopleOn = on.reduce((sum, m) => sum + (m.profiles || 0), 0);
  $("nm-tiles").replaceChildren(...[
    ["Map on", on.length, `Of ${plural(rows.length, "metro", "metros")}`],
    ["Meet the bar", meets.length, waiting ? `${n(waiting)} not on yet` : meets.length ? "All of them on" : "None yet"],
    ["On, below the bar", on.filter((m) => !m.meets_bar).length, "They stay on until turned off"],
    ["Profiles in a metro that’s on", peopleOn,
     people ? `${pct(peopleOn, people)} of ${plural(people, "profile", "profiles")} with a home metro` : "No profiles with a home metro"],
  ].map(([label, value, sub]) => h("div", { class: "tile" },
    h("span", { class: "tile-label", text: label }), h("span", { class: "tile-value", text: n(value) }), h("span", { class: "tile-sub", text: sub }))));
}

function renderMetros() {
  renderNearMeTiles();
  const q = $("nm-search").value.trim().toLowerCase();
  const bar = nearMe.bar;
  const rows = nearMe.rows.filter(METRO_FILTERS[nearMe.filter])
    .filter((m) => !q || [metroTitle(m), m.place_id].some((t) => (t || "").toLowerCase().includes(q)));
  const [one, many] = {
    all: ["metro", "metros"], on: ["metro with the map on", "metros with the map on"],
    bar: ["metro that meets the bar", "metros that meet the bar"],
  }[nearMe.filter];
  $("nm-note").textContent = rows.length ? `${plural(rows.length, one, many)}${q ? " found" : ""}, the busiest first.` : "";
  // Re-rendering replaces the switches, so put focus back on the one that had it.
  const focused = document.activeElement?.closest?.("#nm-list .switch")?.dataset.place;
  $("nm-list").replaceChildren(table([
    { label: "Metro", cell: (m) => [h("strong", { text: metroTitle(m) }), " ", m.meets_bar ? h("span", { class: "pill good", text: "Meets the bar" }) : null,
        h("span", { class: "sub", text: m.place_id })] },
    { label: "Listed gyms", num: true, cell: (m) => against(m.listed_gyms, bar.listed_gyms) },
    { label: "Coaches at a gym", num: true, cell: (m) => against(m.verified_coaches_at_gyms, bar.verified_coaches_at_gyms) },
    { label: "Verified coaches", num: true, cell: (m) => n(m.verified_coaches) },
    { label: "Events, 30 days", num: true, cell: (m) => n(m.public_events_30d) },
    { label: "Races", num: true, cell: (m) => [n(m.upcoming_races),
        m.upcoming_races ? h("span", { class: "sub", text: `${n(m.races_with_venue)} with a venue` }) : null] },
    { label: "Profiles", num: true, cell: (m) => n(m.profiles) },
    { label: "Map", class: "map-cell", cell: switchCell },
  ], rows, {
    empty: q ? "No metro matches." : { all: "No metros.", on: "The map isn’t on in any metro yet.", bar: "No metro meets the bar yet." }[nearMe.filter],
  }));
  if (focused) [...$("nm-list").querySelectorAll(".switch")].find((b) => b.dataset.place === focused)?.focus();
}

function switchCell(m) {
  const on = !!m.discovery_enabled;
  const changed = m.changed_at
    ? `${on ? "On" : "Off"} since ${dayYear.format(new Date(m.changed_at))}${m.changed_by ? ` · @${m.changed_by}` : ""}`
    : on ? "No change logged" : null;
  return h("div", { class: "switch-cell" },
    h("button", {
      class: "switch", type: "button", role: "switch", "aria-checked": String(on), "data-place": m.place_id,
      "aria-label": `Near Me’s map in ${metroTitle(m)}`, disabled: nearMe.busy.has(m.place_id),
      onclick: () => run(() => setMetro(m, !on)),
    }),
    h("span", {}, on ? "On" : "Off", changed ? h("span", { class: "sub", text: changed }) : null));
}

async function setMetro(m, enabled) {
  const bar = nearMe.bar;
  const counts = `${gymsText(m.listed_gyms)} (the bar is ${n(bar.listed_gyms)}) and ${coachesText(m.verified_coaches_at_gyms)} (the bar is ${n(bar.verified_coaches_at_gyms)})`;
  const ok = await actDialog({
    title: `Turn ${enabled ? "on" : "off"} Near Me’s map in ${metroTitle(m)}?`,
    body: enabled ? [
      h("p", { text: `Near Me in the 2.3 app then shows a map of ${m.name}, with pins for its listed gyms and for races with a venue, to people who live there and to anyone who looks at the area. Older apps don’t change.` }),
      m.meets_bar
        ? h("p", { text: `It meets the bar: ${counts}.` })
        : h("p", { class: "warn", role: "note" }, h("strong", { text: "Below the bar. " }),
            `It has ${counts}. Turn it on anyway only for a reason, such as App Review’s sample city.`),
      h("p", { class: "muted small", text: "No one is notified. The change is logged under your account, and the map stays on until someone turns it off." }),
    ] : [
      h("p", { text: `Near Me in ${m.name} goes back to a list, as everywhere the map isn’t on. Nothing is deleted, and it can be turned on again.` }),
      m.meets_bar ? h("p", { text: `It still meets the bar: ${counts}.` }) : null,
      h("p", { class: "muted small", text: "No one is notified. The change is logged under your account." }),
    ],
    okLabel: enabled ? "Turn on" : "Turn off",
    danger: !enabled,
  });
  if (!ok) return;
  nearMe.busy.add(m.place_id);
  renderMetros();
  try {
    const row = await rpc("admin_set_discovery", { place: m.place_id, enabled });
    const i = nearMe.rows.findIndex((x) => x.place_id === m.place_id);
    if (row && i >= 0) nearMe.rows[i] = row;
    toast(`Near Me’s map is ${(row?.discovery_enabled ?? enabled) ? "on" : "off"} in ${m.name}`);
  } catch (e) {
    if (e.message === "place_not_found" || e.message === "not_a_metro") run(loadMetros);
    throw e;
  } finally {
    nearMe.busy.delete(m.place_id);
    renderMetros();
  }
}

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

// Our countries, states and cities (the `places` table anyone can read), once per visit.
let placesLoad = null;
const ensurePlaces = () => (placesLoad ??= request("GET", "places?select=id,name,kind,parent_id&order=name.asc")
  .then((rows) => { for (const p of rows) ref.places.set(p.id, p); return rows; })
  .catch((e) => { placesLoad = null; throw e; }));
function placeTitle(p) {
  if (p.kind === "metro") return `${p.name}, ${ref.places.get(p.parent_id)?.name ?? ""}`;
  if (p.kind === "region") return `${p.name}, ${p.id.slice(0, 2).toUpperCase()}`;
  return p.name;
}
// "Chicago, Illinois" for a place id, or the name the server sent when the list isn't loaded.
const placeLabel = (id, name) => (ref.places.has(id) ? placeTitle(ref.places.get(id)) : name || id || "—");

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
    ensurePlaces(),
    refreshListPickers(),
  ]);
  ref.races = calendar.races;
  ref.events = calendar.events.filter((e) => !e.cancelled);

  const raceOption = (r) => h("option", { value: r.id, text: `${r.name} · ${dayRange(r.starts_on, r.ends_on)} · ${plural(r.entrants, "entrant", "entrants")}` });
  const eventOption = (e) => h("option", { value: e.id, text: `${e.title} · ${dayYear.format(new Date(e.starts_at))} · ${n(e.going)} going` });
  $("a-race").replaceChildren(h("option", { value: "", text: "Any race or none" }), ...ref.races.map(raceOption));
  $("a-event").replaceChildren(h("option", { value: "", text: "Any event or none" }), ...ref.events.map(eventOption));
  $("s-link-event").replaceChildren(h("option", { value: "", text: "Pick an event" }), ...ref.events.map(eventOption));
  const group = (label, kind) => h("optgroup", { label },
    places.filter((p) => p.kind === kind).map((p) => h("option", { value: p.id, text: placeTitle(p) })));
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
  gyms: LOADERS.gyms,
  coaches: LOADERS.coaches,
  "near-me": LOADERS["near-me"],
  history: loadHistory,
};

if (session) enter(); else showGate("email");
