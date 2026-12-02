/* CheckFirst — plain-English Solana token safety checker.
   Data: CoinGecko onchain API (Pro with a user key, public GeckoTerminal
   endpoints without one) + RugCheck safety report. No mock data: if a
   source fails, the app says so honestly instead of inventing numbers. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var form = $("check-form"), input = $("ca-input"), btn = $("check-btn");
  var statusEl = $("status"), errorEl = $("error"), resultEl = $("result");
  var verdictEl = $("verdict");

  var GT = "https://api.geckoterminal.com/api/v2";
  var CG_PRO = "https://pro-api.coingecko.com/api/v3/onchain";
  var RUG = "https://api.rugcheck.xyz/v1/tokens";

  function getKey() { try { return localStorage.getItem("cf_cg_key") || ""; } catch (e) { return ""; } }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function fmtUSD(n) {
    if (n === null || n === undefined || isNaN(n)) return "—";
    if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
    if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
    return "$" + n.toFixed(2);
  }
  function fmtPrice(n) {
    if (n === null || n === undefined || isNaN(n)) return "—";
    if (n >= 1) return "$" + n.toFixed(2);
    if (n >= 0.01) return "$" + n.toFixed(4);
    return "$" + n.toFixed(6);
  }
  function fmtPct(n) { return (n === null || n === undefined || isNaN(n)) ? "—" : n.toFixed(1) + "%"; }
  function timeAgo(iso) {
    if (!iso) return "unknown age";
    var s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + " min old";
    if (s < 86400) return Math.round(s / 3600) + " hours old";
    if (s < 86400 * 30) return Math.round(s / 86400) + " days old";
    if (s < 86400 * 365) return Math.round(s / (86400 * 30)) + " months old";
    return Math.round(s / (86400 * 365)) + " years old";
  }
  function shortAddr(a) { return a.slice(0, 6) + "…" + a.slice(-4); }

  async function fetchJSON(url, opts) {
    opts = opts || {};
    var headers = { "Accept": "application/json" };
    var key = getKey();
    if (opts.pro && key) headers["x-cg-pro-api-key"] = key;
    for (var attempt = 0; attempt < 2; attempt++) {
      try {
        var res = await fetch(url, { headers: headers });
        if (res.status === 429 && attempt === 0) { await sleep(2500); continue; }
        if (!res.ok) return { ok: false, status: res.status };
        return { ok: true, data: await res.json() };
      } catch (e) {
        if (attempt === 0) { await sleep(1500); continue; }
        return { ok: false, status: 0 };
      }
    }
    return { ok: false, status: 0 };
  }

  /* Fetch token + top pool. Pro mode uses the CoinGecko onchain API with
     the user's key; otherwise the public GeckoTerminal endpoints. */
  async function getMarket(addr) {
    var pro = !!getKey();
    var base = pro ? CG_PRO : GT;
    var t = await fetchJSON(base + "/networks/solana/tokens/" + addr, { pro: pro });
    var p = await fetchJSON(base + "/networks/solana/tokens/" + addr + "/pools?page=1", { pro: pro });
    if (!t.ok) return { ok: false, status: t.status, pro: pro };
    var a = (t.data.data && t.data.data.attributes) || {};
    var pools = (p.ok && p.data.data) || [];
    var best = null;
    pools.forEach(function (pl) {
      var pa = pl.attributes || {};
      var liq = parseFloat(pa.reserve_in_usd || 0);
      if (!best || liq > best.liq) best = { liq: liq, created: pa.pool_created_at, change24: (pa.price_change_percentage || {}).h24 };
    });
    return {
      ok: true, pro: pro,
      name: a.name || "Unknown token", symbol: a.symbol || "?",
      image: a.image_url || "", price: parseFloat(a.price_usd),
      fdv: parseFloat(a.fdv_usd), mcap: parseFloat(a.market_cap_usd),
      supply: a.total_supply ? parseFloat(a.total_supply) : null,
      liq: best ? best.liq : null, poolAge: best ? best.created : null,
      change24: best ? best.change24 : null
    };
  }

  async function getSafety(addr) {
    var r = await fetchJSON(RUG + "/" + addr + "/report");
    if (!r.ok) return { ok: false, status: r.status };
    var d = r.data || {};
    var tok = d.token || {};
    var fee = tok.transferFee;
    var feePct = (fee && typeof fee === "object") ? fee.pct : fee;
    var holders = d.topHolders || [];
    var top1 = holders.length ? holders[0].pct : null;
    var top10 = holders.length ? holders.slice(0, 10).reduce(function (s, h) { return s + (h.pct || 0); }, 0) : null;
    var lpLocked = null;
    (d.markets || []).forEach(function (m) {
      var v = m && m.lp && m.lp.lpLockedPct;
      if (typeof v === "number" && (lpLocked === null || v > lpLocked)) lpLocked = v;
    });
    return {
      ok: true,
      score: d.score,
      mintOn: !!tok.mintAuthority,
      freezeOn: !!tok.freezeAuthority,
      feePct: (typeof feePct === "number") ? feePct : null,
      top1: top1, top10: top10,
      risks: (d.risks || []).map(function (x) { return x.name || x; }),
      lpLocked: lpLocked
    };
  }

  /* Plain-English verdict rules. Hard dangers -> RISKY, warning signs ->
     BE CAREFUL, clean sheet -> SAFE. */
  function evaluate(m, s) {
    var checks = [];
    var level = "safe"; // safe | careful | risky
    function add(kind, title, text) {
      checks.push({ kind: kind, title: title, text: text });
      if (kind === "bad") level = "risky";
      else if (kind === "warn" && level !== "risky") level = "careful";
    }

    if (s.ok) {
      if (s.mintOn) add("bad", "Creators can print more coins",
        "The mint switch is still on. New coins can be created at any time, which can crash the value of yours.");
      else add("good", "No one can print more coins",
        "The mint switch is turned off for good, so the supply cannot suddenly grow.");

      if (s.freezeOn) add("bad", "Someone can freeze your coins",
        "A freeze switch is still on. Whoever holds it could block wallets from selling or moving this token.");
      else add("good", "No one can freeze your coins",
        "There is no freeze switch, so no one can block you from selling.");

      if (typeof s.feePct === "number" && s.feePct > 0) add("warn", "There is a hidden sell tax of " + s.feePct + "%",
        "Every time you sell, " + s.feePct + "% disappears as a fee. Honest tokens usually charge 0%.");
      else if (typeof s.feePct === "number") add("good", "No hidden sell tax",
        "Buying and selling costs no extra fee on the token itself.");

      if (s.top1 !== null) {
        if (s.top1 >= 50) add("bad", "One wallet owns " + fmtPct(s.top1) + " of all coins",
          "A single holder could dump everything at once and crash the price. This is the biggest red flag we found.");
        else if (s.top1 >= 30) add("warn", "One wallet owns " + fmtPct(s.top1) + " of all coins",
          "That is a lot in one place. If that wallet sells, the price can drop fast.");
        else add("good", "The biggest wallet owns only " + fmtPct(s.top1),
          "No single wallet controls a scary share of the supply.");
      }
      if (s.top10 !== null && s.top10 >= 80) add("warn", "The top 10 wallets own " + fmtPct(s.top10),
        "Most of the supply sits with very few people. The price depends on what they decide to do.");
    } else {
      add("unknown", "Safety report unavailable",
        "We could not reach the safety report right now, so this verdict uses market data only. Check again in a minute.");
    }

    if (m.ok) {
      if (m.liq !== null) {
        if (m.liq < 10000) add("bad", "Very little money backs this coin (" + fmtUSD(m.liq) + ")",
          "With so little liquidity, even a small sell can crash the price — and the creators can pull the rest out easily.");
        else if (m.liq < 100000) add("warn", "Thin liquidity: " + fmtUSD(m.liq) + " backing it",
          "There is not much money behind this coin, so prices can swing wildly on small trades.");
        else add("good", "Solid liquidity: " + fmtUSD(m.liq) + " backing it",
          "There is enough money in the pool that normal buying and selling should work smoothly.");
      }
      if (m.poolAge) {
        var ageDays = (Date.now() - new Date(m.poolAge).getTime()) / 86400000;
        if (ageDays < 1) add("warn", "Brand new — launched less than a day ago",
          "Most scams happen in the first days of a coin's life. There is no track record to judge yet.");
        else if (ageDays < 7) add("warn", "Very new — only " + Math.round(ageDays) + " days old",
          "It survived its first days, but that is still a short history for a coin.");
        else add("good", "Around for a while (" + timeAgo(m.poolAge) + ")",
          "It has been trading long enough that a quick overnight scam is less likely.");
      }
      if (s.ok && s.risks.length) {
        var scary = s.risks.filter(function (r) { return /ownership|holder|liquidity|honeypot/i.test(r); });
        if (scary.length) add("warn", "Safety report flags: " + scary.slice(0, 2).join("; "),
          "Independent safety scanners raised these warnings about this token.");
      }
    }

    var summary = {
      safe: "Nothing dangerous showed up in the checks below. It still pays to be careful — no checker can guarantee a coin.",
      careful: "No single disaster, but there are warning signs. Only put in money you can afford to lose, and keep the amount small.",
      risky: "One or more serious red flags. Most beginners should walk away from this one."
    }[level];
    var word = { safe: "SAFE", careful: "BE CAREFUL", risky: "RISKY" }[level];
    return { level: level, word: word, summary: summary, checks: checks };
  }

  function show(el, on) { el.hidden = !on; }
  function setStatus(msg) { statusEl.textContent = msg; show(statusEl, !!msg); }
  function setError(msg) { errorEl.textContent = msg; show(errorEl, !!msg); }

  function renderNumbers(m, s) {
    var cards = [
      { label: "Price", value: fmtPrice(m.price), explain: "What one coin costs right now." },
      { label: "Liquidity", value: m.liq !== null ? fmtUSD(m.liq) : "Not available", explain: "Money backing the coin. More means easier, safer selling." },
      { label: "Biggest wallet", value: s.ok && s.top1 !== null ? fmtPct(s.top1) : "Not available", explain: "Share owned by the single largest holder." },
      { label: "Pool age", value: m.poolAge ? timeAgo(m.poolAge) : "Not available", explain: "How long this coin has been trading." },
      { label: "Market value", value: m.mcap ? fmtUSD(m.mcap) : (m.fdv ? fmtUSD(m.fdv) + " (fully diluted)" : "Not available"), explain: "What all coins together are worth." },
      { label: "24h price move", value: m.change24 !== null && m.change24 !== undefined ? (m.change24 >= 0 ? "+" : "") + Number(m.change24).toFixed(1) + "%" : "Not available", explain: "Big jumps up often come with big crashes down." }
    ];
    $("numbers").innerHTML = cards.map(function (c) {
      return '<div class="number"><div class="label">' + c.label + '</div><div class="value">' + c.value +
        '</div><p class="explain">' + c.explain + "</p></div>";
    }).join("");
  }

  function renderChecks(checks) {
    var marks = { good: "✓", warn: "!", bad: "✕", unknown: "?" };
    $("checks").innerHTML = checks.map(function (c) {
      return '<li class="' + c.kind + '"><span class="mark" aria-hidden="true">' + marks[c.kind] +
        '</span><div><strong>' + c.title + "</strong><p>" + c.text + "</p></div></li>";
    }).join("");
  }

  function saveHistory(addr, name, symbol, level) {
    try {
      var h = JSON.parse(localStorage.getItem("cf_history") || "[]");
      h = h.filter(function (x) { return x.addr !== addr; });
      h.unshift({ addr: addr, name: name, symbol: symbol, level: level, at: Date.now() });
      localStorage.setItem("cf_history", JSON.stringify(h.slice(0, 5)));
    } catch (e) {}
    renderHistory();
  }
  function renderHistory() {
    var h = [];
    try { h = JSON.parse(localStorage.getItem("cf_history") || "[]"); } catch (e) {}
    show($("history-empty"), h.length === 0);
    $("history").innerHTML = h.map(function (x) {
      var label = { safe: "SAFE", careful: "BE CAREFUL", risky: "RISKY" }[x.level] || "";
      return '<li><button type="button" data-ca="' + x.addr + '">' +
        "<span>" + x.name + " (" + x.symbol + ")</span>" +
        '<span class="v-' + x.level + '">' + label + "</span></button></li>";
    }).join("");
  }

  async function check(addr) {
    setError(""); show(resultEl, false);
    btn.disabled = true;
    setStatus("Checking the public record… this takes a few seconds.");
    var m = await getMarket(addr);
    if (!m.ok) {
      setStatus("");
      btn.disabled = false;
      setError(m.status === 429
        ? "The data service is busy right now (rate limit). Please wait a minute and try again."
        : "We could not find that address. Double-check you pasted the full token address from the official page.");
      return;
    }
    setStatus("Market data loaded. Now reading the safety report…");
    var s = await getSafety(addr);
    var v = evaluate(m, s);

    verdictEl.className = "verdict " + v.level;
    $("verdict-word").textContent = v.word + " — " + m.name + " (" + m.symbol + ")";
    $("verdict-summary").textContent = v.summary;
    $("token-name").textContent = m.name + " (" + m.symbol + ")";
    $("token-meta").textContent = "Price " + fmtPrice(m.price) + " · " + shortAddr(addr);
    var img = $("token-img");
    img.onerror = function () { show(img, false); };
    if (m.image) { img.src = m.image; img.alt = m.name + " logo"; show(img, true); }
    else show(img, false);
    renderChecks(v.checks);
    renderNumbers(m, s);
    $("sources").textContent = "Sources: CoinGecko API (" + (m.pro ? "Pro key mode" : "public onchain endpoints") +
      ") for price and liquidity · RugCheck" + (s.ok ? " safety report (score " + s.score + ")" : " safety report unavailable") +
      " · Checked just now.";
    setStatus("");
    show(resultEl, true);
    btn.disabled = false;
    saveHistory(addr, m.name, m.symbol, v.level);
    resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var addr = input.value.trim();
    if (addr.length < 32 || addr.length > 44 || /[^A-Za-z0-9]/.test(addr)) {
      setError("That does not look like a Solana address — it should be 32–44 letters and numbers with no spaces.");
      return;
    }
    check(addr);
  });

  document.addEventListener("click", function (e) {
    var chip = e.target.closest("[data-ca]");
    if (chip) { input.value = chip.getAttribute("data-ca"); check(chip.getAttribute("data-ca")); }
  });

  $("copy-ca").addEventListener("click", function () {
    var addr = input.value.trim();
    if (navigator.clipboard) navigator.clipboard.writeText(addr).then(function () {
      $("copy-ca").textContent = "Copied!";
      setTimeout(function () { $("copy-ca").textContent = "Copy address"; }, 1500);
    });
  });

  $("check-another").addEventListener("click", function () {
    show(resultEl, false); input.value = ""; input.focus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  $("save-key").addEventListener("click", function () {
    var k = $("key-input").value.trim();
    try {
      if (k) localStorage.setItem("cf_cg_key", k);
      else localStorage.removeItem("cf_cg_key");
    } catch (e) {}
    $("key-status").textContent = k ? "Saved in this browser only. Next checks will use the CoinGecko Pro endpoints." : "Key removed. Back to the free public endpoints.";
    $("key-input").value = "";
  });

  // Prefill key field state + history on load.
  if (getKey()) $("key-status").textContent = "A key is saved in this browser (Pro mode on).";
  renderHistory();

  // Deep link: ?ca=<address> runs a check immediately (used by the demo).
  var q = new URLSearchParams(location.search).get("ca");
  if (q && q.length >= 32) { input.value = q.trim(); check(q.trim()); }
})();
