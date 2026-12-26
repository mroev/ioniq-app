// Ioniq App: Oberfläche ohne Baukasten, Daten von /api/ioniq_app.
const $ = (s, r = document) => r.querySelector(s);
const CLIENT = location.origin + "/ioniq/";
const embedded = window.parent !== window;
const S = { tab: "auto", state: null, plan: null, shown: null, from: null, to: null, soc: null, socSet: false, arrival: null, when: "now", time: null, via: [], back: false, stay: 120, cruise: null, strategy: null, load: "", avoid: [], pause: [], sel: 0, about: {}, advice: null, old: null, exclude: [], pin: [], only: [], way: { sort: "ct", ops: [], all: false },
  view: "near", near: null, nearTs: 0, at: null, goal: 80, radius: 15, f: { sort: "score", open: true, free: false, kw: 0, ac: false, want: [], ops: [], all: false }, amen: { key: "", busy: "", sites: {} }, charges: null, history: null, settings: null, places: null, watch: null };

// ---------- Hilfen ----------
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const nf = (n, d = 0) => (n == null || Number.isNaN(+n) ? "–" : (+n).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }));
const pc = (v) => nf(v, v % 1 ? 1 : 0); // Akku in halben Prozenten
const eur = (n) => (n == null ? "–" : nf(n, 2) + "\u00a0€");
const tie = (h) => h.replace(/(\d) (%|km|ct|min|Uhr|°C|kWh|kW|m|€|h)(?![\wäöü])/g, "$1\u00a0$2"); // dasselbe für fertiges HTML
const firm = (t) => esc(t).replace(/(\d) (%|km|ct|min|Uhr)/g, "$1\u00a0$2"); // Zahl und Einheit bleiben in einer Zeile
const clock = (t) => new Date(t * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const day = (t) => { const d = new Date(t * 1000), n = new Date(), y = new Date(n - 864e5); return d.toDateString() === n.toDateString() ? "Heute" : d.toDateString() === y.toDateString() ? "Gestern" : d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" }); };
const dur = (m) => { m = Math.max(0, Math.round(m)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`; };
const ago = (m) => (m == null ? "" : m < 2 ? "gerade eben" : m < 90 ? `vor ${m} min` : m < 2880 ? `vor ${Math.round(m / 60)} Stunden` : `vor ${Math.round(m / 1440)} Tagen`);
const I = (p, f) => `<svg viewBox="0 0 24 24" fill="${f ? "currentColor" : "none"}" stroke="${f ? "none" : "currentColor"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ic = {
  user: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.500 20a6.500 6.500 0 0 1 13 0M16 4.800a3.500 3.500 0 0 1 0 6.400M18.500 14.500a6.500 6.500 0 0 1 3 5.500"/>'),
  car: I('<path d="M4 16v2M20 16v2M3 13l2-6a3 3 0 0 1 3-2h8a3 3 0 0 1 3 2l2 6v4H3zM3 13h18M7 15h.01M17 15h.01"/>'), route: I('<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5"/>'),
  bolt: I('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>', 1), more: I('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'), go: I('<path d="m9 5 7 7-7 7"/>'), x: I('<path d="M6 6l12 12M18 6 6 18"/>'),
  lock: I('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'), road: I('<path d="M7 3 4 21M17 3l3 18M12 4v3M12 11v3M12 18v3"/>'), search: I('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'), home: I('<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>'),
  pin: I('<path d="M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'), nav: I('<path d="M20 4 4 11l7 2 2 7z"/>', 1), bell: I('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4"/>'), euro: I('<path d="M18 6.5A7 7 0 1 0 18 17.500M4 10.500h9M4 13.500h9"/>'), leaf: I('<path d="M5 19c0-9 5-14 15-14 0 10-5 15-14 15M5 19c2-4 5-7 9-9"/>'),
  fuel: I('<path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0v-6.998a2 2 0 0 0-.59-1.42L18 5M14 21V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16M2 21h13M3 9h11"/>'),
  star: I('<path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z"/>'), ban: I('<circle cx="12" cy="12" r="8.500"/><path d="m6 6 12 12"/>'), clock: I('<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3 2"/>'), reload: I('<path d="M20 11a8 8 0 0 0-14.500-4L3 9.500M3 4.500v5h5M4 13a8 8 0 0 0 14.500 4L21 14.500M21 19.500v-5h-5"/>'),
  doc: I('<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/>'), key: I('<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3"/>'), check: I('<path d="m5 12 5 5 9-10"/>'), loc: I('<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.500"/><path d="M12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22"/>'), work: I('<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M9 8V5h6v3"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'), turn: I('<path d="M8 5 4 9l4 4M4 9h11a5 5 0 0 1 0 10H9"/>'),
  cal: I('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8.500 3v4M15.500 3v4"/>'), link: I('<path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5"/>'), down: I('<path d="M12 4v11M7.500 11 12 15.500 16.500 11M5 20h14"/>'), book: I('<path d="M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h10"/>'), box: I('<path d="m4 8 8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>'),
};
let toastT; const toast = (t) => { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove("on"), 3400); };

// ---------- Anmeldung über Home Assistant ----------
class Login extends Error {}
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* privater Modus */ } } };
let refreshing;
async function token(force) {
  if (embedded) {
    try { const h = window.parent.document.querySelector("home-assistant")?.hass; if (h?.auth) { if (force || h.auth.expired) await h.auth.refreshAccessToken(); return h.auth.accessToken; } } catch { /* fremder Rahmen */ }
  }
  const t = store.get("ioniq_auth");
  if (!t) throw new Login();
  if (!force && t.until > Date.now()) return t.access;
  refreshing ??= grant({ grant_type: "refresh_token", refresh_token: t.refresh }).finally(() => { refreshing = null; });
  return refreshing;
}
async function grant(form) {
  const r = await fetch("/auth/token", { method: "POST", body: new URLSearchParams({ ...form, client_id: CLIENT }) });
  if (r.status === 400 || r.status === 403) { store.set("ioniq_auth", null); throw new Login(); }
  if (!r.ok) throw new Error("Home Assistant antwortet nicht");
  const d = await r.json(), old = store.get("ioniq_auth") || {};
  store.set("ioniq_auth", { access: d.access_token, refresh: d.refresh_token || old.refresh, until: Date.now() + (d.expires_in - 60) * 1000 });
  return d.access_token;
}
function login() {
  const state = crypto.randomUUID(); sessionStorage.setItem("ioniq_state", state);
  location.href = "/auth/authorize?" + new URLSearchParams({ response_type: "code", client_id: CLIENT, redirect_uri: CLIENT, state });
}
const api = (path, method, body) => rest("ioniq_app/" + path, method, body);
async function rest(path, method = "GET", body) {
  for (const again of [false, true]) {
    let r;
    try { r = await fetch("/api/" + path, { method, headers: { Authorization: "Bearer " + (await token(again)), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
    catch (e) { if (e instanceof Login) throw e; throw new Error("Keine Verbindung zu Home Assistant"); }
    if (r.status === 401 && !again) continue;
    if (r.status === 401) { store.set("ioniq_auth", null); throw new Login(); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.message || "Das hat nicht geklappt"), { status: r.status });
    return d;
  }
}
/* Befehle direkt an Home Assistant, mit den Rechten des angemeldeten Kontos. Eingebettet über die äußere Seite, sonst über eine eigene Leitung */
let wire;
async function ws(type, extra = {}) {
  const w = host();
  const fail = (e) => { throw Object.assign(new Error(e?.code === "unauthorized" ? "Dafür braucht es ein Administrator-Konto" : e?.message || "Home Assistant hat abgelehnt"), { code: e?.code }); };
  if (w) return w.document.querySelector("home-assistant").hass.callWS({ type, ...extra }).catch(fail);
  wire ??= (async () => {
    const access = await token(), s = new WebSocket(location.origin.replace(/^http/, "ws") + "/api/websocket"), wait = new Map(); let id = 0;
    s.onclose = () => { wire = null; for (const p of wait.values()) p.no({ message: "Keine Verbindung zu Home Assistant" }); };
    await new Promise((ok, no) => { s.onerror = () => no(new Error("Keine Verbindung zu Home Assistant")); s.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === "auth_required") s.send(JSON.stringify({ type: "auth", access_token: access })); else if (m.type === "auth_ok") ok(); else no(new Login()); }; });
    s.onmessage = (e) => { const m = JSON.parse(e.data), p = wait.get(m.id); if (!p || m.type !== "result") return; wait.delete(m.id); m.success ? p.ok(m.result) : p.no(m.error); };
    return (t, x) => new Promise((ok, no) => { wait.set(++id, { ok, no }); s.send(JSON.stringify({ id, type: t, ...x })); });
  })().catch((e) => { wire = null; throw e; });
  return (await wire)(type, extra).catch(fail);
}
/* Andere Seite in Home Assistant öffnen */
function go(path) { const w = host(); if (!w) { location.href = path; return; } w.history.pushState(null, "", path); w.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } })); }
const calm = () => (matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth");
const run = async (job, btn) => { if (btn) btn.disabled = true; try { return await job(); } catch (e) { if (e instanceof Login) welcome(); else toast(e.message); } finally { if (btn) btn.disabled = false; } };

// ---------- Rahmen ----------
const TABS = [["auto", "Auto", ic.car], ["route", "Route", ic.route], ["laden", "Laden", ic.bolt], ["mehr", "Mehr", ic.more]];
$("#tabs").insertAdjacentHTML("beforeend", TABS.map(([k, n, i]) => `<button data-tab="${k}">${i}<span>${n}</span></button>`).join(""));
// In Home Assistant führt ein runder Knopf neben der Leiste zurück zur Startseite
const host = () => { try { return embedded && window.parent.document.querySelector("home-assistant") ? window.parent : null; } catch { return null; } };
if (host()) { document.body.classList.add("in"); $("#tabs").insertAdjacentHTML("beforebegin", `<button id="home" data-do="home" aria-label="Zur Startseite">${ic.home}</button>`); }
addEventListener("scroll", () => document.body.classList.toggle("scrolled", scrollY > 46), { passive: true });
function show(tab, keep) {
  S.tab = tab; const i = TABS.findIndex((t) => t[0] === tab);
  $("#lens").style.transform = `translateX(${i * 100}%)`; $("#bartitle").textContent = TABS[i][1];
  document.querySelectorAll("#tabs button").forEach((b) => b.dataset.tab === tab ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  if (!keep) scrollTo(0, 0);
  if (!embedded) history.replaceState(null, "", "#" + tab);
  render();
}
const badge = () => $("#tabs [data-tab=mehr]").classList.toggle("dot", !!(S.state?.update || S.state?.links?.bad.length)); // etwas zu tun unter Mehr
const render = () => { badge(); return VIEW[S.tab](); };
const VIEW = { auto: () => vAuto(), route: () => vRoute(), laden: () => vLaden(), mehr: () => vMehr() };
const put = (html) => { $("#view").innerHTML = html; };
function sheet(title, html) { S.sheet = null; $("#sheet").innerHTML = `<div class="grab"></div><div class="head"><h2 id="sheettitle">${title}</h2><button class="x" data-do="close" aria-label="Schließen">${ic.x}</button></div>${html}`; $("#sheet").hidden = $("#scrim").hidden = false; $("#sheet").scrollTop = 0; $("#sheet .x").focus({ preventScroll: true }); }
function closeSheet() { $("#sheet").hidden = $("#scrim").hidden = true; if ((S.sheet === "data" || S.sheet === "use") && S.tab === "auto") { S.sheet = null; const y = scrollY; render(); scrollTo(0, y); } if (S.dirty) { S.dirty = false; if (S.tab === "route") vRoute(); } }
$("#scrim").onclick = closeSheet; addEventListener("keydown", (e) => e.key === "Escape" && closeSheet());
{ let y0 = null, dy = 0; const sh = $("#sheet"); sh.addEventListener("pointerdown", (e) => { if (sh.scrollTop <= 0 && !e.target.closest("button,input,select")) { y0 = e.clientY; dy = 0; } }); sh.addEventListener("pointermove", (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); if (dy > 8) sh.style.transform = `translateY(${dy}px)`; }); const end = () => { if (y0 == null) return; y0 = null; sh.style.transform = ""; if (dy > 110) closeSheet(); }; sh.addEventListener("pointerup", end); sh.addEventListener("pointercancel", end); }
function welcome() { document.body.dataset.out = 1; $("#tabs").hidden = true; put(`<div class="load" style="min-height:70dvh"><img src="/ioniq/static/icons/icon-192.png" width="96" height="96" alt=""><h1>Ioniq</h1><p>Melde dich mit deinem Home-Assistant-Konto an.</p><button class="btn main" data-do="login" style="max-width:18rem">Anmelden</button></div>`); }
const cap = (icon, name, color, go) => `<div class="cap ${color}">${icon}<span>${name}</span>${go ? `<span class="go">${ic.go}</span>` : ""}</div>`;

// ---------- Auto ----------
function vAuto() {
  const d = S.state; if (!d) return put(loading());
  const c = d.car, u = d.consumption, l = d.leasing, m = d.charges.month, t = d.trip, soc = c?.soc;
  const color = soc == null ? "var(--t3)" : c.charging ? "var(--ok)" : soc <= 15 ? "var(--bad)" : soc <= 30 ? "var(--warn)" : "var(--ok)";
  const status = !c || soc == null ? "Kein Akkustand" : c.charging ? `Lädt${c.power_kw ? ` mit ${nf(c.power_kw, 1)} kW` : ""}${c.left_min ? `, noch ${dur(c.left_min)}` : ""}` : c.plugged ? "Angesteckt" : "Nicht angesteckt";
  const open = c ? [["fl", "Fahrertür"], ["fr", "Beifahrertür"], ["rl", "Tür hinten links"], ["rr", "Tür hinten rechts"]].filter(([k]) => c.doors[k]).map((x) => x[1]).concat(c.boot ? ["Kofferraum"] : [], c.bonnet ? ["Motorhaube"] : []) : [];
  const tyres = c ? Object.values(c.tyres).filter((v) => v != null) : [], len = 2 * Math.PI * 54;
  put(`<h1>${esc(d.car_name)}</h1><button class="sub loc" data-do="data">${ic.reload}<span>${freshText(d)}</span></button>
  ${S.offline !== false && S.offline != null ? `<div class="warnbox"><b>Keine Verbindung</b>Letzter Stand ${ago(S.offline)}.</div>` : d.problem ? `<div class="warnbox"><b>Keine frischen Daten</b>${esc(d.problem)}.</div>` : ""}
  ${t.active ? tripCard(t, true) : ""}
  <section class="card hero" style="margin-top:1rem"><div class="ring" role="img" aria-label="Akku ${soc == null ? "unbekannt" : Math.round(soc) + " Prozent"}"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="54"/><circle class="fg" cx="60" cy="60" r="54" stroke="${color}" stroke-dasharray="${len}" stroke-dashoffset="${len * (1 - (soc || 0) / 100)}"/></svg><b>${soc == null ? "–" : Math.round(soc)}<span>Prozent</span></b></div>
  <div class="facts"><div><strong>${nf(u.range_mixed)} km</strong><span>im Alltag${u.trips === 0 && u.auto ? ", geschätzt" : ""}</span></div><div><strong>${nf(u.range_motorway)} km</strong><span>auf der Autobahn</span></div><div><strong>${status}</strong><span>${c?.range ? `Auto zeigt ${nf(c.range)} km` : "Reichweite vom Auto fehlt"}</span></div></div></section>
  <div class="btns" style="margin-bottom:.75rem"><button class="btn main" data-tab="route">${ic.nav}Route planen</button><button class="btn" data-tab="laden">${ic.bolt}Laden</button></div>
  ${t.active ? "" : agendaCard(d.agenda)}
  <div class="wide">${l ? leaseCard(l) : `<button class="card" data-do="set" data-arg="leasing">${cap(ic.doc, "Leasing", "teal", 1)}<p class="note">Startdatum und Kilometer eintragen, dann rechnet die App mit.</p></button>`}
  <button class="card" data-do="log">${cap(ic.euro, "Laden im " + new Date().toLocaleDateString("de-DE", { month: "long" }), "pink", 1)}<div class="big">${eur(m.euro)}</div><p class="note">${nf(m.kwh, 1)} kWh in ${m.n} ${m.n === 1 ? "Ladung" : "Ladungen"}${m.kwh ? `, ${m.home} % zu Hause` : ""}</p></button>
  ${d.km?.month != null ? `<button class="card" data-do="book">${cap(ic.book, "Fahrten", "blue", 1)}<div class="big">${nf(d.km.week)}<small>km diese Woche</small></div><p class="note">${nf(d.km.today)} km heute, ${nf(d.km.month)} km im ${new Date().toLocaleDateString("de-DE", { month: "long" })}</p></button>` : ""}
  <button class="card" data-do="use">${cap(ic.leaf, "Verbrauch", "green", 1)}<div class="big">${nf(u.mixed, 1)}<small>kWh/100 km</small></div><p class="note">im Alltag, ${learnt(u.trips, u.auto)}</p></button></div>
  ${c ? `<section class="card" style="margin-top:.75rem">${cap(ic.lock, "Zustand", "blue")}<div class="car" style="margin-top:.8rem">${carSvg(c)}<div><h3>${c.locked == null ? "Schloss unbekannt" : c.locked ? "Verriegelt" : "Nicht verriegelt"}</h3><p class="note">${open.length ? esc(open.join(", ")) + " offen" : "Türen und Klappen zu"}</p>
  ${tyres.length ? `<div class="tyres" style="margin-top:.7rem">${[["fl", "vorn links"], ["fr", "vorn rechts"], ["rl", "hinten links"], ["rr", "hinten rechts"]].map(([k, n]) => `<div><strong>${nf(c.tyres[k], 1)}<span class="unit">bar</span></strong><div class="note" style="margin:0">${n}</div></div>`).join("")}</div>` : ""}</div></div>
  <p class="note" style="margin-top:.8rem">${[c.odo != null && nf(c.odo) + " km gefahren", c.temp != null && `${nf(c.temp, 1)} °C ${c.temp_src && c.temp_src !== "Auto" ? `laut ${esc(c.temp_src)}` : "draußen"}`, c.limit_ac && `Ladelimit ${c.limit_ac} %`, c.climate && "Klima läuft"].filter(Boolean).join(" · ")}</p>${c.warnings ? `<div class="warnbox"><b>Hinweis vom Auto</b>${esc(c.warnings)}</div>` : ""}</section>` : ""}`);
}

/* Wie frisch der Stand ist. Geparkt schickt das Auto nichts, dann zählt, wann es sich zuletzt gemeldet hat */
function freshText(d) {
  const c = d.car, p = d.pulse || {}; if (S.asking === 2 || p.waking) return "Das Auto wird geweckt"; if (S.asking) return "Wird gerade abgefragt"; if (c?.age_min == null) return "Noch keine Daten";
  return p.quiet ? `Stand ${moment(c.ts)} Uhr, das Auto schläft` : `${ago(c.age_min)} · ${esc(c.soc_src || c.source_name)}`;
}
/* Beim Öffnen und auf Knopfdruck neue Werte holen. Wecken dauert bis zu zwei Minuten, solange fragt die Seite nach */
async function ask(wake, loud) {
  if (S.asking || document.body.dataset.out) return; S.asking = wake ? 2 : 1; S.askTs = Date.now();
  const paint = () => { if (S.sheet === "data" && !$("#sheet").hidden) dataSheet(); else if (S.tab === "auto" && $("#sheet").hidden) { const y = scrollY; render(); scrollTo(0, y); } }; paint();
  try {
    S.state = await api("fresh", "POST", wake ? { wake: true } : {}); S.offline = false;
    for (let i = 0; S.state.pulse?.waking && i < 40; i++) { S.asking = 2; paint(); await nap(3500); await load(); }
    if (loud) toast(S.state.pulse?.note || (S.state.pulse?.quiet ? "Abgefragt. Das Auto hat seitdem nichts Neues geschickt" : "Aktuell"));
  } catch (e) { if (e instanceof Login) welcome(); else if (loud) toast(e.message); } finally { S.asking = 0; paint(); }
}
function dataSheet() {
  const d = S.state, c = d.car || {}, p = d.pulse || {}, row = (a, b, s) => `<div class="row"><span class="tx">${a}${s ? `<small>${s}</small>` : ""}</span><span class="val">${b}</span></div>`;
  sheet("Autodaten", `<div class="list">${c.ts ? row("Vom Auto gemeldet", moment(c.ts) + " Uhr", ago(c.age_min)) : ""}${p.asked ? row("Zuletzt abgefragt", moment(p.asked) + " Uhr", `zurzeit alle ${p.every_min} min`) : ""}${row("Quelle", esc(c.soc_src || c.source_name || "keine"))}</div>
  <div class="btns"><button class="btn main" data-do="asknow" ${S.asking ? "disabled" : ""}>${S.asking === 1 ? "Wird abgefragt" : "Jetzt abfragen"}</button>${p.can_wake ? `<button class="btn" data-do="wakenow" ${S.asking || p.waking || p.resting ? "disabled" : ""}>${S.asking === 2 || p.waking ? "Wird geweckt" : "Auto wecken"}</button>` : ""}</div>
  <p class="foot">${p.can_wake && p.resting && !p.waking ? esc(p.resting) + ". " : ""}Beim Fahren und Laden fragt die App alle sechs Minuten. Geparkt schläft das Auto und schickt nichts, der Akkustand ändert sich dabei kaum.</p>
  ${p.can_wake ? `<div class="list" style="margin-top:.75rem">${swi("car.wake", p.auto_wake, "Beim Öffnen wecken", "Wenn der Stand älter als 30 min ist, höchstens 15-mal am Tag")}</div>` : `<h2>Auf Knopfdruck aktuell</h2><p class="note" style="margin:0 .25rem .75rem">Die Hyundai-Schnittstelle kann das Auto nicht wecken. Bluelink kann es, mit den Zugangsdaten deiner myHyundai-App.</p><button class="btn" data-do="bluelink">Bluelink verbinden</button>`}`); S.sheet = "data";
}
const BLUELINK = "Hyundai-Kia-Connect/kia_uvo";
function bluelinkSheet() {
  sheet("Bluelink verbinden", `<div class="list">${[["Erweiterung laden", "„Kia Uvo / Hyundai Bluelink“ aus dem Marketplace, danach startet Home Assistant neu"], ["Anmelden", "Region Europa, Marke Hyundai, dann E-Mail, Passwort und PIN aus der myHyundai-App. Das trägst du selbst ein, die Ioniq App sieht es nicht"], ["Fertig", "Beide Quellen laufen dann nebeneinander, der neuere Wert zählt"]].map(([a, b], i) => `<div class="row"><span class="num">${i + 1}</span><span class="tx">${a}<small>${b}</small></span></div>`).join("")}</div><button class="btn main" style="margin-top:.75rem" data-do="bluelinkgo">Los geht's</button><p class="foot">Jedes Wecken kostet etwas aus der 12-Volt-Batterie, deshalb macht die App das höchstens alle 20 Minuten.</p>`);
}
async function bluelinkGo() {
  const say = (t) => sheet("Bluelink verbinden", loading(t)), add = "/config/integrations/dashboard/add?domain=kia_uvo"; say("Einen Moment");
  try {
    const known = await ws("manifest/get", { integration: "kia_uvo" }).then(() => true, () => false); if (known) return go(add);
    if (S.state.trip.active) throw new Error("Gerade läuft eine Fahrt. Danach geht es");
    const repo = (await ws("marketplace/repositories/list")).find((r) => r.full_name?.toLowerCase() === BLUELINK.toLowerCase()); if (!repo) throw new Error("Die Erweiterung steht nicht im Marketplace");
    say("Erweiterung wird geladen"); await ws("marketplace/repository/install", { repository: repo.id });
    say("Konfiguration wird geprüft"); const c = await rest("config/core/check_config", "POST"); if (c.result !== "valid") throw new Error("Home Assistant meldet einen Fehler in der Konfiguration, deshalb kein Neustart");
    say("Home Assistant startet neu"); await rest("services/homeassistant/restart", "POST", {}).catch(() => {});
    for (let i = 0; i < 80; i++) { await nap(3000); if (await ws("manifest/get", { integration: "kia_uvo" }).then(() => true, () => false)) return go(add); }
    throw new Error("Home Assistant antwortet noch nicht. Schau in ein paar Minuten noch einmal nach");
  } catch (e) { if (e instanceof Login) return welcome(); sheet("Bluelink verbinden", `<div class="warnbox" style="margin:0"><b>Nicht verbunden</b>${esc(e.message)}.</div><button class="btn" style="margin-top:.75rem" data-do="page" data-arg="/config/integrations/dashboard">Integrationen öffnen</button>`); }
}

// ---------- Termine ----------
const facts = (n) => [dur(n.min), nf(n.km, n.km < 10 ? 1 : 0) + " km", n.delay >= 2 && `${n.delay} min Stau`, n.charge_min && `${n.charge_min} min Laden${n.stops.length ? " bei " + n.stops.map(esc).join(", ") : ""}`, n.soc1 != null && `Ankunft mit ${n.soc1} %`].filter(Boolean).join(" · ");
const leaveText = (n) => (n.leave * 1000 < Date.now() + 6e4 ? "Jetzt los" : `${soon(n.leave)}<small>losfahren</small>`);
const soon = (t) => { const d = day2(t); return (d === "Heute" ? "" : d + " ") + clock(t); };
function agendaCard(a) {
  const n = a?.next, c = a?.charge;
  return `${n ? `<button class="card" data-do="agenda" style="margin-bottom:.75rem">${cap(ic.cal, "Nächster Termin", "purple", 1)}<div class="big">${leaveText(n)}</div><p class="note"><b>${esc(n.title)}</b>, ${soon(n.start)} Uhr, ${esc(n.place)}</p><p class="note">${facts(n)}</p></button>` : ""}
  ${c ? `<button class="card need" ${c.over ? 'data-do="agenda"' : 'data-tab="laden"'} style="margin-bottom:.75rem">${cap(ic.bolt, esc(c.title), "orange", 1)}<p class="note">${firm(c.text)}</p></button>` : ""}`;
}
function agendaSheet() {
  sheet("Termine", loading()); run(async () => { S.agenda = await api("agenda"); if (!$("#sheet").hidden) agendaPaint(); });
}
function agendaPaint() {
  const a = S.agenda, at = (t) => `${day2(t)}, ${clock(t)} Uhr`;
  sheet("Termine", `${a.error ? `<div class="warnbox" style="margin:0 0 .75rem"><b>Nicht aktuell</b>${esc(a.error)}.</div>` : ""}${a.rows.length ? `<div class="list">${a.rows.map((n, i) => `<button class="row icon" data-do="agendaone" data-arg="${i}"><span class="ico" style="background:#9A3FC8">${ic.cal}</span><span class="tx">${esc(n.title)}<small>${at(n.start)}, ${esc(n.place)}</small></span><span class="val"><b>${clock(n.leave)}</b>los</span></button>`).join("")}</div>` : `<div class="hint" style="margin:0">${a.on ? "In den nächsten zwei Tagen steht kein Termin mit Ort im Kalender." : "Termine sind ausgeschaltet."}</div>`}
  ${a.charge ? `<div class="hint">${firm(a.charge.text)}</div>` : ""}
  ${a.skipped.length ? `<h2>Ohne Fahrt</h2><div class="list">${a.skipped.map((n, i) => `<div class="row"><span class="tx">${esc(n.title)}<small>${at(n.start)}, ${esc(n.why)}</small></span>${n.why.startsWith("von dir") ? `<button class="btn small" data-do="agendaback" data-arg="${i}">Einplanen</button>` : ""}</div>`).join("")}</div>` : ""}
  <button class="btn" style="margin-top:.75rem" data-do="set" data-arg="agenda">Einstellungen</button>`);
}
const day2 = (t) => { const d = Math.round((new Date(t * 1000).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); return d === 0 ? "Heute" : d === 1 ? "Morgen" : new Date(t * 1000).toLocaleDateString("de-DE", { weekday: "long" }); };
function agendaOne(i) {
  const n = S.agenda.rows[i], line = (k, v) => `<div class="row"><span class="tx">${k}</span><span class="val">${v}</span></div>`;
  sheet(esc(n.title), `<p class="note" style="margin:-.5rem .25rem .9rem">${day2(n.start)}, ${clock(n.start)} Uhr, ${esc(n.text)}</p><section class="card"><div class="big">${leaveText(n)}</div><p class="note">Start: ${esc(n.from === "deinem Standort" ? "dein Standort" : n.from)}${n.rough ? ", Laden noch überschlagen" : ""}</p></section>
  <div class="list" style="margin-top:.75rem">${line("Fahrt", `<b>${dur(n.min)}</b>${nf(n.km, n.km < 10 ? 1 : 0)} km`)}${n.delay >= 2 ? line("Stau", n.delay + " min") : ""}${n.charge_min ? line("Laden unterwegs", `<b>${n.charge_min} min</b>${n.stops.map(esc).join(", ")}`) : ""}${n.soc1 != null ? line("Akku am Ziel", n.soc1 + " %") : ""}${n.soc_back != null ? line("Wieder zu Hause", n.soc_back > 0 ? n.soc_back + " %" : "nur mit Laden") : ""}</div>
  <div class="btns"><a class="btn main" style="text-decoration:none" href="${esc(n.gmaps)}" target="_blank" rel="noopener">${ic.nav}Google Maps</a><button class="btn" data-do="agendaroute" data-arg="${i}">${ic.route}Route planen</button></div><button class="btn red" style="margin-top:.6rem" data-do="agendaskip" data-arg="${i}">Dahin fahre ich nicht mit dem Auto</button><p class="foot">Gilt für alle Termine mit diesem Titel und lässt sich zurücknehmen.</p>`);
}

// ---------- Fahrtenbuch ----------
function bookSheet() {
  sheet("Fahrten", loading()); run(async () => {
    const b = S.book = await api("journeys"); if ($("#sheet").hidden) return; let last = "";
    const sum = (n, x) => `<section class="card">${cap(ic.road, n, "blue")}<div class="big">${nf(x.km)}<small>km</small></div><p class="note">${x.n} ${x.n === 1 ? "Fahrt" : "Fahrten"}${x.kwh ? `, ${eur(x.euro)}` : ""}${x.per100 ? `<br>${nf(x.per100, 1)} kWh/100 km` : ""}</p></section>`;
    sheet("Fahrten", `<div class="grid">${sum("Diese Woche", b.week)}${sum(new Date().toLocaleDateString("de-DE", { month: "long" }), b.month)}</div>${b.months.length > 1 ? `<section class="card" style="margin-top:.75rem">${cap(ic.road, "Kilometer je Monat", "blue")}${bars(b.months.map((m) => ({ key: m.key, euro: m.km })), "Kilometer je Monat", "var(--c1)")}</section>` : ""}
    ${b.running ? `<div class="hint">Gerade läuft eine Fahrt.</div>` : ""}${b.rows.length ? `<div class="list" style="margin-top:.75rem">${b.rows.map((r) => { const near = day(r.end), dd = /,/.test(near) ? new Date(r.end * 1000).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" }) : near, first = dd !== last; last = dd; return `<button class="row" data-do="drive" data-arg="${r.id}"><span class="tx">${wayName(r)}<small>${first ? dd + " " : ""}${clock(r.end)} · ${pc(r.soc0)} → ${pc(r.soc1)}\u00a0%${r.euro ? ` · ${eur(r.euro)}` : ""}</small></span><span class="val"><b>${nf(r.km, r.km < 10 ? 1 : 0)} km</b>${r.per100 ? `<small>${nf(r.per100, 1)} kWh/100 km</small>` : ""}</span></button>`; }).join("")}</div><p class="foot">Mit der Uhrzeit der Ankunft. Der Strom ist mit ${nf(b.ct)} ct je kWh im Akku gerechnet. Kurze Stopps zwischen zwei Meldungen des Autos fallen nicht auf.</p>` : `<div class="hint">Die erste Fahrt landet hier von allein.</div>`}`);
  });
}
const wayName = (r) => { const known = (x) => x && x !== "Unterwegs" && x !== "Unbekannt"; return !known(r.from) && !known(r.to) ? "Fahrt" : r.from === r.to ? `Rundfahrt ab ${esc(r.from)}` : `${esc(r.from || "Unterwegs")} → ${esc(r.to || "Unterwegs")}`; };
function driveSheet(id) {
  const r = S.book.rows.find((x) => x.id === +id), line = (k, v, s) => `<div class="row"><span class="tx">${k}${s ? `<small>${s}</small>` : ""}</span><span class="val">${v}</span></div>`, more = r.want != null && r.kwh != null ? r.kwh - r.want : null;
  sheet(wayName(r), `<p class="note" style="margin:-.5rem .25rem .9rem">${day(r.end)}, ${clock(r.start)} bis ${clock(r.end)} Uhr</p><section class="card"><div class="big">${nf(r.km, 1)}<small>km</small></div><p class="note">Akku ${pc(r.soc0)} → ${pc(r.soc1)} %</p></section>
  <div class="list" style="margin-top:.75rem">${r.kwh == null ? line("Strom", "–", "Unterwegs geladen") : line("Strom", `<b>${nf(r.kwh, 1)} kWh</b>${eur(r.euro)}`, r.per100 ? `${nf(r.per100, 1)} kWh/100 km` : "")}${more == null ? "" : line("Erwartet", `<b>${nf(r.want, 1)} kWh</b>${Math.abs(more) < 0.15 ? "passt" : `${nf(Math.abs(more), 1)} ${more > 0 ? "mehr gebraucht" : "gespart"}`}`)}${r.temp == null ? "" : line("Außentemperatur", nf(r.temp) + " °C")}${r.rest == null ? "" : line("Auto stand davor", r.rest > 48 ? `${nf(r.rest / 24)} Tage` : dur(r.rest * 60))}</div>
  <p class="foot">${r.kwh == null ? "" : r.want == null ? "Die App rechnet diese Fahrt noch nach. Danach zählt sie zum Lernen." : r.km < 10 ? "Der Akku meldet sich in halben Prozenten, auf so kurzen Strecken ist der Strom deshalb nur grob bekannt." : "Erwartet hätte die App diesen Verbrauch auf der Strecke, bei dem Wetter und mit deinem gelernten Verbrauch."}</p><button class="btn" style="margin-top:.75rem" data-do="book">Alle Fahrten</button>`);
}

// ---------- Verbrauch ----------
const learnt = (n, auto) => (auto === false ? "von Hand eingestellt" : !n ? "geschätzt" : `gelernt aus ${n === 1 ? "einer Fahrt" : `${n} Fahrten`}`);
function useSheet() { sheet("Verbrauch", loading()); run(async () => { S.settings ??= await api("settings"); S.use = await api("usage"); if (!$("#sheet").hidden) usePaint(); }); }
function usePaint() {
  const u = S.use, d = u.daily, auto = u.mode === "auto", off = Math.round(u.drive * 100 - 100);
  const parts = [["Fahren", d.drive, "var(--c1)", off ? `${Math.abs(off)} % ${off > 0 ? "mehr" : "weniger"} als das Modell für den Ioniq 3` : "wie das Modell für den Ioniq 3"], ["Losfahren", d.start, "var(--c2)", `${nf(d.each, 1)} kWh jedes Mal, im Schnitt alle ${nf(d.length)} km`], ["Stand", d.stand, "var(--c3)", d.day == null ? "geschätzt" : `${nf(d.day, 1)} kWh am Tag`]];
  sheet("Verbrauch", tie(`<section class="card"><div class="big">${nf(d.per100, 1)}<small>kWh/100 km</small></div><p class="note">im Alltag bei ${nf(u.temp)} °C${u.known ? "" : ", Temperatur geschätzt"}</p><div class="split" aria-hidden="true">${parts.map(([, v, c]) => `<i style="flex:${Math.max(0.2, v)};background:${c}"></i>`).join("")}</div><div class="parts">${parts.map(([n, v, c, t]) => `<div class="row"><span class="key" style="background:${c}"></span><span class="tx">${n}<small>${t}</small></span><span class="val"><b>${nf(v, 1)}</b></span></div>`).join("")}</div></section>
  <section class="card">${cap(ic.road, "Autobahn", "blue")}<div class="big">${nf(u.per100, 1)}<small>kWh/100 km</small></div><p class="note">bei ${u.kmh} km/h${auto ? `. Auf langen Fahrten liegt die App in 9 von 10 Fällen höchstens ${u.error} % daneben` : ""}.</p></section>
  <section class="card">${cap(ic.book, "Deine Fahrten", "green")}${useChart(u)}</section>
  <div class="list" style="margin-top:.75rem">${swi("consumption.auto", auto, "Aus Fahrten lernen", !auto ? "" : u.trips ? `${u.trips === 1 ? "Eine Fahrt" : `${u.trips} Fahrten`}, ${nf(u.km)} km${u.waiting ? `, ${u.waiting} ${u.waiting === 1 ? "wird" : "werden"} noch nachgerechnet` : ""}` : u.waiting ? `${u.waiting === 1 ? "Eine Fahrt wird" : `${u.waiting} Fahrten werden`} gerade nachgerechnet` : "Ab der ersten Fahrt")}${u.month == null ? "" : `<div class="row"><span class="tx">In den letzten 30 Tagen gemessen<small>${nf(u.month_km)} km, mit allem, was im Stand verloren ging</small></span><span class="val"><b>${nf(u.month, 1)}</b></span></div>`}</div>
  ${auto ? "" : inp("f1", "Eigener Wert in % vom Modell", nf(S.settings.settings.consumption.manual_factor * 100), "numeric") + saveBtn("use")}${auto && u.trips && u.trips < 20 ? `<p class="foot">Nach so wenigen Fahrten rechnet die App noch Erfahrungswerte mit ein. Mit jeder Fahrt zählen deine mehr.</p>` : ""}`)); S.sheet = "use"; usePick();
}
/* Jeder Punkt ist eine Fahrt, die Linie das, was die App erwartet. Sie beginnt nicht bei null: Das Losfahren kostet immer gleich viel */
const UC = { W: 320, H: 150, L: 22, R: 6, T: 8, B: 18 };
function useChart(u) {
  const all = u.points; if (all.length < 2) return `<p class="note" style="margin-top:.4rem">Nach der zweiten Fahrt siehst du hier, was jede gebraucht hat.</p>`;
  const kms = all.map((p) => p.km).sort((a, b) => a - b), most = kms.at(-1), usual = kms[Math.floor(0.8 * (kms.length - 1))], far = most > 3 * usual ? 1.6 * usual : most, seen = all.filter((p) => p.km <= far), rate = u.daily.drive / 100, each = u.daily.each;
  const nice = (v) => { const e = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].map((k) => k * e).find((k) => k >= v); }, mx = Math.max(5, far) * 1.06, my = Math.max(...seen.map((p) => p.kwh), each + rate * mx) * 1.08, sx = nice(mx / 5), sy = nice(my / 4);
  const x = (v) => UC.L + (v / mx) * (UC.W - UC.L - UC.R), y = (v) => UC.H - UC.B - (v / my) * (UC.H - UC.B - UC.T), ticks = (s, m) => Array.from({ length: Math.floor(m / s) + 1 }, (_, i) => +(i * s).toFixed(2));
  S.dots = seen.map((p) => ({ ...p, x: x(p.km), y: y(p.kwh) }));
  return `<p class="read" id="uread" aria-live="polite">${USE_READ}</p><svg class="chart use" id="uchart" viewBox="0 0 ${UC.W} ${UC.H}" role="img" aria-label="Strom je Fahrt über der Strecke, ${seen.length} Fahrten">${ticks(sy, my).map((v) => `<line class="g" x1="${UC.L}" x2="${UC.W - UC.R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${UC.L - 5}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${nf(v, v % 1 ? 1 : 0)}</text>`).join("")}${ticks(sx, mx).map((v) => `<text x="${x(v).toFixed(1)}" y="${UC.H - 4}" text-anchor="middle">${nf(v, v % 1 ? 1 : 0)}</text>`).join("")}
  <line class="want" x1="${x(0)}" y1="${y(each).toFixed(1)}" x2="${x(mx).toFixed(1)}" y2="${y(each + rate * mx).toFixed(1)}"/>${S.dots.map((p) => `<circle class="${p.want == null ? "new" : ""}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.2"/>`).join("")}<circle id="upick" r="6.5" visibility="hidden"/></svg><p class="foot" style="margin-inline:0">Strecke in km, Strom in kWh. Die Linie zeigt, was die App bei ${nf(u.temp)} °C erwartet. Sie beginnt über null, weil jedes Losfahren gleich viel kostet.${seen.length < all.length ? ` ${all.length - seen.length === 1 ? "Eine lange Fahrt fehlt" : `${all.length - seen.length} lange Fahrten fehlen`} im Bild.` : ""}</p>`;
}
const USE_READ = "Punkt antippen zeigt die Fahrt";
function usePick() {
  const svg = $("#uchart"); if (!svg) return; const read = $("#uread"), ring = $("#upick");
  const at = (e) => { const r = svg.getBoundingClientRect(), X = ((e.clientX - r.left) / r.width) * UC.W, Y = ((e.clientY - r.top) / r.height) * UC.H, p = S.dots.reduce((a, b) => (Math.hypot(b.x - X, b.y - Y) < Math.hypot(a.x - X, a.y - Y) ? b : a)); ring.setAttribute("cx", p.x); ring.setAttribute("cy", p.y); ring.setAttribute("visibility", "visible"); read.innerHTML = `<b>${nf(p.km, 1)} km mit ${nf(p.kwh, 1)} kWh</b>${p.want == null ? "" : `, erwartet ${nf(p.want, 1)}`} · ${day(p.ts)}, ${clock(p.ts)} Uhr`; };
  svg.onpointerdown = at; svg.onpointermove = (e) => { if (e.buttons || e.pointerType === "mouse") at(e); }; svg.onpointerleave = (e) => { if (e.pointerType === "mouse") { ring.setAttribute("visibility", "hidden"); read.textContent = USE_READ; } };
}
function leaseCard(l) {
  if (l.driven == null) return `<section class="card">${cap(ic.doc, "Leasing", "teal")}<p class="note">Wartet auf den Kilometerstand.</p></section>`;
  const max = Math.max(l.allowed, l.driven, 1) * 1.15;
  return `<button class="card" data-do="lease">${cap(ic.doc, "Leasing", "teal", 1)}<div class="big ${l.ahead < 0 ? "bad" : ""}">${nf(Math.abs(l.ahead))}<small>km ${l.ahead < 0 ? "drüber" : "frei"}</small></div>
  <div class="meter"><i style="width:${(l.driven / max) * 100}%;${l.ahead < 0 ? "background:var(--bad)" : ""}"></i><u style="left:${(l.allowed / max) * 100}%"></u></div><p class="note">${nf(l.driven)} von ${nf(l.allowed)} km bis heute</p></button>`;
}
function leaseSheet() {
  const l = S.state.leasing, v = { over: `Zu viel: ${nf(l.diff)} km über Vertrag, rund ${nf(l.euro)} € Nachzahlung`, under: `Weniger: ${nf(-l.diff)} km unter Vertrag, rund ${nf(l.euro)} € zurück`, fits: "Passt, innerhalb der Toleranz" }[l.verdict];
  sheet("Leasing", `<div class="list">${[["Gefahren", nf(l.driven) + " km"], ["Erlaubt bis heute", nf(l.allowed) + " km"], ["Im ganzen Vertrag", nf(l.total) + " km"], ["Noch übrig", nf(l.left) + " km"], ["Pro Woche möglich", nf(l.per_week_left) + " km"], ["Ende", new Date(l.end).toLocaleDateString("de-DE")]].map(([a, b]) => `<div class="row"><span class="tx">${a}</span><span class="val">${b}</span></div>`).join("")}</div>
  <h2>Prognose</h2><section class="card">${l.projected ? `<div class="big">${nf(l.projected)}<small>km am Ende</small></div><p class="note">${v}</p>` : `<p class="note">Ab dem 15. Tag rechnet die App hoch, wo du am Vertragsende landest.</p>`}</section><button class="btn" style="margin-top:.75rem" data-do="set" data-arg="leasing">Vertrag ändern</button>`);
}
function carSvg(c) {
  const d = (x, y, on, s) => on ? `<path d="M${x} ${y}l${s * 26} 18-2 10-${s > 0 ? "" : "-"}24 14z" fill="var(--c2)"/>` : "";
  const t = (x, y, v) => `<rect x="${x}" y="${y}" width="9" height="30" rx="4" fill="${v != null && v < 2.1 ? "var(--bad)" : "var(--t2)"}"/>`;
  return `<svg viewBox="0 0 140 230" role="img" aria-label="Auto von oben">${t(24, 34, c.tyres.fl)}${t(107, 34, c.tyres.fr)}${t(24, 164, c.tyres.rl)}${t(107, 164, c.tyres.rr)}<path d="M70 8C50 8 37 13 34 26L30 70v96c0 28 4 46 14 52 9 5 43 5 52 0 10-6 14-24 14-52V70l-4-44C103 13 90 8 70 8z" fill="var(--fill2)" stroke="var(--t3)" stroke-width="1.500"/><path d="M42 72c16-8 40-8 56 0l-6 24c-12-5-32-5-44 0zM46 176c14 5 34 5 48 0l6 26c-16 8-44 8-60 0z" fill="var(--c1)" opacity=".35"/><rect x="47" y="102" width="46" height="68" rx="9" fill="var(--fill)"/>${d(34, 84, c.doors.fl, -1)}${d(106, 84, c.doors.fr, 1)}${d(33, 128, c.doors.rl, -1)}${d(107, 128, c.doors.rr, 1)}${c.boot ? '<path d="M42 204c16 8 40 8 56 0l3 20c-18 8-44 8-62 0z" fill="var(--c2)"/>' : ""}${c.bonnet ? '<path d="M36 28c12-14 56-14 68 0l3 34c-20-8-54-8-74 0z" fill="var(--c2)"/>' : ""}${c.charging ? '<path d="M74 112 56 140h13l-4 22 20-30H71z" fill="var(--ok)"/>' : ""}</svg>`;
}

// ---------- Preise und Säulen, gemeinsam für Route und Laden ----------
const tone = (x) => (!x.sure ? "un" : x.ct <= 45 ? "lo" : x.ct <= 62 ? "" : "hi");
const via = (x) => (x.kind === "app" && !/^(mit|ohne) /.test(x.how) ? "mit " + x.how : x.how || "");
const priceTag = (x) => `<span class="pr ${tone(x)}"><b>${x.sure ? "" : "~"}${nf(x.ct)}</b><small>ct</small></span>`;
const down = (x) => x.broken || x.why === "gestört";
const avail = (a) => (!a ? "" : (a.down || 0) >= a.total ? '<span class="pill full">gestört</span>' : `<span class="pill ${a.free ? "ok" : "full"}">${a.free ? `${a.free} von ${a.total} frei` : "belegt"}</span>`);
const free = (a) => (!a ? "" : (a.down || 0) >= a.total ? '<span class="pill full">gestört</span>' : `<span class="pill ${a.free ? "ok" : "full"}">${a.free ? a.free + " frei" : "belegt"}</span>`);
const navUrl = (x) => `https://www.google.com/maps/dir/?api=1&destination=${x.lat.toFixed(6)},${x.lon.toFixed(6)}&travelmode=driving&dir_action=navigate`;
const chip = (act, arg, on, text) => `<button class="chip tog" data-do="${act}" data-arg="${esc(arg)}" aria-pressed="${!!on}">${text}</button>`;
/* Betreiber einer Liste mit ihrem niedrigsten Preis, die günstigen zuerst */
const operators = (l) => { const m = new Map(); for (const x of l) { const o = m.get(x.name) || { name: x.name, n: 0, ct: 1e9, sure: false, liked: x.liked }; o.n++; if (x.ct < o.ct) { o.ct = x.ct; o.sure = x.sure; } m.set(x.name, o); } return [...m.values()].sort((a, b) => b.liked - a.liked || b.sure - a.sure || a.ct - b.ct || b.n - a.n); };
const opChips = (l, act, on) => operators(l).slice(0, 14).map((o) => chip(act, o.name, on.includes(o.name), `${o.liked ? ic.star : ""}${esc(o.name)}<i>${o.sure ? "" : "~"}${nf(o.ct)}</i>`)).join("");
const spotText = (a) => !a ? "" : a.src === "browser" ? "Standort vom Gerät" : a.src === "home" ? "Rund um dein Zuhause" : `Standort vom ${a.src === "car" ? "Auto" : "Handy"}${a.age_min != null ? ", " + ago(a.age_min) : ""}`;
function details(x) {
  const line = (k, v) => (v ? `<div class="row"><span class="tx">${k}</span><span class="val">${v}</span></div>` : "");
  return `<p class="note" style="margin:-.5rem .25rem .9rem">${esc(x.addr)}</p>
  <section class="card"><div class="cost"><div><div class="big ${tone(x)}">${x.sure ? "" : "~"}${nf(x.ct)}<small>ct je kWh</small></div><p class="note">${esc(via(x))}${x.lo ? `, je nach Uhrzeit oder Zahlweg ab ${nf(x.lo)} ct` : ""}</p></div>${avail(x.avail) || (down(x) ? '<span class="pill full">gestört</span>' : "")}</div>
  ${x.fee ? `<p class="note">${esc(x.fee)}</p>` : ""}${x.spot ? `<p class="note">Ohne App direkt an der Säule ${nf(x.spot)} ct</p>` : ""}${x.sure ? "" : '<p class="note">Der Betreiber meldet keinen eindeutigen Preis. Vor dem Laden an der Säule prüfen.</p>'}</section>`;
}
const opButtons = (x) => { const p = S.settings?.settings.plan, on = (l) => p?.[l].some((n) => x.name.toLowerCase().includes(n.toLowerCase())); return `<div class="btns"><button class="btn" data-do="oplike" data-arg="${esc(x.name)}">${ic.star}${on("prefer") ? "Nicht bevorzugen" : "Bevorzugen"}</button><button class="btn red" data-do="opban" data-arg="${esc(x.name)}">${ic.ban}${on("avoid") ? "Wieder erlauben" : "Nie vorschlagen"}</button></div>`; };

// ---------- Route ----------
const RIDE = () => S.state?.plan || { cruise_kmh: 120, strategy: "balanced", arrival_soc: 15 };
const pace = () => S.cruise ?? RIDE().cruise_kmh;
const LOAD = { "": "Nichts", rear: "Räder hinten", roof: "Räder am Dach", box: "Dachbox" }, AVOID = { motorways: "Autobahn", tollRoads: "Maut", ferries: "Fähren" }, TASTE = { fast: "Zeit", balanced: "Beides", cheap: "Preis" }, PAUSE = { wc: "WC", food: "Essen", shop: "Einkauf" };
const STAYS = [0, 15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720, 1440, 2880, 4320];
const stayText = (m) => (!m ? "ohne Halt" : m < 1440 ? dur(m) : m === 1440 ? "1 Tag" : m / 1440 + " Tage");
const nudge = (m, n) => STAYS[Math.max(0, Math.min(STAYS.length - 1, STAYS.findIndex((x) => x >= m) + n))];
const flat = 'style="padding:.4rem 0"';
function vRoute() {
  const d = S.state; if (!d) return put(loading());
  if (!d.trip.quiet) S.peek = false;
  if (d.trip.active && (!d.trip.quiet || S.peek)) return vTrip(d.trip);
  if (!S.socSet && d.car?.soc != null) S.soc = Math.round(d.car.soc);
  S.soc ??= 80; S.arrival ??= S.reserve ?? RIDE().arrival_soc; S.from ??= { me: true, name: "Mein Standort" };
  const old = live?.kind === "route" && live.el.isConnected ? live.el : null, stop = (act, arg, dot, name, sub, end = "") => `<button class="row" data-do="${act}" data-arg="${arg}"><i class="mk ${dot}"></i><span class="tx${name ? "" : " ph"}">${esc(name || "Wohin?")}${sub ? `<small>${sub}</small>` : ""}</span>${end}</button>`;
  const ride = [`${pace()} km/h`, S.load && LOAD[S.load], S.avoid.length && "ohne " + S.avoid.map((x) => AVOID[x]).join(" und "), S.strategy && S.strategy !== RIDE().strategy && (S.strategy === "balanced" ? "Zeit und Preis" : TASTE[S.strategy] + " zählt"), S.pause.length && "Pause mit " + Object.keys(PAUSE).filter((x) => S.pause.includes(x)).map((x) => PAUSE[x]).join(", ").replace(/, ([^,]*)$/, " und $1")].filter(Boolean).join(", ");
  put(`<h1>Route</h1><p class="sub">Ladestopps für deinen Akku, dein Tempo und das Wetter</p>${d.trip.active ? tripCard(d.trip, true) + `<div style="height:.75rem"></div>` : ""}
  <div class="list ways">${stop("pick", "from", "a", S.from.name)}${S.via.map((v, i) => stop("via", i, "m", v.name, stayText(v.stay), `<span class="go">${ic.go}</span>`)).join("")}${stop("pick", "to", S.back ? "m" : "z", S.to?.name, S.back ? stayText(S.stay) : "")}${S.back ? stop("back", "", "z", "Zurück zum Start") : ""}</div>
  <div class="chips under">${S.to ? "" : `<span id="dests" class="flow">${chips()}</span>`}${S.to ? chip("addvia", "", false, `${ic.plus}Zwischenziel`) : ""}${chip("back", "", S.back, `${ic.turn}Hin und zurück`)}</div>
  <section class="card" style="margin-top:.75rem;padding:.35rem 1rem"><div class="row" ${flat}><span class="tx">Akku ${S.when === "now" ? "jetzt" : "beim Start"}<small>${S.socSet || d.car?.soc == null ? "von Hand" : "vom Auto, " + (d.pulse?.quiet ? `Stand ${moment(d.car.ts)} Uhr` : ago(d.car.age_min))}</small></span>${stepper("soc", S.soc)}</div><div class="row" ${flat}><span class="tx">Reserve am Ziel</span>${stepper("arrival", S.arrival)}</div>
  ${S.back ? `<div class="row" ${flat}><span class="tx">Aufenthalt am Ziel</span><div class="step"><button data-do="stay" data-arg="-1" aria-label="kürzer">−</button><output>${stayText(S.stay)}</output><button data-do="stay" data-arg="1" aria-label="länger">+</button></div></div>` : ""}
  <div class="row" style="padding:.6rem 0"><div class="seg" style="flex:1">${[["now", "Jetzt los"], ["dep", "Abfahrt um"], ["arr", "Ankunft um"]].map(([k, n]) => `<button data-do="when" data-arg="${k}" aria-pressed="${S.when === k}">${n}</button>`).join("")}</div></div>
  ${S.when === "now" ? "" : `<div class="row" style="padding:0 0 .6rem;min-height:0"><input class="when" id="dep" type="datetime-local" value="${S.time}" aria-label="${S.when === "arr" ? "Ankunft" : "Abfahrt"}" style="flex:1"></div>`}
  <button class="row" data-do="ride" style="padding:.4rem 0"><span class="tx">Fahrweise und Pause<small>${esc(ride)}</small></span><span class="go">${ic.go}</span></button></section>
  <button class="btn main" style="margin-top:.75rem" data-do="plan" ${S.to ? "" : "disabled"}>${ic.route}Planen</button><div id="result">${S.plan ? planHtml() : shelf()}</div>`);
  $("#dep")?.addEventListener("change", (e) => { S.time = e.target.value || S.time; S.plan = null; $("#result").innerHTML = ""; });
  if (!S.plan) return;
  if (old) { $("#map").replaceWith(old); live.map.resize(); }
  settle();
}
/* Alles, was nach dem Plan noch nachkommt: Karte, Umgebung der Säulen, Ratgeber */
function settle() { routeMap(); scrub(S.shown); around(); advise(); }
const chips = () => { const p = S.places; if (!p) { run(async () => { S.places = await api("places"); if (S.tab === "route" && !S.plan && !$("#result .wait")) vRoute(); }); return ""; } const h = p.home ? [{ ...p.home, name: "Zuhause", icon: "home" }] : []; return [...h, ...p.places, ...p.recent].map((x, i) => `<button class="chip" data-do="dest" data-arg="${i}">${x.icon === "home" ? ic.home : x.icon === "work" ? ic.work : ic.pin}${esc(x.name)}</button>`).join(""); };
const placeList = () => { const p = S.places || { places: [], recent: [] }; return [...(p.home ? [{ ...p.home, name: "Zuhause" }] : []), ...p.places, ...p.recent]; };
const stepper = (k, v) => `<div class="step"><button data-do="step" data-arg="${k},-5" aria-label="weniger">−</button><output>${v} %</output><button data-do="step" data-arg="${k},5" aria-label="mehr">+</button></div>`;
/* Zuletzt geplant, auch von einem anderen Gerät: am Rechner planen, am Handy losfahren */
function shelf() {
  const l = (S.places?.plans || []).filter((p) => Date.now() / 1000 - p.made < 86400).slice(0, 3); if (!l.length) return "";
  return `<h2>Zuletzt geplant</h2><div class="list">${l.map((p) => `<button class="row" data-do="reopen" data-arg="${esc(p.id)}"><span class="tx">${esc(p.name)}${p.back ? " und zurück" : ""}<small>${dur(p.min)} · ${p.stops ? `${p.stops} ${p.stops === 1 ? "Stopp" : "Stopps"} · ${eur(p.eur)}` : "ohne Laden"}</small></span><span class="val">${moment(p.made)}</span><span class="go">${ic.go}</span></button>`).join("")}</div>`;
}
const TITLE = { from: "Start", to: "Ziel", via: "Zwischenziel" };
function pickSheet(which) {
  sheet(TITLE[which], `<label class="field">${ic.search}<input id="q" type="search" placeholder="Ort, Adresse oder Google-Maps-Link" autocomplete="off" enterkeyhint="search"></label><div class="list" id="found" style="margin-top:.75rem">${which === "from" ? `<button class="row icon" data-do="me"><span class="ico" style="background:var(--c1)">${ic.loc}</span><span class="tx">Mein Standort<small>${esc(spotText(S.at || S.places?.me))}</small></span></button>` : ""}${placeList().map((p, i) => row(p, i, "place")).join("")}</div>`);
  S.which = which; let t; const q = $("#q"); q.oninput = () => { clearTimeout(t); t = setTimeout(async () => { if (q.value.trim().length < 3) return; const r = await run(() => api("search?q=" + encodeURIComponent(q.value))); if (r && $("#found")) { S.hits = r.places; $("#found").innerHTML = r.places.length ? r.places.map((p, i) => row(p, i, "hit")).join("") : `<div class="row"><span class="tx">Nichts gefunden</span></div>`; } }, 450); };
  setTimeout(() => q.focus(), 60);
}
const row = (p, i, k) => `<button class="row icon" data-do="${k}" data-arg="${i}"><span class="ico" style="background:var(--c3)">${ic.pin}</span><span class="tx">${esc(p.name)}<small>${esc(p.sub || "")}</small></span></button>`;
const fresh = () => { S.plan = S.shown = S.advice = null; S.exclude = []; S.pin = []; S.only = []; S.way = { sort: "ct", ops: [], all: false }; };
function setPlace(p) {
  const x = { lat: p.lat, lon: p.lon, name: p.name, sub: p.sub };
  if (S.which === "via") S.via.push({ ...x, stay: 0 }); else S[S.which === "from" ? "from" : "to"] = x;
  fresh(); closeSheet(); vRoute(); if (S.which === "via") viaSheet(S.via.length - 1);
}
function viaSheet(i) {
  const v = S.via[i]; sheet(esc(v.name), `<div class="list"><div class="row"><span class="tx">Aufenthalt<small>Steht eine Säule in der Nähe, lädt das Auto nebenbei</small></span><div class="step"><button data-do="viastay" data-arg="${i},-1" aria-label="kürzer">−</button><output>${stayText(v.stay)}</output><button data-do="viastay" data-arg="${i},1" aria-label="länger">+</button></div></div></div><div class="btns"><button class="btn red" data-do="viadel" data-arg="${i}">Entfernen</button><button class="btn main" data-do="close">Fertig</button></div>`);
}
function rideSheet() {
  const seg = (act, all, on) => `<div class="seg">${Object.entries(all).map(([k, n]) => `<button data-do="${act}" data-arg="${k}" aria-pressed="${on === k}">${n}</button>`).join("")}</div>`;
  sheet("Fahrweise und Pause", `<div class="list"><div class="row"><span class="tx">Reisetempo<small>auf der Autobahn, für diese Fahrt</small></span><div class="step"><button data-do="speed" data-arg="-5" aria-label="langsamer">−</button><output>${pace()} km/h</output><button data-do="speed" data-arg="5" aria-label="schneller">+</button></div></div></div>
  <span class="lbl">Was zählt mehr?</span>${seg("taste", TASTE, S.strategy ?? RIDE().strategy)}<span class="lbl">Außen am Auto</span>${seg("load", LOAD, S.load)}
  <span class="lbl">Pause mit</span><div class="chips tight">${Object.entries(PAUSE).map(([k, n]) => chip("brk", k, S.pause.includes(k), n)).join("")}</div>
  <span class="lbl">Meiden</span><div class="list">${Object.entries(AVOID).map(([k, n]) => `<div class="row"><span class="tx">${n}</span><button class="switch" role="switch" aria-checked="${S.avoid.includes(k)}" aria-label="${n} meiden" data-do="shun" data-arg="${k}"></button></div>`).join("")}</div>
  <p class="foot">Räder hinten kosten bei Tempo 130 rund 10 % mehr Strom, auf dem Dach rund 30 %, eine Dachbox rund 15 %.${S.state?.tomtom ? "" : " Meiden geht nur mit TomTom-Schlüssel."}</p><button class="btn main" style="margin-top:1rem" data-do="ridedone">Fertig</button>`);
}

/* Die Ortung im Browser antwortet in der App von Home Assistant nie. Dort und wenn sie zu lange braucht, hilft der Standort,
   den Home Assistant vom Handy kennt. */
const inApp = [window, window.parent].some((w) => { try { return !!(w.externalApp || w.externalAppV2 || w.webkit?.messageHandlers?.getExternalAuth); } catch { return false; } }) || /Home Assistant\//.test(navigator.userAgent);
/* Die Handy-App kennt kein zweites Fenster, und Home Assistant sperrt eingebettete Seiten ein: Ein Link nach außen verpufft dort.
   Deshalb klickt ihn die äußere Seite an. Die App erkennt die fremde Adresse und gibt sie ans Handy weiter, etwa an Google Maps */
function leave(url) {
  const out = inApp && host();
  if (!out) return void window.open(url, "_blank", "noopener");
  const a = out.document.createElement("a"); a.href = url; a.rel = "noopener"; a.style.display = "none";
  out.document.body.append(a); a.click(); a.remove();
}
const browserSpot = () => new Promise((ok, no) => { const t = setTimeout(() => no(new Error("zu langsam")), 4000), end = (f) => (x) => { clearTimeout(t); f(x); }; navigator.geolocation.getCurrentPosition(end((p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude, src: "browser", age_min: 0 })), end(no), { enableHighAccuracy: true, timeout: 3800, maximumAge: 60000 }); });
async function locate() {
  let at = S.at && Date.now() - S.at.ts < 30000 ? S.at : null;
  if (at) return { lat: at.lat, lon: at.lon, name: "Mein Standort" };
  if (!inApp && !S.deaf && navigator.geolocation) try { at = await browserSpot(); } catch { S.deaf = true; /* ab jetzt gleich über Home Assistant */ }
  at ??= await api("here?fresh=1");
  S.at = { ...at, ts: Date.now() }; return { lat: at.lat, lon: at.lon, name: "Mein Standort" };
}
const local = (t) => new Date(t - new Date(t).getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
async function plan() {
  const token = Math.random().toString(36).slice(2), say = (t) => { const e = $("#step"); if (t && e) e.textContent = t; }; let busy = true, drawn = false; const began = Date.now(), old = live?.kind === "route" && live.el.isConnected ? live.el : null;
  $("#result").innerHTML = `<section class="card wait"><div class="spin"></div><p><span id="step">${S.from.me ? "Dein Standort wird geholt" : "Strecke und Verkehr werden geholt"}</span><small id="glance"></small></p></section><div id="map" ${old ? "" : "hidden"}></div>`;
  if (old) { $("#map").replaceWith(old); drawn = true; }
  /* Die Strecke steht nach einer Sekunde fest, die Säulen brauchen länger. Bis dahin zeigt die Karte schon den Weg */
  $("#result").scrollIntoView({ behavior: calm(), block: "nearest" });
  (async () => { while (busy) { await nap(500); if (busy) try { const p = await api("progress?t=" + token); if (!busy) return; say(p.text && Date.now() - began > 7000 && /geholt$/.test(p.text) ? p.text + ". In einer neuen Gegend dauert das beim ersten Mal etwas länger" : p.text); if (p.preview && $("#glance")) { $("#glance").textContent = `${nf(p.preview.km)} km, ${dur(p.preview.min)} reine Fahrt`; if (!drawn && $("#map")) { drawn = true; $("#map").hidden = false; drawMap({ kind: "route", line: p.preview.line }); } } } catch { return; } } })();
  try {
    const from = S.from.me ? await locate() : S.from;
    const p = await api("plan", "POST", { token, from, to: S.to, via: S.via, ...(S.back ? { back: S.stay } : {}), soc: S.soc, arrival_soc: S.arrival, exclude: S.exclude, pin: S.pin, only: S.only, avoid: S.avoid, pause: S.pause, load: S.load, ...(S.cruise ? { cruise: S.cruise } : {}), ...(S.strategy ? { strategy: S.strategy } : {}), ...(S.when !== "now" && S.time ? { [S.when === "arr" ? "arrive" : "depart"]: new Date(S.time).getTime() / 1000 } : {}) });
    busy = false; S.old = null; if (S.places) S.places.plans = null; take(p);
    if (S.tab === "route") { vRoute(); $("#result").scrollIntoView({ behavior: calm(), block: "start" }); }
  } catch (e) { if (e instanceof Login) return welcome(); if ($("#result")) $("#result").innerHTML = `<div class="warnbox"><b>Kein Plan möglich</b>${esc(e.message)}.</div>${/in der Nähe laden/.test(e.message) ? `<button class="btn" style="margin-top:.6rem" data-tab="laden">${ic.bolt}Säulen in der Nähe</button>` : ""}`; }
  finally { busy = false; }
}
function take(p) { p.variants = p.variants.map((v) => ({ ...v, plan: v.plan || p })); if (!p.variants.length) p.variants = [{ tags: ["rec"], plan: p }]; S.plan = p; S.shown = p; S.sel = 0; S.advice = null; S.way.all = false; }
/* Ein aufgehobener Plan bringt seine Angaben mit */
async function reopen(id) {
  const p = await api("plan/" + encodeURIComponent(id)), a = p.ask; fresh();
  S.from = a.from.name === "Mein Standort" ? { me: true, name: "Mein Standort" } : a.from; S.to = a.to; S.via = a.via || []; S.back = a.back != null; S.stay = a.back ?? S.stay; S.soc = a.soc; S.socSet = true; S.arrival = a.arrival_soc ?? S.arrival;
  S.avoid = a.avoid || []; S.pause = a.pause || []; S.load = a.load || ""; S.cruise = a.cruise ?? null; S.strategy = a.strategy ?? null; S.exclude = a.exclude || []; S.pin = a.pin || []; S.only = a.only || [];
  S.when = a.arrive ? "arr" : a.depart && a.depart * 1000 > Date.now() ? "dep" : "now"; if (S.when !== "now") S.time = local((a.arrive || a.depart) * 1000);
  S.old = Date.now() / 1000 - p.made > 900 ? p.made : null; take(p); S.places ??= await api("places"); show("route"); $("#result").scrollIntoView({ behavior: calm(), block: "start" });
}
const TAGS = { rec: "Empfohlen", cheap: "Günstigste", fast: "Schnellste", liked: "Favoriten", other: "Anderer Weg", slow: "Ohne Laden", land: "Ohne Autobahn" }, ALSO = { cheap: "am günstigsten", fast: "am schnellsten", liked: "deine Favoriten", other: "anderer Weg", land: "ohne Autobahn", slow: "ohne Laden" };
const moment = (t) => (new Date(t * 1000).toDateString() === new Date().toDateString() ? clock(t) : new Date(t * 1000).toLocaleDateString("de-DE", { weekday: "short" }) + " " + clock(t));
const stopsText = (p) => (p.stops.length ? `${p.stops.length} ${p.stops.length === 1 ? "Stopp" : "Stopps"}` : "ohne Laden");
function variantCard(x, i) {
  const [first, ...rest] = x.tags, p = x.plan, sub = p.kind === "slow" ? `mit Tempo ${p.cruise}` : (p.kind === "other" || first === "other") && p.road ? `über ${p.road}` : rest.filter((t) => ALSO[t])[0] ? ALSO[rest.filter((t) => ALSO[t])[0]] : stopsText(p);
  return `<button class="card var" data-do="variant" data-arg="${i}" aria-pressed="${p === S.shown}"><span>${TAGS[first]}</span><strong>${dur(p.total_min)}</strong><b>${p.stops.length || p.cost ? eur(p.cost) : "0 €"}</b><small>${esc(sub)}</small></button>`;
}
function planHtml() {
  const v = S.plan.variants;
  return `<div id="map"></div>${S.old ? `<div class="hint row" style="margin-top:.75rem"><span class="tx">Geplant um ${moment(S.old)}<small>Verkehr und Belegung können sich geändert haben</small></span><button class="btn small" data-do="plan">Auffrischen</button></div>` : ""}${S.plan.hints.map((x) => `<div class="hint">${esc(x)}.</div>`).join("")}
  ${v.length > 1 ? `<div class="vars">${v.map(variantCard).join("")}</div>` : ""}
  <div id="one">${oneHtml(S.shown)}</div><div id="advice"></div>${S.plan.way.length ? `<h2>Säulen am Weg</h2><div id="way">${wayHtml()}</div>` : ""}`;
}
const homeward = (p) => p.halts?.length > 0 && Math.abs(p.from.lat - p.to.lat) < 0.004 && Math.abs(p.from.lon - p.to.lon) < 0.006;
const firstTrip = (p) => (p.halts?.length ? `bis ${esc(p.halts[0].name)}` : "");
function oneHtml(p) {
  const w = p.weather, n = p.stops.length, c = p.climb, extra = p.wish?.load ? LOAD[p.wish.load] : "";
  return `<section class="card" style="margin-top:.75rem"><div class="sum"><div><strong>${dur(p.total_min)}</strong><span>${p.stay_min ? `dazu ${stayText(p.stay_min)} ${homeward(p) && p.halts.length === 1 ? "dort" : "Halt"}` : `Ankunft ${moment(p.eta)}`}</span></div><div><strong>${Math.round(p.arrival_soc)} %</strong><span>${p.stay_min ? `${homeward(p) ? "zurück" : "am Ziel"} ${moment(p.eta)}` : "am Ziel"}</span></div><div><strong>${n || p.cost ? eur(p.cost) : nf(p.km) + " km"}</strong><span>${n ? `${stopsText(p)}, ${tie(dur(p.charge_min))}` : "ohne Ladestopp"}</span></div></div>
  ${p.trace ? chart(p) : ""}${tie(`<p class="note">${nf(p.km)} km${p.road ? ` über ${esc(p.road)}` : ""} · ${nf(p.per100, 1)} kWh/100 km bei ${p.cruise || pace()} km/h · ${w.span && w.span[1] - w.span[0] > 2 ? `${w.span[0]} bis ${w.span[1]}` : nf(w.temp)} °C${w.rain ? ", Regen" : ""}${w.wind > 15 ? `, Wind ${w.wind} km/h` : ""}${c && c.high - c.low > 80 ? ` · ${nf(c.up)} m bergauf` : ""}${extra ? ` · ${extra}` : ""}${p.source.delay_min ? ` · ${p.source.delay_min} min Stau` : ""}${(p.extras || []).map((x) => " · " + esc(x)).join("")}</p>
  ${p.low != null ? `<p class="note">${p.low >= 1 ? `Selbst mit ${extra(p)} % mehr Verbrauch kommst du mit ${Math.round(p.low)} % an.` : `Mit ${extra(p)} % mehr Verbrauch reicht es nicht. Das merkt die App unterwegs und meldet sich.`}${n && !p.stay_min && S.plan.direct_soc >= 3 && p.kind !== "slow" ? ` Ohne Laden wären es rund ${Math.round(S.plan.direct_soc)} %.` : ""}</p>` : ""}`)}</section>
  ${p.warnings.map((x) => `<div class="warnbox">${esc(x)}.</div>`).join("")}
  <section class="card" style="margin-top:.75rem">${timeline(p)}</section>
  <div class="btns"><button class="btn main" data-do="start">${ic.nav}Losfahren</button><a class="btn" style="text-decoration:none" href="${esc(p.gmaps)}" data-plan="${esc(p.id)}" target="_blank" rel="noopener">Google Maps</a></div><p class="foot">„Losfahren“ öffnet Google Maps ${firstTrip(p)} und behält die Fahrt im Blick: Akku, Verkehr und Säulen. Gibt es unterwegs eine bessere Route, kommt eine Nachricht aufs Handy.${p.kind === "land" ? " Schalte in Google Maps „Autobahnen vermeiden“ ein." : p.kind === "other" ? " Ein Punkt unterwegs hält Google auf diesem Weg." : ""}</p>`;
}
/* Alle Säulen am Weg, auch die, die der Plan nicht nimmt. Betreiber antippen filtert die Liste, der Knopf plant nur mit ihnen. */
function wayHtml() {
  const f = S.way, ok = S.plan.way.filter((x) => !x.why || x.why === "Filter" || x.why === "evtl. aus"), hit = (f.ops.length ? ok.filter((x) => f.ops.includes(x.name)) : ok).slice(), twice = ok.some((x) => x.leg);
  hit.sort(f.sort === "km" ? (a, b) => a.km - b.km : (a, b) => b.sure - a.sure || Math.round(a.ct) - Math.round(b.ct) || a.detour - b.detour);
  const show = f.all ? hit : hit.slice(0, 8), same = S.only.length === f.ops.length && f.ops.every((x) => S.only.includes(x));
  return `<div class="chips tight">${opChips(ok, "wop", f.ops)}</div>${same ? "" : `<button class="btn" style="margin:.7rem 0 0" data-do="only">${ic.route}${f.ops.length ? `Nur mit ${esc(f.ops.length > 2 ? f.ops.length + " Betreibern" : f.ops.join(" und "))} planen` : "Mit allen Betreibern planen"}</button>`}
  <div class="seg" style="margin:.7rem 0">${[["ct", "Preis"], ["km", "Strecke"]].map(([k, n]) => `<button data-do="wsort" data-arg="${k}" aria-pressed="${f.sort === k}">${n}</button>`).join("")}</div>
  <div class="list">${show.map((x) => `<button class="row st" data-do="wsheet" data-arg="${esc(x.id)}">${priceTag(x)}<span class="tx">${esc(x.name)}${x.plan ? `<em>im Plan</em>` : ""}<small>${twice && S.back ? (x.leg === S.via.length + 1 ? "Rückweg, " : "Hinweg, ") : ""}km ${x.km} · ${nf(x.kw)} kW · ${x.detour < 2 ? "am Weg" : x.detour + " min Umweg"}</small>${x.open[0] < 2 ? `<small class="orange">${esc(x.open[1])}</small>` : ""}</span><span class="val">${free(x.avail)}</span></button>`).join("") || '<div class="row"><span class="tx">Keine Säule mit diesem Filter</span></div>'}</div>
  ${hit.length > show.length ? `<button class="btn" style="margin-top:.6rem" data-do="wall">Alle ${hit.length} zeigen</button>` : ""}<p class="foot">~ geschätzt. Preise und Belegung: ${esc(S.plan.credit || "")}, dazu App-Preise ohne Grundgebühr.</p>`;
}
function waySheet(id) {
  const x = S.plan.way.find((w) => w.id === id); if (!x) return;
  run(async () => { S.settings ??= await api("settings"); const b = $("#sheet .ops"); if (b) b.innerHTML = opButtons(x); });
  sheet(esc(x.name), `${details(x)}<div class="list" style="margin-top:.75rem">${[["Leistung", x.plugs.map(([k, n]) => `${n || "?"} × ${nf(k)} kW`).join(", ")], ["Lage", `km ${x.km}${x.detour > 1 ? `, ${x.detour} min Umweg` : ", direkt am Weg"}`], ["Akku dort ohne Laden", x.soc > 0 ? x.soc + " %" : "nicht erreichbar"], ["Geöffnet", esc(x.open[1])], ["15 bis 76 % laden", `${x.min} min, ${eur(x.eur)}`]].filter((r) => r[1]).map(([a, b]) => `<div class="row"><span class="tx">${a}</span><span class="val">${b}</span></div>`).join("")}</div>
  ${x.plan ? "" : `<button class="btn main" style="margin-top:.75rem" data-do="pin" data-arg="${esc(x.id)}">${ic.bolt}Hier laden</button>`}<div class="ops">${S.settings ? opButtons(x) : ""}</div>`);
}
const eventsOf = (p) => p.events || p.stops.map((_, i) => ["stop", i]);
const fillText = (f) => `${esc(f.name)}, ${nf(f.kw)} kW, ${nf(f.m)} m zu Fuß`;
function timeline(p) {
  const line = (c, dot, txt) => `<div class="leg"><span class="clock">${c}</span><i class="${dot}"></i><div class="txt">${txt}</div></div>`, out = [line(clock(p.ts), "dot", `<h3>${esc(p.from.name)}</h3><small>${Math.round(p.soc)} % Akku</small>`)]; let k = 0;
  p.legs.forEach((l, j) => {
    out.push(line("", "way", `<small>${nf(l.km)} km · ${dur(l.min)} · ${nf(l.kwh, 1)} kWh</small>`)); const e = eventsOf(p)[j];
    if (e?.[0] === "stop") {
      const i = e[1], s = p.stops[i], b = s.plan_b; k++;
      out.push(line(clock(s.eta), `dot stop n" data-n="${k}`, `<button class="stopbtn" data-do="stop" data-arg="${i}"><h3>${esc(s.name)} ${avail(s.avail)}</h3><small>${esc(s.addr)}</small><small>${nf(s.kw)} kW${s.count ? ` · ${s.count} Ladepunkte` : ""} · ${s.ct_exact ? "" : "~"}${nf(s.ct)} ct ${esc(via({ kind: s.ct_kind, how: s.ct_label }))}${s.fee ? `, ${esc(s.fee)}` : ""}</small><small class="gain">${Math.round(s.soc0)} → ${Math.round(s.soc1)} % in ${dur(s.min)} · ${eur(s.cost)}</small>${crowdText(s) ? `<small>${crowdText(s)}</small>` : ""}<small class="near" data-near="${i}">${nearText(s)}</small>${b ? `<small>Plan B: ${esc(b.name)}, ${nf(b.km, 1)} km weiter</small>` : ""}</button>`));
    } else if (e) {
      const h = p.halts[e[1]], f = h.fill, c = h.spots?.[0];
      out.push(line(clock(h.eta), "dot halt", `<button class="stopbtn" data-do="halt" data-arg="${e[1]}"><h3>${esc(h.name)}</h3><small>${Math.round(h.soc0)} % Akku${h.stay ? ` · ${stayText(h.stay)} Aufenthalt, weiter ${new Date(h.leave * 1000).toDateString() === new Date(h.eta * 1000).toDateString() ? clock(h.leave) : moment(h.leave)}` : ""}</small>${f ? `<small class="gain">Nebenbei laden: ${Math.round(h.soc0)} → ${Math.round(h.soc1)} % · ${eur(f.cost)}</small><small>${fillText(f)}</small>` : h.stay && c ? `<small>Säule in der Nähe: ${fillText(c)}</small>` : ""}</button>`));
    } else {
      const c = S.plan?.dest_spots?.[0];
      out.push(line(clock(p.eta), "dot", `${c ? '<button class="stopbtn" data-do="goalspots">' : "<div>"}<h3>${esc(p.to.name)}</h3><small>${Math.round(p.arrival_soc)} % Akku</small>${c ? `<small>Säule am Ziel: ${fillText(c)}, ${c.sure ? "" : "~"}${nf(c.ct)} ct</small></button>` : "</div>"}`));
    }
  });
  return `<div class="time">${tie(out.join(""))}</div>`;
}
/* Essen, Einkauf und WC an den gewählten Säulen. Geschlossenes fliegt raus */
const nearKey = (s) => `${s.lat.toFixed(4)},${s.lon.toFixed(4)}`;
const metres = (m) => (m < 95 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${Math.round(m / 50) * 50} m`);
function nearText(s) {
  // Zuerst, was der Pausenwunsch gefunden hat, dann der Rest
  const wish = s.pause?.near || [], open = (S.about[nearKey(s)] || []).filter((x) => x.open !== false && !wish.some((w) => w.name === x.name)), had = (k) => wish.some((x) => k.includes(x.kind));
  const pick = (...k) => !had(k) && open.find((x) => k.includes(x.kind)), best = [...wish, pick("Essen", "Imbiss", "Café", "Restaurant", "Raststätte"), pick("Einkauf", "Bäcker", "Supermarkt", "Laden"), pick("WC")].filter(Boolean).slice(0, 3);
  return best.map((x) => (x.kind === "WC" ? "WC" : esc(x.name)) + " " + metres(x.m)).join(" · ");
}
async function around() {
  for (const [i, s] of S.shown.stops.slice(0, 4).entries()) {
    const k = nearKey(s); if (S.about[k]) continue;
    try { S.about[k] = (await api(`nearby?lat=${s.lat.toFixed(5)}&lon=${s.lon.toFixed(5)}&t=${Math.round(s.eta)}`)).rows; } catch { S.about[k] = []; }
    const e = $(`[data-near="${i}"]`); if (e && S.shown?.stops[i] === s) e.innerHTML = nearText(s);
  }
}
/* Voraussichtliche Lage bei der Ankunft. Steht nur da, wenn die App an dieser Säule genug gesehen hat */
const crowdText = (s) => { const c = s.crowd, t = clock(s.eta); return !c?.sure || !c.of || s.eta * 1000 - Date.now() < 12e5 ? "" : c.full >= 0.5 ? `<span class="orange">Um ${t} Uhr meist voll</span>` : c.full >= 0.2 ? `Um ${t} Uhr öfter voll` : `Um ${t} Uhr wohl ${Math.max(1, c.free)} von ${c.of} frei`; };
/* Belegung über den Tag, zuletzt benutzt und Störungen, soweit die App das schon beobachtet hat */
async function crowdLoad(id, t) {
  const box = $("#crowd"); if (!box) return; let c; try { c = await api(`crowd/${encodeURIComponent(id)}?t=${Math.round(t)}`); } catch { return; } if (!box.isConnected) return;
  const h = new Date(t * 1000).getHours(), used = c.used && (Date.now() / 1000 - c.used) / 60, facts = [used != null && used < 2880 && ["Zuletzt benutzt", used < 40 ? "gerade eben" : ago(Math.round(used))], c.down != null && c.down >= 0.005 && ["Gestört", `${Math.max(1, Math.round(c.down * 100))} % der Zeit`]].filter(Boolean);
  box.innerHTML = `${c.bars ? `<h2>Belegung</h2><section class="card"><div class="busy">${c.bars.map((v, i) => (i < 5 ? "" : `<i class="${i === h ? "now" : ""}" style="height:${v == null ? 2 : Math.round(4 + v * 44)}px" title="${i} Uhr"></i>`)).join("")}</div><div class="hours"><span>5</span><span>11</span><span>17</span><span>23 Uhr</span></div><p class="note">${c.day}, ${c.bars[h] == null ? "um diese Zeit noch nichts beobachtet" : `um ${h} Uhr sind im Schnitt ${Math.round(c.bars[h] * 100)} % belegt`}</p></section>` : ""}${facts.length ? `<div class="list" style="margin-top:.75rem">${facts.map(([a, b]) => `<div class="row"><span class="tx">${a}</span><span class="val">${b}</span></div>`).join("")}</div>` : ""}`;
}
const altRow = (a, act) => `<button class="row st" data-do="${act}" data-arg="${esc(a.id)}">${priceTag({ ...a, sure: a.ct_exact })}<span class="tx">${esc(a.name)}<small class="cut">${esc(a.addr)}</small><small>${nf(a.kw)} kW · ${a.delta_km > 0 ? a.delta_km + " km später" : a.delta_km < 0 ? -a.delta_km + " km früher" : "gleiche Höhe"}</small></span><span class="val">${free(a.avail)}</span></button>`;
const walkHtml = (l) => (l.length ? `<h2>In Laufweite</h2><div class="list">${l.slice(0, 6).map((n) => `<div class="row"><span class="tx">${esc(n.name)}<small>${n.kind}${n.open === false ? ", dann zu" : n.open ? ", dann offen" : ""}</small></span><span class="val">${metres(n.m)}</span></div>`).join("")}</div>` : "");
function stopSheet(i) {
  const s = S.shown.stops[i], x = { ...s, sure: s.ct_exact, how: s.ct_label, kind: s.ct_kind }, b = s.plan_b, l = S.about[nearKey(s)] || [], planned = S.shown === S.plan.variants[S.sel]?.plan && S.shown.id && s.need;
  sheet(esc(s.name), `${details(x)}${s.note ? `<div class="hint">${esc(s.note)}.</div>` : ""}
  <div class="list" style="margin-top:.75rem">${planned ? `<div class="row"><span class="tx">Laden bis<small>mindestens ${s.need} % bis zum nächsten Halt</small></span><div class="step"><button data-do="upto" data-arg="${i},-5" aria-label="weniger">−</button><output id="upto">${Math.round(s.soc1)} %</output><button data-do="upto" data-arg="${i},5" aria-label="mehr">+</button></div></div>` : ""}
  <div class="row"><span class="tx">Ankunft dort<small>mit ${extra(S.shown)} % mehr Verbrauch ${Math.max(0, Math.round(s.low ?? s.soc0))} %</small></span><span class="val" id="upto1">${Math.round(s.soc0)} %</span></div><div class="row"><span class="tx">Ladung</span><span class="val" id="upto2">${uptoText(s)}</span></div>${s.hours ? `<div class="row"><span class="tx">Geöffnet</span><span class="val">${esc(s.hours)}</span></div>` : ""}</div>
  <div id="crowd"></div>${walkHtml(l)}
  ${b ? `<h2>Plan B</h2><div class="list"><button class="row st" data-do="pin" data-arg="${esc(b.id)}">${priceTag({ ...b, sure: b.ct_exact })}<span class="tx">${esc(b.name)}<small class="cut">${esc(b.addr)}</small><small>${nf(b.km, 1)} km weiter, Ankunft mit ${b.soc} % · ${nf(b.kw)} kW</small></span><span class="val">${free(b.avail)}</span></button></div>` : ""}
  <button class="btn red" style="margin-top:.75rem" data-do="without" data-arg="${esc(s.id)}">Hier nicht laden</button>${s.alts.length ? `<h2>In der Nähe</h2><div class="list">${s.alts.map((a) => altRow(a, "pin")).join("")}</div><p class="foot">Antippen plant mit dieser Säule neu.</p>` : ""}`); crowdLoad(s.id, s.eta);
}
const uptoText = (s) => `${nf(s.kwh, 1)} kWh in ${dur(s.min)}, ${eur(s.cost)}`;
/* Ladeziel von Hand: Der Server rechnet dieselben Halte neu, Diagramm und Zeiten ziehen mit */
function upto(i, n) {
  const s = S.shown.stops[i], o = $("#upto"), v = Math.max(s.need, Math.min(100, Math.round((parseInt(o.textContent) + n) / 5) * 5)); o.textContent = v + " %"; clearTimeout(S.ut);
  S.ut = setTimeout(() => run(async () => {
    const p = await api("adjust", "POST", { plan_id: S.shown.id, key: s.key, soc: v }), now = p.stops[i]; S.shown = S.plan.variants[S.sel].plan = p; S.advice = null;
    if ($("#upto2") && now) { $("#upto2").textContent = uptoText(now); $("#upto").textContent = Math.round(now.soc1) + " %"; }
    if ($("#one")) { $("#one").innerHTML = oneHtml(p); document.querySelector(`.var[aria-pressed=true]`)?.replaceWith(Object.assign(document.createElement("div"), { innerHTML: variantCard(S.plan.variants[S.sel], S.sel) }).firstChild); settle(); }
  }), 450);
}
const spotRows = (l) => `<div class="list">${l.map((c) => `<a class="row st" style="text-decoration:none;color:inherit" href="${esc(navUrl(c))}" target="_blank" rel="noopener">${priceTag(c)}<span class="tx">${esc(c.name)}<small class="cut">${esc(c.addr)}</small><small>${c.count ? c.count + " × " : ""}${nf(c.kw)} kW · ${nf(c.m)} m zu Fuß · ${esc(via(c))}</small></span><span class="val">${free(c.avail)}</span></a>`).join("")}</div><p class="foot">Antippen öffnet Google Maps.</p>`;
function haltSheet(i) {
  const h = S.shown.halts[i]; sheet(esc(h.name), `<p class="note" style="margin:0 .25rem .75rem">Ankunft ${moment(h.eta)} mit ${Math.round(h.soc0)} %${h.stay ? `, weiter ${moment(h.leave)} mit ${Math.round(h.soc1)} %` : ""}.</p>${h.spots?.length ? `<h2>Säulen in Laufweite</h2>${spotRows(h.spots)}` : `<p class="note" style="margin:0 .25rem">Im Umkreis von 700 m ist keine Säule bekannt.</p>`}`);
}

// ---------- Akku-Diagramm ----------
const shade = (v, dark) => { const c = dark ? [[64, 156, 255], [255, 159, 10], [255, 69, 58]] : [[0, 122, 255], [245, 99, 0], [215, 0, 21]], m = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t)); return `rgb(${v >= 38 ? c[0] : v >= 18 ? m(c[1], c[0], (v - 18) / 20) : v >= 7 ? m(c[2], c[1], (v - 7) / 11) : c[2]})`; };
const isDark = () => matchMedia("(prefers-color-scheme:dark)").matches;
const CH = { W: 340, H: 132, L: 26, R: 4, T: 10, B: 18 };
const chX = (p, k) => CH.L + (k / p.trace.at(-1)[0]) * (CH.W - CH.L - CH.R), chY = (v) => CH.T + (1 - Math.max(0, v) / 100) * (CH.H - CH.T - CH.B);
const extra = (p) => Math.round((p?.doubt ?? 0.1) * 100); // so viel Prozent mehr Verbrauch sind noch gut möglich
function chart(p, here, said) {
  const t = p.trace, x = (k) => chX(p, k).toFixed(1), y = (v) => chY(v).toFixed(1), d = isDark(), end = t.at(-1)[0]; let base = t[0][1];
  const low = t.map(([k, v], i) => { if (i && v > t[i - 1][1] + 0.3) base = v; return `${x(k)},${y(base - (1 + extra(p) / 100) * (base - v))}`; }), up = t.map(([k, v]) => `${x(k)},${y(v)}`);
  const hs = t.map((a) => a[2]), hi = Math.max(...hs), lo = Math.min(...hs), hill = hs[0] != null && hi - lo > 60 ? `<polygon class="hill" points="${x(0)},${CH.H - CH.B} ${t.map((a) => `${x(a[0])},${(CH.H - CH.B - 4 - ((a[2] - lo) / (hi - lo)) * 26).toFixed(1)}`).join(" ")} ${x(end)},${CH.H - CH.B}"/>` : "";
  const marks = eventsOf(p).map(([kind, i]) => { const e = (kind === "stop" ? p.stops : p.halts)[i], X = x(e.s / 1000); return kind === "stop" ? `<line class="gainline" x1="${X}" x2="${X}" y1="${y(e.soc0)}" y2="${y(e.soc1)}"/><circle class="gaindot" cx="${X}" cy="${y(e.soc1)}" r="3.6"/>` : `<line class="g dash" x1="${X}" x2="${X}" y1="${CH.T}" y2="${CH.H - CH.B}"/>${e.fill ? `<line class="gainline" x1="${X}" x2="${X}" y1="${y(e.soc0)}" y2="${y(e.soc1)}"/>` : ""}<circle class="haltdot" cx="${X}" cy="${y(e.soc1)}" r="3.4"/>`; }).join("");
  const stops = [[0, 100], [0.62, 38], [0.82, 18], [0.93, 7], [1, 0]].map(([o, v]) => `<stop offset="${o}" stop-color="${shade(v, d)}"/>`).join("");
  return `<p class="read" id="read" aria-live="polite">${said || "Wischen zeigt Akku und Uhrzeit unterwegs"}</p><svg class="chart soc" id="soc" viewBox="0 0 ${CH.W} ${CH.H}" role="img" tabindex="0" aria-label="Akkustand über die Strecke, Start ${Math.round(p.soc)} Prozent, Ziel ${Math.round(p.arrival_soc)} Prozent"><defs><linearGradient id="sg" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${y(100)}" y2="${y(0)}">${stops}</linearGradient></defs>
  ${[0, 50, 100].map((v) => `<line class="g" x1="${CH.L}" x2="${CH.W - CH.R}" y1="${y(v)}" y2="${y(v)}"/><text x="${CH.L - 5}" y="${+y(v) + 3.5}" text-anchor="end">${v}</text>`).join("")}${hill}<polygon points="${up.join(" ")} ${low.reverse().join(" ")}" fill="url(#sg)" opacity=".22"/><polyline points="${up.join(" ")}" fill="none" stroke="url(#sg)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>${marks}
  <text x="${CH.L}" y="${CH.H - 3}">0</text><text x="${CH.W - CH.R}" y="${CH.H - 3}" text-anchor="end">${nf(end)} km</text><g id="cur" ${here == null ? 'visibility="hidden"' : ""}><line class="curline" x1="0" x2="0" y1="${CH.T - 4}" y2="${CH.H - CH.B}"/><circle class="curdot" r="4.4" cx="0" cy="0"/></g></svg>`;
}
/* Finger auf dem Diagramm: Der Punkt fährt auf der Karte mit */
function scrub(p, home) {
  const svg = $("#soc"); if (!svg || !p.trace) return; const t = p.trace, cur = $("#cur"), read = $("#read"), calmText = read.textContent; let at = null, off;
  const to = (i) => { at = Math.max(0, Math.min(t.length - 1, i)); const [k, v, h, m] = t[at], X = chX(p, k); cur.setAttribute("visibility", "visible"); cur.children[0].setAttribute("x1", X); cur.children[0].setAttribute("x2", X); cur.children[1].setAttribute("cx", X); cur.children[1].setAttribute("cy", chY(v)); read.innerHTML = `<b>${Math.round(v)} %</b> bei km ${nf(k)}, ${moment(p.ts + m * 60)} Uhr${h != null && p.climb && p.climb.high - p.climb.low > 60 ? `, ${nf(h)} m hoch` : ""}`; probe(k / t.at(-1)[0]); clearTimeout(off); };
  const end = () => { off = setTimeout(() => { if (!svg.isConnected) return; at = null; cur.setAttribute("visibility", "hidden"); read.textContent = calmText; probe(null); home?.(); }, 2600); };
  const move = (e) => { const r = svg.getBoundingClientRect(), k = (((e.clientX - r.left) / r.width) * CH.W - CH.L) / (CH.W - CH.L - CH.R) * t.at(-1)[0]; let i = t.findIndex((a) => a[0] >= k); to(i < 0 ? t.length - 1 : i); };
  svg.onpointerdown = (e) => { svg.setPointerCapture(e.pointerId); move(e); }; svg.onpointermove = (e) => { if (e.buttons || e.pointerType === "mouse") move(e); }; svg.onpointerup = svg.onpointercancel = svg.onpointerleave = end;
  svg.onkeydown = (e) => { const n = { ArrowRight: 3, ArrowLeft: -3 }[e.key]; if (n) { e.preventDefault(); to((at ?? 0) + n); end(); } };
}

// ---------- Ratgeber ----------
async function advise() {
  const id = S.shown.id, box = $("#advice"); if (!box) return;
  if (S.advice?.id !== id) {
    box.innerHTML = ""; let a; try { a = await api("advice/" + encodeURIComponent(id)); } catch { return; }
    if (S.shown?.id !== id) return; S.advice = { ...a, id };
  }
  const e = $("#advice"); if (e) e.innerHTML = adviceHtml(S.advice, S.shown);
}
const more = (n, unit) => (n > 0 ? `${unit(n)} mehr` : `${unit(-n)} weniger`);
function adviceHtml(a, p) {
  const out = [], tip = a.start?.tip;
  if (tip) out.push(`<div class="row"><span class="ico" style="background:#1E8E3E">${ic.bolt}</span><span class="tx">Vorher bis ${tip.to} % laden<small>${[tip.min >= 3 && `${tip.min} min schneller`, tip.stops > 0 && (tip.stops === 1 ? "ein Stopp weniger" : `${tip.stops} Stopps weniger`), tip.eur >= 0.5 && `${eur(tip.eur)} günstiger`].filter(Boolean).join(", ")}. Dauert zu Hause rund ${dur(tip.takes)} an 11 kW${tip.in_time === false ? ", das wird bis zur Abfahrt knapp" : ""}.</small></span><button class="btn small" data-do="tipsoc" data-arg="${tip.to}">So planen</button></div>`);
  if (a.start?.free && !(tip && tip.to >= a.start.free)) out.push(`<div class="row"><span class="ico" style="background:#1E8E3E">${ic.bolt}</span><span class="tx">Ab ${a.start.free} % geht es ohne Laden</span></div>`);
  for (const c of a.clubs) out.push(`<div class="row"><span class="ico" style="background:#C54F00">${ic.euro}</span><span class="tx">${esc(c.name)}<small>${nf(c.ct)} ct je kWh, spart auf dieser Fahrt ${eur(c.saves)} und kostet ${eur(c.fee)} im Monat. ${c.trips === 1 ? "Lohnt sich schon bei dieser Fahrt" : `Lohnt sich ab ${c.trips} solchen Fahrten im Monat`}.</small></span></div>`);
  const now = a.tempo.find((r) => r.kmh === Math.round(p.cruise || pace())), free = a.tempo.filter((r) => !r.stops).at(-1); let said = "";
  if (a.tempo.length) {
    const t = a.tempo, fast = t.find((r) => r.tag === "fast") || t.find((r) => r.tag === "best"), best = t.find((r) => r.tag === "best"), min = (n) => `${Math.round(n)} min`;
    if (now && now.stops && free) { const d = now.min - free.min; said = `Bis Tempo ${free.kmh} reicht es ohne Laden, ${d >= 2 ? `und du bist ${min(d)} früher da` : d > -2 ? "und du bist genauso schnell da" : `das dauert ${min(-d)} länger`}.`; }
    else if (now && fast.kmh < now.kmh && now.min - fast.min >= 2) said = `Langsamer ist hier schneller: Mit ${fast.kmh} bist du ${min(now.min - fast.min)} früher da, weil du kürzer lädst.`;
    else if (now && best.kmh < now.kmh) said = `Mit ${best.kmh} ${now.min - best.min > -1 ? "bist du genauso schnell da und sparst" : `dauert es ${min(best.min - now.min)} länger, du sparst`} ${eur(now.eur - best.eur)}.`;
    else if (now && fast.kmh > now.kmh && now.min - fast.min >= 3) said = `Mit ${fast.kmh} wärst du ${min(now.min - fast.min)} früher da, für ${eur(fast.eur - now.eur)} mehr.`;
    out.push(`<div class="row block"><span class="tx">Tempo${said ? `<small>${said}</small>` : ""}</span><div class="speeds">${t.map((r) => `<button data-do="tipspeed" data-arg="${r.kmh}" aria-pressed="${r === now}"><b>${r.kmh}</b><span>${dur(r.min)}</span><span>${r.eur ? eur(r.eur) : "0 €"}</span></button>`).join("")}</div></div>`);
  }
  if (a.depart.length) {
    const l = a.depart, lo = Math.min(...l.map((r) => r.min)), hi = Math.max(...l.map((r) => r.min)), best = l.find((r) => r.best), gain = l[0].min - best.min;
    out.push(`<div class="row block"><span class="tx">Abfahrt<small>${best === l[0] || gain < 4 && l[0].eur - best.eur < 1 ? `${S.when === "now" ? "Jetzt" : "Deine Zeit"} passt. Zwischen ${clock(l.reduce((x, r) => (r.min > x.min ? r : x)).t)} und später dauert es bis zu ${dur(hi - l[0].min)} länger.`.replace(/Zwischen (.*?) und später dauert es bis zu/, "Um $1 Uhr dauert es") : `Um ${clock(best.t)} Uhr ${gain >= 4 ? `bist du ${Math.round(gain)} min schneller` : `zahlst du ${eur(l[0].eur - best.eur)} weniger`}.`}</small></span><div class="bars">${l.map((r, i) => `<button data-do="tiptime" data-arg="${r.t}" aria-label="${clock(r.t)} Uhr, ${dur(r.min)}" class="${r === best ? "best" : ""}" aria-pressed="${i === 0}"><i style="height:${Math.round(14 + (34 * (r.min - lo)) / Math.max(8, hi - lo))}px"></i><span>${i ? new Date(r.t * 1000).getHours() : S.when === "now" ? "jetzt" : clock(r.t)}</span></button>`).join("")}</div></div>`);
  }
  return out.length ? `<h2>Geht es besser?</h2><div class="list">${tie(out.join(""))}</div>` : "";
}

// ---------- Fahrt ----------
const toward = (name) => (name === "Zuhause" ? "nach Hause" : "nach " + name);
function tripCard(t, small) {
  const n = t.next, ch = t.status === "charge", stay = t.stay, kmTo = (x) => `<div class="big">${nf(x.km, x.km < 10 ? 1 : 0)}<small>km bis ${esc(x.name)}</small></div>`;
  const head = stay ? `<div class="big">${esc(stay.name)}</div><p class="note">${stay.until > Date.now() / 1000 ? `Weiter um ${clock(stay.until)}` : "Es kann weitergehen"}${stay.fill ? `. Laden bei ${esc(stay.fill.name)} bis ${stay.goal} %` : ""}</p>`
    : ch ? `<div class="big">${Math.round(t.soc)} %<small>von ${n.goal} %</small></div><p class="note">${t.soc >= n.goal ? "Reicht. Du kannst weiterfahren" : `Noch rund ${dur(n.charge_min)} bei ${esc(n.name)}`}${t.real_kw ? `, gerade rund ${t.real_kw} kW` : ""}</p>`
    : !n ? `<div class="big">${nf(t.km_left, t.km_left < 10 ? 1 : 0)}<small>km bis ${esc(t.dest.name)}</small></div><p class="note">Kein Laden mehr nötig</p>`
    : n.kind === "halt" ? `${kmTo(n)}<p class="note">in ${dur(n.min)} mit rund ${n.soc} %${n.fill ? `, dort laden bei ${esc(n.fill.name)}` : ""}</p>` : `${kmTo(n)}<p class="note">in ${dur(n.min)} mit rund ${n.soc} %, dann bis ${n.goal} % laden (${dur(n.charge_min)}${n.ct ? `, ${nf(n.ct)} ct ${esc(n.how)}` : ""}) ${avail(n.avail)}</p>`;
  return `<${small ? (t.quiet ? 'button data-do="peek"' : 'button data-tab="route"') : "section"} class="card live ${ch || stay ? "charge" : ""}" style="margin-top:1rem"><div class="cap">${ch ? ic.bolt : stay ? ic.pin : ic.nav}<span>${ch ? "Lädt auf dem Weg" : stay ? "Aufenthalt auf dem Weg" : "Unterwegs"} ${esc(toward(t.dest.name))}</span></div>${tie(head)}<p class="note" style="margin-top:.6rem">Ankunft ${moment(t.eta)} mit ${t.arrival_soc}\u00a0%${t.late >= 4 ? `, ${t.late}\u00a0min durch ${esc(t.jam || "Verkehr")}` : ""}</p></${small ? "button" : "section"}>`;
}
function vTrip(t) {
  const old = live?.kind === "trip" && live.el.isConnected ? live.el : null, rest = (t.ahead || []).slice(t.status === "charge" ? 1 : 0), p = t.plan, n = t.next, y = t.s != null && p.trace;
  put(`<h1>Unterwegs</h1><p class="sub">Akku ${t.soc_src === "Auto" ? "vom Auto, " + ago(t.soc_age) : t.soc_src === "Eingabe" ? "von dir, " + ago(t.soc_age) : "gerechnet"} · Verbrauch ${t.corr === 1 ? "wie geplant" : (t.corr > 1 ? "+" : "−") + Math.abs(Math.round((t.corr - 1) * 100)) + " %"}</p>${tripCard(t)}${t.why ? `<div class="list" style="margin:.75rem 0"><div class="row"><span class="tx">Von selbst erkannt<small>${esc(t.why)}. ${t.quiet ? "Meldet sich nur, wenn der Akku nicht reicht oder es einen besseren Weg gibt" : "Du wirst ganz begleitet"}</small></span></div></div><div class="btns" style="margin-bottom:.75rem">${t.quiet ? `<button class="btn main" data-do="tjoin">Ganz begleiten</button>` : ""}<button class="btn" data-do="twrong">Falsches Ziel</button></div>` : ""}${t.offer ? `<section class="card offer" style="margin:.75rem 0">${cap(ic.route, "Bessere Route", "green")}<p class="note"><b>${tie(esc(t.offer.text))}</b></p><p class="note">${t.offer.why ? tie(esc(t.offer.why)) + ". " : ""}Ankunft ${moment(t.offer.eta)} mit ${t.offer.soc}\u00a0%</p><div class="btns"><button class="btn main" data-do="tswap" data-arg="1">Übernehmen</button><button class="btn" data-do="tswap" data-arg="">Nein danke</button></div></section>` : ""}<div id="map"></div>
  ${t.stay ? `<button class="btn main" style="margin-top:.75rem" data-do="tgo">${ic.nav}Weiterfahren</button>` : ""}${y ? `<section class="card" style="margin-top:.75rem">${chart(p, t.s, `Jetzt ${Math.round(t.soc)}\u00a0% bei km ${nf(t.s / 1000)}`)}</section>` : ""}
  ${rest.length ? `<div class="list" style="margin-top:.75rem">${rest.map((r) => `<div class="row"><span class="tx">${esc(r.name)}<small>${tie(r.kind === "stop" ? `mit rund ${r.soc} %, bis ${r.goal} % laden, ${dur(r.charge_min)}` : `mit rund ${r.soc} %${r.stay ? `, ${stayText(r.stay)} Aufenthalt` : ""}`)}</small></span><span class="val">${moment(r.eta)}</span></div>`).join("")}<div class="row"><span class="tx">${esc(t.dest.name)}<small>mit rund ${t.arrival_soc} %</small></span><span class="val">${moment(t.eta)}</span></div></div>` : ""}
  <section class="card" style="margin-top:.75rem;padding:.35rem 1rem"><div class="row" ${flat}><span class="tx">Akku jetzt<small>Stimmt nicht? Hier anpassen</small></span><div class="step"><button data-do="tsoc" data-arg="-1" aria-label="weniger">−</button><output id="tsoc">${Math.round(t.soc)} %</output><button data-do="tsoc" data-arg="1" aria-label="mehr">+</button></div></div></section>
  <div class="btns"><a class="btn ${t.stay ? "" : "main"}" style="text-decoration:none" href="${esc(t.gmaps)}" target="_blank" rel="noopener">${ic.nav}Google Maps</a><button class="btn" data-do="replan">Neu planen</button><button class="btn" data-do="tshare">Ankunft teilen</button>${n && t.status === "drive" ? (n.kind === "stop" ? `<button class="btn" data-do="tother">Andere Säule</button>` : `<button class="btn" data-do="thalt">Halt auslassen</button>`) : t.status === "charge" && n?.plan_b ? `<a class="btn" style="text-decoration:none" href="${esc(navUrl(n.plan_b))}" target="_blank" rel="noopener">Plan B: ${esc(n.plan_b.name)}</a>` : ""}</div>
  <h2>Verlauf</h2><div class="list">${t.events.map((e) => `<div class="row"><span class="tx">${esc(e.text)}</span><span class="val">${clock(e.ts)}</span></div>`).join("")}</div>${t.quiet ? `<button class="btn" style="margin-top:.75rem" data-do="unpeek">Andere Fahrt planen</button>` : `<button class="btn red" style="margin-top:.75rem" data-do="tend">Fahrt beenden</button>`}`);
  if (old) { $("#map").replaceWith(old); live.map.resize(); }
  drawMap({ kind: "trip", plan: p, line: p.line, stops: p.stops, halts: p.halts, pos: t.pos }); track();
  if (y) { const here = () => { const c = $("#cur"), X = chX(p, t.s / 1000); c.setAttribute("visibility", "visible"); for (const a of ["x1", "x2"]) c.children[0].setAttribute(a, X); c.children[1].setAttribute("cx", X); c.children[1].setAttribute("cy", chY(t.soc)); }; scrub(p, here); here(); }
}
function shareTrip() {
  const t = S.state.trip, n = t.next, text = `Ich bin unterwegs ${toward(t.dest.name)} und gegen ${moment(t.eta)} Uhr da.${n?.kind === "stop" && t.status !== "charge" ? ` Vorher lade ich noch rund ${n.charge_min} min.` : ""}`;
  if (!inApp && navigator.share) return navigator.share({ text }).catch(() => {}); leave("https://wa.me/?text=" + encodeURIComponent(text));
}
function track() { if (S.watch != null || !navigator.geolocation || !matchMedia("(pointer: coarse)").matches) return; // nur das Handy fährt mit
  let last = 0; S.watch = navigator.geolocation.watchPosition((p) => { if (Date.now() - last < 12000) return; last = Date.now(); api("trip/position", "POST", { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, ts: p.timestamp }).then((t) => { if (S.state) S.state.trip = t; if (!t.active) { untrack(); render(); } }).catch(() => {}); }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 }); }
function untrack() { if (S.watch != null) { navigator.geolocation.clearWatch(S.watch); S.watch = null; } }

// ---------- Karte ----------
let lib; const decode = (t) => { const o = []; let i = 0, la = 0, lo = 0; while (i < t.length) for (const k of [0, 1]) { let b, s = 0, v = 0; do { b = t.charCodeAt(i++) - 63; v |= (b & 31) << s; s += 5; } while (b >= 32); const d = v & 1 ? ~(v >> 1) : v >> 1; if (k) { lo += d; o.push([lo / 1e5, la / 1e5]); } else la += d; } return o; };
let live = null; // die eine Karte, die gerade zu sehen ist
/* o: kind, line, plan, stops, halts, others, pos, pins, me, pick, credit. Steht die Karte schon, bekommt sie nur neuen Inhalt */
async function drawMap(o) {
  const el = $("#map"); if (!el) return;
  if (live && live.el === el) return paintMap(o);
  live?.map.remove(); live = null; el.innerHTML = "";
  try {
    if (!lib) { document.head.insertAdjacentHTML("beforeend", '<link rel="stylesheet" href="/ioniq/static/vendor/maplibre-gl.css">'); lib = await import("/ioniq/static/vendor/maplibre-gl.mjs"); }
    const dark = isDark(), plain = { version: 8, sources: { land: { type: "geojson", data: "/ioniq/static/vendor/basemap.json" } }, layers: [{ id: "sea", type: "background", paint: { "background-color": dark ? "#0b1a26" : "#BFDDF2" } }, { id: "land", type: "fill", source: "land", paint: { "fill-color": dark ? "#1b1f23" : "#EEF1EA" } }, { id: "edge", type: "line", source: "land", paint: { "line-color": dark ? "#39424a" : "#B9C2B4", "line-width": 1 } }] };
    const style = await fetch(`https://tiles.openfreemap.org/styles/${dark ? "dark" : "liberty"}`, { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : plain)).catch(() => plain); if (!el.isConnected || live?.el === el) return live?.el === el ? paintMap(o) : undefined;
    const box = frame(o), m = new lib.Map({ container: el, style, ...(box ? { bounds: box, fitBoundsOptions: fitting(o) } : { center: [10.4, 51.2], zoom: 5 }), attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false });
    m.touchZoomRotate.disableRotation(); live = { el, map: m, kind: o.kind, marks: [], dots: [], fixed: [], dark, line: o.line }; el.dataset.map = 1;
    m.addControl(new lib.AttributionControl({ compact: true, customAttribution: ["© OpenStreetMap", o.credit].filter(Boolean).join(", ") }), "top-right");
    const shut = () => { const a = el.querySelector(".maplibregl-ctrl-attrib"); a?.classList.remove("maplibregl-compact-show"); a?.removeAttribute("open"); }; shut(); m.once("load", shut);
    let raf = 0; m.on("move", () => { raf ||= requestAnimationFrame(() => { raf = 0; crowd(); }); });
    const mine = live; m.on("load", () => { mine.ready = true; if (live === mine) paintLines(); }); paintMap(o);
  } catch (e) { console.warn("[Ioniq] Karte", e); el.innerHTML = '<div class="load">Karte nicht verfügbar</div>'; }
}
const frame = (o) => { const f = o.line ? decode(o.line) : [...(o.pins || []).slice(0, 10).map((x) => [x.lon, x.lat]), ...(o.me ? [[o.me.lon, o.me.lat]] : [])]; return f.length ? f.reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[0]), Math.max(a[3], c[1])], [180, 90, -180, -90]) : null; };
const fitting = (o) => ({ padding: o.line ? 34 : { top: 48, bottom: 26, left: 36, right: 36 }, maxZoom: 13.5 });
function paintMap(o) {
  const moved = live.line !== o.line; Object.assign(live, { o, pick: o.pick, star: !o.line, line: o.line }); live.dots.forEach((d) => d.remove()); live.dots = []; live.fixed = [];
  const dot = (c, at, txt = "", z = 5) => { live.fixed.push(at); const e = document.createElement("div"); e.innerHTML = `<div class="pin ${c}">${txt}</div>`; e.style.zIndex = z; live.dots.push(new lib.Marker({ element: e }).setLngLat(at).addTo(live.map)); };
  live.way = null;
  if (o.line) {
    const way = decode(o.line); let sum = 0; live.way = way; live.cum = way.map((c, i) => (sum += i ? Math.hypot((c[0] - way[i - 1][0]) * Math.cos((c[1] * Math.PI) / 180), c[1] - way[i - 1][1]) : 0));
    (o.halts || []).forEach((h) => dot("halt", [h.lon, h.lat])); (o.stops || []).forEach((s, i) => dot("stop", [s.lon, s.lat], i + 1)); dot("end", way.at(-1), "", 4); dot("car", o.pos ? [o.pos.lon, o.pos.lat] : way[0], "", 6);
    if (moved && live.ready) live.map.fitBounds(frame(o), { ...fitting(o), duration: calm() === "auto" ? 0 : 500 });
  } else if (o.me) dot("car", [o.me.lon, o.me.lat]);
  if (live.ready) paintLines(); setPins(o.pins || []);
}
/* Die Strecke trägt die Farbe des Akkustands, andere Wege liegen grau darunter */
function paintLines() {
  const m = live.map, { o, dark, way } = live, geo = (l) => ({ type: "FeatureCollection", features: l }), feat = (c, properties = {}) => ({ type: "Feature", properties, geometry: { type: "LineString", coordinates: c } }); if (!way && !m.getSource("r")) return;
  if (!m.getSource("r")) {
    const round = { "line-join": "round", "line-cap": "round" }; m.addSource("alt", { type: "geojson", data: geo([]) }); m.addSource("r", { type: "geojson", lineMetrics: true, data: geo([]) });
    m.addLayer({ id: "alt", type: "line", source: "alt", layout: round, paint: { "line-color": dark ? "#5b6670" : "#9AA5B1", "line-width": 5, "line-opacity": 0.85 } }); m.addLayer({ id: "r0", type: "line", source: "r", layout: round, paint: { "line-color": dark ? "#001a38" : "#fff", "line-width": 8 } }); m.addLayer({ id: "r1", type: "line", source: "r", layout: round, paint: { "line-color": dark ? "#409CFF" : "#007AFF", "line-width": 4.5 } });
    m.on("click", "alt", (e) => ACT.variant(e.features[0].properties.i));
  }
  m.getSource("r").setData(geo(way ? [feat(way)] : [])); m.getSource("alt").setData(geo((o.others || []).map((x) => feat(decode(x.line), { i: x.i }))));
  const t = o.plan?.trace; let last = -1; const g = []; if (t) for (const [k, v] of t) { const q = Math.min(1, Math.max(k / t.at(-1)[0], last + 0.0004)); if (q > last && q <= 1) { g.push(q, shade(v, dark)); last = q; } }
  m.setPaintProperty("r1", "line-gradient", g.length > 4 ? ["interpolate", ["linear"], ["line-progress"], ...g] : null);
}
/* Punkt auf der Strecke, share von 0 bis 1 */
function probe(share) {
  if (!live?.way) return; if (share == null) { live.probe?.remove(); live.probe = null; return; }
  const { way, cum } = live, s = share * cum.at(-1); let i = cum.findIndex((c) => c >= s); i = Math.max(1, i < 0 ? cum.length - 1 : i); const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1), at = [0, 1].map((k) => way[i - 1][k] + f * (way[i][k] - way[i - 1][k]));
  if (!live.probe) { const e = document.createElement("div"); e.innerHTML = '<div class="pin probe"></div>'; e.style.zIndex = 9; live.probe = new lib.Marker({ element: e }).setLngLat(at).addTo(live.map); } else live.probe.setLngLat(at);
}
/* Preisnadeln. Wo sie sich überlappen, bleibt die bessere lesbar, die anderen werden zum Punkt. */
function setPins(pins) {
  if (!live || !live.el.isConnected) return; live.marks.forEach((x) => x.mark.remove());
  live.marks = pins.map((p, i) => {
    const e = document.createElement("div"); e.innerHTML = `<button class="tag ${tone(p)}${i || !live.star ? "" : " best"}" aria-label="${esc(p.name)}, ${nf(p.ct)} Cent"><span>${nf(p.ct)}</span></button>`;
    e.firstChild.onclick = (ev) => { ev.stopPropagation(); live.pick?.(p); };
    return { e, p, i, mark: new lib.Marker({ element: e, anchor: "bottom", offset: [0, -3] }).setLngLat([p.lon, p.lat]).addTo(live.map) };
  });
  crowd();
}
function crowd() {
  if (!live) return; const used = live.fixed.map((at) => { const q = live.map.project(at); return [q.x - 13, q.y - 13, q.x + 13, q.y + 13]; });
  for (const x of live.marks) {
    const q = live.map.project([x.p.lon, x.p.lat]), w = 12 + nf(x.p.ct).length * 9, r = [q.x - w / 2, q.y - 32, q.x + w / 2, q.y], hit = used.some((u) => r[0] < u[2] + 3 && r[2] > u[0] - 3 && r[1] < u[3] + 2 && r[3] > u[1] - 2);
    x.e.firstChild.classList.toggle("dot", hit); x.e.style.zIndex = hit ? 0 : x.i ? 1 : 3; if (!hit) used.push(r);
  }
}
const routeMap = () => {
  const p = S.shown, inside = new Set(p.stops.map((s) => s.key || s.id)), seen = new Set([p.line.slice(0, 400) + p.line.length]);
  const others = S.plan.variants.map((v, i) => ({ i, line: v.plan.line, kind: v.plan.kind })).filter((x) => x.line !== p.line && (x.kind === "other" || x.kind === "land" || p.kind) && !seen.has(x.line.slice(0, 400) + x.line.length) && seen.add(x.line.slice(0, 400) + x.line.length)).slice(0, 3);
  const pins = []; for (const x of S.plan.way.filter((x) => !x.why && x.sure && !inside.has(x.id)).sort((a, b) => a.ct + a.detour / 2 - b.ct - b.detour / 2)) if (!pins.some((q) => q.lat === x.lat && q.lon === x.lon)) pins.push(x);
  drawMap({ kind: "route", plan: p, line: p.line, stops: p.stops, halts: p.halts, others, credit: S.plan.credit, pick: (x) => waySheet(x.id), pins: pins.slice(0, 40) });
};

// ---------- Laden ----------
function vLaden() {
  put(`<h1>Laden</h1><div class="seg" style="margin-top:.9rem">${[["near", "In der Nähe"], ["log", "Protokoll"]].map(([k, n]) => `<button data-do="lview" data-arg="${k}" aria-pressed="${S.view === k}">${n}</button>`).join("")}</div><div id="lbody">${loading()}</div>`);
  S.view === "near" ? nearOpen() : vLog();
}
const KEEP = store.get("ioniq_near"); if (KEEP) Object.assign(S.f, KEEP, { ops: [], all: false });
const here = () => S.tab === "laden" && S.view === "near" && !!$("#lbody");
const nearLoad = async (now) => { const a = S.at, q = new URLSearchParams({ to: S.goal, r: S.radius }); if (a) { q.set("lat", a.lat.toFixed(5)); q.set("lon", a.lon.toFixed(5)); } if (now) q.set("live", 1); const d = await api("chargers?" + q); S.near = { ...d, at: a || d.at }; if (now) S.nearTs = Date.now(); };
/* Erst zeigen, was schon gespeichert ist, dann den genauen Standort und die Belegung nachladen */
async function nearOpen(force) {
  if (S.near) nearPaint(true);
  try {
    if (!S.near) { await nearLoad(false); if (here()) nearPaint(true); }
    if (force || !S.at || Date.now() - S.at.ts > 180000) { const old = S.at || S.near.at; await locate().catch(() => {}); if (S.at && Math.hypot(S.at.lat - old.lat, (S.at.lon - old.lon) * 0.6) > 0.004) { await nearLoad(false); if (here()) nearPaint(true); } }
    if (force || Date.now() - S.nearTs > 60000) { await nearLoad(true); if (here()) nearPaint(); }
  } catch (e) { if (e instanceof Login) return welcome(); if (here() && !S.near) $("#lbody").innerHTML = `<div class="warnbox" style="margin-top:1rem"><b>Keine Säulen</b>${esc(e.message)}.</div>`; else toast(e.message); }
}
/* Essen, WC und Einkauf rund um die Säulen der Liste. Geholt wird das erst, wenn jemand danach filtert */
const wants = (x) => S.f.want.map((w) => S.amen.sites[x.id]?.[w]), wantText = (x) => [...new Map(wants(x).filter(Boolean).map((o) => [o.name + o.m, o])).values()].map((o) => (o.kind === "WC" ? "WC" : esc(o.name)) + (o.m ? " " + metres(o.m) : "")).join(" · ");
function amenities() {
  const n = S.near, key = [n.at.lat.toFixed(2), n.at.lon.toFixed(2), S.radius, S.f.ac].join(); if (!S.f.want.length || S.amen.key === key || S.amen.busy) return;
  S.amen.busy = key;
  run(async () => {
    try { const d = await api(`pauses?lat=${n.at.lat.toFixed(5)}&lon=${n.at.lon.toFixed(5)}&r=${S.radius}${S.f.ac ? "&ac=1" : ""}`); S.amen = { key, busy: "", sites: { ...S.amen.sites, ...d.sites } }; if (!d.whole) toast("Die Umgebung ist nicht für alle Säulen bekannt"); } finally { S.amen.busy = ""; }
    if (here()) nearPaint();
  });
}
const SORT = { score: (a, b) => a.score - b.score, ct: (a, b) => b.sure - a.sure || Math.round(a.each) - Math.round(b.each) || a.km - b.km, min: (a, b) => a.min + 2 * a.drive - b.min - 2 * b.drive, km: (a, b) => a.km - b.km };
function nearList() {
  const f = S.f, base = S.near.sites.filter((x) => x.ac === f.ac && !x.avoid && (f.ac || x.kw >= f.kw) && (!f.open || (x.open[0] > 0 && !x.broken)) && (!f.free || x.avail?.free) && wants(x).every(Boolean));
  return { base, hit: (f.ops.length ? base.filter((x) => f.ops.includes(x.name)) : base).slice().sort(SORT[f.sort]) };
}
function nearPaint(anew) {
  const body = $("#lbody"), n = S.near; if (!body) return; amenities(); const { base, hit } = nearList(), car = S.state?.car, top = hit[0];
  const low = top && S.f.sort === "score" ? hit.filter((x) => x.sure && !down(x) && top.eur - x.eur > 0.5).sort((a, b) => a.eur - b.eur || a.km - b.km)[0] : null;
  if (anew || !$("#map")) { body.innerHTML = `<button class="sub loc" data-do="relocate">${ic.reload}<span id="spot"></span></button><div id="map" class="near"></div><div id="best"></div><div id="ctl"></div><div id="hits"></div>`; drawMap({ me: n.at, pins: hit.slice(0, 40), credit: n.credit, pick: (x) => siteSheet(x.id) }); }
  else setPins(hit.slice(0, 40));
  $("#spot").textContent = spotText(n.at.src ? n.at : S.at) || "Standort aktualisieren";
  $("#best").innerHTML = top ? `<section class="card best"><button class="top" data-do="site" data-arg="${esc(top.id)}">${cap(ic.bolt, { score: "Beste Wahl jetzt", ct: "Am günstigsten", min: "Am schnellsten", km: "Am nächsten" }[S.f.sort], "green", 1)}<div class="cost"><div><div class="big ${tone(top)}">${top.sure ? "" : "~"}${nf(top.ct)}<small>ct</small></div><p class="note">${esc(via(top))}</p></div><div><div class="big">${eur(top.eur)}</div><p class="note">bis ${Math.max(S.goal, Math.min(100, top.soc + 1))} % in ${dur(top.min)}</p></div></div><h3>${esc(top.name)} ${avail(top.avail)}</h3><p class="note" style="margin:0">${esc(top.addr)}<br>${nf(top.km, top.km < 10 ? 1 : 0)} km · ${nf(top.kw)} kW${top.open[1] ? ` · ${esc(top.open[1])}` : ""}</p></button><div class="btns"><a class="btn main" style="text-decoration:none" href="${esc(navUrl(top))}" target="_blank" rel="noopener">${ic.nav}Hinfahren</a><button class="btn" data-do="site" data-arg="${esc(top.id)}">Details</button></div></section>${low ? `<p class="lead">Am günstigsten in der Nähe</p><div class="list">${siteRow(low)}</div>` : ""}` : `<div class="hint">${S.amen.busy ? "Was es rund um die Säulen gibt, wird gerade nachgesehen." : `Keine passende Säule im Umkreis von ${S.radius} km. Filter lockern oder weiter weg suchen.`}</div>`;
  if (anew || !$("#ctl").children.length) $("#ctl").innerHTML = "<div class=chips></div><section class=card style='margin-top:.75rem;padding:.35rem 1rem'></section>";
  const f = S.f, all = n.sites.filter((x) => x.ac === f.ac && !x.avoid && (f.ac || x.kw >= f.kw) && (!f.open || (x.open[0] > 0 && !x.broken)) && wants(x).every(Boolean));
  const c = $("#ctl .chips"), keep = c.scrollLeft; c.innerHTML = chip("nf", "open", f.open, "Offen") + chip("nf", "free", f.free, "Frei") + chip("nf", "kw", f.kw >= 100, "ab 100 kW") + Object.entries(PAUSE).map(([k, t]) => chip("want", k, f.want.includes(k), t)).join("") + chip("nf", "ac", f.ac, "Langsam, AC") + `<i class="sep"></i>` + opChips(f.free ? base : all, "nop", f.ops); c.scrollLeft = keep;
  $("#ctl .card").innerHTML = `<div class="row" style="padding:.4rem 0"><span class="tx">Laden bis<small>${car?.soc != null ? `Akku jetzt ${Math.round(car.soc)} %` : "Akku unbekannt, gerechnet ab 40 %"}</small></span>${stepper("goal", S.goal)}</div>`;
  const rest = hit.slice(1), show = f.all ? rest : rest.slice(0, 10);
  $("#hits").innerHTML = `<div class="seg" style="margin:.75rem 0">${[["score", "Beste"], ["ct", "Günstig"], ["min", "Schnell"], ["km", "Nah"]].map(([k, t]) => `<button data-do="nsort" data-arg="${k}" aria-pressed="${f.sort === k}">${t}</button>`).join("")}</div>
  ${show.length ? `<div class="list">${show.map(siteRow).join("")}</div>` : ""}${rest.length > show.length ? `<button class="btn" style="margin-top:.6rem" data-do="nall">Alle ${hit.length} zeigen</button>` : ""}${S.radius < 40 ? `<button class="btn" style="margin-top:.6rem" data-do="wider">Weiter weg suchen, bis ${S.radius < 30 ? 30 : 45} km</button>` : ""}
  <p class="foot">Preise je kWh ohne Grundgebühr, ~ geschätzt. Belegung ${n.live ? "von " + clock(n.ts) + " Uhr" : "lädt"}. ${esc(n.credit)}</p>`;
}
const siteRow = (x) => `<button class="row st" data-do="site" data-arg="${esc(x.id)}">${priceTag(x)}<span class="tx">${esc(x.name)}<small class="cut">${esc(x.addr)}</small><small>${nf(x.km, x.km < 10 ? 1 : 0)} km · ${nf(x.kw)} kW · ${dur(x.min)}</small>${S.f.want.length ? `<small>${wantText(x)}</small>` : ""}${x.open[0] < 2 ? `<small class="orange">${esc(x.open[1])}</small>` : ""}</span><span class="val"><b>${eur(x.eur)}</b>${free(x.avail)}</span></button>`;
function siteSheet(id) {
  const x = S.near.sites.find((s) => s.id === id); if (!x) return;
  run(async () => { S.settings ??= await api("settings"); const b = $("#sheet .ops"); if (b) b.innerHTML = opButtons(x); });
  sheet(esc(x.name), `${details(x)}<div class="list" style="margin-top:.75rem">${[[`Bis ${Math.max(S.goal, Math.min(100, x.soc + 1))} % laden`, `<b>${eur(x.eur)}</b>${dur(x.min)}, ${nf(x.kwh, 1)} kWh`], ["Entfernung", `<b>${nf(x.km, x.km < 10 ? 1 : 0)} km</b>du kommst mit ${Math.max(0, x.soc)} % an`], ["Leistung", x.plugs.map(([k, n]) => `${n || "?"} × ${nf(k)} kW`).join("<br>")], ["Geöffnet", esc(x.open[1])]].filter((r) => r[1]).map(([a, b]) => `<div class="row"><span class="tx">${a}</span><span class="val">${b}</span></div>`).join("")}</div>${x.note ? `<div class="hint">${esc(x.note)}.</div>` : ""}
  <div class="btns"><a class="btn main" style="text-decoration:none" href="${esc(navUrl(x))}" target="_blank" rel="noopener">${ic.nav}Hinfahren</a><button class="btn" data-do="siteroute" data-arg="${esc(x.id)}">${ic.route}Route planen</button></div><div class="ops">${S.settings ? opButtons(x) : ""}</div><div id="walk"></div>`);
  walkLoad(x, Date.now() / 1000 + x.drive * 60);
}
/* Was es in Laufweite gibt, für das Blatt einer Säule in der Liste */
async function walkLoad(x, t) {
  const k = nearKey(x); try { S.about[k] ??= (await api(`nearby?lat=${x.lat.toFixed(5)}&lon=${x.lon.toFixed(5)}&t=${Math.round(t)}`)).rows; } catch { return; }
  const box = $("#walk"); if (box) box.innerHTML = walkHtml(S.about[k]);
}
function vLog() {
  if (!S.charges) { run(async () => { [S.charges, S.history] = await Promise.all([api("charges"), api("history?days=7")]); if (S.tab === "laden" && S.view === "log") vLog(); }); return; }
  const { rows, stats } = S.charges, a = stats.all; let last = "";
  $("#lbody").innerHTML = `<p class="sub" style="margin:.9rem .25rem 0">${a.n ? `${a.n} Ladungen, ${nf(a.kwh)} kWh, ${eur(a.euro)}` : "Jede Ladung landet hier von allein"}</p>
  <div class="wide" style="margin-top:.75rem"><section class="card">${cap(ic.euro, "Kosten je Monat", "pink")}<div class="big">${eur(stats.month.euro)}</div><p class="note">diesen Monat${stats.month.ct ? `, im Schnitt ${nf(stats.month.ct)} ct je kWh` : ""}</p>${bars(stats.months)}</section><section class="card">${cap(ic.bolt, "Akku, 7 Tage", "green")}${socLine(S.history.points)}</section></div>
  <h2>Ladungen</h2>${rows.length ? `<div class="list">${rows.map((r) => { const dd = day(r.start), first = dd !== last; last = dd; return `<button class="row icon" data-do="charge" data-arg="${r.id}"><span class="ico" style="background:${r.place === "Zuhause" ? "var(--c3)" : "var(--c2)"}">${r.place === "Zuhause" ? ic.home : ic.bolt}</span><span class="tx">${esc(r.place || "Unterwegs")}<small>${first ? dd + ", " : ""}${clock(r.start)} · ${Math.round(r.soc0)} → ${Math.round(r.soc1)} %</small></span><span class="val"><b>${eur((r.kwh_in * r.ct) / 100)}</b>${nf(r.kwh_in, 1)} kWh</span></button>`; }).join("")}</div><p class="foot">Energie aus der Säule, geschätzt aus dem Akkustand. Antippen zum Ändern.</p>` : `<section class="card"><p class="note">Noch keine Ladung aufgezeichnet.</p></section>`}`;
}
function bars(m, label = "Ladekosten je Monat", fill = "var(--c2)") { if (!m.length) return ""; const W = 320, H = 96, mx = Math.max(...m.map((x) => x.euro), 1), n = Math.max(m.length, 6), w = W / n; return `<svg class="chart" viewBox="0 0 ${W} ${H + 16}" role="img" aria-label="${label}">${m.map((x, i) => { const h = Math.max(3, (x.euro / mx) * (H - 16)), k = i + n - m.length; return `<rect x="${k * w + 6}" y="${H - h}" width="${w - 12}" height="${h}" rx="5" fill="${fill}"/><text x="${k * w + w / 2}" y="${H - h - 4}" text-anchor="middle">${nf(x.euro)}</text><text x="${k * w + w / 2}" y="${H + 13}" text-anchor="middle">${new Date(x.key + "-15").toLocaleDateString("de-DE", { month: "short" })}</text>`; }).join("")}</svg>`; }
function socLine(p) { if (p.length < 2) return `<p class="note" style="margin-top:.6rem">Der Verlauf füllt sich mit den nächsten Werten vom Auto.</p>`; const W = 320, H = 120, L = 24, t1 = Date.now() / 1000, t0 = t1 - 7 * 86400, x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - 4), y = (v) => 6 + (1 - v / 100) * (H - 12); return `<svg class="chart" viewBox="0 0 ${W} ${H + 14}" role="img" aria-label="Akkustand der letzten sieben Tage">${[0, 50, 100].map((v) => `<line class="g" x1="${L}" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 4}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join("")}<polyline points="${p.map((a) => `${x(a[0]).toFixed(1)},${y(a[1]).toFixed(1)}`).join(" ")}" fill="none" stroke="var(--ok)" stroke-width="2.2" stroke-linejoin="round"/>${[6, 4, 2, 0].map((d) => `<text x="${x(t1 - d * 86400) - (d ? 0 : 4)}" y="${H + 12}" text-anchor="${d ? "middle" : "end"}">${new Date((t1 - d * 86400) * 1000).toLocaleDateString("de-DE", { weekday: "short" })}</text>`).join("")}</svg>`; }
function chargeSheet(id) { const r = S.charges.rows.find((x) => x.id === +id); sheet("Ladung", `<p class="note" style="margin:0 .25rem">${day(r.start)}, ${clock(r.start)} bis ${clock(r.end)} · ${Math.round(r.soc0)} → ${Math.round(r.soc1)} % · ${nf(r.kwh, 1)} kWh im Akku</p><label class="lbl" for="cp">Ort oder Betreiber</label><input class="inp" id="cp" value="${esc(r.place)}"><label class="lbl" for="ck">Energie aus der Säule in kWh</label><input class="inp" id="ck" inputmode="decimal" value="${nf(r.kwh_in, 1)}"><label class="lbl" for="cc">Preis in ct je kWh</label><input class="inp" id="cc" inputmode="decimal" value="${nf(r.ct, 1)}"><div class="btns"><button class="btn red" data-do="cdel" data-arg="${r.id}">Löschen</button><button class="btn main" data-do="csave" data-arg="${r.id}">Sichern</button></div>`); }
const num = (id) => { const v = parseFloat($(id).value.replace(/\./g, "").replace(",", ".")); return Number.isFinite(v) ? v : null; };

// ---------- Mehr ----------
function vMehr() {
  if (!S.settings) { put(`<h1>Mehr</h1>${loading()}`); run(async () => { S.settings = await api("settings"); if (S.tab === "mehr") vMehr(); }); return; }
  const s = S.settings.settings, ph = S.settings.phones.find((p) => p.id === s.notify.phone) || (S.settings.phones.length === 1 ? S.settings.phones[0] : null);
  const r = (icon, color, name, val, arg) => `<button class="row icon" data-do="set" data-arg="${arg}"><span class="ico" style="background:${color}">${icon}</span><span class="tx">${name}</span><span class="val">${val}</span><span class="go">${ic.go}</span></button>`;
  put(`<h1>Mehr</h1><h2>Planen</h2><div class="list">${r(ic.route, "#0A84FF", "Tempo und Reserve", `${s.plan.cruise_kmh} km/h`, "plan")}${r(ic.bolt, "#1E8E3E", "Betreiber", esc(s.plan.prefer.join(", ") || "alle"), "cpo")}${r(ic.leaf, "#00857E", "Verbrauch", `${nf(S.state?.consumption.mixed, 1)} kWh/100 km`, "use")}${r(ic.pin, "#C54F00", "Orte", s.places.length, "places")}${r(ic.cal, "#9A3FC8", "Termine", s.agenda.on ? "an" : "aus", "agenda")}</div>
  <h2>Auto</h2><div class="list">${r(ic.car, "#5856D6", "Fahrzeug", nf(s.car.usable_kwh, 1) + " kWh", "car")}${r(ic.doc, "#00857E", "Leasing", s.leasing.start ? nf(s.leasing.km_per_year) + " km/Jahr" : "eintragen", "leasing")}${r(ic.euro, "#E0204A", "Strompreise", "", "tariffs")}</div>
  <h2>Mitteilungen und Dienste</h2><div class="list">${r(ic.bell, "#FF3B30", "Mitteilungen", esc(ph?.name || "Handy wählen"), "notify")}${r(ic.key, "#6E6E73", "TomTom", s.tomtom_key ? "aktiv" : "aus", "tomtom")}${r(ic.fuel, "#C54F00", "Tankpreise", !s.fuel_key ? "aus" : S.settings.fuel.error ? "Fehler" : `${S.settings.fuel.count} Tankstellen`, "fuel")}${r(ic.check, "#9A3FC8", "Dienste prüfen", "", "check")}</div>
  <h2>Home Assistant</h2><div class="list">${r(ic.link, "#1E8E3E", "Verbindungen", !s.guard.on ? "aus" : S.state?.links?.bad.length ? `<span class="orange">${S.state.links.bad.length} gestört</span>` : S.state?.links?.fine ? "alles läuft" : "", "guard")}${r(ic.user, "#00857E", "Benutzer", "", "access")}${r(ic.box, "#5856D6", "Paket einspielen", "", "pack")}${r(ic.down, "#0A84FF", "Version", S.state?.update ? `<span class="blue">${esc(S.state.update)} ist da</span>` : esc(S.state?.version || ""), "update")}</div>
  <p class="foot">Karte: OpenFreeMap, OpenMapTiles. Ladesäulen: MobiData BW (dl-de/by-2-0), NDW (CC0), OpenStreetMap${s.tomtom_key ? ", TomTom" : ""}. Wetter: Open-Meteo${s.fuel_key ? ", Tankerkönig (CC BY 4.0)" : ""}.</p>${embedded ? "" : `<button class="btn red" style="margin-top:1rem" data-do="logout">Abmelden</button>`}`);
}
const TICK = `<span class="go" style="width:1.2rem;color:var(--on);opacity:1">${ic.check}</span>`;
const swi = (k, on, name, sub = "") => `<div class="row"><span class="tx">${name}${sub ? `<small>${sub}</small>` : ""}</span><button class="switch" role="switch" aria-checked="${on}" aria-label="${name}" data-do="sw" data-arg="${k}"></button></div>`;
const inp = (id, name, v, mode = "decimal") => `<label class="lbl" for="${id}">${name}</label><input class="inp" id="${id}" ${mode === "date" ? 'type="date"' : `inputmode="${mode}"`} value="${esc(v)}">`;
const saveBtn = (k) => `<button class="btn main" style="margin-top:1rem" data-do="save" data-arg="${k}">Sichern</button>`;
function setSheet(k) {
  const s = S.settings.settings, p = s.plan;
  const F = {
    plan: () => ["Tempo und Reserve", inp("f1", "Reisetempo auf der Autobahn in km/h", p.cruise_kmh, "numeric") + inp("f2", "Reserve am Ziel in %", p.arrival_soc, "numeric") + inp("f3", "Reserve am Ladestopp in %", p.min_stop_soc, "numeric") + inp("f4", "Möglichst nicht voller als %", p.max_charge_soc, "numeric") + inp("f5", "Anhalten und Anstecken in min", p.overhead_min, "numeric") + `<span class="lbl">Was zählt mehr?</span><div class="seg" id="strat">${[["fast", "Zeit"], ["balanced", "Beides"], ["cheap", "Preis"]].map(([v, n]) => `<button data-do="seg" data-arg="${v}" aria-pressed="${p.strategy === v}">${n}</button>`).join("")}</div><div class="list" style="margin-top:.9rem">${swi("plan.precondition", p.precondition, "Akku wird vorgeheizt", "Von Hand im Auto starten, sonst lädt er im Winter langsamer")}</div>` + saveBtn("plan")],
    cpo: () => ["Betreiber", `<p class="note" style="margin:0 .25rem">Die Bevorzugten bekommen einen kleinen Vorsprung. Liegt keiner am Weg oder ist ein anderer deutlich günstiger, nimmt die App den.</p>` + inp("f1", "Bevorzugt, mit Komma getrennt", p.prefer.join(", "), "text") + inp("f2", "Nie vorschlagen", p.avoid.join(", "), "text") + inp("f3", "Mindestleistung in kW", p.min_power_kw, "numeric") + `<p class="foot">Passt damit nichts, plant die App mit langsameren Säulen weiter und sagt es dazu. Supermärkte wie Lidl haben meist 50 bis 60 kW.</p>` + saveBtn("cpo")],
    places: () => ["Orte", `<div class="list">${s.places.map((x, i) => `<div class="row"><span class="tx">${esc(x.name)}<small>${esc(x.sub)}</small></span><button class="x" data-do="pdel" data-arg="${i}" aria-label="Löschen">${ic.x}</button></div>`).join("") || '<div class="row"><span class="tx">Noch keine</span></div>'}</div>${S.to && !S.to.me ? `<button class="btn" style="margin-top:.75rem" data-do="padd">„${esc(S.to.name)}“ merken</button>` : '<p class="foot">Ein Ziel unter Route wählen, dann lässt es sich hier merken.</p>'}`],
    car: () => ["Fahrzeug", inp("f0", "Name", s.car.name, "text") + inp("f1", "Nutzbarer Akku in kWh", nf(s.car.usable_kwh, 1)) + inp("f2", "Gewicht mit Fahrer in kg", s.car.mass_kg, "numeric") + `<div class="list" style="margin-top:.9rem">${swi("car.heat_pump", s.car.heat_pump, "Wärmepumpe")}</div>${S.settings.cars.length > 1 ? `<h2>Datenquelle</h2><div class="list">${S.settings.cars.map((c) => `<button class="row" data-do="dev" data-arg="${esc(c.id)}"><span class="tx">${esc(c.name)}<small>${c.source === "pleos" ? "Hyundai-Schnittstelle" : "Bluelink"}</small></span>${s.car.device === c.id ? TICK : ""}</button>`).join("")}</div>` : ""}${S.settings.thermometers?.length ? `<h2>Außentemperatur</h2><div class="list">${[{ id: "", name: "Automatisch", sub: S.state?.car?.temp_src && !s.car.thermometer ? S.state.car.temp_src : "" }, ...S.settings.thermometers].map((t) => `<button class="row" data-do="thermo" data-arg="${esc(t.id)}"><span class="tx">${esc(t.name)}${t.sub ? `<small>${esc(t.sub)}</small>` : ""}</span>${s.car.thermometer === t.id ? TICK : ""}</button>`).join("")}</div><p class="foot">Das Auto verrät keine Außentemperatur. Für Reichweite und Verbrauch zählt deshalb die hier, unterwegs das Wetter an der Strecke.</p>` : ""}` + saveBtn("car")],
    leasing: () => { const l = s.leasing; return ["Leasing", inp("f1", "Beginn", l.start, "date") + inp("f2", "Laufzeit in Monaten", l.months, "numeric") + inp("f3", "Kilometer im Jahr", l.km_per_year, "numeric") + inp("f4", "Kilometerstand bei Übergabe", l.start_km, "numeric") + inp("f5", "Mehrkilometer in ct", nf(l.over_ct, 2)) + inp("f6", "Minderkilometer in ct", nf(l.under_ct, 2)) + inp("f7", "Toleranz in km", l.tolerance_km, "numeric") + saveBtn("leasing")]; },
    tariffs: () => ["Strompreise", `<div class="list">${s.tariffs.map((t, i) => `<button class="row" data-do="tar" data-arg="${i}"><span class="tx">${esc(t.match)}<small>${esc(t.label)}${t.from ? `, ab ${new Date(t.from).toLocaleDateString("de-DE")}` : ""}${t.to ? `, bis ${new Date(t.to).toLocaleDateString("de-DE")}` : ""}</small></span><span class="val">${nf(t.ct)} ct</span><span class="go">${ic.go}</span></button>`).join("") || '<div class="row"><span class="tx">Keine eigenen Preise</span></div>'}</div><button class="btn" style="margin-top:.6rem" data-do="tar" data-arg="-1">Eigener Preis</button>
      <h2>App-Preise der Betreiber</h2><div class="list">${S.settings.catalog.map((t) => `<div class="row"><span class="tx">${esc(t.match)}<small>${esc(t.label)}</small></span><span class="val">${t.steps.map(([kw, ct]) => (t.steps.length > 1 ? `${kw < 900 ? `bis ${kw} kW` : "darüber"}: ` : "") + `${nf(ct)} ct`).join("<br>")}</span></div>`).join("")}</div><p class="foot">Ohne Grundgebühr, Stand ${new Date(S.settings.catalog_date).toLocaleDateString("de-DE")}. Ist der Preis direkt an der Säule niedriger, zählt der. Ein eigener Preis geht immer vor.</p>` + inp("f1", "Säulen ohne gemeldeten Preis in ct je kWh", nf(s.tariff_default_ct)) + saveBtn("tariffs")],
    notify: () => { const n = s.notify; return ["Mitteilungen", `<div class="list">${S.settings.phones.map((x) => `<button class="row" data-do="phone" data-arg="${esc(x.id)}"><span class="tx">${esc(x.name)}<small>${x.tracker ? "Standort da" : "Standort fehlt"}${x.auto ? ", Akku über Android Auto" : ""}</small></span>${n.phone === x.id || S.settings.phones.length === 1 ? TICK : ""}</button>`).join("") || '<div class="row"><span class="tx">Kein Handy mit Home-Assistant-App</span></div>'}</div><div class="list" style="margin-top:.75rem">${swi("notify.charged", n.charged, "Laden fertig")}${swi("notify.reroute", n.reroute, "Bessere Route während der Fahrt", "Bei Stau, Sperrung, belegter Säule, höherem Verbrauch oder wenn es schneller und günstiger geht")}${swi("notify.sense", n.sense, "Fahrt selbst erkennen", "Auch ohne „Losfahren“, sobald du auf einer geplanten Strecke fährst")}${swi("notify.guess", n.guess, "Ohne Planung mitdenken", "Erkennt den Weg nach Hause, zum Termin und zu Orten, an denen du öfter bist")}${swi("notify.precondition", n.precondition, "Ans Vorheizen erinnern")}${swi("notify.car_ui", n.car_ui, "Auch in Android Auto")}${swi("notify.high_accuracy", n.high_accuracy, "Genauer Standort während der Fahrt")}${swi("notify.auto_navigate", n.auto_navigate, "Neue Route selbst öffnen", "Google Maps startet nach „Übernehmen“ und nach jeder Umplanung")}</div>` + inp("f2", "Bessere Route erst ab so vielen Minuten Gewinn", n.gain_min, "numeric") + inp("f1", "Warnen unter % Akku", n.low_soc, "numeric") + `<div class="btns"><button class="btn" data-do="push">Probe senden</button><button class="btn main" data-do="save" data-arg="notify">Sichern</button></div>`]; },
    fuel: () => { const f = S.settings.fuel; return ["Tankpreise", `<p class="note" style="margin:0 .25rem">${s.fuel_key ? (f.error ? esc(f.error) : `${f.count} Tankstellen im Umkreis ${f.near === "phone" ? "um dein Handy" : "um dein Zuhause"}, Stand ${clock(f.ts)} Uhr.`) : "Preise aller Tankstellen im Umkreis für Karte und Liste auf dem Dashboard. Den kostenlosen Schlüssel gibt es bei onboarding.tankerkoenig.de, er kommt per E-Mail."}</p>` + inp("f1", "Schlüssel", s.fuel_key, "text") + inp("f2", "Umkreis in km, höchstens 25", s.fuel.radius_km, "numeric") + `<div class="list" style="margin-top:.9rem">${swi("fuel.follow", s.fuel.follow, "Unterwegs ums Handy suchen", "Ab 15 km von zu Hause")}</div>` + saveBtn("fuel")]; },
    agenda: () => { const a = s.agenda; return ["Termine", `<p class="note" style="margin:0 .25rem">Die App liest Termine mit Ort aus deinen Kalendern und rechnet mit Verkehr, Wetter und Akku. Zum Suchen geht der Ort an ${s.tomtom_key ? "TomTom" : "OpenStreetMap"}.</p><div class="list" style="margin-top:.75rem">${swi("agenda.on", a.on, "Termine mit Ort einplanen")}${swi("agenda.leave", a.leave, "Ans Losfahren erinnern")}${swi("agenda.charge", a.charge, "Abends ans Laden erinnern", "Nur wenn der Akku für den nächsten Tag nicht reicht")}</div>` + inp("f1", "Erinnern vor der Abfahrt in min", a.lead_min, "numeric") + inp("f2", "Früher da sein in min", a.buffer_min, "numeric") + `<div class="btns"><button class="btn" data-do="agenda">Termine zeigen</button><button class="btn main" data-do="save" data-arg="agenda">Sichern</button></div>`]; },
    tomtom: () => ["TomTom", `<p class="note" style="margin:0 .25rem">Mit einem kostenlosen Schlüssel von developer.tomtom.com rechnet der Planer mit Verkehr und kennt auch Säulen außerhalb von Deutschland und den Niederlanden besser. Preise und Belegung kommen ohne Schlüssel.</p>` + inp("f1", "Schlüssel", s.tomtom_key === "gesetzt" ? "gesetzt" : "", "text") + saveBtn("tomtom")],
  };
  if (k === "check") { sheet("Dienste prüfen", loading("Einen Moment")); run(async () => { const r = await api("test/services", "POST", {}); if (!$("#sheet").hidden) sheet("Dienste prüfen", `<div class="list">${r.checks.map((c) => `<div class="row"><span class="tx">${esc(c.name)}<small>${esc(c.text)}</small></span><span class="pill ${c.ok ? "ok" : "full"}">${c.ok ? "geht" : "fehlt"}</span></div>`).join("")}</div>`); }); return; }
  if (EXTRA[k]) return EXTRA[k]();
  sheet(...F[k]()); S.sheet = k;
}
const EXTRA = { use: () => useSheet(), guard: () => guardSheet(), pack: () => packSheet(), update: () => updateSheet(), access: () => accessSheet() };

// ---------- Benutzer ----------
function accessSheet() { sheet("Benutzer", loading()); run(async () => { S.acc = await api("access"); if (!$("#sheet").hidden) accessList(); }); }
const sees = (w) => [...S.acc.areas.filter((a) => w.areas.includes(a.id)).map((a) => a.name), w.lists.length ? `${w.lists.length} ${w.lists.length === 1 ? "Liste" : "Listen"}` : "", w.calendars.length ? `${w.calendars.length} Kalender` : ""].filter(Boolean).join(", ");
function accessList() {
  sheet("Benutzer", `<p class="note" style="margin:0 .25rem .75rem">Lege fest, wer was sieht. Alles andere fehlt dann auch in der Suche, im Verlauf und beim Assistenten.</p>${S.acc.trouble ? `<div class="warnbox" style="margin:0 0 .75rem">${esc(S.acc.trouble)}</div>` : ""}<div class="list">${S.acc.users.map((u) => u.owner ? `<div class="row"><span class="tx">${esc(u.name)}<small>Besitzer, sieht alles</small></span></div>` : `<button class="row" data-do="acc" data-arg="${esc(u.id)}"><span class="tx">${esc(u.name)}<small>${u.limited ? esc(sees(u.wish) || "sieht noch nichts") : u.admin ? "Verwalter, sieht alles" : "sieht alles"}</small></span><span class="go">${ic.go}</span></button>`).join("")}</div><p class="foot">Neue Benutzer legst du in Home Assistant unter Einstellungen, Personen an.</p>`);
}
function accessOne(id) {
  const u = S.acc.users.find((x) => x.id === id), a = S.acc; S.wish = { id, on: u.limited, ...JSON.parse(JSON.stringify(u.wish || { areas: ["energy", "fuel", "weather"], lists: [], calendars: [], helpers: [], more: [], boards: [] })) }; const w = S.wish;
  const one = (key, x) => `<div class="row"><span class="tx">${esc(x.name)}</span><button class="switch" role="switch" aria-checked="${w[key].includes(x.id)}" aria-label="${esc(x.name)}" data-do="acct" data-arg="${key},${esc(x.id)}"></button></div>`, block = (title, key, rows) => rows.length ? `<h2>${title}</h2><div class="list">${rows.map((x) => one(key, x)).join("")}</div>` : "";
  sheet(esc(u.name), `<div class="list"><div class="row"><span class="tx">Nur Ausgewähltes zeigen<small>${u.admin ? "Dabei verliert der Benutzer die Verwalterrechte" : "Sonst sieht dieser Benutzer alles"}</small></span><button class="switch" role="switch" aria-checked="${w.on}" aria-label="Nur Ausgewähltes zeigen" data-do="acct" data-arg="on"></button></div></div>
  <div id="accmore" ${w.on ? "" : "hidden"}>${block("Bereiche", "areas", a.areas)}${block("Kalender", "calendars", a.calendars)}${block("Listen", "lists", a.lists)}${block("Seiten", "boards", a.boards)}${block("Auswahlfelder und Schalter", "helpers", a.helpers)}<p class="foot">Die zuerst eingeschaltete Seite ist die Startseite${w.boards[0] ? `, gerade „${esc(a.boards.find((b) => b.id === w.boards[0])?.name || w.boards[0])}“` : ""}. Offene Geräte zeigen Änderungen erst, wenn dort neu geladen wird.</p></div><button class="btn main" style="margin-top:1rem" data-do="accsave">Sichern</button>`);
}
function accessTurn(arg, btn) {
  const w = S.wish, [key, id] = arg.split(/,(.*)/s), on = btn.getAttribute("aria-checked") !== "true"; btn.setAttribute("aria-checked", on);
  if (key === "on") { w.on = on; $("#accmore").hidden = !on; } else w[key] = on ? [...w[key], id] : w[key].filter((x) => x !== id);
}
const accessSave = (_, btn) => run(async () => { const { id, on, ...wish } = S.wish; if (on && !wish.boards.length) throw new Error("Wähle mindestens eine Seite"); S.acc = await api("access", "PUT", { user: id, wish: on ? wish : null }); accessList(); toast(S.acc.trouble || "Gesichert"); }, btn);

// ---------- Verbindungen, Update, Paket ----------
function guardSheet(check) {
  sheet("Verbindungen", loading()); run(async () => {
    const g = await api(check ? "links/check" : "links", check ? "POST" : "GET", check ? {} : undefined); if ($("#sheet").hidden) return;
    if (S.state) { S.state.links = { bad: g.bad.map((b) => b.name), fine: g.fine }; badge(); }
    sheet("Verbindungen", `${g.bad.length ? `<div class="list">${g.bad.map((b) => `<button class="row" data-do="page" data-arg="/config/integrations/integration/${esc(b.domain)}"><span class="tx">${esc(b.name)}<small>${esc(b.why)} seit ${esc(b.age)}${b.tries ? `, ${b.tries}-mal neu gestartet` : ""}</small></span><span class="pill full">gestört</span><span class="go">${ic.go}</span></button>`).join("")}</div>` : `<section class="card">${cap(ic.check, g.on ? "Alles läuft" : "Ausgeschaltet", g.on ? "green" : "teal")}<p class="note">${g.on ? (g.fine ? `${g.fine} Verbindungen liefern Werte.` : "Die erste Prüfung kommt eine Viertelstunde nach dem Start von Home Assistant.") : ""}</p></section>`}
    <div class="list" style="margin-top:.75rem">${swi("guard.on", g.on, "Selbst neu starten", "Dienste aus dem Internet, die eine halbe Stunde nichts liefern")}${swi("guard.notify", g.notify, "Bescheid sagen", "Nach drei Stunden, oder wenn eine Anmeldung abläuft")}</div><button class="btn" style="margin-top:.75rem" data-do="guardcheck">Jetzt prüfen</button>`);
  });
}
function updateSheet(check) {
  sheet("Version", loading()); run(async () => {
    const u = await api(check ? "update/check" : "update", check ? "POST" : "GET", check ? {} : undefined); if ($("#sheet").hidden) return;
    if (S.state) { S.state.update = u.available; badge(); } S.up = u;
    sheet("Version", `<section class="card"><div class="big">${esc(u.available || u.version)}</div><p class="note">${u.available ? `ist da, installiert ist ${esc(u.version)}` : u.latest ? "ist die neueste Fassung" : "ist installiert"}</p></section>${u.available ? (u.driving ? `<div class="hint">Gerade läuft eine Fahrt. Danach lässt sich die neue Fassung installieren.</div>` : `<button class="btn main" style="margin-top:.75rem" data-do="install">${ic.down}Installieren</button><p class="foot">Home Assistant startet dabei neu, das dauert etwa eine Minute.</p>`) : `<button class="btn" style="margin-top:.75rem" data-do="updatecheck">Nach Update suchen</button>`}`);
  });
}
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
async function install() {
  const want = S.up.available, say = (t) => { const b = $("#sheet .load"); if (b) b.innerHTML = `<div class="spin"></div>${t}`; else sheet("Version", loading(t)); };
  sheet("Version", loading("Neue Fassung wird geholt"));
  try {
    const repo = (await ws("marketplace/repositories/list")).find((r) => r.domain === "ioniq_app" || r.full_name === S.up.repo); if (!repo) throw new Error("Die App fehlt im Marketplace");
    await ws("marketplace/repository/refresh", { repository: repo.id }); await ws("marketplace/repository/install", { repository: repo.id });
    say("Konfiguration wird geprüft"); const c = await rest("config/core/check_config", "POST"); if (c.result !== "valid") throw new Error("Home Assistant meldet einen Fehler in der Konfiguration, deshalb kein Neustart");
    say("Home Assistant startet neu"); await rest("services/homeassistant/restart", "POST", {}).catch(() => {});
    for (let i = 0; i < 80; i++) { await nap(3000); const v = await api("update").then((u) => u.version).catch(() => null); if (v === want) { (host() || window).location.reload(); return; } }
    throw new Error("Home Assistant antwortet noch nicht. Schau in ein paar Minuten noch einmal nach");
  } catch (e) { if (e instanceof Login) return welcome(); sheet("Version", `<div class="warnbox" style="margin:0"><b>Nicht installiert</b>${esc(e.message)}.</div><button class="btn" style="margin-top:.75rem" data-do="set" data-arg="update">Zurück</button>`); }
}

/* Paket: Dashboards und Automationen aus einer Datei. Erst zeigen, was sich ändert, dann mit den Rechten des Kontos schreiben */
const canon = (x) => Array.isArray(x) ? `[${x.map(canon)}]` : x && typeof x === "object" ? `{${Object.keys(x).sort().map((k) => JSON.stringify(k) + ":" + canon(x[k]))}}` : JSON.stringify(x ?? null);
const alike = (a, b) => a != null && b != null && canon(a) === canon(b);
const board = (path) => ws("lovelace/config", { url_path: path }).catch((e) => { if (e.code === "config_not_found") return null; throw e; });
const robot = (id) => rest("config/automation/config/" + encodeURIComponent(id)).then(({ id: _, ...c }) => c).catch((e) => { if (e.status === 404) return null; throw e; });
function packSheet() {
  const u = store.get("ioniq_undo");
  sheet("Paket einspielen", `<p class="note" style="margin:0 .25rem .75rem">Ein Paket enthält fertige Dashboards und Automationen für dieses Home Assistant. Vor dem Einspielen siehst du, was sich ändert.</p><label class="btn main">${ic.box}Datei wählen<input type="file" id="pack" hidden></label>${u ? `<h2>Rückgängig</h2><section class="card"><p class="note" style="margin:0">Stand von vor „${esc(u.name)}“, ${day(u.ts)} um ${clock(u.ts)} Uhr.</p></section><button class="btn" style="margin-top:.6rem" data-do="packundo">Zurückholen</button>` : ""}`);
  $("#pack").onchange = (e) => { const f = e.target.files[0]; if (f) run(async () => { let p; try { p = JSON.parse(await f.text()); } catch { throw new Error("Das ist keine Paket-Datei"); } if (p?.ioniq_paket !== 1) throw new Error("Das ist keine Paket-Datei"); await packLook(p); }); };
}
async function packLook(p) {
  sheet("Paket einspielen", loading("Paket wird verglichen")); const rows = [];
  try {
    for (const [path, d] of Object.entries(p.dashboards || {})) { const now = await board(path); rows.push({ kind: "d", id: path, name: d.title || path, to: d.config, meta: d, now, state: now == null ? "neu" : alike(now, d.config) ? "gleich" : !d.base || alike(now, d.base) ? "ändern" : "eigen" }); }
    for (const [id, a] of Object.entries(p.automations || {})) { const now = await robot(id); rows.push({ kind: "a", id, name: a.config.alias || id, to: a.config, now, state: now == null ? "neu" : alike(now, a.config) ? "gleich" : !a.base || alike(now, a.base) ? "ändern" : "eigen" }); }
  } catch (e) { packSheet(); throw e; }
  S.pack = { name: p.name || "Paket", rows }; const todo = rows.filter((r) => r.state !== "gleich"), what = { neu: "kommt dazu", ändern: "wird aktualisiert", gleich: "ist schon so", eigen: "hast du selbst geändert, das geht dabei verloren" };
  if ($("#sheet").hidden) return;
  sheet(esc(S.pack.name), `${p.note ? `<p class="note" style="margin:-.5rem .25rem .9rem">${esc(p.note)}</p>` : ""}<div class="list">${rows.map((r, i) => `<div class="row"><span class="tx">${esc(r.name)}<small class="${r.state === "eigen" ? "orange" : ""}">${r.kind === "d" ? "Dashboard" : "Automation"}, ${what[r.state]}</small></span>${r.state === "gleich" ? `<span class="go" style="width:1.2rem;color:var(--ok);opacity:1">${ic.check}</span>` : `<button class="switch" role="switch" aria-checked="${r.state !== "eigen"}" aria-label="${esc(r.name)} einspielen" data-do="packpick" data-arg="${i}"></button>`}</div>`).join("")}</div>${todo.length ? `<button class="btn main" style="margin-top:.75rem" data-do="packgo">Einspielen</button><p class="foot">Der alte Stand wird auf diesem Gerät gemerkt und lässt sich zurückholen.</p>` : `<div class="hint">Alles ist schon auf diesem Stand.</div>`}`);
  rows.forEach((r) => { r.on = r.state === "neu" || r.state === "ändern"; });
}
async function packWrite(r, config) {
  if (r.kind === "a") return config == null ? rest("config/automation/config/" + encodeURIComponent(r.id), "DELETE") : rest("config/automation/config/" + encodeURIComponent(r.id), "POST", config);
  if (config == null) return ws("lovelace/config/delete", { url_path: r.id });
  if (r.now == null && !(await ws("lovelace/dashboards/list")).some((d) => d.url_path === r.id)) await ws("lovelace/dashboards/create", { url_path: r.id, title: r.meta?.title || r.id, icon: r.meta?.icon || "mdi:view-dashboard", show_in_sidebar: true, require_admin: false, mode: "storage" });
  return ws("lovelace/config/save", { url_path: r.id, config });
}
async function packGo() {
  const rows = S.pack.rows.filter((r) => r.on); if (!rows.length) return toast("Nichts ausgewählt");
  const ts = Date.now() / 1000; store.set("ioniq_undo", { name: S.pack.name, ts, rows: rows.map(({ kind, id, name, now, meta }) => ({ kind, id, name, now, meta: meta && { title: meta.title, icon: meta.icon } })) });
  if (store.get("ioniq_undo")?.ts !== ts) throw new Error("Der alte Stand lässt sich auf diesem Gerät nicht merken, deshalb bleibt alles, wie es ist");
  sheet(esc(S.pack.name), loading("Wird eingespielt")); let n = 0;
  try { for (const r of rows) { await packWrite(r, r.to); n++; } } catch (e) { sheet(esc(S.pack.name), `<div class="warnbox" style="margin:0"><b>Abgebrochen nach ${n} von ${rows.length}</b>${esc(e.message)}.</div><button class="btn" style="margin-top:.75rem" data-do="packundo">Alles zurückholen</button>`); return; }
  sheet(esc(S.pack.name), `<section class="card">${cap(ic.check, "Eingespielt", "green")}<p class="note">${rows.map((r) => esc(r.name)).join(", ")}</p></section>${rows.some((r) => r.kind === "d") ? `<button class="btn main" style="margin-top:.75rem" data-do="page" data-arg="/${esc(rows.find((r) => r.kind === "d").id)}">Ansehen</button>` : ""}<button class="btn" style="margin-top:.6rem" data-do="packundo">Rückgängig</button>`);
}
async function packUndo() {
  const u = store.get("ioniq_undo"); if (!u) return packSheet(); sheet("Rückgängig", loading("Der alte Stand kommt zurück"));
  for (const r of u.rows) await packWrite({ ...r, now: r.now ?? undefined }, r.now);
  store.set("ioniq_undo", null); toast("Wieder wie vorher"); packSheet();
}
const list = (id) => $(id).value.split(",").map((x) => x.trim()).filter(Boolean);
const SAVE = { plan: () => ({ plan: { cruise_kmh: num("#f1"), arrival_soc: num("#f2"), min_stop_soc: num("#f3"), max_charge_soc: num("#f4"), overhead_min: num("#f5"), strategy: $("#strat [aria-pressed=true]").dataset.arg } }), cpo: () => ({ plan: { prefer: list("#f1"), avoid: list("#f2"), min_power_kw: num("#f3") } }), use: () => ({ consumption: { manual_factor: num("#f1") / 100 } }), car: () => ({ car: { name: $("#f0").value.trim() || "Ioniq 3", usable_kwh: num("#f1"), mass_kg: num("#f2") } }), leasing: () => ({ leasing: { start: $("#f1").value, months: num("#f2"), km_per_year: num("#f3"), start_km: num("#f4"), over_ct: num("#f5"), under_ct: num("#f6"), tolerance_km: num("#f7") } }), tariffs: () => ({ tariff_default_ct: num("#f1") }), notify: () => ({ notify: { low_soc: num("#f1"), gain_min: num("#f2") } }), tomtom: () => ({ tomtom_key: $("#f1").value.trim() }), fuel: () => ({ fuel_key: $("#f1").value.trim(), fuel: { radius_km: num("#f2") } }), agenda: () => ({ agenda: { lead_min: num("#f1"), buffer_min: num("#f2") } }) };
async function save(patch, msg = "Gesichert") { S.settings = await api("settings", "PUT", patch); S.reserve = S.settings.settings.plan.arrival_soc; S.places = null; await load(); if (msg) toast(msg); }
function tarSheet(i) { const t = S.settings.settings.tariffs[i] || { match: "", label: "", ct: 59 }; sheet(i < 0 ? "Neuer Preis" : "Preis", inp("g1", "Betreiber, wie er an der Säule steht", t.match, "text") + inp("g2", "Preis in ct je kWh", nf(t.ct, 1)) + inp("g3", "Tarif", t.label, "text") + `<div class="btns">${i < 0 ? "" : `<button class="btn red" data-do="tdel" data-arg="${i}">Löschen</button>`}<button class="btn main" data-do="tsave" data-arg="${i}">Sichern</button></div>`); }

// ---------- Bedienung ----------
const toggle = (list, x) => { const i = list.indexOf(x); if (i < 0) list.push(x); else list.splice(i, 1); };
const wayPaint = () => { const c = $("#way .chips"), x = c?.scrollLeft; $("#way").innerHTML = wayHtml(); $("#way .chips").scrollLeft = x || 0; };
const nearKeep = () => { S.f.all = false; const { sort, open, free, kw, ac, want } = S.f; store.set("ioniq_near", { sort, open, free, kw, ac, want }); nearPaint(); };
const opToggle = (key, name) => run(async () => {
  S.settings ??= await api("settings"); const p = S.settings.settings.plan, low = name.toLowerCase(), without = (l) => l.filter((n) => !low.includes(n.toLowerCase())), had = without(p[key]).length < p[key].length, other = key === "prefer" ? "avoid" : "prefer";
  await save({ plan: { [key]: had ? without(p[key]) : [...p[key], name], [other]: without(p[other]) } }, had ? "Geändert" : key === "prefer" ? `${name} wird bevorzugt` : `${name} wird nicht mehr vorgeschlagen`);
  closeSheet(); if (S.tab === "laden") { await nearLoad(Date.now() - S.nearTs < 170000); if (here()) nearPaint(); } else if (S.plan) await plan();
});
const loading = (t = "") => `<div class="load"><div class="spin"></div>${t}</div>`;
const ACT = {
  close: closeSheet, log: () => { S.view = "log"; show("laden"); }, home: () => { const h = host()?.document.querySelector("home-assistant").hass; if (h) go("/" + (h.userData?.default_panel || h.systemData?.default_panel || "home")); }, login, page: (p) => { closeSheet(); go(p); },
  agenda: agendaSheet, agendaone: (i) => agendaOne(+i), book: bookSheet, drive: driveSheet, use: useSheet, agendaroute: (i) => { const n = S.agenda.rows[i]; S.to = { lat: n.lat, lon: n.lon, name: n.place, sub: n.sub }; fresh(); S.via = []; S.back = false; S.when = n.start && n.leave * 1000 > Date.now() + 18e5 ? "arr" : "now"; if (S.when === "arr") S.time = local(n.start * 1000); closeSheet(); show("route"); },
  agendaskip: (i, b) => run(async () => { S.agenda = await api("agenda/ignore", "POST", { title: S.agenda.rows[i].title }); agendaPaint(); load(); toast("Ausgenommen"); }, b), agendaback: (i, b) => run(async () => { S.agenda = await api("agenda/ignore", "POST", { title: S.agenda.skipped[i].title, on: false }); agendaPaint(); load(); }, b),
  acc: accessOne, acct: accessTurn, accsave: accessSave, guardcheck: () => guardSheet(true), updatecheck: () => updateSheet(true), install, packpick: (i, b) => { const r = S.pack.rows[i]; r.on = !r.on; b.setAttribute("aria-checked", r.on); }, packgo: (_, b) => run(packGo, b), packundo: () => run(packUndo), lease: leaseSheet, pick: (a) => pickSheet(a), dest: (a) => { S.which = "to"; setPlace(placeList()[a]); }, place: (a) => setPlace(placeList()[a]), hit: (a) => setPlace(S.hits[a]), me: () => { S.from = { me: true, name: "Mein Standort" }; fresh(); closeSheet(); vRoute(); },
  step: (a) => {
    const [k, n] = a.split(","), v = S[k] + +n;
    if (k === "goal") { S.goal = Math.max(20, Math.min(100, v)); $("#ctl output").textContent = S.goal + " %"; clearTimeout(S.gt); S.gt = setTimeout(() => run(async () => { await nearLoad(Date.now() - S.nearTs < 170000); if (here()) nearPaint(); }), 350); return; }
    S[k] = Math.max(5, Math.min(k === "soc" ? 100 : 60, v)); if (k === "soc") S.socSet = true; S.plan = null; vRoute();
  },
  when: (k) => { S.when = k; if (k !== "now" && (!S.time || new Date(S.time) < Date.now())) S.time = local(Math.ceil(Date.now() / 36e5 + (k === "arr" ? 3 : 0.5)) * 36e5); S.plan = null; vRoute(); },
  addvia: () => pickSheet("via"), via: (i) => viaSheet(+i), viadel: (i) => { S.via.splice(+i, 1); fresh(); closeSheet(); vRoute(); }, viastay: (a) => { const [i, n] = a.split(",").map(Number); S.via[i].stay = nudge(S.via[i].stay, n); S.plan = null; S.dirty = true; viaSheet(i); },
  back: () => { S.back = !S.back; fresh(); vRoute(); }, stay: (n) => { S.stay = nudge(S.stay, +n); S.plan = null; vRoute(); },
  ride: rideSheet, speed: (n) => { S.cruise = Math.max(80, Math.min(160, Math.round((pace() + +n) / 5) * 5)); S.plan = null; S.dirty = true; rideSheet(); }, taste: (k) => { S.strategy = k; S.plan = null; S.dirty = true; rideSheet(); }, load: (k) => { S.load = k; S.plan = null; S.dirty = true; rideSheet(); }, shun: (k) => { toggle(S.avoid, k); S.plan = null; S.dirty = true; rideSheet(); }, brk: (k) => { toggle(S.pause, k); S.plan = null; S.dirty = true; rideSheet(); }, ridedone: closeSheet,
  reopen: (id, b) => run(() => reopen(id), b), halt: (i) => haltSheet(+i), goalspots: () => sheet("Laden am Ziel", spotRows(S.plan.dest_spots)), upto: (a) => { const [i, n] = a.split(",").map(Number); upto(i, n); },
  tipsoc: (v) => { S.soc = +v; S.socSet = true; run(plan); }, tipspeed: (v) => { if (+v === Math.round(S.shown.cruise || pace())) return; S.cruise = +v; run(plan); }, tiptime: (t) => { if (+t <= S.shown.ts + 60) return; S.when = "dep"; S.time = local(+t * 1000); run(plan); },
  plan: (_, b) => run(plan, b), stop: (i) => stopSheet(+i),
  variant: (i) => { S.sel = +i; S.shown = S.plan.variants[S.sel].plan; $("#one").innerHTML = oneHtml(S.shown); $("#advice").innerHTML = ""; document.querySelectorAll(".var").forEach((b, k) => { b.setAttribute("aria-pressed", k === S.sel); if (k === S.sel) b.scrollIntoView({ behavior: calm(), block: "nearest", inline: "center" }); }); settle(); },
  wop: (n) => { toggle(S.way.ops, n); S.way.all = false; wayPaint(); }, wsort: (k) => { S.way.sort = k; wayPaint(); }, wall: () => { S.way.all = true; wayPaint(); }, wsheet: (id) => waySheet(id), only: (_, b) => { S.only = [...S.way.ops]; S.pin = []; run(plan, b); },
  oplike: (n) => opToggle("prefer", n), opban: (n) => opToggle("avoid", n),
  lview: (k) => { S.view = k; vLaden(); }, relocate: (_, b) => run(() => nearOpen(true), b), site: (id) => siteSheet(id), siteroute: (id) => { const x = S.near.sites.find((s) => s.id === id); S.via = []; S.back = false; S.to = { lat: x.lat, lon: x.lon, name: x.name, sub: x.addr }; fresh(); closeSheet(); show("route"); },
  want: (k) => { toggle(S.f.want, k); S.f.ops = []; nearKeep(); },
  nf: (k) => { S.f[k] = k === "kw" ? (S.f.kw ? 0 : 100) : !S.f[k]; S.f.ops = []; nearKeep(); }, nop: (n) => { toggle(S.f.ops, n); nearKeep(); }, nsort: (k) => { S.f.sort = k; nearKeep(); }, nall: () => { S.f.all = true; nearPaint(); },
  wider: (_, b) => run(async () => { S.radius = S.radius < 30 ? 30 : 45; S.f.all = false; await nearLoad(false); if (here()) nearPaint(true); await nearLoad(true); if (here()) nearPaint(); }, b),
  without: (id) => { S.exclude.push(id); S.pin = S.pin.filter((x) => x.split("@")[0] !== id); closeSheet(); run(plan); }, pin: (id) => { S.pin = [id]; S.exclude = S.exclude.filter((x) => x !== id.split("@")[0]); closeSheet(); run(plan); },
  start: (_, b) => run(async () => { const url = S.shown.gmaps; S.state.trip = await api("trip/start", "POST", { plan_id: S.shown.id }); S.plan = S.shown = null; vRoute(); scrollTo(0, 0); leave(url); }, b),
  tgo: (_, b) => run(async () => { const t = S.state.trip = await api("trip/go", "POST", {}); render(); leave(t.gmaps); }, b), thalt: (_, b) => run(async () => { S.state.trip = await api("trip/skip", "POST", {}); toast("Neu geplant"); render(); }, b), tshare: shareTrip,
  tend: () => run(async () => { S.state.trip = await api("trip/stop", "POST", {}); untrack(); render(); }), replan: (_, b) => run(async () => { S.state.trip = await api("trip/replan", "POST", {}); toast("Neu geplant"); render(); }, b), tskip: (id, b) => run(async () => { S.state.trip = await api("trip/replan", "POST", { exclude: [id] }); closeSheet(); toast("Neue Säule gewählt"); render(); }, b),
  tother: () => { const t = S.state.trip, s = t.plan.stops[t.leg]; if (s) sheet("Andere Säule", `${s.alts.length ? `<div class="list">${s.alts.map((a) => altRow(a, "tpin")).join("")}</div>` : ""}<button class="btn" style="margin-top:.75rem" data-do="tskip" data-arg="${esc(s.id)}">Egal, nur nicht ${esc(s.name)}</button><p class="foot">Die Ladezeiten der weiteren Stopps passen sich an.</p>`); },
  tpin: (id, b) => run(async () => { S.state.trip = await api("trip/replan", "POST", { pin: [id] }); closeSheet(); toast("Neue Säule gewählt"); render(); }, b),
  peek: () => { S.peek = true; show("route"); }, unpeek: () => { S.peek = false; show("route"); }, tjoin: (_, b) => run(async () => { S.state.trip = await api("trip/join", "POST", {}); render(); toast("Ich melde mich ab jetzt bei allem, was wichtig ist"); }, b), twrong: (_, b) => run(async () => { S.state.trip = await api("trip/wrong", "POST", {}); S.peek = false; untrack(); show("route"); toast("Heute frage ich bei diesem Ziel nicht mehr nach"); }, b),
  tswap: (yes, b) => run(async () => { S.state.trip = await api("trip/swap", "POST", { yes: !!yes }); render(); if (yes) { toast("Route gewechselt"); leave(S.state.trip.gmaps); } }, b),
  tsoc: (n) => { const o = $("#tsoc"), v = Math.max(1, Math.min(100, parseInt(o.textContent) + +n)); o.textContent = v + " %"; clearTimeout(S.tt); S.tt = setTimeout(() => run(async () => { S.state.trip = await api("trip/soc", "POST", { soc: v }); render(); toast("Akkustand übernommen"); }), 1200); },
  charge: (id) => chargeSheet(id), csave: (id, b) => run(async () => { S.charges = await api("charges/" + id, "PATCH", { place: $("#cp").value.trim(), kwh_in: num("#ck"), ct: num("#cc") }); closeSheet(); vLaden(); load(); }, b), cdel: (id, b) => run(async () => { S.charges = await api("charges/" + id, "PATCH", { delete: true }); closeSheet(); vLaden(); load(); toast("Gelöscht"); }, b),
  set: (k) => run(async () => { S.settings ??= await api("settings"); setSheet(k); }), save: (k, b) => run(async () => { await save(SAVE[k](), k === "fuel" ? "" : undefined); if (k === "fuel" && S.settings.settings.fuel_key) { const f = S.settings.fuel; toast(f.error || `${f.count} Tankstellen gefunden`); if (f.error) return setSheet("fuel"); } closeSheet(); render(); }, b), seg: (_, b) => b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)),
  sw: (k, b) => run(async () => { const on = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", on); const [g, n] = k.split("."); await save(k === "consumption.auto" ? { consumption: { mode: on ? "auto" : "manual" } } : { [g]: { [n]: on } }, ""); if (S.sheet === "use") { S.use = await api("usage"); return usePaint(); } if (k === "notify.auto_navigate" && on) { await api("test/maps", "POST", {}); toast("Gleich öffnet sich Google Maps. Fragt Android nach einer Erlaubnis, gib sie Home Assistant"); } }), dev: (id) => run(async () => { await save({ car: { device: id } }); setSheet("car"); }), thermo: (id) => run(async () => { await save({ car: { thermometer: id } }, ""); setSheet("car"); }), phone: (id) => run(async () => { await save({ notify: { phone: id } }, ""); setSheet("notify"); }), push: (_, b) => run(async () => { await api("test/push", "POST", {}); toast("Gesendet. Tippe in der Mitteilung auf „Übernehmen“"); }, b),
  pdel: (i) => run(async () => { const p = S.settings.settings.places.filter((_, k) => k !== +i); await save({ places: p }, ""); setSheet("places"); }), padd: () => run(async () => { await save({ places: [...S.settings.settings.places, { name: S.to.name, sub: S.to.sub || "", lat: S.to.lat, lon: S.to.lon }] }); setSheet("places"); }),
  tar: (i) => tarSheet(+i), tsave: (i, b) => run(async () => { const t = [...S.settings.settings.tariffs], n = { ...(t[i] || {}), match: $("#g1").value.trim(), ct: num("#g2"), label: $("#g3").value.trim() }; if (+i < 0) t.unshift(n); else t[i] = n; await save({ tariffs: t }); setSheet("tariffs"); }, b), tdel: (i) => run(async () => { await save({ tariffs: S.settings.settings.tariffs.filter((_, k) => k !== +i) }, "Gelöscht"); setSheet("tariffs"); }),
  data: () => dataSheet(), asknow: () => ask(false, true), wakenow: () => ask(true, true), bluelink: () => bluelinkSheet(), bluelinkgo: () => run(bluelinkGo),
  logout: () => { const t = store.get("ioniq_auth"); if (t) fetch("/auth/revoke", { method: "POST", body: new URLSearchParams({ token: t.refresh }) }).catch(() => {}); store.set("ioniq_auth", null); welcome(); },
};
document.addEventListener("click", (e) => { const a = e.target.closest("a[target=_blank]"); if (a?.dataset.plan) api("picked/" + encodeURIComponent(a.dataset.plan), "POST", {}).catch(() => {}); if (a && inApp && host()) { e.preventDefault(); return leave(a.href); } const b = e.target.closest("[data-do],[data-tab]"); if (!b) return; if (b.dataset.tab) { closeSheet(); show(b.dataset.tab); } else ACT[b.dataset.do]?.(b.dataset.arg, b); });
async function load() {
  try { S.state = await api("state"); S.offline = false; store.set("ioniq_last", S.state); }
  catch (e) { const old = S.state || store.get("ioniq_last"); if (e instanceof Login || !old) throw e; const m = Math.round((Date.now() / 1000 - old.now) / 60); S.state = { ...old, now: old.now, trip: old.trip }; S.offline = m; }
}
/* Läuft auf dem Server schon eine neue Fassung, lädt sich die offene Seite einmal neu. Die App von Home Assistant hält sie sonst tagelang im Speicher */
const BUILD = new URL(import.meta.url).searchParams.get("v");
function outdated() {
  const v = S.state?.version;
  try { if (S.offline || !BUILD || !v || v === BUILD || sessionStorage.getItem("ioniq_build") === v) return false; sessionStorage.setItem("ioniq_build", v); } catch { return false; }
  history.replaceState(null, "", "#" + S.tab); location.reload(); return true;
}
async function tick() { if (document.hidden || document.body.dataset.out) return; try { await load(); if ($("#sheet").hidden && !$("#result .wait") && outdated()) return; if (here() && $("#sheet").hidden && S.near && Date.now() - S.nearTs > 90000) { await nearLoad(true); if (here() && $("#sheet").hidden) nearPaint(); } if ($("#sheet").hidden && (S.tab === "auto" || (S.tab === "route" && S.state.trip.active))) { const y = scrollY; render(); scrollTo(0, y); } } catch (e) { if (e instanceof Login) welcome(); } }
setInterval(tick, 30000); document.addEventListener("visibilitychange", () => { tick(); if (!document.hidden && Date.now() - (S.askTs || 0) > 60000) ask(); });
(async () => {
  if (!embedded && "serviceWorker" in navigator) navigator.serviceWorker.register("/ioniq/sw.js", { scope: "/ioniq/" }).catch(() => {});
  const q = new URLSearchParams(location.search);
  if (q.get("code")) { const ok = q.get("state") === sessionStorage.getItem("ioniq_state"); history.replaceState(null, "", "/ioniq/"); try { if (ok) await grant({ grant_type: "authorization_code", code: q.get("code") }); } catch { /* unten folgt die Anmeldung */ } }
  const at = location.hash || host()?.location.hash || "", [tab, leaf] = at.slice(1).split("/"); S.tab = TABS.some((t) => t[0] === tab) ? tab : "auto"; put(loading()); // etwa /ioniq-app#mehr/fuel
  await run(async () => { await load(); show(S.state.trip.active && !S.state.trip.quiet && !at ? "route" : S.tab); if (S.tab === "mehr" && /^(fuel|tomtom|notify|agenda|guard|pack|update|access)$/.test(leaf)) ACT.set(leaf); if (S.tab === "auto" && leaf === "termine") agendaSheet(); if (S.tab === "auto" && leaf === "verbrauch") useSheet(); if (S.tab === "route" && leaf && !S.state.trip.active) await reopen(leaf); });
  if (S.state) ask();
  if (!S.state && !document.body.dataset.out) { put(`<div class="load" style="min-height:60dvh">Keine Verbindung<button class="btn" style="max-width:14rem">Nochmal versuchen</button></div>`); $("#view button").onclick = () => location.reload(); }
})();
