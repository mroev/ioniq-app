// Ioniq App: Oberfläche ohne Baukasten, Daten von /api/ioniq_app.
const $ = (s, r = document) => r.querySelector(s);
const CLIENT = location.origin + "/ioniq/";
const embedded = window.parent !== window;
const S = { tab: "auto", state: null, plan: null, from: null, to: null, soc: null, socSet: false, arrival: null, exclude: [], pin: [], charges: null, history: null, settings: null, places: null, watch: null };

// ---------- Hilfen ----------
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const nf = (n, d = 0) => (n == null || Number.isNaN(+n) ? "–" : (+n).toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }));
const eur = (n) => (n == null ? "–" : nf(n, 2) + " €");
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
  doc: I('<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6"/>'), key: I('<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3"/>'), check: I('<path d="m5 12 5 5 9-10"/>'), loc: I('<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.500"/><path d="M12 2v2.500M12 19.500V22M2 12h2.500M19.500 12H22"/>'), work: I('<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M9 8V5h6v3"/>'),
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
async function api(path, method = "GET", body) {
  for (const again of [false, true]) {
    let r;
    try { r = await fetch("/api/ioniq_app/" + path, { method, headers: { Authorization: "Bearer " + (await token(again)), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
    catch (e) { if (e instanceof Login) throw e; throw new Error("Keine Verbindung zu Home Assistant"); }
    if (r.status === 401 && !again) continue;
    if (r.status === 401) { store.set("ioniq_auth", null); throw new Login(); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.message || "Das hat nicht geklappt");
    return d;
  }
}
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
const render = () => ({ auto: vAuto, route: vRoute, laden: vLaden, mehr: vMehr })[S.tab]();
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
  <div class="btns" style="margin-bottom:.75rem"><button class="btn main" data-tab="route">${ic.nav}Route planen</button><button class="btn" data-tab="laden">${ic.bolt}Ladungen</button></div>
  <div class="wide">${l ? leaseCard(l) : `<button class="card" data-do="set" data-arg="leasing">${cap(ic.doc, "Leasing", "teal", 1)}<p class="note">Startdatum und Kilometer eintragen, dann rechnet die App mit.</p></button>`}
  <button class="card" data-tab="laden">${cap(ic.euro, "Laden im " + new Date().toLocaleDateString("de-DE", { month: "long" }), "pink", 1)}<div class="big">${eur(m.euro)}</div><p class="note">${nf(m.kwh, 1)} kWh in ${m.n} ${m.n === 1 ? "Ladung" : "Ladungen"}${m.kwh ? `, ${m.home} % zu Hause` : ""}</p></button></div>
  ${c ? `<section class="card" style="margin-top:.75rem">${cap(ic.lock, "Zustand", "blue")}<div class="car" style="margin-top:.8rem">${carSvg(c)}<div><h3>${c.locked == null ? "Schloss unbekannt" : c.locked ? "Verriegelt" : "Nicht verriegelt"}</h3><p class="note">${open.length ? esc(open.join(", ")) + " offen" : "Türen und Klappen zu"}</p>
  ${tyres.length ? `<div class="tyres" style="margin-top:.7rem">${[["fl", "vorn links"], ["fr", "vorn rechts"], ["rl", "hinten links"], ["rr", "hinten rechts"]].map(([k, n]) => `<div><strong>${nf(c.tyres[k], 1)}<span class="unit">bar</span></strong><div class="note" style="margin:0">${n}</div></div>`).join("")}</div>` : ""}</div></div>
  <p class="note" style="margin-top:.8rem">${[c.odo != null && nf(c.odo) + " km gefahren", c.temp != null && nf(c.temp, 1) + " °C draußen", c.limit_ac && `Ladelimit ${c.limit_ac} %`, c.climate && "Klima läuft"].filter(Boolean).join(" · ")}</p>${c.warnings ? `<div class="warnbox"><b>Hinweis vom Auto</b>${esc(c.warnings)}</div>` : ""}</section>` : ""}`);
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

// ---------- Route ----------
function vRoute() {
  const d = S.state; if (!d) return put(loading());
  if (d.trip.active) return vTrip(d.trip);
  if (!S.socSet && d.car?.soc != null) S.soc = Math.round(d.car.soc);
  S.soc ??= 80; S.arrival ??= S.reserve ?? 15; S.from ??= { me: true, name: "Mein Standort" };
  put(`<h1>Route</h1><p class="sub">Ladestopps für deinen Akku, dein Tempo und das Wetter</p>
  <div style="display:grid;gap:.6rem;margin-top:1rem"><button class="field press" data-do="pick" data-arg="from">${ic.loc}<span>${esc(S.from.name)}</span></button><button class="field press" data-do="pick" data-arg="to">${ic.search}<span ${S.to ? "" : 'style="color:var(--t3)"'}>${esc(S.to?.name || "Wohin?")}</span></button></div>
  ${S.to ? "" : `<div class="chips">${chips()}</div>`}
  <section class="card" style="margin-top:.75rem;padding:.35rem 1rem"><div class="row" style="padding:.4rem 0"><span class="tx">Akku jetzt<small>${S.socSet || d.car?.soc == null ? "von Hand" : "vom Auto, " + ago(d.car.age_min)}</small></span>${stepper("soc", S.soc)}</div><div class="row" style="padding:.4rem 0"><span class="tx">Reserve am Ziel</span>${stepper("arrival", S.arrival)}</div></section>
  <button class="btn main" style="margin-top:.75rem" data-do="plan" ${S.to ? "" : "disabled"}>${ic.route}Planen</button><div id="result">${S.plan ? planHtml(S.plan) : ""}</div>`);
  if (S.plan) drawMap(S.plan);
}
const chips = () => { const p = S.places; if (!p) { run(async () => { S.places = await api("places"); const c = $(".chips"); if (c) c.innerHTML = chips(); }); return ""; } const h = p.home ? [{ ...p.home, name: "Zuhause", icon: "home" }] : []; return [...h, ...p.places, ...p.recent].map((x, i) => `<button class="chip" data-do="dest" data-arg="${i}">${x.icon === "home" ? ic.home : x.icon === "work" ? ic.work : ic.pin}${esc(x.name)}</button>`).join(""); };
const placeList = () => { const p = S.places || { places: [], recent: [] }; return [...(p.home ? [{ ...p.home, name: "Zuhause" }] : []), ...p.places, ...p.recent]; };
const stepper = (k, v) => `<div class="step"><button data-do="step" data-arg="${k},-5" aria-label="weniger">−</button><output>${v} %</output><button data-do="step" data-arg="${k},5" aria-label="mehr">+</button></div>`;
function pickSheet(which) {
  sheet(which === "to" ? "Ziel" : "Start", `<label class="field">${ic.search}<input id="q" type="search" placeholder="Ort, Adresse oder Name" autocomplete="off" enterkeyhint="search"></label><div class="list" id="found" style="margin-top:.75rem">${which === "from" ? `<button class="row icon" data-do="me"><span class="ico" style="background:var(--c1)">${ic.loc}</span><span class="tx">Mein Standort</span></button>` : ""}${placeList().map((p, i) => row(p, i, "place")).join("")}</div>`);
  S.which = which; let t; const q = $("#q"); q.oninput = () => { clearTimeout(t); t = setTimeout(async () => { if (q.value.trim().length < 3) return; const r = await run(() => api("search?q=" + encodeURIComponent(q.value))); if (r && $("#found")) { S.hits = r.places; $("#found").innerHTML = r.places.length ? r.places.map((p, i) => row(p, i, "hit")).join("") : `<div class="row"><span class="tx">Nichts gefunden</span></div>`; } }, 450); };
  setTimeout(() => q.focus(), 60);
}
const row = (p, i, k) => `<button class="row icon" data-do="${k}" data-arg="${i}"><span class="ico" style="background:var(--c3)">${ic.pin}</span><span class="tx">${esc(p.name)}<small>${esc(p.sub || "")}</small></span></button>`;
function setPlace(p) { S[S.which === "from" ? "from" : "to"] = { lat: p.lat, lon: p.lon, name: p.name, sub: p.sub }; S.plan = null; S.exclude = []; S.pin = []; closeSheet(); vRoute(); }
const locate = () => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude, name: "Mein Standort" }), () => no(new Error("Kein Standort. Zugriff erlauben oder einen Start wählen")), { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }) : no(new Error("Kein Standort verfügbar")));
async function plan() {
  $("#result").innerHTML = loading("Säulen, Wetter und Route werden geholt");
  try {
    const from = S.from.me ? await locate() : S.from;
    S.plan = await api("plan", "POST", { from, to: S.to, soc: S.soc, arrival_soc: S.arrival, exclude: S.exclude, pin: S.pin });
    if (S.tab === "route") { vRoute(); $("#result").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth", block: "start" }); }
  } catch (e) { if (e instanceof Login) return welcome(); $("#result").innerHTML = `<div class="warnbox"><b>Kein Plan möglich</b>${esc(e.message)}.</div>`; }
}
function planHtml(p) {
  const w = p.weather, n = p.stops.length;
  return `<div id="map"></div><section class="card" style="margin-top:.75rem"><div class="sum"><div><strong>${dur(p.total_min)}</strong><span>Ankunft ${clock(p.eta)}</span></div><div><strong>${Math.round(p.arrival_soc)} %</strong><span>am Ziel</span></div><div><strong>${n ? eur(p.cost) : nf(p.km) + " km"}</strong><span>${n ? `${n} ${n === 1 ? "Stopp" : "Stopps"}, ${dur(p.charge_min)}` : "ohne Laden"}</span></div></div>
  ${socChart(p)}<p class="note">${nf(p.km)} km · ${nf(p.per100, 1)} kWh/100 km · ${nf(w.temp)} °C${w.rain ? ", Regen" : ""}${w.wind > 15 ? `, Wind ${w.wind} km/h` : ""}${p.source.delay_min ? ` · ${p.source.delay_min} min Stau` : ""}</p>
  ${n && p.direct_soc >= 3 ? `<p class="note">Ohne Laden kämst du mit rund ${Math.round(p.direct_soc)} % an.</p>` : ""}</section>
  ${p.warnings.map((x) => `<div class="warnbox">${esc(x)}.</div>`).join("")}
  <section class="card" style="margin-top:.75rem">${timeline(p)}</section>
  <div class="btns"><button class="btn main" data-do="start">${ic.nav}Losfahren</button><a class="btn" style="text-decoration:none" href="${esc(p.gmaps)}" target="_blank" rel="noopener">Google Maps</a></div><p class="foot">„Losfahren“ öffnet Google Maps und überwacht die Fahrt: Akku, Verbrauch und Abweichungen. Bei Bedarf plant die App neu und meldet sich.</p>`;
}
const avail = (a) => a ? `<span class="pill ${a.free ? "ok" : "full"}">${a.free} von ${a.total} frei</span>` : "";
function timeline(p) {
  let t = p.ts; const line = (c, dot, txt) => `<div class="leg"><span class="clock">${c}</span><i class="${dot}"></i><div class="txt">${txt}</div></div>`; const out = [line(clock(p.ts), "dot", `<h3>${esc(p.from.name)}</h3><small>${Math.round(p.soc)} % Akku</small>`)];
  p.legs.forEach((l, i) => {
    out.push(line("", "way", `<small>${nf(l.km)} km · ${dur(l.min)} · ${nf(l.kwh, 1)} kWh</small>`)); t += l.min * 60; const s = p.stops[i];
    if (s) { out.push(line(clock(s.eta), "dot stop", `<button class="stopbtn" data-do="stop" data-arg="${i}"><h3>${esc(s.name)} ${avail(s.avail)}</h3><small>${esc(s.addr)}</small><small>${nf(s.kw)} kW${s.count ? ` · ${s.count} Ladepunkte` : ""} · ${nf(s.ct)} ct${s.ct_exact ? "" : " geschätzt"}</small><small style="color:var(--green);font-weight:600">${Math.round(s.soc0)} → ${Math.round(s.soc1)} % in ${dur(s.min)} · ${eur(s.cost)}</small></button>`)); }
    else out.push(line(clock(p.eta), "dot", `<h3>${esc(p.to.name)}</h3><small>${Math.round(p.arrival_soc)} % Akku</small>`));
  });
  return `<div class="time">${out.join("")}</div>`;
}
function stopSheet(i) {
  const s = S.plan.stops[i];
  sheet(esc(s.name), `<p class="note" style="margin:0 .25rem .8rem">${esc(s.addr)}${s.hours ? `<br>Geöffnet: ${esc(s.hours)}` : ""}<br>${esc(s.ct_label)}: ${nf(s.ct)} ct/kWh</p><button class="btn red" data-do="without" data-arg="${esc(s.id)}">Hier nicht laden</button>${s.alts.length ? `<h2>In der Nähe</h2><div class="list">${s.alts.map((a) => `<button class="row" data-do="pin" data-arg="${esc(a.id)}"><span class="tx">${esc(a.name)}<small>${esc(a.addr)}</small><small>${nf(a.kw)} kW${a.count ? ` · ${a.count} Ladepunkte` : ""} · ${a.delta_km > 0 ? a.delta_km + " km später" : a.delta_km < 0 ? -a.delta_km + " km früher" : "gleiche Höhe"}</small></span><span class="val">${nf(a.ct)} ct${a.ct_exact ? "" : "*"}</span><span class="go">${ic.go}</span></button>`).join("")}</div><p class="foot">* geschätzt. Tarife stehen unter Mehr.</p>` : ""}`);
}
function socChart(p) {
  const W = 340, H = 104, L = 26, max = Math.max(...p.soc_line.map((a) => a[0])), x = (k) => L + (k / max) * (W - L - 4), y = (v) => 6 + (1 - v / 100) * (H - 22), pts = p.soc_line.map(([k, v]) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Akkustand über die Strecke"><defs><linearGradient id="sg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--c1)" stop-opacity=".28"/><stop offset="1" stop-color="var(--c1)" stop-opacity="0"/></linearGradient></defs>${[0, 50, 100].map((v) => `<line class="g" x1="${L}" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 5}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join("")}<polygon points="${x(0)},${y(0)} ${pts.join(" ")} ${x(max)},${y(0)}" fill="url(#sg)"/><polyline points="${pts.join(" ")}" fill="none" stroke="var(--c1)" stroke-width="2.4" stroke-linejoin="round"/>${p.stops.map((s) => `<circle cx="${x(s.s / 1000)}" cy="${y(s.soc1)}" r="3.6" fill="#1E8E3E" stroke="var(--surface)" stroke-width="1.500"/>`).join("")}<text x="${L}" y="${H - 2}">0</text><text x="${W - 4}" y="${H - 2}" text-anchor="end">${nf(max)} km</text></svg>`;
}

// ---------- Fahrt ----------
function tripCard(t, small) {
  const n = t.next, ch = t.status === "charge";
  const head = ch ? `<div class="big">${Math.round(t.soc)} %<small>von ${n.goal} %</small></div><p class="note">${t.soc >= n.goal ? "Reicht. Du kannst weiterfahren" : `Noch rund ${dur(n.charge_min)} bei ${esc(n.name)}`}</p>` : n ? `<div class="big">${nf(n.km, n.km < 10 ? 1 : 0)}<small>km bis ${esc(n.name)}</small></div><p class="note">in ${dur(n.min)} mit rund ${n.soc} %, dann bis ${n.goal} % laden (${dur(n.charge_min)}) ${avail(n.avail)}</p>` : `<div class="big">${nf(t.km_left, t.km_left < 10 ? 1 : 0)}<small>km bis ${esc(t.dest.name)}</small></div><p class="note">Kein Laden mehr nötig</p>`;
  return `<${small ? 'button data-tab="route"' : "section"} class="card live ${ch ? "charge" : ""}" style="margin-top:1rem"><div class="cap">${ch ? ic.bolt : ic.nav}<span>${ch ? "Lädt" : "Unterwegs"} nach ${esc(t.dest.name)}</span></div>${head}<p class="note" style="margin-top:.6rem">Ankunft ${clock(t.eta)} mit ${t.arrival_soc} %</p></${small ? "button" : "section"}>`;
}
function vTrip(t) {
  put(`<h1>Unterwegs</h1><p class="sub">Akku ${t.soc_src === "Auto" ? "vom Auto, " + ago(t.soc_age) : t.soc_src === "Eingabe" ? "von dir, " + ago(t.soc_age) : "gerechnet"} · Verbrauch ${t.corr === 1 ? "wie geplant" : (t.corr > 1 ? "+" : "−") + Math.abs(Math.round((t.corr - 1) * 100)) + " %"}</p>${tripCard(t)}<div id="map"></div>
  <section class="card" style="margin-top:.75rem;padding:.35rem 1rem"><div class="row" style="padding:.4rem 0"><span class="tx">Akku jetzt<small>Stimmt nicht? Hier anpassen</small></span><div class="step"><button data-do="tsoc" data-arg="-1" aria-label="weniger">−</button><output id="tsoc">${Math.round(t.soc)} %</output><button data-do="tsoc" data-arg="1" aria-label="mehr">+</button></div></div></section>
  <div class="btns"><a class="btn main" style="text-decoration:none" href="${esc(t.gmaps)}" target="_blank" rel="noopener">${ic.nav}Google Maps</a><button class="btn" data-do="replan">Neu planen</button></div>${t.next && t.status !== "charge" ? `<button class="btn" style="margin-top:.6rem" data-do="tskip" data-arg="${esc(t.next.id)}">Andere Säule als ${esc(t.next.name)}</button>` : ""}
  <h2>Verlauf</h2><div class="list">${t.events.map((e) => `<div class="row"><span class="tx">${esc(e.text)}</span><span class="val">${clock(e.ts)}</span></div>`).join("")}</div><button class="btn red" style="margin-top:.75rem" data-do="tend">Fahrt beenden</button>`);
  drawMap(t.plan, t.pos); track();
}
function track() { if (S.watch != null || !navigator.geolocation) return; let last = 0; S.watch = navigator.geolocation.watchPosition((p) => { if (Date.now() - last < 12000) return; last = Date.now(); api("trip/position", "POST", { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, ts: p.timestamp }).then((t) => { if (S.state) S.state.trip = t; if (!t.active) { untrack(); render(); } }).catch(() => {}); }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 }); }
function untrack() { if (S.watch != null) { navigator.geolocation.clearWatch(S.watch); S.watch = null; } }

// ---------- Karte ----------
let lib; const decode = (t) => { const o = []; let i = 0, la = 0, lo = 0; while (i < t.length) for (const k of [0, 1]) { let b, s = 0, v = 0; do { b = t.charCodeAt(i++) - 63; v |= (b & 31) << s; s += 5; } while (b >= 32); const d = v & 1 ? ~(v >> 1) : v >> 1; if (k) { lo += d; o.push([lo / 1e5, la / 1e5]); } else la += d; } return o; };
async function drawMap(p, pos) {
  const el = $("#map"); if (!el) return; const dark = matchMedia("(prefers-color-scheme:dark)").matches, line = decode(p.line);
  try {
    if (!lib) { document.head.insertAdjacentHTML("beforeend", '<link rel="stylesheet" href="/ioniq/static/vendor/maplibre-gl.css">'); lib = await import("/ioniq/static/vendor/maplibre-gl.mjs"); }
    if (!el.isConnected) return; const b = line.reduce((a, c) => [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[0]), Math.max(a[3], c[1])], [180, 90, -180, -90]);
    const plain = { version: 8, sources: { land: { type: "geojson", data: "/ioniq/static/vendor/basemap.json" } }, layers: [{ id: "sea", type: "background", paint: { "background-color": dark ? "#0b1a26" : "#BFDDF2" } }, { id: "land", type: "fill", source: "land", paint: { "fill-color": dark ? "#1b1f23" : "#EEF1EA" } }, { id: "edge", type: "line", source: "land", paint: { "line-color": dark ? "#39424a" : "#B9C2B4", "line-width": 1 } }] };
    const style = await fetch(`https://tiles.openfreemap.org/styles/${dark ? "dark" : "liberty"}`, { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : plain)).catch(() => plain); if (!el.isConnected) return;
    const m = new lib.Map({ container: el, style, bounds: b, fitBoundsOptions: { padding: 34 }, attributionControl: { compact: true, customAttribution: "Route und Säulen © OpenStreetMap" }, cooperativeGestures: false, dragRotate: false });
    m.on("load", () => { m.addSource("r", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } } }); m.addLayer({ id: "r0", type: "line", source: "r", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": dark ? "#001a38" : "#fff", "line-width": 8 } }); m.addLayer({ id: "r1", type: "line", source: "r", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": dark ? "#409CFF" : "#007AFF", "line-width": 4.5 } }); });
    const pin = (c, at, txt = "") => { const e = document.createElement("div"); e.className = "pin " + c; e.textContent = txt; new lib.Marker({ element: e }).setLngLat(at).addTo(m); }; p.stops.forEach((s, i) => pin("stop", [s.lon, s.lat], i + 1)); pin("end", line.at(-1)); pin("car", pos ? [pos.lon, pos.lat] : line[0]);
  } catch { el.innerHTML = '<div class="load">Karte nicht verfügbar</div>'; }
}

// ---------- Laden ----------
function vLaden() {
  if (!S.charges) { put(`<h1>Laden</h1>${loading()}`); run(async () => { [S.charges, S.history] = await Promise.all([api("charges"), api("history?days=7")]); if (S.tab === "laden") vLaden(); }); return; }
  const { rows, stats } = S.charges, a = stats.all; let last = "";
  put(`<h1>Laden</h1><p class="sub">${a.n ? `${a.n} Ladungen, ${nf(a.kwh)} kWh, ${eur(a.euro)}` : "Jede Ladung landet hier von allein"}</p>
  <div class="wide" style="margin-top:1rem"><section class="card">${cap(ic.euro, "Kosten je Monat", "pink")}<div class="big">${eur(stats.month.euro)}</div><p class="note">diesen Monat${stats.month.ct ? `, im Schnitt ${nf(stats.month.ct)} ct je kWh` : ""}</p>${bars(stats.months)}</section><section class="card">${cap(ic.bolt, "Akku, 7 Tage", "green")}${socLine(S.history.points)}</section></div>
  <h2>Ladungen</h2>${rows.length ? `<div class="list">${rows.map((r) => { const dd = day(r.start), first = dd !== last; last = dd; return `<button class="row icon" data-do="charge" data-arg="${r.id}"><span class="ico" style="background:${r.place === "Zuhause" ? "var(--c3)" : "var(--c2)"}">${r.place === "Zuhause" ? ic.home : ic.bolt}</span><span class="tx">${esc(r.place || "Unterwegs")}<small>${first ? dd + ", " : ""}${clock(r.start)} · ${Math.round(r.soc0)} → ${Math.round(r.soc1)} %</small></span><span class="val"><b>${eur((r.kwh_in * r.ct) / 100)}</b>${nf(r.kwh_in, 1)} kWh</span></button>`; }).join("")}</div><p class="foot">Energie aus der Säule, geschätzt aus dem Akkustand. Antippen zum Ändern.</p>` : `<section class="card"><p class="note">Noch keine Ladung aufgezeichnet.</p></section>`}`);
}
function bars(m) { if (!m.length) return ""; const W = 320, H = 96, mx = Math.max(...m.map((x) => x.euro), 1), n = Math.max(m.length, 6), w = W / n; return `<svg class="chart" viewBox="0 0 ${W} ${H + 16}" role="img" aria-label="Ladekosten je Monat">${m.map((x, i) => { const h = Math.max(3, (x.euro / mx) * (H - 16)), k = i + n - m.length; return `<rect x="${k * w + 6}" y="${H - h}" width="${w - 12}" height="${h}" rx="5" fill="var(--c2)"/><text x="${k * w + w / 2}" y="${H - h - 4}" text-anchor="middle">${nf(x.euro)}</text><text x="${k * w + w / 2}" y="${H + 13}" text-anchor="middle">${new Date(x.key + "-15").toLocaleDateString("de-DE", { month: "short" })}</text>`; }).join("")}</svg>`; }
function socLine(p) { if (p.length < 2) return `<p class="note" style="margin-top:.6rem">Der Verlauf füllt sich mit den nächsten Werten vom Auto.</p>`; const W = 320, H = 120, L = 24, t1 = Date.now() / 1000, t0 = t1 - 7 * 86400, x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - 4), y = (v) => 6 + (1 - v / 100) * (H - 12); return `<svg class="chart" viewBox="0 0 ${W} ${H + 14}" role="img" aria-label="Akkustand der letzten sieben Tage">${[0, 50, 100].map((v) => `<line class="g" x1="${L}" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 4}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join("")}<polyline points="${p.map((a) => `${x(a[0]).toFixed(1)},${y(a[1]).toFixed(1)}`).join(" ")}" fill="none" stroke="var(--ok)" stroke-width="2.2" stroke-linejoin="round"/>${[6, 4, 2, 0].map((d) => `<text x="${x(t1 - d * 86400) - (d ? 0 : 4)}" y="${H + 12}" text-anchor="${d ? "middle" : "end"}">${new Date((t1 - d * 86400) * 1000).toLocaleDateString("de-DE", { weekday: "short" })}</text>`).join("")}</svg>`; }
function chargeSheet(id) { const r = S.charges.rows.find((x) => x.id === +id); sheet("Ladung", `<p class="note" style="margin:0 .25rem">${day(r.start)}, ${clock(r.start)} bis ${clock(r.end)} · ${Math.round(r.soc0)} → ${Math.round(r.soc1)} % · ${nf(r.kwh, 1)} kWh im Akku</p><label class="lbl" for="cp">Ort oder Betreiber</label><input class="inp" id="cp" value="${esc(r.place)}"><label class="lbl" for="ck">Energie aus der Säule in kWh</label><input class="inp" id="ck" inputmode="decimal" value="${nf(r.kwh_in, 1)}"><label class="lbl" for="cc">Preis in ct je kWh</label><input class="inp" id="cc" inputmode="decimal" value="${nf(r.ct, 1)}"><div class="btns"><button class="btn red" data-do="cdel" data-arg="${r.id}">Löschen</button><button class="btn main" data-do="csave" data-arg="${r.id}">Sichern</button></div>`); }
const num = (id) => { const v = parseFloat($(id).value.replace(/\./g, "").replace(",", ".")); return Number.isFinite(v) ? v : null; };

// ---------- Mehr ----------
function vMehr() {
  if (!S.settings) { put(`<h1>Mehr</h1>${loading()}`); run(async () => { S.settings = await api("settings"); if (S.tab === "mehr") vMehr(); }); return; }
  const s = S.settings.settings, ph = S.settings.phones.find((p) => p.id === s.notify.phone) || (S.settings.phones.length === 1 ? S.settings.phones[0] : null);
  const r = (icon, color, name, val, arg) => `<button class="row icon" data-do="set" data-arg="${arg}"><span class="ico" style="background:${color}">${icon}</span><span class="tx">${name}</span><span class="val">${val}</span><span class="go">${ic.go}</span></button>`;
  put(`<h1>Mehr</h1><h2>Planen</h2><div class="list">${r(ic.route, "#0A84FF", "Tempo und Reserve", `${s.plan.cruise_kmh} km/h`, "plan")}${r(ic.bolt, "#1E8E3E", "Betreiber", esc(s.plan.prefer.join(", ") || "alle"), "cpo")}${r(ic.leaf, "#00857E", "Verbrauch", s.consumption.mode === "auto" ? `lernt, ${nf(S.settings.learned[1])} km` : nf(s.consumption.manual_factor * 100) + " %", "use")}${r(ic.pin, "#C54F00", "Orte", s.places.length, "places")}</div>
  <h2>Auto</h2><div class="list">${r(ic.car, "#5856D6", "Fahrzeug", nf(s.car.usable_kwh, 1) + " kWh", "car")}${r(ic.doc, "#00857E", "Leasing", s.leasing.start ? nf(s.leasing.km_per_year) + " km/Jahr" : "eintragen", "leasing")}${r(ic.euro, "#E0204A", "Strompreise", s.tariffs.length, "tariffs")}</div>
  <h2>Mitteilungen und Dienste</h2><div class="list">${r(ic.bell, "#FF3B30", "Mitteilungen", esc(ph?.name || "Handy wählen"), "notify")}${r(ic.key, "#6E6E73", "TomTom", s.tomtom_key ? "aktiv" : "aus", "tomtom")}${r(ic.fuel, "#C54F00", "Tankpreise", !s.fuel_key ? "aus" : S.settings.fuel.error ? "Fehler" : `${S.settings.fuel.count} Tankstellen`, "fuel")}${r(ic.check, "#9A3FC8", "Dienste prüfen", "", "check")}</div>
  <p class="foot">Karte: OpenFreeMap, OpenMapTiles. Daten: OpenStreetMap, Open-Meteo${s.fuel_key ? ", Tankerkönig (CC BY 4.0)" : ""}. Version ${esc(S.state?.version || "")}</p>${embedded ? "" : `<button class="btn red" style="margin-top:1rem" data-do="logout">Abmelden</button>`}`);
}
const swi = (k, on, name, sub = "") => `<div class="row"><span class="tx">${name}${sub ? `<small>${sub}</small>` : ""}</span><button class="switch" role="switch" aria-checked="${on}" aria-label="${name}" data-do="sw" data-arg="${k}"></button></div>`;
const inp = (id, name, v, mode = "decimal") => `<label class="lbl" for="${id}">${name}</label><input class="inp" id="${id}" ${mode === "date" ? 'type="date"' : `inputmode="${mode}"`} value="${esc(v)}">`;
const saveBtn = (k) => `<button class="btn main" style="margin-top:1rem" data-do="save" data-arg="${k}">Sichern</button>`;
function setSheet(k) {
  const s = S.settings.settings, p = s.plan;
  const F = {
    plan: () => ["Tempo und Reserve", inp("f1", "Reisetempo auf der Autobahn in km/h", p.cruise_kmh, "numeric") + inp("f2", "Reserve am Ziel in %", p.arrival_soc, "numeric") + inp("f3", "Reserve am Ladestopp in %", p.min_stop_soc, "numeric") + inp("f4", "Höchstens laden bis %", p.max_charge_soc, "numeric") + inp("f5", "Anhalten und Anstecken in min", p.overhead_min, "numeric") + `<span class="lbl">Was zählt mehr?</span><div class="seg" id="strat">${[["fast", "Zeit"], ["balanced", "Beides"], ["cheap", "Preis"]].map(([v, n]) => `<button data-do="seg" data-arg="${v}" aria-pressed="${p.strategy === v}">${n}</button>`).join("")}</div><div class="list" style="margin-top:.9rem">${swi("plan.precondition", p.precondition, "Akku wird vorgeheizt", "Von Hand im Auto starten, sonst lädt er im Winter langsamer")}</div>` + saveBtn("plan")],
    cpo: () => ["Betreiber", inp("f1", "Bevorzugt, mit Komma getrennt", p.prefer.join(", "), "text") + inp("f2", "Nie vorschlagen", p.avoid.join(", "), "text") + inp("f3", "Mindestleistung in kW", p.min_power_kw, "numeric") + saveBtn("cpo")],
    use: () => ["Verbrauch", `<section class="card"><div class="big">${nf(S.settings.learned[0] * 100)}<small>% vom Modell</small></div><p class="note">Gelernt aus ${nf(S.settings.learned[1])} km. 100 % entspricht dem Modell für den Ioniq 3, ${nf(S.state?.consumption.mixed, 1)} kWh/100 km im Alltag beim heutigen Wetter.</p></section><div class="list" style="margin-top:.75rem">${swi("consumption.auto", s.consumption.mode === "auto", "Aus Fahrten lernen")}</div>` + inp("f1", "Eigener Wert in % vom Modell", nf(s.consumption.manual_factor * 100), "numeric") + saveBtn("use")],
    places: () => ["Orte", `<div class="list">${s.places.map((x, i) => `<div class="row"><span class="tx">${esc(x.name)}<small>${esc(x.sub)}</small></span><button class="x" data-do="pdel" data-arg="${i}" aria-label="Löschen">${ic.x}</button></div>`).join("") || '<div class="row"><span class="tx">Noch keine</span></div>'}</div>${S.to && !S.to.me ? `<button class="btn" style="margin-top:.75rem" data-do="padd">„${esc(S.to.name)}“ merken</button>` : '<p class="foot">Ein Ziel unter Route wählen, dann lässt es sich hier merken.</p>'}`],
    car: () => ["Fahrzeug", inp("f0", "Name", s.car.name, "text") + inp("f1", "Nutzbarer Akku in kWh", nf(s.car.usable_kwh, 1)) + inp("f2", "Gewicht mit Fahrer in kg", s.car.mass_kg, "numeric") + `<div class="list" style="margin-top:.9rem">${swi("car.heat_pump", s.car.heat_pump, "Wärmepumpe")}</div>${S.settings.cars.length > 1 ? `<h2>Datenquelle</h2><div class="list">${S.settings.cars.map((c) => `<button class="row" data-do="dev" data-arg="${esc(c.id)}"><span class="tx">${esc(c.name)}<small>${c.source === "pleos" ? "Hyundai-Schnittstelle" : "Bluelink"}</small></span>${s.car.device === c.id ? `<span class="go" style="width:1.2rem;color:var(--on);opacity:1">${ic.check}</span>` : ""}</button>`).join("")}</div>` : ""}` + saveBtn("car")],
    leasing: () => { const l = s.leasing; return ["Leasing", inp("f1", "Beginn", l.start, "date") + inp("f2", "Laufzeit in Monaten", l.months, "numeric") + inp("f3", "Kilometer im Jahr", l.km_per_year, "numeric") + inp("f4", "Kilometerstand bei Übergabe", l.start_km, "numeric") + inp("f5", "Mehrkilometer in ct", nf(l.over_ct, 2)) + inp("f6", "Minderkilometer in ct", nf(l.under_ct, 2)) + inp("f7", "Toleranz in km", l.tolerance_km, "numeric") + saveBtn("leasing")]; },
    tariffs: () => ["Strompreise", `<div class="list">${s.tariffs.map((t, i) => `<button class="row" data-do="tar" data-arg="${i}"><span class="tx">${esc(t.match)}<small>${esc(t.label)}${t.from ? `, ab ${new Date(t.from).toLocaleDateString("de-DE")}` : ""}${t.to ? `, bis ${new Date(t.to).toLocaleDateString("de-DE")}` : ""}</small></span><span class="val">${nf(t.ct)} ct</span><span class="go">${ic.go}</span></button>`).join("")}</div>` + inp("f1", "Alle anderen in ct je kWh", nf(s.tariff_default_ct)) + `<div class="btns"><button class="btn" data-do="tar" data-arg="-1">Neuer Preis</button><button class="btn main" data-do="save" data-arg="tariffs">Sichern</button></div>`],
    notify: () => { const n = s.notify; return ["Mitteilungen", `<div class="list">${S.settings.phones.map((x) => `<button class="row" data-do="phone" data-arg="${esc(x.id)}"><span class="tx">${esc(x.name)}<small>${x.tracker ? "Standort da" : "Standort fehlt"}${x.auto ? ", Akku über Android Auto" : ""}</small></span>${n.phone === x.id || S.settings.phones.length === 1 ? `<span class="go" style="width:1.2rem;color:var(--on);opacity:1">${ic.check}</span>` : ""}</button>`).join("") || '<div class="row"><span class="tx">Kein Handy mit Home-Assistant-App</span></div>'}</div><div class="list" style="margin-top:.75rem">${swi("notify.charged", n.charged, "Laden fertig")}${swi("notify.reroute", n.reroute, "Neue Route während der Fahrt")}${swi("notify.precondition", n.precondition, "Ans Vorheizen erinnern")}${swi("notify.car_ui", n.car_ui, "Auch in Android Auto")}${swi("notify.high_accuracy", n.high_accuracy, "Genauer Standort während der Fahrt")}${swi("notify.auto_navigate", n.auto_navigate, "Neue Route selbst öffnen", "Startet Google Maps, sobald neu geplant wurde")}</div>` + inp("f1", "Warnen unter % Akku", n.low_soc, "numeric") + `<div class="btns"><button class="btn" data-do="push">Test senden</button><button class="btn main" data-do="save" data-arg="notify">Sichern</button></div>`]; },
    fuel: () => { const f = S.settings.fuel; return ["Tankpreise", `<p class="note" style="margin:0 .25rem">${s.fuel_key ? (f.error ? esc(f.error) : `${f.count} Tankstellen im Umkreis ${f.near === "phone" ? "um dein Handy" : "um dein Zuhause"}, Stand ${clock(f.ts)} Uhr.`) : "Preise aller Tankstellen im Umkreis für Karte und Liste auf dem Dashboard. Den kostenlosen Schlüssel gibt es bei onboarding.tankerkoenig.de, er kommt per E-Mail."}</p>` + inp("f1", "Schlüssel", s.fuel_key, "text") + inp("f2", "Umkreis in km, höchstens 25", s.fuel.radius_km, "numeric") + `<div class="list" style="margin-top:.9rem">${swi("fuel.follow", s.fuel.follow, "Unterwegs ums Handy suchen", "Ab 15 km von zu Hause")}</div>` + saveBtn("fuel")]; },
    tomtom: () => ["TomTom", `<p class="note" style="margin:0 .25rem">Mit einem kostenlosen Schlüssel von developer.tomtom.com rechnet der Planer mit Verkehr und kennt mehr Säulen. Ohne Schlüssel läuft alles über OpenStreetMap.</p>` + inp("f1", "Schlüssel", s.tomtom_key === "gesetzt" ? "gesetzt" : "", "text") + saveBtn("tomtom")],
  };
  if (k === "check") { sheet("Dienste prüfen", loading("Einen Moment")); run(async () => { const r = await api("test/services", "POST", {}); if (!$("#sheet").hidden) sheet("Dienste prüfen", `<div class="list">${r.checks.map((c) => `<div class="row"><span class="tx">${esc(c.name)}<small>${esc(c.text)}</small></span><span class="pill ${c.ok ? "ok" : "full"}">${c.ok ? "geht" : "fehlt"}</span></div>`).join("")}</div>`); }); return; }
  sheet(...F[k]()); S.sheet = k;
}
const list = (id) => $(id).value.split(",").map((x) => x.trim()).filter(Boolean);
const SAVE = { plan: () => ({ plan: { cruise_kmh: num("#f1"), arrival_soc: num("#f2"), min_stop_soc: num("#f3"), max_charge_soc: num("#f4"), overhead_min: num("#f5"), strategy: $("#strat [aria-pressed=true]").dataset.arg } }), cpo: () => ({ plan: { prefer: list("#f1"), avoid: list("#f2"), min_power_kw: num("#f3") } }), use: () => ({ consumption: { manual_factor: num("#f1") / 100 } }), car: () => ({ car: { name: $("#f0").value.trim() || "Ioniq 3", usable_kwh: num("#f1"), mass_kg: num("#f2") } }), leasing: () => ({ leasing: { start: $("#f1").value, months: num("#f2"), km_per_year: num("#f3"), start_km: num("#f4"), over_ct: num("#f5"), under_ct: num("#f6"), tolerance_km: num("#f7") } }), tariffs: () => ({ tariff_default_ct: num("#f1") }), notify: () => ({ notify: { low_soc: num("#f1") } }), tomtom: () => ({ tomtom_key: $("#f1").value.trim() }), fuel: () => ({ fuel_key: $("#f1").value.trim(), fuel: { radius_km: num("#f2") } }) };
async function save(patch, msg = "Gesichert") { S.settings = await api("settings", "PUT", patch); S.reserve = S.settings.settings.plan.arrival_soc; S.places = null; await load(); if (msg) toast(msg); }
function tarSheet(i) { const t = S.settings.settings.tariffs[i] || { match: "", label: "", ct: 59 }; sheet(i < 0 ? "Neuer Preis" : "Preis", inp("g1", "Betreiber, wie er an der Säule steht", t.match, "text") + inp("g2", "Preis in ct je kWh", nf(t.ct, 1)) + inp("g3", "Tarif", t.label, "text") + `<div class="btns">${i < 0 ? "" : `<button class="btn red" data-do="tdel" data-arg="${i}">Löschen</button>`}<button class="btn main" data-do="tsave" data-arg="${i}">Sichern</button></div>`); }

// ---------- Bedienung ----------
const loading = (t = "") => `<div class="load"><div class="spin"></div>${t}</div>`;
const ACT = {
  close: closeSheet, home: () => { const w = host(); if (!w) return; const h = w.document.querySelector("home-assistant").hass; w.history.pushState(null, "", "/" + (h?.userData?.default_panel || h?.systemData?.default_panel || "home")); w.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } })); }, login, lease: leaseSheet, pick: (a) => pickSheet(a), dest: (a) => { S.which = "to"; setPlace(placeList()[a]); }, place: (a) => setPlace(placeList()[a]), hit: (a) => setPlace(S.hits[a]), me: () => { S.from = { me: true, name: "Mein Standort" }; S.plan = null; closeSheet(); vRoute(); },
  step: (a) => { const [k, n] = a.split(","); S[k] = Math.max(k === "soc" ? 5 : 5, Math.min(k === "soc" ? 100 : 60, S[k] + +n)); if (k === "soc") S.socSet = true; S.plan = null; vRoute(); }, plan: (_, b) => run(plan, b), stop: (i) => stopSheet(+i),
  without: (id) => { S.exclude.push(id); S.pin = S.pin.filter((x) => x !== id); closeSheet(); run(plan); }, pin: (id) => { S.pin = [id]; S.exclude = S.exclude.filter((x) => x !== id); closeSheet(); run(plan); },
  start: (_, b) => run(async () => { const url = S.plan.gmaps; S.state.trip = await api("trip/start", "POST", { plan_id: S.plan.id }); S.plan = null; vRoute(); scrollTo(0, 0); window.open(url, "_blank", "noopener"); }, b),
  tend: () => run(async () => { S.state.trip = await api("trip/stop", "POST", {}); untrack(); render(); }), replan: (_, b) => run(async () => { S.state.trip = await api("trip/replan", "POST", {}); toast("Neu geplant"); render(); }, b), tskip: (id, b) => run(async () => { S.state.trip = await api("trip/replan", "POST", { exclude: [id] }); toast("Neue Säule gewählt"); render(); }, b),
  tsoc: (n) => { const o = $("#tsoc"), v = Math.max(1, Math.min(100, parseInt(o.textContent) + +n)); o.textContent = v + " %"; clearTimeout(S.tt); S.tt = setTimeout(() => run(async () => { S.state.trip = await api("trip/soc", "POST", { soc: v }); render(); toast("Akkustand übernommen"); }), 1200); },
  charge: (id) => chargeSheet(id), csave: (id, b) => run(async () => { S.charges = await api("charges/" + id, "PATCH", { place: $("#cp").value.trim(), kwh_in: num("#ck"), ct: num("#cc") }); closeSheet(); vLaden(); load(); }, b), cdel: (id, b) => run(async () => { S.charges = await api("charges/" + id, "PATCH", { delete: true }); closeSheet(); vLaden(); load(); toast("Gelöscht"); }, b),
  set: (k) => run(async () => { S.settings ??= await api("settings"); setSheet(k); }), save: (k, b) => run(async () => { await save(SAVE[k](), k === "fuel" ? "" : undefined); if (k === "fuel" && S.settings.settings.fuel_key) { const f = S.settings.fuel; toast(f.error || `${f.count} Tankstellen gefunden`); if (f.error) return setSheet("fuel"); } closeSheet(); render(); }, b), seg: (_, b) => b.parentElement.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b)),
  sw: (k, b) => run(async () => { const on = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", on); const [g, n] = k.split("."); await save(k === "consumption.auto" ? { consumption: { mode: on ? "auto" : "manual" } } : { [g]: { [n]: on } }, ""); }), dev: (id) => run(async () => { await save({ car: { device: id } }); setSheet("car"); }), phone: (id) => run(async () => { await save({ notify: { phone: id } }, ""); setSheet("notify"); }), push: (_, b) => run(async () => { await api("test/push", "POST", {}); toast("Gesendet"); }, b),
  pdel: (i) => run(async () => { const p = S.settings.settings.places.filter((_, k) => k !== +i); await save({ places: p }, ""); setSheet("places"); }), padd: () => run(async () => { await save({ places: [...S.settings.settings.places, { name: S.to.name, sub: S.to.sub || "", lat: S.to.lat, lon: S.to.lon }] }); setSheet("places"); }),
  tar: (i) => tarSheet(+i), tsave: (i, b) => run(async () => { const t = [...S.settings.settings.tariffs], n = { ...(t[i] || {}), match: $("#g1").value.trim(), ct: num("#g2"), label: $("#g3").value.trim() }; if (+i < 0) t.unshift(n); else t[i] = n; await save({ tariffs: t }); setSheet("tariffs"); }, b), tdel: (i) => run(async () => { await save({ tariffs: S.settings.settings.tariffs.filter((_, k) => k !== +i) }, "Gelöscht"); setSheet("tariffs"); }),
  logout: () => { const t = store.get("ioniq_auth"); if (t) fetch("/auth/revoke", { method: "POST", body: new URLSearchParams({ token: t.refresh }) }).catch(() => {}); store.set("ioniq_auth", null); welcome(); },
};
document.addEventListener("click", (e) => { const b = e.target.closest("[data-do],[data-tab]"); if (!b) return; if (b.dataset.tab) { closeSheet(); show(b.dataset.tab); } else ACT[b.dataset.do]?.(b.dataset.arg, b); });
async function load() {
  try { S.state = await api("state"); S.offline = false; store.set("ioniq_last", S.state); }
  catch (e) { const old = S.state || store.get("ioniq_last"); if (e instanceof Login || !old) throw e; const m = Math.round((Date.now() / 1000 - old.now) / 60); S.state = { ...old, now: old.now, trip: old.trip }; S.offline = m; }
}
async function tick() { if (document.hidden || document.body.dataset.out) return; try { await load(); if ($("#sheet").hidden && (S.tab === "auto" || (S.tab === "route" && S.state.trip.active))) { const y = scrollY; if (S.tab === "route") { if (!$(".live")) render(); else { const t = document.createElement("div"); t.innerHTML = tripCard(S.state.trip); $(".live").replaceWith(t.firstElementChild); } } else render(); scrollTo(0, y); } } catch (e) { if (e instanceof Login) welcome(); } }
setInterval(tick, 30000); document.addEventListener("visibilitychange", tick);
(async () => {
  if (!embedded && "serviceWorker" in navigator) navigator.serviceWorker.register("/ioniq/sw.js", { scope: "/ioniq/" }).catch(() => {});
  const q = new URLSearchParams(location.search);
  if (q.get("code")) { const ok = q.get("state") === sessionStorage.getItem("ioniq_state"); history.replaceState(null, "", "/ioniq/"); try { if (ok) await grant({ grant_type: "authorization_code", code: q.get("code") }); } catch { /* unten folgt die Anmeldung */ } }
  const at = location.hash || host()?.location.hash || "", [tab, leaf] = at.slice(1).split("/"); S.tab = TABS.some((t) => t[0] === tab) ? tab : "auto"; put(loading()); // etwa /ioniq-app#mehr/fuel
  await run(async () => { await load(); show(S.state.trip.active && !at ? "route" : S.tab); if (S.tab === "mehr" && /^(fuel|tomtom|notify)$/.test(leaf)) ACT.set(leaf); });
  if (!S.state && !document.body.dataset.out) { put(`<div class="load" style="min-height:60dvh">Keine Verbindung<button class="btn" style="max-width:14rem">Nochmal versuchen</button></div>`); $("#view button").onclick = () => location.reload(); }
})();
