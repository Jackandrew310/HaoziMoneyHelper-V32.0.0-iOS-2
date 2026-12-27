/* ============================================================================
 * @MODULE: version_ssot.js — Haozi Money Helper Single Source of Truth (SSOT)
 * + Unified Monotonic Entity Hydration Pool (window.HaoziEntityPool, v31.35.0)
 * Zero !important, zero @layer, zero DOM observers.
 * ============================================================================ */
(function (root, factory) {
  var ver = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = ver;
  }
  if (root) {
    root.HAOZI_VERSION = ver;
  }
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  var V = Object.freeze({
    full: "32.0.0",
    short: "v31.38",
    build: 3400,
    assetRev: "32.0.0",
    syncSchema: 2700,
    minPeerSchema: 2500,
    cacheEpoch: "32.0.0-r1"
  });

  function hydrateDomVersion() {
    if (typeof document === "undefined") return;
    try {
      if (document.title && /v\d+\.\d+/.test(document.title)) {
        document.title = document.title.replace(/v\d+\.\d+(?:\.\d+)?/, V.short);
      }
      var ids = ["sidebarVersion", "drawerVersion", "guideVersion"];
      for (var i = 0; i < ids.length; i++) {
        var el = document.getElementById(ids[i]);
        if (el) el.textContent = V.short;
      }
      var nodes = document.querySelectorAll("[data-hz-ver]");
      for (var j = 0; j < nodes.length; j++) {
        nodes[j].textContent = nodes[j].getAttribute("data-hz-ver") === "full" ? V.full : V.short;
      }
    } catch (_) {}
  }

  /* ---------- Unified Monotonic Entity Hydration Pool (Win + iOS) ---------- */
  (function initEntityPool() {
    var g = (typeof window !== "undefined") ? window : globalThis;
    if (!g || g.HaoziEntityPool) return;
    var LS_KEY = "hz_entity_pool_v1";
    var MAX_ITEMS = 360;
    var store = Object.create(null);
    var listeners = [];
    var saveTimer = null;

    function normKey(raw) {
      var s = String(raw || "").trim();
      if (!s) return "";
      if (/^crypto\./i.test(s)) return "crypto." + s.slice(7).toUpperCase();
      if (/^\d{1,3}\.[A-Za-z0-9._-]+$/.test(s)) return s.toUpperCase();
      if (/^\d{6}$/.test(s)) return ((s[0] === "6" || s[0] === "5" || s[0] === "9") ? "1." : "0.") + s;
      return s.toUpperCase();
    }

    function codeOf(key) {
      var idx = key.indexOf(".");
      return idx >= 0 ? key.slice(idx + 1) : key;
    }

    function isGoodName(name, code) {
      var s = String(name || "").trim();
      if (!s || s === "--" || s === "—" || s === "未知" || s === "选择股票" || s === "N/A") return false;
      if (code && s.toUpperCase() === String(code).toUpperCase()) return false;
      if (/^\d{5,6}$/.test(s) || /^[01]\.\d{5,6}$/.test(s)) return false;
      return true;
    }

    function isGoodSummary(v) {
      var s = String(v || "").replace(/\s+/g, " ").trim();
      return Boolean(s && s.length >= 2 && !/^(-+|—+|暂无|无|N\/A)$/i.test(s));
    }

    function posNum(v) {
      if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
      var n = Number(v);
      return (Number.isFinite(n) && n > 0) ? n : null;
    }

    function finNum(v) {
      if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
      var n = Number(v);
      return Number.isFinite(n) ? n : null;
    }

    // Load persisted LKG pool
    try {
      if (g.localStorage) {
        var rawSaved = g.localStorage.getItem(LS_KEY);
        if (rawSaved) {
          var parsed = JSON.parse(rawSaved);
          if (parsed && typeof parsed === "object") {
            var ks = Object.keys(parsed);
            for (var i = 0; i < ks.length; i++) {
              var k = normKey(ks[i]);
              if (k && parsed[ks[i]] && typeof parsed[ks[i]] === "object") {
                store[k] = parsed[ks[i]];
              }
            }
          }
        }
      }
    } catch (_) {}

    function schedulePersist() {
      if (saveTimer || !g.localStorage) return;
      saveTimer = setTimeout(function () {
        saveTimer = null;
        try {
          var keys = Object.keys(store);
          if (keys.length > MAX_ITEMS) {
            keys.sort(function (a, b) { return (store[b].updated_at || 0) - (store[a].updated_at || 0); });
            var trimmed = Object.create(null);
            for (var i = 0; i < MAX_ITEMS; i++) trimmed[keys[i]] = store[keys[i]];
            store = trimmed;
          }
          g.localStorage.setItem(LS_KEY, JSON.stringify(store));
        } catch (_) {}
      }, 900);
    }

    function nonNegNum(v) {
      if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
      var n = Number(v);
      return (Number.isFinite(n) && n >= 0) ? n : null;
    }

    function extractQuoteDate(obj) {
      if (!obj || typeof obj !== "object") return "";
      var raw = obj.trade_date || obj.quote_date || obj.date || obj.time || obj.ts || "";
      if (typeof raw === "number" && Number.isFinite(raw) && raw > 1e9) {
        try {
          var ms = raw < 1e12 ? raw * 1000 : raw;
          return new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
        } catch (_) { return ""; }
      }
      var s = String(raw || "").trim();
      var m = s.match(/(\d{4}-\d{2}-\d{2})/);
      return m ? m[1] : "";
    }

    function extractQuoteTs(obj) {
      if (!obj || typeof obj !== "object") return 0;
      var raw = obj.quote_ts != null ? obj.quote_ts : (obj.ts != null ? obj.ts : obj.updated_at);
      if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return raw < 1e12 ? raw * 1000 : raw;
      if (typeof raw === "string" && raw.trim()) {
        var p = Date.parse(raw.trim());
        if (Number.isFinite(p) && p > 0) return p;
      }
      return 0;
    }

    function ingest(secid, patch, sourceTag) {
      var key = normKey(secid || (patch && (patch.secid || patch.code)));
      if (!key || !patch || typeof patch !== "object") return null;
      var cur = store[key] || { secid: key, code: codeOf(key), updated_at: 0 };
      var changed = [];
      var cd = String(patch.code || cur.code || codeOf(key));

      if (isGoodName(patch.name, cd) && cur.name !== String(patch.name).trim()) {
        cur.name = String(patch.name).trim();
        changed.push("name");
      }
      if (patch.region && !cur.region) {
        cur.region = String(patch.region).toUpperCase();
        changed.push("region");
      }

      // v31.35.0 P3-3c: Atomic date/time-ordered quote-group replacement (never splice old pct/volume onto a different day's price, never drop explicit 0)
      var inPrice = posNum(patch.price != null ? patch.price : patch.close);
      var inPrevC = posNum(patch.prev_close != null ? patch.prev_close : patch.pre_close);
      var inOpen = posNum(patch.open);
      var inHigh = posNum(patch.high);
      var inLow = posNum(patch.low);
      var inVol = nonNegNum(patch.volume !== undefined ? patch.volume : patch.vol);
      var inAmt = nonNegNum(patch.amount);
      var inTurn = nonNegNum(patch.turnover !== undefined ? patch.turnover : (patch.turnover_rate !== undefined ? patch.turnover_rate : (patch.turnover_pct !== undefined ? patch.turnover_pct : (patch.turn !== undefined ? patch.turn : (patch.hsl !== undefined ? patch.hsl : patch.hs)))));
      var inAmp = finNum(patch.amplitude);
      if (inAmp !== null && inAmp < 0) inAmp = null;
      var inChg = finNum(patch.change_pct !== undefined ? patch.change_pct : patch.pct);
      var hasQuotePayload = (inPrice !== null || inPrevC !== null || inOpen !== null || inHigh !== null || inLow !== null || inVol !== null || inAmt !== null || inChg !== null);

      var inDate = extractQuoteDate(patch);
      var inTs = extractQuoteTs(patch);
      var curDate = String(cur.quote_date || "");
      var curTs = Number(cur.quote_ts || 0);
      var isStaleQuote = false;
      if (hasQuotePayload) {
        if (curDate && inDate && inDate < curDate) {
          isStaleQuote = true;
        } else if (curDate && inDate && inDate === curDate && curTs > 0 && inTs > 0 && inTs < curTs) {
          isStaleQuote = true;
        }
      }

      if (hasQuotePayload && !isStaleQuote) {
        var isNewDayOrFullReplace = Boolean((inDate && curDate && inDate > curDate) || (inPrice !== null && (inDate !== curDate || cur.price !== inPrice)));
        if (isNewDayOrFullReplace && inPrice !== null) {
          // Clear previous quote group so stale change_pct / volume / prev_close from another trading day can never leak in
          var qGroupFields = ["price", "prev_close", "open", "high", "low", "volume", "amount", "turnover", "amplitude", "change_pct"];
          for (var qi = 0; qi < qGroupFields.length; qi++) {
            var qf = qGroupFields[qi];
            if (cur[qf] !== undefined) { delete cur[qf]; changed.push(qf); }
          }
        }
        var qAssign = [
          ["price", inPrice],
          ["prev_close", inPrevC],
          ["open", inOpen],
          ["high", inHigh],
          ["low", inLow],
          ["volume", inVol],
          ["amount", inAmt],
          ["turnover", inTurn],
          ["amplitude", inAmp],
          ["change_pct", inChg],
        ];
        for (var qa = 0; qa < qAssign.length; qa++) {
          var qk = qAssign[qa][0], qv = qAssign[qa][1];
          if (qv !== null && cur[qk] !== qv) { cur[qk] = qv; changed.push(qk); }
        }
        if (cur.change_pct === undefined && cur.price > 0 && cur.prev_close > 0) {
          cur.change_pct = Math.round(((cur.price - cur.prev_close) / cur.prev_close) * 10000) / 100;
          changed.push("change_pct");
        }
        if (inDate && cur.quote_date !== inDate) { cur.quote_date = inDate; changed.push("quote_date"); }
        if (inTs > 0 && cur.quote_ts !== inTs) { cur.quote_ts = inTs; }
        if (sourceTag) cur.quote_source = String(sourceTag);
      }

      var fundFields = [
        ["total_cap_yi", ["total_cap_yi"]],
        ["float_cap_yi", ["float_cap_yi"]],
        ["amount_yi", ["amount_yi"]]
      ];
      for (var i = 0; i < fundFields.length; i++) {
        var dst = fundFields[i][0];
        var srcs = fundFields[i][1];
        for (var j = 0; j < srcs.length; j++) {
          var nv = posNum(patch[srcs[j]]);
          if (nv !== null) {
            if (cur[dst] !== nv) { cur[dst] = nv; changed.push(dst); }
            break;
          }
        }
      }
      var pe = finNum(patch.pe_ttm);
      if (pe !== null && pe !== 0 && cur.pe_ttm !== pe) { cur.pe_ttm = pe; changed.push("pe_ttm"); }
      if (isGoodSummary(patch.summary) && cur.summary !== String(patch.summary).trim()) {
        cur.summary = String(patch.summary).replace(/\s+/g, " ").trim();
        changed.push("summary");
      }
      if (patch.sector && String(patch.sector).trim() && cur.sector !== String(patch.sector).trim()) {
        cur.sector = String(patch.sector).trim();
        changed.push("sector");
      }
      if (Array.isArray(patch.industries) && patch.industries.length && (!cur.industries || !cur.industries.length)) {
        cur.industries = patch.industries.slice(0, 6);
        changed.push("industries");
      }
      if (Array.isArray(patch.concepts) && patch.concepts.length && (!cur.concepts || !cur.concepts.length)) {
        cur.concepts = patch.concepts.slice(0, 8);
        changed.push("concepts");
      }

      if (changed.length > 0) {
        cur.updated_at = Date.now();
        if (sourceTag) cur.last_source = String(sourceTag);
        store[key] = cur;
        schedulePersist();
        for (var k = 0; k < listeners.length; k++) {
          try { listeners[k](key, cur, changed, sourceTag || ""); } catch (_) {}
        }
      } else if (!store[key]) {
        store[key] = cur;
      }
      return cur;
    }

    function get(secid) {
      var key = normKey(secid);
      return key ? (store[key] || null) : null;
    }

    function getName(secid) {
      var rec = get(secid);
      return (rec && isGoodName(rec.name, rec.code)) ? rec.name : "";
    }

    function hydrate(secid, target) {
      if (!target || typeof target !== "object") return target;
      var rec = get(secid || target.secid || target.code);
      if (!rec) return target;
      var cd = String(target.code || rec.code || "");
      if (!isGoodName(target.name, cd) && isGoodName(rec.name, cd)) target.name = rec.name;
      // v31.35.0 P3-3c: Never mix quote fields across different trading dates or different prices, and never treat explicit 0 (volume/amount/turnover/change_pct/amplitude) as empty
      var tgtDate = extractQuoteDate(target);
      var recDate = String(rec.quote_date || "");
      var tgtHasPx = posNum(target.price != null ? target.price : target.close) !== null;
      var dateMismatch = Boolean(tgtDate && recDate && tgtDate !== recDate);
      var priceMismatch = Boolean(tgtHasPx && rec.price > 0 && Math.abs(Number(target.price != null ? target.price : target.close) - Number(rec.price)) > 1e-6);
      var allowQuoteHydrate = !dateMismatch && !priceMismatch;
      var quoteKeys = { price: 1, prev_close: 1, open: 1, high: 1, low: 1, volume: 1, amount: 1, turnover: 1, amplitude: 1, change_pct: 1 };
      var zeroValidKeys = { volume: 1, amount: 1, turnover: 1, amplitude: 1, change_pct: 1 };
      var keys = ["price", "prev_close", "open", "high", "low", "volume", "amount", "turnover", "total_cap_yi", "float_cap_yi", "amount_yi", "pe_ttm", "amplitude", "change_pct", "sector", "summary"];
      for (var i = 0; i < keys.length; i++) {
        var f = keys[i];
        if (quoteKeys[f] && !allowQuoteHydrate) continue;
        var curV = target[f];
        var empty = (curV === null || curV === undefined || curV === "" || (typeof curV === "number" && (!Number.isFinite(curV) || (!zeroValidKeys[f] && curV <= 0))));
        if (empty && rec[f] !== undefined && rec[f] !== null) {
          target[f] = rec[f];
        }
      }
      if (allowQuoteHydrate && (target.turnover_rate === undefined || target.turnover_rate === null || target.turnover_rate === "") && rec.turnover !== undefined && rec.turnover !== null) {
        target.turnover_rate = rec.turnover;
      }
      return target;
    }

    function subscribe(fn) {
      if (typeof fn !== "function") return function () {};
      listeners.push(fn);
      return function () {
        var idx = listeners.indexOf(fn);
        if (idx >= 0) listeners.splice(idx, 1);
      };
    }

    g.HaoziEntityPool = Object.freeze({
      normKey: normKey,
      isGoodName: isGoodName,
      ingest: ingest,
      get: get,
      getName: getName,
      hydrate: hydrate,
      subscribe: subscribe
    });
  })();

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", hydrateDomVersion, { once: true });
    } else {
      hydrateDomVersion();
    }
  }

  return V;
});
