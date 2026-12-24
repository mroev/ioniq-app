// Ioniq App: Oberfläche ohne Baukasten, Daten von /api/ioniq_app.
const $ = (s, r = document) => r.querySelector(s);
const CLIENT = location.origin + "/ioniq/";
const embedded = window.parent !== window;
const S = { tab: "auto", state: null, plan: null, shown: null, from: null, to: null, soc: null, socSet: false, arrival: null, depart: null, exclude: [], pin: [], only: [], way: { sort: "ct", ops: [], all: false },
  view: "near", near: null, nearTs: 0, at: null, goal: 80, radius: 15, f: { sort: "score", open: true, free: false, kw: 0, ac: false, ops: [], all: false }, charges: null, history: null, settings: null, places: null, watch: null };

// ---------- Hilfen ----------
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const nf = (n, d = 0) => (n == null || Number.isNaN(+n) ? "–" : (+n).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }));
const eur = (n) => (n == null ? "–" : nf(n, 2) + "\u00a0€");
const firm = (t) => esc(t).replace(/(\d) (%|km|ct|min|Uhr)/g, "$1\u00a0$2"); // Zahl und Einheit bleiben in einer Zeile
const clock = (t) => new Date(t * 1000).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const day = (t) => { const d = new Date(t * 1000), n = new Date(), y = new Date(n - 864e5); return d.toDateString() === n.toDateString() ? "Heute" : d.toDateString() === y.toDateString() ? "Gestern" : d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" }); };
const dur = (m) => { m = Math.max(0, Math.round(m)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`; };
const ago = (m) => (m == null ? "" : m < 2 ? "gerade eben" : m < 90 ? `vor ${m} min` : m < 2880 ? `vor ${Math.round(m / 60)} Stunden` : `vor ${Math.round(m / 1440)} Tagen`);
const I = (p, f) => `<svg viewBox="0 0 24 24" fill="${f ? "currentColor" : "none"}" stroke="${f ? "none" : "currentColor"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ic = {
  car: I('<path d="M4 16v2M20 16v2M3 13l2-6a3 3 0 0 1 3-2h8a3 3 0 0 1 3 2l2 6v4H3zM3 13h18M7 15h.01M17 15h.01"/>'), route: I('<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5"/>'),
  bolt: I('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>', 1), more: I('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'), go: I('<path d="m9 5 7 7-7 7"/>'), x: I('<path d="M6 6l12 12M18 6 6 18"/>'),
  lock: I('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'), road: I('<path d="M7 3 4 21M17 3l3 18M12 4v3M12 11v3M12 18v3"/>'), search: I('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'), home: I('<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>'),
  pin: I('<path d="M12 21s7-6.5 7-11.5a7 7 0 0 0-14 0C5 14.5 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'), nav: I('<path d="M20 4 4 11l7 2 2 7z"/>', 1), bell: I('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4"/>'), euro: I('<path d="M18 6.5A7 7 0 1 0 18 17.500M4 10.500h9M4 13.500h9"/>'), leaf: I('<path d="M5 19c0-9 5-14 15-14 0 10-5 15-14 15M5 19c2-4 5-7 9-9"/>'),
  fuel: I('<path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0v-6.998a2 2 0 0 0-.59-1.42L18 5M14 21V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16M2 21h13M3 9h11"/>'),
  star: I('<path d="m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z"/>'), ban: I('<circle cx="12" cy="12" r="8.500"/><path d="m6 6 12 12"/>'), clock: I('<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3 2"/>'), reload: I('<path d="M20 11a8 8 0 0 0-14.500-4L3 9.500M3 4.500v5h5M4 13a8 8 0 0 0 14.500 4L21 14.500M21 19.500v-5h-5"/>'),
  doc: I('<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/>'), key: I('<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3"/>'), check: I('<path d="m5 12 5 5 9-10"/>'), loc: I('<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.500"/><path d="M12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22"/>'), work: I('<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M9 8V5h6v3"/>'),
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
function sheet(title, html) { $("#sheet").innerHTML = `<div class="grab"></div><div class="head"><h2 id="sheettitle">${title}</h2><button class="x" data-do="close" aria-label="Schließen">${ic.x}</button></div>${html}`; $("#sheet").hidden = $("#scrim").hidden = false; $("#sheet").scrollTop = 0; $("#sheet .x").focus({ preventScroll: true }); }
function closeSheet() { $("#sheet").hidden = $("#scrim").hidden = true; }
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
  put(`<h1>${esc(d.car_name)}</h1><p class="sub">${c?.age_min != null ? `${ago(c.age_min)} · ${esc(c.soc_src || c.source_name)}` : "Noch keine Daten"}</p>
  ${S.offline !== false && S.offline != null ? `<div class="warnbox"><b>Keine Verbindung</b>Letzter Stand ${ago(S.offline)}.</div>` : d.problem ? `<div class="warnbox"><b>Keine frischen Daten</b>${esc(d.problem)}.</div>` : ""}
  ${t.active ? tripCard(t, true) : ""}
  <section class="card hero" style="margin-top:1rem"><div class="ring" role="img" aria-label="Akku ${soc == null ? "unbekannt" : Math.round(soc) + " Prozent"}"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="54"/><circle class="fg" cx="60" cy="60" r="54" stroke="${color}" stroke-dasharray="${len}" stroke-dashoffset="${len * (1 - (soc || 0) / 100)}"/></svg><b>${soc == null ? "–" : Math.round(soc)}<span>Prozent</span></b></div>
  <div class="facts"><div><strong>${nf(u.range_mixed)} km</strong><span>im Alltag, dein Verbrauch</span></div><div><strong>${nf(u.range_motorway)} km</strong><span>auf der Autobahn</span></div><div><strong>${status}</strong><span>${c?.range ? `Auto zeigt ${nf(c.range)} km` : "Reichweite vom Auto fehlt"}</span></div></div></section>
  <div class="btns" style="margin-bottom:.75rem"><button class="btn main" data-tab="route">${ic.nav}Route planen</button><button class="btn" data-tab="laden">${ic.bolt}Laden</button></div>
  ${t.active ? "" : agendaCard(d.agenda)}
  <div class="wide">${l ? leaseCard(l) : `<button class="card" data-do="set" data-arg="leasing">${cap(ic.doc, "Leasing", "teal", 1)}<p class="note">Startdatum und Kilometer eintragen, dann rechnet die App mit.</p></button>`}
  <button class="card" data-do="log">${cap(ic.euro, "Laden im " + new Date().toLocaleDateString("de-DE", { month: "long" }), "pink", 1)}<div class="big">${eur(m.euro)}</div><p class="note">${nf(m.kwh, 1)} kWh in ${m.n} ${m.n === 1 ? "Ladung" : "Ladungen"}${m.kwh ? `, ${m.home} % zu Hause` : ""}</p></button>
  ${d.km?.month != null ? `<button class="card" data-do="book">${cap(ic.book, "Fahrten", "blue", 1)}<div class="big">${nf(d.km.week)}<small>km diese Woche</small></div><p class="note">${nf(d.km.today)} km heute, ${nf(d.km.month)} km im ${new Date().toLocaleDateString("de-DE", { month: "long" })}</p></button>` : ""}</div>
  ${c ? `<section class="card" style="margin-top:.75rem">${cap(ic.lock, "Zustand", "blue")}<div class="car" style="margin-top:.8rem">${carSvg(c)}<div><h3>${c.locked == null ? "Schloss unbekannt" : c.locked ? "Verriegelt" : "Nicht verriegelt"}</h3><p class="note">${open.length ? esc(open.join(", ")) + " offen" : "Türen und Klappen zu"}</p>
  ${tyres.length ? `<div class="tyres" style="margin-top:.7rem">${[["fl", "vorn links"], ["fr", "vorn rechts"], ["rl", "hinten links"], ["rr", "hinten rechts"]].map(([k, n]) => `<div><strong>${nf(c.tyres[k], 1)}<span class="unit">bar</span></strong><div class="note" style="margin:0">${n}</div></div>`).join("")}</div>` : ""}</div></div>
  <p class="note" style="margin-top:.8rem">${[c.odo != null && nf(c.odo) + " km gefahren", c.temp != null && nf(c.temp, 1) + " °C draußen", c.limit_ac && `Ladelimit ${c.limit_ac} %`, c.climate && "Klima läuft"].filter(Boolean).join(" · ")}</p>${c.warnings ? `<div class="warnbox"><b>Hinweis vom Auto</b>${esc(c.warnings)}</div>` : ""}</section>` : ""}`);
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
    const b = await api("journeys"); if ($("#sheet").hidden) return; let last = "";
    const sum = (n, x) => `<section class="card">${cap(ic.road, n, "blue")}<div class="big">${nf(x.km)}<small>km</small></div><p class="note">${x.n} ${x.n === 1 ? "Fahrt" : "Fahrten"}${x.kwh ? `, ${eur(x.euro)}` : ""}${x.per100 ? `<br>${nf(x.per100, 1)} kWh/100 km` : ""}</p></section>`;
    sheet("Fahrten", `<div class="grid">${sum("Diese Woche", b.week)}${sum(new Date().toLocaleDateString("de-DE", { month: "long" }), b.month)}</div>${b.months.length > 1 ? `<section class="card" style="margin-top:.75rem">${cap(ic.road, "Kilometer je Monat", "blue")}${bars(b.months.map((m) => ({ key: m.key, euro: m.km })), "Kilometer je Monat", "var(--c1)")}</section>` : ""}
    ${b.running ? `<div class="hint">Gerade läuft eine Fahrt.</div>` : ""}${b.rows.length ? `<div class="list" style="margin-top:.75rem">${b.rows.map((r) => { const near = day(r.end), dd = /,/.test(near) ? new Date(r.end * 1000).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" }) : near, first = dd !== last, known = (x) => x && x !== "Unterwegs" && x !== "Unbekannt", way = !known(r.from) && !known(r.to) ? "Fahrt" : r.from === r.to ? `Rundfahrt ab ${esc(r.from)}` : `${esc(r.from || "Unterwegs")} → ${esc(r.to || "Unterwegs")}`; last = dd; return `<div class="row"><span class="tx">${way}<small>${first ? dd + " " : ""}${clock(r.end)} · ${Math.round(r.soc0)} → ${Math.round(r.soc1)} %${r.euro ? ` · ${eur(r.euro)}` : ""}</small></span><span class="val"><b>${nf(r.km, r.km < 10 ? 1 : 0)} km</b>${r.per100 ? `<small>${nf(r.per100, 1)} kWh/100 km</small>` : ""}</span></div>`; }).join("")}</div><p class="foot">Mit der Uhrzeit der Ankunft. Der Strom ist mit ${nf(b.ct)} ct je kWh im Akku gerechnet. Kurze Stopps zwischen zwei Meldungen des Autos fallen nicht auf.</p>` : `<div class="hint">Die erste Fahrt landet hier von allein.</div>`}`);
  });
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
function vRoute() {
  const d = S.state; if (!d) return put(loading());
  if (d.trip.active) return vTrip(d.trip);
  if (!S.socSet && d.car?.soc != null) S.soc = Math.round(d.car.soc);
  S.soc ??= 80; S.arrival ??= S.reserve ?? 15; S.from ??= { me: true, name: "Mein Standort" };
  put(`<h1>Route</h1><p class="sub">Ladestopps für deinen Akku, dein Tempo und das Wetter</p>
  <div style="display:grid;gap:.6rem;margin-top:1rem"><button class="field press" data-do="pick" data-arg="from">${ic.loc}<span>${esc(S.from.name)}</span></button><button class="field press" data-do="pick" data-arg="to">${ic.search}<span ${S.to ? "" : 'style="color:var(--t3)"'}>${esc(S.to?.name || "Wohin?")}</span></button></div>
  ${S.to ? "" : `<div class="chips" id="dests">${chips()}</div>`}
  <section class="card" style="margin-top:.75rem;padding:.35rem 1rem"><div class="row" style="padding:.4rem 0"><span class="tx">Akku jetzt<small>${S.socSet || d.car?.soc == null ? "von Hand" : "vom Auto, " + ago(d.car.age_min)}</small></span>${stepper("soc", S.soc)}</div><div class="row" style="padding:.4rem 0"><span class="tx">Reserve am Ziel</span>${stepper("arrival", S.arrival)}</div>
  <div class="row" style="padding:.4rem 0"><span class="tx">Abfahrt</span>${S.depart ? `<input class="when" id="dep" type="datetime-local" value="${S.depart}"><button class="x" data-do="depart" data-arg="" aria-label="Jetzt losfahren">${ic.x}</button>` : `<button class="btn small" data-do="depart" data-arg="1">Jetzt</button>`}</div></section>
  <button class="btn main" style="margin-top:.75rem" data-do="plan" ${S.to ? "" : "disabled"}>${ic.route}Planen</button><div id="result">${S.plan ? planHtml() : ""}</div>`);
  $("#dep")?.addEventListener("change", (e) => { S.depart = e.target.value || null; S.plan = null; $("#result").innerHTML = ""; });
  if (S.plan) routeMap();
}
const chips = () => { const p = S.places; if (!p) { run(async () => { S.places = await api("places"); const c = $("#dests"); if (c) c.innerHTML = chips(); }); return ""; } const h = p.home ? [{ ...p.home, name: "Zuhause", icon: "home" }] : []; return [...h, ...p.places, ...p.recent].map((x, i) => `<button class="chip" data-do="dest" data-arg="${i}">${x.icon === "home" ? ic.home : x.icon === "work" ? ic.work : ic.pin}${esc(x.name)}</button>`).join(""); };
const placeList = () => { const p = S.places || { places: [], recent: [] }; return [...(p.home ? [{ ...p.home, name: "Zuhause" }] : []), ...p.places, ...p.recent]; };
const stepper = (k, v) => `<div class="step"><button data-do="step" data-arg="${k},-5" aria-label="weniger">−</button><output>${v} %</output><button data-do="step" data-arg="${k},5" aria-label="mehr">+</button></div>`;
function pickSheet(which) {
  sheet(which === "to" ? "Ziel" : "Start", `<label class="field">${ic.search}<input id="q" type="search" placeholder="Ort, Adresse oder Name" autocomplete="off" enterkeyhint="search"></label><div class="list" id="found" style="margin-top:.75rem">${which === "from" ? `<button class="row icon" data-do="me"><span class="ico" style="background:var(--c1)">${ic.loc}</span><span class="tx">Mein Standort<small>${esc(spotText(S.at || S.places?.me))}</small></span></button>` : ""}${placeList().map((p, i) => row(p, i, "place")).join("")}</div>`);
  S.which = which; let t; const q = $("#q"); q.oninput = () => { clearTimeout(t); t = setTimeout(async () => { if (q.value.trim().length < 3) return; const r = await run(() => api("search?q=" + encodeURIComponent(q.value))); if (r && $("#found")) { S.hits = r.places; $("#found").innerHTML = r.places.length ? r.places.map((p, i) => row(p, i, "hit")).join("") : `<div class="row"><span class="tx">Nichts gefunden</span></div>`; } }, 450); };
  setTimeout(() => q.focus(), 60);
}
const row = (p, i, k) => `<button class="row icon" data-do="${k}" data-arg="${i}"><span class="ico" style="background:var(--c3)">${ic.pin}</span><span class="tx">${esc(p.name)}<small>${esc(p.sub || "")}</small></span></button>`;
const fresh = () => { S.plan = S.shown = null; S.exclude = []; S.pin = []; S.only = []; S.way = { sort: "ct", ops: [], all: false }; };
function setPlace(p) { S[S.which === "from" ? "from" : "to"] = { lat: p.lat, lon: p.lon, name: p.name, sub: p.sub }; fresh(); closeSheet(); vRoute(); }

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
async function plan() {
  const token = Math.random().toString(36).slice(2), say = (t) => { const e = $("#step"); if (t && e) e.textContent = t; }; let busy = true; const began = Date.now();
  $("#result").innerHTML = loading(`<span id="step">${S.from.me ? "Dein Standort wird geholt" : "Strecke und Verkehr werden geholt"}</span>`);
  (async () => { while (busy) { await new Promise((r) => setTimeout(r, 600)); if (busy) try { const t = (await api("progress?t=" + token)).text; say(t && Date.now() - began > 7000 && /geholt$/.test(t) ? t + ". In einer neuen Gegend dauert das beim ersten Mal etwas länger" : t); } catch { return; } } })();
  try {
    const from = S.from.me ? await locate() : S.from;
    S.plan = await api("plan", "POST", { token, from, to: S.to, soc: S.soc, arrival_soc: S.arrival, exclude: S.exclude, pin: S.pin, only: S.only, ...(S.depart ? { depart: new Date(S.depart).getTime() / 1000 } : {}) });
    S.shown = S.plan; S.way.all = false;
    if (S.tab === "route") { vRoute(); $("#result").scrollIntoView({ behavior: calm(), block: "start" }); }
  } catch (e) { if (e instanceof Login) return welcome(); if ($("#result")) $("#result").innerHTML = `<div class="warnbox"><b>Kein Plan möglich</b>${esc(e.message)}.</div>${/in der Nähe laden/.test(e.message) ? `<button class="btn" style="margin-top:.6rem" data-tab="laden">${ic.bolt}Säulen in der Nähe</button>` : ""}`; }
  finally { busy = false; }
}
const TAGS = { rec: "Empfohlen", cheap: "Günstigste", fast: "Schnellste", liked: "Favoriten" }, ALSO = { cheap: "auch am günstigsten", fast: "auch am schnellsten", liked: "deine Favoriten" };
const moment = (t) => (new Date(t * 1000).toDateString() === new Date().toDateString() ? clock(t) : new Date(t * 1000).toLocaleDateString("de-DE", { weekday: "short" }) + " " + clock(t));
const variants = () => S.plan.variants.map((v) => ({ ...v, plan: v.plan || S.plan }));
function planHtml() {
  const v = variants();
  return `<div id="map"></div>${S.plan.hints.map((x) => `<div class="hint">${esc(x)}.</div>`).join("")}
  ${v.length > 1 ? `<div class="vars">${v.map((x, i) => { const [first, ...rest] = x.tags; return `<button class="card var" data-do="variant" data-arg="${i}" aria-pressed="${x.plan === S.shown}"><span>${TAGS[first]}</span><strong>${dur(x.plan.total_min)}</strong><b>${eur(x.plan.cost)}</b>${rest.length ? `<small>${ALSO[rest[0]]}</small>` : ""}</button>`; }).join("")}</div>` : ""}
  <div id="one">${oneHtml(S.shown)}</div>${S.plan.way.length ? `<h2>Säulen am Weg</h2><div id="way">${wayHtml()}</div>` : ""}`;
}
function oneHtml(p) {
  const w = p.weather, n = p.stops.length;
  return `<section class="card" style="margin-top:.75rem"><div class="sum"><div><strong>${dur(p.total_min)}</strong><span>Ankunft ${moment(p.eta)}</span></div><div><strong>${Math.round(p.arrival_soc)} %</strong><span>am Ziel</span></div><div><strong>${n ? eur(p.cost) : nf(p.km) + " km"}</strong><span>${n ? `${n} ${n === 1 ? "Stopp" : "Stopps"}, ${dur(p.charge_min)}` : "ohne Laden"}</span></div></div>
  ${socChart(p)}<p class="note">${nf(p.km)} km · ${nf(p.per100, 1)} kWh/100 km · ${nf(w.temp)} °C${w.rain ? ", Regen" : ""}${w.wind > 15 ? `, Wind ${w.wind} km/h` : ""}${p.source.delay_min ? ` · ${p.source.delay_min} min Stau` : ""}</p>
  ${n && S.plan.direct_soc >= 3 ? `<p class="note">Ohne Laden kämst du mit rund ${Math.round(S.plan.direct_soc)} % an.</p>` : ""}</section>
  ${p.warnings.map((x) => `<div class="warnbox">${esc(x)}.</div>`).join("")}
  <section class="card" style="margin-top:.75rem">${timeline(p)}</section>
  <div class="btns"><button class="btn main" data-do="start">${ic.nav}Losfahren</button><a class="btn" style="text-decoration:none" href="${esc(p.gmaps)}" target="_blank" rel="noopener">Google Maps</a></div><p class="foot">„Losfahren“ öffnet Google Maps und überwacht die Fahrt: Akku, Verbrauch und Abweichungen. Bei Bedarf plant die App neu und meldet sich.</p>`;
}
/* Alle Säulen am Weg, auch die, die der Plan nicht nimmt. Betreiber antippen filtert die Liste, der Knopf plant nur mit ihnen. */
function wayHtml() {
  const f = S.way, ok = S.plan.way.filter((x) => !x.why || x.why === "Filter" || x.why === "evtl. aus"), hit = (f.ops.length ? ok.filter((x) => f.ops.includes(x.name)) : ok).slice();
  hit.sort(f.sort === "km" ? (a, b) => a.km - b.km : (a, b) => b.sure - a.sure || Math.round(a.ct) - Math.round(b.ct) || a.detour - b.detour);
  const show = f.all ? hit : hit.slice(0, 8), same = S.only.length === f.ops.length && f.ops.every((x) => S.only.includes(x));
  return `<div class="chips tight">${opChips(ok, "wop", f.ops)}</div>${same ? "" : `<button class="btn" style="margin:.7rem 0 0" data-do="only">${ic.route}${f.ops.length ? `Nur mit ${esc(f.ops.length > 2 ? f.ops.length + " Betreibern" : f.ops.join(" und "))} planen` : "Mit allen Betreibern planen"}</button>`}
  <div class="seg" style="margin:.7rem 0">${[["ct", "Preis"], ["km", "Strecke"]].map(([k, n]) => `<button data-do="wsort" data-arg="${k}" aria-pressed="${f.sort === k}">${n}</button>`).join("")}</div>
  <div class="list">${show.map((x) => `<button class="row st" data-do="wsheet" data-arg="${esc(x.id)}">${priceTag(x)}<span class="tx">${esc(x.name)}${x.plan ? `<em>im Plan</em>` : ""}<small>km ${x.km} · ${nf(x.kw)} kW · ${x.detour < 2 ? "am Weg" : x.detour + " min Umweg"}</small>${x.open[0] < 2 ? `<small class="orange">${esc(x.open[1])}</small>` : ""}</span><span class="val">${free(x.avail)}</span></button>`).join("") || '<div class="row"><span class="tx">Keine Säule mit diesem Filter</span></div>'}</div>
  ${hit.length > show.length ? `<button class="btn" style="margin-top:.6rem" data-do="wall">Alle ${hit.length} zeigen</button>` : ""}<p class="foot">~ geschätzt. Preise und Belegung: ${esc(S.plan.credit || "")}, dazu App-Preise ohne Grundgebühr.</p>`;
}
function waySheet(id) {
  const x = S.plan.way.find((w) => w.id === id) || S.plan.way[0];
  run(async () => { S.settings ??= await api("settings"); const b = $("#sheet .ops"); if (b) b.innerHTML = opButtons(x); });
  sheet(esc(x.name), `${details(x)}<div class="list" style="margin-top:.75rem">${[["Leistung", x.plugs.map(([k, n]) => `${n || "?"} × ${nf(k)} kW`).join(", ")], ["Lage", `km ${x.km}${x.detour > 1 ? `, ${x.detour} min Umweg` : ", direkt am Weg"}`], ["Akku dort ohne Laden", x.soc > 0 ? x.soc + " %" : "nicht erreichbar"], ["Geöffnet", esc(x.open[1])], ["15 bis 76 % laden", `${x.min} min, ${eur(x.eur)}`]].filter((r) => r[1]).map(([a, b]) => `<div class="row"><span class="tx">${a}</span><span class="val">${b}</span></div>`).join("")}</div>
  ${x.plan ? "" : `<button class="btn main" style="margin-top:.75rem" data-do="pin" data-arg="${esc(x.id)}">${ic.bolt}Hier laden</button>`}<div class="ops">${S.settings ? opButtons(x) : ""}</div>`);
}
function timeline(p) {
  let t = p.ts; const line = (c, dot, txt) => `<div class="leg"><span class="clock">${c}</span><i class="${dot}"></i><div class="txt">${txt}</div></div>`; const out = [line(clock(p.ts), "dot", `<h3>${esc(p.from.name)}</h3><small>${Math.round(p.soc)} % Akku</small>`)];
  p.legs.forEach((l, i) => {
    out.push(line("", "way", `<small>${nf(l.km)} km · ${dur(l.min)} · ${nf(l.kwh, 1)} kWh</small>`)); t += l.min * 60; const s = p.stops[i];
    if (s) { out.push(line(clock(s.eta), "dot stop", `<button class="stopbtn" data-do="stop" data-arg="${i}"><h3>${esc(s.name)} ${avail(s.avail)}</h3><small>${esc(s.addr)}</small><small>${nf(s.kw)} kW${s.count ? ` · ${s.count} Ladepunkte` : ""} · ${s.ct_exact ? "" : "~"}${nf(s.ct)} ct ${esc(via({ kind: s.ct_kind, how: s.ct_label }))}${s.fee ? `, ${esc(s.fee)}` : ""}</small><small style="color:var(--green);font-weight:600">${Math.round(s.soc0)} → ${Math.round(s.soc1)} % in ${dur(s.min)} · ${eur(s.cost)}</small></button>`)); }
    else out.push(line(clock(p.eta), "dot", `<h3>${esc(p.to.name)}</h3><small>${Math.round(p.arrival_soc)} % Akku</small>`));
  });
  return `<div class="time">${out.join("")}</div>`;
}
function stopSheet(i) {
  const s = S.shown.stops[i], x = { ...s, sure: s.ct_exact, how: s.ct_label, kind: s.ct_kind };
  sheet(esc(s.name), `${details(x)}${s.note ? `<div class="hint">${esc(s.note)}.</div>` : ""}<p class="note" style="margin:.7rem .25rem 0">${s.hours ? `Geöffnet: ${esc(s.hours)}. ` : ""}${nf(s.kwh, 1)} kWh für ${eur(s.cost)}.</p><button class="btn red" style="margin-top:.75rem" data-do="without" data-arg="${esc(s.id)}">Hier nicht laden</button>${s.alts.length ? `<h2>In der Nähe</h2><div class="list">${s.alts.map((a) => `<button class="row st" data-do="pin" data-arg="${esc(a.id)}">${priceTag({ ...a, sure: a.ct_exact })}<span class="tx">${esc(a.name)}<small class="cut">${esc(a.addr)}</small><small>${nf(a.kw)} kW · ${a.delta_km > 0 ? a.delta_km + " km später" : a.delta_km < 0 ? -a.delta_km + " km früher" : "gleiche Höhe"}</small></span><span class="val">${free(a.avail)}</span></button>`).join("")}</div><p class="foot">Antippen plant mit dieser Säule neu.</p>` : ""}`);
}
function socChart(p) {
  const W = 340, H = 104, L = 26, max = Math.max(...p.soc_line.map((a) => a[0])), x = (k) => L + (k / max) * (W - L - 4), y = (v) => 6 + (1 - v / 100) * (H - 22), pts = p.soc_line.map(([k, v]) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Akkustand über die Strecke"><defs><linearGradient id="sg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--c1)" stop-opacity=".28"/><stop offset="1" stop-color="var(--c1)" stop-opacity="0"/></linearGradient></defs>${[0, 50, 100].map((v) => `<line class="g" x1="${L}" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 5}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join("")}<polygon points="${x(0)},${y(0)} ${pts.join(" ")} ${x(max)},${y(0)}" fill="url(#sg)"/><polyline points="${pts.join(" ")}" fill="none" stroke="var(--c1)" stroke-width="2.4" stroke-linejoin="round"/>${p.stops.map((s) => `<circle cx="${x(s.s / 1000)}" cy="${y(s.soc1)}" r="3.6" fill="#1E8E3E" stroke="var(--surface)" stroke-width="1.500"/>`).join("")}<text x="${L}" y="${H - 2}">0</text><text x="${W - 4}" y="${H - 2}" text-anchor="end">${nf(max)} km</text></svg>`;
}

// ---------- Fahrt ----------
function tripCard(t, small) {
  const n = t.next, ch = t.status === "charge";
  const head = ch ? `<div class="big">${Math.round(t.soc)} %<small>von ${n.goal} %</small></div><p class="note">${t.soc >= n.goal ? "Reicht. Du kannst weiterfahren" : `Noch rund ${dur(n.charge_min)} bei ${esc(n.name)}`}</p>` : n ? `<div class="big">${nf(n.km, n.km < 10 ? 1 : 0)}<small>km bis ${esc(n.name)}</small></div><p class="note">in ${dur(n.min)} mit rund ${n.soc} %, dann bis ${n.goal} % laden (${dur(n.charge_min)}${n.ct ? `, ${nf(n.ct)} ct ${esc(n.how)}` : ""}) ${avail(n.avail)}</p>` : `<div class="big">${nf(t.km_left, t.km_left < 10 ? 1 : 0)}<small>km bis ${esc(t.dest.name)}</small></div><p class="note">Kein Laden mehr nötig</p>`;
  return `<${small ? 'button data-tab="route"' : "section"} class="card live ${ch ? "charge" : ""}" style="margin-top:1rem"><div class="cap">${ch ? ic.bolt : ic.nav}<span>${ch ? "Lädt" : "Unterwegs"} nach ${esc(t.dest.name)}</span></div>${head}<p class="note" style="margin-top:.6rem">Ankunft ${clock(t.eta)} mit ${t.arrival_soc} %</p></${small ? "button" : "section"}>`;
}
function vTrip(t) {
  put(`<h1>Unterwegs</h1><p class="sub">Akku ${t.soc_src === "Auto" ? "vom Auto, " + ago(t.soc_age) : t.soc_src === "Eingabe" ? "von dir, " + ago(t.soc_age) : "gerechnet"} · Verbrauch ${t.corr === 1 ? "wie geplant" : (t.corr > 1 ? "+" : "−") + Math.abs(Math.round((t.corr - 1) * 100)) + " %"}</p>${tripCard(t)}<div id="map"></div>
  <section class="card" style="margin-top:.75rem;padding:.35rem 1rem"><div class="row" style="padding:.4rem 0"><span class="tx">Akku jetzt<small>Stimmt nicht? Hier anpassen</small></span><div class="step"><button data-do="tsoc" data-arg="-1" aria-label="weniger">−</button><output id="tsoc">${Math.round(t.soc)} %</output><button data-do="tsoc" data-arg="1" aria-label="mehr">+</button></div></div></section>
  <div class="btns"><a class="btn main" style="text-decoration:none" href="${esc(t.gmaps)}" target="_blank" rel="noopener">${ic.nav}Google Maps</a><button class="btn" data-do="replan">Neu planen</button></div>${t.next && t.status !== "charge" ? `<button class="btn" style="margin-top:.6rem" data-do="tskip" data-arg="${esc(t.next.id)}">Andere Säule als ${esc(t.next.name)}</button>` : ""}
  <h2>Verlauf</h2><div class="list">${t.events.map((e) => `<div class="row"><span class="tx">${esc(e.text)}</span><span class="val">${clock(e.ts)}</span></div>`).join("")}</div><button class="btn red" style="margin-top:.75rem" data-do="tend">Fahrt beenden</button>`);
  drawMap({ line: t.plan.line, stops: t.plan.stops, pos: t.pos }); track();
}
function track() { if (S.watch != null || !navigator.geolocation) return; let last = 0; S.watch = navigator.geolocation.watchPosition((p) => { if (Date.now() - last < 12000) return; last = Date.now(); api("trip/position", "POST", { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, ts: p.timestamp }).then((t) => { if (S.state) S.state.trip = t; if (!t.active) { untrack(); render(); } }).catch(() => {}); }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 }); }
function untrack() { if (S.watch != null) { navigator.geolocation.clearWatch(S.watch); S.watch = null; } }

// ---------- Karte ----------
let lib; const decode = (t) => { const o = []; let i = 0, la = 0, lo = 0; while (i < t.length) for (const k of [0, 1]) { let b, s = 0, v = 0; do { b = t.charCodeAt(i++) - 63; v |= (b & 31) << s; s += 5; } while (b >= 32); const d = v & 1 ? ~(v >> 1) : v >> 1; if (k) { lo += d; o.push([lo / 1e5, la / 1e5]); } else la += d; } return o; };
let live = null; // die eine Karte, die gerade zu sehen ist
async function drawMap({ line, stops = [], pos, pins = [], me, pick, credit = "" }) {
  const el = $("#map"); if (!el) return; const dark = matchMedia("(prefers-color-scheme:dark)").matches; live?.map.remove(); live = null;
  try {
    if (!lib) { document.head.insertAdjacentHTML("beforeend", '<link rel="stylesheet" href="/ioniq/static/vendor/maplibre-gl.css">'); lib = await import("/ioniq/static/vendor/maplibre-gl.mjs"); }
    const plain = { version: 8, sources: { land: { type: "geojson", data: "/ioniq/static/vendor/basemap.json" } }, layers: [{ id: "sea", type: "background", paint: { "background-color": dark ? "#0b1a26" : "#BFDDF2" } }, { id: "land", type: "fill", source: "land", paint: { "fill-color": dark ? "#1b1f23" : "#EEF1EA" } }, { id: "edge", type: "line", source: "land", paint: { "line-color": dark ? "#39424a" : "#B9C2B4", "line-width": 1 } }] };
    const style = await fetch(`https://tiles.openfreemap.org/styles/${dark ? "dark" : "liberty"}`, { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : plain)).catch(() => plain); if (!el.isConnected) return;
    const way = line ? decode(line) : null, frame = way || [...pins.slice(0, 10).map((x) => [x.lon, x.lat]), ...(me ? [[me.lon, me.lat]] : [])];
    const b = frame.reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[0]), Math.max(a[3], c[1])], [180, 90, -180, -90]);
    const m = new lib.Map({ container: el, style, ...(frame.length ? { bounds: b, fitBoundsOptions: { padding: way ? 34 : { top: 48, bottom: 26, left: 36, right: 36 }, maxZoom: 13.5 } } : { center: [10.4, 51.2], zoom: 5 }), attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false });
    m.touchZoomRotate.disableRotation(); m.addControl(new lib.AttributionControl({ compact: true, customAttribution: ["© OpenStreetMap", credit].filter(Boolean).join(", ") }), "top-right");
    const shut = () => { const a = el.querySelector(".maplibregl-ctrl-attrib"); a?.classList.remove("maplibregl-compact-show"); a?.removeAttribute("open"); }; shut(); m.once("load", shut);
    if (way) m.on("load", () => { m.addSource("r", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: way } } }); m.addLayer({ id: "r0", type: "line", source: "r", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": dark ? "#001a38" : "#fff", "line-width": 8 } }); m.addLayer({ id: "r1", type: "line", source: "r", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": dark ? "#409CFF" : "#007AFF", "line-width": 4.5 } }); });
    const fixed = [], dot = (c, at, txt = "") => { fixed.push(at); const e = document.createElement("div"); e.innerHTML = `<div class="pin ${c}">${txt}</div>`; e.style.zIndex = 5; new lib.Marker({ element: e }).setLngLat(at).addTo(m); };
    if (way) { stops.forEach((s, i) => dot("stop", [s.lon, s.lat], i + 1)); dot("end", way.at(-1)); dot("car", pos ? [pos.lon, pos.lat] : way[0]); } else if (me) dot("car", [me.lon, me.lat]);
    live = { el, map: m, marks: [], pick, fixed, star: !way }; let raf = 0; m.on("move", () => { raf ||= requestAnimationFrame(() => { raf = 0; crowd(); }); });
    setPins(pins);
  } catch (e) { console.warn("[Ioniq] Karte", e); el.innerHTML = '<div class="load">Karte nicht verfügbar</div>'; }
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
const routeMap = () => { const inside = new Set(S.shown.stops.map((s) => s.id)); drawMap({ line: S.shown.line, stops: S.shown.stops, credit: S.plan.credit, pick: (x) => waySheet(x.id), pins: S.plan.way.filter((x) => !x.why && x.sure && !inside.has(x.id)).sort((a, b) => a.ct + a.detour / 2 - b.ct - b.detour / 2).slice(0, 40) }); };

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
const SORT = { score: (a, b) => a.score - b.score, ct: (a, b) => b.sure - a.sure || Math.round(a.each) - Math.round(b.each) || a.km - b.km, min: (a, b) => a.min + 2 * a.drive - b.min - 2 * b.drive, km: (a, b) => a.km - b.km };
function nearList() {
  const f = S.f, base = S.near.sites.filter((x) => x.ac === f.ac && !x.avoid && (f.ac || x.kw >= f.kw) && (!f.open || (x.open[0] > 0 && !x.broken)) && (!f.free || x.avail?.free));
  return { base, hit: (f.ops.length ? base.filter((x) => f.ops.includes(x.name)) : base).slice().sort(SORT[f.sort]) };
}
function nearPaint(anew) {
  const body = $("#lbody"), n = S.near; if (!body) return; const { base, hit } = nearList(), car = S.state?.car, top = hit[0];
  const low = top && S.f.sort === "score" ? hit.filter((x) => x.sure && !down(x) && top.eur - x.eur > 0.5).sort((a, b) => a.eur - b.eur || a.km - b.km)[0] : null;
  if (anew || !$("#map")) { body.innerHTML = `<button class="sub loc" data-do="relocate">${ic.reload}<span id="spot"></span></button><div id="map" class="near"></div><div id="best"></div><div id="ctl"></div><div id="hits"></div>`; drawMap({ me: n.at, pins: hit.slice(0, 40), credit: n.credit, pick: (x) => siteSheet(x.id) }); }
  else setPins(hit.slice(0, 40));
  $("#spot").textContent = spotText(n.at.src ? n.at : S.at) || "Standort aktualisieren";
  $("#best").innerHTML = top ? `<section class="card best"><button class="top" data-do="site" data-arg="${esc(top.id)}">${cap(ic.bolt, { score: "Beste Wahl jetzt", ct: "Am günstigsten", min: "Am schnellsten", km: "Am nächsten" }[S.f.sort], "green", 1)}<div class="cost"><div><div class="big ${tone(top)}">${top.sure ? "" : "~"}${nf(top.ct)}<small>ct</small></div><p class="note">${esc(via(top))}</p></div><div><div class="big">${eur(top.eur)}</div><p class="note">bis ${Math.max(S.goal, Math.min(100, top.soc + 1))} % in ${dur(top.min)}</p></div></div><h3>${esc(top.name)} ${avail(top.avail)}</h3><p class="note" style="margin:0">${esc(top.addr)}<br>${nf(top.km, top.km < 10 ? 1 : 0)} km · ${nf(top.kw)} kW${top.open[1] ? ` · ${esc(top.open[1])}` : ""}</p></button><div class="btns"><a class="btn main" style="text-decoration:none" href="${esc(navUrl(top))}" target="_blank" rel="noopener">${ic.nav}Hinfahren</a><button class="btn" data-do="site" data-arg="${esc(top.id)}">Details</button></div></section>${low ? `<p class="lead">Am günstigsten in der Nähe</p><div class="list">${siteRow(low)}</div>` : ""}` : `<div class="hint">Keine passende Säule im Umkreis von ${S.radius} km. Filter lockern oder weiter weg suchen.</div>`;
  if (anew || !$("#ctl").children.length) $("#ctl").innerHTML = "<div class=chips></div><section class=card style='margin-top:.75rem;padding:.35rem 1rem'></section>";
  const f = S.f, all = n.sites.filter((x) => x.ac === f.ac && !x.avoid && (f.ac || x.kw >= f.kw) && (!f.open || (x.open[0] > 0 && !x.broken)));
  const c = $("#ctl .chips"), keep = c.scrollLeft; c.innerHTML = chip("nf", "open", f.open, "Offen") + chip("nf", "free", f.free, "Frei") + chip("nf", "kw", f.kw >= 100, "ab 100 kW") + chip("nf", "ac", f.ac, "Langsam, AC") + `<i class="sep"></i>` + opChips(f.free ? base : all, "nop", f.ops); c.scrollLeft = keep;
  $("#ctl .card").innerHTML = `<div class="row" style="padding:.4rem 0"><span class="tx">Laden bis<small>${car?.soc != null ? `Akku jetzt ${Math.round(car.soc)} %` : "Akku unbekannt, gerechnet ab 40 %"}</small></span>${stepper("goal", S.goal)}</div>`;
  const rest = hit.slice(1), show = f.all ? rest : rest.slice(0, 10);
  $("#hits").innerHTML = `<div class="seg" style="margin:.75rem 0">${[["score", "Beste"], ["ct", "Günstig"], ["min", "Schnell"], ["km", "Nah"]].map(([k, t]) => `<button data-do="nsort" data-arg="${k}" aria-pressed="${f.sort === k}">${t}</button>`).join("")}</div>
  ${show.length ? `<div class="list">${show.map(siteRow).join("")}</div>` : ""}${rest.length > show.length ? `<button class="btn" style="margin-top:.6rem" data-do="nall">Alle ${hit.length} zeigen</button>` : ""}${S.radius < 40 ? `<button class="btn" style="margin-top:.6rem" data-do="wider">Weiter weg suchen, bis ${S.radius < 30 ? 30 : 45} km</button>` : ""}
  <p class="foot">Preise je kWh ohne Grundgebühr, ~ geschätzt. Belegung ${n.live ? "von " + clock(n.ts) + " Uhr" : "lädt"}. ${esc(n.credit)}</p>`;
}
const siteRow = (x) => `<button class="row st" data-do="site" data-arg="${esc(x.id)}">${priceTag(x)}<span class="tx">${esc(x.name)}<small class="cut">${esc(x.addr)}</small><small>${nf(x.km, x.km < 10 ? 1 : 0)} km · ${nf(x.kw)} kW · ${dur(x.min)}</small>${x.open[0] < 2 ? `<small class="orange">${esc(x.open[1])}</small>` : ""}</span><span class="val"><b>${eur(x.eur)}</b>${free(x.avail)}</span></button>`;
function siteSheet(id) {
  const x = S.near.sites.find((s) => s.id === id); if (!x) return;
  run(async () => { S.settings ??= await api("settings"); const b = $("#sheet .ops"); if (b) b.innerHTML = opButtons(x); });
  sheet(esc(x.name), `${details(x)}<div class="list" style="margin-top:.75rem">${[[`Bis ${Math.max(S.goal, Math.min(100, x.soc + 1))} % laden`, `<b>${eur(x.eur)}</b>${dur(x.min)}, ${nf(x.kwh, 1)} kWh`], ["Entfernung", `<b>${nf(x.km, x.km < 10 ? 1 : 0)} km</b>du kommst mit ${Math.max(0, x.soc)} % an`], ["Leistung", x.plugs.map(([k, n]) => `${n || "?"} × ${nf(k)} kW`).join("<br>")], ["Geöffnet", esc(x.open[1])]].filter((r) => r[1]).map(([a, b]) => `<div class="row"><span class="tx">${a}</span><span class="val">${b}</span></div>`).join("")}</div>${x.note ? `<div class="hint">${esc(x.note)}.</div>` : ""}
  <div class="btns"><a class="btn main" style="text-decoration:none" href="${esc(navUrl(x))}" target="_blank" rel="noopener">${ic.nav}Hinfahren</a><button class="btn" data-do="siteroute" data-arg="${esc(x.id)}">${ic.route}Route planen</button></div><div class="ops">${S.settings ? opButtons(x) : ""}</div>`);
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
  put(`<h1>Mehr</h1><h2>Planen</h2><div class="list">${r(ic.route, "#0A84FF", "Tempo und Reserve", `${s.plan.cruise_kmh} km/h`, "plan")}${r(ic.bolt, "#1E8E3E", "Betreiber", esc(s.plan.prefer.join(", ") || "alle"), "cpo")}${r(ic.leaf, "#00857E", "Verbrauch", s.consumption.mode === "auto" ? `lernt, ${nf(S.settings.learned[1])} km` : nf(s.consumption.manual_factor * 100) + " %", "use")}${r(ic.pin, "#C54F00", "Orte", s.places.length, "places")}${r(ic.cal, "#9A3FC8", "Termine", s.agenda.on ? "an" : "aus", "agenda")}</div>
  <h2>Auto</h2><div class="list">${r(ic.car, "#5856D6", "Fahrzeug", nf(s.car.usable_kwh, 1) + " kWh", "car")}${r(ic.doc, "#00857E", "Leasing", s.leasing.start ? nf(s.leasing.km_per_year) + " km/Jahr" : "eintragen", "leasing")}${r(ic.euro, "#E0204A", "Strompreise", "", "tariffs")}</div>
  <h2>Mitteilungen und Dienste</h2><div class="list">${r(ic.bell, "#FF3B30", "Mitteilungen", esc(ph?.name || "Handy wählen"), "notify")}${r(ic.key, "#6E6E73", "TomTom", s.tomtom_key ? "aktiv" : "aus", "tomtom")}${r(ic.fuel, "#C54F00", "Tankpreise", !s.fuel_key ? "aus" : S.settings.fuel.error ? "Fehler" : `${S.settings.fuel.count} Tankstellen`, "fuel")}${r(ic.check, "#9A3FC8", "Dienste prüfen", "", "check")}</div>
  <h2>Home Assistant</h2><div class="list">${r(ic.link, "#1E8E3E", "Verbindungen", !s.guard.on ? "aus" : S.state?.links?.bad.length ? `<span class="orange">${S.state.links.bad.length} gestört</span>` : S.state?.links?.fine ? "alles läuft" : "", "guard")}${r(ic.box, "#5856D6", "Paket einspielen", "", "pack")}${r(ic.down, "#0A84FF", "Version", S.state?.update ? `<span class="blue">${esc(S.state.update)} ist da</span>` : esc(S.state?.version || ""), "update")}</div>
  <p class="foot">Karte: OpenFreeMap, OpenMapTiles. Ladesäulen: MobiData BW (dl-de/by-2-0), NDW (CC0), OpenStreetMap${s.tomtom_key ? ", TomTom" : ""}. Wetter: Open-Meteo${s.fuel_key ? ", Tankerkönig (CC BY 4.0)" : ""}.</p>${embedded ? "" : `<button class="btn red" style="margin-top:1rem" data-do="logout">Abmelden</button>`}`);
}
const swi = (k, on, name, sub = "") => `<div class="row"><span class="tx">${name}${sub ? `<small>${sub}</small>` : ""}</span><button class="switch" role="switch" aria-checked="${on}" aria-label="${name}" data-do="sw" data-arg="${k}"></button></div>`;
const inp = (id, name, v, mode = "decimal") => `<label class="lbl" for="${id}">${name}</label><input class="inp" id="${id}" ${mode === "date" ? 'type="date"' : `inputmode="${mode}"`} value="${esc(v)}">`;
const saveBtn = (k) => `<button class="btn main" style="margin-top:1rem" data-do="save" data-arg="${k}">Sichern</button>`;
function setSheet(k) {
  const s = S.settings.settings, p = s.plan;
  const F = {
    plan: () => ["Tempo und Reserve", inp("f1", "Reisetempo auf der Autobahn in km/h", p.cruise_kmh, "numeric") + inp("f2", "Reserve am Ziel in %", p.arrival_soc, "numeric") + inp("f3", "Reserve am Ladestopp in %", p.min_stop_soc, "numeric") + inp("f4", "Möglichst nicht voller als %", p.max_charge_soc, "numeric") + inp("f5", "Anhalten und Anstecken in min", p.overhead_min, "numeric") + `<span class="lbl">Was zählt mehr?</span><div class="seg" id="strat">${[["fast", "Zeit"], ["balanced", "Beides"], ["cheap", "Preis"]].map(([v, n]) => `<button data-do="seg" data-arg="${v}" aria-pressed="${p.strategy === v}">${n}</button>`).join("")}</div><div class="list" style="margin-top:.9rem">${swi("plan.precondition", p.precondition, "Akku wird vorgeheizt", "Von Hand im Auto starten, sonst lädt er im Winter langsamer")}</div>` + saveBtn("plan")],
    cpo: () => ["Betreiber", `<p class="note" style="margin:0 .25rem">Die Bevorzugten bekommen einen kleinen Vorsprung. Liegt keiner am Weg oder ist ein anderer deutlich günstiger, nimmt die App den.</p>` + inp("f1", "Bevorzugt, mit Komma getrennt", p.prefer.join(", "), "text") + inp("f2", "Nie vorschlagen", p.avoid.join(", "), "text") + inp("f3", "Mindestleistung in kW", p.min_power_kw, "numeric") + `<p class="foot">Passt damit nichts, plant die App mit langsameren Säulen weiter und sagt es dazu. Supermärkte wie Lidl haben meist 50 bis 60 kW.</p>` + saveBtn("cpo")],
    use: () => ["Verbrauch", `<section class="card"><div class="big">${nf(S.settings.learned[0] * 100)}<small>% vom Modell</small></div><p class="note">Gelernt aus ${nf(S.settings.learned[1])} km. 100 % entspricht dem Modell für den Ioniq 3, ${nf(S.state?.consumption.mixed, 1)} kWh/100 km im Alltag beim heutigen Wetter.</p></section><div class="list" style="margin-top:.75rem">${swi("consumption.auto", s.consumption.mode === "auto", "Aus Fahrten lernen")}</div>` + inp("f1", "Eigener Wert in % vom Modell", nf(s.consumption.manual_factor * 100), "numeric") + saveBtn("use")],
    places: () => ["Orte", `<div class="list">${s.places.map((x, i) => `<div class="row"><span class="tx">${esc(x.name)}<small>${esc(x.sub)}</small></span><button class="x" data-do="pdel" data-arg="${i}" aria-label="Löschen">${ic.x}</button></div>`).join("") || '<div class="row"><span class="tx">Noch keine</span></div>'}</div>${S.to && !S.to.me ? `<button class="btn" style="margin-top:.75rem" data-do="padd">„${esc(S.to.name)}“ merken</button>` : '<p class="foot">Ein Ziel unter Route wählen, dann lässt es sich hier merken.</p>'}`],
    car: () => ["Fahrzeug", inp("f0", "Name", s.car.name, "text") + inp("f1", "Nutzbarer Akku in kWh", nf(s.car.usable_kwh, 1)) + inp("f2", "Gewicht mit Fahrer in kg", s.car.mass_kg, "numeric") + `<div class="list" style="margin-top:.9rem">${swi("car.heat_pump", s.car.heat_pump, "Wärmepumpe")}</div>${S.settings.cars.length > 1 ? `<h2>Datenquelle</h2><div class="list">${S.settings.cars.map((c) => `<button class="row" data-do="dev" data-arg="${esc(c.id)}"><span class="tx">${esc(c.name)}<small>${c.source === "pleos" ? "Hyundai-Schnittstelle" : "Bluelink"}</small></span>${s.car.device === c.id ? `<span class="go" style="width:1.2rem;color:var(--on);opacity:1">${ic.check}</span>` : ""}</button>`).join("")}</div>` : ""}` + saveBtn("car")],
    leasing: () => { const l = s.leasing; return ["Leasing", inp("f1", "Beginn", l.start, "date") + inp("f2", "Laufzeit in Monaten", l.months, "numeric") + inp("f3", "Kilometer im Jahr", l.km_per_year, "numeric") + inp("f4", "Kilometerstand bei Übergabe", l.start_km, "numeric") + inp("f5", "Mehrkilometer in ct", nf(l.over_ct, 2)) + inp("f6", "Minderkilometer in ct", nf(l.under_ct, 2)) + inp("f7", "Toleranz in km", l.tolerance_km, "numeric") + saveBtn("leasing")]; },
    tariffs: () => ["Strompreise", `<div class="list">${s.tariffs.map((t, i) => `<button class="row" data-do="tar" data-arg="${i}"><span class="tx">${esc(t.match)}<small>${esc(t.label)}${t.from ? `, ab ${new Date(t.from).toLocaleDateString("de-DE")}` : ""}${t.to ? `, bis ${new Date(t.to).toLocaleDateString("de-DE")}` : ""}</small></span><span class="val">${nf(t.ct)} ct</span><span class="go">${ic.go}</span></button>`).join("") || '<div class="row"><span class="tx">Keine eigenen Preise</span></div>'}</div><button class="btn" style="margin-top:.6rem" data-do="tar" data-arg="-1">Eigener Preis</button>
      <h2>App-Preise der Betreiber</h2><div class="list">${S.settings.catalog.map((t) => `<div class="row"><span class="tx">${esc(t.match)}<small>${esc(t.label)}</small></span><span class="val">${t.steps.map(([kw, ct]) => (t.steps.length > 1 ? `${kw < 900 ? `bis ${kw} kW` : "darüber"}: ` : "") + `${nf(ct)} ct`).join("<br>")}</span></div>`).join("")}</div><p class="foot">Ohne Grundgebühr, Stand ${new Date(S.settings.catalog_date).toLocaleDateString("de-DE")}. Ist der Preis direkt an der Säule niedriger, zählt der. Ein eigener Preis geht immer vor.</p>` + inp("f1", "Säulen ohne gemeldeten Preis in ct je kWh", nf(s.tariff_default_ct)) + saveBtn("tariffs")],
    notify: () => { const n = s.notify; return ["Mitteilungen", `<div class="list">${S.settings.phones.map((x) => `<button class="row" data-do="phone" data-arg="${esc(x.id)}"><span class="tx">${esc(x.name)}<small>${x.tracker ? "Standort da" : "Standort fehlt"}${x.auto ? ", Akku über Android Auto" : ""}</small></span>${n.phone === x.id || S.settings.phones.length === 1 ? `<span class="go" style="width:1.2rem;color:var(--on);opacity:1">${ic.check}</span>` : ""}</button>`).join("") || '<div class="row"><span class="tx">Kein Handy mit Home-Assistant-App</span></div>'}</div><div class="list" style="margin-top:.75rem">${swi("notify.charged", n.charged, "Laden fertig")}${swi("notify.reroute", n.reroute, "Neue Route während der Fahrt")}${swi("notify.precondition", n.precondition, "Ans Vorheizen erinnern")}${swi("notify.car_ui", n.car_ui, "Auch in Android Auto")}${swi("notify.high_accuracy", n.high_accuracy, "Genauer Standort während der Fahrt")}${swi("notify.auto_navigate", n.auto_navigate, "Neue Route selbst öffnen", "Startet Google Maps, sobald neu geplant wurde")}</div>` + inp("f1", "Warnen unter % Akku", n.low_soc, "numeric") + `<div class="btns"><button class="btn" data-do="push">Test senden</button><button class="btn main" data-do="save" data-arg="notify">Sichern</button></div>`]; },
    fuel: () => { const f = S.settings.fuel; return ["Tankpreise", `<p class="note" style="margin:0 .25rem">${s.fuel_key ? (f.error ? esc(f.error) : `${f.count} Tankstellen im Umkreis ${f.near === "phone" ? "um dein Handy" : "um dein Zuhause"}, Stand ${clock(f.ts)} Uhr.`) : "Preise aller Tankstellen im Umkreis für Karte und Liste auf dem Dashboard. Den kostenlosen Schlüssel gibt es bei onboarding.tankerkoenig.de, er kommt per E-Mail."}</p>` + inp("f1", "Schlüssel", s.fuel_key, "text") + inp("f2", "Umkreis in km, höchstens 25", s.fuel.radius_km, "numeric") + `<div class="list" style="margin-top:.9rem">${swi("fuel.follow", s.fuel.follow, "Unterwegs ums Handy suchen", "Ab 15 km von zu Hause")}</div>` + saveBtn("fuel")]; },
    agenda: () => { const a = s.agenda; return ["Termine", `<p class="note" style="margin:0 .25rem">Die App liest Termine mit Ort aus deinen Kalendern und rechnet mit Verkehr, Wetter und Akku. Zum Suchen geht der Ort an ${s.tomtom_key ? "TomTom" : "OpenStreetMap"}.</p><div class="list" style="margin-top:.75rem">${swi("agenda.on", a.on, "Termine mit Ort einplanen")}${swi("agenda.leave", a.leave, "Ans Losfahren erinnern")}${swi("agenda.charge", a.charge, "Abends ans Laden erinnern", "Nur wenn der Akku für den nächsten Tag nicht reicht")}</div>` + inp("f1", "Erinnern vor der Abfahrt in min", a.lead_min, "numeric") + inp("f2", "Früher da sein in min", a.buffer_min, "numeric") + `<div class="btns"><button class="btn" data-do="agenda">Termine zeigen</button><button class="btn main" data-do="save" data-arg="agenda">Sichern</button></div>`]; },
    tomtom: () => ["TomTom", `<p class="note" style="margin:0 .25rem">Mit einem kostenlosen Schlüssel von developer.tomtom.com rechnet der Planer mit Verkehr und kennt auch Säulen außerhalb von Deutschland und den Niederlanden besser. Preise und Belegung kommen ohne Schlüssel.</p>` + inp("f1", "Schlüssel", s.tomtom_key === "gesetzt" ? "gesetzt" : "", "text") + saveBtn("tomtom")],
  };
  if (k === "check") { sheet("Dienste prüfen", loading("Einen Moment")); run(async () => { const r = await api("test/services", "POST", {}); if (!$("#sheet").hidden) sheet("Dienste prüfen", `<div class="list">${r.checks.map((c) => `<div class="row"><span class="tx">${esc(c.name)}<small>${esc(c.text)}</small></span><span class="pill ${c.ok ? "ok" : "full"}">${c.ok ? "geht" : "fehlt"}</span></div>`).join("")}</div>`); }); return; }
  if (EXTRA[k]) return EXTRA[k]();
  sheet(...F[k]()); S.sheet = k;
}
const EXTRA = { guard: () => guardSheet(), pack: () => packSheet(), update: () => updateSheet() };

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
const SAVE = { plan: () => ({ plan: { cruise_kmh: num("#f1"), arrival_soc: num("#f2"), min_stop_soc: num("#f3"), max_charge_soc: num("#f4"), overhead_min: num("#f5"), strategy: $("#strat [aria-pressed=true]").dataset.arg } }), cpo: () => ({ plan: { prefer: list("#f1"), avoid: list("#f2"), min_power_kw: num("#f3") } }), use: () => ({ consumption: { manual_factor: num("#f1") / 100 } }), car: () => ({ car: { name: $("#f0").value.trim() || "Ioniq 3", usable_kwh: num("#f1"), mass_kg: num("#f2") } }), leasing: () => ({ leasing: { start: $("#f1").value, months: num("#f2"), km_per_year: num("#f3"), start_km: num("#f4"), over_ct: num("#f5"), under_ct: num("#f6"), tolerance_km: num("#f7") } }), tariffs: () => ({ tariff_default_ct: num("#f1") }), notify: () => ({ notify: { low_soc: num("#f1") } }), tomtom: () => ({ tomtom_key: $("#f1").value.trim() }), fuel: () => ({ fuel_key: $("#f1").value.trim(), fuel: { radius_km: num("#f2") } }), agenda: () => ({ agenda: { lead_min: num("#f1"), buffer_min: num("#f2") } }) };
async function save(patch, msg = "Gesichert") { S.settings = await api("settings", "PUT", patch); S.reserve = S.settings.settings.plan.arrival_soc; S.places = null; await load(); if (msg) toast(msg); }
function tarSheet(i) { const t = S.settings.settings.tariffs[i] || { match: "", label: "", ct: 59 }; sheet(i < 0 ? "Neuer Preis" : "Preis", inp("g1", "Betreiber, wie er an der Säule steht", t.match, "text") + inp("g2", "Preis in ct je kWh", nf(t.ct, 1)) + inp("g3", "Tarif", t.label, "text") + `<div class="btns">${i < 0 ? "" : `<button class="btn red" data-do="tdel" data-arg="${i}">Löschen</button>`}<button class="btn main" data-do="tsave" data-arg="${i}">Sichern</button></div>`); }

// ---------- Bedienung ----------
const toggle = (list, x) => { const i = list.indexOf(x); if (i < 0) list.push(x); else list.splice(i, 1); };
const wayPaint = () => { const c = $("#way .chips"), x = c?.scrollLeft; $("#way").innerHTML = wayHtml(); $("#way .chips").scrollLeft = x || 0; };
const nearKeep = () => { S.f.all = false; const { sort, open, free, kw, ac } = S.f; store.set("ioniq_near", { sort, open, free, kw, ac }); nearPaint(); };
const opToggle = (key, name) => run(async () => {
  S.settings ??= await api("settings"); const p = S.settings.settings.plan, low = name.toLowerCase(), without = (l) => l.filter((n) => !low.includes(n.toLowerCase())), had = without(p[key]).length < p[key].length, other = key === "prefer" ? "avoid" : "prefer";
  await save({ plan: { [key]: had ? without(p[key]) : [...p[key], name], [other]: without(p[other]) } }, had ? "Geändert" : key === "prefer" ? `${name} wird bevorzugt` : `${name} wird nicht mehr vorgeschlagen`);
  closeSheet(); if (S.tab === "laden") { await nearLoad(Date.now() - S.nearTs < 170000); if (here()) nearPaint(); } else if (S.plan) await plan();
});
const loading = (t = "") => `<div class="load"><div class="spin"></div>${t}</div>`;
const ACT = {
  close: closeSheet, log: () => { S.view = "log"; show("laden"); }, home: () => { const h = host()?.document.querySelector("home-assistant").hass; if (h) go("/" + (h.userData?.default_panel || h.systemData?.default_panel || "home")); }, login, page: (p) => { closeSheet(); go(p); },
  agenda: agendaSheet, agendaone: (i) => agendaOne(+i), book: bookSheet, agendaroute: (i) => { const n = S.agenda.rows[i]; S.to = { lat: n.lat, lon: n.lon, name: n.place, sub: n.sub }; fresh(); closeSheet(); if (n.leave * 1000 > Date.now() + 18e5) S.depart = new Date(n.leave * 1000 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16); show("route"); },
  agendaskip: (i, b) => run(async () => { S.agenda = await api("agenda/ignore", "POST", { title: S.agenda.rows[i].title }); agendaPaint(); load(); toast("Ausgenommen"); }, b), agendaback: (i, b) => run(async () => { S.agenda = await api("agenda/ignore", "POST", { title: S.agenda.skipped[i].title, on: false }); agendaPaint(); load(); }, b),
  guardcheck: () => guardSheet(true), updatecheck: () => updateSheet(true), install, packpick: (i, b) => { const r = S.pack.rows[i]; r.on = !r.on; b.setAttribute("aria-checked", r.on); }, packgo: (_, b) => run(packGo, b), packundo: () => run(packUndo), lease: leaseSheet, pick: (a) => pickSheet(a), dest: (a) => { S.which = "to"; setPlace(placeList()[a]); }, place: (a) => setPlace(placeList()[a]), hit: (a) => setPlace(S.hits[a]), me: () => { S.from = { me: true, name: "Mein Standort" }; S.plan = null; closeSheet(); vRoute(); },
  step: (a) => {
    const [k, n] = a.split(","), v = S[k] + +n;
    if (k === "goal") { S.goal = Math.max(20, Math.min(100, v)); $("#ctl output").textContent = S.goal + " %"; clearTimeout(S.gt); S.gt = setTimeout(() => run(async () => { await nearLoad(Date.now() - S.nearTs < 170000); if (here()) nearPaint(); }), 350); return; }
    S[k] = Math.max(5, Math.min(k === "soc" ? 100 : 60, v)); if (k === "soc") S.socSet = true; S.plan = null; vRoute();
  },
  depart: (a) => { S.depart = a ? new Date(Date.now() + 36e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 14) + "00" : null; S.plan = null; vRoute(); }, plan: (_, b) => run(plan, b), stop: (i) => stopSheet(+i),
  variant: (i) => { S.shown = variants()[+i].plan; $("#one").innerHTML = oneHtml(S.shown); document.querySelectorAll(".var").forEach((b, k) => b.setAttribute("aria-pressed", k === +i)); routeMap(); },
  wop: (n) => { toggle(S.way.ops, n); S.way.all = false; wayPaint(); }, wsort: (k) => { S.way.sort = k; wayPaint(); }, wall: () => { S.way.all = true; wayPaint(); }, wsheet: (id) => waySheet(id), only: (_, b) => { S.only = [...S.way.ops]; S.pin = []; run(plan, b); },
  oplike: (n) => opToggle("prefer", n), opban: (n) => opToggle("avoid", n),
  lview: (k) => { S.view = k; vLaden(); }, relocate: (_, b) => run(() => nearOpen(true), b), site: (id) => siteSheet(id), siteroute: (id) => { const x = S.near.sites.find((s) => s.id === id); S.to = { lat: x.lat, lon: x.lon, name: x.name, sub: x.addr }; fresh(); closeSheet(); show("route"); },
  nf: (k) => { S.f[k] = k === "kw" ? (S.f.kw ? 0 : 100) : !S.f[k]; S.f.ops = []; nearKeep(); }, nop: (n) => { toggle(S.f.ops, n); nearKeep(); }, nsort: (k) => { S.f.sort = k; nearKeep(); }, nall: () => { S.f.all = true; nearPaint(); },
  wider: (_, b) => run(async () => { S.radius = S.radius < 30 ? 30 : 45; S.f.all = false; await nearLoad(false); if (here()) nearPaint(true); await nearLoad(true); if (here()) nearPaint(); }, b),
  without: (id) => { S.exclude.push(id); S.pin = S.pin.filter((x) => x !== id); closeSheet(); run(plan); }, pin: (id) => { S.pin = [id]; S.exclude = S.exclude.filter((x) => x !== id); closeSheet(); run(plan); },
  start: (_, b) => run(async () => { const url = S.shown.gmaps; S.state.trip = await api("trip/start", "POST", { plan_id: S.shown.id }); S.plan = S.shown = null; vRoute(); scrollTo(0, 0); leave(url); }, b),
  tend: () => run(async () => { S.state.trip = await api("trip/stop", "POST", {}); untrack(); render(); }), replan: (_, b) => run(async () => { S.state.trip = await api("trip/replan", "POST", {}); toast("Neu geplant"); render(); }, b), tskip: (id, b) => run(async () => { S.state.trip = await api("trip/replan", "POST", { exclude: [id] }); toast("Neue Säule gewählt"); render(); }, b),
  tsoc: (n) => { const o = $("#tsoc"), v = Math.max(1, Math.min(100, parseInt(o.textContent) + +n)); o.textContent = v + " %"; clearTimeout(S.tt); S.tt = setTimeout(() => run(async () => { S.state.trip = await api("trip/soc", "POST", { soc: v }); render(); toast("Akkustand übernommen"); }), 1200); },
  charge: (id) => chargeSheet(id), csave: (id, b) => run(async () => { S.charges = await api("charges/" + id, "PATCH", { place: $("#cp").value.trim(), kwh_in: num("#ck"), ct: num("#cc") }); closeSheet(); vLaden(); load(); }, b), cdel: (id, b) => run(async () => { S.charges = await api("charges/" + id, "PATCH", { delete: true }); closeSheet(); vLaden(); load(); toast("Gelöscht"); }, b),
  set: (k) => run(async () => { S.settings ??= await api("settings"); setSheet(k); }), save: (k, b) => run(async () => { await save(SAVE[k](), k === "fuel" ? "" : undefined); if (k === "fuel" && S.settings.settings.fuel_key) { const f = S.settings.fuel; toast(f.error || `${f.count} Tankstellen gefunden`); if (f.error) return setSheet("fuel"); } closeSheet(); render(); }, b), seg: (_, b) => b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)),
  sw: (k, b) => run(async () => { const on = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", on); const [g, n] = k.split("."); await save(k === "consumption.auto" ? { consumption: { mode: on ? "auto" : "manual" } } : { [g]: { [n]: on } }, ""); }), dev: (id) => run(async () => { await save({ car: { device: id } }); setSheet("car"); }), phone: (id) => run(async () => { await save({ notify: { phone: id } }, ""); setSheet("notify"); }), push: (_, b) => run(async () => { await api("test/push", "POST", {}); toast("Gesendet"); }, b),
  pdel: (i) => run(async () => { const p = S.settings.settings.places.filter((_, k) => k !== +i); await save({ places: p }, ""); setSheet("places"); }), padd: () => run(async () => { await save({ places: [...S.settings.settings.places, { name: S.to.name, sub: S.to.sub || "", lat: S.to.lat, lon: S.to.lon }] }); setSheet("places"); }),
  tar: (i) => tarSheet(+i), tsave: (i, b) => run(async () => { const t = [...S.settings.settings.tariffs], n = { ...(t[i] || {}), match: $("#g1").value.trim(), ct: num("#g2"), label: $("#g3").value.trim() }; if (+i < 0) t.unshift(n); else t[i] = n; await save({ tariffs: t }); setSheet("tariffs"); }, b), tdel: (i) => run(async () => { await save({ tariffs: S.settings.settings.tariffs.filter((_, k) => k !== +i) }, "Gelöscht"); setSheet("tariffs"); }),
  logout: () => { const t = store.get("ioniq_auth"); if (t) fetch("/auth/revoke", { method: "POST", body: new URLSearchParams({ token: t.refresh }) }).catch(() => {}); store.set("ioniq_auth", null); welcome(); },
};
document.addEventListener("click", (e) => { const a = e.target.closest("a[target=_blank]"); if (a && inApp && host()) { e.preventDefault(); return leave(a.href); } const b = e.target.closest("[data-do],[data-tab]"); if (!b) return; if (b.dataset.tab) { closeSheet(); show(b.dataset.tab); } else ACT[b.dataset.do]?.(b.dataset.arg, b); });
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
async function tick() { if (document.hidden || document.body.dataset.out) return; try { await load(); if ($("#sheet").hidden && !$("#result .load") && outdated()) return; if (here() && $("#sheet").hidden && S.near && Date.now() - S.nearTs > 90000) { await nearLoad(true); if (here() && $("#sheet").hidden) nearPaint(); } if ($("#sheet").hidden && (S.tab === "auto" || (S.tab === "route" && S.state.trip.active))) { const y = scrollY; if (S.tab === "route") { if (!$(".live")) render(); else { const t = document.createElement("div"); t.innerHTML = tripCard(S.state.trip); $(".live").replaceWith(t.firstElementChild); } } else render(); scrollTo(0, y); } } catch (e) { if (e instanceof Login) welcome(); } }
setInterval(tick, 30000); document.addEventListener("visibilitychange", tick);
(async () => {
  if (!embedded && "serviceWorker" in navigator) navigator.serviceWorker.register("/ioniq/sw.js", { scope: "/ioniq/" }).catch(() => {});
  const q = new URLSearchParams(location.search);
  if (q.get("code")) { const ok = q.get("state") === sessionStorage.getItem("ioniq_state"); history.replaceState(null, "", "/ioniq/"); try { if (ok) await grant({ grant_type: "authorization_code", code: q.get("code") }); } catch { /* unten folgt die Anmeldung */ } }
  const at = location.hash || host()?.location.hash || "", [tab, leaf] = at.slice(1).split("/"); S.tab = TABS.some((t) => t[0] === tab) ? tab : "auto"; put(loading()); // etwa /ioniq-app#mehr/fuel
  await run(async () => { await load(); show(S.state.trip.active && !at ? "route" : S.tab); if (S.tab === "mehr" && /^(fuel|tomtom|notify|agenda|guard|pack|update)$/.test(leaf)) ACT.set(leaf); if (S.tab === "auto" && leaf === "termine") agendaSheet(); });
  if (!S.state && !document.body.dataset.out) { put(`<div class="load" style="min-height:60dvh">Keine Verbindung<button class="btn" style="max-width:14rem">Nochmal versuchen</button></div>`); $("#view button").onclick = () => location.reload(); }
})();
