// Verbindet das Trainingsdashboard mit Home Assistant: Anmeldung, Abfragen und Links. Danach startet erst die Seite selbst.
(function () {
  "use strict";
  var me = document.currentScript, VERSION = new URL(me.src).searchParams.get("v") || "";
  function host() { try { return window.parent !== window && window.parent.document.querySelector("home-assistant") ? window.parent : null; } catch (e) { return null; } }
  function stored(key) { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { return null; } }

  // Im Rahmen von Home Assistant gilt dessen Anmeldung, sonst die der Ioniq App im selben Browser
  function token(force) {
    var p = host(), hass = p && p.document.querySelector("home-assistant").hass;
    if (hass && hass.auth) {
      return (force || hass.auth.expired ? hass.auth.refreshAccessToken() : Promise.resolve()).then(function () { return hass.auth.accessToken; });
    }
    var own = stored("ioniq_auth");
    if (own && own.access && own.until > Date.now() && !force) return Promise.resolve(own.access);
    return Promise.reject({ code: "needs_login", message: "Öffne „Training“ über die Seitenleiste von Home Assistant." });
  }
  function ask(method, path, body, again) {
    return token(again).then(function (t) {
      return fetch("/api/ioniq_app/training" + path, { method: method, headers: Object.assign({ Authorization: "Bearer " + t }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined })
        .catch(function () { throw { code: "server_unavailable", message: "Keine Verbindung zu Home Assistant" }; });
    }).then(function (r) {
      if (r.status === 401 && !again) return ask(method, path, body, true);
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.ok) return d;
        throw { code: r.status === 403 ? "blocked_by_policy" : r.status === 400 ? "bad_input" : "server_unavailable", message: d.message || "Home Assistant antwortet mit Fehler " + r.status };
      });
    });
  }

  // Dieselbe Schnittstelle, die die Seite in claude.ai vorfindet
  var stale = {};
  function callTool(server, tool, input, opts) {
    var refresh = !!(opts && opts.cache && opts.cache.refresh) || !!stale[tool];
    delete stale[tool];
    return ask("POST", "/" + tool, { input: input || {}, refresh: refresh }).then(function (d) {
      if (d.error) throw d.error;
      return { payload: d.payload, cache: { storedAt: Date.now() } };
    });
  }
  var mcp = {
    callTool: callTool,
    watchTool: function (server, tool, input, cb, opts) {
      var on = true, timer = null;
      function go() {
        callTool(server, tool, input).then(function (res) { if (on) cb({ type: "result", result: res }); }, function (err) { if (on) cb({ type: "error", error: err }); }).then(function () {
          if (on && opts && opts.refetchInterval) timer = setTimeout(go, opts.refetchInterval);
        });
      }
      go();
      return function () { on = false; clearTimeout(timer); };
    },
    invalidate: function (server, tool) { stale[tool] = true; return Promise.resolve(); }
  };
  window.claude = { use: function (cap) { return Promise.resolve(cap === "mcp" ? mcp : null); } };
  window.TRAINING = { save: function (s) { return ask("PUT", "", s); }, settings: null };

  // Die Home-Assistant-App öffnet Links aus einem eingebetteten Rahmen nicht, deshalb klickt sie die äußere Seite an
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[target="_blank"]'), p = host();
    if (!a || !p) return;
    e.preventDefault();
    var b = p.document.createElement("a");
    b.href = a.href; b.target = "_blank"; b.rel = "noopener";
    p.document.body.appendChild(b); b.click(); b.remove();
  });

  function start() {
    var s = document.createElement("script");
    s.src = "/ioniq/static/training.js?v=" + VERSION;
    document.body.appendChild(s);
  }
  function fail(err) {
    var t = document.getElementById("pageMsgText"), m = document.getElementById("pageMsg");
    if (m) m.className = "msg";
    if (t) t.textContent = err && err.message ? err.message : "Das Dashboard konnte nicht starten.";
    var s = document.getElementById("syncText");
    if (s) s.textContent = "Offline";
  }
  function boot(tries) {
    ask("GET", "").then(function (s) {
      // Offene Seiten behalten in der App tagelang alten Code. Passt die Fassung nicht, einmal neu laden
      var flag = "training-neu-" + s.version, been = false;
      try { been = sessionStorage.getItem(flag); sessionStorage.setItem(flag, "1"); } catch (e) { been = true; }
      if (s.version !== VERSION && !been) { location.reload(); return; }
      window.TRAINING.settings = s;
      start();
    }, function (err) {
      if (tries > 0 && err && err.code === "server_unavailable") { setTimeout(function () { boot(tries - 1); }, 3000); return; }   // Home Assistant startet gerade
      fail(err);
    });
  }
  document.addEventListener("touchstart", function () {}, { passive: true });
  boot(10);
})();
