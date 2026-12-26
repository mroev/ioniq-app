// Erzeugt aus dem Trainingsdashboard, siehe README. Rechnet und zeichnet, die Daten holt training-bridge.js
// ---------- Rechenkern (ohne DOM, auch per Node testbar) ----------
var Calc = (function () {
  "use strict";

  // Dauern für die Leistungskurve in Sekunden
  var DUR = [5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 5400, 7200];
  var TRACE = 15;            // Auflösung des gespeicherten Fahrtverlaufs in Sekunden

  function num(v) { v = +v; return isFinite(v) ? v : 0; }

  // Streams auf ein 1-Sekunden-Raster bringen. Lücken bis 5 s werden mit dem letzten Wert gefüllt,
  // längere Lücken gelten als Pause und fehlen im Raster (zählen also nicht als Fahrzeit).
  function grid(s) {
    var t = s.t, n0 = t.length, i, k;
    var P = s.w ? [] : null, H = s.h ? [] : null, C = s.c ? [] : null;
    var prev = null, lp = 0, lh = 0, lc = 0;
    for (i = 0; i < n0; i++) {
      var ti = Math.round(num(t[i]));
      var p = P ? Math.min(3000, Math.max(0, num(s.w[i]))) : 0;
      var hv = H ? num(s.h[i]) : 0;
      if (hv < 30 || hv > 240) hv = 0;
      var cv = C ? Math.min(250, Math.max(0, num(s.c[i]))) : 0;
      if (prev !== null) {
        var gap = ti - prev;
        if (gap <= 0) continue;
        if (gap > 1 && gap <= 5) {
          for (k = 1; k < gap; k++) {
            if (P) P.push(lp);
            if (H) H.push(lh);
            if (C) C.push(lc);
          }
        }
      }
      if (P) P.push(p);
      if (H) H.push(hv);
      if (C) C.push(cv);
      lp = p; lh = hv; lc = cv; prev = ti;
    }
    var n = P ? P.length : (H ? H.length : 0);
    return { P: P, H: H, C: C, n: n };
  }

  function sum(a, from, to) {
    var s = 0;
    for (var i = from; i < to; i++) s += a[i];
    return s;
  }

  // bester Durchschnitt über ein Fenster von win Sekunden
  function bestWindow(arr, win) {
    if (!arr || arr.length < win) return null;
    var s = 0, bestSum = -1, bestEnd = -1;
    for (var i = 0; i < arr.length; i++) {
      s += arr[i];
      if (i >= win) s -= arr[i - win];
      if (i >= win - 1 && s > bestSum) { bestSum = s; bestEnd = i; }
    }
    return { avg: bestSum / win, end: bestEnd };
  }

  // Normalized Power: gleitender 30-s-Schnitt, vierte Potenz, Mittelwert, vierte Wurzel
  function normPower(P, from, to) {
    from = from || 0;
    to = to == null ? P.length : to;
    var n = to - from;
    if (n <= 0) return null;
    if (n < 30) return sum(P, from, to) / n;
    var s30 = 0, acc = 0, cnt = 0;
    for (var i = from; i < to; i++) {
      s30 += P[i];
      if (i - from >= 30) s30 -= P[i - 30];
      if (i - from >= 29) { var r = s30 / 30; acc += r * r * r * r; cnt++; }
    }
    return Math.pow(acc / cnt, 0.25);
  }

  function hrAvg(H, from, to) {
    var s = 0, n = 0;
    for (var i = from; i < to; i++) if (H[i] > 0) { s += H[i]; n++; }
    return n ? { avg: s / n, n: n } : null;
  }

  function histo(a, keepZero) {
    var o = {};
    for (var i = 0; i < a.length; i++) {
      var v = Math.round(a[i]);
      if (v <= 0) { if (!keepZero) continue; v = 0; }
      o[v] = (o[v] || 0) + 1;
    }
    return o;
  }

  function trace(g) {
    var n = g.n, b = TRACE;
    var out = { s: b, p: g.P ? [] : null, h: g.H ? [] : null, c: g.C ? [] : null };
    for (var i = 0; i < n; i += b) {
      var j = Math.min(n, i + b), k;
      if (g.P) out.p.push(Math.round(sum(g.P, i, j) / (j - i)));
      if (g.H) { var hh = hrAvg(g.H, i, j); out.h.push(hh ? Math.round(hh.avg) : 0); }
      if (g.C) {
        var cs = 0, cn = 0;
        for (k = i; k < j; k++) if (g.C[k] > 0) { cs += g.C[k]; cn++; }
        out.c.push(cn ? Math.round(cs / cn) : 0);
      }
    }
    return out;
  }

  // Kennzahlen für die VO2max-Schätzung (unverändert aus der VO2max-Karte vom 17.10.2026)
  function rideStats(series) {
    var P = series.P, H = series.H, end = series.end, i;
    var peak = 0;
    for (i = 0; i < H.length; i++) if (H[i] > peak && H[i] <= 230) peak = H[i];
    var b1 = bestWindow(P, 60), b5 = bestWindow(P, 300);
    var hrAfter1 = 0;
    if (b1) {
      for (i = Math.max(0, b1.end - 10); i <= Math.min(H.length - 1, b1.end + 30); i++) {
        if (H[i] > hrAfter1 && H[i] <= 230) hrAfter1 = H[i];
      }
    }
    var from = 300, to = Math.min(end - 60, 900);
    var st = { kind: "stats", end: end, peak: peak, p1: b1 ? b1.avg : null, p5: b5 ? b5.avg : null,
      hrAfter1: hrAfter1, from: from, to: to, pm: null, hm: null, cv: null };
    if (to - from >= 360) {
      var sp = 0, sp2 = 0, n = 0, sh = 0, nh = 0;
      for (i = from; i <= to; i++) {
        sp += P[i]; sp2 += P[i] * P[i]; n++;
        if (H[i] > 40 && H[i] <= 230) { sh += H[i]; nh++; }
      }
      if (n && nh >= 0.8 * n) {
        st.pm = sp / n;
        st.hm = sh / nh;
        st.cv = st.pm > 0 ? Math.sqrt(Math.max(0, sp2 / n - st.pm * st.pm)) / st.pm : null;
      }
    }
    return st;
  }

  // Alle Kennzahlen einer Fahrt, die nicht von FTP oder Zonen abhängen.
  // FTP- und zonenabhängige Werte (IF, TSS, Zeit in Zonen) entstehen erst beim Anzeigen.
  function analyze(s) {
    var g = grid(s), n = g.n, P = g.P, H = g.H, i;
    var m = { n: n };
    if (!n) return m;
    if (P) {
      var tot = sum(P, 0, n), pmax = 0;
      for (i = 0; i < n; i++) if (P[i] > pmax) pmax = P[i];
      m.ap = tot / n;
      m.kj = tot / 1000;
      m.np = normPower(P, 0, n);
      m.vi = m.ap > 0 ? m.np / m.ap : null;
      m.pmax = pmax;
      m.mmp = DUR.map(function (d) { var b = d <= n ? bestWindow(P, d) : null; return b ? Math.round(b.avg) : null; });
      m.ph = histo(P, true);
    }
    if (H) {
      var ha = hrAvg(H, 0, n);
      if (ha && ha.n >= 60) {
        var hmax = 0;
        for (i = 0; i < n; i++) if (H[i] > hmax) hmax = H[i];
        m.hr = ha.avg;
        m.hrN = ha.n;
        m.hrMax = hmax;
        m.hh = histo(H, false);
      }
    }
    if (P && m.hr) {
      // Effizienz (EF) ohne die ersten 5 Minuten, weil der Puls der Leistung hinterherläuft
      if (n >= 1200) {
        var f = 300, hS = hrAvg(H, f, n);
        if (hS && hS.n >= 0.8 * (n - f)) {
          m.sNp = normPower(P, f, n);
          m.sAp = sum(P, f, n) / (n - f);
          m.sHr = hS.avg;
          m.ef = m.sNp / hS.avg;
        }
      }
      // Drift (Pw:HR): ab Minute 10 in zwei Hälften teilen, Watt pro Herzschlag vergleichen
      if (n >= 2400) {
        var f2 = 600, mid = f2 + Math.floor((n - f2) / 2);
        var a1 = sum(P, f2, mid) / (mid - f2), a2 = sum(P, mid, n) / (n - mid);
        var h1 = hrAvg(H, f2, mid), h2 = hrAvg(H, mid, n);
        if (h1 && h2 && a1 > 0 && h1.n >= 0.8 * (mid - f2) && h2.n >= 0.8 * (n - mid)) {
          var e1 = a1 / h1.avg, e2 = a2 / h2.avg;
          m.drift = (e1 - e2) / e1 * 100;
        }
      }
      m.vo2 = rideStats({ P: P, H: H, end: n - 1 });
    }
    if (g.C) {
      var cs = 0, cn = 0;
      for (i = 0; i < n; i++) if (g.C[i] > 0 && (!P || P[i] > 0)) { cs += g.C[i]; cn++; }
      if (cn >= 60) m.cad = cs / cn;
    }
    m.tr = trace(g);
    return m;
  }

  // Lauf auswerten: Strecke und Puls auf ein Raster aus Sekunden in Bewegung bringen, daraus Kilometer-Zeiten,
  // Pace-Verlauf und Puls-Histogramm. Lücken ohne Bewegung (unter 0,5 m/s) gelten als Pause.
  function analyzeRun(s) {
    var t = s.t, D = s.d, H = s.h, C = s.c, i, k;
    var X = [], P = [], K = [], pos = 0;            // Strecke am Ende jeder Sekunde, Puls, Schritte
    for (i = 1; i < t.length; i++) {
      var dt = Math.round(num(t[i]) - num(t[i - 1]));
      if (dt <= 0) continue;
      var dd = D ? Math.max(0, num(D[i]) - num(D[i - 1])) : 0;
      if (dt > 60 || (dt > (D ? 5 : 15) && !(D && dd / dt >= 0.5))) { pos += dd; continue; }
      var hv = H ? num(H[i]) : 0, cv = C ? num(C[i]) : 0;
      if (hv < 30 || hv > 240) hv = 0;
      for (k = 1; k <= dt; k++) { X.push(pos + dd * k / dt); P.push(hv); K.push(cv); }
      pos += dd;
    }
    var n = X.length, m = { n: n };
    if (!n) return m;
    if (H) {
      var ha = hrAvg(P, 0, n);
      if (ha && ha.n >= 60) {
        m.hr = ha.avg;
        m.hrMax = P.reduce(function (a, b) { return Math.max(a, b); }, 0);
        m.hh = histo(P, false);
      }
    }
    var ca = C ? hrAvg(K, 0, n) : null;
    if (ca && ca.n >= 60) m.cad = ca.avg;
    var hasD = !!D && pos > 100;
    if (hasD) {
      m.dist = pos;
      if (m.hr) m.mpb = pos / (m.hr * n / 60);      // Meter pro Herzschlag
      // Zeit je Kilometer, der Rest ab 100 m als eigener Abschnitt
      m.sp = [];
      var from = 0, mark = 1000, t0 = 0;
      for (i = 0; i < n; i++) {
        while (X[i] >= mark) {
          var x0 = i ? X[i - 1] : 0, at = i + (X[i] > x0 ? (mark - x0) / (X[i] - x0) : 1);
          var h1 = hrAvg(P, from, i + 1);
          m.sp.push({ m: 1000, s: at - t0, h: h1 ? Math.round(h1.avg) : null });
          t0 = at; from = i + 1; mark += 1000;
        }
      }
      var rest = X[n - 1] - (mark - 1000), h2 = hrAvg(P, from, n);
      if (rest >= 100) m.sp.push({ m: Math.round(rest), s: n - t0, h: h2 ? Math.round(h2.avg) : null });
    }
    // Gleichmäßiger Teil für die VO2max: ab Minute 4, höchstens 20 Minuten, dazu der Anteil im Gehtempo (unter 1,9 m/s über 20 s)
    var va = 240, vb = Math.min(n, va + 1200);
    if (hasD && m.hr && vb - va >= 300) {
      var vh = hrAvg(P, va, vb), slow = 0;
      for (i = va + 20; i < vb; i++) if (X[i] - X[i - 20] < 38) slow++;
      if (vh && vh.n >= 0.8 * (vb - va)) m.vo = { a: va, b: vb, v: (X[vb - 1] - X[va - 1]) / (vb - va) * 60, h: vh.avg, w: slow / (vb - va - 20) };
    }
    // Verlauf in 15-s-Schritten, Pace (s pro km) über 45 s geglättet, 0 = steht
    var tr = { s: TRACE, v: hasD ? [] : null, h: m.hr ? [] : null };
    for (i = 0; i < n; i += TRACE) {
      var e = Math.min(n, i + TRACE);
      if (hasD) {
        var a = Math.max(0, i - TRACE), b = Math.min(n - 1, e + TRACE - 1), v = b > a ? (X[b] - X[a]) / (b - a) : 0;
        tr.v.push(v >= 0.7 ? Math.round(1000 / v) : 0);
      }
      if (m.hr) { var hh = hrAvg(P, i, e); tr.h.push(hh ? Math.round(hh.avg) : 0); }
    }
    m.tr = hasD || m.hr ? tr : null;
    return m;
  }

  // Sekunden je Zone aus einem Histogramm; bounds sind die Obergrenzen der Zonen 1 bis k-1 (inklusive)
  function zoneTime(hist, bounds) {
    var z = [];
    for (var j = 0; j <= bounds.length; j++) z.push(0);
    for (var key in hist) {
      if (!Object.prototype.hasOwnProperty.call(hist, key)) continue;
      var v = +key, i = 0;
      while (i < bounds.length && v > bounds[i]) i++;
      z[i] += hist[key];
    }
    return z;
  }

  function powerBounds(ftp) {
    return [0.55, 0.75, 0.90, 1.05, 1.20, 1.50].map(function (f) { return Math.round(f * ftp); });
  }

  // Training Stress Score aus Watt
  function tss(n, np, ftp) {
    if (!n || !np || !ftp) return null;
    var IF = np / ftp;
    return n * np * IF / (ftp * 3600) * 100;
  }

  // Puls-Last (TRIMP nach Banister), so skaliert, dass 1 h am Schwellenpuls 100 ergibt
  function trimpFactor(hr, rest, max) {
    var x = (hr - rest) / (max - rest);
    if (x <= 0) return 0;
    if (x > 1) x = 1;
    return x * 0.64 * Math.exp(1.92 * x);
  }
  function hrssHist(hist, rest, max, lt) {
    var t = 0;
    for (var key in hist) {
      if (!Object.prototype.hasOwnProperty.call(hist, key)) continue;
      t += hist[key] / 60 * trimpFactor(+key, rest, max);
    }
    return t / (60 * trimpFactor(lt, rest, max)) * 100;
  }
  function hrssAvg(avg, minutes, rest, max, lt) {
    return minutes * trimpFactor(avg, rest, max) / (60 * trimpFactor(lt, rest, max)) * 100;
  }

  // Fitness (CTL, 42 Tage), Ermüdung (ATL, 7 Tage), Form (TSB = Fitness − Ermüdung vom Vortag)
  function pmc(daily) {
    var ctl = 0, atl = 0, out = [];
    for (var i = 0; i < daily.length; i++) {
      var tsb = ctl - atl;
      ctl += (daily[i] - ctl) / 42;
      atl += (daily[i] - atl) / 7;
      out.push({ tss: daily[i], ctl: ctl, atl: atl, tsb: tsb });
    }
    return out;
  }

  return {
    DUR: DUR, grid: grid, bestWindow: bestWindow, normPower: normPower, analyze: analyze, analyzeRun: analyzeRun,
    zoneTime: zoneTime, powerBounds: powerBounds, tss: tss,
    hrssHist: hrssHist, hrssAvg: hrssAvg, pmc: pmc
  };
})();

(function () {
  "use strict";

  // ---------- Einstellungen ----------
  var SERVER = "Strava";
  var WEEKS = 12;
  var CFG = window.TRAINING.settings; // Einstellungen aus Home Assistant
  var GOAL_HOURS = CFG.hours;        // Radzeit pro Woche, draußen und indoor zusammen
  var GOAL_LONG = 90;        // lange Einheit in Minuten
  var GOAL_EASY = 0.8;       // Anteil locker (Zone 1–2)
  var GOAL_KRAFT = CFG.strength;
  var LADDER = [60, 70, 80, 100];
  var HILLY = 5;             // hm pro km
  var HR_MAX = CFG.hr_max;
  var HR_ZERO = 61;          // Åstrand-Ryhming, Männer: Puls bei VO2 = 0 auf der verlängerten Puls-VO2-Geraden
  var HR_REST = 60;          // Ruhepuls-Annahme für die Puls-Last
  var LTHR = 165;            // Schwellenpuls-Annahme, grob 160–170
  var HR_Z_DEFAULT = CFG.zones;  // Obergrenzen Z1–Z4, solange in Strava keine eigenen Zonen stehen
  var EST_IF = { rad: 0.75, indoor: 0.65 }; // Annahme für Fahrten ohne Watt und Puls
  var VO2_RIDES = 8;         // so viele letzte Indoor-Einheiten für die VO2max prüfen
  var STORE_KEY = "rennrad-dashboard:fahrten";
  var STORE_V = 1;           // erhöhen, wenn sich die Rechnung in Calc.analyze ändert
  var CAT_LABEL = { rad: "Rennrad draußen", indoor: "Indoor (Zwift, Spinning)", kraft: "Kraft", other: "Laufen / Gehen" };
  var PZ_NAMES = ["Erholung", "Grundlage", "Tempo", "Schwelle", "VO2max", "Anaerob", "Sprint"];
  var PZ_PCT = ["bis 55 %", "56–75 %", "76–90 %", "91–105 %", "106–120 %", "121–150 %", "ab 151 %"];
  var HZ_NAMES = ["Erholung", "Grundlage", "Tempo", "Schwelle", "Maximal"];
  var KRAFT_MIN = 20 * 60;   // Krafteinheit zählt ab 20 Minuten (wie in den Wochenzielen)
  var DRIVE = "files";
  var FOOD_FILE = "yazio-tage.json";
  var FOOD_FOLDER = "Trainingsdashboard";
  var SLEEP_FILE = "schlaf-tage.json";
  var SLEEP_GOAL = 8 * 60;   // Schlafziel in Minuten, Voreinstellung in Google Health
  var PROTEIN_PER_KG = 2.0;  // Richtwert, solange Yazio kein Proteinziel liefert
  var MG_BAND = [10, 20];    // Richtwert harte Sätze pro Muskel und Woche für Muskelaufbau

  var $ = function (id) { return document.getElementById(id); };
  var state = {
    acts: null,
    profile: null,
    zones: null,
    profileFailed: false,
    zonesFailed: false,
    storedAt: null,
    listComplete: false,
    rides: {},          // id -> { st: "queued"|"loading"|"done"|"error", info, m, err }
    sel: null,          // Fahrt in „Fahrt im Detail“
    runs: {},           // Läufe: id -> { st, info, m, err }
    oldRuns: null,      // Läufe vor den 12 Wochen der Liste
    run: null,          // Lauf in „Lauf im Detail“
    curveKg: false,
    tables: {},
    last: null,
    sets: {},           // Krafteinheit-ID -> Sätze aus Strava
    setsSt: "idle",     // idle | loading | ok | error
    setsErr: null,
    openSets: {},       // aufgeklappte Einheiten in der Liste
    food: { st: "idle" },
    foodDay: null,
    sleep: { st: "idle" },
    night: null,        // gewählte Nacht (Tag des Aufwachens)
    nightAuto: true     // true: immer die neueste Nacht zeigen
  };

  // ---------- Formatierung ----------
  // ohne „−0“: negative Nullen und Rundungsreste werden zu 0
  function f0(n) { var r = Math.round(n); return (r === 0 ? 0 : r).toLocaleString("de-DE"); }
  function f1(n) { if (Math.abs(n) < 0.05) n = 0; return n.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  function f2(n) { if (Math.abs(n) < 0.005) n = 0; return n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function signed(n) {
    var r = Math.round(n);
    if (r === 0) return "0";
    return (r > 0 ? "+" : "−") + f0(Math.abs(r));
  }
  function signedPct(n) {
    var r = Math.round(n * 10) / 10;
    if (r === 0) return "0 %";
    return (r > 0 ? "+" : "−") + f1(Math.abs(r)) + " %";
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  var WD = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
  function ddmm(d) { return pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "."; }
  function dayLabel(d) { return WD[d.getDay()] + " " + ddmm(d); }
  function hhmm(d) { return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function dur(sec) {
    var h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
    if (m === 60) { h += 1; m = 0; }
    return h > 0 ? h + ":" + pad(m) + " h" : m + " min";
  }
  function mmss(sec) {
    sec = Math.round(sec);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h > 0 ? h + ":" + pad(m) + ":" + pad(s) : m + ":" + pad(s);
  }
  function durLabel(d) {
    if (d < 60) return d + " s";
    if (d < 3600) return (d / 60) + " min";
    return (d % 3600 ? f1(d / 3600) : String(d / 3600)) + " h";
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseLocal(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(s || "");
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  }
  function mondayOf(d) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function isoWeek(d) {
    var t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    var day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    var y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - y0) / 86400000 + 1) / 7);
  }
  function numOr(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  var DASH = '<span class="muted">–</span>';

  var today, todayDate, thisMon, startMon;
  function refreshDates() {
    today = new Date();
    todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    thisMon = mondayOf(today);
    startMon = addDays(thisMon, -7 * (WEEKS - 1));
  }
  refreshDates();
  var LIST_INPUT = { first: 100, include_tags: true, range_start: ymd(startMon) + "T00:00:00" };

  // ---------- Aktivitäten aufbereiten ----------
  var ROUTE_RE = /\u{1F5FA}️?\s*([^\n]+)/u;
  function norm(a) {
    var s = a.summary || {};
    var dt = parseLocal(a.start_local);
    if (!dt) return null;
    var dist = (s.distance || 0) / 1000;
    var mov = s.moving_time || 0;
    var ela = s.elapsed_time || mov;
    var sport = a.sport_type || "";
    var trainer = !!a.is_trainer;
    var name = a.name || sport;
    var cat;
    if (sport === "WeightTraining") cat = "kraft";
    else if (/Ride$/.test(sport)) cat = (trainer || dist === 0 || sport === "VirtualRide") ? "indoor" : "rad";
    else if (sport === "Workout" && /spin|bike|ride|rad/i.test(name)) cat = "indoor";
    else cat = "other";
    var mr = ROUTE_RE.exec(a.description || "");
    return {
      id: String(a.id),
      name: name,
      sport: sport,
      dt: dt,
      end: new Date(dt.getTime() + ela * 1000),
      dist: dist,
      mov: mov,
      ela: ela,
      hm: s.elevation_gain || 0,
      maxSpeed: s.max_speed || 0,
      re: numOr(s.relative_effort),
      kcal: numOr(s.total_calories),
      cat: cat,
      trainer: trainer,
      zwift: sport === "VirtualRide" || /zwift/i.test(name),
      route: mr ? mr[1].trim() : null,
      manual: cat === "rad" && dist > 0 && !(s.max_speed > 0),
      flags: [],
      counted: true
    };
  }
  function isBike(a) { return a.cat === "rad" || a.cat === "indoor"; }
  function group(a) { return isBike(a) ? "rad" : (a.cat === "kraft" ? "kraft" : a.sport); }
  function kmh(a) { return a.mov > 0 ? a.dist / (a.mov / 3600) : 0; }
  function isGpsRide(a) { return a.counted && a.cat === "rad" && !a.manual && a.dist > 5; }
  function kindLabel(a, m) {
    if (a.zwift) return "Zwift";
    if (a.cat === "indoor") return m && m.ap != null ? "Rolle" : "Spinning";
    return "draußen";
  }

  function clean(list) {
    var acts = list.map(norm).filter(Boolean).sort(function (a, b) { return a.dt - b.dt; });
    var i, j;
    for (i = 0; i < acts.length; i++) {
      for (j = i + 1; j < acts.length; j++) {
        var a = acts[i], b = acts[j];
        if (b.dt - a.dt > 10 * 60000) break;
        if (!a.counted || !b.counted || group(a) !== group(b)) continue;
        var keepA = a.dist > b.dist || (a.dist === b.dist && a.mov >= b.mov);
        var keep = keepA ? a : b, drop = keepA ? b : a;
        drop.counted = false;
        drop.flags.push("Doppelt zu „" + keep.name + "“ um " + hhmm(keep.dt) + ", nicht gezählt");
      }
    }
    acts.forEach(function (m) {
      if (!m.manual || !m.counted) return;
      var ov = acts.find(function (o) {
        return o !== m && o.counted && group(o) === "rad" && !o.manual && m.dt >= o.dt && m.dt <= o.end;
      });
      if (ov) {
        m.counted = false;
        m.flags.push("Manueller Eintrag, überschneidet sich mit „" + ov.name + "“, nicht gezählt");
      } else {
        m.flags.push("Manueller Eintrag ohne GPS");
      }
    });
    acts.forEach(function (a) {
      if (a.ela - a.mov > 3 * 3600 && a.ela > 3 * a.mov) {
        a.flags.push("Gesamtzeit " + dur(a.ela) + " bei " + dur(a.mov) + " Bewegung: lange Pause oder nicht gestoppt");
      }
    });
    return acts;
  }
  function bikes() { return state.acts.filter(function (a) { return a.counted && isBike(a); }); }

  // ---------- Zwischenspeicher im Browser ----------
  // Ausgewertete Fahrten ändern sich nicht mehr. Sie stehen hier, damit beim nächsten Öffnen
  // nicht jede Fahrt neu von Strava geholt werden muss. Fehlt der Speicher, lädt die Seite einfach neu.
  var store = {};
  try {
    var raw = localStorage.getItem(STORE_KEY);
    var parsed = raw ? JSON.parse(raw) : null;
    if (parsed && parsed.v === STORE_V && parsed.rides && typeof parsed.rides === "object") store = parsed.rides;
  } catch (e) { store = {}; }
  var saveTimer = null;
  function saveStore() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify({ v: STORE_V, rides: store }));
      } catch (e) {
        // Speicher voll: Verläufe älterer Fahrten weglassen und noch einmal versuchen
        var cut = Date.now() - 42 * 86400000, slim = {};
        Object.keys(store).forEach(function (id) {
          var x = store[id];
          slim[id] = x.d < cut && x.m ? { d: x.d, info: x.info, m: Object.assign({}, x.m, { tr: null }) } : x;
        });
        try { localStorage.setItem(STORE_KEY, JSON.stringify({ v: STORE_V, rides: slim })); } catch (e2) { /* dann ohne Zwischenspeicher */ }
      }
    }, 1200);
  }
  function pruneStore() {
    if (!state.acts || !state.listComplete) return;
    var ids = {};
    state.acts.forEach(function (a) { ids[a.id] = true; });
    var changed = false;
    Object.keys(store).forEach(function (id) { if (!ids[id]) { delete store[id]; changed = true; } });
    if (changed) saveStore();
  }

  // ---------- Fahrtdaten laden ----------
  var queue = [], active = 0, MAX_ACTIVE = 3;
  function pump() {
    while (active < MAX_ACTIVE && queue.length) {
      var job = queue.shift();
      active++;
      (job.fn || runJob)(job).then(jobDone, jobDone);
    }
  }
  function jobDone() { active--; pump(); renderLoadLine(); }
  // Leistungsdaten nur dort abfragen, wo Watt oder Puls drin sein können (Strava zeigt „Relative Effort“ nur mit Puls)
  function needsPerf(a) {
    return a.cat === "indoor" || a.re !== null || (Date.now() - a.dt.getTime()) < 8 * 86400000;
  }
  function settled(a) { return Date.now() - a.end.getTime() > 2 * 3600000; }

  function runJob(job) {
    var a = job.a;
    var e = state.rides[a.id] || (state.rides[a.id] = {});
    e.st = "loading";
    var opts = { cache: { staleTime: 300000, gcTime: 86400000 } };
    if (job.refresh) opts.cache.refresh = true;
    var perfP = needsPerf(a)
      ? mcp.callTool(SERVER, "get_activity_performance", { activity_id: a.id }, opts).then(payloadOf)
      : Promise.resolve(null);
    return perfP.then(function (p) {
      e.info = p ? {
        pw: !!p.has_device_watts,
        hr: !!p.has_heartrate,
        hrAvg: numOr(p.average_heartrate),
        hrMax: numOr(p.max_heartrate),
        ap: numOr(p.average_watts),
        cad: numOr(p.average_cadence)
      } : { pw: false, hr: false, assumed: true };
      if (!e.info.pw && !e.info.hr) { e.m = null; return; }
      return mcp.callTool(SERVER, "get_activity_streams",
        { activity_id: a.id, streams: ["time", "watts", "heart_rate", "cadence"] }, opts).then(function (res) {
        var s = streamsOf(payloadOf(res));
        e.m = s ? Calc.analyze(s) : null;
      });
    }).then(function () {
      e.st = "done";
      e.err = null;
      if (settled(a)) { store[a.id] = { d: a.dt.getTime(), info: e.info, m: e.m }; saveStore(); }
      scheduleRender();
    }, function (err) {
      var code = (err && err.code) || "upstream_error";
      if (err && err.retryable && !job.retried) {
        job.retried = true;
        e.st = "queued";
        var wait = Math.min(60000, (err.retryAfterMs || 0) + 1500 + Math.random() * 2500);
        setTimeout(function () { queue.push(job); pump(); }, wait);
      } else {
        e.st = "error";
        e.err = code;
      }
      scheduleRender();
    });
  }

  function syncRides(refresh) {
    if (!mcp || !state.acts) return;
    var list = bikes();
    var recent = Date.now() - 3 * 86400000;
    for (var i = list.length - 1; i >= 0; i--) {          // neueste zuerst
      var a = list[i], e = state.rides[a.id];
      if (!e && store[a.id]) {
        e = state.rides[a.id] = { st: "done", info: store[a.id].info, m: store[a.id].m, stored: true };
      }
      if (e && (e.st === "queued" || e.st === "loading")) continue;
      var want = !e || e.st === "error" || (refresh && a.dt.getTime() > recent);
      if (!want) continue;
      e = state.rides[a.id] || (state.rides[a.id] = {});
      e.st = "queued";
      queue.push({ a: a, refresh: !!refresh });
    }
    pump();
    renderLoadLine();
  }

  function streamsOf(p) {
    if (!p || typeof p !== "object") return null;
    var s = p.streams && typeof p.streams === "object" ? p.streams : p;
    if (Array.isArray(s)) {
      var o = {};
      s.forEach(function (x) { if (x && x.type) o[x.type] = x.data; });
      s = o;
    }
    function arr(v) { return Array.isArray(v) ? v : (v && Array.isArray(v.data) ? v.data : null); }
    var t = arr(s.time);
    if (!t || t.length < 60) return null;
    function same(v) { return v && v.length === t.length ? v : null; }
    var w = same(arr(s.watts)), h = same(arr(s.heart_rate || s.heartrate)), c = same(arr(s.cadence));
    if (!w && !h) return null;
    return { t: t, w: w, h: h, c: c };
  }

  function pendingCount() {
    var n = 0;
    Object.keys(state.rides).forEach(function (id) {
      var s = state.rides[id].st;
      if (s === "queued" || s === "loading") n++;
    });
    return n;
  }

  // ---------- abgeleitete Werte ----------
  // gemessener Maximalpuls zählt nur von Radeinheiten (am Handgelenk beim Krafttraining gibt es eher Ausreißer)
  function hrMaxNow() {
    var mx = HR_MAX;
    (state.acts || []).forEach(function (a) {
      if (!isBike(a)) return;
      var e = state.rides[a.id];
      var v = e && e.info && e.info.hrMax ? e.info.hrMax : 0;
      if (v > mx && v <= 215) mx = v;
    });
    return mx;
  }

  function hrZones() {
    var z = state.zones, b = HR_Z_DEFAULT.slice(), src = "default";
    var zsrc = z && z.heart_rate_zone_source ? String(z.heart_rate_zone_source) : "";
    if (z && Array.isArray(z.heart_rate_zones) && z.heart_rate_zones.length >= 5 && /custom/i.test(zsrc)) {
      var hz = z.heart_rate_zones;
      var cand = [hz[0].max, hz[1].max, hz[2].max, hz[3].max];
      if (cand.every(function (x) { return typeof x === "number" && x > 0; })) { b = cand; src = "strava"; }
    }
    return { b: b, lo: b[0] + 1, hi: b[1], src: src };
  }

  function ftpTests() {
    var out = [], i60 = Calc.DUR.indexOf(60), i1200 = Calc.DUR.indexOf(1200);
    (state.acts || []).forEach(function (a) {
      if (!a.counted || !isBike(a)) return;
      var e = state.rides[a.id];
      if (!e || !e.m || !e.m.mmp) return;
      var p60 = e.m.mmp[i60], p1200 = e.m.mmp[i1200];
      if (/ramp[\s-]*test/i.test(a.name) && p60) out.push({ act: a, kind: "ramp", value: 0.75 * p60, base: p60 });
      else if (/ftp[\s-]*test/i.test(a.name) && p1200) out.push({ act: a, kind: "ftp20", value: 0.95 * p1200, base: p1200 });
    });
    return out.sort(function (x, y) { return y.act.dt - x.act.dt; });
  }

  function ftpNow() {
    var z = state.zones;
    var sv = z && typeof z.ftp === "number" && z.ftp > 0 ? z.ftp : null;
    var est = z ? z.ftp_is_estimated !== false : true;
    var tests = ftpTests();
    if (sv && !est) return { value: sv, src: "strava", tests: tests };
    if (tests.length) return { value: Math.round(tests[0].value), src: tests[0].kind, test: tests[0], strava: sv, tests: tests };
    if (sv) return { value: sv, src: "strava-est", tests: tests };
    return { value: null, src: "none", tests: tests };
  }
  function ftpSrcText(F) {
    if (F.src === "strava") return "in Strava eingetragen";
    if (F.src === "ramp") return "aus dem Ramp Test am " + dayLabel(F.test.act.dt);
    if (F.src === "ftp20") return "aus dem FTP-Test am " + dayLabel(F.test.act.dt);
    if (F.src === "strava-est") return "von Strava geschätzt";
    return "unbekannt";
  }

  function ctx() {
    var F = ftpNow();
    return {
      F: F,
      ftp: F.value,
      pb: F.value ? Calc.powerBounds(F.value) : null,
      kg: state.profile && state.profile.weight ? state.profile.weight : null,
      hz: hrZones(),
      hrMax: hrMaxNow()
    };
  }

  // Trainingslast einer Radeinheit: mit Watt TSS, sonst Puls-Last, sonst Schätzung aus der Dauer
  function loadOf(a, c) {
    var e = state.rides[a.id], m = e && e.m;
    if (m && m.np && c.ftp) return { tss: Calc.tss(m.n, m.np, c.ftp), src: "power", IF: m.np / c.ftp };
    if (m && m.hh) return { tss: Calc.hrssHist(m.hh, HR_REST, c.hrMax, LTHR), src: "hr" };
    if (e && e.info && e.info.hrAvg) return { tss: Calc.hrssAvg(e.info.hrAvg, a.mov / 60, HR_REST, c.hrMax, LTHR), src: "hr" };
    var f = EST_IF[a.cat] || 0.7;
    return { tss: a.mov / 3600 * f * f * 100, src: "est" };
  }
  function srcMark(src) { return src === "power" ? "W" : src === "hr" ? "HF" : "≈"; }

  // Sekunden locker / mittel / hart, nach Puls, ohne Puls nach Watt
  function splitOf(a, c) {
    var e = state.rides[a.id], m = e && e.m;
    if (m && m.hh) {
      var z = Calc.zoneTime(m.hh, c.hz.b);
      return { easy: z[0] + z[1], mid: z[2], hard: z[3] + z[4], src: "hr" };
    }
    if (m && m.ph && c.pb) {
      var p = Calc.zoneTime(m.ph, c.pb);
      return { easy: p[0] + p[1], mid: p[2], hard: p[3] + p[4] + p[5] + p[6], src: "power" };
    }
    return null;
  }

  function buildWeeks(acts, c) {
    var counted = acts.filter(function (a) { return a.counted; });
    var first = counted.length ? mondayOf(counted[0].dt) : thisMon;
    var from = first > startMon ? first : startMon;
    var weeks = [];
    for (var d = new Date(from); d <= thisMon; d = addDays(d, 7)) {
      weeks.push({ mon: new Date(d), kw: isoWeek(d), h: { rad: 0, indoor: 0, kraft: 0, other: 0 }, km: 0, hm: 0,
        longest: 0, longMov: 0, kraftN: 0, rides: 0, tss: 0, est: 0, easy: 0, mid: 0, hard: 0 });
    }
    counted.forEach(function (a) {
      var mon = mondayOf(a.dt).getTime();
      var w = weeks.find(function (x) { return x.mon.getTime() === mon; });
      if (!w) return;
      w.h[a.cat] += a.mov / 3600;
      if (a.cat === "rad") {
        w.km += a.dist; w.hm += a.hm;
        if (!a.manual) w.longest = Math.max(w.longest, a.dist);
      }
      if (isBike(a)) {
        w.rides += 1;
        w.longMov = Math.max(w.longMov, a.mov);
        var L = loadOf(a, c);
        w.tss += L.tss;
        if (L.src === "est") w.est += 1;
        var z = splitOf(a, c);
        if (z) { w.easy += z.easy; w.mid += z.mid; w.hard += z.hard; }
      }
      if (a.cat === "kraft" && a.mov >= 20 * 60) w.kraftN += 1;
    });
    return weeks;
  }

  function pmcSeries(c) {
    var list = bikes();
    if (!list.length) return null;
    var start = new Date(list[0].dt.getFullYear(), list[0].dt.getMonth(), list[0].dt.getDate());
    var map = {}, est = {}, names = {};
    list.forEach(function (a) {
      var k = ymd(a.dt), L = loadOf(a, c);
      map[k] = (map[k] || 0) + L.tss;
      if (L.src === "est") est[k] = true;
      (names[k] = names[k] || []).push(a.name);
    });
    var days = [], daily = [];
    for (var d = new Date(start); d <= todayDate; d = addDays(d, 1)) {
      var k = ymd(d);
      days.push({ d: new Date(d), est: !!est[k], names: names[k] || [] });
      daily.push(map[k] || 0);
    }
    var p = Calc.pmc(daily);
    days.forEach(function (x, i) { x.tss = p[i].tss; x.ctl = p[i].ctl; x.atl = p[i].atl; x.tsb = p[i].tsb; });
    return days;
  }

  function formZone(tsb) {
    if (tsb > 25) return { name: "Übergang", cls: "warn", text: "Sehr ausgeruht, die Fitness geht langsam zurück" };
    if (tsb > 5) return { name: "frisch", cls: "info", text: "Ausgeruht, gut für einen Test oder eine harte Einheit" };
    if (tsb >= -10) return { name: "neutral", cls: "", text: "Ausgeglichen, Belastung und Erholung halten sich die Waage" };
    if (tsb >= -30) return { name: "optimal", cls: "good", text: "Produktive Belastung, so wächst die Fitness" };
    return { name: "Überlastung", cls: "crit", text: "Viel Last in kurzer Zeit, plane lockere Tage ein" };
  }

  // beste Leistung je Dauer: letzte 6 Wochen und die 6 Wochen davor
  function curveData() {
    var cut = addDays(todayDate, -41), cut2 = addDays(todayDate, -83);
    var cur = Calc.DUR.map(function () { return null; }), prev = Calc.DUR.map(function () { return null; });
    (state.acts || []).forEach(function (a) {
      if (!a.counted || !isBike(a)) return;
      var e = state.rides[a.id];
      if (!e || !e.m || !e.m.mmp) return;
      var target = a.dt >= cut ? cur : (a.dt >= cut2 ? prev : null);
      if (!target) return;
      e.m.mmp.forEach(function (v, i) { if (v && (!target[i] || v > target[i].w)) target[i] = { w: v, a: a }; });
    });
    return { cur: cur, prev: prev };
  }

  // gleichmäßige Fahrten mit Watt und Puls im Bereich von Zone 2
  function baseRides(c) {
    return bikes().map(function (a) { return { a: a, m: state.rides[a.id] && state.rides[a.id].m }; }).filter(function (x) {
      var m = x.m;
      return m && m.ef && m.sHr >= c.hz.lo - 5 && m.sHr <= c.hz.hi && (m.vi == null || m.vi <= 1.15);
    });
  }

  // ---------- Tooltip ----------
  var tip = $("tip");
  var lastHide = null;
  function showTip(html, x, y) {
    tip.innerHTML = html;
    tip.hidden = false;
    var r = tip.getBoundingClientRect();
    var left = x + 14, top = y + 14;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > window.innerHeight - 8) top = y - r.height - 14;
    tip.style.left = Math.max(8, left) + "px";
    tip.style.top = Math.max(8, top) + "px";
    tip.style.transformOrigin = (left < x ? "100%" : "0") + " " + (top < y ? "100%" : "0");
  }
  function hideTip() { tip.hidden = true; }
  function hideAll() { if (lastHide) { var h = lastHide; lastHide = null; h(); } hideTip(); }
  function bindTip(el, html) {
    function show(e) { if (lastHide) { var h = lastHide; lastHide = null; h(); } showTip(html, e.clientX, e.clientY); }
    el.addEventListener("pointermove", show);
    el.addEventListener("pointerdown", show);
    el.addEventListener("pointerleave", function (e) { if (e.pointerType !== "touch") hideTip(); });
    el.addEventListener("focus", function () {
      var r = el.getBoundingClientRect();
      showTip(html, r.left + r.width / 2, r.top);
    });
    el.addEventListener("blur", hideTip);
  }
  document.addEventListener("pointerdown", function (e) {
    var t = e.target;
    if (t && t.closest && t.closest(".hit-area, .hit, .dot-hit, .g-hit, .cday")) return;
    hideAll();
  }, true);
  window.addEventListener("scroll", function () { if (!tip.hidden) hideAll(); }, { passive: true });

  function tipRow(sw, label, val) {
    return '<div class="row">' + (sw ? '<span class="sw ' + sw + '"></span>' : "") + "<span>" + label + "</span><span>" + val + "</span></div>";
  }

  // ---------- SVG-Helfer ----------
  var NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs, parent) {
    var el = document.createElementNS(NS, tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(el);
    return el;
  }
  function svgText(txt, attrs, parent) { var t = svgEl("text", attrs, parent); t.textContent = txt; return t; }
  function topRounded(x, y, w, h, r) {
    r = Math.min(r, w / 2, h);
    return "M" + x + "," + (y + h) + "V" + (y + r) + "Q" + x + "," + y + " " + (x + r) + "," + y +
      "H" + (x + w - r) + "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + r) + "V" + (y + h) + "Z";
  }
  function niceStep(max, target) {
    var rawStep = max / target;
    var pow = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
    var n = rawStep / pow;
    var s = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
    return s * pow;
  }
  function frame(box, H, m, label) {
    box.innerHTML = "";
    var W = Math.max(280, box.clientWidth || 600);
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": label }, box);
    return { svg: svg, W: W, H: H, m: m, iw: W - m.l - m.r, ih: H - m.t - m.b };
  }
  function yAxis(f, lo, hi, y, fmt, target) {
    var step = niceStep(hi - lo, target || 4);
    var k0 = Math.ceil(lo / step - 1e-9), k1 = Math.floor(hi / step + 1e-9);
    for (var k = k0; k <= k1; k++) {
      var v = k * step;
      svgEl("line", { x1: f.m.l, x2: f.W - f.m.r, y1: y(v), y2: y(v), class: k === 0 ? "g-axis" : "g-grid" }, f.svg);
      svgText(fmt(v), { x: f.m.l - 6, y: y(v) + 4, "text-anchor": "end", class: "g-tick" }, f.svg);
    }
  }
  function linePath(vals, x, y, gaps) {
    var d = "", pen = false;
    for (var i = 0; i < vals.length; i++) {
      var v = vals[i];
      if (v == null || (gaps && v <= 0)) { pen = false; continue; }
      d += (pen ? "L" : "M") + x(i).toFixed(1) + "," + y(v).toFixed(1);
      pen = true;
    }
    return d;
  }
  function xDateTicks(f, dates, x) {
    var idx = [];
    dates.forEach(function (d, i) { if (d.getDay() === 1) idx.push(i); });
    if (!idx.length) idx.push(0);
    var px = idx.length > 1 ? x(idx[1]) - x(idx[0]) : 999;
    var every = Math.max(1, Math.ceil(48 / px));
    idx.forEach(function (i, k) {
      if ((idx.length - 1 - k) % every) return;
      svgText(ddmm(dates[i]), { x: x(i), y: f.H - 7, "text-anchor": "middle", class: "g-tick" }, f.svg);
    });
  }

  // Achsenbeschriftungen ohne Überlappung: die letzte bleibt immer, dazwischen fällt weg, was sich berühren würde
  function placeLabels(items, gap) {
    var n = items.length, out = [];
    if (!n) return out;
    if (n === 1) return [{ x: items[0].x, text: items[0].text, anchor: "middle" }];
    function edges(it, anchor) {
      var w = it.text.length * 7 + 2;
      return anchor === "start" ? [it.x, it.x + w] : anchor === "end" ? [it.x - w, it.x] : [it.x - w / 2, it.x + w / 2];
    }
    var lastE = edges(items[n - 1], "end"), right = -Infinity;
    for (var i = 0; i < n - 1; i++) {
      var anchor = i === 0 ? "start" : "middle", e = edges(items[i], anchor);
      if (e[0] < right + gap || e[1] > lastE[0] - gap) continue;
      out.push({ x: items[i].x, text: items[i].text, anchor: anchor });
      right = e[1];
    }
    out.push({ x: items[n - 1].x, text: items[n - 1].text, anchor: "end" });
    return out;
  }

  // Fadenkreuz für Linien: rastet auf den nächsten Datenpunkt ein, auch per Pfeiltasten
  function crosshair(svg, o) {
    var line = svgEl("line", { x1: 0, x2: 0, y1: o.top, y2: o.bottom, class: "xhair", visibility: "hidden" }, svg);
    var marks = [];
    var hit = svgEl("rect", { x: o.left, y: o.top, width: Math.max(1, o.right - o.left), height: Math.max(1, o.bottom - o.top),
      class: "hit-area", tabindex: "0", "aria-label": o.label }, svg);
    var cur = -1;
    function nearest(px) {
      var best = 0, bd = Infinity;
      for (var i = 0; i < o.n; i++) {
        var dd = Math.abs(o.xAt(i) - px);
        if (dd < bd) { bd = dd; best = i; }
      }
      return best;
    }
    function clearMarks() { marks.forEach(function (mk) { mk.remove(); }); marks = []; }
    function place(i) {
      cur = i;
      var xx = o.xAt(i);
      line.setAttribute("x1", xx);
      line.setAttribute("x2", xx);
      line.setAttribute("visibility", "visible");
      clearMarks();
      (o.dots ? o.dots(i) : []).forEach(function (d) {
        if (d.y == null || !isFinite(d.y)) return;
        marks.push(svgEl("circle", { cx: d.x, cy: d.y, r: 4.5, class: d.cls }, svg));
      });
      svg.appendChild(hit);
    }
    function hide() { line.setAttribute("visibility", "hidden"); clearMarks(); hideTip(); }
    function show(i, cx, cy) {
      if (lastHide && lastHide !== hide) { var h = lastHide; lastHide = null; h(); }
      lastHide = hide;
      place(i);
      showTip(o.html(i), cx, cy);
    }
    function toSvgX(clientX) { var r = svg.getBoundingClientRect(); return (clientX - r.left) * (o.W / r.width); }
    function screenPos(i) {
      var r = svg.getBoundingClientRect();
      return { x: r.left + o.xAt(i) * r.width / o.W, y: r.top + o.top * r.height / o.H };
    }
    function fromPointer(e) { show(nearest(toSvgX(e.clientX)), e.clientX, e.clientY); }
    hit.addEventListener("pointermove", fromPointer);
    hit.addEventListener("pointerdown", fromPointer);
    hit.addEventListener("pointerleave", function (e) { if (e.pointerType !== "touch") hide(); });
    hit.addEventListener("focus", function () {
      var i = cur >= 0 ? cur : o.n - 1, p = screenPos(i);
      show(i, p.x, p.y);
    });
    hit.addEventListener("blur", hide);
    hit.addEventListener("keydown", function (e) {
      var i = cur >= 0 ? cur : o.n - 1;
      if (e.key === "ArrowLeft") i = Math.max(0, i - 1);
      else if (e.key === "ArrowRight") i = Math.min(o.n - 1, i + 1);
      else if (e.key === "Home") i = 0;
      else if (e.key === "End") i = o.n - 1;
      else return;
      e.preventDefault();
      var p = screenPos(i);
      show(i, p.x, p.y);
    });
  }

  // ---------- Kacheln ----------
  function tile(label, valueHtml, subHtml, extra) {
    return '<div class="tile' + (extra || "") + '"><span class="label">' + label + '</span><span class="value">' +
      valueHtml + '</span><span class="sub">' + subHtml + "</span></div>";
  }
  function unit(u) { return '<span class="unit">' + u + "</span>"; }
  function deltaN(d) {
    if (Math.abs(d) < 0.5) return '<span class="delta flat">± 0</span>';
    return '<span class="delta flat">' + (d > 0 ? "▲ +" : "▼ −") + f0(Math.abs(d)) + "</span>";
  }
  function deltaPct(p) {
    var v = Math.round(p * 100);
    var cls = v > 0 ? "up" : v < 0 ? "down" : "flat";
    return '<span class="delta ' + cls + '">' + (v > 0 ? "▲ +" : v < 0 ? "▼ −" : "± ") + Math.abs(v) + " %</span>";
  }
  function ftpSrcShort(F) {
    if (F.src === "strava") return "aus Strava";
    if (F.src === "ramp") return "Ramp Test " + ddmm(F.test.act.dt);
    if (F.src === "ftp20") return "FTP-Test " + ddmm(F.test.act.dt);
    return '<span class="pill warn">geschätzt</span>';
  }

  function renderTiles(c, weeks, pm) {
    var w = weeks[weeks.length - 1];
    var prev = weeks.slice(0, -1).slice(-4);
    var bikeH = w.h.rad + w.h.indoor;
    var avgH = prev.length ? prev.reduce(function (s, x) { return s + x.h.rad + x.h.indoor; }, 0) / prev.length : null;
    var avgT = prev.length ? prev.reduce(function (s, x) { return s + x.tss; }, 0) / prev.length : null;
    var html = "";
    var scale = Math.max(GOAL_HOURS, bikeH);
    var split = '<span class="split" role="img" aria-label="' + esc("Radzeit " + f1(bikeH) + " von " + GOAL_HOURS + " Stunden") + '">' +
      (w.h.rad > 0.001 ? '<i class="s-rad" style="width:' + (w.h.rad / scale * 100).toFixed(1) + '%"></i>' : "") +
      (w.h.indoor > 0.001 ? '<i class="s-indoor" style="width:' + (w.h.indoor / scale * 100).toFixed(1) + '%"></i>' : "") + "</span>";
    html += '<div class="tile hero"><span class="label">Radzeit</span><span class="value">' + f1(bikeH) + unit("h") +
      '<span class="unit"> von ' + GOAL_HOURS + " h</span></span>" + split +
      '<span class="sub legend" style="margin-top:6px"><span class="key"><span class="sw rad"></span>draußen ' + f1(w.h.rad) + ' h</span>' +
      '<span class="key"><span class="sw indoor"></span>indoor ' + f1(w.h.indoor) + " h</span>" +
      (avgH !== null ? '<span class="key">Ø Vorwochen ' + f1(avgH) + " h</span>" : "") + "</span></div>";
    html += tile("Trainingslast", f0(w.tss) + unit("TSS"),
      avgT !== null ? deltaN(w.tss - avgT) + " ggü. Ø der Vorwochen (" + f0(avgT) + ")" : "Summe der Woche");
    if (pm && pm.length) {
      var last = pm[pm.length - 1], fz = formZone(last.tsb);
      html += tile("Form", signed(last.tsb), '<span class="pill ' + fz.cls + '">' + fz.name + "</span><br>Fitness " + f0(last.ctl) + " · Ermüdung " + f0(last.atl));
    } else {
      html += tile("Form", "–", "noch keine Radeinheit");
    }
    if (c.ftp) {
      html += tile("FTP", f0(c.ftp) + unit("W"), (c.kg ? f2(c.ftp / c.kg) + " W/kg<br>" : "") + ftpSrcShort(c.F));
    } else {
      html += tile("FTP", "–", state.zones || state.zonesFailed ? "in Strava noch keine FTP" : "wird geladen");
    }
    var br = baseRides(c), lb = br[br.length - 1], fb = br[0];
    if (lb) {
      html += tile("Zone-2-Watt", f0(lb.m.sAp) + unit("W"), "bei Ø " + f0(lb.m.sHr) + " bpm am " + ddmm(lb.a.dt) +
        (br.length > 1 ? "<br>EF " + deltaPct(lb.m.ef / fb.m.ef - 1) + " seit " + ddmm(fb.a.dt) : ""));
    } else {
      html += tile("Zone-2-Watt", "–", "noch keine Grundlagenfahrt, ab 20 min bei Puls " + (c.hz.lo - 5) + "–" + c.hz.hi);
    }
    $("tiles").innerHTML = html;

    var sun = addDays(thisMon, 6);
    var left = 6 - ((today.getDay() + 6) % 7);
    $("weekRange").textContent = "KW " + w.kw + " · " + ddmm(thisMon) + "–" + ddmm(sun) + (left > 0 ? " · noch " + left + (left === 1 ? " Tag" : " Tage") : " · letzter Tag");
  }

  // ---------- Wochenziele (Heute): Ringe für Radzeit, Kraft und Protein, darunter die übrigen Ziele ----------
  var RING_R = [57, 42, 27];
  function drawRings(svg, rings, label) {
    svg.innerHTML = "";
    svg.setAttribute("aria-label", label);
    rings.forEach(function (r, i) {
      var rad = RING_R[i] || 27, C = 2 * Math.PI * rad;
      svgEl("circle", { cx: 66, cy: 66, r: rad, class: "r-track " + r.cls + "-bg", "stroke-width": 12 }, svg);
      var p = Math.max(0, r.pct || 0);
      if (p <= 0.001) return;
      if (p >= 0.999) { svgEl("circle", { cx: 66, cy: 66, r: rad, class: r.cls, "stroke-width": 12 }, svg); return; }
      svgEl("circle", { cx: 66, cy: 66, r: rad, class: r.cls, "stroke-width": 12, "stroke-linecap": "round",
        "stroke-dasharray": (C * p).toFixed(2) + " " + C.toFixed(2), transform: "rotate(-90 66 66)" }, svg);
    });
  }
  // Anteil der Tage dieser Woche (bis heute), an denen das Proteinziel erreicht wurde
  function proteinWeek() {
    var F = state.food;
    if (!F || F.st !== "ok" || !F.data) return null;
    var days = F.data.days.filter(function (d) { return d.dt >= thisMon && d.dt <= todayDate && d.protein != null; });
    var elapsed = dayDiff(todayDate, thisMon) + 1;
    var hit = days.filter(function (d) { var t = proteinTarget(d); return t && d.protein >= t * 0.98; }).length;
    return { hit: hit, elapsed: elapsed, logged: days.length };
  }
  function renderGoals(c, weeks) {
    var w = weeks[weeks.length - 1];
    var bikeH = w.h.rad + w.h.indoor, longMin = w.longMov / 60;
    var zs = w.easy + w.mid + w.hard, easy = zs > 0 ? w.easy / zs : null;
    var weekBike = bikes().filter(function (a) { return a.dt >= thisMon; });
    var known = weekBike.filter(function (a) { var e = state.rides[a.id]; return e && e.info && !e.info.assumed; });
    var missing = known.filter(function (a) { return !state.rides[a.id].info.hr; }).length;

    // Ringe
    var rings = [{ pct: bikeH / GOAL_HOURS, cls: "r-rad" }, { pct: w.kraftN / GOAL_KRAFT, cls: "r-kraft" }];
    var pw = proteinWeek();
    if (pw) rings.push({ pct: pw.hit / pw.elapsed, cls: "r-protein" });
    var label = "Radzeit " + f1(bikeH) + " von " + GOAL_HOURS + " Stunden, Kraft " + w.kraftN + " von " + GOAL_KRAFT + " Einheiten" +
      (pw ? ", Proteinziel an " + pw.hit + " von " + pw.elapsed + " Tagen" : "");
    drawRings($("ringsSvg"), rings, label);
    $("ringsLegend").innerHTML =
      '<li><span class="dot rad"></span><span class="lbl">Radzeit</span><span class="val">' + f1(bikeH) + "<small>/ " + GOAL_HOURS + " h</small></span></li>" +
      '<li><span class="dot kraft"></span><span class="lbl">Kraft</span><span class="val">' + w.kraftN + "<small>/ " + GOAL_KRAFT + " Einheiten</small></span></li>" +
      (pw ? '<li><span class="dot protein"></span><span class="lbl">Proteinziel</span><span class="val">' + pw.hit + "<small>/ " + pw.elapsed + (pw.elapsed === 1 ? " Tag" : " Tage") + "</small></span></li>" : "");
    var left = 6 - ((today.getDay() + 6) % 7);
    $("weekShort").textContent = "KW " + w.kw + (left > 0 ? " · noch " + left + (left === 1 ? " Tag" : " Tage") : " · letzter Tag");

    // Übrige Ziele als kurze Liste mit Status
    var goals = [{ name: "Eine lange Einheit ab " + GOAL_LONG + " min", val: "längste " + f0(longMin) + " / " + GOAL_LONG + " min", pct: longMin / GOAL_LONG }];
    var eg = { name: "Mindestens " + Math.round(GOAL_EASY * 100) + " % locker" };
    if (easy === null) {
      eg.val = weekBike.length ? (pendingCount() ? "wird ausgewertet" : "noch keine Fahrt mit Puls oder Watt") : "noch keine Radeinheit";
      eg.pct = 0;
    } else {
      eg.val = f0(easy * 100) + " % von " + f1(zs / 3600) + " h · Puls bis " + c.hz.hi;
      eg.pct = easy / GOAL_EASY;
      eg.warn = easy < GOAL_EASY && zs >= 3600;
    }
    goals.push(eg);
    var hg = { name: "Puls bei jeder Radeinheit" };
    if (!weekBike.length) { hg.val = "noch keine Radeinheit"; hg.pct = 0; }
    else if (!known.length) { hg.val = "wird geprüft"; hg.pct = 0; }
    else if (missing) { hg.val = (known.length - missing) + " von " + known.length + " mit Puls"; hg.pct = 1; hg.crit = true; }
    else { hg.val = known.length + " von " + known.length + " mit Puls"; hg.pct = 1; }
    goals.push(hg);
    $("goals").innerHTML = goals.map(function (g) {
      var done = g.pct >= 1 && !g.crit;
      var pill = g.crit ? '<span class="pill crit">fehlt</span>' : done ? '<span class="pill good">erreicht</span>' :
        g.warn ? '<span class="pill warn">zu viel hart</span>' : '<span class="pill">offen</span>';
      return '<li><span class="gn">' + esc(g.name) + '<span class="gv">' + esc(g.val) + "</span></span>" + pill + "</li>";
    }).join("");
  }

  // ---------- Fitness & Form ----------
  function stat(k, v, extra) {
    return '<div class="stat"><span class="k">' + k + '</span><span class="v">' + v + "</span>" + (extra ? '<span class="small muted">' + extra + "</span>" : "") + "</div>";
  }
  function pmcTip(d) {
    return "<b>" + dayLabel(d.d) + "</b>" +
      tipRow("tssbar", "TSS", f0(d.tss) + (d.est ? " (geschätzt)" : "")) +
      tipRow("line ctl", "Fitness", f1(d.ctl)) +
      tipRow("line atl", "Ermüdung", f1(d.atl)) +
      tipRow("", "Form", signed(d.tsb)) +
      (d.names.length ? '<div class="small muted">' + d.names.map(esc).join(", ") + "</div>" : "");
  }

  function renderForm(c, pm) {
    var sum = $("formSum");
    if (!pm || !pm.length) {
      sum.innerHTML = '<p class="empty">Noch keine Radeinheit im Zeitraum.</p>';
      $("pmcChart").innerHTML = "";
      $("tsbChart").innerHTML = "";
      $("pmcTableWrap").innerHTML = "";
      return;
    }
    var last = pm[pm.length - 1], fz = formZone(last.tsb);
    var wk = pm.length > 7 ? pm[pm.length - 8] : null;
    sum.innerHTML =
      stat("Fitness", f0(last.ctl), wk ? deltaN(last.ctl - wk.ctl) + " ggü. vor 7 Tagen" : "") +
      stat("Ermüdung", f0(last.atl), "") +
      stat("Form", signed(last.tsb), "") +
      '<p class="form-text"><span class="pill ' + fz.cls + '">' + fz.name + "</span> " + esc(fz.text) + "." +
      (c.F.src === "strava-est" ? " Die FTP ist noch geschätzt, die Last der Kickr-Fahrten deshalb ungenau." : "") + "</p>";
    var showTable = !!state.tables.pmc;
    $("pmcChart").hidden = showTable;
    $("tsbChart").hidden = showTable;
    $("pmcTableWrap").hidden = !showTable;
    if (!showTable) { drawPmc(pm); drawTsb(pm); }
    pmcTable(pm);
  }

  function drawPmc(pm) {
    var f = frame($("pmcChart"), 230, { l: 36, r: 12, t: 14, b: 26 }, "Fitness, Ermüdung und TSS pro Tag");
    var n = pm.length, m = f.m;
    var maxV = 10;
    pm.forEach(function (d) { maxV = Math.max(maxV, d.tss, d.ctl, d.atl); });
    var step = niceStep(maxV, 4), top = Math.ceil(maxV / step) * step;
    var band = f.iw / n;
    var x = function (i) { return m.l + band * i + band / 2; };
    var y = function (v) { return m.t + f.ih - (v / top) * f.ih; };
    yAxis(f, 0, top, y, f0, 4);
    var bw = Math.max(1, Math.min(8, band - 2));
    pm.forEach(function (d, i) {
      if (d.tss <= 0) return;
      var y1 = y(d.tss);
      svgEl("path", { d: topRounded(x(i) - bw / 2, y1, bw, Math.max(0.5, m.t + f.ih - y1), Math.min(2, bw / 2)), class: "f-tss" }, f.svg);
    });
    var ctlPts = pm.map(function (d, i) { return x(i).toFixed(1) + "," + y(d.ctl).toFixed(1); });
    svgEl("path", { d: "M" + x(0).toFixed(1) + "," + y(0) + "L" + ctlPts.join("L") + "L" + x(n - 1).toFixed(1) + "," + y(0) + "Z", class: "f-wash" }, f.svg);
    svgEl("path", { d: "M" + pm.map(function (d, i) { return x(i).toFixed(1) + "," + y(d.atl).toFixed(1); }).join("L"), class: "l-atl" }, f.svg);
    svgEl("path", { d: "M" + ctlPts.join("L"), class: "l-rad" }, f.svg);
    svgEl("circle", { cx: x(n - 1), cy: y(pm[n - 1].atl), r: 4, class: "m-atl" }, f.svg);
    svgEl("circle", { cx: x(n - 1), cy: y(pm[n - 1].ctl), r: 4, class: "m-rad" }, f.svg);
    xDateTicks(f, pm.map(function (d) { return d.d; }), x);
    crosshair(f.svg, {
      n: n, xAt: x, top: m.t, bottom: m.t + f.ih, left: m.l, right: f.W - m.r, W: f.W, H: f.H,
      label: "Fitness " + f0(pm[n - 1].ctl) + ", Ermüdung " + f0(pm[n - 1].atl) + ". Pfeiltasten wechseln den Tag.",
      html: function (i) { return pmcTip(pm[i]); },
      dots: function (i) { return [{ x: x(i), y: y(pm[i].ctl), cls: "m-rad" }, { x: x(i), y: y(pm[i].atl), cls: "m-atl" }]; }
    });
  }

  function drawTsb(pm) {
    var f = frame($("tsbChart"), 120, { l: 36, r: 12, t: 8, b: 22 }, "Form im Verlauf");
    var n = pm.length, m = f.m;
    var lo = -40, hi = 30;
    pm.forEach(function (d) {
      lo = Math.min(lo, Math.floor((d.tsb - 5) / 10) * 10);
      hi = Math.max(hi, Math.ceil((d.tsb + 5) / 10) * 10);
    });
    var band = f.iw / n;
    var x = function (i) { return m.l + band * i + band / 2; };
    var y = function (v) { return m.t + f.ih - (v - lo) / (hi - lo) * f.ih; };
    svgEl("rect", { x: m.l, y: y(-10), width: f.iw, height: y(-30) - y(-10), class: "f-good-band" }, f.svg);
    svgEl("rect", { x: m.l, y: y(-30), width: f.iw, height: y(lo) - y(-30), class: "f-crit-band" }, f.svg);
    if (y(-30) - y(-10) >= 13) svgText("optimal", { x: m.l + 6, y: y(-10) + 12, class: "g-band-label" }, f.svg);
    if (y(lo) - y(-30) >= 13) svgText("Überlastung", { x: m.l + 6, y: y(-30) + 12, class: "g-band-label" }, f.svg);
    [-30, -10, 0, 20].forEach(function (v) {
      if (v < lo || v > hi) return;
      svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(v), y2: y(v), class: v === 0 ? "g-axis" : "g-grid" }, f.svg);
      svgText(signed(v), { x: m.l - 6, y: y(v) + 4, "text-anchor": "end", class: "g-tick" }, f.svg);
    });
    svgEl("path", { d: linePath(pm.map(function (d) { return d.tsb; }), x, y, false), class: "l-ink" }, f.svg);
    var lastV = pm[n - 1].tsb;
    svgEl("circle", { cx: x(n - 1), cy: y(lastV), r: 4, class: "m-ink" }, f.svg);
    svgText(signed(lastV), { x: x(n - 1) - 8, y: y(lastV) + (lastV > (lo + hi) / 2 ? 16 : -8), "text-anchor": "end", class: "g-val" }, f.svg);
    xDateTicks(f, pm.map(function (d) { return d.d; }), x);
    crosshair(f.svg, {
      n: n, xAt: x, top: m.t, bottom: m.t + f.ih, left: m.l, right: f.W - m.r, W: f.W, H: f.H,
      label: "Form heute " + signed(lastV) + ". Pfeiltasten wechseln den Tag.",
      html: function (i) { return pmcTip(pm[i]); },
      dots: function (i) { return [{ x: x(i), y: y(pm[i].tsb), cls: "m-ink" }]; }
    });
  }

  function pmcTable(pm) {
    var rows = [];
    for (var i = pm.length - 1; i >= 0; i--) if (pm[i].d.getDay() === 0 || i === pm.length - 1) rows.push(i);
    var t = '<table><thead><tr><th>Woche bis</th><th class="num">TSS</th><th class="num">Fitness</th><th class="num">Ermüdung</th><th class="num">Form</th></tr></thead><tbody>';
    rows.forEach(function (i) {
      var s = 0;
      for (var k = Math.max(0, i - 6); k <= i; k++) s += pm[k].tss;
      t += '<tr><td class="date">' + dayLabel(pm[i].d) + '</td><td class="num">' + f0(s) + '</td><td class="num">' + f1(pm[i].ctl) +
        '</td><td class="num">' + f1(pm[i].atl) + '</td><td class="num">' + signed(pm[i].tsb) + "</td></tr>";
    });
    $("pmcTableWrap").innerHTML = t + "</tbody></table>";
  }

  // ---------- Fahrt im Detail ----------
  function detailList() {
    return bikes().filter(function (a) { var e = state.rides[a.id]; return e && e.m && e.m.tr; }).reverse();
  }
  function driftText(dv) {
    if (dv < 5) return '<span class="pill good">stabil</span>';
    if (dv < 10) return '<span class="pill warn">leichte Drift</span>';
    return '<span class="pill crit">starke Drift</span>';
  }
  function rangeLabels(bounds, u) {
    var out = [];
    for (var i = 0; i <= bounds.length; i++) {
      if (i === 0) out.push("bis " + bounds[0] + u);
      else if (i === bounds.length) out.push("ab " + (bounds[i - 1] + 1) + u);
      else out.push((bounds[i - 1] + 1) + "–" + bounds[i] + u);
    }
    return out;
  }
  function zoneBlock(title, cls, z, names, ranges, hl) {
    var total = z.reduce(function (s, v) { return s + v; }, 0);
    if (!total) return "";
    var mx = Math.max.apply(null, z);
    return '<div class="trace"><h3>' + title + '</h3><ul class="zbars ' + cls + '">' + z.map(function (sec, i) {
      return '<li><span class="zl"><b>Z' + (i + 1) + " " + names[i] + (i === hl ? " ·" : "") + "</b><span>" + ranges[i] +
        '</span></span><span class="bar"><i style="width:' + (mx ? (sec / mx * 100).toFixed(1) : 0) + '%"></i></span><span class="zv">' +
        mmss(sec) + " · " + Math.round(sec / total * 100) + " %</span></li>";
    }).join("") + "</ul></div>";
  }

  function renderDetail(c) {
    var body = $("rideBody"), sel = $("rideSel");
    var list = detailList();
    if (!list.length) {
      sel.hidden = true;
      body.innerHTML = '<p class="empty">' + (pendingCount() ? "Fahrtdaten werden geladen …" :
        "Noch keine Fahrt mit Watt oder Puls im Zeitraum. Nach der nächsten Zwift-Fahrt stehen hier Leistung, Puls und Zonen.") + "</p>";
      return;
    }
    if (!state.sel || !list.some(function (a) { return a.id === state.sel; })) state.sel = list[0].id;
    var sig = list.length + ":" + list[0].id;
    if (sel.getAttribute("data-sig") !== sig) {
      sel.innerHTML = list.slice(0, 40).map(function (a) {
        return '<option value="' + esc(a.id) + '">' + esc(dayLabel(a.dt) + " · " + a.name + " · " + dur(a.mov)) + "</option>";
      }).join("");
      sel.setAttribute("data-sig", sig);
    }
    sel.value = state.sel;
    sel.hidden = false;

    var a = list.find(function (x) { return x.id === state.sel; });
    var e = state.rides[a.id], m = e.m, L = loadOf(a, c), tr = m.tr;
    var meta = '<span>' + dayLabel(a.dt) + " · " + hhmm(a.dt) + "</span>" +
      '<span class="cat"><span class="sw ' + a.cat + '"></span>' + kindLabel(a, m) + "</span>" +
      (a.route ? "<span>" + esc(a.route) + "</span>" : "") +
      '<a href="https://www.strava.com/activities/' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener">in Strava öffnen</a>';
    var kv = [];
    var distTxt = a.cat === "rad" && a.dist > 0 ? f1(a.dist) + " km" : (a.zwift && a.dist > 0 ? f1(a.dist) + " km in Zwift" : "");
    kv.push(["Dauer", dur(m.n), distTxt]);
    if (m.ap != null) kv.push(["Ø Leistung", f0(m.ap) + " W", c.kg ? f2(m.ap / c.kg) + " W/kg" : ""]);
    if (m.np) kv.push(["NP", f0(m.np) + " W", "normalisierte Leistung"]);
    if (L.IF) kv.push(["IF", f2(L.IF), "NP ÷ FTP " + f0(c.ftp) + " W"]);
    kv.push(["TSS", f0(L.tss), L.src === "power" ? "aus Watt" : L.src === "hr" ? "aus dem Puls" : "aus der Dauer geschätzt"]);
    if (m.kj) kv.push(["Arbeit", f0(m.kj) + " kJ", "≈ " + f0(m.kj) + " kcal verbrannt"]);
    if (m.hr) kv.push(["Ø Puls", f0(m.hr) + " bpm", "max " + f0(m.hrMax) + " bpm"]);
    if (m.ef) kv.push(["EF", f2(m.ef), "W pro Herzschlag ab Min. 5"]);
    if (m.drift != null) kv.push(["Drift", signedPct(m.drift), driftText(m.drift)]);
    if (m.cad) kv.push(["Trittfrequenz", f0(m.cad) + " U/min", "Ø beim Treten"]);
    if (m.vi) kv.push(["VI", f2(m.vi), m.vi <= 1.05 ? "sehr gleichmäßig" : m.vi <= 1.15 ? "gleichmäßig" : "wechselnd, z. B. Intervalle"]);
    if (m.pmax) kv.push(["Spitze", f0(m.pmax) + " W", "beste Sekunde"]);

    var hasP = !!(tr && tr.p && tr.p.some(function (v) { return v > 0; }));
    var hasH = !!(tr && tr.h && tr.h.some(function (v) { return v > 0; }));
    var zp = m.ph && c.pb ? Calc.zoneTime(m.ph, c.pb) : null;
    var zh = m.hh ? Calc.zoneTime(m.hh, c.hz.b) : null;
    body.innerHTML =
      '<div class="ride-head"><span class="name">' + esc(a.name) + '</span><div class="meta">' + meta + "</div></div>" +
      '<dl class="kv">' + kv.map(function (k) {
        return "<div><dt>" + k[0] + "</dt><dd>" + k[1] + (k[2] ? "<small>" + k[2] + "</small>" : "") + "</dd></div>";
      }).join("") + "</dl>" +
      (hasP ? '<div class="trace"><div class="trace-head"><h3>Leistung</h3><span class="small muted">Watt im 15-Sekunden-Schnitt' +
        (c.ftp ? ", Linie bei der FTP" : "") + '</span></div><div class="chart sm" id="ridePower"></div></div>' : "") +
      (hasH ? '<div class="trace"><div class="trace-head"><h3>Puls</h3><span class="small muted">bpm, grünes Band: deine Zone 2 (' +
        c.hz.lo + "–" + c.hz.hi + ')</span></div><div class="chart sm" id="rideHr"></div></div>' : "") +
      ((zp || zh) ? '<div class="grid2 even">' +
        (zp ? zoneBlock("Zeit in Leistungszonen", "", zp, PZ_NAMES, rangeLabels(c.pb, " W"), -1) : "") +
        (zh ? zoneBlock("Zeit in Pulszonen", "hrz", zh, HZ_NAMES, rangeLabels(c.hz.b, " bpm"), -1) : "") + "</div>" : "");
    if (hasP) drawTrace($("ridePower"), tr, "p", c);
    if (hasH) drawTrace($("rideHr"), tr, "h", c);
  }

  function traceTip(tr, i) {
    var html = "<b>Minute " + mmss(i * tr.s) + "</b>";
    if (tr.p) html += tipRow("line cur", "Leistung", tr.p[i] + " W");
    if (tr.h && tr.h[i] > 0) html += tipRow("line hr", "Puls", tr.h[i] + " bpm");
    if (tr.c && tr.c[i] > 0) html += tipRow("", "Trittfrequenz", tr.c[i] + " U/min");
    return html;
  }

  function drawTrace(box, tr, kind, c) {
    var vals = kind === "p" ? tr.p : tr.h;
    var n = vals.length;
    var f = frame(box, kind === "p" ? 170 : 130, { l: 40, r: 12, t: 12, b: 24 }, kind === "p" ? "Leistung im Verlauf" : "Puls im Verlauf");
    var m = f.m, lo, hi, i;
    if (kind === "p") {
      var mx = 50;
      for (i = 0; i < n; i++) mx = Math.max(mx, vals[i]);
      if (c.ftp) mx = Math.max(mx, c.ftp * 1.05);
      var st = niceStep(mx, 4);
      lo = 0; hi = Math.ceil(mx / st) * st;
    } else {
      var mn = 250, mx2 = 0;
      for (i = 0; i < n; i++) if (vals[i] > 0) { mn = Math.min(mn, vals[i]); mx2 = Math.max(mx2, vals[i]); }
      mn = Math.min(mn, c.hz.lo - 5);
      mx2 = Math.max(mx2, c.hz.hi + 5);
      lo = Math.floor(mn / 10) * 10; hi = Math.ceil(mx2 / 10) * 10;
    }
    var x = function (k) { return m.l + (n <= 1 ? f.iw / 2 : k / (n - 1) * f.iw); };
    var y = function (v) { return m.t + f.ih - (v - lo) / (hi - lo) * f.ih; };
    if (kind === "h") {
      svgEl("rect", { x: m.l, y: y(c.hz.hi), width: f.iw, height: y(c.hz.lo) - y(c.hz.hi), class: "f-good-band" }, f.svg);
    }
    yAxis(f, lo, hi, y, f0, 3);
    if (kind === "p") {
      svgEl("path", { d: "M" + x(0).toFixed(1) + "," + y(0) + linePath(vals, x, y, false).replace(/^M/, "L") + "L" + x(n - 1).toFixed(1) + "," + y(0) + "Z", class: "f-wash" }, f.svg);
      svgEl("path", { d: linePath(vals, x, y, false), class: "l-rad" }, f.svg);
      if (c.ftp && c.ftp <= hi) {
        svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(c.ftp), y2: y(c.ftp), class: "l-ref" }, f.svg);
        svgText("FTP " + f0(c.ftp) + " W", { x: f.W - m.r, y: y(c.ftp) - 5, "text-anchor": "end", class: "g-tick-strong" }, f.svg);
      }
    } else {
      svgEl("path", { d: linePath(vals, x, y, true), class: "l-hr" }, f.svg);
    }
    var totalMin = n * tr.s / 60;
    var tk = totalMin <= 20 ? 5 : totalMin <= 50 ? 10 : totalMin <= 100 ? 15 : totalMin <= 200 ? 30 : 60;
    for (var t = 0; t <= totalMin + 1e-9; t += tk) {
      var k = Math.min(n - 1, Math.round(t * 60 / tr.s));
      var anchor = t === 0 ? "start" : (x(k) > f.W - m.r - 20 ? "end" : "middle");
      svgText(t === 0 ? "0" : t + " min", { x: x(k), y: f.H - 6, "text-anchor": anchor, class: "g-tick" }, f.svg);
    }
    crosshair(f.svg, {
      n: n, xAt: x, top: m.t, bottom: m.t + f.ih, left: m.l, right: f.W - m.r, W: f.W, H: f.H,
      label: (kind === "p" ? "Leistung" : "Puls") + " im Verlauf. Pfeiltasten wandern durch die Fahrt.",
      html: function (k) { return traceTip(tr, k); },
      dots: function (k) {
        var v = vals[k];
        if (kind === "h" && !(v > 0)) return [];
        return [{ x: x(k), y: y(v), cls: kind === "p" ? "m-rad" : "m-hr" }];
      }
    });
  }

  function selectRide(id, scroll) {
    state.sel = id;
    var L = state.last;
    if (!L) return;
    renderDetail(L.c);
    var rows = $("rideTable").querySelectorAll("tr[data-id]");
    for (var i = 0; i < rows.length; i++) rows[i].classList.toggle("sel", rows[i].getAttribute("data-id") === id);
    if (scroll && curRoute !== "rad-fahrt") location.hash = "#rad-fahrt";
  }

  // ---------- Radeinheiten ----------
  function renderRideTable(c) {
    var list = state.acts.filter(isBike).slice(-14).reverse();
    if (!list.length) {
      $("rideTable").innerHTML = '<tbody><tr><td class="muted">Noch keine Radeinheit im Zeitraum.</td></tr></tbody>';
      return;
    }
    var h = '<thead><tr><th>Datum</th><th>Einheit</th><th class="num">Dauer</th><th class="num">Ø W</th><th class="num">NP</th><th class="num">IF</th>' +
      '<th class="num">TSS</th><th class="num">Ø Puls</th><th class="num">EF</th><th class="num">Drift</th></tr></thead><tbody>';
    list.forEach(function (a) {
      var e = state.rides[a.id], m = e && e.m;
      var loading = e && (e.st === "queued" || e.st === "loading");
      var L = a.counted ? loadOf(a, c) : null;
      var pick = a.counted && m && m.tr;
      var cls = (a.counted ? "" : "skipped") + (pick ? " pickable" : "") + (pick && state.sel === a.id ? " sel" : "");
      var sub = kindLabel(a, m) + (a.route ? " · " + a.route : "");
      var flags = a.flags.map(function (fl) { return '<span class="flag">' + esc(fl) + "</span>"; }).join("");
      var hrCell;
      if (loading) hrCell = '<span class="muted">…</span>';
      else if (e && e.st === "error") hrCell = '<span class="muted" title="' + esc(errText(e.err)) + '">?</span>';
      else if (m && m.hr) hrCell = f0(m.hr);
      else if (e && e.info && e.info.hrAvg) hrCell = f0(e.info.hrAvg);
      else if (e && e.info && !e.info.assumed && !e.info.hr) hrCell = '<span class="hr-no">kein Puls</span>';
      else hrCell = DASH;
      h += '<tr class="' + cls.trim() + '"' + (pick ? ' data-id="' + esc(a.id) + '" tabindex="0" aria-label="' + esc("Details zu " + a.name + " am " + dayLabel(a.dt)) + '"' : "") + ">" +
        '<td class="date">' + dayLabel(a.dt) + "<br>" + hhmm(a.dt) + "</td>" +
        '<td><a class="act-name" href="https://www.strava.com/activities/' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener">' + esc(a.name) + "</a><br>" +
        '<span class="cat"><span class="sw ' + a.cat + '"></span>' + esc(sub) + "</span>" + flags + "</td>" +
        '<td class="num">' + dur(a.mov) + "</td>" +
        '<td class="num">' + (m && m.ap != null ? f0(m.ap) : DASH) + "</td>" +
        '<td class="num">' + (m && m.np ? f0(m.np) : DASH) + "</td>" +
        '<td class="num">' + (L && L.IF ? f2(L.IF) : DASH) + "</td>" +
        '<td class="num">' + (!L ? DASH : loading ? '<span class="muted">…</span>' : f0(L.tss) + '<span class="src">' + srcMark(L.src) + "</span>") + "</td>" +
        '<td class="num">' + hrCell + "</td>" +
        '<td class="num">' + (m && m.ef ? f2(m.ef) : DASH) + "</td>" +
        '<td class="num">' + (m && m.drift != null ? signedPct(m.drift) : DASH) + "</td></tr>";
    });
    $("rideTable").innerHTML = h + "</tbody>";
  }

  // ---------- Leistungskurve ----------
  function renderCurve(c) {
    var data = curveData();
    var box = $("curveChart");
    var idx = [];
    for (var i = 0; i < Calc.DUR.length; i++) if (data.cur[i] || data.prev[i]) idx.push(i);
    if (!idx.length) {
      box.innerHTML = '<p class="empty">' + (pendingCount() ? "Fahrtdaten werden geladen …" : "Noch keine Fahrt mit Leistungsmesser in den letzten 12 Wochen.") + "</p>";
      $("curveLegend").innerHTML = "";
      $("curveBests").innerHTML = "";
      return;
    }
    var kg = state.curveKg && c.kg ? c.kg : null;
    var val = function (p) { return p ? (kg ? p.w / kg : p.w) : null; };
    var fmt = function (v) { return kg ? f2(v) : f0(v); };
    var u = kg ? " W/kg" : " W";
    var hasCur = data.cur.some(Boolean), hasPrev = data.prev.some(Boolean);
    $("curveLegend").innerHTML = (hasCur && hasPrev)
      ? '<span class="key"><span class="sw line cur"></span>letzte 6 Wochen</span><span class="key"><span class="sw line prev"></span>6 Wochen davor</span>'
      : (hasPrev ? '<span class="key"><span class="sw line prev"></span>vor 6 bis 12 Wochen (zuletzt keine Fahrt mit Watt)</span>' : "");

    var f = frame(box, 220, { l: 46, r: 14, t: 16, b: 26 }, "Leistungskurve");
    var m = f.m;
    var d0 = Calc.DUR[idx[0]], d1 = Calc.DUR[idx[idx.length - 1]];
    var single = d1 === d0;
    var lx = function (d) { return single ? m.l + f.iw / 2 : m.l + (Math.log(d) - Math.log(d0)) / (Math.log(d1) - Math.log(d0)) * f.iw; };
    var mx = 0;
    idx.forEach(function (k) { mx = Math.max(mx, val(data.cur[k]) || 0, val(data.prev[k]) || 0); });
    var ftpV = c.ftp ? (kg ? c.ftp / kg : c.ftp) : null;
    if (ftpV) mx = Math.max(mx, ftpV);
    var st = niceStep(mx * 1.05, 4), top = Math.ceil(mx * 1.05 / st) * st;
    var y = function (v) { return m.t + f.ih - v / top * f.ih; };
    yAxis(f, 0, top, y, kg ? function (v) { return f1(v); } : f0, 4);
    placeLabels(idx.map(function (k) { return { x: lx(Calc.DUR[k]), text: durLabel(Calc.DUR[k]) }; }), 8).forEach(function (l) {
      svgText(l.text, { x: l.x, y: f.H - 7, "text-anchor": l.anchor, class: "g-tick" }, f.svg);
    });
    if (ftpV && ftpV <= top) {
      svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(ftpV), y2: y(ftpV), class: "l-ref" }, f.svg);
      svgText("FTP " + fmt(ftpV) + u, { x: f.W - m.r, y: y(ftpV) - 5, "text-anchor": "end", class: "g-tick-strong" }, f.svg);
    }
    function series(arr, lineCls, dotCls) {
      var pts = idx.filter(function (k) { return arr[k]; });
      if (!pts.length) return;
      svgEl("path", { d: "M" + pts.map(function (k) { return lx(Calc.DUR[k]).toFixed(1) + "," + y(val(arr[k])).toFixed(1); }).join("L"), class: lineCls }, f.svg);
      pts.forEach(function (k) { svgEl("circle", { cx: lx(Calc.DUR[k]), cy: y(val(arr[k])), r: 4, class: dotCls }, f.svg); });
    }
    series(data.prev, "l-prev", "m-prev");
    series(data.cur, "l-rad", "m-rad");
    crosshair(f.svg, {
      n: idx.length, xAt: function (j) { return lx(Calc.DUR[idx[j]]); },
      top: m.t, bottom: m.t + f.ih, left: m.l, right: f.W - m.r, W: f.W, H: f.H,
      label: "Leistungskurve. Pfeiltasten wechseln die Dauer.",
      html: function (j) {
        var k = idx[j], cu = data.cur[k], pr = data.prev[k];
        return "<b>" + durLabel(Calc.DUR[k]) + "</b>" +
          (cu ? tipRow("line cur", "letzte 6 Wochen", fmt(val(cu)) + u) + '<div class="small muted">' + esc(dayLabel(cu.a.dt) + " · " + cu.a.name) + "</div>" : "") +
          (pr ? tipRow("line prev", "6 Wochen davor", fmt(val(pr)) + u) : "");
      },
      dots: function (j) {
        var k = idx[j], out = [];
        if (data.prev[k]) out.push({ x: lx(Calc.DUR[k]), y: y(val(data.prev[k])), cls: "m-prev" });
        if (data.cur[k]) out.push({ x: lx(Calc.DUR[k]), y: y(val(data.cur[k])), cls: "m-rad" });
        return out;
      }
    });
    $("curveBests").innerHTML = [5, 60, 300, 1200].map(function (d) {
      var k = Calc.DUR.indexOf(d), p = data.cur[k] || data.prev[k];
      return '<li><span class="k">' + durLabel(d) + '</span><span class="v">' + (p ? fmt(val(p)) + '<span class="small"> ' + u.trim() + "</span>" : "–") +
        '</span><span class="s">' + (p ? ddmm(p.a.dt) : d === 1200 ? "noch keine 20 min" : "–") + "</span></li>";
    }).join("");
  }

  // ---------- FTP & Zonen ----------
  function renderFtp(c) {
    var F = c.F, box = $("ftpBox");
    $("ftpHint").textContent = c.hz.src === "strava" ? "Pulszonen aus Strava" : "Pulszonen aus den Einstellungen";
    var hr = rangeLabels(c.hz.b, "");
    $("hzTable").innerHTML = "<caption>Pulszonen</caption><thead><tr><th>Zone</th><th class=\"num\">bpm</th></tr></thead><tbody>" +
      HZ_NAMES.map(function (nm, i) { return "<tr><td>" + (i === 1 ? "<b>Z2 " + nm + "</b>" : "Z" + (i + 1) + " " + nm) + '</td><td class="num">' + (i === 1 ? "<b>" + hr[i] + "</b>" : hr[i]) + "</td></tr>"; }).join("") + "</tbody>";
    if (!state.zones && !state.zonesFailed) { box.innerHTML = '<p class="empty">Wird geladen …</p>'; $("pzTable").innerHTML = ""; return; }
    if (!F.value) {
      box.innerHTML = '<p class="note">In Strava ist noch keine FTP hinterlegt. Mach den Ramp Test in Zwift, das Dashboard erkennt ihn am Namen und rechnet dann mit 75 % der besten Minute.</p>';
      $("pzTable").innerHTML = "";
      return;
    }
    var pill = F.src === "strava-est" ? '<span class="pill warn">geschätzt</span>' : '<span class="pill good">gemessen</span>';
    var html = '<div class="ftp-top"><span class="ftp-num">' + f0(F.value) + '<small>W</small></span><div class="ftp-side">' +
      (c.kg ? "<span><b>" + f2(F.value / c.kg) + " W/kg</b> bei " + f1(c.kg) + " kg</span>" : "") +
      "<span>" + pill + " " + esc(ftpSrcText(F)) + "</span></div></div>";
    var notes = [];
    if (F.src === "strava-est") {
      notes.push("Strava rechnet diese FTP nur aus Tempo, Gewicht und Höhenmetern hoch. Genau wird sie mit dem Ramp Test in Zwift: ausgeruht, nicht nach dem Beintag, mit Ventilator, bis nichts mehr geht. Das Dashboard erkennt die Fahrt am Namen „Ramp Test“ und nimmt 75 % der besten Minute als FTP.");
    }
    if ((F.src === "ramp" || F.src === "ftp20") && F.strava) {
      notes.push("In Strava stehen noch " + f0(F.strava) + " W. Trag " + f0(F.value) + " W unter Einstellungen → Meine Leistung ein, dann rechnet auch Strava mit den richtigen Zonen.");
    }
    if (F.src === "strava" && F.tests.length) {
      var t0 = F.tests[0];
      if (Math.abs(t0.value - F.value) / F.value > 0.03) {
        notes.push("Dein " + (t0.kind === "ramp" ? "Ramp Test" : "FTP-Test") + " am " + dayLabel(t0.act.dt) + " ergibt " + f0(t0.value) + " W, in Strava stehen " + f0(F.value) + " W.");
      }
    }
    var i1200 = Calc.DUR.indexOf(1200), b20 = null;
    bikes().forEach(function (a) {
      var e = state.rides[a.id];
      var v = e && e.m && e.m.mmp ? e.m.mmp[i1200] : null;
      if (v && (!b20 || v > b20.w)) b20 = { w: v, a: a };
    });
    if (b20 && F.src === "strava-est") notes.push("Beste 20 Minuten bisher: " + f0(b20.w) + " W am " + dayLabel(b20.a.dt) + " Waren die 20 Minuten richtig hart, liegt die FTP bei etwa " + f0(0.95 * b20.w) + " W.");
    var br = baseRides(c), lb = br[br.length - 1];
    if (lb) notes.push("Zone 2 im ERG-Modus: zuletzt " + f0(lb.m.sAp) + " W bei Ø " + f0(lb.m.sHr) + " bpm. Liegt der Puls dabei unter " + (c.hz.lo + 5) + ", geht es mit 5 W mehr.");
    else notes.push("Zone 2 im ERG-Modus: mit 90–95 W starten und nach 10–15 Minuten in 5-W-Schritten anpassen, bis der Puls bei " + (c.hz.lo + 5) + "–" + (c.hz.lo + 10) + " steht.");
    box.innerHTML = html + notes.map(function (t) { return '<p class="note">' + esc(t) + "</p>"; }).join("");
    var pr = rangeLabels(c.pb, "");
    $("pzTable").innerHTML = "<caption>Leistungszonen</caption><thead><tr><th>Zone</th><th class=\"num\">Watt</th><th class=\"num\">FTP</th></tr></thead><tbody>" +
      PZ_NAMES.map(function (nm, i) { return "<tr><td>Z" + (i + 1) + " " + nm + '</td><td class="num">' + pr[i] + '</td><td class="num">' + PZ_PCT[i] + "</td></tr>"; }).join("") + "</tbody>";
  }

  // ---------- Zone-2-Fortschritt ----------
  function renderBase(c) {
    var br = baseRides(c);
    var sumEl = $("baseSum"), box = $("baseChart"), list = $("baseList");
    if (!br.length) {
      sumEl.innerHTML = '<p class="note">' + (pendingCount() ? "Fahrtdaten werden geladen …" :
        "Noch keine Grundlagenfahrt. Fahr Zone 2 im ERG-Modus, mindestens 20 Minuten, besser 45 bis 60, mit Puls zwischen " + c.hz.lo + " und " + c.hz.hi +
        ". Ab der ersten Fahrt siehst du hier, ob du bei gleichem Puls mehr Watt trittst.") + "</p>";
      box.innerHTML = "";
      box.hidden = true;
      list.innerHTML = "";
      return;
    }
    box.hidden = false;
    var lb = br[br.length - 1], fb = br[0];
    var withDrift = br.filter(function (x) { return x.m.drift != null; });
    var ld = withDrift[withDrift.length - 1];
    sumEl.innerHTML = '<div class="form-sum">' +
      stat("Zone-2-Watt", f0(lb.m.sAp) + "<small>W</small>", "bei Ø " + f0(lb.m.sHr) + " bpm") +
      stat("EF", f2(lb.m.ef), br.length > 1 ? deltaPct(lb.m.ef / fb.m.ef - 1) + " seit " + ddmm(fb.a.dt) : "erste Messung") +
      stat("Drift", ld ? signedPct(ld.m.drift) : "–", ld ? "am " + ddmm(ld.a.dt) : "ab 40 min") + "</div>";

    var f = frame(box, 150, { l: 44, r: 14, t: 16, b: 24 }, "Effizienz der Grundlagenfahrten im Verlauf");
    var m = f.m;
    var t0 = Math.min(br[0].a.dt.getTime(), addDays(todayDate, -27).getTime()), t1 = addDays(todayDate, 1).getTime();
    var x = function (d) { return m.l + (d.getTime() - t0) / (t1 - t0) * f.iw; };
    var lo = Infinity, hi = -Infinity;
    br.forEach(function (b) { lo = Math.min(lo, b.m.ef); hi = Math.max(hi, b.m.ef); });
    var padv = Math.max(0.05, (hi - lo) * 0.25);
    lo = Math.max(0, Math.floor((lo - padv) * 20) / 20);
    hi = Math.ceil((hi + padv) * 20) / 20;
    var y = function (v) { return m.t + f.ih - (v - lo) / (hi - lo) * f.ih; };
    yAxis(f, lo, hi, y, function (v) { return f2(v); }, 3);
    for (var d = mondayOf(new Date(t0)); d.getTime() <= t1; d = addDays(d, 14)) {
      if (d.getTime() < t0) continue;
      svgText(ddmm(d), { x: x(d), y: f.H - 6, "text-anchor": "middle", class: "g-tick" }, f.svg);
    }
    if (br.length > 1) svgEl("polyline", { points: br.map(function (b) { return x(b.a.dt).toFixed(1) + "," + y(b.m.ef).toFixed(1); }).join(" "), class: "l-thin" }, f.svg);
    br.forEach(function (b, i) {
      var cx = x(b.a.dt), cy = y(b.m.ef);
      svgEl("circle", { cx: cx, cy: cy, r: 5, class: "m-rad" }, f.svg);
      var hit = svgEl("circle", { cx: cx, cy: cy, r: 12, class: "dot-hit", tabindex: "0",
        "aria-label": dayLabel(b.a.dt) + ": EF " + f2(b.m.ef) + ", " + f0(b.m.sAp) + " Watt bei " + f0(b.m.sHr) + " bpm" }, f.svg);
      bindTip(hit, "<b>" + esc(b.a.name) + "</b><br>" + dayLabel(b.a.dt) +
        tipRow("", "EF", f2(b.m.ef)) + tipRow("", "Ø Watt ab Min. 5", f0(b.m.sAp) + " W") + tipRow("", "Ø Puls ab Min. 5", f0(b.m.sHr) + " bpm") +
        (b.m.drift != null ? tipRow("", "Drift", signedPct(b.m.drift)) : "") + tipRow("", "Dauer", dur(b.m.n)));
      if (i === br.length - 1) svgText(f2(b.m.ef), { x: cx, y: cy - 10, "text-anchor": cx > f.W - 40 ? "end" : "middle", class: "g-val" }, f.svg);
    });
    list.innerHTML = br.slice(-5).reverse().map(function (b) {
      return '<li><span class="muted">' + dayLabel(b.a.dt) + "</span><span>" + f0(b.m.sAp) + " W bei " + f0(b.m.sHr) + " bpm · EF " + f2(b.m.ef) + "</span><span>" +
        (b.m.drift != null ? driftText(b.m.drift) : '<span class="small muted">' + dur(b.m.n) + "</span>") + "</span></li>";
    }).join("");
  }

  // ---------- Intensität pro Woche ----------
  function renderIntensity(c, weeks) {
    var box = $("intChart");
    var ws = weeks.filter(function (w) { return w.easy + w.mid + w.hard >= 600; });
    var showTable = !!state.tables["int"];
    if (!ws.length) {
      box.hidden = false;
      $("intTableWrap").hidden = true;
      box.innerHTML = '<p class="empty">' + (pendingCount() ? "Fahrtdaten werden geladen …" : "Noch keine Radeinheit mit Puls oder Watt.") + "</p>";
      return;
    }
    var t = '<table><thead><tr><th>Woche</th><th class="num">locker</th><th class="num">mittel</th><th class="num">hart</th><th class="num">Zeit mit Daten</th></tr></thead><tbody>';
    ws.slice().reverse().forEach(function (w) {
      var tot = w.easy + w.mid + w.hard;
      t += '<tr><td class="date">KW ' + w.kw + " · " + ddmm(w.mon) + '</td><td class="num">' + f0(w.easy / tot * 100) + ' %</td><td class="num">' + f0(w.mid / tot * 100) +
        ' %</td><td class="num">' + f0(w.hard / tot * 100) + ' %</td><td class="num">' + f1(tot / 3600) + " h</td></tr>";
    });
    $("intTableWrap").innerHTML = t + "</tbody></table>";
    box.hidden = showTable;
    $("intTableWrap").hidden = !showTable;
    if (showTable) return;

    var f = frame(box, 220, { l: 40, r: 8, t: 22, b: 28 }, "Anteil locker, mittel und hart pro Woche");
    var m = f.m;
    var y = function (p) { return m.t + f.ih - p * f.ih; };
    [0, 0.2, 0.4, 0.6, 0.8, 1].forEach(function (p) {
      svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(p), y2: y(p), class: p === 0 ? "g-axis" : "g-grid" }, f.svg);
      svgText(Math.round(p * 100) + " %", { x: m.l - 6, y: y(p) + 4, "text-anchor": "end", class: "g-tick" }, f.svg);
    });
    var band = f.iw / ws.length, bw = Math.min(24, band * 0.62);
    ws.forEach(function (w, i) {
      var tot = w.easy + w.mid + w.hard;
      var cx = m.l + band * i + band / 2, x0 = cx - bw / 2;
      var parts = [["int1", w.easy], ["int2", w.mid], ["int3", w.hard]].filter(function (p) { return p[1] > 0; });
      var acc = 0;
      parts.forEach(function (p, si) {
        var p0 = acc / tot, p1 = (acc + p[1]) / tot;
        acc += p[1];
        var isTop = si === parts.length - 1;
        var y0 = y(p0) - (si === 0 ? 0 : 1), y1 = y(p1) + (isTop ? 0 : 1);
        var hgt = Math.max(0.5, y0 - y1);
        if (isTop) svgEl("path", { d: topRounded(x0, y1, bw, hgt, 4), class: "f-" + p[0] }, f.svg);
        else svgEl("rect", { x: x0, y: y1, width: bw, height: hgt, class: "f-" + p[0] }, f.svg);
      });
      var isNow = w.mon.getTime() === thisMon.getTime();
      if (band >= 30 || isNow || (ws.length - 1 - i) % 2 === 0) {
        svgText((band >= 44 ? "KW " : "") + w.kw, { x: cx, y: f.H - 8, "text-anchor": "middle", class: isNow ? "g-tick-strong" : "g-tick" }, f.svg);
      }
      if (band >= 34) svgText(f1(tot / 3600) + " h", { x: cx, y: m.t - 8, "text-anchor": "middle", class: "g-tick" }, f.svg);
      var hit = svgEl("rect", { x: m.l + band * i, y: m.t, width: band, height: f.ih, class: "hit", tabindex: "0",
        "aria-label": "KW " + w.kw + ": " + f0(w.easy / tot * 100) + " Prozent locker, " + f0(w.mid / tot * 100) + " mittel, " + f0(w.hard / tot * 100) + " hart" }, null);
      f.svg.insertBefore(hit, f.svg.firstChild);
      bindTip(hit, "<b>KW " + w.kw + "</b> · " + ddmm(w.mon) + "–" + ddmm(addDays(w.mon, 6)) +
        tipRow("int1", "locker", f0(w.easy / tot * 100) + " % · " + dur(w.easy)) +
        tipRow("int2", "mittel", f0(w.mid / tot * 100) + " % · " + dur(w.mid)) +
        tipRow("int3", "hart", f0(w.hard / tot * 100) + " % · " + dur(w.hard)));
    });
    svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(GOAL_EASY), y2: y(GOAL_EASY), class: "l-ref" }, f.svg);
  }

  // ---------- Wochenvolumen ----------
  function renderVolume(weeks) {
    var box = $("volChart");
    var t = '<table><thead><tr><th>Woche</th><th class="num">draußen h</th><th class="num">indoor h</th><th class="num">Kraft h</th><th class="num">Laufen/Gehen h</th><th class="num">km draußen</th><th class="num">TSS</th></tr></thead><tbody>';
    weeks.slice().reverse().forEach(function (w) {
      t += '<tr><td class="date">KW ' + w.kw + " · " + ddmm(w.mon) + '</td><td class="num">' + f1(w.h.rad) + '</td><td class="num">' + f1(w.h.indoor) +
        '</td><td class="num">' + f1(w.h.kraft) + '</td><td class="num">' + f1(w.h.other) + '</td><td class="num">' + f0(w.km) + '</td><td class="num">' + f0(w.tss) + "</td></tr>";
    });
    $("volTableWrap").innerHTML = t + "</tbody></table>";
    var showTable = !!state.tables.vol;
    box.hidden = showTable;
    $("volTableWrap").hidden = !showTable;
    if (showTable) return;
    if (!weeks.length) { box.innerHTML = '<p class="empty">Noch keine Aktivitäten im Zeitraum.</p>'; return; }
    var f = frame(box, 250, { l: 34, r: 8, t: 22, b: 42 }, "Trainingsstunden pro Woche, gestapelt nach Sportart");
    var m = f.m;
    var totals = weeks.map(function (w) { return w.h.rad + w.h.indoor + w.h.kraft + w.h.other; });
    var maxV = Math.max(4, Math.max.apply(null, totals));
    var step = niceStep(maxV, 4);
    var top = Math.ceil(maxV / step) * step;
    var y = function (v) { return m.t + f.ih - (v / top) * f.ih; };
    var band = f.iw / weeks.length;
    var bw = Math.min(24, band * 0.62);
    yAxis(f, 0, top, y, function (v) { return f0(v) + " h"; }, 4);
    var showSub = band >= 46;
    var order = ["rad", "indoor", "kraft", "other"];
    weeks.forEach(function (w, i) {
      var cx = m.l + band * i + band / 2;
      var x = cx - bw / 2;
      var acc = 0;
      var segs = order.filter(function (k) { return w.h[k] > 0.001; });
      segs.forEach(function (k, si) {
        var y0 = y(acc), y1 = y(acc + w.h[k]);
        acc += w.h[k];
        var isTop = si === segs.length - 1;
        var gapTop = isTop ? 0 : 1, gapBot = si === 0 ? 0 : 1;
        var hgt = Math.max(0.5, (y0 - gapBot) - (y1 + gapTop));
        if (isTop) svgEl("path", { d: topRounded(x, y1 + gapTop, bw, hgt, 4), class: "f-" + k }, f.svg);
        else svgEl("rect", { x: x, y: y1 + gapTop, width: bw, height: hgt, class: "f-" + k }, f.svg);
      });
      var isNow = i === weeks.length - 1;
      if (band >= 30 || isNow || (weeks.length - 1 - i) % 2 === 0) {
        svgText((band >= 44 ? "KW " : "") + w.kw, { x: cx, y: f.H - m.b + 16, "text-anchor": "middle", class: isNow ? "g-tick-strong" : "g-tick" }, f.svg);
      }
      if (showSub) svgText(f0(w.tss) + " TSS", { x: cx, y: f.H - m.b + 32, "text-anchor": "middle", class: "g-tick" }, f.svg);
      if (isNow && totals[i] > 0) svgText(f1(totals[i]) + " h", { x: cx, y: y(totals[i]) - 6, "text-anchor": "middle", class: "g-val" }, f.svg);
      var hit = svgEl("rect", { x: m.l + band * i, y: m.t, width: band, height: f.ih, class: "hit", tabindex: "0",
        "aria-label": "KW " + w.kw + ": " + f1(totals[i]) + " Stunden, " + f0(w.tss) + " TSS" }, null);
      f.svg.insertBefore(hit, f.svg.firstChild);
      var rows = order.map(function (k) {
        return tipRow(k, CAT_LABEL[k], f1(w.h[k]) + " h");
      }).join("");
      bindTip(hit, "<b>KW " + w.kw + "</b> · " + ddmm(w.mon) + "–" + ddmm(addDays(w.mon, 6)) + rows +
        tipRow("", "Trainingslast Rad", f0(w.tss) + " TSS") +
        (w.km ? tipRow("", "Strecke draußen", f0(w.km) + " km · " + f0(w.hm) + " hm") : "") +
        (w.kraftN ? tipRow("", "Krafteinheiten", String(w.kraftN)) : ""));
    });
  }

  // ---------- Draußen: Ausdauer-Leiter und Tempo ----------
  function nextStep(maxKm) {
    for (var i = 0; i < LADDER.length; i++) if (maxKm < LADDER[i]) return LADDER[i];
    return null;
  }
  function renderLadder(acts) {
    var rides = acts.filter(isGpsRide);
    var box = $("ladder");
    if (!rides.length) { box.innerHTML = '<p class="empty">Noch keine Ausfahrt im Zeitraum.</p>'; return; }
    var longest = rides.reduce(function (mm, a) { return a.dist > mm.dist ? a : mm; }, rides[0]);
    var nxt = nextStep(longest.dist);
    var scaleMax = Math.max(100, Math.ceil(longest.dist / 10) * 10);
    var pct = function (km) { return (km / scaleMax * 100).toFixed(2) + "%"; };
    var stones = LADDER.map(function (s) {
      var cls = longest.dist >= s ? " done" : s === nxt ? " next" : "";
      return '<div class="stone' + cls + '" style="left:' + pct(s) + '"><div class="stone-post" title="' + s + " km" + (longest.dist >= s ? " geschafft" : "") + '">' + s + "</div>" +
        (s === nxt ? '<span class="stone-label">nächstes Ziel</span>' : "") + "</div>";
    }).join("");
    var longRides = rides.filter(function (a) { return a.dist >= 40; }).slice(-5).reverse();
    var list = longRides.length
      ? '<ul class="long-list">' + longRides.map(function (a) {
          return "<li><span class=\"muted\">" + dayLabel(a.dt) + "</span><span>" + f1(a.dist) + " km · " + f0(a.hm) + " hm</span><span class=\"muted\">" + f1(kmh(a)) + " km/h</span></li>";
        }).join("") + "</ul>"
      : '<p class="small muted">Noch keine Ausfahrt über 40 km in den letzten ' + WEEKS + " Wochen.</p>";
    box.innerHTML =
      '<div class="ladder-facts"><span>Längste Ausfahrt <b>' + f1(longest.dist) + " km</b> am " + ddmm(longest.dt) + "</span>" +
      (nxt ? "<span>Noch <b>" + f1(nxt - longest.dist) + " km</b> bis zur " + nxt + "-km-Stufe</span>" : "<span><b>100 km</b> geschafft</span>") + "</div>" +
      '<div class="road" role="img" aria-label="Längste Ausfahrt ' + f1(longest.dist) + ' km auf dem Weg zu 100 km"><div class="road-track"></div><div class="road-fill" style="width:' + pct(longest.dist) + '"></div>' + stones + "</div>" +
      '<p class="small muted">Ausfahrten ab 40 km</p>' + list;
  }

  function renderSpeed(acts) {
    var box = $("speedChart");
    var rides = acts.filter(isGpsRide);
    if (rides.length < 2) { box.innerHTML = '<p class="empty">Für einen Verlauf braucht es mindestens zwei Ausfahrten.</p>'; return; }
    var f = frame(box, 250, { l: 40, r: 12, t: 14, b: 28 }, "Durchschnittstempo je Ausfahrt über die Zeit");
    var m = f.m;
    var speeds = rides.map(kmh);
    var lo = Math.floor(Math.min.apply(null, speeds) - 1), hi = Math.ceil(Math.max.apply(null, speeds) + 1);
    var t0 = mondayOf(rides[0].dt).getTime(), t1 = addDays(todayDate, 1).getTime();
    var x = function (d) { return m.l + (d.getTime() - t0) / (t1 - t0) * f.iw; };
    var y = function (v) { return m.t + f.ih - (v - lo) / (hi - lo) * f.ih; };
    var step = niceStep(hi - lo, 5);
    for (var k = Math.ceil(lo / step); k * step <= hi + 1e-9; k++) {
      var v = k * step;
      svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(v), y2: y(v), class: "g-grid" }, f.svg);
      svgText(f0(v), { x: m.l - 6, y: y(v) + 4, "text-anchor": "end", class: "g-tick" }, f.svg);
    }
    svgText("km/h", { x: m.l - 6, y: m.t - 2, "text-anchor": "end", class: "g-tick" }, f.svg);
    svgEl("line", { x1: m.l, x2: f.W - m.r, y1: m.t + f.ih, y2: m.t + f.ih, class: "g-axis" }, f.svg);
    var weeksSpan = (t1 - t0) / (7 * 86400000);
    var every = Math.max(1, Math.ceil(52 / (f.iw / weeksSpan)));
    var wi = 0;
    for (var d = new Date(t0); d.getTime() <= t1; d = addDays(d, 7), wi++) {
      if (wi % every) continue;
      svgText(ddmm(d), { x: x(d), y: f.H - 8, "text-anchor": "middle", class: "g-tick" }, f.svg);
    }
    var avgs = rides.map(function (a, i) {
      var win = rides.slice(Math.max(0, i - 4), i + 1);
      var km = win.reduce(function (s, r) { return s + r.dist; }, 0);
      var h = win.reduce(function (s, r) { return s + r.mov; }, 0) / 3600;
      return km / h;
    });
    var pts = rides.map(function (a, i) { return [x(a.dt), y(avgs[i])]; });
    svgEl("polyline", { points: pts.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" "), class: "avg-line" }, f.svg);
    var lastAvg = pts[pts.length - 1];
    rides.forEach(function (a, i) {
      var hill = a.hm / a.dist >= HILLY;
      var cx = x(a.dt), cy = y(speeds[i]);
      svgEl("circle", { cx: cx, cy: cy, r: 5, class: hill ? "dot-hill" : "dot-flat" }, f.svg);
      var hit = svgEl("circle", { cx: cx, cy: cy, r: 11, class: "dot-hit", tabindex: "0",
        "aria-label": dayLabel(a.dt) + ": " + f1(speeds[i]) + " km/h auf " + f1(a.dist) + " km" }, f.svg);
      bindTip(hit, "<b>" + esc(a.name) + "</b><br>" + dayLabel(a.dt) + " · " + hhmm(a.dt) +
        tipRow("", "Tempo", f1(speeds[i]) + " km/h") +
        tipRow("", "Strecke", f1(a.dist) + " km · " + dur(a.mov)) +
        tipRow("", "Höhenmeter", f0(a.hm) + " hm (" + f1(a.hm / a.dist) + " pro km)"));
    });
    svgText("Ø " + f1(avgs[avgs.length - 1]) + " km/h", { x: lastAvg[0] - 10, y: lastAvg[1] - 12, "text-anchor": "end", class: "g-val" }, f.svg);
  }

  // ---------- Datenqualität ----------
  function renderQuality(acts) {
    var flagged = acts.filter(function (a) { return a.flags.length; }).reverse();
    if (!flagged.length) { $("qual").innerHTML = '<li><span class="pill good">alles sauber</span></li>'; return; }
    var skipped = acts.filter(function (a) { return !a.counted; }).length;
    var html = '<li><span class="when">' + flagged.length + (flagged.length === 1 ? " Eintrag" : " Einträge") + '</span><span class="muted">' +
      (skipped ? skipped + " davon zählen nicht mit. In Strava löschen, dann stimmen auch die Jahreszahlen." : "Alle zählen mit, bitte trotzdem prüfen.") + "</span></li>";
    flagged.forEach(function (a) {
      html += '<li><span class="when">' + dayLabel(a.dt) + "</span><span>" +
        '<a href="https://www.strava.com/activities/' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener">' + esc(a.name) + "</a>: " +
        esc(a.flags.join("; ")) + "</span></li>";
    });
    $("qual").innerHTML = html;
  }

  // ---------- VO2max ----------
  var VO2_LO = 25, VO2_HI = 60;
  var VO2_NORM = [         // Männer 20–29, Perzentile des Cooper Institute
    { from: 25, to: 41.7, name: "schwach", pct: "unter dem 40. Perzentil", cls: "seq1" },
    { from: 41.7, to: 45.4, name: "ausreichend", pct: "40. bis 60. Perzentil", cls: "seq2" },
    { from: 45.4, to: 51.1, name: "gut", pct: "60. bis 80. Perzentil", cls: "seq3" },
    { from: 51.1, to: 55.4, name: "ausgezeichnet", pct: "80. bis 95. Perzentil", cls: "seq4" },
    { from: 55.4, to: 60, name: "hervorragend", pct: "ab dem 95. Perzentil", cls: "seq5" }
  ];
  function fNum(n) { return n.toLocaleString("de-DE", { maximumFractionDigits: 1 }); }
  function normRange(n, i) {
    if (i === 0) return "unter " + f1(n.to);
    if (i === VO2_NORM.length - 1) return "ab " + f1(n.from);
    return f1(n.from) + "–" + f1(Math.round((n.to - 0.1) * 10) / 10);
  }
  function normFor(v) {
    for (var i = 0; i < VO2_NORM.length; i++) if (v < VO2_NORM[i].to) return VO2_NORM[i];
    return VO2_NORM[VO2_NORM.length - 1];
  }
  function vo2At(watt, kg) { return 10.8 * watt / kg + 7; }
  function vo2Candidates() {
    if (!state.acts) return [];
    return state.acts.filter(function (a) { return a.counted && a.cat === "indoor"; }).slice(-VO2_RIDES).reverse();
  }
  function vo2State(a) {
    var e = state.rides[a.id];
    if (!e || e.st === "queued" || e.st === "loading") return "pending";
    if (e.st === "error") return { kind: "error", code: e.err };
    if (!e.info || !e.info.pw || !e.info.hr) return { kind: "none", reason: !e.info ? "keine Daten" : (!e.info.pw ? "ohne Leistungsmesser" : "ohne Puls") };
    if (!e.m || !e.m.vo2) return { kind: "none", reason: "Fahrtdaten unvollständig" };
    return e.m.vo2;
  }
  function evalRide(st, kg, hrMax) {
    if (st.p1 && st.p5 && st.peak >= 0.9 * hrMax && st.hrAfter1 >= 0.9 * hrMax && st.p5 >= 0.75 * st.p1) {
      return { kind: "max", value: vo2At(st.p1, kg) };
    }
    if (st.to - st.from < 360) return { kind: "skip", reason: "kürzer als 12 min" };
    if (st.pm === null) return { kind: "skip", reason: "Puls lückenhaft" };
    if (st.pm < 40) return { kind: "skip", reason: "zu wenig Last" };
    if (st.hm < 115) return { kind: "skip", reason: "Puls zu niedrig für die Schätzung" };
    if (st.hm > 0.9 * hrMax) return { kind: "skip", reason: "Puls zu hoch für die Schätzung" };
    return {
      kind: "sub",
      value: vo2At(st.pm, kg) * (hrMax - HR_ZERO) / (st.hm - HR_ZERO),
      varied: st.cv !== null && st.cv > 0.15,
      shaky: st.hm < 125 || st.hm > 170
    };
  }
  function vo2Summary(c) {
    var kg = c.kg, hrMax = c.hrMax;
    var rows = vo2Candidates().map(function (a) {
      var s = vo2State(a);
      var r = (s && s.kind === "stats" && kg) ? evalRide(s, kg, hrMax) : null;
      return { act: a, s: s, r: r };
    });
    var pending = rows.filter(function (x) { return x.s === "pending"; }).length;
    var maxRow = rows.find(function (x) { return x.r && x.r.kind === "max"; });
    var subs = rows.filter(function (x) { return x.r && x.r.kind === "sub"; }).slice(0, 3);
    var value = null, kind = null, used = [];
    if (maxRow) { value = maxRow.r.value; kind = "max"; used = [maxRow]; }
    else if (subs.length) {
      var vals = subs.map(function (x) { return x.r.value; }).sort(function (p, q) { return p - q; });
      var mid = Math.floor(vals.length / 2);
      value = vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
      kind = "sub";
      used = subs;
    }
    var spread = kind === "max" ? 0.07 : 0.12;
    return { rows: rows, pending: pending, value: value, kind: kind, used: used, kg: kg, hrMax: hrMax,
      lo: value !== null ? value * (1 - spread) : null, hi: value !== null ? value * (1 + spread) : null };
  }
  function rideBasis(row) {
    var s = row.s, r = row.r, a = row.act;
    var mins = "Minute " + Math.round(s.from / 60) + "–" + Math.round(s.to / 60);
    if (r.kind === "max") {
      return "Aus „" + esc(a.name) + "“ am " + dayLabel(a.dt) + ": beste Minute " + f0(s.p1) + " W bei bis zu " + f0(s.peak) + " bpm.";
    }
    var t = "Aus „" + esc(a.name) + "“ am " + dayLabel(a.dt) + ": Ø " + f0(s.pm) + " W bei Ø " + f0(s.hm) + " bpm (" + mins + ").";
    if (r.varied) t += " Die Last wechselte (Intervalle), deshalb nur ein grober Wert.";
    if (r.shaky) t += " Der Puls lag außerhalb von 125–170, dem besten Bereich für diese Schätzung.";
    return t;
  }
  function renderVo2(c) {
    var sum = vo2Summary(c);
    var valEl = $("vo2Value"), subEl = $("vo2Sub"), basisEl = $("vo2Basis"), tipEl = $("vo2Tip");
    var unitHtml = '<span class="vo2-unit">ml/kg/min</span>';
    tipEl.textContent = "";
    if (sum.value !== null) {
      var nm = normFor(sum.value);
      valEl.innerHTML = '<span class="vo2-num">≈ ' + f0(sum.value) + "</span>" + unitHtml;
      subEl.innerHTML = (sum.kind === "max" ? '<span class="pill good">Maximaltest</span>' : '<span class="pill warn">grob geschätzt</span>') +
        "Spanne " + f0(sum.lo) + "–" + f0(sum.hi) + "<br>" +
        "Absolut " + f1(sum.value * sum.kg / 1000) + " l/min<br>" +
        "Einordnung: <b>" + nm.name + "</b> (" + nm.pct + ")";
      basisEl.innerHTML = sum.used.length === 1 ? rideBasis(sum.used[0]) : "Median aus den letzten " + sum.used.length + " Fahrten mit Watt und Puls.";
      if (sum.kind !== "max") {
        tipEl.textContent = "Genauer wird es mit dem Ramp Test in Zwift: ausgeruht, mit Ventilator, bis nichts mehr geht. Danach rechnet das Dashboard automatisch mit deiner besten Minute und übernimmt auch die FTP.";
      }
    } else {
      var cands = sum.rows;
      var errs = cands.filter(function (x) { return x.s && x.s.kind === "error"; });
      var withData = cands.filter(function (x) { return x.s && x.s.kind === "stats"; });
      var skip = withData.find(function (x) { return x.r && x.r.kind === "skip"; });
      var msg;
      if (sum.pending > 0) msg = "Fahrtdaten werden geladen …";
      else if (!sum.kg && withData.length) msg = state.profileFailed ? "Dein Gewicht konnte nicht aus Strava geladen werden. Später über „Aktualisieren“ noch einmal versuchen." : state.profile ? "Für die Rechnung fehlt dein Gewicht in Strava." : "Profil wird geladen …";
      else if (!cands.length) msg = "Noch keine Indoor-Fahrt in den letzten " + WEEKS + " Wochen.";
      else if (errs.length && !withData.length) msg = errText(errs[0].s.code);
      else if (!withData.length) msg = "Noch keine Indoor-Fahrt mit Leistungsmesser und Puls. Fahr eine Einheit auf dem Kickr mit Pulsmessung, dann erscheint hier die Schätzung.";
      else msg = "Keine der letzten Fahrten eignet sich (" + (skip ? skip.r.reason : "unklar") + "). Gut geeignet sind mindestens 15 Minuten gleichmäßig bei Puls 125–170.";
      var loading = sum.pending > 0 || (!sum.kg && withData.length && !state.profileFailed && !state.profile);
      valEl.innerHTML = loading ? '<span class="vo2-num skeleton">00</span>' + unitHtml : '<span class="vo2-num">–</span>' + unitHtml;
      subEl.textContent = msg;
      basisEl.textContent = "";
    }
    renderVo2Gauge(sum);
    renderVo2Table(sum);
  }
  function hRect(x, y, w, h, rl, rr) {
    return "M" + (x + rl) + "," + y + "H" + (x + w - rr) +
      (rr ? "Q" + (x + w) + "," + y + " " + (x + w) + "," + (y + rr) : "") +
      "V" + (y + h - rr) +
      (rr ? "Q" + (x + w) + "," + (y + h) + " " + (x + w - rr) + "," + (y + h) : "") +
      "H" + (x + rl) +
      (rl ? "Q" + x + "," + (y + h) + " " + x + "," + (y + h - rl) : "") +
      "V" + (y + rl) +
      (rl ? "Q" + x + "," + y + " " + (x + rl) + "," + y : "") + "Z";
  }
  function renderVo2Gauge(sum, boxId, legendId) {
    var box = $(boxId || "vo2Gauge");
    box.innerHTML = "";
    var W = Math.max(280, box.clientWidth || 420), H = 96;
    var ml = 12, mr = 12, iw = W - ml - mr;
    var x = function (v) { return ml + (Math.min(VO2_HI, Math.max(VO2_LO, v)) - VO2_LO) / (VO2_HI - VO2_LO) * iw; };
    var ty = 46, th = 16;
    var has = sum && sum.value !== null;
    var label = has
      ? "VO2max etwa " + f0(sum.value) + " ml/kg/min, Spanne " + f0(sum.lo) + " bis " + f0(sum.hi) + ", Einordnung " + normFor(sum.value).name
      : "Skala zur Einordnung der VO2max, Männer 20 bis 29";
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img", "aria-label": label }, box);
    VO2_NORM.forEach(function (n, i) {
      var first = i === 0, last = i === VO2_NORM.length - 1;
      var xa = x(n.from) + (first ? 0 : 1), xb = x(n.to) - (last ? 0 : 1);
      svgEl("path", { d: hRect(xa, ty, Math.max(1, xb - xa), th, first ? 4 : 0, last ? 4 : 0), class: "g-" + n.cls }, svg);
      var hit = svgEl("rect", { x: x(n.from), y: ty - 4, width: x(n.to) - x(n.from), height: th + 8, class: "g-hit", tabindex: "0",
        "aria-label": n.name + ": " + normRange(n, i) + " ml/kg/min" }, svg);
      bindTip(hit, "<b>" + n.name + "</b><br>" + normRange(n, i) + " ml/kg/min<br>" + n.pct + " der Männer von 20 bis 29");
    });
    var ticks = [VO2_LO].concat(VO2_NORM.slice(1).map(function (n) { return n.from; }), [VO2_HI]);
    var lastX = -Infinity;
    ticks.forEach(function (v, i) {
      var tx = x(v), isLast = i === ticks.length - 1;
      if (i > 0 && !isLast && tx - lastX < 30) return;
      if (isLast && tx - lastX < 26) return;
      var anchor = i === 0 ? "start" : (isLast ? "end" : "middle");
      svgText(fNum(v), { x: tx, y: ty + th + 18, "text-anchor": anchor, class: "g-tick" }, svg);
      lastX = tx;
    });
    if (has) {
      var cx = x(sum.value), cy = 28;
      var r0 = x(sum.lo), r1 = x(sum.hi);
      svgEl("rect", { x: r0, y: cy - 3, width: Math.max(2, r1 - r0), height: 6, rx: 3, class: "g-range" }, svg);
      svgEl("line", { x1: cx, x2: cx, y1: cy, y2: ty + th + 3, class: "g-halo" }, svg);
      svgEl("line", { x1: cx, x2: cx, y1: cy, y2: ty + th + 3, class: "g-marker" }, svg);
      svgEl("circle", { cx: cx, cy: cy, r: 6, class: "g-dot" }, svg);
      var anchor2 = cx < 44 ? "start" : (cx > W - 44 ? "end" : "middle");
      svgText("≈ " + f0(sum.value), { x: anchor2 === "start" ? Math.max(0, cx - 6) : anchor2 === "end" ? Math.min(W, cx + 6) : cx, y: 13, "text-anchor": anchor2, class: "g-val-lg" }, svg);
      var hit2 = svgEl("circle", { cx: cx, cy: cy, r: 13, class: "dot-hit", tabindex: "0", "aria-label": "Deine Schätzung: etwa " + f0(sum.value) + " ml/kg/min" }, svg);
      bindTip(hit2, "<b>Deine VO2max</b><br>etwa " + f0(sum.value) + " ml/kg/min" +
        tipRow("", "Spanne", f0(sum.lo) + "–" + f0(sum.hi)) +
        tipRow("", "Absolut", f1(sum.value * sum.kg / 1000) + " l/min") +
        tipRow("", "Grundlage", sum.basis || (sum.kind === "max" ? "Maximaltest" : "normale Fahrt")));
    }
    $(legendId || "vo2Legend").innerHTML = VO2_NORM.map(function (n, i) {
      return '<span class="key"><span class="sw ' + n.cls + '"></span>' + n.name + " " + normRange(n, i) + "</span>";
    }).join("");
  }
  function renderVo2Table(sum) {
    var rows = sum.rows.filter(function (x) { return !(x.s && x.s.kind === "none"); });
    var none = sum.rows.length - rows.length;
    var more = $("vo2More");
    more.hidden = none === 0;
    more.textContent = none ? none + (none === 1 ? " weitere Indoor-Einheit" : " weitere Indoor-Einheiten") + " ohne Leistungsmesser oder Puls, z. B. Spinning im Studio, zählen hier nicht." : "";
    if (!rows.length) {
      $("vo2Table").innerHTML = '<tbody><tr><td class="muted">Noch keine Indoor-Fahrt mit Watt und Puls in den letzten ' + WEEKS + " Wochen.</td></tr></tbody>";
      return;
    }
    var h = '<thead><tr><th>Datum</th><th>Einheit</th><th class="num">Watt</th><th class="num">Puls</th><th>Methode</th><th class="num">VO2max</th></tr></thead><tbody>';
    rows.forEach(function (x) {
      var a = x.act, s = x.s, r = x.r;
      var watt = "–", puls = "–", method, val = "–";
      if (s === "pending") { method = '<span class="muted">wird geladen …</span>'; }
      else if (s.kind === "error") { method = '<span class="muted">' + esc(errText(s.code)) + "</span>"; }
      else if (!r) { method = '<span class="muted">wartet auf das Gewicht</span>'; }
      else if (r.kind === "max") {
        watt = "beste Minute " + f0(s.p1); puls = "bis " + f0(s.peak);
        method = "Maximaltest"; val = f1(r.value);
      } else {
        if (s.pm !== null) { watt = "Ø " + f0(s.pm); puls = "Ø " + f0(s.hm); }
        if (r.kind === "sub") {
          method = "normale Fahrt, Min. " + Math.round(s.from / 60) + "–" + Math.round(s.to / 60) + (r.varied ? ", Intervalle" : "");
          val = f1(r.value);
        } else {
          method = '<span class="muted">nicht verwendet: ' + esc(r.reason) + "</span>";
        }
      }
      var used = sum.used.indexOf(x) >= 0;
      h += "<tr>" +
        '<td class="date">' + dayLabel(a.dt) + "</td>" +
        '<td><a class="act-name" href="https://www.strava.com/activities/' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener">' + esc(a.name) + "</a></td>" +
        '<td class="num">' + watt + "</td>" +
        '<td class="num">' + puls + "</td>" +
        "<td>" + method + "</td>" +
        '<td class="num' + (used ? " used" : "") + '">' + val + "</td></tr>";
    });
    $("vo2Table").innerHTML = h + "</tbody>";
  }
  function vo2Offline(text) {
    $("vo2Value").innerHTML = '<span class="vo2-num">–</span><span class="vo2-unit">ml/kg/min</span>';
    $("vo2Sub").textContent = text;
    $("vo2Table").innerHTML = '<tbody><tr><td class="muted">' + esc(text) + "</td></tr></tbody>";
  }

  // ---------- VO2max-Verlauf (seit Version 10) ----------
  // Alle gezählten Radeinheiten der letzten 12 Wochen: Ramp Tests (am Namen erkannt, wie auf Heute) und
  // andere Maximaltests als Messpunkte, normale Indoor-Fahrten als grobe Schätzung mit gleitendem Median aus 3.
  // Gerechnet mit dem aktuellen Gewicht aus Strava, wie die übrigen VO2max-Werte.
  function vo2History(c) {
    var out = { tests: [], est: [], pending: 0 };
    if (!state.acts) return out;
    if (!c.kg) { out.noKg = true; return out; }
    var ramps = {};
    rampTests(c).forEach(function (t) { ramps[t.act.id] = t; });
    state.acts.forEach(function (a) {
      if (!a.counted || !isBike(a)) return;
      var rt = ramps[a.id];
      if (rt) { out.tests.push({ act: a, value: rt.vo2, lite: rt.lite, map: rt.map, src: "ramp" }); return; }
      if (a.cat !== "indoor") return;
      var s = vo2State(a);
      if (s === "pending") { out.pending++; return; }
      if (!s || s.kind !== "stats") return;
      var r = evalRide(s, c.kg, c.hrMax);
      if (r.kind === "max") out.tests.push({ act: a, value: r.value, lite: false, map: s.p1, src: "max" });
      else if (r.kind === "sub") out.est.push({ act: a, value: r.value, s: s, r: r });
    });
    var byDate = function (p, q) { return p.act.dt - q.act.dt; };
    out.tests.sort(byDate);
    out.est.sort(byDate);
    out.est.forEach(function (e, i) {
      var v = out.est.slice(Math.max(0, i - 2), i + 1).map(function (x) { return x.value; }).sort(function (p, q) { return p - q; });
      var mid = Math.floor(v.length / 2);
      e.med = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
    });
    return out;
  }
  function vo2TestLabel(t) { return (t.lite ? "≥ " : "") + f1(t.value); }
  function vo2TestName(t) { return t.src === "ramp" ? (t.lite ? "Ramp Test Lite" : "Ramp Test") : "Maximaltest"; }

  function renderVo2Trend(c) {
    var box = $("vo2TrendChart"), sumEl = $("vo2TrendSum"), noteEl = $("vo2TrendNote");
    var h = vo2History(c);
    renderVo2Spark(h);
    var n = h.tests.length + h.est.length;
    if (!n) {
      var msg = h.noKg ? (state.profileFailed ? "Dein Gewicht konnte nicht aus Strava geladen werden." : state.profile ? "Für die Rechnung fehlt dein Gewicht in Strava." : "Profil wird geladen …") :
        (h.pending || pendingCount()) ? "Fahrtdaten werden geladen …" :
        "Noch kein Ramp Test und keine Indoor-Fahrt mit Watt und Puls in den letzten " + WEEKS + " Wochen.";
      box.innerHTML = '<p class="empty">' + esc(msg) + "</p>";
      sumEl.innerHTML = "";
      sumEl.hidden = true;
      noteEl.textContent = "";
      return;
    }
    var last = h.tests[h.tests.length - 1] || null, prev = h.tests[h.tests.length - 2] || null;
    var lastE = h.est[h.est.length - 1] || null;
    var cur = last ? last.value : lastE.med;
    sumEl.hidden = false;
    var gs = function (k, v, sub) { return '<div class="gstat"><span class="k">' + k + '</span><span class="v">' + v + '</span><span class="s">' + (sub || "&nbsp;") + "</span></div>"; };
    sumEl.innerHTML =
      (last ? gs("Letzter Test", vo2TestLabel(last), ddmm(last.act.dt) + (prev ? ", " + signed1(last.value - prev.value) : ""))
            : gs("Geschätzt", "≈ " + f0(lastE.med), "noch kein Test")) +
      gs("Seit Start", signed1(cur - START_VO2), "Start " + START_VO2) +
      gs("Bis zum Ziel", cur >= GOAL_VO2 ? "erreicht" : f1(GOAL_VO2 - cur), "Ziel " + GOAL_VO2);

    var f = frame(box, 230, { l: 34, r: 14, t: 18, b: 26 }, "VO2max im Verlauf der letzten " + WEEKS + " Wochen mit Start " + START_VO2 + " und Ziel " + GOAL_VO2);
    var m = f.m;
    var t0 = mondayOf(addDays(todayDate, -(WEEKS * 7 - 1))).getTime(), t1 = addDays(todayDate, 1).getTime();
    var x = function (d) { return m.l + (d.getTime() - t0) / (t1 - t0) * f.iw; };
    var vals = [START_VO2, GOAL_VO2];
    h.tests.forEach(function (t) { vals.push(t.value); });
    h.est.forEach(function (e) { vals.push(e.value); });
    var lo = Math.floor(Math.min.apply(null, vals) - 1), hi = Math.ceil(Math.max.apply(null, vals) + 1);
    if (hi - lo < 8) { var add = 8 - (hi - lo); lo -= Math.floor(add / 2); hi += Math.ceil(add / 2); }
    var y = function (v) { return m.t + f.ih - (v - lo) / (hi - lo) * f.ih; };
    yAxis(f, lo, hi, y, function (v) { return f0(v); }, 4);
    svgEl("line", { x1: m.l, x2: f.W - m.r, y1: m.t + f.ih, y2: m.t + f.ih, class: "g-axis" }, f.svg);
    var weeksSpan = (t1 - t0) / (7 * 86400000);
    var every = Math.max(1, Math.ceil(52 / (f.iw / weeksSpan)));
    var wi = 0;
    for (var d = new Date(t0); d.getTime() <= t1; d = addDays(d, 7), wi++) {
      if (wi % every) continue;
      svgText(ddmm(d), { x: x(d), y: f.H - 8, "text-anchor": "middle", class: "g-tick" }, f.svg);
    }
    // Start und Ziel
    svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(START_VO2), y2: y(START_VO2), class: "l-ref" }, f.svg);
    svgText("Start " + START_VO2, { x: f.W - m.r - 2, y: y(START_VO2) - 6, "text-anchor": "end", class: "g-band-label" }, f.svg);
    svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(GOAL_VO2), y2: y(GOAL_VO2), class: "l-goal" }, f.svg);
    svgText("Ziel " + GOAL_VO2, { x: f.W - m.r - 2, y: y(GOAL_VO2) - 6, "text-anchor": "end", class: "g-goal-label" }, f.svg);
    // Schätzungen aus normalen Fahrten
    if (h.est.length > 1) svgEl("polyline", { points: h.est.map(function (e) { return x(e.act.dt).toFixed(1) + "," + y(e.med).toFixed(1); }).join(" "), class: "l-est" }, f.svg);
    h.est.forEach(function (e) {
      var cx = x(e.act.dt), cy = y(e.value);
      svgEl("circle", { cx: cx, cy: cy, r: 3.5, class: "m-est" }, f.svg);
      var hit = svgEl("circle", { cx: cx, cy: cy, r: 10, class: "dot-hit", tabindex: "0",
        "aria-label": dayLabel(e.act.dt) + ": Schätzung etwa " + f0(e.value) + ", Median " + f1(e.med) }, f.svg);
      bindTip(hit, "<b>" + esc(e.act.name) + "</b><br>" + dayLabel(e.act.dt) +
        tipRow("est", "Schätzung", "≈ " + f0(e.value)) + tipRow("line est", "Median aus 3", f1(e.med)) +
        tipRow("", "Ø Watt / Puls", f0(e.s.pm) + " W · " + f0(e.s.hm) + " bpm") +
        (e.r.varied ? '<div class="small muted">Last wechselte, nur grob</div>' : ""));
    });
    // Tests
    if (h.tests.length > 1) svgEl("polyline", { points: h.tests.map(function (t) { return x(t.act.dt).toFixed(1) + "," + y(t.value).toFixed(1); }).join(" "), class: "l-rad" }, f.svg);
    h.tests.forEach(function (t, i) {
      var cx = x(t.act.dt), cy = y(t.value);
      svgEl("circle", { cx: cx, cy: cy, r: 5.5, class: t.lite ? "dot-hill" : "m-rad" }, f.svg);
      var anchor = cx > f.W - 44 ? "end" : cx < m.l + 30 ? "start" : "middle";
      svgText(vo2TestLabel(t), { x: cx, y: cy - 11, "text-anchor": anchor, class: "g-val g-halo" }, f.svg);
      var hit = svgEl("circle", { cx: cx, cy: cy, r: 12, class: "dot-hit", tabindex: "0",
        "aria-label": dayLabel(t.act.dt) + ": " + vo2TestName(t) + ", VO2max " + (t.lite ? "mindestens " : "") + f1(t.value) }, f.svg);
      bindTip(hit, "<b>" + esc(t.act.name) + "</b><br>" + dayLabel(t.act.dt) +
        tipRow(t.lite ? "ring" : "dot", vo2TestName(t), vo2TestLabel(t)) +
        (t.map ? tipRow("", "Beste Minute", f0(t.map) + " W") : "") +
        (i > 0 ? tipRow("", "Seit dem Test davor", signed1(t.value - h.tests[i - 1].value)) : "") +
        tipRow("", "Bis zum Ziel", t.value >= GOAL_VO2 ? "erreicht" : f1(GOAL_VO2 - t.value)));
    });
    var notes = ["Alle Werte mit deinem aktuellen Gewicht aus Strava (" + f1(c.kg) + " kg). Vergleichbar sind vor allem die Ramp Tests, die Schätzungen aus normalen Fahrten schwanken um etwa ±12 %."];
    if (!h.tests.length) notes.push("Noch kein Ramp Test in den letzten " + WEEKS + " Wochen. Ab dem ersten Test steht er hier als blauer Punkt.");
    noteEl.textContent = notes.join(" ");
  }

  // Kleiner Verlauf auf der VO2max-Karte (Heute): Tests als Linie (ohne Test der Median der Schätzungen), Ziel gestrichelt
  function renderVo2Spark(h) {
    var wrap = $("zielSpark");
    var pts = h.tests.length ? h.tests.map(function (t) { return { d: t.act.dt, v: t.value }; }) : h.est.map(function (e) { return { d: e.act.dt, v: e.med }; });
    if (pts.length < 2) { wrap.hidden = true; return; }
    wrap.hidden = false;
    $("zielSparkFrom").textContent = (h.tests.length ? "Ramp Tests" : "Geschätzt") + " seit " + ddmm(pts[0].d);
    $("zielSparkTo").textContent = "Ziel " + GOAL_VO2;
    var box = $("zielSparkChart");
    var f = frame(box, 56, { l: 2, r: 2, t: 8, b: 6 }, "VO2max-Verlauf: " + pts.map(function (p) { return ddmm(p.d) + " " + f1(p.v); }).join(", "));
    var m = f.m;
    var t0 = pts[0].d.getTime(), t1 = Math.max(todayDate.getTime(), pts[pts.length - 1].d.getTime(), t0 + 86400000);
    var x = function (d) { return m.l + 5 + (d.getTime() - t0) / (t1 - t0) * (f.iw - 10); };
    var vals = pts.map(function (p) { return p.v; }).concat([START_VO2, GOAL_VO2]);
    var lo = Math.min.apply(null, vals) - 0.5, hi = Math.max.apply(null, vals) + 0.5;
    var y = function (v) { return m.t + f.ih - (v - lo) / (hi - lo) * f.ih; };
    svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(GOAL_VO2), y2: y(GOAL_VO2), class: "l-goal" }, f.svg);
    svgEl("polyline", { points: pts.map(function (p) { return x(p.d).toFixed(1) + "," + y(p.v).toFixed(1); }).join(" "), class: h.tests.length ? "l-rad" : "l-est" }, f.svg);
    pts.forEach(function (p, i) {
      if (h.tests.length || i === pts.length - 1) svgEl("circle", { cx: x(p.d), cy: y(p.v), r: i === pts.length - 1 ? 4 : 3, class: h.tests.length ? "m-rad" : "m-est" }, f.svg);
    });
  }
  function vo2TrendOffline(text) {
    $("vo2TrendChart").innerHTML = '<p class="empty">' + esc(text) + "</p>";
    $("vo2TrendSum").innerHTML = "";
    $("vo2TrendSum").hidden = true;
    $("vo2TrendNote").textContent = "";
    $("zielSpark").hidden = true;
  }

  // ---------- VO2max-Ziel (Startseite) ----------
  // Gemessen wird mit dem Ramp Test in Zwift: beste Minute, VO2max = 10,8 × W/kg + 7 (ACSM, wie vo2At).
  var START_VO2 = CFG.start, GOAL_VO2 = CFG.goal, GOAL_WHEN = CFG.when;
  var RAMP_PLAN = CFG.tests;  // geplante Ramp Tests, danach Vorschlag 4 Wochen nach dem letzten Test
  $("zielGoal").textContent = "Ziel " + GOAL_VO2 + (GOAL_WHEN ? " bis " + GOAL_WHEN : "");
  $("zielStart").textContent = "Start " + START_VO2;
  $("zielEnd").textContent = "Ziel " + GOAL_VO2;
  $("zielBar").setAttribute("aria-valuemin", START_VO2);
  $("zielBar").setAttribute("aria-valuemax", GOAL_VO2);

  function dayStart(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function dayDiff(a, b) { return Math.round((dayStart(a) - dayStart(b)) / 86400000); }
  function signed1(n) {
    var r = Math.round(n * 10) / 10;
    if (r === 0) return "±0";
    return (r > 0 ? "+" : "−") + f1(Math.abs(r));
  }
  // Ramp Tests erkennt ftpTests() am Namen und kennt die beste Minute, neueste zuerst
  function rampTests(c) {
    return ftpTests().filter(function (t) { return t.kind === "ramp"; }).map(function (t) {
      return { act: t.act, map: t.base, lite: /lite/i.test(t.act.name), vo2: c.kg ? vo2At(t.base, c.kg) : null };
    });
  }
  function rampPending() {
    return (state.acts || []).some(function (a) {
      if (!a.counted || !isBike(a) || !/ramp[\s-]*test/i.test(a.name)) return false;
      var e = state.rides[a.id];
      return !e || e.st === "queued" || e.st === "loading";
    });
  }
  // Nächster Termin: der erste geplante Test, zu dem es noch keinen Ramp Test gibt (± 7 Tage)
  function nextRamp(tests) {
    for (var i = 0; i < RAMP_PLAN.length; i++) {
      var p = RAMP_PLAN[i].split("-"), d = new Date(+p[0], +p[1] - 1, +p[2]);
      var done = tests.some(function (t) { return Math.abs(dayDiff(t.act.dt, d)) <= 7; });
      if (!done) return { d: d, plan: true };
    }
    return tests.length ? { d: dayStart(addDays(tests[0].act.dt, 28)), plan: false } : null;
  }
  // html null = lädt noch (grauer Platzhalter)
  function setStat(id, html, sub, subCls) {
    var v = $(id), s = $(id + "Sub");
    if (html === null) {
      v.classList.add("skeleton");
      v.textContent = "000 W";
      s.className = "s";
      s.innerHTML = "&nbsp;";
      return;
    }
    v.classList.remove("skeleton");
    v.innerHTML = html;
    s.className = "s" + (subCls ? " " + subCls : "");
    s.innerHTML = sub || "&nbsp;";
  }
  function renderNext(tests) {
    var nx = nextRamp(tests);
    if (!nx) { setStat("zNext", "–", ""); return; }
    var dd = dayDiff(nx.d, todayDate);
    var when = dd === 0 ? "heute" : dd === 1 ? "morgen" : dd > 1 ? WD[nx.d.getDay()] + ", in " + dd + " Tagen" :
      "seit " + (-dd) + (dd === -1 ? " Tag" : " Tagen") + " fällig";
    setStat("zNext", ddmm(nx.d), (nx.plan ? "" : "Vorschlag, ") + when, dd < 0 ? "warn" : "");
  }
  function renderGoal(c) {
    var tests = rampTests(c), last = tests[0] || null, prev = tests[1] || null;
    var kgWait = !c.kg && !state.profile && !state.profileFailed;
    var v = null, pre = "", sub = "", loading = false;
    if (last && c.kg) {
      v = last.vo2;
      if (last.lite) {
        pre = "mindestens";
        // dayLabel endet mit dem Punkt des Datums, der zugleich den Satz beendet
        sub = "Ramp Test Lite am " + dayLabel(last.act.dt) + " Er endet bei 250 W, dein echter Wert liegt höher.";
      } else {
        sub = "Ramp Test am " + dayLabel(last.act.dt) +
          (prev ? ", " + signed1(last.vo2 - prev.vo2) + " seit " + ddmm(prev.act.dt) : "");
      }
    } else if (kgWait || (!last && rampPending())) {
      loading = true;
      sub = "Wird geladen …";
    } else if (!c.kg) {
      sub = state.profileFailed ? "Dein Gewicht konnte nicht aus Strava geladen werden. Später über „Aktualisieren“ noch einmal versuchen." :
        "Für die Rechnung fehlt dein Gewicht in Strava.";
    } else {
      var sum = vo2Summary(c);
      if (sum.value !== null) {
        v = sum.value;
        sub = sum.kind === "max" ? "Aus deinem letzten Maximaltest. Am besten vergleichbar ist der Ramp Test in Zwift." :
          "Grob geschätzt aus normalen Fahrten. Genau wird es mit dem Ramp Test in Zwift.";
      } else if (sum.pending > 0) {
        loading = true;
        sub = "Wird geladen …";
      } else {
        sub = "Noch kein Ramp Test in den letzten " + WEEKS + " Wochen. Fahr ihn in Zwift, dann steht hier dein Wert.";
      }
    }
    var unit = '<span class="gval-unit">ml/kg/min</span>';
    $("zielValue").innerHTML = v !== null ?
      (pre ? '<span class="gval-pre">' + pre + "</span>" : "") + '<span class="gval-num">' + f1(v) + "</span>" + unit :
      '<span class="gval-num' + (loading ? ' skeleton">00,0' : '">–') + "</span>" + unit;
    $("zielSub").textContent = sub;

    var bar = $("zielBar");
    var reached = v !== null && v >= GOAL_VO2;
    var pct = v === null ? 0 : Math.max(0, Math.min(1, (v - START_VO2) / (GOAL_VO2 - START_VO2)));
    var left = v === null ? "" : reached ? "Ziel erreicht" : "noch " + f1(GOAL_VO2 - v);
    $("zielFill").style.width = (pct * 100).toFixed(1) + "%";
    bar.classList.toggle("done", reached);
    $("zielLeft").textContent = left;
    if (v !== null) {
      bar.setAttribute("aria-valuenow", Math.max(START_VO2, Math.min(GOAL_VO2, Math.round(v * 10) / 10)));
      bar.setAttribute("aria-valuetext", "VO2max " + f1(v) + ", " + left);
    } else {
      bar.removeAttribute("aria-valuenow");
      bar.setAttribute("aria-valuetext", loading ? "wird geladen" : "noch kein Wert");
    }

    // Ziel für die beste Minute: die Leistung, die bei deinem Gewicht VO2max 40 ergibt, auf 5 W gerundet
    var mapGoal = c.kg ? Math.round((GOAL_VO2 - 7) * c.kg / 10.8 / 5) * 5 : null;
    var mapSub = mapGoal ? "Ziel ≈ " + f0(mapGoal) + " W" : "";
    if (last) setStat("zMap", f0(last.map) + "<small>W</small>", mapSub);
    else setStat("zMap", loading ? null : "–", mapSub);
    if (loading && !last) setStat("zFtp", null);
    else if (c.ftp) setStat("zFtp", f0(c.ftp) + "<small>W</small>", c.F.src === "strava-est" ? "von Strava geschätzt" : c.kg ? f2(c.ftp / c.kg) + " W/kg" : "");
    else setStat("zFtp", "–", "");
    renderNext(tests);
  }
  function goalOffline(text) {
    $("zielValue").innerHTML = '<span class="gval-num">–</span><span class="gval-unit">ml/kg/min</span>';
    $("zielSub").textContent = text;
    $("zielFill").style.width = "0";
    $("zielLeft").textContent = "";
    setStat("zMap", "–", "");
    setStat("zFtp", "–", "");
    renderNext([]);
  }

  // ---------- kleine Helfer für die neuen Bereiche ----------
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ohne Speicher */ } }
  function relDay(d) {
    var dd = dayDiff(todayDate, d);
    if (dd <= 0) return "heute";
    if (dd === 1) return "gestern";
    return "vor " + dd + " Tagen";
  }
  function longDate(d) {
    try { return d.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" }); } catch (e) { return dayLabel(d); }
  }
  function icoSvg(id) { return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#' + id + '"></use></svg>'; }
  var CHEV = '<svg class="chev ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#i-chev"></use></svg>';

  // ---------- Heute: Widgets ----------
  function renderWidgets(c, weeks, pm) {
    var fv = $("wFormVal"), fs = $("wFormSub");
    fv.classList.remove("skeleton");
    if (pm && pm.length) {
      var last = pm[pm.length - 1], fz = formZone(last.tsb);
      fv.textContent = signed(last.tsb);
      fs.innerHTML = '<span class="pill ' + fz.cls + '">' + fz.name + "</span><br>Fitness <b>" + f0(last.ctl) + "</b> · Ermüdung <b>" + f0(last.atl) + "</b>";
    } else {
      fv.textContent = "–";
      fs.textContent = "noch keine Radeinheit";
    }

    var w = weeks[weeks.length - 1], ks = kraftActs(), lastK = ks[ks.length - 1];
    var kv = $("wKraftVal");
    kv.classList.remove("skeleton");
    kv.innerHTML = w.kraftN + "<small>/ " + GOAL_KRAFT + " diese Woche</small>";
    var since = lastK ? dayDiff(todayDate, lastK.dt) : null;
    $("wKraftSub").innerHTML = !lastK ? "noch keine Einheit in " + WEEKS + " Wochen" :
      (since > 7 ? '<span class="pill warn">seit ' + since + " Tagen keine</span><br>" : "") +
      "zuletzt " + (since > 7 ? "am <b>" + ddmm(lastK.dt) + "</b>" : "<b>" + relDay(lastK.dt) + "</b>") + " · " + dur(lastK.mov);

    var list = bikes(), a = list[list.length - 1], box = $("wRideBody"), link = $("wRide");
    if (!a) {
      box.innerHTML = '<p class="w-sub">Noch keine Radeinheit in den letzten ' + WEEKS + " Wochen.</p>";
      link.removeAttribute("data-ride");
      return;
    }
    $("wRideIco").className = "w-ico " + (a.cat === "rad" ? "rad" : "indoor");
    var e = state.rides[a.id], m = e && e.m, L = loadOf(a, c);
    var pick = !!(m && m.tr);
    if (pick) link.setAttribute("data-ride", a.id); else link.removeAttribute("data-ride");
    var k = [];
    if (m && m.ap != null) k.push(["Ø Leistung", f0(m.ap) + "<small>W</small>"]);
    else if (a.cat === "rad" && a.dist > 0) k.push(["Strecke", f1(a.dist) + "<small>km</small>"]);
    else k.push(["Dauer", dur(a.mov)]);
    k.push(["TSS", f0(L.tss) + (L.src === "est" ? "<small>≈</small>" : "")]);
    var hr = m && m.hr ? m.hr : (e && e.info && e.info.hrAvg ? e.info.hrAvg : null);
    k.push(["Ø Puls", hr ? f0(hr) + "<small>bpm</small>" : "–"]);
    box.innerHTML = '<div style="display:grid;gap:12px"><div style="display:grid;gap:2px;min-width:0"><b style="font-size:var(--fs-row);overflow-wrap:anywhere">' + esc(a.name) + "</b>" +
      '<span class="w-sub">' + relDay(a.dt).replace(/^./, function (ch) { return ch.toUpperCase(); }) + " · " + dayLabel(a.dt) + " · " + dur(a.mov) + " · " + kindLabel(a, m) + "</span></div>" +
      '<div class="kpis">' + k.map(function (x) { return '<div><span class="k">' + x[0] + '</span><span class="v">' + x[1] + "</span></div>"; }).join("") + "</div></div>";
  }

  // ---------- Rad: letzte Fahrten und Menü mit Zusammenfassungen ----------
  function renderRadLast(c) {
    var list = bikes().slice(-4).reverse(), box = $("radLast");
    if (!list.length) {
      box.innerHTML = '<div class="row"><span class="row-text"><span class="row-t">Noch keine Radeinheit</span><span class="row-s plain">in den letzten ' + WEEKS + " Wochen</span></span></div>";
      return;
    }
    box.innerHTML = list.map(function (a) {
      var e = state.rides[a.id], m = e && e.m, L = loadOf(a, c);
      var loading = e && (e.st === "queued" || e.st === "loading");
      var pick = !!(m && m.tr);
      var end = loading ? '<span class="muted">…</span>' :
        (m && m.ap != null ? f0(m.ap) + " W<small>" + f0(L.tss) + " TSS</small>" :
          a.cat === "rad" && a.dist > 0 ? f1(a.dist) + " km<small>" + f1(kmh(a)) + " km/h</small>" : f0(L.tss) + " TSS<small>" + srcMark(L.src) + "</small>");
      var inner = '<span class="w-ico ' + (a.cat === "rad" ? "rad" : "indoor") + '">' + icoSvg("i-bike") + "</span>" +
        '<span class="row-text"><span class="row-t">' + esc(a.name) + '</span><span class="row-s plain">' + dayLabel(a.dt) + " · " + dur(a.mov) + " · " + kindLabel(a, m) + "</span></span>" +
        '<span class="row-end">' + end + "</span>";
      return pick
        ? '<a class="row" href="#rad-fahrt" data-ride="' + esc(a.id) + '">' + inner + CHEV + "</a>"
        : '<a class="row" href="https://www.strava.com/activities/' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener" aria-label="' + esc(a.name + " in Strava öffnen") + '">' + inner + CHEV + "</a>";
    }).join("");
  }
  function renderRadMenu(c, weeks, pm) {
    var w = weeks[weeks.length - 1];
    $("sumForm").textContent = pm && pm.length ? "Form " + signed(pm[pm.length - 1].tsb) + " · " + formZone(pm[pm.length - 1].tsb).name + " · Fitness " + f0(pm[pm.length - 1].ctl) : "noch keine Radeinheit";
    $("sumLeistung").textContent = c.ftp ? "FTP " + f0(c.ftp) + " W" + (c.kg ? " · " + f2(c.ftp / c.kg) + " W/kg" : "") + (c.F.src === "strava-est" ? " · geschätzt" : "") :
      (state.zones || state.zonesFailed ? "noch keine FTP" : "wird geladen");
    var zs = w.easy + w.mid + w.hard, br = baseRides(c);
    $("sumZone2").textContent = (zs >= 600 ? "Diese Woche " + f0(w.easy / zs * 100) + " % locker" : "Diese Woche noch ohne Puls oder Watt") +
      (br.length ? " · EF " + f2(br[br.length - 1].m.ef) : "");
    var tot = function (x) { return x.h.rad + x.h.indoor + x.h.kraft + x.h.other; };
    var prev = weeks.slice(0, -1).slice(-4);
    var avg = prev.length ? prev.reduce(function (s, x) { return s + tot(x); }, 0) / prev.length : null;
    $("sumUmfang").textContent = "Diese Woche " + f1(tot(w)) + " h" + (avg !== null ? " · Ø der Vorwochen " + f1(avg) + " h" : "");
    var vs = vo2Summary(c);
    $("sumVo2").textContent = vs.value !== null ? "≈ " + f0(vs.value) + " ml/kg/min · " + (vs.kind === "max" ? "aus einem Maximaltest" : "grob geschätzt") :
      (vs.pending ? "wird berechnet" : "noch keine Schätzung");
    var gps = state.acts.filter(isGpsRide);
    var longest = gps.reduce(function (mm, a) { return !mm || a.dist > mm.dist ? a : mm; }, null);
    $("sumDraussen").textContent = longest ? "Längste Ausfahrt " + f1(longest.dist) + " km · " + gps.length + (gps.length === 1 ? " Ausfahrt" : " Ausfahrten") : "noch keine Ausfahrt";
    var nb = bikes().length;
    $("sumFahrten").textContent = nb + (nb === 1 ? " Radeinheit" : " Radeinheiten") + " in " + WEEKS + " Wochen";
    var fl = state.acts.filter(function (a) { return a.flags.length; }).length;
    $("sumDaten").textContent = fl ? fl + (fl === 1 ? " Hinweis" : " Hinweise") + " zu deinen Aufzeichnungen" : "alles sauber";
  }

  // ---------- Meine Zonen: Zone 2 auf „Heute“ und auf der Seite „Meine Zonen“ ----------
  // Sekunden je Pulszone aller Radeinheiten ab einem Tag, aus dem sekundengenauen Pulsverlauf
  function zoneSecs(c, from) {
    var z = [0, 0, 0, 0, 0], n = 0;
    bikes().forEach(function (a) {
      if (a.dt < from) return;
      var e = state.rides[a.id], m = e && e.m;
      if (!m || !m.hh) return;
      var t = Calc.zoneTime(m.hh, c.hz.b);
      for (var i = 0; i < z.length; i++) z[i] += t[i] || 0;
      n++;
    });
    return { z: z, n: n, total: z[0] + z[1] + z[2] + z[3] + z[4] };
  }
  // Watt je Pulszone aus dem Fahrtverlauf (15-s-Schritte), ab Minute 5 und nur beim Treten (über 20 W)
  function wattByZone(c, from) {
    var buckets = [[], [], [], [], []], secs = [0, 0, 0, 0, 0];
    bikes().forEach(function (a) {
      if (a.dt < from) return;
      var e = state.rides[a.id], tr = e && e.m && e.m.tr;
      if (!tr || !tr.p || !tr.h || !tr.s) return;
      for (var i = Math.ceil(300 / tr.s); i < tr.p.length; i++) {
        var p = tr.p[i], h = tr.h[i], k = 0;
        if (!(p > 20) || !(h > 0)) continue;
        while (k < c.hz.b.length && h > c.hz.b[k]) k++;
        buckets[k].push(p);
        secs[k] += tr.s;
      }
    });
    return buckets.map(function (ps, k) {
      if (secs[k] < 300) return { sec: secs[k], med: null };
      ps.sort(function (x, y) { return x - y; });
      var q = function (f) { return ps[Math.round(f * (ps.length - 1))]; };
      return { sec: secs[k], med: q(0.5), lo: q(0.25), hi: q(0.75) };
    });
  }
  // Zone-2-Watt für den ERG-Modus: letzte Grundlagenfahrt, sonst der Median aus „Watt je Pulszone“
  function zone2Watt(c, wz) {
    var br = baseRides(c), lb = br[br.length - 1];
    if (lb) return { w: lb.m.sAp, hr: lb.m.sHr, a: lb.a, src: "base" };
    if (wz && wz[1] && wz[1].med != null) return { w: wz[1].med, lo: wz[1].lo, hi: wz[1].hi, src: "zone" };
    return null;
  }
  function round5(w) { return Math.round(w / 5) * 5; }
  // Pulszonen, die Strava gerade nutzt, zum Vergleich
  function stravaHr() {
    var z = state.zones;
    if (!z || !Array.isArray(z.heart_rate_zones) || z.heart_rate_zones.length < 5) return null;
    var hz = z.heart_rate_zones, b = [hz[0].max, hz[1].max, hz[2].max, hz[3].max];
    if (!b.every(function (x) { return typeof x === "number" && x > 0; })) return null;
    return { b: b, age: /age/i.test(String(z.heart_rate_zone_source || "")) };
  }
  function zoneHead(hz, sub) {
    return '<div class="w-val">' + hz.lo + "–" + hz.hi + "<small>bpm</small></div>" +
      '<p class="w-sub">zum Halten ' + (hz.lo + 5) + "–" + (hz.lo + 10) + " bpm" + (sub ? " · " + sub : "") + "</p>";
  }
  // Die Zone selbst steht auch ohne Live-Daten fest, deshalb sofort zeigen
  function zoneStatic(text) {
    var hz = hrZones();
    $("wZoneBody").innerHTML = '<div style="display:grid;gap:4px">' + zoneHead(hz, text) + "</div>";
    $("sumZonen").textContent = "Zone 2: " + hz.lo + "–" + hz.hi + " bpm";
  }
  try { zoneStatic("Watt und Wochenzeit werden geladen …"); } catch (e) { /* dann erscheint die Zone mit den Live-Daten */ }

  function renderZones(c) {
    var hz = c.hz, pend = pendingCount();
    var wk = zoneSecs(c, thisMon), w4 = zoneSecs(c, addDays(thisMon, -21));
    var wz = wattByZone(c, addDays(todayDate, -41)), z2 = zone2Watt(c, wz);
    var wTxt = z2 ? "≈ " + f0(round5(z2.w)) + "<small>W</small>" : "90–95<small>W</small>";
    var wSub = z2 ? (z2.src === "base" ? "bei Ø " + f0(z2.hr) + " bpm am " + ddmm(z2.a.dt) : "Median, Spanne " + f0(z2.lo) + "–" + f0(z2.hi) + " W") : "zum Start, dann nach Puls";

    // Heute: Widget
    var k = [
      ["Kickr (ERG)", wTxt, wSub],
      ["Diese Woche", wk.total ? dur(wk.z[1]) : "–", wk.total ? f0(wk.z[1] / wk.total * 100) + " % in Zone 2" : (pend ? "wird geladen" : "noch keine Fahrt mit Puls")],
      ["Zone 3", wk.total ? dur(wk.z[2]) : "–", (hz.hi + 1) + "–" + hz.b[2] + " bpm, mittelhart"]
    ];
    $("wZoneBody").innerHTML = '<div style="display:grid;gap:12px"><div style="display:grid;gap:4px">' + zoneHead(hz, "ganze Sätze sprechen geht noch") + "</div>" +
      '<div class="kpis">' + k.map(function (x) { return '<div><span class="k">' + x[0] + '</span><span class="v">' + x[1] + '</span><span class="s">' + x[2] + "</span></div>"; }).join("") + "</div></div>";
    $("sumZonen").textContent = "Zone 2: " + hz.lo + "–" + hz.hi + " bpm" + (z2 ? " · ≈ " + f0(round5(z2.w)) + " W auf dem Kickr" : "");

    // Meine Zonen: Zone 2 auf einen Blick
    var sv = stravaHr(), diff = !!sv && sv.b.join() !== hz.b.join();
    $("zHeroHint").textContent = hz.src === "strava" ? "Pulszonen aus Strava" : "aus den Einstellungen";
    var notes = ["Sprechtest: In Zone 2 gehen noch ganze Sätze. Die ersten 10–15 Minuten bewusst locker anfangen, der Puls läuft der Leistung hinterher."];
    if (hz.src !== "strava" && diff) {
      notes.push("Strava rechnet noch mit " + (sv.age ? "Zonen aus dem Alter" : "Standardzonen") + ", Zone 2 dort " + (sv.b[0] + 1) + "–" + sv.b[1] +
        " bpm. Alles über " + hz.hi + " ist für Grundlage schon zu hart. Trag in Strava unter Einstellungen → Meine Leistung eigene Pulszonen ein: Z1 bis " + hz.b[0] +
        ", Z2 " + hz.lo + "–" + hz.hi + ", Z3 " + (hz.b[1] + 1) + "–" + hz.b[2] + ", Z4 " + (hz.b[2] + 1) + "–" + hz.b[3] + ", Z5 ab " + (hz.b[3] + 1) +
        ". Dann übernimmt das Dashboard sie automatisch.");
    }
    if (c.pb && z2 && z2.w <= c.pb[0]) {
      notes.push("Nach deiner FTP von " + f0(c.ftp) + " W läge Zone 2 bei " + (c.pb[0] + 1) + "–" + c.pb[1] + " W, deine " + f0(round5(z2.w)) +
        " W wären dort schon Zone 1. Für die Grundlage gilt bei dir der Puls, nicht der Anteil an der FTP.");
    }
    $("zHero").innerHTML = '<div class="form-sum">' +
      stat("Puls", hz.lo + "–" + hz.hi + "<small>bpm</small>", "zum Halten " + (hz.lo + 5) + "–" + (hz.lo + 10)) +
      stat("Kickr (ERG)", wTxt, wSub) +
      stat("Zone 3 ab", (hz.hi + 1) + "<small>bpm</small>", "mittelhart, möglichst wenig") + "</div>" +
      notes.map(function (t) { return '<p class="note">' + esc(t) + "</p>"; }).join("");

    // Pulszonen, Strava zum Vergleich, Zeit in Zonen
    var hr = rangeLabels(hz.b, ""), sr = diff ? rangeLabels(sv.b, "") : null;
    var bold = function (i, s) { return i === 1 ? "<b>" + s + "</b>" : s; };
    $("zHrHint").textContent = sr ? "deine Zonen, Strava zum Vergleich" : (hz.src === "strava" ? "aus Strava" : "aus den Einstellungen");
    $("zHrTable").innerHTML = '<thead><tr><th>Zone</th><th class="num">' + (sr ? "deine" : "bpm") + "</th>" + (sr ? '<th class="num">Strava</th>' : "") + "</tr></thead><tbody>" +
      HZ_NAMES.map(function (nm, i) {
        return "<tr><td>" + bold(i, "Z" + (i + 1) + " " + nm) + '</td><td class="num">' + bold(i, hr[i]) + "</td>" + (sr ? '<td class="num">' + sr[i] + "</td>" : "") + "</tr>";
      }).join("") + "</tbody>";
    var lab = hr.map(function (s) { return s + " bpm"; });
    var blocks = zoneBlock("Zeit in Zonen diese Woche", "hrz", wk.z, HZ_NAMES, lab, -1) + zoneBlock("Letzte 4 Wochen", "hrz", w4.z, HZ_NAMES, lab, -1);
    $("zTime").innerHTML = blocks ? '<div class="grid2 even">' + blocks + "</div>" :
      '<p class="small muted">' + (pend ? "Fahrtdaten werden geladen …" : "In den letzten 4 Wochen keine Radeinheit mit Pulsverlauf.") + "</p>";

    // Watt je Pulszone
    var anyW = wz.some(function (x) { return x.med != null; });
    $("zPwTable").innerHTML = anyW ? '<thead><tr><th>Zone</th><th class="num">typisch</th><th class="num">Spanne</th><th class="num">Zeit</th></tr></thead><tbody>' +
      HZ_NAMES.map(function (nm, i) {
        var x = wz[i];
        return "<tr><td>" + bold(i, "Z" + (i + 1) + " " + nm) + '<br><span class="small muted">' + lab[i] + "</span></td>" +
          '<td class="num">' + (x.med != null ? bold(i, f0(x.med) + " W") : DASH) + "</td>" +
          '<td class="num">' + (x.med != null ? f0(x.lo) + "–" + f0(x.hi) + " W" : DASH) + "</td>" +
          '<td class="num">' + (x.sec ? dur(x.sec) : DASH) + "</td></tr>";
      }).join("") + "</tbody>" : "";
    $("zPwNote").textContent = anyW ? "Typisch ist der Median, die Spanne die mittlere Hälfte der Werte. Zone 4 und 5 sind aus Intervallen nur grob, weil der Puls der Leistung hinterherläuft." :
      (pend ? "Fahrtdaten werden geladen …" : "In den letzten 6 Wochen keine Fahrt mit Watt und Puls. Nach der nächsten Kickr-Fahrt mit Pulsgurt steht hier, wie viel Watt du in jeder Pulszone trittst.");
  }

  // ---------- Kraft ----------
  function kraftActs() { return (state.acts || []).filter(function (a) { return a.cat === "kraft" && a.counted; }); }
  function parseVal(v) {
    if (v == null) return null;
    if (typeof v === "number") return isFinite(v) ? { n: v, u: "", raw: String(v) } : null;
    var str = typeof v === "string" ? v : (v.value != null ? String(v.value) : (v.display != null ? String(v.display) : ""));
    str = str.trim();
    if (!str) return null;
    var t = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(str);
    if (t) return { n: t[3] != null ? (+t[1]) * 3600 + (+t[2]) * 60 + (+t[3]) : (+t[1]) * 60 + (+t[2]), u: "s", raw: str };
    var m = /(-?\d+(?:[.,]\d+)?)\s*([a-zA-ZäöüÄÖÜ]*)/.exec(str);
    if (!m) return null;
    return { n: parseFloat(m[1].replace(",", ".")), u: (m[2] || "").toLowerCase(), raw: str };
  }
  // Die Form der Sätze kennt das Dashboard nur aus der Beschreibung des Strava-Tools, deshalb wird defensiv gelesen
  function parseSet(s) {
    if (!s || typeof s !== "object") return null;
    var name = s.exercise_name || s.exercise || s.name || s.title || "";
    if (name && typeof name === "object") name = name.name || name.display_name || "";
    var mg = s.muscle_groups || s.targeted_muscle_groups || s.muscles || s.muscle_group || [];
    if (typeof mg === "string") mg = mg.split(/\s*[,;]\s*/);
    if (!Array.isArray(mg)) mg = [];
    mg = mg.map(function (x) { return typeof x === "string" ? x : (x && (x.name || x.display_name || x.muscle_group)) || ""; }).filter(Boolean);
    var w = parseVal(s.weight), r = parseVal(s.reps), d = parseVal(s.duration);
    var kg = w && w.n > 0 ? (/lb/.test(w.u) ? w.n * 0.45359237 : w.n) : null;
    var reps = r && r.n > 0 ? Math.round(r.n) : null;
    var sec = null;
    if (d && d.n > 0) sec = d.u === "min" ? d.n * 60 : d.u === "h" ? d.n * 3600 : d.n;
    return { name: String(name || "Übung").trim(), mg: mg, kg: kg, reps: reps, sec: sec };
  }
  function e1rm(kg, reps) {
    if (!kg || !reps || reps > 12) return null;
    return reps === 1 ? kg : kg * (1 + reps / 30);
  }
  function setText(s) {
    if (s.kg && s.reps) return f1(s.kg).replace(/,0$/, "") + " kg × " + s.reps;
    if (s.reps) return s.reps + " Wdh.";
    if (s.sec) return mmss(s.sec);
    return "–";
  }
  var MG_DE = { chest: "Brust", pectorals: "Brust", back: "Rücken", "upper back": "oberer Rücken", "lower back": "unterer Rücken", lats: "Latissimus",
    traps: "Trapez", trapezius: "Trapez", shoulders: "Schultern", delts: "Schultern", deltoids: "Schultern", biceps: "Bizeps", triceps: "Trizeps",
    forearms: "Unterarme", quads: "Quadrizeps", quadriceps: "Quadrizeps", hamstrings: "Beinbeuger", glutes: "Gesäß", calves: "Waden",
    abs: "Bauch", abdominals: "Bauch", core: "Rumpf", obliques: "seitlicher Bauch", adductors: "Adduktoren", abductors: "Abduktoren", legs: "Beine", arms: "Arme" };
  function muscleDe(g) {
    var k = String(g).toLowerCase().replace(/_/g, " ").trim();
    return MG_DE[k] || (k.charAt(0).toUpperCase() + k.slice(1));
  }
  var setsSig = null, setsRetried = false;
  function loadSets(refresh) {
    if (!mcp || !state.acts) return;
    var ids = kraftActs().map(function (a) { return a.id; }).slice(-40);
    if (!ids.length) { state.setsSt = "ok"; return; }
    var sig = ids.join(",");
    if (!refresh && sig === setsSig && state.setsSt !== "error" && Object.keys(state.sets).length >= ids.length) return;
    setsSig = sig;
    state.setsSt = "loading";
    var opts = { cache: { staleTime: 30 * 60000, gcTime: 86400000 } };
    if (refresh) opts.cache.refresh = true;
    mcp.callTool(SERVER, "get_strength_workout_details", { activity_ids: ids }, opts).then(function (res) {
      var p = payloadOf(res);
      var list = Array.isArray(p) ? p : (p && (p.workouts || p.activities || p.results || p.data)) || [];
      var map = {};
      list.forEach(function (wk) {
        if (!wk || wk.activity_id == null) return;
        var sets = wk.exercise_sets || wk.sets || [];
        map[String(wk.activity_id)] = Array.isArray(sets) ? sets.map(parseSet).filter(Boolean) : [];
      });
      state.sets = map;
      state.setsSt = "ok";
      state.setsErr = null;
      scheduleRender();
    }).catch(function (err) {
      var code = (err && err.code) || "upstream_error";
      if (err && err.retryable && !setsRetried) {
        setsRetried = true;
        setTimeout(function () { loadSets(true); }, Math.min(60000, (err.retryAfterMs || 0) + 2000 + Math.random() * 3000));
        return;
      }
      state.setsSt = "error";
      state.setsErr = code;
      scheduleRender();
    });
  }
  function kraftStats() {
    var acts = kraftActs();
    var withSets = acts.filter(function (a) { return (state.sets[a.id] || []).length; });
    var ex = {}, mgW = {}, mgP = {}, prevMon = addDays(thisMon, -7);
    withSets.forEach(function (a) {
      var by = {};
      state.sets[a.id].forEach(function (s) { (by[s.name] = by[s.name] || []).push(s); });
      Object.keys(by).forEach(function (n) {
        var arr = by[n], e = ex[n] || (ex[n] = { name: n, mg: [], sessions: [] });
        var best = null;
        arr.forEach(function (s) {
          s.mg.forEach(function (g) { if (e.mg.indexOf(g) < 0) e.mg.push(g); });
          var v = e1rm(s.kg, s.reps);
          if (v && (!best || v > best.e1)) best = { kg: s.kg, reps: s.reps, e1: v };
        });
        if (!best) {
          var top = arr.reduce(function (b, s) { return (s.kg || 0) > ((b && b.kg) || 0) ? s : b; }, null);
          if (top && top.kg) best = { kg: top.kg, reps: top.reps, e1: null };
        }
        e.sessions.push({ dt: a.dt, sets: arr.length, best: best, act: a });
      });
      var target = a.dt >= thisMon ? mgW : (a.dt >= prevMon ? mgP : null);
      if (target) state.sets[a.id].forEach(function (s) { s.mg.forEach(function (g) { target[g] = (target[g] || 0) + 1; }); });
    });
    return { acts: acts, withSets: withSets, ex: Object.keys(ex).map(function (k) { return ex[k]; }), mgW: mgW, mgP: mgP };
  }
  function renderKraft(c, weeks) {
    var w = weeks[weeks.length - 1], acts = kraftActs(), lastK = acts[acts.length - 1];
    var prev = weeks.slice(0, -1).slice(-4);
    var avgN = prev.length ? prev.reduce(function (s, x) { return s + x.kraftN; }, 0) / prev.length : null;
    drawRings($("kRing"), [{ pct: w.kraftN / GOAL_KRAFT, cls: "r-kraft" }], "Krafteinheiten diese Woche: " + w.kraftN + " von " + GOAL_KRAFT);
    $("kBig").innerHTML = w.kraftN + "<small>von " + GOAL_KRAFT + "</small>";
    var since = lastK ? dayDiff(todayDate, lastK.dt) : null, open = GOAL_KRAFT - w.kraftN;
    $("kBigSub").innerHTML = w.kraftN >= GOAL_KRAFT ? '<span class="pill good">Wochenziel erreicht</span>' :
      (since !== null && since > 7 ? '<span class="pill warn">seit ' + since + " Tagen keine Einheit</span><br>" : "") +
      "Noch " + open + (open === 1 ? " Einheit" : " Einheiten") + " bis zum Wochenziel";
    $("kWeekHint").textContent = "KW " + w.kw;
    $("kFacts").innerHTML =
      '<div><span class="k">Zeit</span><span class="v">' + (w.h.kraft > 0 ? dur(w.h.kraft * 3600) : "0 min") + "</span></div>" +
      '<div><span class="k">Ø der Vorwochen</span><span class="v">' + (avgN !== null ? f1(avgN) : "–") + "</span></div>" +
      '<div><span class="k">Zuletzt</span><span class="v">' + (lastK ? ddmm(lastK.dt) : "–") + "</span></div>";
    renderCal();
    drawKraftWeeks(weeks);
    renderKList();
    renderEx();
  }
  function renderCal() {
    var box = $("kCal"), byDay = {};
    (state.acts || []).forEach(function (a) { if (a.counted) { var k = ymd(a.dt); (byDay[k] = byDay[k] || []).push(a); } });
    box.style.gridTemplateColumns = "auto repeat(" + WEEKS + ", minmax(16px, 1fr))";
    var html = '<span class="wl">KW</span>';
    for (var wk = 0; wk < WEEKS; wk++) {
      var mon = addDays(startMon, wk * 7), isNow = mon.getTime() === thisMon.getTime();
      html += '<span class="wl' + (isNow ? " now" : "") + '">' + ((WEEKS - 1 - wk) % 2 === 0 ? isoWeek(mon) : "") + "</span>";
    }
    var DL = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"], tdy = ymd(todayDate), tips = [];
    for (var d = 0; d < 7; d++) {
      html += '<span class="dl">' + (d % 2 === 0 ? DL[d] : "") + "</span>";
      for (var w2 = 0; w2 < WEEKS; w2++) {
        var day = addDays(startMon, w2 * 7 + d), k = ymd(day), list = byDay[k] || [];
        var future = day > todayDate;
        var hasK = list.some(function (a) { return a.cat === "kraft"; });
        var bike = list.some(function (a) { return a.cat === "rad"; }) ? "rad" : list.some(function (a) { return a.cat === "indoor"; }) ? "indoor" :
          list.some(function (a) { return a.cat === "other"; }) ? "other" : null;
        var desc = list.length ? list.map(function (a) { return a.name + " (" + dur(a.mov) + ")"; }).join(", ") : (future ? "kommt noch" : "Ruhetag");
        var cls = "cday" + (hasK ? " k" : "") + (future ? " future" : "") + (k === tdy ? " today" : "");
        var idx = tips.length;
        tips.push("<b>" + dayLabel(day) + "</b><br>" + esc(desc));
        html += '<span class="' + cls + '" data-i="' + idx + '" role="img" aria-label="' + esc(dayLabel(day) + ": " + desc) + '"' + (list.length ? ' tabindex="0"' : "") + ">" +
          (bike ? '<i class="' + bike + '"></i>' : "") + "</span>";
      }
    }
    box.innerHTML = html;
    Array.prototype.forEach.call(box.querySelectorAll(".cday"), function (el) { bindTip(el, tips[+el.getAttribute("data-i")]); });
  }
  function drawKraftWeeks(weeks) {
    var box = $("kWeeks");
    if (!weeks.length) { box.innerHTML = '<p class="empty">Noch keine Aktivitäten im Zeitraum.</p>'; return; }
    var f = frame(box, 180, { l: 28, r: 8, t: 22, b: 28 }, "Krafteinheiten pro Woche");
    var m = f.m, top = Math.max(GOAL_KRAFT + 1, Math.max.apply(null, weeks.map(function (x) { return x.kraftN; })));
    var y = function (v) { return m.t + f.ih - v / top * f.ih; };
    for (var v = 0; v <= top; v++) {
      svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(v), y2: y(v), class: v === 0 ? "g-axis" : "g-grid" }, f.svg);
      svgText(String(v), { x: m.l - 6, y: y(v) + 4, "text-anchor": "end", class: "g-tick" }, f.svg);
    }
    var band = f.iw / weeks.length, bw = Math.min(26, band * 0.6);
    weeks.forEach(function (w, i) {
      var cx = m.l + band * i + band / 2, isNow = i === weeks.length - 1;
      if (w.kraftN > 0) svgEl("path", { d: topRounded(cx - bw / 2, y(w.kraftN), bw, y(0) - y(w.kraftN), 4), class: "f-kraft" }, f.svg);
      if (band >= 30 || isNow || (weeks.length - 1 - i) % 2 === 0) {
        svgText((band >= 44 ? "KW " : "") + w.kw, { x: cx, y: f.H - 8, "text-anchor": "middle", class: isNow ? "g-tick-strong" : "g-tick" }, f.svg);
      }
      if (isNow) svgText(String(w.kraftN), { x: cx, y: y(w.kraftN) - 6, "text-anchor": "middle", class: "g-val" }, f.svg);
      var hit = svgEl("rect", { x: m.l + band * i, y: m.t, width: band, height: f.ih, class: "hit", tabindex: "0",
        "aria-label": "KW " + w.kw + ": " + w.kraftN + " Krafteinheiten, " + f1(w.h.kraft) + " Stunden" }, null);
      f.svg.insertBefore(hit, f.svg.firstChild);
      bindTip(hit, "<b>KW " + w.kw + "</b> · " + ddmm(w.mon) + "–" + ddmm(addDays(w.mon, 6)) +
        tipRow("kraft", "Einheiten ab 20 min", String(w.kraftN)) + tipRow("", "Zeit", w.h.kraft > 0 ? dur(w.h.kraft * 3600) : "0 min"));
    });
    svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(GOAL_KRAFT), y2: y(GOAL_KRAFT), class: "l-ref" }, f.svg);
    svgText("Ziel " + GOAL_KRAFT, { x: f.W - m.r, y: y(GOAL_KRAFT) - 5, "text-anchor": "end", class: "g-tick-strong" }, f.svg);
  }
  function renderKList() {
    var all = (state.acts || []).filter(function (a) { return a.cat === "kraft"; }).slice().reverse().slice(0, 12), box = $("kList");
    var counted = kraftActs().length;
    $("kListHint").textContent = counted ? counted + (counted === 1 ? " Einheit" : " Einheiten") + " in " + WEEKS + " Wochen" : "";
    if (!all.length) {
      box.innerHTML = '<div class="row"><span class="row-text"><span class="row-t">Noch keine Krafteinheit</span><span class="row-s plain">Zeichne dein Training in Strava als Krafttraining auf, dann steht es hier.</span></span></div>';
      return;
    }
    box.innerHTML = all.map(function (a) {
      var sets = state.sets[a.id] || [];
      var note = !a.counted ? "doppelt, zählt nicht" : a.mov < KRAFT_MIN ? "unter 20 min, zählt nicht fürs Ziel" : "";
      var sub = dayLabel(a.dt) + " · " + hhmm(a.dt) + " · " + dur(a.mov) + (a.kcal ? " · " + f0(a.kcal) + " kcal" : "") +
        (a.re != null ? " · Relative Effort " + f0(a.re) : "");
      var names = {};
      sets.forEach(function (s) { names[s.name] = 1; });
      var exN = Object.keys(names).length;
      var end = sets.length ? sets.length + (sets.length === 1 ? " Satz" : " Sätze") + "<small>" + exN + (exN === 1 ? " Übung" : " Übungen") + "</small>" :
        (state.setsSt === "loading" ? '<span class="muted">…</span>' : "");
      var inner = '<span class="w-ico kraft">' + icoSvg("i-dumbbell") + "</span>" +
        '<span class="row-text"><span class="row-t">' + esc(a.name) + '</span><span class="row-s plain">' + sub + "</span>" +
        (note ? '<span class="row-s plain" style="color:var(--warn-text)">' + note + "</span>" : "") + "</span>" +
        '<span class="row-end">' + end + "</span>";
      if (!sets.length) {
        return '<div class="k-item"><a class="row' + (a.counted && a.mov >= KRAFT_MIN ? "" : " muted") + '" href="https://www.strava.com/activities/' + encodeURIComponent(a.id) +
          '" target="_blank" rel="noopener" aria-label="' + esc(a.name + " am " + dayLabel(a.dt) + " in Strava öffnen") + '">' + inner + CHEV + "</a></div>";
      }
      var open = !!state.openSets[a.id];
      return '<div class="k-item"><button type="button" class="row" data-k="' + esc(a.id) + '" aria-expanded="' + open + '">' + inner +
        '<svg class="chev ico" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(' + (open ? 270 : 90) + 'deg)"><use href="#i-chev"></use></svg></button>' +
        (open ? '<ul class="k-sets">' + sets.map(function (s) { return "<li><span><b>" + esc(s.name) + "</b></span><span>" + setText(s) + "</span></li>"; }).join("") + "</ul>" : "") + "</div>";
    }).join("");
  }
  function renderEx() {
    var box = $("kEx"), hint = $("kExHint"), st = kraftStats();
    if (!st.withSets.length) {
      if (state.setsSt === "loading") { hint.textContent = ""; box.innerHTML = '<p class="empty">Sätze werden aus Strava geladen …</p>'; return; }
      if (state.setsSt === "error") {
        hint.textContent = "";
        box.innerHTML = '<p class="note">Die Sätze konnten gerade nicht aus Strava geladen werden (' + esc(state.setsErr || "Fehler") + '). Über „Aktualisieren“ oben rechts noch einmal versuchen.</p>';
        return;
      }
      hint.textContent = st.acts.length ? "noch keine Sätze in Strava" : "";
      box.innerHTML = '<p class="note">' + (st.acts.length ? "Deine Uhr liefert Strava bisher nur Dauer, Puls und Kalorien. " : "") +
        "Übungen, Sätze und Gewichte stehen hier, sobald eine Einheit sie enthält:</p>" +
        '<ol class="steps"><li>In der Strava-App beim Krafttraining die Übungen mit Sätzen, Wiederholungen und Gewicht eintragen (Trainings-Log), oder</li>' +
        "<li>eine Kraft-App wie Hevy mit Strava verbinden, sie schickt die Sätze automatisch mit.</li></ol>" +
        '<p class="small muted">Dann zeigt das Dashboard je Übung den besten Satz und das geschätzte 1RM mit Verlauf, dazu die Sätze pro Muskelgruppe und Woche.</p>';
      return;
    }
    hint.textContent = st.withSets.length + (st.withSets.length === 1 ? " Einheit" : " Einheiten") + " mit Sätzen";
    var groups = Object.keys(st.mgW).concat(Object.keys(st.mgP)).filter(function (g, i, arr) { return arr.indexOf(g) === i; })
      .sort(function (p, q) { return (st.mgW[q] || 0) - (st.mgW[p] || 0) || (st.mgP[q] || 0) - (st.mgP[p] || 0); });
    var maxN = Math.max(MG_BAND[1] + 4, Math.max.apply(null, [0].concat(groups.map(function (g) { return st.mgW[g] || 0; }))));
    var mgHtml = groups.length ? "<h3>Sätze pro Muskelgruppe diese Woche</h3>" +
      '<ul class="mg">' + groups.map(function (g) {
        var n = st.mgW[g] || 0;
        return "<li><span>" + esc(muscleDe(g)) + '</span><span class="bar"><span class="band" style="left:' + (MG_BAND[0] / maxN * 100).toFixed(1) + "%;width:" +
          ((MG_BAND[1] - MG_BAND[0]) / maxN * 100).toFixed(1) + '%"></span><i style="width:' + (n / maxN * 100).toFixed(1) + '%"></i></span><span class="n">' + n +
          '<span class="muted" style="font-weight:400"> / ' + (st.mgP[g] || 0) + "</span></span></li>";
      }).join("") + '</ul><p class="small muted">Helles Band: Richtwert für Muskelaufbau, etwa 10 bis 20 harte Sätze pro Muskel und Woche. Zahl nach dem Strich: Vorwoche.</p>' : "";
    var rows = st.ex.slice().sort(function (p, q) { return q.sessions[q.sessions.length - 1].dt - p.sessions[p.sessions.length - 1].dt; }).slice(0, 15);
    var t = '<div class="table-wrap"><table class="ex-table"><thead><tr><th>Übung</th><th>zuletzt</th><th class="num">bester Satz</th><th class="num">1RM ≈</th><th class="num">seit 4 Wo.</th></tr></thead><tbody>' +
      rows.map(function (e) {
        var lastS = e.sessions[e.sessions.length - 1], b = lastS.best;
        var cut = addDays(lastS.dt, -28), older = e.sessions.filter(function (s) { return s.dt <= cut && s.best && s.best.e1; });
        var ref = older.length ? older[older.length - 1].best.e1 : null;
        var trend = ref && b && b.e1 ? deltaPct(b.e1 / ref - 1) : '<span class="muted">–</span>';
        return "<tr><td>" + esc(e.name) + (e.mg.length ? '<br><span class="small muted">' + esc(e.mg.map(muscleDe).join(", ")) + "</span>" : "") + "</td>" +
          '<td class="date">' + ddmm(lastS.dt) + '</td><td class="num">' + (b ? setText(b) : "–") + '</td><td class="num">' + (b && b.e1 ? f0(b.e1) + " kg" : "–") +
          '</td><td class="num">' + trend + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    box.innerHTML = mgHtml + "<h3>Übungen</h3>" + t + '<p class="small muted">1RM geschätzt nach Epley aus Sätzen bis 12 Wiederholungen. Gewicht und Wiederholungen kommen so, wie sie in Strava stehen.</p>';
  }

  // ---------- Ernährung: Yazio über eine Datei in Google Drive ----------
  var MEALS = [["breakfast", "Frühstück"], ["lunch", "Mittagessen"], ["dinner", "Abendessen"], ["snack", "Snacks"]];
  var FOOD_Q = { query: "title = '" + FOOD_FILE + "' and trashed = false", pageSize: 5, excludeContentSnippets: true };
  var foodUnwatch = null, foodRetried = false;
  function num0(v) {
    if (typeof v === "string") v = parseFloat(v.replace(",", "."));
    return typeof v === "number" && isFinite(v) ? v : null;
  }
  function decodeB64(b64) {
    var bin = atob(String(b64).replace(/\s+/g, ""));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }
  // Inhalt einer Datei aus der Antwort von Google Drive: base64 im JSON, als eingebettete Datei (resource) oder direkt als Text
  function fileText(res) {
    var p = payloadOf(res), out = null;
    function fromObj(o) {
      var b64 = o && typeof o === "object" ? (o.content || o.base64Content || o.data || o.blob) : null;
      if (typeof b64 === "string") { try { return decodeB64(b64); } catch (e) { return null; } }
      return o && (Array.isArray(o.days) || Array.isArray(o.nights)) ? JSON.stringify(o) : null;
    }
    out = fromObj(p);
    (res && Array.isArray(res.content) ? res.content : []).forEach(function (b) {
      if (out || !b) return;
      if (b.resource) out = typeof b.resource.text === "string" ? b.resource.text : fromObj(b.resource);
      else if (b.type === "text") { try { out = fromObj(JSON.parse(b.text)); } catch (e) { /* nur ein Hinweistext */ } }
    });
    return out;
  }
  function parseFood(text) {
    var o;
    try { o = JSON.parse(text); } catch (e) { return null; }
    if (!o || !Array.isArray(o.days)) return null;
    var days = o.days.map(function (d) {
      if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d.date || "")) return null;
      var p = d.date.split("-"), g = d.goal || d.goals || {}, mo = d.meals || {}, meals = {};
      MEALS.forEach(function (mm) {
        var x = mo[mm[0]];
        if (x && typeof x === "object") meals[mm[0]] = { kcal: num0(x.kcal), protein: num0(x.protein), carbs: num0(x.carbs), fat: num0(x.fat) };
      });
      return {
        date: d.date, dt: new Date(+p[0], +p[1] - 1, +p[2]),
        kcal: num0(d.kcal), protein: num0(d.protein), carbs: num0(d.carbs), fat: num0(d.fat),
        goal: { kcal: num0(g.kcal), protein: num0(g.protein), carbs: num0(g.carbs), fat: num0(g.fat), water: num0(g.water) },
        meals: meals, water: num0(d.water), steps: num0(d.steps)
      };
    }).filter(Boolean).sort(function (a, b) { return a.dt - b.dt; });
    return { days: days, generated: typeof o.generated === "string" ? o.generated : null };
  }
  function foodDays() { return state.food && state.food.data ? state.food.data.days : []; }
  function foodByDate(k) {
    var ds = foodDays();
    for (var i = 0; i < ds.length; i++) if (ds[i].date === k) return ds[i];
    return null;
  }
  function proteinTarget(d) {
    if (d && d.goal && d.goal.protein) return d.goal.protein;
    var kg = state.profile && state.profile.weight;
    return kg ? Math.round(kg * PROTEIN_PER_KG) : null;
  }
  function hasFood(d) { return !!(d && (d.kcal || d.protein || d.carbs || d.fat)); }
  function defaultFoodDay() {
    var t = ymd(todayDate);
    if (hasFood(foodByDate(t))) return t;
    var ds = foodDays().filter(hasFood);
    return ds.length ? ds[ds.length - 1].date : t;
  }
  function pickFile(p) {
    var files = p && Array.isArray(p.files) ? p.files : [];
    files = files.filter(function (f) { return f && f.id && !/folder/.test(f.mimeType || ""); });
    files.sort(function (a, b) { return String(b.modifiedTime || "").localeCompare(String(a.modifiedTime || "")); });
    return files[0] || null;
  }
  function loadFood(refresh) {
    if (!mcp) return;
    if (!state.food.data) { state.food = { st: "loading" }; renderFoodAll(); }
    var opts = { cache: { staleTime: 10 * 60000, gcTime: 86400000 } };
    if (refresh) opts.cache.refresh = true;
    mcp.callTool(DRIVE, "search_files", FOOD_Q, opts).then(function (res) {
      onFoodFile(pickFile(payloadOf(res)), refresh);
      startFoodWatch();
    }).catch(foodFail);
  }
  function onFoodFile(f, refresh) {
    if (!f) { state.food = { st: "missing" }; renderFoodAll(); return; }
    if (!refresh && state.food.data && state.food.fileMod === f.modifiedTime) return;
    var opts = { cache: { staleTime: 60 * 60000, gcTime: 86400000 } };
    // Die Datei behält ihre ID, wenn der Server sie überschreibt. Neu laden, sobald Drive eine andere Änderungszeit meldet
    if (refresh || lsGet("dash:foodMod") !== f.modifiedTime) opts.cache.refresh = true;
    mcp.callTool(DRIVE, "download_file_content", { fileId: f.id }, opts).then(function (res) {
      var text = fileText(res), data = text ? parseFood(text) : null;
      if (!data) { state.food = { st: "bad", file: f }; renderFoodAll(); return; }
      state.food = { st: "ok", data: data, file: f, fileMod: f.modifiedTime };
      lsSet("dash:foodMod", f.modifiedTime || "");
      if (!state.foodDay || !foodByDate(state.foodDay)) state.foodDay = defaultFoodDay();
      renderFoodAll();
      if (state.acts) scheduleRender();
    }).catch(foodFail);
  }
  function startFoodWatch() {
    if (foodUnwatch || !mcp || typeof mcp.watchTool !== "function") return;
    foodUnwatch = mcp.watchTool(DRIVE, "search_files", FOOD_Q, function (ev) {
      if (ev.type === "error") {
        var code = ev.error && ev.error.code;
        if (AUTHZ[code]) foodFail(ev.error);
        return;
      }
      onFoodFile(pickFile(payloadOf(ev.result)), false);
    }, { cache: { staleTime: 10 * 60000, gcTime: 86400000 }, refetchInterval: 15 * 60000 });
  }
  function foodFail(err) {
    var code = (err && err.code) || "upstream_error";
    if (code === "user_changed") return;
    if (err && err.retryable && !foodRetried) {
      foodRetried = true;
      setTimeout(function () { loadFood(false); }, Math.min(60000, (err.retryAfterMs || 0) + 2000 + Math.random() * 3000));
      return;
    }
    var keep = state.food.data && !AUTHZ[code];
    state.food = keep ? Object.assign({}, state.food, { stale: code }) : { st: "error", code: code, msg: err && err.message };
    renderFoodAll();
  }
  function foodErrText(code, msg) {
    switch (code) {
      case "server_not_connected": return "Home Assistant findet die Datei nicht.";
      case "needs_reauth": return "Die Datei ist nicht lesbar.";
      case "not_in_manifest":
      case "consent_required": return "Die Datei ist nicht lesbar.";
      case "approval_required": return "Die Datei ist nicht lesbar.";
      case "selection_required": return "Die Datei ist nicht lesbar.";
      case "blocked_by_policy": return "Die Datei ist nicht lesbar.";
      case "server_unavailable":
      case "rate_limited":
      case "upstream_error": return "Home Assistant antwortet gerade nicht. Versuch es in ein paar Minuten noch einmal.";
      case "tool_error": return "Die Datei ließ sich nicht lesen" + (msg ? ": " + msg : ".");
      case "not_granted":
      case "capability_disabled":
      case "capability_removed": return "Die Datei ist nicht lesbar.";
      default: return "Die Yazio-Daten konnten nicht geladen werden (" + code + ").";
    }
  }
  function foodStand() {
    var F = state.food;
    if (!F || F.st !== "ok") return "";
    var g = F.data.generated ? new Date(F.data.generated) : (F.fileMod ? new Date(F.fileMod) : null);
    return g && !isNaN(g) ? stampText(g.getTime()) : "";
  }
  function foodHeaderText() {
    var F = state.food;
    if (!F || F.st === "idle" || F.st === "loading") return "Yazio wird geladen …";
    if (F.st === "ok") return "Yazio · " + foodStand() + (F.stale ? " · Aktualisierung fehlgeschlagen" : "");
    if (F.st === "missing") return "Yazio ist noch nicht verbunden";
    return "Yazio · keine Verbindung";
  }
  // Ring: gefüllt bis zum Kalorienziel, aufgeteilt nach den Kalorien aus Protein, Kohlenhydraten und Fett
  function foodRingSvg(d, big) {
    var C = 2 * Math.PI * 57, goal = d.goal && d.goal.kcal, kcal = d.kcal || 0;
    var filled = goal ? Math.min(1, kcal / goal) : (kcal > 0 ? 1 : 0);
    var mk = [["r-protein", (d.protein || 0) * 4], ["r-carbs", (d.carbs || 0) * 4], ["r-fat", (d.fat || 0) * 9]];
    var sum = mk.reduce(function (s, x) { return s + x[1]; }, 0);
    var out = '<circle cx="66" cy="66" r="57" class="r-track" stroke-width="13"></circle>';
    if (sum > 0 && filled > 0) {
      var at = 0, gap = filled < 1 ? 0.006 : 0.004;
      mk.forEach(function (x) {
        var len = filled * x[1] / sum;
        if (len <= 0.002) { at += len; return; }
        var L = Math.max(0.001, len - gap);
        out += '<circle cx="66" cy="66" r="57" class="' + x[0] + '" stroke-width="13" stroke-dasharray="' + (L * C).toFixed(2) + " " + C.toFixed(2) +
          '" stroke-dashoffset="' + (-at * C).toFixed(2) + '" transform="rotate(-90 66 66)"></circle>';
        at += len;
      });
    }
    out += '<text x="66" y="' + (big ? 68 : 70) + '" text-anchor="middle" class="f-center">' + f0(kcal) + "</text>" +
      '<text x="66" y="' + (big ? 88 : 89) + '" text-anchor="middle" class="f-center-sub">' + (goal ? "von " + f0(goal) + " kcal" : "kcal") + "</text>";
    var label = f0(kcal) + " kcal" + (goal ? " von " + f0(goal) : "") + ", Protein " + f0(d.protein || 0) + " g, Kohlenhydrate " + f0(d.carbs || 0) + " g, Fett " + f0(d.fat || 0) + " g";
    return '<svg class="ring-svg" viewBox="0 0 132 132" role="img" aria-label="' + esc(label) + '">' + out + "</svg>";
  }
  function macroRows(d) {
    var rows = [["protein", "Protein", d.protein, proteinTarget(d)], ["carbs", "Kohlenhydrate", d.carbs, d.goal.carbs], ["fat", "Fett", d.fat, d.goal.fat]];
    return '<ul class="macros">' + rows.map(function (r) {
      var v = r[2] || 0, g = r[3];
      return '<li><div class="mt"><b>' + r[1] + "</b><span>" + f0(v) + (g ? " / " + f0(g) : "") + ' g</span></div><div class="bar"><i class="' + r[0] + '" style="width:' +
        (g ? Math.min(100, v / g * 100) : (v > 0 ? 100 : 0)).toFixed(1) + '%"></i></div></li>';
    }).join("") + "</ul>";
  }
  function renderFoodAll() {
    try { renderFoodWidget(); } catch (e) { if (window.console) console.error(e); }
    try { renderFoodPage(); } catch (e) { if (window.console) console.error(e); }
    if (curRoute === "essen") updateHeader();
  }
  function renderFoodWidget() {
    var box = $("wFoodBody"), F = state.food;
    if (!F || F.st === "idle" || F.st === "loading") { box.innerHTML = '<p class="w-sub">Yazio wird geladen …</p>'; return; }
    if (F.st === "missing") { box.innerHTML = '<p class="w-sub"><b>Noch nicht verbunden.</b> Tippe hier, um deine Yazio-Daten einzurichten.</p>'; return; }
    if (F.st === "bad") { box.innerHTML = '<p class="w-sub">Die Datei <span class="mono">' + FOOD_FILE + "</span> hat ein unerwartetes Format.</p>"; return; }
    if (F.st === "error") { box.innerHTML = '<p class="w-sub">' + esc(foodErrText(F.code, F.msg)) + "</p>"; return; }
    var d = foodByDate(ymd(todayDate));
    if (!hasFood(d)) {
      var y = foodByDate(ymd(addDays(todayDate, -1)));
      box.innerHTML = '<p class="w-sub"><b>Heute noch nichts in Yazio eingetragen.</b>' +
        (hasFood(y) ? "<br>Gestern: " + f0(y.kcal || 0) + " kcal · " + f0(y.protein || 0) + " g Protein" : "") + "</p>";
      return;
    }
    var goal = d.goal.kcal, rest = goal ? goal - (d.kcal || 0) : null;
    box.innerHTML = '<div class="f-hero">' + foodRingSvg(d, false) + '<div style="display:grid;gap:10px;min-width:0">' + macroRows(d) +
      '<p class="w-sub">' + (rest === null ? "Kein Kalorienziel in Yazio" : rest >= 0 ? "Noch <b>" + f0(rest) + " kcal</b> bis zum Ziel" : "<b>" + f0(-rest) + " kcal</b> über dem Ziel") +
      (F.stale ? " · Stand " + esc(foodStand()) : "") + "</p></div></div>";
  }
  function renderFoodPage() {
    var F = state.food, ok = F && F.st === "ok";
    $("fSetup").hidden = ok;
    ["fMealsSec", "fMeals", "fTrendCard", "fProtCard", "fDays"].forEach(function (id) { $(id).hidden = !ok; });
    var status = $("fSetupStatus");
    if (!ok) {
      $("fDayTitle").textContent = "Ernährung";
      $("fDayHint").textContent = "";
      var msg;
      if (!F || F.st === "idle" || F.st === "loading") msg = "Suche nach " + FOOD_FILE + " …";
      else if (F.st === "missing") msg = "Im Ordner ioniq_app liegt noch keine Datei " + FOOD_FILE + ".";
      else if (F.st === "bad") msg = "Die Datei " + FOOD_FILE + " wurde gefunden, hat aber ein unerwartetes Format. Prüfe die letzte Ausgabe des Skripts auf dem Server.";
      else msg = foodErrText(F.code, F.msg);
      status.textContent = msg;
      $("fDay").innerHTML = '<p class="note">' + (F && F.st === "loading" ? "Wird geladen …" : "Hier stehen deine Kalorien, Makros und Mahlzeiten aus Yazio, sobald die Verbindung steht. Wie das geht, steht unten.") + "</p>";
      $("fSource").textContent = "";
      return;
    }
    // Tagesleiste: die letzten 7 Tage bis heute
    var strip = "";
    for (var i = 6; i >= 0; i--) {
      var dd = addDays(todayDate, -i), k = ymd(dd), e = foodByDate(k);
      strip += '<button type="button" class="day' + (i === 0 ? " today" : "") + '" data-day="' + k + '" aria-pressed="' + (state.foodDay === k) + '" aria-label="' +
        esc(longDate(dd) + (hasFood(e) ? "" : ", keine Einträge")) + '"><span class="wd">' + WD[dd.getDay()] + '</span><span class="dn">' + dd.getDate() +
        '</span><span class="has' + (hasFood(e) ? "" : " none") + '"></span></button>';
    }
    $("fDays").innerHTML = strip;
    var sel = state.foodDay || defaultFoodDay(), d = foodByDate(sel), p = sel.split("-"), sdt = new Date(+p[0], +p[1] - 1, +p[2]);
    $("fDayTitle").textContent = sel === ymd(todayDate) ? "Heute" : longDate(sdt);
    $("fDayHint").textContent = sel === ymd(todayDate) ? longDate(sdt) : relDay(sdt);
    var acts = (state.acts || []).filter(function (a) { return a.counted && ymd(a.dt) === sel; });
    var chips = acts.length ? '<div class="chips">' + acts.map(function (a) {
      return '<span class="chip"><span class="sw ' + (a.cat === "kraft" ? "kraft" : a.cat === "rad" ? "rad" : a.cat === "indoor" ? "indoor" : "other") + '"></span>' + esc(a.name) + " · " + dur(a.mov) + "</span>";
    }).join("") + "</div>" : '<p class="small muted">' + (state.acts ? "An diesem Tag kein Training in Strava." : "") + "</p>";
    if (!hasFood(d)) {
      $("fDay").innerHTML = '<p class="note">Für diesen Tag gibt es keine Einträge in Yazio.</p>' + chips;
      $("fMeals").innerHTML = "";
      $("fMealsSec").hidden = true;
      $("fMeals").hidden = true;
    } else {
      var goal = d.goal.kcal, rest = goal ? goal - (d.kcal || 0) : null;
      var kg = state.profile && state.profile.weight, pt = proteinTarget(d);
      $("fDay").innerHTML = '<div class="f-hero">' + foodRingSvg(d, true) + '<div style="display:grid;gap:10px;min-width:0">' + macroRows(d) + "</div></div>" +
        '<div class="kpis"><div><span class="k">' + (rest === null || rest >= 0 ? "Noch offen" : "Über dem Ziel") + '</span><span class="v">' +
        (rest === null ? "–" : f0(Math.abs(rest)) + "<small> kcal</small>") + "</span></div>" +
        '<div><span class="k">Protein pro kg</span><span class="v">' + (kg && d.protein != null ? f1(d.protein / kg) + "<small> g</small>" : "–") + '</span><span class="s">' + (pt ? "Ziel " + f0(pt) + " g" : "") + "</span></div>" +
        '<div><span class="k">Wasser</span><span class="v">' + (d.water != null ? f1(d.water / 1000) + "<small> l</small>" : "–") + '</span><span class="s">' + (d.goal.water ? "Ziel " + f1(d.goal.water / 1000) + " l" : "") + "</span></div></div>" +
        chips;
      var mealRows = MEALS.filter(function (mm) { return d.meals[mm[0]] && d.meals[mm[0]].kcal; });
      $("fMealsSec").hidden = !mealRows.length;
      $("fMeals").hidden = !mealRows.length;
      $("fMealsHint").textContent = mealRows.length ? f0(d.kcal || 0) + " kcal gesamt" : "";
      $("fMeals").innerHTML = mealRows.map(function (mm) {
        var x = d.meals[mm[0]];
        return '<div class="row"><span class="row-text"><span class="row-t">' + mm[1] + '</span><span class="meal-mac">P ' + f0(x.protein || 0) + " g · K " + f0(x.carbs || 0) + " g · F " + f0(x.fat || 0) + ' g</span></span><span class="row-end">' + f0(x.kcal) + " kcal</span></div>";
      }).join("");
    }
    drawFoodKcal();
    drawFoodProt();
    var fileT = F.fileMod ? new Date(F.fileMod) : null;
    $("fSource").textContent = "Aus Yazio über die Datei " + FOOD_FILE + " " + (foodStand() ? ", " + foodStand() : "") +
      (F.stale ? ". Die letzte Aktualisierung ist fehlgeschlagen (" + F.stale + "), gezeigt wird der letzte Stand" : "") +
      ". Dein Server aktualisiert sie stündlich" + (fileT && !isNaN(fileT) ? ", zuletzt geändert " + stampText(fileT.getTime()).replace(/^Stand /, "") : "") + ".";
  }
  function foodSpan(n) {
    var out = [];
    for (var i = n - 1; i >= 0; i--) { var dd = addDays(todayDate, -i); out.push({ dt: dd, d: foodByDate(ymd(dd)) }); }
    return out;
  }
  function drawFoodKcal() {
    var box = $("fKcal"), span = foodSpan(14), withData = span.filter(function (x) { return hasFood(x.d); });
    $("fTrendHint").textContent = "letzte 14 Tage" + (withData.length ? " · Ø " + f0(withData.reduce(function (s, x) { return s + (x.d.kcal || 0); }, 0) / withData.length) + " kcal" : "");
    if (!withData.length) { box.innerHTML = '<p class="empty">In den letzten 14 Tagen gibt es keine Einträge.</p>'; return; }
    var f = frame(box, 200, { l: 42, r: 8, t: 14, b: 26 }, "Kalorien pro Tag, aufgeteilt nach Protein, Kohlenhydraten und Fett");
    var m = f.m, mx = 500;
    span.forEach(function (x) { if (x.d) mx = Math.max(mx, x.d.kcal || 0, x.d.goal.kcal || 0); });
    var st = niceStep(mx * 1.08, 4), top = Math.ceil(mx * 1.08 / st) * st;
    var y = function (v) { return m.t + f.ih - v / top * f.ih; };
    yAxis(f, 0, top, y, f0, 4);
    var band = f.iw / span.length, bw = Math.min(18, band * 0.62);
    span.forEach(function (x, i) {
      var cx = m.l + band * i + band / 2, d = x.d, isNow = i === span.length - 1;
      if ((span.length - 1 - i) % 2 === 0 || isNow) svgText(isNow ? "heute" : WD[x.dt.getDay()] + " " + x.dt.getDate() + ".", { x: cx, y: f.H - 8, "text-anchor": "middle", class: isNow ? "g-tick-strong" : "g-tick" }, f.svg);
      if (!hasFood(d)) return;
      var parts = [["f-protein", (d.protein || 0) * 4], ["f-carbs", (d.carbs || 0) * 4], ["f-fat", (d.fat || 0) * 9]].filter(function (q) { return q[1] > 0; });
      var sum = parts.reduce(function (s, q) { return s + q[1]; }, 0), scale = sum > 0 ? (d.kcal || sum) / sum : 1, acc = 0;
      parts.forEach(function (q, si) {
        var v0 = acc, v1 = acc + q[1] * scale;
        acc = v1;
        var isTop = si === parts.length - 1;
        var y0 = y(v0) - (si === 0 ? 0 : 1), y1 = y(v1) + (isTop ? 0 : 1), hgt = Math.max(0.5, y0 - y1);
        if (isTop) svgEl("path", { d: topRounded(cx - bw / 2, y1, bw, hgt, 4), class: q[0] }, f.svg);
        else svgEl("rect", { x: cx - bw / 2, y: y1, width: bw, height: hgt, class: q[0] }, f.svg);
      });
      if (d.goal.kcal) svgEl("line", { x1: cx - band / 2 + 2, x2: cx + band / 2 - 2, y1: y(d.goal.kcal), y2: y(d.goal.kcal), class: "l-ref" }, f.svg);
      var hit = svgEl("rect", { x: m.l + band * i, y: m.t, width: band, height: f.ih, class: "hit", tabindex: "0",
        "aria-label": dayLabel(x.dt) + ": " + f0(d.kcal || 0) + " kcal" + (d.goal.kcal ? " von " + f0(d.goal.kcal) : "") }, null);
      f.svg.insertBefore(hit, f.svg.firstChild);
      bindTip(hit, "<b>" + dayLabel(x.dt) + "</b>" + tipRow("", "Kalorien", f0(d.kcal || 0) + " kcal") +
        tipRow("protein", "Protein", f0(d.protein || 0) + " g") + tipRow("carbs", "Kohlenhydrate", f0(d.carbs || 0) + " g") + tipRow("fat", "Fett", f0(d.fat || 0) + " g") +
        (d.goal.kcal ? tipRow("", "Ziel", f0(d.goal.kcal) + " kcal") : ""));
    });
  }
  function drawFoodProt() {
    var box = $("fProt"), span = foodSpan(14), kg = state.profile && state.profile.weight;
    var withP = span.filter(function (x) { return x.d && x.d.protein != null && hasFood(x.d); });
    var last7 = withP.filter(function (x) { return x.dt > addDays(todayDate, -7); });
    var avg7 = last7.length ? last7.reduce(function (s, x) { return s + x.d.protein; }, 0) / last7.length : null;
    var tSel = proteinTarget(foodByDate(state.foodDay) || null);
    var hits = last7.filter(function (x) { var t = proteinTarget(x.d); return t && x.d.protein >= t * 0.98; }).length;
    $("fProtHint").textContent = PROTEIN_PER_KG + " g pro kg als Richtwert, wenn Yazio kein Ziel hat";
    $("fProtKpis").innerHTML =
      '<div><span class="k">Ø 7 Tage</span><span class="v">' + (avg7 !== null ? f0(avg7) + "<small> g</small>" : "–") + '</span><span class="s">' + (avg7 !== null && kg ? f1(avg7 / kg) + " g pro kg" : "") + "</span></div>" +
      '<div><span class="k">Ziel</span><span class="v">' + (tSel ? f0(tSel) + "<small> g</small>" : "–") + '</span><span class="s">' + (kg ? "bei " + f1(kg) + " kg" : "") + "</span></div>" +
      '<div><span class="k">Ziel erreicht</span><span class="v">' + hits + "<small> von " + last7.length + "</small></span>" + '<span class="s">Tagen mit Einträgen</span></div>';
    if (!withP.length) { box.innerHTML = '<p class="empty">Noch keine Proteinwerte.</p>'; return; }
    var f = frame(box, 150, { l: 42, r: 8, t: 12, b: 24 }, "Protein pro Tag");
    var m = f.m, mx = 50;
    span.forEach(function (x) { if (x.d) mx = Math.max(mx, x.d.protein || 0, proteinTarget(x.d) || 0); });
    var st = niceStep(mx * 1.1, 3), top = Math.ceil(mx * 1.1 / st) * st;
    var y = function (v) { return m.t + f.ih - v / top * f.ih; };
    yAxis(f, 0, top, y, f0, 3);
    var band = f.iw / span.length, bw = Math.min(18, band * 0.62);
    span.forEach(function (x, i) {
      var cx = m.l + band * i + band / 2, d = x.d, isNow = i === span.length - 1;
      if ((span.length - 1 - i) % 2 === 0 || isNow) svgText(isNow ? "heute" : WD[x.dt.getDay()] + " " + x.dt.getDate() + ".", { x: cx, y: f.H - 6, "text-anchor": "middle", class: isNow ? "g-tick-strong" : "g-tick" }, f.svg);
      if (!d || d.protein == null || !hasFood(d)) return;
      var t = proteinTarget(d);
      if (d.protein > 0) svgEl("path", { d: topRounded(cx - bw / 2, y(d.protein), bw, y(0) - y(d.protein), 4), class: "f-protein" }, f.svg);
      if (t) svgEl("line", { x1: cx - band / 2 + 2, x2: cx + band / 2 - 2, y1: y(t), y2: y(t), class: "l-ref" }, f.svg);
      var hit = svgEl("rect", { x: m.l + band * i, y: m.t, width: band, height: f.ih, class: "hit", tabindex: "0",
        "aria-label": dayLabel(x.dt) + ": " + f0(d.protein) + " Gramm Protein" + (t ? ", Ziel " + f0(t) : "") }, null);
      f.svg.insertBefore(hit, f.svg.firstChild);
      bindTip(hit, "<b>" + dayLabel(x.dt) + "</b>" + tipRow("protein", "Protein", f0(d.protein) + " g") + (kg ? tipRow("", "pro kg", f1(d.protein / kg) + " g") : "") +
        (t ? tipRow("", "Ziel", f0(t) + " g") : ""));
    });
  }

  // ---------- Schlaf: Google Health über die Datei schlaf-tage.json in Google Drive ----------
  var SLEEP_Q = { query: "title = '" + SLEEP_FILE + "' and trashed = false", pageSize: 5, excludeContentSnippets: true };
  var WDL = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];
  var sleepUnwatch = null, sleepRetried = false;
  function dayDate(k) { var p = k.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function kpi(k, v, s) { return '<div><span class="k">' + k + '</span><span class="v">' + v + '</span><span class="s">' + (s || "") + "</span></div>"; }
  function meanOf(arr, f) {
    var v = arr.map(f).filter(function (x) { return x != null && isFinite(x); });
    return v.length ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : null;
  }
  function parseSleep(text) {
    var o;
    try { o = JSON.parse(text); } catch (e) { return null; }
    if (!o || !Array.isArray(o.nights)) return null;
    var nights = o.nights.map(function (n) {
      if (!n || !/^\d{4}-\d{2}-\d{2}$/.test(n.date || "")) return null;
      var s = n.start ? new Date(n.start) : null, e = n.end ? new Date(n.end) : null, asleep = num0(n.asleep);
      if (!s || !e || isNaN(s) || isNaN(e) || e <= s || asleep == null) return null;
      var inBed = num0(n.inBed) || Math.round((e - s) / 60000);
      var st = Array.isArray(n.stages) ? n.stages.filter(function (x) {
        return Array.isArray(x) && typeof x[0] === "string" && LANE[x[0]] != null && isFinite(x[1]) && isFinite(x[2]) && +x[2] > +x[1];
      }).map(function (x) { return [x[0], +x[1], +x[2]]; }) : [];
      var staged = n.type !== "classic" && (num0(n.deep) != null || num0(n.rem) != null || num0(n.light) != null);
      return {
        date: n.date, dt: dayDate(n.date), start: s, end: e, inBed: inBed, asleep: asleep, awake: num0(n.awake) || 0,
        eff: num0(n.efficiency) != null ? num0(n.efficiency) : (inBed ? Math.round(asleep / inBed * 100) : null),
        type: staged ? "stages" : "classic", deep: num0(n.deep) || 0, light: num0(n.light) || 0, rem: num0(n.rem) || 0,
        naps: num0(n.naps) || 0, stages: st.length ? st : null
      };
    }).filter(Boolean).sort(function (a, b) { return a.dt - b.dt; });
    var days = Array.isArray(o.days) ? o.days.map(function (d) {
      if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d.date || "")) return null;
      return { date: d.date, dt: dayDate(d.date), rhr: num0(d.rhr), hrv: num0(d.hrv) };
    }).filter(Boolean).sort(function (a, b) { return a.dt - b.dt; }) : [];
    return { nights: nights, days: days, generated: typeof o.generated === "string" ? o.generated : null };
  }
  function sleepOk() { return !!(state.sleep && state.sleep.st === "ok"); }
  function allNights() { return sleepOk() ? state.sleep.data.nights : []; }
  function nightByDate(k) {
    var ns = allNights();
    for (var i = ns.length - 1; i >= 0; i--) if (ns[i].date === k) return ns[i];
    return null;
  }
  function sleepDayByDate(k) {
    var ds = sleepOk() ? state.sleep.data.days : [];
    for (var i = ds.length - 1; i >= 0; i--) if (ds[i].date === k) return ds[i];
    return null;
  }
  function nightSpan(n) {
    var out = [];
    for (var i = n - 1; i >= 0; i--) { var d = addDays(todayDate, -i); out.push({ dt: d, n: nightByDate(ymd(d)) }); }
    return out;
  }
  function sleepDur(min) {
    min = Math.round(min || 0);
    var h = Math.floor(min / 60), m = min % 60;
    return h ? h + " h " + pad(m) + " min" : m + " min";
  }
  function sleepShort(min) { min = Math.round(min || 0); return Math.floor(min / 60) + ":" + pad(min % 60); }
  // Uhrzeit als Minuten, vor 12 Uhr plus 24 h, damit Mittelwerte über Mitternacht stimmen
  function clockMin(d) { var m = d.getHours() * 60 + d.getMinutes(); return m < 720 ? m + 1440 : m; }
  function clockTxt(m) { m = ((Math.round(m) % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); }
  function stageParts(n) {
    return n.type === "stages" ? [["deep", "Tief", n.deep], ["light", "Leicht", n.light], ["rem", "REM", n.rem], ["wake", "Wach", n.awake]]
      : [["asleep", "Schlaf", n.asleep], ["wake", "Wach", n.awake]];
  }
  function nightName(n) {
    var dd = dayDiff(todayDate, n.dt);
    return dd === 0 ? "Letzte Nacht" : dd === 1 ? "Vorletzte Nacht" : "Nacht auf " + WDL[n.dt.getDay()];
  }

  function loadSleep(refresh) {
    if (!mcp) return;
    if (!state.sleep.data) { state.sleep = { st: "loading" }; renderSleepAll(); }
    var opts = { cache: { staleTime: 10 * 60000, gcTime: 86400000 } };
    if (refresh) opts.cache.refresh = true;
    mcp.callTool(DRIVE, "search_files", SLEEP_Q, opts).then(function (res) {
      onSleepFile(pickFile(payloadOf(res)), refresh);
      startSleepWatch();
    }).catch(sleepFail);
  }
  function onSleepFile(f, refresh) {
    if (!f) { state.sleep = { st: "missing" }; renderSleepAll(); return; }
    if (!refresh && state.sleep.data && state.sleep.fileMod === f.modifiedTime) return;
    var opts = { cache: { staleTime: 60 * 60000, gcTime: 86400000 } };
    // wie bei Yazio: gleiche Datei-ID, also neu laden, sobald Drive eine andere Änderungszeit meldet
    if (refresh || lsGet("dash:sleepMod") !== f.modifiedTime) opts.cache.refresh = true;
    mcp.callTool(DRIVE, "download_file_content", { fileId: f.id }, opts).then(function (res) {
      var text = fileText(res), data = text ? parseSleep(text) : null;
      if (!data) { state.sleep = { st: "bad", file: f }; renderSleepAll(); return; }
      state.sleep = { st: "ok", data: data, file: f, fileMod: f.modifiedTime };
      lsSet("dash:sleepMod", f.modifiedTime || "");
      renderSleepAll();
    }).catch(sleepFail);
  }
  function startSleepWatch() {
    if (sleepUnwatch || !mcp || typeof mcp.watchTool !== "function") return;
    sleepUnwatch = mcp.watchTool(DRIVE, "search_files", SLEEP_Q, function (ev) {
      if (ev.type === "error") {
        var code = ev.error && ev.error.code;
        if (AUTHZ[code]) sleepFail(ev.error);
        return;
      }
      onSleepFile(pickFile(payloadOf(ev.result)), false);
    }, { cache: { staleTime: 10 * 60000, gcTime: 86400000 }, refetchInterval: 15 * 60000 });
  }
  function sleepFail(err) {
    var code = (err && err.code) || "upstream_error";
    if (code === "user_changed") return;
    if (err && err.retryable && !sleepRetried) {
      sleepRetried = true;
      setTimeout(function () { loadSleep(false); }, Math.min(60000, (err.retryAfterMs || 0) + 2000 + Math.random() * 3000));
      return;
    }
    var keep = state.sleep.data && !AUTHZ[code];
    state.sleep = keep ? Object.assign({}, state.sleep, { stale: code }) : { st: "error", code: code, msg: err && err.message };
    renderSleepAll();
  }
  function sleepErrText(code, msg) {
    return foodErrText(code, msg).replace(/Yazio-Datei/g, "Schlafdatei").replace(/Yazio-Daten/g, "Schlafdaten");
  }
  function sleepStand() {
    var S = state.sleep;
    if (!sleepOk()) return "";
    var g = S.data.generated ? new Date(S.data.generated) : (S.fileMod ? new Date(S.fileMod) : null);
    return g && !isNaN(g) ? stampText(g.getTime()) : "";
  }
  function sleepHeaderText() {
    var S = state.sleep;
    if (!S || S.st === "idle" || S.st === "loading") return "Google Health wird geladen …";
    if (S.st === "ok") return "Google Health · " + sleepStand() + (S.stale ? " · Aktualisierung fehlgeschlagen" : "");
    if (S.st === "missing") return "Google Health ist noch nicht verbunden";
    return "Google Health · keine Verbindung";
  }

  // Faustregel für heute aus Schlafdauer, HRV und Ruhepuls, verglichen mit den 7 Tagen davor
  function recoveryNow() {
    var t = ymd(todayDate), td = sleepDayByDate(t), n = nightByDate(t);
    var before = sleepOk() ? state.sleep.data.days.filter(function (d) { return d.dt < todayDate && d.dt >= addDays(todayDate, -7); }) : [];
    var aR = meanOf(before, function (d) { return d.rhr; }), aH = meanOf(before, function (d) { return d.hrv; }), flags = [];
    if (n && n.asleep < 390) flags.push("nur " + sleepDur(n.asleep) + " geschlafen");
    if (td && td.hrv && aH && before.length >= 4 && td.hrv < aH * 0.9) flags.push("HRV " + f0((1 - td.hrv / aH) * 100) + "\u00a0% unter deinem Schnitt");
    if (td && td.rhr && aR && before.length >= 4 && td.rhr >= aR + 4) flags.push("Ruhepuls " + f0(td.rhr - aR) + " Schläge über deinem Schnitt");
    var good = !flags.length && n && n.asleep >= 420 && (!td || !td.hrv || !aH || td.hrv >= aH * 0.97), none = !n && !td;
    return {
      td: td, aR: aR, aH: aH, none: none,
      pill: none ? "" : flags.length ? '<span class="pill warn">eher locker</span>' : good ? '<span class="pill good">gut erholt</span>' : '<span class="pill">normal</span>',
      text: none ? "Für heute gibt es noch keine Werte. Sobald das Fitbit Air synchronisiert ist und der Server die Datei neu geschrieben hat, steht hier die Einschätzung." :
        flags.length ? "Heute lieber Zone 2 oder Kraft statt Intervallen: " + flags.join(", ") + "." :
        good ? "Gute Voraussetzungen für eine harte Einheit wie die VO2max-Intervalle." : "Kein deutliches Signal, trainier wie geplant."
    };
  }

  function renderSleepAll() {
    [renderSleepWidget, renderSleepPage].forEach(function (fn) {
      try { fn(); } catch (e) { if (window.console) console.error(e); }
    });
    if (curRoute === "schlaf") updateHeader();
  }
  function renderSleepWidget() {
    var box = $("wSleepBody"), S = state.sleep;
    if (!S || S.st === "idle" || S.st === "loading") { box.innerHTML = '<p class="w-sub">Schlaf wird geladen …</p>'; return; }
    if (S.st === "missing") { box.innerHTML = '<p class="w-sub"><b>Noch nicht verbunden.</b> Tippe hier, um Schlaf, Ruhepuls und HRV einzurichten.</p>'; return; }
    if (S.st === "bad") { box.innerHTML = '<p class="w-sub">Die Datei <span class="mono">' + SLEEP_FILE + "</span> hat ein unerwartetes Format.</p>"; return; }
    if (S.st === "error") { box.innerHTML = '<p class="w-sub">' + esc(sleepErrText(S.code, S.msg)) + "</p>"; return; }
    var all = allNights(), n = nightByDate(ymd(todayDate)), last = all[all.length - 1];
    if (!n) {
      box.innerHTML = '<p class="w-sub"><b>Für letzte Nacht gibt es noch keine Schlafdaten.</b>' +
        (last ? "<br>" + (dayDiff(todayDate, last.dt) < 7 ? nightName(last) : "Zuletzt am " + ddmm(last.dt)) + ": " + sleepDur(last.asleep) : "") + "</p>";
      return;
    }
    var R = recoveryNow(), td = R.td, parts = stageParts(n);
    box.innerHTML = '<div class="sl-sum"><div class="sl-top"><span class="w-val">' + sleepShort(n.asleep) + "<small>h</small></span>" + R.pill + "</div>" +
      '<div class="sl-bar" aria-hidden="true">' + parts.map(function (x) { return x[2] > 0 ? '<i class="s-' + x[0] + '" style="flex:' + x[2] + '"></i>' : ""; }).join("") + "</div>" +
      '<div class="legend sl-leg">' + parts.map(function (x) { return '<span class="key"><span class="sw s-' + x[0] + '"></span>' + x[1] + " " + sleepShort(x[2]) + "</span>"; }).join("") + "</div>" +
      '<p class="w-sub">' + hhmm(n.start) + "–" + hhmm(n.end) + " Uhr" + (td && td.rhr ? " · Ruhepuls <b>" + f0(td.rhr) + "</b>" : "") + (td && td.hrv ? " · HRV <b>" + f0(td.hrv) + " ms</b>" : "") +
      (S.stale ? " · " + esc(sleepStand()) : "") + "</p></div>";
  }
  function renderSleepPage() {
    var S = state.sleep, all = allNights(), ok = all.length > 0;
    ["slDays", "slHero", "slRec", "slTrend", "slTimes"].forEach(function (id) { $(id).hidden = !ok; });
    $("slSetup").hidden = ok;
    if (!ok) {
      var msg;
      if (!S || S.st === "idle" || S.st === "loading") msg = "Suche nach " + SLEEP_FILE + " …";
      else if (S.st === "missing") msg = "Im Ordner ioniq_app liegt noch keine Datei " + SLEEP_FILE + ".";
      else if (S.st === "bad") msg = "Die Datei " + SLEEP_FILE + " wurde gefunden, hat aber ein unerwartetes Format. Prüfe die letzte Ausgabe des Skripts auf dem Server.";
      else if (S.st === "ok") msg = "Die Datei " + SLEEP_FILE + " enthält noch keine Nacht. Synchronisiere das Fitbit Air in der Google-Health-App und warte auf den nächsten Lauf des Skripts.";
      else msg = sleepErrText(S.code, S.msg);
      $("slSetupStatus").textContent = msg;
      $("slSource").textContent = "";
      return;
    }
    if (!state.night || state.nightAuto) { state.night = all[all.length - 1].date; state.nightAuto = true; }
    [renderSleepDays, renderSleepHero, renderRecovery, renderSleepTrend, drawSleepTimes].forEach(function (fn) {
      try { fn(); } catch (e) { if (window.console) console.error(e); }
    });
    $("slSource").textContent = "Aus Google Health (Fitbit Air) über die Datei " + SLEEP_FILE + " " + (sleepStand() ? ", " + sleepStand() : "") +
      (S.stale ? ". Die letzte Aktualisierung ist fehlgeschlagen (" + S.stale + "), gezeigt wird der letzte Stand" : "") + ". Dein Server aktualisiert sie stündlich.";
  }
  function renderSleepDays() {
    $("slDays").innerHTML = nightSpan(7).map(function (x, i) {
      var k = ymd(x.dt);
      return '<button type="button" class="day' + (i === 6 ? " today" : "") + '" data-night="' + k + '" aria-pressed="' + (state.night === k) + '" aria-label="' +
        esc("Nacht auf " + longDate(x.dt) + (x.n ? ", " + sleepDur(x.n.asleep) + " geschlafen" : ", keine Daten")) + '"><span class="wd">' + WD[x.dt.getDay()] +
        '</span><span class="dn">' + x.dt.getDate() + '</span><span class="has sleep' + (x.n ? "" : " none") + '"></span></button>';
    }).join("");
  }
  function sleepRingSvg(n) {
    var C = 2 * Math.PI * 57, p = Math.min(1, n.asleep / SLEEP_GOAL);
    return '<svg class="ring-svg" viewBox="0 0 132 132" role="img" aria-label="' + esc(sleepDur(n.asleep) + " geschlafen, " + f0(n.asleep / SLEEP_GOAL * 100) + " % vom Ziel") + '">' +
      '<circle cx="66" cy="66" r="57" class="r-track r-sleep-bg" stroke-width="13"></circle>' +
      '<circle cx="66" cy="66" r="57" class="r-sleep" stroke-width="13"' + (p < 0.999 ? ' stroke-linecap="round" stroke-dasharray="' + (p * C).toFixed(2) + " " + C.toFixed(2) + '" transform="rotate(-90 66 66)"' : "") + "></circle>" +
      '<text x="66" y="68" text-anchor="middle" class="f-center">' + sleepShort(n.asleep) + '</text><text x="66" y="88" text-anchor="middle" class="f-center-sub">von ' + SLEEP_GOAL / 60 + " h</text></svg>";
  }
  function renderSleepHero() {
    var n = nightByDate(state.night), wrap = $("slHypnoWrap");
    if (!n) {
      var dt = dayDate(state.night);
      $("slHeroTitle").textContent = nightName({ dt: dt });
      $("slHeroHint").textContent = ddmm(addDays(dt, -1)) + "–" + ddmm(dt);
      $("slHeroBody").innerHTML = '<p class="note">Für diese Nacht gibt es keine Schlafdaten.</p>';
      wrap.hidden = true;
      return;
    }
    $("slHeroTitle").textContent = nightName(n);
    $("slHeroHint").textContent = ddmm(addDays(n.dt, -1)) + "–" + ddmm(n.dt);
    var prev = allNights().filter(function (x) { return x.dt < n.dt && x.dt >= addDays(n.dt, -7); }), a = meanOf(prev, function (x) { return x.asleep; });
    var parts = stageParts(n), tot = parts.reduce(function (s, x) { return s + x[2]; }, 0) || 1, diff = a == null ? null : Math.round(n.asleep - a);
    $("slHeroBody").innerHTML = '<div class="f-hero">' + sleepRingSvg(n) + '<ul class="macros">' + parts.map(function (x) {
        return '<li><div class="mt"><b>' + x[1] + "</b><span>" + sleepShort(x[2]) + " h · " + f0(x[2] / tot * 100) + ' %</span></div><div class="bar"><i class="s-' + x[0] + '" style="width:' + (x[2] / tot * 100).toFixed(1) + '%"></i></div></li>';
      }).join("") + "</ul></div>" +
      '<div class="kpis">' + kpi("Im Bett", sleepShort(n.inBed) + "<small> h</small>", hhmm(n.start) + "–" + hhmm(n.end)) +
      kpi("Effizienz", n.eff != null ? f0(n.eff) + "<small> %</small>" : "–", sleepDur(n.awake) + " wach") +
      kpi("Zum Schnitt", diff == null ? "–" : (diff > 0 ? "+" : diff < 0 ? "−" : "±") + sleepShort(Math.abs(diff)) + "<small> h</small>", a == null ? "" : "Ø davor " + sleepShort(a)) + "</div>" +
      (n.naps ? '<p class="small muted">Dazu ' + sleepDur(n.naps) + " Nickerchen an dem Tag, nicht eingerechnet.</p>" : "");
    wrap.hidden = !n.stages;
    $("slHypnoHint").textContent = hhmm(n.start) + "–" + hhmm(n.end) + " Uhr";
    if (n.stages) drawHypno($("slHypno"), n);
  }
  var LANE = { wake: 0, rem: 1, restless: 1, light: 2, asleep: 2, deep: 3 };
  var STAGE_DE = { wake: "Wach", rem: "REM", restless: "Unruhig", light: "Leichter Schlaf", asleep: "Schlaf", deep: "Tiefschlaf" };
  function drawHypno(box, n) {
    var f = frame(box, 170, { l: 46, r: 8, t: 6, b: 24 }, "Schlafphasen von " + hhmm(n.start) + " bis " + hhmm(n.end));
    var m = f.m, total = Math.max(1, (n.end - n.start) / 60000), laneH = f.ih / 4;
    var x = function (min) { return m.l + Math.max(0, Math.min(total, min)) / total * f.iw; };
    ["Wach", "REM", "Leicht", "Tief"].forEach(function (nm, i) {
      var yy = m.t + i * laneH;
      svgEl("rect", { x: m.l, y: yy + 1, width: f.iw, height: laneH - 2, rx: 6, class: "f-lane" }, f.svg);
      svgText(nm, { x: m.l - 8, y: yy + laneH / 2 + 4, "text-anchor": "end", class: "g-tick" }, f.svg);
    });
    var prev = null;
    n.stages.forEach(function (s) {
      var lane = LANE[s[0]], x0 = x(s[1]), x1 = Math.max(x0 + 1.2, x(s[2])), yy = m.t + lane * laneH;
      if (prev && prev.lane !== lane && Math.abs(prev.x1 - x0) < 2) {
        var ya = m.t + prev.lane * laneH + laneH / 2, yb = yy + laneH / 2;
        svgEl("line", { x1: x0, x2: x0, y1: Math.min(ya, yb), y2: Math.max(ya, yb), class: "l-step" }, f.svg);
      }
      svgEl("rect", { x: x0, y: yy + 5, width: x1 - x0, height: laneH - 10, rx: 2.5, class: "f-sl-" + s[0] }, f.svg);
      prev = { x1: x1, lane: lane };
    });
    var t0 = n.start.getTime(), first = new Date(n.start), items = [];
    first.setMinutes(0, 0, 0);
    if (first.getTime() <= t0) first = new Date(first.getTime() + 3600000);
    for (var t = first.getTime(); t < n.end.getTime(); t += 3600000) items.push({ x: x((t - t0) / 60000), text: pad(new Date(t).getHours()) + ":00" });
    placeLabels(items, 10).forEach(function (it) { svgText(it.text, { x: it.x, y: f.H - 6, "text-anchor": it.anchor, class: "g-tick" }, f.svg); });
    var stepMin = 5;
    crosshair(f.svg, {
      n: Math.floor(total / stepMin) + 1, W: f.W, H: f.H, left: m.l, right: f.W - m.r, top: m.t, bottom: m.t + f.ih, label: "Schlafphasen im Verlauf, mit den Pfeiltasten durchgehen",
      xAt: function (i) { return x(i * stepMin); },
      html: function (i) {
        var min = i * stepMin, s = null;
        n.stages.forEach(function (q) { if (min >= q[1] && min < q[2]) s = q; });
        return "<b>" + hhmm(new Date(t0 + min * 60000)) + " Uhr</b>" + (s ? tipRow("s-" + s[0], STAGE_DE[s[0]], sleepDur(s[2] - s[1])) : tipRow("", "keine Daten", ""));
      }
    });
  }
  function renderSleepTrend() {
    var span = nightSpan(14), withN = span.filter(function (x) { return x.n; }), last7 = withN.filter(function (x) { return x.dt > addDays(todayDate, -7); });
    var a7 = meanOf(last7, function (x) { return x.n.asleep; }), bed = meanOf(last7, function (x) { return clockMin(x.n.start); }), wake = meanOf(last7, function (x) { return clockMin(x.n.end); });
    var hit = last7.filter(function (x) { return x.n.asleep >= SLEEP_GOAL - 15; }).length;
    $("slKpis").innerHTML = kpi("Ø 7 Nächte", a7 != null ? sleepShort(a7) + "<small> h</small>" : "–", "Ziel " + SLEEP_GOAL / 60 + " h") +
      kpi("Ø ins Bett", bed != null ? clockTxt(bed) : "–", wake != null ? "auf um " + clockTxt(wake) : "") +
      kpi("Ziel erreicht", hit + "<small> von " + last7.length + "</small>", "Nächten");
    var box = $("slChart"), wrap = $("slTableWrap"), asTable = !!state.tables.sleep;
    box.hidden = asTable;
    $("slLegend").hidden = asTable;
    wrap.hidden = !asTable;
    if (asTable) {
      wrap.innerHTML = '<table id="slTable"><thead><tr><th>Nacht auf</th><th class="num">Schlaf</th><th class="num">Tief</th><th class="num">Leicht</th><th class="num">REM</th><th class="num">Wach</th><th class="num">Im Bett</th></tr></thead><tbody>' +
        withN.slice().reverse().map(function (x) {
          var n = x.n, st = n.type === "stages";
          return '<tr><td class="date">' + dayLabel(x.dt) + '</td><td class="num"><b>' + sleepShort(n.asleep) + "</b></td>" + [st ? n.deep : null, st ? n.light : null, st ? n.rem : null, n.awake].map(function (v) {
            return '<td class="num">' + (v == null ? DASH : sleepShort(v)) + "</td>";
          }).join("") + '<td class="num">' + hhmm(n.start) + "–" + hhmm(n.end) + "</td></tr>";
        }).join("") + "</tbody></table>";
      return;
    }
    if (!withN.length) { box.innerHTML = '<p class="empty">In den letzten 14 Nächten gibt es keine Schlafdaten.</p>'; return; }
    var f = frame(box, 210, { l: 34, r: 8, t: 12, b: 26 }, "Schlafdauer der letzten 14 Nächte nach Phasen, Ziel " + SLEEP_GOAL / 60 + " Stunden");
    var m = f.m, top = 10;
    withN.forEach(function (x) { top = Math.max(top, Math.ceil((x.n.asleep + x.n.awake) / 120) * 2); });
    var y = function (h) { return m.t + f.ih - h / top * f.ih; };
    yAxis(f, 0, top, y, function (v) { return v + " h"; }, 5);
    var band = f.iw / span.length, bw = Math.min(18, band * 0.62);
    span.forEach(function (x, i) {
      var cx = m.l + band * i + band / 2, n = x.n, isNow = i === span.length - 1;
      if ((span.length - 1 - i) % 2 === 0) svgText(isNow ? "heute" : WD[x.dt.getDay()] + " " + x.dt.getDate() + ".", { x: cx, y: f.H - 8, "text-anchor": "middle", class: isNow ? "g-tick-strong" : "g-tick" }, f.svg);
      if (!n) return;
      var parts = stageParts(n).filter(function (q) { return q[2] > 0; }), acc = 0;
      parts.forEach(function (q, si) {
        var h0 = acc, h1 = acc + q[2] / 60, isTop = si === parts.length - 1;
        acc = h1;
        var y0 = y(h0) - (si === 0 ? 0 : 1), y1 = y(h1) + (isTop ? 0 : 1), hgt = Math.max(0.5, y0 - y1);
        if (isTop) svgEl("path", { d: topRounded(cx - bw / 2, y1, bw, hgt, 4), class: "f-sl-" + q[0] }, f.svg);
        else svgEl("rect", { x: cx - bw / 2, y: y1, width: bw, height: hgt, class: "f-sl-" + q[0] }, f.svg);
      });
      var hitEl = svgEl("rect", { x: m.l + band * i, y: m.t, width: band, height: f.ih, class: "hit", tabindex: "0",
        "aria-label": "Nacht auf " + dayLabel(x.dt) + ": " + sleepDur(n.asleep) + " geschlafen" }, null);
      f.svg.insertBefore(hitEl, f.svg.firstChild);
      bindTip(hitEl, "<b>Nacht auf " + dayLabel(x.dt) + "</b>" + tipRow("", "Schlaf", sleepDur(n.asleep)) +
        parts.map(function (q) { return tipRow("s-" + q[0], q[1], sleepDur(q[2])); }).join("") + tipRow("", "Im Bett", hhmm(n.start) + "–" + hhmm(n.end)));
    });
    svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(SLEEP_GOAL / 60), y2: y(SLEEP_GOAL / 60), class: "l-ref" }, f.svg);
  }
  function drawSleepTimes() {
    var span = nightSpan(14), withN = span.filter(function (x) { return x.n; }), box = $("slTimesChart");
    var last7 = withN.filter(function (x) { return x.dt > addDays(todayDate, -7); }), beds = last7.map(function (x) { return clockMin(x.n.start); });
    var bed = meanOf(beds, function (v) { return v; }), wake = meanOf(last7, function (x) { return clockMin(x.n.end); });
    var sd = beds.length > 1 ? Math.sqrt(beds.reduce(function (s, v) { return s + (v - bed) * (v - bed); }, 0) / beds.length) : null;
    $("slTimesHint").textContent = bed != null ? "Ø " + clockTxt(bed) + "–" + clockTxt(wake) + " Uhr" : "";
    $("slTimesNote").textContent = sd == null ? "" : "Deine Zubettgehzeit schwankt über die letzten 7 Nächte um ± " + f0(sd) + " Minuten" +
      (sd <= 30 ? ", ein regelmäßiger Rhythmus." : ". Unter ± 30 Minuten gilt der Rhythmus als regelmäßig.") + " Gestrichelt der Schnitt, blass sind Nächte unter dem Ziel.";
    if (!withN.length) { box.innerHTML = '<p class="empty">Keine Schlafzeiten in den letzten 14 Nächten.</p>'; return; }
    var lo = Infinity, hi = -Infinity;
    withN.forEach(function (x) { lo = Math.min(lo, clockMin(x.n.start)); hi = Math.max(hi, clockMin(x.n.start) + (x.n.end - x.n.start) / 60000); });
    lo = Math.floor(lo / 60) * 60 - 30; hi = Math.ceil(hi / 60) * 60 + 30;
    var f = frame(box, 220, { l: 46, r: 8, t: 10, b: 26 }, "Einschlaf- und Aufwachzeiten der letzten 14 Nächte");
    var m = f.m, y = function (v) { return m.t + (v - lo) / (hi - lo) * f.ih; }, stepH = (hi - lo) / 60 > 10 ? 3 : 2;
    for (var t = Math.ceil(lo / 60 / stepH) * stepH * 60; t <= hi; t += stepH * 60) {
      svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(t), y2: y(t), class: "g-grid" }, f.svg);
      svgText(clockTxt(t), { x: m.l - 6, y: y(t) + 4, "text-anchor": "end", class: "g-tick" }, f.svg);
    }
    var band = f.iw / span.length, bw = Math.min(14, band * 0.5);
    span.forEach(function (x, i) {
      var cx = m.l + band * i + band / 2, n = x.n, isNow = i === span.length - 1;
      if ((span.length - 1 - i) % 2 === 0) svgText(isNow ? "heute" : WD[x.dt.getDay()] + " " + x.dt.getDate() + ".", { x: cx, y: f.H - 8, "text-anchor": "middle", class: isNow ? "g-tick-strong" : "g-tick" }, f.svg);
      if (!n) return;
      var v0 = clockMin(n.start), y0 = y(v0), y1 = y(v0 + (n.end - n.start) / 60000);
      svgEl("rect", { x: cx - bw / 2, y: y0, width: bw, height: Math.max(2, y1 - y0), rx: bw / 2, class: n.asleep >= SLEEP_GOAL - 15 ? "f-sleep" : "f-sleep-soft" }, f.svg);
      var hitEl = svgEl("rect", { x: m.l + band * i, y: m.t, width: band, height: f.ih, class: "hit", tabindex: "0",
        "aria-label": "Nacht auf " + dayLabel(x.dt) + ": ins Bett " + hhmm(n.start) + ", auf " + hhmm(n.end) }, null);
      f.svg.insertBefore(hitEl, f.svg.firstChild);
      bindTip(hitEl, "<b>Nacht auf " + dayLabel(x.dt) + "</b>" + tipRow("", "Ins Bett", hhmm(n.start)) + tipRow("", "Aufgewacht", hhmm(n.end)) + tipRow("", "Geschlafen", sleepDur(n.asleep)));
    });
    if (bed != null) [bed, wake].forEach(function (v) { svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(v), y2: y(v), class: "l-ref" }, f.svg); });
  }
  function drawDayLine(box, days, key, cls, mcls, unitTxt, label) {
    var f = frame(box, 120, { l: 34, r: 10, t: 10, b: 22 }, label + " der letzten 14 Tage");
    var m = f.m, vals = days.map(function (d) { return d[key]; }), nn = vals.filter(function (v) { return v != null; });
    var lo = Math.min.apply(null, nn), hi = Math.max.apply(null, nn), pad0 = Math.max(2, (hi - lo) * 0.25);
    lo = Math.floor(lo - pad0); hi = Math.ceil(hi + pad0);
    var x = function (i) { return m.l + i / (days.length - 1) * f.iw; }, y = function (v) { return m.t + f.ih - (v - lo) / (hi - lo) * f.ih; };
    yAxis(f, lo, hi, y, f0, 3);
    svgEl("path", { d: linePath(vals, x, y), class: cls }, f.svg);
    vals.forEach(function (v, i) { if (v != null) svgEl("circle", { cx: x(i), cy: y(v), r: 3.5, class: mcls }, f.svg); });
    var items = days.map(function (d, i) { return { x: x(i), text: i === days.length - 1 ? "heute" : ddmm(d.dt) }; }).filter(function (it, i) { return (days.length - 1 - i) % 3 === 0; });
    placeLabels(items, 8).forEach(function (it) { svgText(it.text, { x: it.x, y: f.H - 5, "text-anchor": it.anchor, class: "g-tick" }, f.svg); });
    crosshair(f.svg, {
      n: days.length, W: f.W, H: f.H, left: m.l, right: f.W - m.r, top: m.t, bottom: m.t + f.ih, label: label + ", mit den Pfeiltasten durchgehen",
      xAt: x, dots: function (i) { return vals[i] != null ? [{ x: x(i), y: y(vals[i]), cls: mcls }] : []; },
      html: function (i) { return "<b>" + dayLabel(days[i].dt) + "</b>" + tipRow("", label, vals[i] != null ? f0(vals[i]) + " " + unitTxt : "–"); }
    });
  }
  function renderRecovery() {
    var R = recoveryNow(), td = R.td, span = [];
    for (var i = 13; i >= 0; i--) { var d = addDays(todayDate, -i); span.push(sleepDayByDate(ymd(d)) || { dt: d, rhr: null, hrv: null }); }
    $("slRecBody").innerHTML = stat("Ruhepuls", td && td.rhr ? f0(td.rhr) + "<small>bpm</small>" : "–", R.aR ? "Ø 7 Tage davor " + f0(R.aR) : "") +
      stat("HRV", td && td.hrv ? f0(td.hrv) + "<small>ms</small>" : "–", R.aH ? "Ø 7 Tage davor " + f0(R.aH) : "") +
      '<p class="form-text">' + R.pill + " " + esc(R.text) + "</p>";
    [["slRhr", "rhr", "l-hr", "m-hr", "bpm", "Ruhepuls"], ["slHrv", "hrv", "l-sleep", "m-sleep", "ms", "HRV"]].forEach(function (q) {
      var has = span.some(function (d) { return d[q[1]] != null; });
      $(q[0] + "Wrap").hidden = !has;
      if (has) drawDayLine($(q[0]), span, q[1], q[2], q[3], q[4], q[5]);
    });
  }

  // ---------- Laufen ----------
  // Eigener Abruf und eigener Zwischenspeicher, damit Fitness, Form und alles andere unter „Rad“ unverändert bleibt.
  // Bestzeiten, Pace und Liste gehen über 26 Wochen, die Wochenkilometer wie bei „Rad“ über 12.
  var RUN_WEEKS = 26;
  var RUN_WALK = 540;            // ab 9:00 min/km Gehtempo
  var RUN_LADDER = [3, 5, 7, 10];
  var RUN_EST_IF = 0.8, WALK_EST_IF = 0.5; // Annahme für Läufe ohne Puls
  var RUN_BEST = [["Fastest400", "400 m", 400], ["Fastest1k", "1 km", 1000], ["FastestMile", "1 Meile", 1609.34], ["Fastest2Mile", "2 Meilen", 3218.69],
    ["Fastest5k", "5 km", 5000], ["Fastest10k", "10 km", 10000], ["FastestHalfMarathon", "Halbmarathon", 21097.5]];
  var RUN_STORE_KEY = "rennrad-dashboard:laeufe";
  var RUN_STORE_V = 2;           // erhöhen, wenn sich die Rechnung in Calc.analyzeRun ändert
  var runStore = {};
  try {
    var rawRuns = JSON.parse(localStorage.getItem(RUN_STORE_KEY) || "null");
    if (rawRuns && rawRuns.v === RUN_STORE_V && rawRuns.runs && typeof rawRuns.runs === "object") runStore = rawRuns.runs;
  } catch (e) { runStore = {}; }
  function saveRunStore() { lsSet(RUN_STORE_KEY, JSON.stringify({ v: RUN_STORE_V, runs: runStore })); }

  function isRun(a) { return /Run$/.test(a.sport); }
  function isTread(a) { return a.trainer || a.sport === "VirtualRun"; }
  function isGpsRun(a) { return a.counted && !isTread(a) && a.maxSpeed > 0 && a.dist >= 0.4; }
  function paceOf(a) { return a.dist > 0.05 && a.mov > 0 ? a.mov / a.dist : null; }
  function isWalk(a) { var p = paceOf(a); return p !== null && p >= RUN_WALK; }
  function runKind(a) { return (isTread(a) ? "Laufband" : a.maxSpeed > 0 ? "draußen" : "manuell") + (isWalk(a) ? ", Gehtempo" : ""); }
  function runCls(a) { return isTread(a) ? "runband" : "run"; }
  function km1(km) { return km > 0 && km < 0.95 ? f2(km) : f1(km); }
  function runsAll() {
    var seen = {};
    return (state.oldRuns || []).concat(state.acts || []).filter(function (a) {
      if (!isRun(a) || seen[a.id]) return false;
      seen[a.id] = true;
      return true;
    }).sort(function (x, y) { return x.dt - y.dt; });
  }
  function runs() { return runsAll().filter(function (a) { return a.counted; }); }
  function runSpan() { return state.oldRuns ? RUN_WEEKS : WEEKS; }
  function runPending() { return Object.keys(state.runs).some(function (id) { var s = state.runs[id].st; return s === "queued" || s === "loading"; }); }

  // Läufe aus der Zeit vor den 12 Wochen der Aktivitätenliste
  var oldRunsLoading = false;
  function loadOldRuns(refresh) {
    if (!mcp || oldRunsLoading || (state.oldRuns && !refresh)) return;
    oldRunsLoading = true;
    var from = addDays(thisMon, -7 * (RUN_WEEKS - 1)), all = [], pages = 0;
    var opts = { cache: { staleTime: 6 * 3600000, gcTime: 7 * 86400000 } };
    if (refresh) opts.cache.refresh = true;
    function next(cursor) {
      var input = { first: 100, include_tags: true, range_start: ymd(from) + "T00:00:00", range_end: ymd(addDays(startMon, -1)) + "T23:59:59" };
      if (cursor) input.after = cursor;
      return mcp.callTool(SERVER, "list_activities", input, opts).then(function (res) {
        var p = payloadOf(res);
        if (!p || !Array.isArray(p.activities)) throw { code: "tool_error" };
        all = all.concat(p.activities);
        var info = pageInfo(p);
        if (info.more && info.cursor && ++pages < 4) return next(info.cursor);
      });
    }
    next(null).then(function () {
      state.oldRuns = clean(all).filter(isRun);
      oldRunsLoading = false;
      syncRuns(false);
      pruneRunStore();
      scheduleRender();
    }).catch(function () { oldRunsLoading = false; });   // dann bleibt es bei den 12 Wochen
  }
  function pruneRunStore() {
    if (!state.oldRuns || !state.listComplete) return;
    var ids = {}, changed = false;
    runsAll().forEach(function (a) { ids[a.id] = true; });
    Object.keys(runStore).forEach(function (id) { if (!ids[id]) { delete runStore[id]; changed = true; } });
    if (changed) saveRunStore();
  }

  function runStreamsOf(p) {
    if (!p || typeof p !== "object") return null;
    var s = p.streams && typeof p.streams === "object" ? p.streams : p;
    if (Array.isArray(s)) {
      var o = {};
      s.forEach(function (x) { if (x && x.type) o[x.type] = x.data; });
      s = o;
    }
    function arr(v) { return Array.isArray(v) ? v : (v && Array.isArray(v.data) ? v.data : null); }
    var t = arr(s.time);
    if (!t || t.length < 30) return null;
    function same(v) { return v && v.length === t.length ? v : null; }
    var d = same(arr(s.distance)), h = same(arr(s.heart_rate || s.heartrate)), c = same(arr(s.cadence));
    return d || h ? { t: t, d: d, h: h, c: c } : null;
  }
  function runLaufJob(job) {
    var a = job.a, e = state.runs[a.id] || (state.runs[a.id] = {});
    e.st = "loading";
    var opts = { cache: { staleTime: 300000, gcTime: 86400000 } };
    if (job.refresh) opts.cache.refresh = true;
    return mcp.callTool(SERVER, "get_activity_performance", { activity_id: a.id }, opts).then(function (res) {
      var p = payloadOf(res);
      if (!p || typeof p !== "object") throw { code: "tool_error" };
      var best = {};
      (Array.isArray(p.best_efforts) ? p.best_efforts : []).forEach(function (b) {
        if (b && b.name && b.unit === "seconds" && b.value > 0) best[b.name] = +b.value;
      });
      e.info = { hrAvg: numOr(p.average_heartrate), hrMax: numOr(p.max_heartrate), cad: numOr(p.average_cadence), best: best };
      return mcp.callTool(SERVER, "get_activity_streams", { activity_id: a.id, streams: ["time", "distance", "heart_rate", "cadence"] }, opts);
    }).then(function (res) {
      var s = runStreamsOf(payloadOf(res));
      e.m = s ? Calc.analyzeRun(s) : null;
      e.st = "done";
      e.err = null;
      // Fehlt der Verlauf, obwohl es Puls oder GPS gab, beim nächsten Öffnen noch einmal versuchen
      if (settled(a) && (e.m || !(e.info.hrAvg || isGpsRun(a)))) { runStore[a.id] = { info: e.info, m: e.m }; saveRunStore(); }
      scheduleRender();
    }).catch(function (err) {
      if (err && err.retryable && !job.retried) {
        job.retried = true;
        e.st = "queued";
        setTimeout(function () { queue.push(job); pump(); }, Math.min(60000, (err.retryAfterMs || 0) + 1500 + Math.random() * 2500));
      } else {
        e.st = "error";
        e.err = (err && err.code) || "upstream_error";
      }
      scheduleRender();
    });
  }
  function syncRuns(refresh) {
    if (!mcp || !state.acts) return;
    var recent = Date.now() - 3 * 86400000;
    runs().reverse().forEach(function (a) {
      var e = state.runs[a.id];
      if (!e && runStore[a.id]) e = state.runs[a.id] = { st: "done", info: runStore[a.id].info, m: runStore[a.id].m };
      if (e && (e.st === "queued" || e.st === "loading")) return;
      if (e && e.st !== "error" && !(refresh && a.dt.getTime() > recent)) return;
      e = state.runs[a.id] || (state.runs[a.id] = {});
      e.st = "queued";
      queue.push({ a: a, refresh: !!refresh, fn: runLaufJob });
    });
    pump();
  }

  // ---------- Laufen: abgeleitete Werte ----------
  function runHr(a) {
    var e = state.runs[a.id];
    return e && e.m && e.m.hr ? e.m.hr : (e && e.info && e.info.hrAvg ? e.info.hrAvg : null);
  }
  function runLoad(a, c) {
    var e = state.runs[a.id], m = e && e.m;
    if (m && m.hh) return { tss: Calc.hrssHist(m.hh, HR_REST, c.hrMax, LTHR), src: "hr" };
    if (e && e.info && e.info.hrAvg) return { tss: Calc.hrssAvg(e.info.hrAvg, a.mov / 60, HR_REST, c.hrMax, LTHR), src: "hr" };
    var f = isWalk(a) ? WALK_EST_IF : RUN_EST_IF;
    return { tss: a.mov / 3600 * f * f * 100, src: "est" };
  }
  function runWeeks(weeks, c) {
    var list = runs();
    return weeks.map(function (w) {
      var end = addDays(w.mon, 7), r = { mon: w.mon, kw: w.kw, out: 0, band: 0, km: 0, mov: 0, n: 0, tss: 0 };
      list.forEach(function (a) {
        if (a.dt < w.mon || a.dt >= end) return;
        if (isTread(a)) r.band += a.dist; else r.out += a.dist;
        r.km += a.dist; r.mov += a.mov; r.n++;
        r.tss += runLoad(a, c).tss;
      });
      return r;
    });
  }
  // je Strecke die beste Zeit und die beste Zeit aus den Läufen davor
  function runBests() {
    var list = runs();
    return RUN_BEST.map(function (b) {
      var best = null, before = null;
      list.forEach(function (a) {
        var e = state.runs[a.id], v = e && e.info && e.info.best ? e.info.best[b[0]] : null;
        if (v && (!best || v < best.v)) { before = best; best = { v: v, a: a }; }
      });
      return { key: b[0], name: b[1], m: b[2], best: best, before: before };
    });
  }
  function runZoneSecs(c, from) {
    var z = [0, 0, 0, 0, 0], n = 0, walk = 0;
    runs().forEach(function (a) {
      var e = state.runs[a.id], m = e && e.m;
      if (a.dt < from || !m || !m.hh) return;
      Calc.zoneTime(m.hh, c.hz.b).forEach(function (v, i) { z[i] += v || 0; });
      n++;
      if (isWalk(a)) walk++;
    });
    return { z: z, n: n, walk: walk, total: z[0] + z[1] + z[2] + z[3] + z[4] };
  }

  // ---------- Laufen: Übersicht ----------
  function renderLauf(c, weeks) {
    var rw = runWeeks(weeks, c), w = rw[rw.length - 1], list = runs(), gps = list.filter(isGpsRun);
    var prev = rw.slice(0, -1).slice(-4);
    var avg = function (k) { return prev.length ? prev.reduce(function (s, x) { return s + x[k]; }, 0) / prev.length : null; };
    var avgKm = avg("km"), avgT = avg("tss");
    var peak = rw.slice(0, -1).reduce(function (mx, x) { return Math.max(mx, x.km); }, 0);
    var scale = Math.max(peak, w.km, 0.1);
    var html = '<div class="tile hero"><span class="label">Laufstrecke</span><span class="value">' + f1(w.km) + unit("km") +
      (w.n ? '<span class="unit"> in ' + dur(w.mov) + "</span>" : "") + "</span>" +
      '<span class="split" role="img" aria-label="' + esc("Laufstrecke " + f1(w.km) + " Kilometer, stärkste Woche davor " + f1(peak) + " Kilometer") + '">' +
      (w.out > 0 ? '<i class="s-run" style="width:' + (w.out / scale * 100).toFixed(1) + '%"></i>' : "") +
      (w.band > 0 ? '<i class="s-runband" style="width:' + (w.band / scale * 100).toFixed(1) + '%"></i>' : "") + "</span>" +
      '<span class="sub legend" style="margin-top:6px"><span class="key"><span class="sw run"></span>draußen ' + f1(w.out) + ' km</span>' +
      '<span class="key"><span class="sw runband"></span>Laufband ' + f1(w.band) + " km</span>" +
      (avgKm !== null ? '<span class="key">Ø Vorwochen ' + f1(avgKm) + " km</span>" : "") +
      (peak > 0 ? '<span class="key">' + (w.km > peak ? "bisher stärkste Woche" : "stärkste Woche " + f1(peak) + " km") + "</span>" : "") + "</span></div>";
    html += tile("Trainingslast", f0(w.tss) + unit("TSS"), avgT !== null ? deltaN(w.tss - avgT) + " ggü. Ø der Vorwochen (" + f0(avgT) + ")" : "Summe der Woche");
    var lg = gps[gps.length - 1], pg = gps[gps.length - 2];
    if (lg) {
      var sub = "am " + ddmm(lg.dt) + " auf " + km1(lg.dist) + " km";
      if (pg) {
        var df = Math.round(paceOf(pg) - paceOf(lg));
        sub += '<br><span class="delta ' + (df > 0 ? "up" : "flat") + '">' + (df === 0 ? "gleich schnell" : mmss(Math.abs(df)) + (df > 0 ? " schneller" : " langsamer")) + "</span> als am " + ddmm(pg.dt);
      }
      html += tile("Pace", mmss(paceOf(lg)) + unit("/km"), sub);
    } else {
      html += tile("Pace", "–", "noch kein Lauf mit GPS");
    }
    var bests = runBests(), b1 = bests[1];
    html += b1.best ? tile("Bester Kilometer", mmss(b1.best.v) + unit("min"), "am " + ddmm(b1.best.a.dt) + (b1.before ? "<br>davor " + mmss(b1.before.v) : ""))
      : tile("Bester Kilometer", "–", runPending() ? "wird geladen" : "ab 1 km mit GPS");
    var lo = gps.reduce(function (mm, a) { return !mm || a.dist > mm.dist ? a : mm; }, null);
    var vo = runVo2(c);
    html += vo.value !== null ? '<a class="tile tile-link" href="#laufen-vo2"><span class="label">VO2max</span><span class="value">≈ ' + f0(vo.value) + '</span><span class="sub"><span class="pill warn">grob geschätzt</span><br>Spanne ' + f0(vo.lo) + "–" + f0(vo.hi) + "</span></a>"
      : tile("VO2max", "–", runPending() ? "wird geladen" : "ab 9 min draußen mit Puls");
    $("laufTiles").innerHTML = html;
    $("laufRange").textContent = $("weekRange").textContent;

    // letzte Läufe
    var last = list.slice(-4).reverse();
    $("laufLast").innerHTML = last.length ? last.map(function (a) {
      var e = state.runs[a.id], pick = !!(e && e.m && e.m.tr), p = paceOf(a);
      var inner = '<span class="w-ico ' + runCls(a) + '">' + icoSvg("i-run") + "</span>" +
        '<span class="row-text"><span class="row-t">' + esc(a.name) + '</span><span class="row-s plain">' + dayLabel(a.dt) + " · " + dur(a.mov) + " · " + runKind(a) + "</span></span>" +
        '<span class="row-end">' + km1(a.dist) + " km" + (p ? "<small>" + mmss(p) + " /km</small>" : "") + "</span>";
      return pick
        ? '<a class="row" href="#laufen-lauf" data-run="' + esc(a.id) + '">' + inner + CHEV + "</a>"
        : '<a class="row" href="https://www.strava.com/activities/' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener" aria-label="' + esc(a.name + " in Strava öffnen") + '">' + inner + CHEV + "</a>";
    }).join("") : '<div class="row"><span class="row-text"><span class="row-t">Noch kein Lauf</span><span class="row-s plain">in den letzten ' + runSpan() + " Wochen</span></span></div>";

    // Zusammenfassungen im Menü
    var zw = runZoneSecs(c, thisMon), z4 = zw.total ? zw : runZoneSecs(c, addDays(thisMon, -21));
    $("sumLZonen").textContent = z4.total ? (zw.total ? "Diese Woche " : "Letzte 4 Wochen ") + f0((z4.z[0] + z4.z[1]) / z4.total * 100) + " % locker" : (runPending() ? "wird geladen" : "noch kein Lauf mit Puls");
    $("sumLVo2").textContent = vo.value !== null ? "≈ " + f0(vo.value) + " ml/kg/min · grob geschätzt" : (runPending() ? "wird berechnet" : "noch keine Schätzung");
    var have = bests.filter(function (b) { return b.best; });
    $("sumLZeiten").textContent = have.length ? have.slice(-2).map(function (b) { return b.name + " " + mmss(b.best.v); }).join(" · ") : (runPending() ? "wird geladen" : "noch keine Bestzeit");
    $("sumLUmfang").textContent = "Diese Woche " + f1(w.km) + " km" + (avgKm !== null ? " · Ø der Vorwochen " + f1(avgKm) + " km" : "");
    $("sumLDraussen").textContent = lo ? "Längster Lauf " + km1(lo.dist) + " km · " + gps.length + (gps.length === 1 ? " Lauf" : " Läufe") : "noch kein Lauf mit GPS";
    $("sumLLaeufe").textContent = list.length + (list.length === 1 ? " Lauf" : " Läufe") + " in " + runSpan() + " Wochen";
    renderRunVolume(rw);
    renderRunBests(bests);
  }

  // ---------- Laufen: Unterseiten ----------
  function renderRunZones(c) {
    var wk = runZoneSecs(c, thisMon), w4 = runZoneSecs(c, addDays(thisMon, -21));
    $("rZoneHint").textContent = c.hz.src === "strava" ? "Zonen aus Strava" : "Zonen wie auf dem Rad";
    if (!w4.total) {
      $("rZone").innerHTML = '<p class="empty">' + (runPending() ? "Laufdaten werden geladen …" : "In den letzten 4 Wochen kein Lauf mit Puls.") + "</p>";
      return;
    }
    var lab = rangeLabels(c.hz.b, " bpm"), t = wk.total ? wk : w4, sh = function (v) { return f0(v / t.total * 100) + "<small>%</small>"; };
    $("rZone").innerHTML = '<div class="form-sum">' +
      stat("Locker", sh(t.z[0] + t.z[1]), "Puls bis " + c.hz.hi) + stat("Mittel", sh(t.z[2]), (c.hz.hi + 1) + "–" + c.hz.b[2]) + stat("Hart", sh(t.z[3] + t.z[4]), "ab " + (c.hz.b[2] + 1)) + "</div>" +
      '<p class="small muted">' + (wk.total ? "Diese Woche, " : "Letzte 4 Wochen, ") + t.n + (t.n === 1 ? " Lauf" : " Läufe") + " mit Puls" + (t.walk ? ", davon " + t.walk + " im Gehtempo" : "") + ", " + dur(t.total) + "</p>" +
      '<div class="grid2 even">' + zoneBlock("Diese Woche", "hrz", wk.z, HZ_NAMES, lab, -1) + zoneBlock("Letzte 4 Wochen", "hrz", w4.z, HZ_NAMES, lab, -1) + "</div>";
  }

  function renderRunBests(bests) {
    var have = bests.filter(function (b) { return b.best; });
    $("rBestHint").textContent = "letzte " + runSpan() + " Wochen";
    if (!have.length) {
      $("rBestTable").innerHTML = '<tbody><tr><td class="muted">' + (runPending() ? "Laufdaten werden geladen …" : "Noch keine Bestzeit. Strava erkennt sie bei Läufen mit GPS.") + "</td></tr></tbody>";
      $("rBestNote").textContent = "";
      return;
    }
    $("rBestTable").innerHTML = '<thead><tr><th>Strecke</th><th class="num">Zeit</th><th class="num">Pace</th><th class="num">davor</th></tr></thead><tbody>' + have.map(function (b) {
      return "<tr><td><b>" + b.name + '</b><br><span class="small muted">' + dayLabel(b.best.a.dt) + '</span></td><td class="num"><b>' + mmss(b.best.v) + '</b></td><td class="num">' +
        mmss(b.best.v / b.m * 1000) + ' /km</td><td class="num">' + (b.before ? mmss(b.before.v) : DASH) + "</td></tr>";
    }).join("") + "</tbody>";
    var next = bests.find(function (b) { return !b.best && b.m > have[have.length - 1].m; });
    $("rBestNote").textContent = "Schnellster Abschnitt innerhalb eines Laufs, so wie Strava ihn misst. Laufband zählt nicht." + (next ? " Als Nächstes: " + next.name + "." : "");
  }

  function renderRunVolume(rw) {
    var box = $("runVolChart"), wrap = $("runVolTableWrap"), showTable = !!state.tables.runVol;
    wrap.innerHTML = '<table><thead><tr><th>Woche</th><th class="num">km</th><th class="num">Zeit</th><th class="num">Läufe</th><th class="num">TSS</th></tr></thead><tbody>' +
      rw.slice().reverse().map(function (w) {
        return '<tr><td class="date">KW ' + w.kw + " · " + ddmm(w.mon) + '</td><td class="num">' + f1(w.km) + '</td><td class="num">' + (w.n ? dur(w.mov) : DASH) + '</td><td class="num">' + w.n + '</td><td class="num">' + f0(w.tss) + "</td></tr>";
      }).join("") + "</tbody></table>";
    box.hidden = showTable;
    wrap.hidden = !showTable;
    if (showTable) return;
    if (!rw.some(function (w) { return w.km > 0; })) { box.innerHTML = '<p class="empty">Noch kein Lauf in den letzten ' + WEEKS + " Wochen.</p>"; return; }
    var f = frame(box, 220, { l: 40, r: 8, t: 22, b: 28 }, "Laufkilometer pro Woche, draußen und Laufband"), m = f.m;
    var mx = Math.max(2, Math.max.apply(null, rw.map(function (w) { return w.km; })));
    var step = niceStep(mx, 4), top = Math.ceil(mx / step) * step;
    var y = function (v) { return m.t + f.ih - v / top * f.ih; };
    yAxis(f, 0, top, y, function (v) { return (step < 1 ? f1(v) : f0(v)) + " km"; }, 4);
    var band = f.iw / rw.length, bw = Math.min(24, band * 0.62);
    rw.forEach(function (w, i) {
      var cx = m.l + band * i + band / 2, x = cx - bw / 2, isNow = i === rw.length - 1, acc = 0;
      var segs = [["run", w.out], ["runband", w.band]].filter(function (s) { return s[1] > 0.001; });
      segs.forEach(function (s, si) {
        var y0 = y(acc), y1 = y(acc + s[1]), last = si === segs.length - 1;
        acc += s[1];
        var ya = y1 + (last ? 0 : 1), h = Math.max(0.5, y0 - (si ? 1 : 0) - ya);
        if (last) svgEl("path", { d: topRounded(x, ya, bw, h, 4), class: "f-" + s[0] }, f.svg);
        else svgEl("rect", { x: x, y: ya, width: bw, height: h, class: "f-" + s[0] }, f.svg);
      });
      if (band >= 30 || isNow || (rw.length - 1 - i) % 2 === 0) {
        svgText((band >= 44 ? "KW " : "") + w.kw, { x: cx, y: f.H - 8, "text-anchor": "middle", class: isNow ? "g-tick-strong" : "g-tick" }, f.svg);
      }
      if (isNow && w.km > 0) svgText(f1(w.km), { x: cx, y: y(w.km) - 6, "text-anchor": "middle", class: "g-val" }, f.svg);
      var hit = svgEl("rect", { x: m.l + band * i, y: m.t, width: band, height: f.ih, class: "hit", tabindex: "0",
        "aria-label": "KW " + w.kw + ": " + f1(w.km) + " Kilometer, " + w.n + (w.n === 1 ? " Lauf" : " Läufe") }, null);
      f.svg.insertBefore(hit, f.svg.firstChild);
      bindTip(hit, "<b>KW " + w.kw + "</b> · " + ddmm(w.mon) + "–" + ddmm(addDays(w.mon, 6)) +
        tipRow("run", "draußen", f1(w.out) + " km") + tipRow("runband", "Laufband", f1(w.band) + " km") +
        tipRow("", "Zeit", w.n ? dur(w.mov) : "0 min") + tipRow("", "Trainingslast", f0(w.tss) + " TSS"));
    });
  }

  // ---------- Laufen: VO2max ----------
  // Wie bei normalen Radfahrten: Sauerstoffbedarf bei diesem Tempo (ACSM fürs Laufen: 0,2 × m/min + 3,5) und
  // mit dem Puls bis zur HFmax hochgerechnet (Åstrand-Ryhming, Puls 61 bei VO2 = 0).
  function evalRun(a, c) {
    var e = state.runs[a.id], m = e && e.m;
    if (!e || e.st === "queued" || e.st === "loading") return { kind: "pending" };
    if (e.st === "error") return { kind: "skip", reason: errText(e.err).replace(/Fahrtdaten/g, "Laufdaten") };
    if (isTread(a)) return { kind: "skip", reason: "Laufband, Tempo nicht gemessen" };
    if (!runHr(a)) return { kind: "skip", reason: "ohne Puls" };
    if (!m || !m.dist) return { kind: "skip", reason: "ohne GPS" };
    if (!m.vo) return { kind: "skip", reason: "kürzer als 9 min" };
    if (m.vo.w > 0.1) return { kind: "skip", reason: "Gehpausen" };
    if (m.vo.v < 125) return { kind: "skip", reason: "zu langsam für die Formel" };
    if (m.vo.h < 120) return { kind: "skip", reason: "Puls zu niedrig für die Schätzung" };
    if (m.vo.h > 0.98 * c.hrMax) return { kind: "skip", reason: "Puls am Anschlag" };
    var o2 = 0.2 * m.vo.v + 3.5;
    return { kind: "sub", o2: o2, value: o2 * (c.hrMax - HR_ZERO) / (m.vo.h - HR_ZERO), vo: m.vo };
  }
  // Gegenprobe nur aus Strecke und Zeit (Daniels und Gilbert), gilt für einen Lauf am Limit
  function vdot(meter, sec) {
    var v = meter / sec * 60, t = sec / 60;
    return (-4.6 + 0.182258 * v + 0.000104 * v * v) / (0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t));
  }
  function runVdot() {
    return runBests().filter(function (b) { return b.best && b.m >= 1000; }).reduce(function (mx, b) {
      var v = vdot(b.m, b.best.v);
      return !mx || v > mx.v ? { v: v, b: b } : mx;
    }, null);
  }
  function runVo2(c) {
    var rows = runs().map(function (a) { return { act: a, r: evalRun(a, c) }; }).reverse();
    var used = rows.filter(function (x) { return x.r.kind === "sub"; }).slice(0, 3), value = null;
    if (used.length) {
      var v = used.map(function (x) { return x.r.value; }).sort(function (p, q) { return p - q; }), mid = Math.floor(v.length / 2);
      value = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
    }
    return { rows: rows, used: used, value: value, kind: "sub", basis: "Läufe mit GPS und Puls", kg: c.kg, hrMax: c.hrMax,
      lo: value !== null ? value * 0.88 : null, hi: value !== null ? value * 1.12 : null };
  }
  function renderRunVo2(c) {
    var s = runVo2(c), big = '<span class="vo2-num', un = '</span><span class="vo2-unit">ml/kg/min</span>', vd = runVdot();
    if (s.value !== null) {
      var nm = normFor(s.value), l = s.used[0];
      $("rVo2Value").innerHTML = big + '">≈ ' + f0(s.value) + un;
      $("rVo2Sub").innerHTML = '<span class="pill warn">grob geschätzt</span>Spanne ' + f0(s.lo) + "–" + f0(s.hi) + "<br>" +
        (s.kg ? "Absolut " + f1(s.value * s.kg / 1000) + " l/min<br>" : "") + "Einordnung: <b>" + nm.name + "</b> (" + nm.pct + ")";
      $("rVo2Basis").innerHTML = (s.used.length > 1 ? "Median aus den letzten " + s.used.length + " passenden Läufen, zuletzt „" : "Aus „") + esc(l.act.name) + "“ am " + dayLabel(l.act.dt) + ": Minute " +
        l.r.vo.a / 60 + "–" + Math.floor(l.r.vo.b / 60) + " mit " + mmss(60000 / l.r.vo.v) + " /km bei Ø " + f0(l.r.vo.h) + " bpm, HFmax " + f0(s.hrMax) + ".";
    } else {
      $("rVo2Value").innerHTML = big + (runPending() ? ' skeleton">00' : '">–') + un;
      $("rVo2Sub").textContent = runPending() ? "Laufdaten werden geladen …" : "Noch kein passender Lauf. Es braucht mindestens 9 Minuten am Stück draußen mit GPS und Puls, ohne Gehpausen.";
      $("rVo2Basis").textContent = "";
    }
    $("rVo2Cross").innerHTML = vd ? "<b>Gegenprobe nur aus dem Tempo: ≈ " + f0(vd.v) + ".</b> Nach Daniels aus " + vd.b.name + " in " + mmss(vd.b.best.v) +
      ". Das wäre dein Wert, wenn du dabei am Limit gelaufen wärst. Nach lockeren Läufen und für Einsteiger fällt er zu niedrig aus." : "";
    renderVo2Gauge(s, "rVo2Gauge", "rVo2Legend");
    $("rVo2Table").innerHTML = s.rows.length ? '<thead><tr><th>Datum</th><th class="num">Pace</th><th class="num">Puls</th><th class="num">VO2max</th></tr></thead><tbody>' + s.rows.slice(0, 12).map(function (x) {
      var r = x.r, d = '<tr><td class="date">' + dayLabel(x.act.dt) + "</td>";
      return r.kind === "sub" ? d + '<td class="num">' + mmss(60000 / r.vo.v) + '</td><td class="num">' + f0(r.vo.h) + '</td><td class="num' + (s.used.indexOf(x) >= 0 ? " used" : "") + '">' + f1(r.value) + "</td></tr>"
        : d + '<td colspan="3" class="muted">' + (r.kind === "pending" ? "wird geladen …" : "nicht verwendet: " + esc(r.reason)) + "</td></tr>";
    }).join("") + "</tbody>" : '<tbody><tr><td class="muted">Noch kein Lauf in den letzten ' + runSpan() + " Wochen.</td></tr></tbody>";
  }

  // Achse für die Pace: oben schnell, unten langsam, Schritte in runden Sekunden
  function paceAxis(f, lo, hi) {
    var st = [10, 15, 30, 60, 120, 300].find(function (s) { return (hi - lo) / s <= 5; }) || 600;
    lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st;
    var y = function (v) { return f.m.t + (v - lo) / (hi - lo) * f.ih; };
    for (var v = lo; v <= hi; v += st) {
      svgEl("line", { x1: f.m.l, x2: f.W - f.m.r, y1: y(v), y2: y(v), class: "g-grid" }, f.svg);
      svgText(mmss(v), { x: f.m.l - 6, y: y(v) + 4, "text-anchor": "end", class: "g-tick" }, f.svg);
    }
    return y;
  }

  function renderRunPace() {
    var box = $("runPaceChart"), list = runs().filter(isGpsRun);
    if (list.length < 2) { box.innerHTML = '<p class="empty">Für einen Verlauf braucht es mindestens zwei Läufe mit GPS.</p>'; return; }
    var f = frame(box, 240, { l: 42, r: 14, t: 18, b: 28 }, "Pace je Lauf über die Zeit, oben ist schneller"), m = f.m;
    var ps = list.map(paceOf);
    var y = paceAxis(f, Math.min.apply(null, ps) - 15, Math.max.apply(null, ps) + 15);
    var t0 = mondayOf(list[0].dt).getTime(), t1 = addDays(todayDate, 1).getTime();
    var x = function (d) { return m.l + (d.getTime() - t0) / (t1 - t0) * f.iw; };
    var every = Math.max(1, Math.ceil(56 / (f.iw / ((t1 - t0) / (7 * 86400000)))));
    for (var d = new Date(t0), wi = 0; d.getTime() <= t1; d = addDays(d, 7), wi++) {
      if (wi % every || x(d) > f.W - m.r - 16) continue;
      svgText(ddmm(d), { x: x(d), y: f.H - 8, "text-anchor": wi ? "middle" : "start", class: "g-tick" }, f.svg);
    }
    var avgs = list.map(function (a, i) {
      var win = list.slice(Math.max(0, i - 4), i + 1);
      return win.reduce(function (s, r) { return s + r.mov; }, 0) / win.reduce(function (s, r) { return s + r.dist; }, 0);
    });
    svgEl("polyline", { points: list.map(function (a, i) { return x(a.dt).toFixed(1) + "," + y(avgs[i]).toFixed(1); }).join(" "), class: "avg-line" }, f.svg);
    list.forEach(function (a, i) {
      var cx = x(a.dt), cy = y(ps[i]), hr = runHr(a);
      svgEl("circle", { cx: cx, cy: cy, r: 5, class: "dot-run" }, f.svg);
      if (i === list.length - 1) svgText(mmss(ps[i]), { x: cx, y: cy - 10, "text-anchor": cx > f.W - m.r - 16 ? "end" : "middle", class: "g-val" }, f.svg);
      var hit = svgEl("circle", { cx: cx, cy: cy, r: 11, class: "dot-hit", tabindex: "0",
        "aria-label": dayLabel(a.dt) + ": " + mmss(ps[i]) + " pro Kilometer auf " + km1(a.dist) + " km" }, f.svg);
      bindTip(hit, "<b>" + esc(a.name) + "</b><br>" + dayLabel(a.dt) + " · " + hhmm(a.dt) + tipRow("", "Pace", mmss(ps[i]) + " /km") +
        tipRow("", "Strecke", km1(a.dist) + " km · " + dur(a.mov)) + (hr ? tipRow("", "Ø Puls", f0(hr) + " bpm") : ""));
    });
  }

  function renderRunLadder() {
    var box = $("runLadder"), list = runs().filter(isGpsRun);
    if (!list.length) { box.innerHTML = '<p class="empty">Noch kein Lauf mit GPS.</p>'; return; }
    var lo = list.reduce(function (mm, a) { return a.dist > mm.dist ? a : mm; }, list[0]);
    var nxt = RUN_LADDER.find(function (s) { return lo.dist < s; }), scale = Math.max(10, Math.ceil(lo.dist));
    var pct = function (km) { return (km / scale * 100).toFixed(2) + "%"; };
    box.innerHTML = '<div class="ladder-facts"><span>Längster Lauf <b>' + f2(lo.dist) + " km</b> am " + ddmm(lo.dt) + "</span>" +
      (nxt ? "<span>Noch <b>" + f2(nxt - lo.dist) + " km</b> bis zur " + nxt + "-km-Stufe</span>" : "<span><b>10 km</b> geschafft</span>") + "</div>" +
      '<div class="road" role="img" aria-label="Längster Lauf ' + f1(lo.dist) + ' km auf dem Weg zu 10 km"><div class="road-track"></div><div class="road-fill" style="width:' + pct(lo.dist) + '"></div>' +
      RUN_LADDER.map(function (s) {
        return '<div class="stone' + (lo.dist >= s ? " done" : s === nxt ? " next" : "") + '" style="left:' + pct(s) + '"><div class="stone-post">' + s + "</div>" +
          (s === nxt ? '<span class="stone-label">nächstes Ziel</span>' : "") + "</div>";
      }).join("") + "</div>" +
      '<p class="small muted">Letzte Läufe draußen</p><ul class="long-list">' + list.slice(-5).reverse().map(function (a) {
        return '<li><span class="muted">' + dayLabel(a.dt) + "</span><span>" + f2(a.dist) + " km · " + dur(a.mov) + '</span><span class="muted">' + mmss(paceOf(a)) + " /km</span></li>";
      }).join("") + "</ul>";
  }

  function renderRunTable(c) {
    var list = runsAll().slice(-20).reverse();
    if (!list.length) { $("runTable").innerHTML = '<tbody><tr><td class="muted">Noch kein Lauf in den letzten ' + runSpan() + " Wochen.</td></tr></tbody>"; return; }
    $("runTable").innerHTML = '<thead><tr><th>Datum</th><th>Lauf</th><th class="num">Strecke</th><th class="num">Zeit</th><th class="num">Pace</th><th class="num">Ø Puls</th><th class="num">TSS</th></tr></thead><tbody>' +
      list.map(function (a) {
        var e = state.runs[a.id], pick = a.counted && e && e.m && e.m.tr, p = paceOf(a), hr = runHr(a), L = a.counted ? runLoad(a, c) : null;
        var load = e && (e.st === "queued" || e.st === "loading"), wait = '<span class="muted">…</span>';
        var hrCell = load ? wait : e && e.st === "error" ? '<span class="muted" title="' + esc(errText(e.err)) + '">?</span>' : hr ? f0(hr) : DASH;
        return '<tr class="' + ((a.counted ? "" : "skipped") + (pick ? " pickable" : "") + (pick && state.run === a.id ? " sel" : "")).trim() + '"' +
          (pick ? ' data-id="' + esc(a.id) + '" tabindex="0" aria-label="' + esc("Details zu " + a.name + " am " + dayLabel(a.dt)) + '"' : "") + ">" +
          '<td class="date">' + dayLabel(a.dt) + "<br>" + hhmm(a.dt) + "</td>" +
          '<td><a class="act-name" href="https://www.strava.com/activities/' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener">' + esc(a.name) + "</a><br>" +
          '<span class="cat"><span class="sw ' + runCls(a) + '"></span>' + runKind(a) + "</span>" + a.flags.map(function (fl) { return '<span class="flag">' + esc(fl) + "</span>"; }).join("") + "</td>" +
          '<td class="num">' + f2(a.dist) + ' km</td><td class="num">' + mmss(a.mov) + '</td><td class="num">' + (p ? mmss(p) : DASH) + "</td>" +
          '<td class="num">' + hrCell + '</td><td class="num">' + (!L ? DASH : load ? wait : f0(L.tss) + '<span class="src">' + srcMark(L.src) + "</span>") + "</td></tr>";
      }).join("") + "</tbody>";
  }

  // ---------- Lauf im Detail ----------
  function renderRunDetail(c) {
    var body = $("runBody"), sel = $("runSel");
    var list = runs().filter(function (a) { var e = state.runs[a.id]; return e && e.m && e.m.tr; }).reverse();
    if (!list.length) {
      sel.hidden = true;
      var bad = runs().map(function (a) { return state.runs[a.id]; }).find(function (e) { return e && e.st === "error"; });
      body.innerHTML = '<p class="empty">' + (runPending() ? "Laufdaten werden geladen …" : bad ? esc(errText(bad.err).replace(/Fahrtdaten/g, "Laufdaten")) : "Noch kein Lauf mit GPS oder Puls. Nach dem nächsten Lauf stehen hier Pace, Puls und Zonen.") + "</p>";
      return;
    }
    if (!state.run || !list.some(function (a) { return a.id === state.run; })) state.run = list[0].id;
    var sig = list.map(function (a) { return a.id; }).join();
    if (sel.getAttribute("data-sig") !== sig) {
      sel.innerHTML = list.map(function (a) {
        return '<option value="' + esc(a.id) + '">' + esc(dayLabel(a.dt) + " · " + a.name + " · " + km1(a.dist) + " km") + "</option>";
      }).join("");
      sel.setAttribute("data-sig", sig);
    }
    sel.value = state.run;
    sel.hidden = false;

    var a = list.find(function (x) { return x.id === state.run; }), e = state.runs[a.id], m = e.m, tr = m.tr, L = runLoad(a, c), p = paceOf(a);
    var kv = [["Strecke", f2(a.dist) + " km", a.hm >= 1 ? f0(a.hm) + " hm" : ""], ["Zeit", mmss(a.mov), "in Bewegung"]];
    if (p) kv.push(["Pace", mmss(p) + " /km", f1(kmh(a)) + " km/h"]);
    if (m.hr) kv.push(["Ø Puls", f0(m.hr) + " bpm", "max " + f0(m.hrMax) + " bpm"]);
    kv.push(["TSS", f0(L.tss), L.src === "hr" ? "aus dem Puls" : "aus der Dauer geschätzt"]);
    if (a.kcal) kv.push(["Energie", f0(a.kcal) + " kcal", "laut Strava"]);
    var cad = e.info && e.info.cad ? e.info.cad : m.cad;
    if (cad) kv.push(["Schrittfrequenz", f0(cad), "Schritte pro Minute"]);
    if (m.mpb) kv.push(["Effizienz", f2(m.mpb) + " m", "pro Herzschlag, mehr ist besser"]);
    var hasV = !!(tr.v && tr.v.some(function (v) { return v > 0; })), hasH = !!(tr.h && tr.h.some(function (v) { return v > 0; }));
    var fast = m.sp && m.sp.length ? Math.min.apply(null, m.sp.map(function (s) { return s.s / s.m; })) : 0;
    body.innerHTML = '<div class="ride-head"><span class="name">' + esc(a.name) + '</span><div class="meta"><span>' + dayLabel(a.dt) + " · " + hhmm(a.dt) + "</span>" +
      '<span class="cat"><span class="sw ' + runCls(a) + '"></span>' + runKind(a) + "</span>" +
      '<a href="https://www.strava.com/activities/' + encodeURIComponent(a.id) + '" target="_blank" rel="noopener">in Strava öffnen</a></div></div>' +
      '<dl class="kv">' + kv.map(function (k) { return "<div><dt>" + k[0] + "</dt><dd>" + k[1] + (k[2] ? "<small>" + k[2] + "</small>" : "") + "</dd></div>"; }).join("") + "</dl>" +
      (hasV ? '<div class="trace"><div class="trace-head"><h3>Pace</h3><span class="small muted">min pro km, oben ist schneller, Strich: Ø ' + mmss(p) + "</span></div><div class=\"chart sm\" id=\"runPace\"></div></div>" : "") +
      (hasH ? '<div class="trace"><div class="trace-head"><h3>Puls</h3><span class="small muted">bpm, grünes Band: deine Zone 2 (' + c.hz.lo + "–" + c.hz.hi + ')</span></div><div class="chart sm" id="runHr"></div></div>' : "") +
      (m.sp && m.sp.length ? '<div class="trace"><div class="trace-head"><h3>Kilometer</h3><span class="small muted">Pace, längerer Balken ist schneller</span></div><ul class="zbars run">' + m.sp.map(function (s, i) {
        return "<li><span class=\"zl\"><b>" + (s.m === 1000 ? "km " + (i + 1) : "letzte " + s.m + " m") + "</b><span>" + (s.h ? "Ø " + s.h + " bpm" : "ohne Puls") + '</span></span><span class="bar"><i style="width:' +
          (fast / (s.s / s.m) * 100).toFixed(1) + '%"></i></span><span class="zv">' + mmss(s.s / s.m * 1000) + " /km</span></li>";
      }).join("") + "</ul></div>" : "") +
      (m.hh ? zoneBlock("Zeit in Pulszonen", "hrz", Calc.zoneTime(m.hh, c.hz.b), HZ_NAMES, rangeLabels(c.hz.b, " bpm"), -1) : "");
    if (hasV) drawRunPace($("runPace"), tr, p);
    if (hasH) drawTrace($("runHr"), { s: tr.s, h: tr.h }, "h", c);
  }

  function drawRunPace(box, tr, mean) {
    var n = tr.v.length, f = frame(box, 170, { l: 42, r: 12, t: 12, b: 24 }, "Pace im Verlauf, oben ist schneller"), m = f.m;
    var pos = tr.v.filter(function (v) { return v > 0; }), slow = mean * 1.5;     // Gehpausen und Ampeln am unteren Rand abschneiden
    var hi = Math.min(slow, Math.max.apply(null, pos)), lo = Math.min(Math.min.apply(null, pos), mean);
    var y = paceAxis(f, lo - 5, hi + 5);
    var vals = tr.v.map(function (v) { return v > 0 ? Math.min(v, hi) : 0; });
    var x = function (k) { return m.l + (n <= 1 ? f.iw / 2 : k / (n - 1) * f.iw); };
    svgEl("line", { x1: m.l, x2: f.W - m.r, y1: y(mean), y2: y(mean), class: "l-ref" }, f.svg);
    svgEl("path", { d: linePath(vals, x, y, true), class: "l-run" }, f.svg);
    var total = n * tr.s / 60, tk = total <= 12 ? 2 : total <= 25 ? 5 : total <= 50 ? 10 : total <= 100 ? 15 : 30;
    for (var t = 0; t <= total + 1e-9; t += tk) {
      var k = Math.min(n - 1, Math.round(t * 60 / tr.s));
      svgText(t === 0 ? "0" : t + " min", { x: x(k), y: f.H - 6, "text-anchor": t === 0 ? "start" : x(k) > f.W - m.r - 20 ? "end" : "middle", class: "g-tick" }, f.svg);
    }
    crosshair(f.svg, {
      n: n, xAt: x, top: m.t, bottom: m.t + f.ih, left: m.l, right: f.W - m.r, W: f.W, H: f.H,
      label: "Pace im Verlauf. Pfeiltasten wandern durch den Lauf.",
      html: function (i) {
        return "<b>Minute " + mmss(i * tr.s) + "</b>" + tipRow("line run", "Pace", tr.v[i] > 0 ? mmss(tr.v[i]) + " /km" : "steht") + (tr.h && tr.h[i] > 0 ? tipRow("line hr", "Puls", tr.h[i] + " bpm") : "");
      },
      dots: function (i) { return vals[i] > 0 ? [{ x: x(i), y: y(vals[i]), cls: "m-run" }] : []; }
    });
  }

  function selectRun(id, open) {
    state.run = id;
    var L = state.last;
    if (!L) return;
    renderRunDetail(L.c);
    renderRunTable(L.c);
    if (open && curRoute !== "laufen-lauf") location.hash = "#laufen-lauf";
  }
  function runOffline() {
    var t = '<p class="empty">Braucht Live-Daten aus Strava.</p>', td = '<tbody><tr><td class="muted">Braucht Live-Daten aus Strava.</td></tr></tbody>';
    ["runBody", "rZone", "runVolChart", "runPaceChart", "runLadder"].forEach(function (id) { $(id).innerHTML = t; });
    ["rBestTable", "runTable", "rVo2Table"].forEach(function (id) { $(id).innerHTML = td; });
    ["sumLVo2", "sumLZonen", "sumLZeiten", "sumLUmfang", "sumLDraussen", "sumLLaeufe"].forEach(function (id) { $(id).textContent = "braucht Strava"; });
    $("laufTiles").innerHTML = '<div class="tile hero"><span class="label">Laufstrecke</span><span class="value">–</span><span class="sub">Braucht Live-Daten aus Strava.</span></div>';
    $("rVo2Value").innerHTML = '<span class="vo2-num">–</span><span class="vo2-unit">ml/kg/min</span>';
    $("rVo2Sub").textContent = "Braucht Live-Daten aus Strava.";
    $("laufLast").innerHTML = $("radLast").innerHTML;
  }

  // ---------- Einstellungen (nur in Home Assistant) ----------
  var SET_IDS = { start: "setStart", goal: "setGoal", when: "setWhen", hr_max: "setHr", hours: "setHours", strength: "setStrength" };
  function deNum(v) { return parseFloat(String(v).trim().replace(",", ".")); }
  function fillSettings() {
    Object.keys(SET_IDS).forEach(function (k) { $(SET_IDS[k]).value = String(CFG[k]).replace(".", ","); });
    CFG.zones.forEach(function (z, i) { $("setZ" + i).value = z; });
    $("setTests").value = CFG.tests.map(function (d) { return d.split("-").reverse().join("."); }).join(", ");
    $("sumSet").textContent = CFG.set ? "VO2max " + CFG.start + " → " + CFG.goal + " · Zone 2 " + (CFG.zones[0] + 1) + "–" + CFG.zones[1] + " bpm" : "Noch nicht eingetragen, gerechnet wird mit Beispielwerten";
  }
  fillSettings();
  $("setForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var msg = $("setMsg"), btn = $("setSave"), out = { zones: [0, 1, 2, 3].map(function (i) { return Math.round(deNum($("setZ" + i).value)); }) };
    Object.keys(SET_IDS).forEach(function (k) { out[k] = k === "when" ? $(SET_IDS[k]).value : deNum($(SET_IDS[k]).value); });
    var bad = false;
    out.tests = $("setTests").value.split(/[,;\s]+/).filter(Boolean).map(function (t) {
      var m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
      if (!m) { bad = true; return ""; }
      return m[3] + "-" + pad(+m[2]) + "-" + pad(+m[1]);
    });
    if (bad) { msg.textContent = "Testtermine bitte als TT.MM.JJJJ eintragen, mit Komma getrennt."; return; }
    btn.disabled = true;
    msg.textContent = "Wird gespeichert …";
    window.TRAINING.save(out).then(function () { location.hash = "#heute"; location.reload(); }, function (err) {
      btn.disabled = false;
      msg.textContent = (err && err.message) || "Speichern hat nicht geklappt.";
    });
  });

  // ---------- Navigation: sechs Bereiche unten, Unterseiten unter „Rad“ und „Laufen“ ----------
  var ROUTES = {
    heute: { page: "p-heute", tab: "heute", title: "Heute" },
    einstellungen: { page: "p-einstellungen", tab: "heute", parent: "heute", title: "Einstellungen", sub: "Ziele und Pulszonen" },
    rad: { page: "p-rad", tab: "rad", title: "Rennrad" },
    "rad-fahrt": { page: "p-rad-fahrt", tab: "rad", parent: "rad", title: "Fahrt im Detail", sub: "Leistung, Puls und Zonen einer Fahrt" },
    "rad-fahrten": { page: "p-rad-fahrten", tab: "rad", parent: "rad", title: "Radeinheiten", sub: "die letzten 14 Fahrten" },
    "rad-form": { page: "p-rad-form", tab: "rad", parent: "rad", title: "Fitness & Form", sub: "Trainingslast der letzten 12 Wochen" },
    "rad-leistung": { page: "p-rad-leistung", tab: "rad", parent: "rad", title: "Leistung & FTP", sub: "Bestwerte, FTP und Zonen" },
    "rad-zonen": { page: "p-rad-zonen", tab: "rad", parent: "rad", title: "Meine Zonen", sub: "Puls, Watt und Zeit in Zonen" },
    "rad-zone2": { page: "p-rad-zone2", tab: "rad", parent: "rad", title: "Zone 2 & Intensität", sub: "Grundlage und Verteilung pro Woche" },
    "rad-umfang": { page: "p-rad-umfang", tab: "rad", parent: "rad", title: "Trainingsstunden", sub: "alle Sportarten pro Woche" },
    "rad-vo2": { page: "p-rad-vo2", tab: "rad", parent: "rad", title: "VO2max", sub: "Schätzung, Verlauf und Einordnung" },
    "rad-draussen": { page: "p-rad-draussen", tab: "rad", parent: "rad", title: "Draußen", sub: "Tempo und Ausdauer-Leiter" },
    "rad-daten": { page: "p-rad-daten", tab: "rad", parent: "rad", title: "Datenqualität", sub: "Hinweise zu deinen Aufzeichnungen" },
    laufen: { page: "p-laufen", tab: "laufen", title: "Laufen" },
    "laufen-lauf": { page: "p-laufen-lauf", tab: "laufen", parent: "laufen", title: "Lauf im Detail", sub: "Pace, Puls und Kilometer eines Laufs" },
    "laufen-vo2": { page: "p-laufen-vo2", tab: "laufen", parent: "laufen", title: "VO2max", sub: "Schätzung aus deinen Läufen" },
    "laufen-zonen": { page: "p-laufen-zonen", tab: "laufen", parent: "laufen", title: "Zonen & Intensität", sub: "Puls beim Laufen" },
    "laufen-zeiten": { page: "p-laufen-zeiten", tab: "laufen", parent: "laufen", title: "Bestzeiten", sub: "von 400 m bis Halbmarathon" },
    "laufen-umfang": { page: "p-laufen-umfang", tab: "laufen", parent: "laufen", title: "Laufkilometer", sub: "pro Woche, letzte 12 Wochen" },
    "laufen-draussen": { page: "p-laufen-draussen", tab: "laufen", parent: "laufen", title: "Draußen", sub: "Pace und Distanz-Leiter" },
    "laufen-laeufe": { page: "p-laufen-laeufe", tab: "laufen", parent: "laufen", title: "Läufe", sub: "die letzten 20 Läufe" },
    kraft: { page: "p-kraft", tab: "kraft", title: "Kraft" },
    essen: { page: "p-essen", tab: "essen", title: "Ernährung" },
    schlaf: { page: "p-schlaf", tab: "schlaf", title: "Schlaf" }
  };
  var curRoute = null, scrollMem = {};
  function routeKey() {
    var k = (location.hash || "").replace(/^#/, "");
    return ROUTES[k] ? k : "heute";
  }
  function updateHeader() {
    var key = curRoute || routeKey(), r = ROUTES[key], sub = r.sub || "", L = state.last;
    if (key === "heute") sub = longDate(todayDate);
    else if (key === "rad") sub = L ? "KW " + L.weeks[L.weeks.length - 1].kw + " · " + f1(L.weeks[L.weeks.length - 1].h.rad + L.weeks[L.weeks.length - 1].h.indoor) + " von " + GOAL_HOURS + " h Radzeit" : "Strava";
    else if (key === "laufen") sub = L ? "KW " + L.weeks[L.weeks.length - 1].kw + " · " + f1(runWeeks(L.weeks.slice(-1), L.c)[0].km) + " km gelaufen" : "Strava";
    else if (key === "kraft") sub = L ? "KW " + L.weeks[L.weeks.length - 1].kw + " · " + L.weeks[L.weeks.length - 1].kraftN + " von " + GOAL_KRAFT + " Einheiten" : "Strava";
    else if (key === "essen") sub = foodHeaderText();
    else if (key === "schlaf") sub = sleepHeaderText();
    $("bigTitle").textContent = r.title;
    $("bigSub").textContent = sub;
    $("appTitle").textContent = r.title;
    $("appSub").textContent = r.parent ? sub : "";
  }
  function applyRoute() {
    var key = routeKey();
    if (key === curRoute) return;
    var prev = curRoute;
    if (prev) scrollMem[prev] = window.scrollY || 0;
    curRoute = key;
    var r = ROUTES[key];
    document.body.classList.toggle("is-sub", !!r.parent);
    Object.keys(ROUTES).forEach(function (k) {
      var el = $(ROUTES[k].page);
      if (!el) return;
      el.hidden = k !== key;
      el.classList.remove("enter", "pop");
      if (k === key && prev) { void el.offsetWidth; el.classList.add("enter"); if (ROUTES[prev] && ROUTES[prev].parent === key) el.classList.add("pop"); }
    });
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) {
      if (t.getAttribute("data-tab") === r.tab) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current");
    });
    $("backBtn").hidden = !r.parent;
    updateHeader();
    var y = prev && ROUTES[prev].parent === key && scrollMem[key] ? scrollMem[key] : 0;
    try { window.scrollTo({ top: y, left: 0, behavior: "instant" }); } catch (e) { window.scrollTo(0, y); }
    onScroll();
    hideAll();
    if (state.acts) renderAll(); else { renderFoodAll(); renderSleepAll(); }
  }
  function onScroll() {
    var h = $("heroTitle");
    $("appbar").classList.toggle("scrolled", document.body.classList.contains("is-sub") || (window.scrollY || 0) > h.offsetTop + h.offsetHeight - 64);
  }
  window.addEventListener("hashchange", applyRoute);
  window.addEventListener("scroll", onScroll, { passive: true });
  $("backBtn").addEventListener("click", function () {
    var r = ROUTES[curRoute];
    location.hash = "#" + (r && r.parent ? r.parent : "heute");
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && ROUTES[curRoute] && ROUTES[curRoute].parent && tip.hidden) location.hash = "#" + ROUTES[curRoute].parent;
  });
  // Tipp auf den aktiven Bereich: zurück zum Anfang bzw. zur Übersicht des Bereichs
  $("tabbar").addEventListener("click", function (e) {
    var t = e.target.closest(".tab");
    if (!t) return;
    var tab = t.getAttribute("data-tab");
    if (curRoute === tab) {
      e.preventDefault();
      try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (err) { window.scrollTo(0, 0); }
    }
  });
  // Fahrten aus Listen und Widgets: die Auswahl vor dem Seitenwechsel setzen
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-ride]");
    if (a) state.sel = a.getAttribute("data-ride");
    var r = e.target.closest && e.target.closest("[data-run]");
    if (r) state.run = r.getAttribute("data-run");
  });
  $("kList").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-k]");
    if (!b) return;
    var id = b.getAttribute("data-k");
    state.openSets[id] = !state.openSets[id];
    renderKList();
    var nb = $("kList").querySelector('button[data-k="' + id + '"]');
    if (nb) nb.focus();
  });
  $("fDays").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-day]");
    if (!b) return;
    state.foodDay = b.getAttribute("data-day");
    renderFoodPage();
  });
  $("fRetry").addEventListener("click", function () { foodRetried = false; loadFood(true); });
  $("slDays").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-night]");
    if (!b) return;
    var ns = allNights();
    state.night = b.getAttribute("data-night");
    state.nightAuto = !!ns.length && state.night === ns[ns.length - 1].date;
    renderSleepPage();
    var nb = $("slDays").querySelector('button[data-night="' + state.night + '"]');
    if (nb) nb.focus({ preventScroll: true });
  });
  $("slTableBtn").addEventListener("click", function () {
    state.tables.sleep = !state.tables.sleep;
    this.setAttribute("aria-pressed", String(state.tables.sleep));
    this.textContent = state.tables.sleep ? "Als Diagramm" : "Als Tabelle";
    renderSleepTrend();
  });
  $("slRetry").addEventListener("click", function () { sleepRetried = false; loadSleep(true); });

  // ---------- Ladeanzeige ----------
  function errText(code) {
    switch (code) {
      case "not_in_manifest": return "Die Seite darf die Fahrtdaten nicht lesen.";
      case "server_unavailable":
      case "rate_limited": return "Strava erlaubt nur 100 Abrufe je Viertelstunde. Der Rest kommt von selbst nach.";
      case "tool_error": return "Strava hat die Fahrtdaten nicht geliefert. Später über „Aktualisieren“ noch einmal versuchen.";
      case "needs_reauth": return "Strava verlangt eine neue Anmeldung: Einstellungen → Geräte & Dienste → Strava.";
      case "server_not_connected": return "Strava ist in Home Assistant nicht verbunden.";
      case "approval_required": return "Der Abruf wurde abgelehnt.";
      default: return "Die Fahrtdaten konnten nicht geladen werden (" + code + ").";
    }
  }
  function renderLoadLine() {
    var el = $("loadLine");
    if (!state.acts) { el.hidden = true; return; }
    var list = bikes(), pend = 0, err = 0, code = null;
    list.forEach(function (a) {
      var e = state.rides[a.id];
      if (!e) return;
      if (e.st === "queued" || e.st === "loading") pend++;
      else if (e.st === "error") { err++; code = e.err; }
    });
    if (pend) {
      var done = list.length - pend;
      el.hidden = false;
      el.innerHTML = '<span class="meter" aria-hidden="true"><span style="width:' + Math.round(done / list.length * 100) + '%"></span></span>' +
        "<span>Fahrtdaten: " + done + " von " + list.length + " ausgewertet …</span>";
    } else if (err) {
      el.hidden = false;
      el.innerHTML = "<span>" + err + (err === 1 ? " Fahrt konnte" : " Fahrten konnten") + " nicht geladen werden. " + esc(errText(code)) + "</span>";
    } else {
      el.hidden = true;
    }
  }

  // ---------- Gesamtrender ----------
  function renderAll() {
    if (!state.acts) return;
    hideAll();
    refreshDates();
    var c = ctx();
    var acts = state.acts;
    var weeks = buildWeeks(acts, c);
    var pm = pmcSeries(c);
    state.last = { c: c, weeks: weeks, pm: pm };
    [
      function () { renderGoal(c); },
      function () { renderGoals(c, weeks); },
      function () { renderWidgets(c, weeks, pm); },
      function () { renderZones(c); },
      function () { renderTiles(c, weeks, pm); },
      function () { renderRadLast(c); },
      function () { renderRadMenu(c, weeks, pm); },
      function () { renderLauf(c, weeks); },
      function () { renderKraft(c, weeks); },
      function () { renderFoodAll(); },
      function () { renderSleepAll(); },
      function () { updateHeader(); },
      function () { renderForm(c, pm); },
      function () { renderDetail(c); },
      function () { renderRideTable(c); },
      function () { renderCurve(c); },
      function () { renderFtp(c); },
      function () { renderBase(c); },
      function () { renderIntensity(c, weeks); },
      function () { renderVolume(weeks); },
      function () { renderVo2(c); },
      function () { renderVo2Trend(c); },
      function () { renderSpeed(acts); },
      function () { renderLadder(acts); },
      function () { renderQuality(acts); },
      function () { renderRunDetail(c); },
      function () { renderRunVo2(c); },
      function () { renderRunZones(c); },
      function () { renderRunPace(); },
      function () { renderRunLadder(); },
      function () { renderRunTable(c); }
    ].forEach(function (fn) {
      try { fn(); } catch (err) { if (window.console) console.error(err); }
    });
    updateCoach();
    renderLoadLine();
  }
  var renderTimer = null;
  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(function () { renderTimer = null; renderAll(); }, 150);
  }
  var lastWidth = window.innerWidth, rt;
  window.addEventListener("resize", function () {
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    clearTimeout(rt);
    rt = setTimeout(function () { if (state.acts) renderAll(); else { renderVo2Gauge(null); renderVo2Gauge(null, "rVo2Gauge", "rVo2Legend"); renderSleepAll(); } }, 150);
  });
  renderVo2Gauge(null);
  renderVo2Gauge(null, "rVo2Gauge", "rVo2Legend");

  // Umschalter Diagramm / Tabelle
  function bindTableToggle(btnId, key) {
    $(btnId).addEventListener("click", function () {
      state.tables[key] = !state.tables[key];
      this.setAttribute("aria-pressed", String(state.tables[key]));
      this.textContent = state.tables[key] ? "Als Diagramm" : "Als Tabelle";
      renderAll();
    });
  }
  bindTableToggle("volTableBtn", "vol");
  bindTableToggle("intTableBtn", "int");
  bindTableToggle("pmcTableBtn", "pmc");
  bindTableToggle("runVolTableBtn", "runVol");
  function setCurveKg(on) {
    state.curveKg = on;
    $("curveW").setAttribute("aria-pressed", String(!on));
    $("curveKg").setAttribute("aria-pressed", String(on));
    if (state.last) renderCurve(state.last.c);
  }
  $("curveW").addEventListener("click", function () { setCurveKg(false); });
  $("curveKg").addEventListener("click", function () { setCurveKg(true); });
  $("rideSel").addEventListener("change", function () { selectRide(this.value, false); });
  $("rideTable").addEventListener("click", function (ev) {
    if (ev.target.closest("a")) return;
    var tr = ev.target.closest("tr[data-id]");
    if (tr) selectRide(tr.getAttribute("data-id"), true);
  });
  $("rideTable").addEventListener("keydown", function (ev) {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    var tr = ev.target.closest("tr[data-id]");
    if (!tr || ev.target !== tr) return;
    ev.preventDefault();
    selectRide(tr.getAttribute("data-id"), true);
  });

  $("runSel").addEventListener("change", function () { selectRun(this.value, false); });
  $("runTable").addEventListener("click", function (ev) {
    if (ev.target.closest("a")) return;
    var tr = ev.target.closest("tr[data-id]");
    if (tr) selectRun(tr.getAttribute("data-id"), true);
  });
  $("runTable").addEventListener("keydown", function (ev) {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    var tr = ev.target.closest("tr[data-id]");
    if (!tr || ev.target !== tr) return;
    ev.preventDefault();
    selectRun(tr.getAttribute("data-id"), true);
  });

  // ---------- Status & Fehler ----------
  function setSync(kind, text) {
    $("syncDot").className = "sync-dot" + (kind === "live" ? " live" : kind === "err" ? " err" : "");
    $("syncText").textContent = text;
  }
  function stampText(ms) {
    var d = new Date(ms);
    var sameDay = d.toDateString() === new Date().toDateString();
    return "Stand " + (sameDay ? "heute " : ddmm(d) + " ") + hhmm(d);
  }
  var AUTHZ = { needs_reauth: 1, server_not_connected: 1, selection_required: 1, blocked_by_policy: 1, approval_required: 1, not_in_manifest: 1, consent_required: 1 };
  function errorCopy(err) {
    var c = err && err.code;
    switch (c) {
      case "needs_reauth": return { text: "Strava verlangt eine neue Anmeldung: in Home Assistant unter Einstellungen → Geräte & Dienste → Strava.", retry: false };
      case "server_not_connected": return { text: "Strava ist in Home Assistant nicht verbunden. Prüfe die Integration „Strava (Unofficial)“ unter Einstellungen → Geräte & Dienste.", retry: false };
      case "selection_required": return { text: "Strava ist mehrfach verbunden.", retry: false };
      case "not_in_manifest": return { text: "Strava ist für diese Seite nicht freigegeben. Lade die Seite neu, um die Freigabe noch einmal zu erteilen.", retry: false };
      case "consent_required": return { text: "Erlaube Strava für diese Seite, damit die Daten geladen werden können.", retry: true };
      case "approval_required": return { text: "Der Abruf braucht deine Freigabe für Strava.", retry: true };
      case "blocked_by_policy": return { text: "Das Training sieht nur, wer in Home Assistant Verwalter ist.", retry: false };
      case "server_unavailable":
      case "rate_limited": return { text: "Strava antwortet gerade nicht oder erlaubt in dieser Viertelstunde keine Abrufe mehr. Versuch es später noch einmal.", retry: true };
      case "tool_error": return { text: "Strava hat einen Fehler gemeldet: " + (err.message || "unbekannt"), retry: true };
      case "not_granted":
      case "capability_disabled":
      case "capability_removed": return { text: "Live-Daten gibt es hier nicht.", retry: false };
      default: return { text: "Die Strava-Daten konnten nicht geladen werden (" + (c || "unbekannter Fehler") + ").", retry: true };
    }
  }
  function showPageMsg(text, isError, retry) {
    $("pageMsg").hidden = false;
    $("pageMsg").className = "msg" + (isError ? "" : " info");
    $("pageMsgText").textContent = text;
    $("pageMsgBtn").hidden = !retry;
  }
  function hidePageMsg() { $("pageMsg").hidden = true; }
  function offline(text) {
    setSync("err", "Offline");
    showPageMsg(text, true, false);
    goalOffline("Braucht Live-Daten aus Strava.");
    vo2Offline("Die VO2max braucht Live-Daten aus Strava.");
    vo2TrendOffline("Der Verlauf braucht Live-Daten aus Strava.");
    var t = '<p class="empty">Braucht Live-Daten aus Strava.</p>';
    ["formSum", "rideBody", "curveChart", "ftpBox", "baseSum", "intChart", "volChart", "speedChart", "ladder", "kCal", "kWeeks", "kEx"].forEach(function (id) { $(id).innerHTML = t; });
    $("rideTable").innerHTML = '<tbody><tr><td class="muted">Braucht Live-Daten aus Strava.</td></tr></tbody>';
    $("qual").innerHTML = '<li class="muted">Braucht Live-Daten aus Strava.</li>';
    var row = '<div class="row"><span class="row-text"><span class="row-t">Keine Live-Daten</span><span class="row-s plain">Öffne „Training“ in der Seitenleiste.</span></span></div>';
    $("radLast").innerHTML = row;
    runOffline();
    $("kList").innerHTML = row;
    ["wFormVal", "wKraftVal"].forEach(function (id) { $(id).classList.remove("skeleton"); $(id).textContent = "–"; });
    $("wFormSub").textContent = "Braucht Strava";
    $("wKraftSub").textContent = "Braucht Strava";
    $("wRideBody").innerHTML = '<p class="w-sub">Braucht Live-Daten aus Strava.</p>';
    zoneStatic("Watt und Wochenzeit brauchen Live-Daten aus Strava.");
    $("zHero").innerHTML = t;
    ["zHrTable", "zPwTable", "zTime"].forEach(function (id) { $(id).innerHTML = ""; });
    $("zPwNote").textContent = "";
    drawRings($("ringsSvg"), [{ pct: 0, cls: "r-rad" }, { pct: 0, cls: "r-kraft" }], "Wochenziele brauchen Live-Daten aus Strava");
    $("ringsLegend").innerHTML = '<li><span class="dot rad"></span><span class="lbl">Radzeit</span><span class="val">–</span></li><li><span class="dot kraft"></span><span class="lbl">Kraft</span><span class="val">–</span></li>';
    $("kBig").innerHTML = "–";
    $("kBigSub").textContent = "Braucht Live-Daten aus Strava.";
    $("kFacts").innerHTML = '<div><span class="k">Zeit</span><span class="v">–</span></div><div><span class="k">Ø der Vorwochen</span><span class="v">–</span></div><div><span class="k">Zuletzt</span><span class="v">–</span></div>';
    drawRings($("kRing"), [{ pct: 0, cls: "r-kraft" }], "Krafteinheiten brauchen Live-Daten aus Strava");
    ["sumForm", "sumLeistung", "sumZone2", "sumUmfang", "sumVo2", "sumDraussen", "sumFahrten", "sumDaten"].forEach(function (id) { $(id).textContent = "braucht Strava"; });
    $("tiles").innerHTML = '<div class="tile hero"><span class="label">Radzeit</span><span class="value">–</span><span class="sub">Braucht Live-Daten aus Strava.</span></div>';
    state.food = { st: "error", code: "not_granted" };
    renderFoodAll();
    state.sleep = { st: "error", code: "not_granted" };
    renderSleepAll();
  }

  // ---------- Live-Daten ----------
  var mcp = null;
  var gen = 0;
  var unwatch = null;

  function payloadOf(res) {
    var p = res && res.payload;
    if (typeof p === "string") { try { p = JSON.parse(p); } catch (e) { p = null; } }
    return p;
  }
  function pageInfo(p) {
    var more = p.has_next_page !== undefined ? p.has_next_page : (p.pageInfo && p.pageInfo.hasNextPage);
    var cur = p.end_cursor !== undefined ? p.end_cursor : (p.pageInfo && p.pageInfo.endCursor);
    return { more: !!more, cursor: cur || null };
  }

  function onActivities(ev) {
    if (ev.type === "error") {
      var code = ev.error && ev.error.code;
      if (code === "user_changed") return;
      var c = errorCopy(ev.error);
      if (AUTHZ[code] || !state.acts) {
        if (AUTHZ[code]) state.acts = null;
        setSync("err", "Keine Verbindung");
        showPageMsg(c.text, true, c.retry);
        goalOffline("Keine Verbindung zu Strava, siehe Hinweis oben.");
      } else {
        setSync("err", (state.storedAt ? stampText(state.storedAt) + " · " : "") + "Aktualisierung fehlgeschlagen");
      }
      return;
    }
    var res = ev.result;
    var p = payloadOf(res);
    if (!p || !Array.isArray(p.activities)) {
      setSync("err", "Unerwartete Antwort");
      showPageMsg("Strava hat Daten in einem unerwarteten Format geliefert.", true, true);
      return;
    }
    var stamp = res.cache && res.cache.storedAt ? res.cache.storedAt : Date.now();
    var revalidating = !!(res.cache && res.cache.revalidating);
    var my = ++gen;
    collectPages(p).then(function (out) {
      if (my !== gen) return;
      state.acts = clean(out.all);
      state.listComplete = out.complete;
      state.storedAt = stamp;
      hidePageMsg();
      setSync("live", "Strava · " + stampText(stamp) + (revalidating ? " · aktualisiert …" : ""));
      syncRides(false);
      syncRuns(false);
      renderAll();
      pruneStore();
      pruneRunStore();
      loadOldRuns(false);
      loadSets(false);
    });
  }

  function collectPages(first) {
    var all = first.activities.slice();
    var info = pageInfo(first);
    var pages = 1;
    function next() {
      if (!info.more || !info.cursor) return Promise.resolve({ all: all, complete: true });
      if (pages >= 4) return Promise.resolve({ all: all, complete: false });
      var input = {};
      for (var k in LIST_INPUT) input[k] = LIST_INPUT[k];
      input.after = info.cursor;
      return mcp.callTool(SERVER, "list_activities", input, { cache: { staleTime: 300000, gcTime: 3600000 } }).then(function (res) {
        var pp = payloadOf(res);
        if (!pp || !Array.isArray(pp.activities)) return { all: all, complete: false };
        all = all.concat(pp.activities);
        info = pageInfo(pp);
        pages++;
        return next();
      }).catch(function () { return { all: all, complete: false }; });
    }
    return next();
  }

  function loadProfile(refresh) {
    var opts = { cache: { staleTime: 300000, gcTime: 86400000 } };
    if (refresh) opts.cache.refresh = true;
    mcp.callTool(SERVER, "get_athlete_profile", undefined, opts).then(function (res) {
      state.profile = payloadOf(res); state.profileFailed = false; scheduleRender();
    }).catch(function () { state.profileFailed = true; scheduleRender(); });
    mcp.callTool(SERVER, "get_athlete_zones", undefined, opts).then(function (res) {
      state.zones = payloadOf(res); state.zonesFailed = false; scheduleRender();
    }).catch(function () { state.zonesFailed = true; scheduleRender(); });
  }

  function startWatch() {
    if (unwatch) { try { unwatch(); } catch (e) {} }
    unwatch = mcp.watchTool(SERVER, "list_activities", LIST_INPUT, onActivities, {
      cache: { staleTime: 120000, gcTime: 86400000 },
      refetchInterval: 5 * 60 * 1000
    });
  }

  function refreshAll() {
    if (!mcp) return;
    setSync("", "Aktualisiere …");
    var btn = $("refreshBtn");
    btn.classList.add("spin");
    setTimeout(function () { btn.classList.remove("spin"); }, 1200);
    var inv = mcp.invalidate ? mcp.invalidate(SERVER, "list_activities") : Promise.resolve();
    Promise.resolve(inv).catch(function () {}).then(function () {
      startWatch();
      loadProfile(true);
      syncRides(true);
      syncRuns(true);
      loadOldRuns(true);
      loadSets(true);
    });
    foodRetried = false;
    loadFood(true);
    sleepRetried = false;
    loadSleep(true);
  }

  // ---------- Wochen-Check (Claude) ----------
  var sampleNs = null;
  var coachAbort = null;
  function coachInput() { return ""; }
  $("coachBtn").addEventListener("click", function () {
    if (!sampleNs || !state.last) return;
    var btn = this, out = $("coachOut");
    btn.disabled = true;
    out.className = "coach-out idle";
    out.textContent = "Claude denkt nach …";
    if (coachAbort) coachAbort.abort();
    coachAbort = new AbortController();
    sampleNs(coachInput(), {
      signal: coachAbort.signal,
      onText: function (ev) { out.className = "coach-out"; out.textContent = ev.text; }
    }).then(function (r) {
      out.className = "coach-out";
      out.textContent = r.text;
    }).catch(function (e) {
      var c = e && e.code;
      out.className = "coach-out idle";
      if (c === "cancelled") return;
      if (c === "not_granted") { out.textContent = "Du hast Claude für diese Seite nicht freigegeben. Lade die Seite neu, um es noch einmal zu erlauben."; return; }
      if (c === "rate_limited") { out.textContent = "Gerade zu viele Anfragen. Versuch es in ein paar Minuten noch einmal."; return; }
      out.textContent = (e && e.text ? e.text + "\n\n" : "") + "Die Bewertung hat nicht geklappt (" + (c || "Fehler") + "). Versuch es noch einmal.";
    }).then(function () { btn.disabled = false; });
  });
  function updateCoach() {
    $("coachCard").hidden = !sampleNs;
    $("coachBtn").disabled = !sampleNs || !state.last;
  }

  // ---------- Start ----------
  $("refreshBtn").addEventListener("click", refreshAll);
  $("pageMsgBtn").addEventListener("click", refreshAll);
  applyRoute();
  renderFoodAll();
  renderSleepAll();

  if (!window.claude || typeof window.claude.use !== "function") {
    offline("Keine Verbindung zu Home Assistant.");
    return;
  }
  window.claude.use("sample").then(function (ns) { sampleNs = ns; updateCoach(); }).catch(function () {});
  window.claude.use("mcp").then(function (ns) {
    if (!ns) {
      offline("Keine Verbindung zu Home Assistant.");
      return;
    }
    mcp = ns;
    setSync("", "Lade Strava-Daten …");
    startWatch();
    loadProfile(false);
    loadFood(false);
    loadSleep(false);
  });
})();
