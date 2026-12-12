/* ChangeYourself — highlighting tool for the Resources study pages.
   Shared by all 4 on-site study pages (study-hub, simple-notes,
   di-maths-explainer, june-2026-papers), loaded with one line right
   after /supabase.js — same precedent as /resources/gate.js.

   Behaviour:
   - Select text (mouse or touch) -> a small palette with three
     colour choices appears near the selection -> tap one to mark it:
     Important (yellow), To read (blue), Lookback (green). The mark
     is a <mark class="cy-hl cy-hl-<category>" data-hl-id="...">;
     every colour is readable in both themes (text colour is
     inherited, the tint is translucent).
   - Click an existing highlight -> a small popover with the three
     colours (tap to recolour) plus "Remove highlight".
   - Auto-save on every mark/remove, no prompt, never throws. Storage
     is the CYHighlights dual-write from supabase.js (guarded
     localStorage mirror cy-highlights-v1 + REST upsert when signed in);
     if supabase.js failed to load, this file keeps its own guarded
     mirror with the same key/shape, so nothing is lost.
   - "Highlights" floating button opens the review panel: highlights
     grouped by page and filterable by category (All / Important /
     To read / Lookback), each with its colour dot + category label,
     text, page name, anchor heading, jump-back link (same page:
     scroll + flash; other page: opens the page with #cy-hl=<id>)
     and per-highlight delete. Signed-out users see only their
     on-device highlights; signed-in users see the server-merged set.
   - Persistence model: each highlight stores { id, page, text,
     category, context_before, context_after, anchor, created_at } —
     text + context, NEVER DOM ranges (ranges break when a page
     changes). Categories (migration 044): 'important', 'to-read',
     'lookback'; rows written before 044 carry no category and
     default to 'important' on load. On load, highlights are
     re-applied by finding the text via its context. A saved highlight
     whose text can no longer be found stays in the review list
     (marked not-found) instead of being dropped.

   Interaction with the sign-in gate: gate.js hides all body children
   while signed out, including this tool's button and panel, so on
   these pages the tool is usable once signed in. The storage itself
   works signed-out (mirror-only), like CYProgress.

   No scroll calls except a guarded scrollIntoView for jump-back.
   No network calls of its own: server sync goes through CYHighlights.
   If any part fails to build, it fails silent: the page still shows. */
(function () {
  "use strict";

  var HL_KEY = "cy-highlights-v1";
  var PAGE = window.location.pathname || "";
  var PAGE_NAMES = {
    "/resources/study-hub/": "10-Day Study Hub",
    "/resources/simple-notes/": "Simple Notes",
    "/resources/di-maths-explainer/": "DI, Logic & Maths",
    "/resources/june-2026-papers/": "June 2026 Papers"
  };
  var MAX_TEXT = 500;
  var CONTEXT_CHARS = 60;
  /* Colour categories (migration 044): Important = yellow, To read =
     blue, Lookback = green. */
  var CATEGORIES = {
    "important": { label: "Important" },
    "to-read": { label: "To read" },
    "lookback": { label: "Lookback" }
  };
  var CATEGORY_KEYS = ["important", "to-read", "lookback"];
  function normCategory(c) { return CATEGORIES[c] ? c : "important"; }
  function catClass(c) { return "cy-hl cy-hl-" + normCategory(c); }

  /* ---------- Guarded storage shim (same as supabase.js) ---------- */
  var mem = {};
  var lsOK = false;
  try {
    window.localStorage.setItem("__cy_hl_probe__", "1");
    window.localStorage.removeItem("__cy_hl_probe__");
    lsOK = true;
  } catch (e) { lsOK = false; }
  var store = {
    getItem: function (k) {
      if (lsOK) {
        try { var v = window.localStorage.getItem(k); if (v !== null) return v; } catch (e) {}
      }
      return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
    },
    setItem: function (k, v) {
      mem[k] = String(v);
      if (lsOK) { try { window.localStorage.setItem(k, v); } catch (e) {} }
    },
    removeItem: function (k) {
      delete mem[k];
      if (lsOK) { try { window.localStorage.removeItem(k); } catch (e) {} }
    }
  };

  /* ---------- State ---------- */
  var items = [];          /* merged items for all pages */
  var applied = {};        /* id -> true when its mark is in the DOM */
  var notFound = {};       /* id -> true when text could not be found on this page */
  var panelOpen = false;
  var applyTimer = null;

  function backend() {
    try {
      var b = window.CYHighlights;
      if (b && typeof b.add === "function" && typeof b.remove === "function") return b;
    } catch (e) {}
    return null;
  }
  function validItem(it) {
    return it && typeof it.id === "string" && it.id
      && typeof it.page === "string" && it.page
      && typeof it.text === "string" && it.text;
  }
  function readMirror() {
    try {
      var raw = store.getItem(HL_KEY);
      if (!raw) return { u: null, items: [] };
      var parsed = JSON.parse(raw);
      if (!parsed || !(parsed.items instanceof Array)) return { u: null, items: [] };
      /* v1 rows carry no category; they default to Important. */
      return { u: parsed.u || null, items: parsed.items.filter(validItem).map(function (it) {
        it.category = normCategory(it.category);
        return it;
      }) };
    } catch (e) { return { u: null, items: [] }; }
  }
  function writeMirror(u, list) {
    try { store.setItem(HL_KEY, JSON.stringify({ u: u || null, items: list })); } catch (e) {}
  }
  function uuid() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    } catch (e) {}
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }
  function refreshItems() {
    var b = backend();
    if (b) { try { items = b.all().slice(); } catch (e) { items = readMirror().items; } }
    else items = readMirror().items;
    items.forEach(function (it) { it.category = normCategory(it.category); });
  }

  /* ---------- Text helpers ---------- */
  function norm(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function collapseKeep(s) { return String(s == null ? "" : s).replace(/\s+/g, " "); }

  /* ---------- Finding text in the document ---------- */
  var BLOCK = { P: 1, LI: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, TD: 1, TH: 1, BLOCKQUOTE: 1, FIGCAPTION: 1, DT: 1, DD: 1, PRE: 1 };
  function blockRoot(node) {
    var n = node && node.nodeType === 3 ? node.parentNode : node;
    while (n && n !== document.body) {
      if (n.nodeType === 1 && BLOCK[n.tagName]) return n;
      n = n.parentNode;
    }
    return document.body;
  }
  function isSkippableText(node) {
    var p = node.parentNode;
    while (p) {
      if (p.nodeType === 1) {
        var t = p.tagName;
        if (t === "SCRIPT" || t === "STYLE" || t === "NOSCRIPT") return true;
        if (p.classList && p.classList.contains("cy-hl-ui")) return true;
        if (t === "MARK" && p.classList.contains("cy-hl")) return true;
      }
      p = p.parentNode;
    }
    return false;
  }
  /* Group the page's text nodes by block root. Each group carries its
     collapsed text plus a per-character map back to (node, index), so a
     match in collapsed text can be wrapped in the real DOM — including
     matches that span several text nodes. */
  function collectGroups() {
    var groups = [];
    var byRoot = [];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (isSkippableText(n)) return NodeFilter.FILTER_REJECT;
        if (!n.nodeValue || !/\S/.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode())) {
      var root = blockRoot(n);
      var g = null;
      for (var i = 0; i < byRoot.length; i++) {
        if (byRoot[i].root === root) { g = byRoot[i]; break; }
      }
      if (!g) { g = { root: root, nodes: [] }; byRoot.push(g); groups.push(g); }
      g.nodes.push(n);
    }
    groups.forEach(function (g) {
      var text = "";
      var chars = [];
      g.nodes.forEach(function (node) {
        var collapsed = collapseKeep(node.nodeValue);
        var orig = 0;
        /* Walk the original value and the collapsed value together:
           each collapsed char maps to the original index it came from;
           a whitespace run collapses to one space at the run's start. */
        var val = node.nodeValue;
        var ci = 0;
        for (var oi = 0; oi < val.length; oi++) {
          var ch = val.charAt(oi);
          if (/\s/.test(ch)) {
            if (ci === 0 || collapsed.charAt(ci - 1) !== " ") {
              chars.push({ node: node, idx: oi });
              ci++;
            }
          } else {
            chars.push({ node: node, idx: oi });
            ci++;
          }
        }
        text += collapsed;
      });
      g.text = text;
      g.chars = chars;
    });
    return groups;
  }
  function nearestHeading(el) {
    try {
      var heads = document.querySelectorAll("h1, h2, h3");
      var best = null;
      for (var i = 0; i < heads.length; i++) {
        var h = heads[i];
        if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) best = h;
        else break;
      }
      return best ? norm(best.textContent) : "";
    } catch (e) { return ""; }
  }
  function wrapRange(range, id, category) {
    if (!range || range.collapsed) return [];
    var marks = [];
    var nodes = [];
    /* TreeWalker needs an element root: when the range sits inside a
       single text node, the common ancestor IS that text node and a
       walker over it finds nothing. */
    var root = range.commonAncestorContainer;
    if (root && root.nodeType === 3) root = root.parentNode;
    if (!root) return [];
    try {
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: function (n) {
          if (!range.intersectsNode || !range.intersectsNode(n)) return NodeFilter.FILTER_REJECT;
          if (isSkippableText(n)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      var n;
      while ((n = walker.nextNode())) nodes.push(n);
    } catch (e) { return []; }
    /* intersectsNode is unreliable for a range whose container is the
       node itself in some engines; fall back to boundary comparison. */
    if (nodes.length === 0) {
      try {
        var all = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        var m;
        while ((m = all.nextNode())) {
          if (isSkippableText(m)) continue;
          var r = document.createRange();
          r.selectNodeContents(m);
          if (r.compareBoundaryPoints(Range.END_TO_START, range) < 0 && r.compareBoundaryPoints(Range.START_TO_END, range) > 0) nodes.push(m);
        }
      } catch (e2) { return []; }
    }
    nodes.forEach(function (node) {
      try {
        var sub = document.createRange();
        sub.selectNodeContents(node);
        if (sub.compareBoundaryPoints(Range.START_TO_START, range) < 0) sub.setStart(range.startContainer, range.startOffset);
        if (sub.compareBoundaryPoints(Range.END_TO_END, range) > 0) sub.setEnd(range.endContainer, range.endOffset);
        if (sub.collapsed) return;
        var mark = document.createElement("mark");
        mark.className = catClass(category);
        mark.setAttribute("data-hl-id", id);
        var frag = sub.extractContents();
        mark.appendChild(frag);
        sub.insertNode(mark);
        marks.push(mark);
      } catch (e) {}
    });
    return marks;
  }
  function wrapOffsets(group, start, end, id, category) {
    var sc = group.chars[start];
    var ec = group.chars[end - 1];
    if (!sc || !ec) return [];
    var range = document.createRange();
    try {
      range.setStart(sc.node, sc.idx);
      range.setEnd(ec.node, ec.idx + 1);
    } catch (e) { return []; }
    return wrapRange(range, id, category);
  }
  function findAndWrap(item, groups) {
    var needle = norm(item.text);
    if (!needle || needle.length > MAX_TEXT) return false;
    var beforeN = norm(item.context_before || "").slice(-40);
    var afterN = norm(item.context_after || "").slice(0, 40);
    var anchorN = norm(item.anchor || "");
    var best = null;
    groups.forEach(function (g) {
      var from = 0;
      for (;;) {
        var k = g.text.indexOf(needle, from);
        if (k === -1) break;
        var score = 0;
        if (beforeN) {
          var pre = norm(g.text.slice(Math.max(0, k - CONTEXT_CHARS), k));
          if (pre.slice(-beforeN.length) === beforeN) score += 2;
          else if (pre.indexOf(beforeN) !== -1) score += 1;
        }
        if (afterN) {
          var post = norm(g.text.slice(k + needle.length, k + needle.length + CONTEXT_CHARS));
          if (post.slice(0, afterN.length) === afterN) score += 2;
          else if (post.indexOf(afterN) !== -1) score += 1;
        }
        if (anchorN && anchorN === norm(nearestHeading(g.root))) score += 1;
        if (!best || score > best.score) best = { score: score, group: g, start: k, end: k + needle.length };
        from = k + 1;
      }
    });
    if (!best) return false;
    return wrapOffsets(best.group, best.start, best.end, item.id, item.category).length > 0;
  }
  function unwrapMarks(id) {
    var marks = document.querySelectorAll('mark.cy-hl[data-hl-id="' + id + '"]');
    for (var i = 0; i < marks.length; i++) {
      var m = marks[i];
      var parent = m.parentNode;
      if (!parent) continue;
      while (m.firstChild) parent.insertBefore(m.firstChild, m);
      parent.removeChild(m);
    }
    try { document.normalize(); } catch (e) {}
  }
  /* Re-apply every unapplied highlight for this page. Returns the
     number of items applied in this pass. */
  function applyAll() {
    /* A mark can vanish when the page re-renders (study-hub switches
       views); re-check applied ids against the live DOM first. */
    Object.keys(applied).forEach(function (id) {
      if (!document.querySelector('mark.cy-hl[data-hl-id="' + id + '"]')) delete applied[id];
    });
    var mine = items.filter(function (it) { return it.page === PAGE && !applied[it.id]; });
    if (mine.length === 0) return 0;
    var pageText = "";
    try { pageText = norm(document.body.textContent); } catch (e) {}
    var groups = null;
    var appliedNow = 0;
    mine.forEach(function (item) {
      if (pageText.indexOf(norm(item.text)) === -1) { notFound[item.id] = true; return; }
      if (!groups) groups = collectGroups();
      if (findAndWrap(item, groups)) { applied[item.id] = true; delete notFound[item.id]; appliedNow++; }
      else notFound[item.id] = true;
    });
    return appliedNow;
  }
  function scheduleApply() {
    if (applyTimer) return;
    applyTimer = setTimeout(function () { applyTimer = null; try { applyAll(); } catch (e) {} }, 400);
  }

  /* ---------- Styles ---------- */
  function injectStyles() {
    if (document.getElementById("cy-hl-style")) return;
    var style = document.createElement("style");
    style.id = "cy-hl-style";
    style.textContent = [
      "mark.cy-hl{color:inherit;border-radius:3px;padding:0 1px;cursor:pointer;}",
      "mark.cy-hl-important{background:rgba(253,224,71,.32);}",
      "mark.cy-hl-to-read{background:rgba(147,197,253,.32);}",
      "mark.cy-hl-lookback{background:rgba(134,239,172,.32);}",
      "html[data-theme=\"light\"] mark.cy-hl-important{background:rgba(253,224,71,.45);}",
      "html[data-theme=\"light\"] mark.cy-hl-to-read{background:rgba(147,197,253,.45);}",
      "html[data-theme=\"light\"] mark.cy-hl-lookback{background:rgba(134,239,172,.45);}",
      "mark.cy-hl-flash{animation:cyHlFlash 2.2s ease;}",
      "@keyframes cyHlFlash{0%,100%{box-shadow:0 0 0 0 rgba(124,58,237,0);}30%{box-shadow:0 0 0 4px rgba(124,58,237,.55);}60%{box-shadow:0 0 0 4px rgba(124,58,237,.25);}}",
      ".cy-hl-ui{font-family:Inter,system-ui,\"DejaVu Sans\",sans-serif;}",
      "#cy-hl-btn{position:fixed;z-index:97;display:none;align-items:center;gap:6px;padding:6px;border-radius:999px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--card,#111118);box-shadow:0 8px 24px rgba(0,0,0,.45);user-select:none;-webkit-user-select:none;}",
      "#cy-hl-btn .cy-hl-opt{display:flex;align-items:center;gap:6px;padding:7px 11px;border-radius:999px;border:0;background:transparent;color:var(--text,#fff);font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;}",
      "#cy-hl-btn .cy-hl-opt:hover{background:rgba(255,255,255,.08);}",
      "#cy-hl-btn .cy-hl-dot,#cy-hl-pop .cy-hl-dot,#cy-hl-panel .cy-hl-dot{width:12px;height:12px;border-radius:50%;flex:none;display:inline-block;}",
      ".cy-hl-dot-important{background:#fde047;}",
      ".cy-hl-dot-to-read{background:#93c5fd;}",
      ".cy-hl-dot-lookback{background:#86efac;}",
      "#cy-hl-pop{position:fixed;z-index:96;display:none;width:280px;max-width:calc(100vw - 32px);border-radius:14px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--card,#111118);color:var(--text,#fff);box-shadow:0 16px 40px rgba(0,0,0,.5);padding:14px;}",
      "#cy-hl-pop .cy-hl-pop-text{font-size:14px;line-height:1.5;color:var(--muted,#a1a1aa);max-height:84px;overflow:hidden;margin:0 0 12px;}",
      "#cy-hl-pop .cy-hl-swatches{display:flex;gap:8px;margin:0 0 12px;}",
      "#cy-hl-pop .cy-hl-sw{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;padding:9px 4px;border-radius:9px;border:1px solid var(--border,rgba(255,255,255,.14));background:transparent;color:var(--text,#fff);font-size:12px;font-weight:700;cursor:pointer;}",
      "#cy-hl-pop .cy-hl-sw.on{border-color:#a78bfa;box-shadow:0 0 0 1px #a78bfa;}",
      "#cy-hl-pop .cy-hl-pop-del{display:block;width:100%;padding:10px;border-radius:10px;border:1px solid rgba(248,113,113,.6);background:transparent;color:#f87171;font-size:14px;font-weight:700;cursor:pointer;}",
      "#cy-hl-fab{position:fixed;top:88px;right:16px;z-index:90;display:flex;align-items:center;gap:8px;padding:10px 16px;border-radius:999px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--card,#111118);color:var(--text,#fff);font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.35);user-select:none;-webkit-user-select:none;}",
      "#cy-hl-fab .cy-hl-count{min-width:22px;height:22px;padding:0 5px;border-radius:999px;background:#7c3aed;color:#fff;font-size:12px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;}",
      "#cy-hl-panel{position:fixed;top:0;right:0;bottom:0;z-index:95;width:min(420px,94vw);display:flex;flex-direction:column;border-left:1px solid var(--border,rgba(255,255,255,.14));background:var(--bg,#0a0a0f);color:var(--text,#fff);box-shadow:-16px 0 48px rgba(0,0,0,.45);transform:translateX(102%);transition:transform .25s ease;}",
      "#cy-hl-panel.open{transform:translateX(0);}",
      "#cy-hl-panel .cy-hl-head{display:flex;align-items:center;justify-content:space-between;padding:18px 18px 12px;border-bottom:1px solid var(--border,rgba(255,255,255,.1));}",
      "#cy-hl-panel .cy-hl-title{font-size:19px;font-weight:800;}",
      "#cy-hl-panel .cy-hl-close{border:0;background:transparent;color:var(--muted,#a1a1aa);font-size:24px;line-height:1;cursor:pointer;padding:4px 8px;}",
      "#cy-hl-panel .cy-hl-filters{display:flex;flex-wrap:wrap;gap:8px;padding:12px 18px 2px;}",
      "#cy-hl-panel .cy-hl-filter{display:flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:1px solid var(--border,rgba(255,255,255,.14));background:transparent;color:var(--muted,#a1a1aa);font-size:13px;font-weight:700;cursor:pointer;}",
      "#cy-hl-panel .cy-hl-filter.on{background:#7c3aed;border-color:#a78bfa;color:#fff;}",
      "#cy-hl-panel .cy-hl-cat{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--muted,#a1a1aa);margin:0 0 8px;}",
      "#cy-hl-panel .cy-hl-list{flex:1;overflow-y:auto;padding:14px 18px 18px;}",
      "#cy-hl-panel .cy-hl-group{font-size:12px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:var(--muted,#a1a1aa);margin:16px 0 8px;}",
      "#cy-hl-panel .cy-hl-group:first-child{margin-top:4px;}",
      "#cy-hl-panel .cy-hl-item{border:1px solid var(--border,rgba(255,255,255,.12));border-radius:12px;padding:12px 14px;margin-bottom:10px;background:var(--card,rgba(255,255,255,.04));}",
      "#cy-hl-panel .cy-hl-quote{font-size:15px;line-height:1.55;margin:0 0 8px;}",
      "#cy-hl-panel .cy-hl-quote::before{content:\"\\201C\";}",
      "#cy-hl-panel .cy-hl-quote::after{content:\"\\201D\";}",
      "#cy-hl-panel .cy-hl-meta{font-size:12px;line-height:1.5;color:var(--muted,#a1a1aa);margin:0 0 10px;}",
      "#cy-hl-panel .cy-hl-missing{font-size:12px;font-weight:700;color:#fbbf24;margin:0 0 10px;}",
      "#cy-hl-panel .cy-hl-actions{display:flex;gap:8px;}",
      "#cy-hl-panel .cy-hl-jump{flex:1;padding:9px;border-radius:9px;border:0;background:#7c3aed;color:#fff;font-size:13px;font-weight:700;cursor:pointer;}",
      "#cy-hl-panel .cy-hl-jump:disabled{opacity:.45;cursor:default;}",
      "#cy-hl-panel .cy-hl-del{padding:9px 14px;border-radius:9px;border:1px solid rgba(248,113,113,.6);background:transparent;color:#f87171;font-size:13px;font-weight:700;cursor:pointer;}",
      "#cy-hl-panel .cy-hl-empty{color:var(--muted,#a1a1aa);font-size:15px;line-height:1.6;padding:24px 4px;}",
      "#cy-hl-panel .cy-hl-foot{padding:12px 18px;border-top:1px solid var(--border,rgba(255,255,255,.1));font-size:12px;line-height:1.5;color:var(--muted,#a1a1aa);}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(style);
  }

  /* ---------- Selection -> Highlight button ---------- */
  var actionBtn = null;
  function hideAction() { if (actionBtn) actionBtn.style.display = "none"; }
  function selectionIsUsable(range) {
    if (!range || range.collapsed) return false;
    var node = range.startContainer;
    var el = node && node.nodeType === 3 ? node.parentNode : node;
    while (el) {
      if (el.nodeType === 1) {
        var t = el.tagName;
        if (t === "INPUT" || t === "TEXTAREA" || t === "SELECT") return false;
        if (el.isContentEditable) return false;
        if (el.classList && el.classList.contains("cy-hl-ui")) return false;
        if (t === "MARK" && el.classList.contains("cy-hl")) return false;
      }
      el = el.parentNode;
    }
    return true;
  }
  function selectionContext(range) {
    var before = "", after = "";
    try {
      var root = blockRoot(range.commonAncestorContainer);
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      var first = null, last = null, n;
      while ((n = walker.nextNode())) { if (!isSkippableText(n)) { if (!first) first = n; last = n; } }
      if (first) {
        var r1 = document.createRange();
        r1.setStart(first, 0);
        r1.setEnd(range.startContainer, range.startOffset);
        before = norm(r1.toString()).slice(-CONTEXT_CHARS);
      }
      if (last) {
        var r2 = document.createRange();
        r2.setStart(range.endContainer, range.endOffset);
        r2.setEnd(last, last.length);
        after = norm(r2.toString()).slice(0, CONTEXT_CHARS);
      }
    } catch (e) {}
    return { before: before, after: after };
  }
  function checkSelection() {
    try {
      var sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) { hideAction(); return; }
      var range = sel.getRangeAt(0);
      if (!selectionIsUsable(range)) { hideAction(); return; }
      var text = norm(range.toString());
      if (text.length < 2) { hideAction(); return; }
      /* Range.getBoundingClientRect exists in browsers; jsdom lacks it,
         so fall back to a fixed spot instead of hiding the button. */
      var rect = null;
      try { rect = range.getBoundingClientRect(); } catch (e) { rect = null; }
      var top, left;
      /* The palette is ~340px wide (three labelled colour choices). */
      if (rect && (rect.width || rect.height)) {
        top = rect.top - 52;
        if (top < 8) top = rect.bottom + 8;
        left = rect.left + (rect.width / 2) - 170;
        left = Math.max(8, Math.min(left, window.innerWidth - 348));
      } else {
        top = 120;
        left = Math.max(8, (window.innerWidth - 340) / 2);
      }
      actionBtn.style.top = Math.round(top) + "px";
      actionBtn.style.left = Math.round(left) + "px";
      actionBtn.style.display = "flex";
    } catch (e) { hideAction(); }
  }
  function createFromSelection(category) {
    try {
      var sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      var range = sel.getRangeAt(0);
      if (!selectionIsUsable(range)) return;
      var text = norm(range.toString());
      if (text.length < 2) return;
      if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT).replace(/\s+\S*$/, "");
      var ctx = selectionContext(range);
      var item = {
        id: uuid(), page: PAGE, text: text, category: normCategory(category),
        context_before: ctx.before, context_after: ctx.after,
        anchor: nearestHeading(range.startContainer),
        created_at: new Date().toISOString()
      };
      saveItem(item);
      var marks = wrapRange(range.cloneRange(), item.id, item.category);
      if (marks.length > 0) applied[item.id] = true;
      else scheduleApply();
      try { sel.removeAllRanges(); } catch (e) {}
      hideAction();
    } catch (e) {}
  }

  /* ---------- Save / remove ---------- */
  function saveItem(item) {
    var b = backend();
    if (b) { try { b.add(item); } catch (e) {} }
    else {
      items.push(item);
      writeMirror(readMirror().u, items);
    }
    refreshItems();
    updateBadge();
    renderPanel();
  }
  function removeItem(id) {
    var b = backend();
    if (b) { try { b.remove(id); } catch (e) {} }
    else {
      items = items.filter(function (it) { return it.id !== id; });
      writeMirror(readMirror().u, items);
    }
    unwrapMarks(id);
    delete applied[id];
    delete notFound[id];
    refreshItems();
    updateBadge();
    renderPanel();
  }

  /* ---------- Popover (click a highlight) ---------- */
  var pop = null;
  var popId = null;
  function hidePop() { if (pop) pop.style.display = "none"; popId = null; }
  function recolorItem(id, category) {
    category = normCategory(category);
    var it = null;
    for (var i = 0; i < items.length; i++) { if (items[i].id === id) { it = items[i]; break; } }
    if (!it || it.category === category) return;
    it.category = category;
    var marks = document.querySelectorAll('mark.cy-hl[data-hl-id="' + id + '"]');
    for (var j = 0; j < marks.length; j++) marks[j].className = catClass(category);
    saveItem(it);
    if (pop) {
      var sws = pop.querySelectorAll(".cy-hl-sw");
      for (var k = 0; k < sws.length; k++) {
        sws[k].classList.toggle("on", sws[k].getAttribute("data-hl-cat") === category);
      }
    }
  }
  function showPop(mark) {
    try {
      var id = mark.getAttribute("data-hl-id");
      var it = null;
      for (var i = 0; i < items.length; i++) { if (items[i].id === id) { it = items[i]; break; } }
      var rect = mark.getBoundingClientRect();
      pop.querySelector(".cy-hl-pop-text").textContent = it ? it.text : mark.textContent;
      var cat = it ? normCategory(it.category) : "important";
      var sws = pop.querySelectorAll(".cy-hl-sw");
      for (var k = 0; k < sws.length; k++) {
        sws[k].classList.toggle("on", sws[k].getAttribute("data-hl-cat") === cat);
      }
      popId = id;
      var top = rect.bottom + 8;
      if (top + 190 > window.innerHeight) top = Math.max(8, rect.top - 198);
      var left = Math.max(8, Math.min(rect.left, window.innerWidth - 296));
      pop.style.top = Math.round(top) + "px";
      pop.style.left = Math.round(left) + "px";
      pop.style.display = "block";
    } catch (e) {}
  }

  /* ---------- Review panel ---------- */
  var fab = null;
  var panel = null;
  var listEl = null;
  var footEl = null;
  var filtersEl = null;
  var panelFilter = "all";
  function pageName(p) { return PAGE_NAMES[p] || p.replace("/resources/", "").replace(/\//g, ""); }
  function fmtDate(iso) {
    try {
      var d = new Date(iso);
      return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    } catch (e) { return ""; }
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function updateBadge() {
    if (!fab) return;
    var c = fab.querySelector(".cy-hl-count");
    if (c) c.textContent = String(items.length);
  }
  function renderPanel() {
    if (!listEl) return;
    var counts = { all: items.length, important: 0, "to-read": 0, lookback: 0 };
    items.forEach(function (it) { counts[normCategory(it.category)]++; });
    if (filtersEl) {
      var fhtml = '<button type="button" class="cy-hl-filter' + (panelFilter === "all" ? " on" : "") + '" data-hl-filter="all">All (' + counts.all + ')</button>';
      CATEGORY_KEYS.forEach(function (k) {
        fhtml += '<button type="button" class="cy-hl-filter' + (panelFilter === k ? " on" : "") + '" data-hl-filter="' + k + '"><span class="cy-hl-dot cy-hl-dot-' + k + '"></span>' + CATEGORIES[k].label + ' (' + counts[k] + ')</button>';
      });
      filtersEl.innerHTML = fhtml;
    }
    if (items.length === 0) {
      listEl.innerHTML = '<p class="cy-hl-empty">No highlights yet. Select any words or sentences on a study page and pick a colour — they will show up here for review.</p>';
      return;
    }
    var shown = panelFilter === "all"
      ? items
      : items.filter(function (it) { return normCategory(it.category) === panelFilter; });
    if (shown.length === 0) {
      listEl.innerHTML = '<p class="cy-hl-empty">No ' + esc(CATEGORIES[panelFilter].label) + ' highlights yet. Select text on a study page and pick that colour.</p>';
      return;
    }
    var groups = {};
    var order = [];
    shown.forEach(function (it) {
      if (!groups[it.page]) { groups[it.page] = []; order.push(it.page); }
      groups[it.page].push(it);
    });
    order.sort(function (a, b) {
      if (a === PAGE) return -1;
      if (b === PAGE) return 1;
      var la = groups[a][0] && groups[a][0].created_at || "";
      var lb = groups[b][0] && groups[b][0].created_at || "";
      return lb < la ? -1 : 1;
    });
    var html = "";
    order.forEach(function (p) {
      html += '<div class="cy-hl-group">' + esc(pageName(p)) + '</div>';
      groups[p].forEach(function (it) {
        var cat = normCategory(it.category);
        var missing = p === PAGE && !!notFound[it.id];
        html += '<div class="cy-hl-item" data-hl-item="' + esc(it.id) + '">' +
          '<p class="cy-hl-cat"><span class="cy-hl-dot cy-hl-dot-' + cat + '"></span>' + esc(CATEGORIES[cat].label) + '</p>' +
          '<p class="cy-hl-quote">' + esc(it.text) + '</p>' +
          '<p class="cy-hl-meta">' + (it.anchor ? esc(it.anchor) + " · " : "") + fmtDate(it.created_at) + '</p>' +
          (missing ? '<p class="cy-hl-missing">Not found on this page anymore — the text may have changed.</p>' : "") +
          '<div class="cy-hl-actions">' +
          '<button type="button" class="cy-hl-jump" data-hl-jump="' + esc(it.id) + '"' + (missing ? " disabled" : "") + '>Jump to highlight</button>' +
          '<button type="button" class="cy-hl-del" data-hl-del="' + esc(it.id) + '">Delete</button>' +
          '</div></div>';
      });
    });
    listEl.innerHTML = html;
  }
  function openPanel() {
    panelOpen = true;
    renderPanel();
    panel.classList.add("open");
    try {
      var supa = window.CYSupa;
      if (supa && typeof supa.getUser === "function") {
        supa.getUser().then(function (u) { if (footEl) footEl.style.display = u ? "none" : ""; }).catch(function () {});
      }
    } catch (e) {}
  }
  function closePanel() {
    panelOpen = false;
    if (panel) panel.classList.remove("open");
  }
  function flash(mark) {
    try {
      mark.classList.add("cy-hl-flash");
      mark.scrollIntoView({ block: "center" });
      setTimeout(function () { try { mark.classList.remove("cy-hl-flash"); } catch (e) {} }, 2300);
    } catch (e) {}
  }
  function jumpTo(id) {
    var mark = document.querySelector('mark.cy-hl[data-hl-id="' + id + '"]');
    if (mark) { closePanel(); flash(mark); return; }
    var it = null;
    for (var i = 0; i < items.length; i++) { if (items[i].id === id) { it = items[i]; break; } }
    if (it && it.page && it.page !== PAGE) {
      window.location.href = it.page + "#cy-hl=" + encodeURIComponent(id);
    }
  }
  function buildUI() {
    actionBtn = document.createElement("div");
    actionBtn.id = "cy-hl-btn";
    actionBtn.className = "cy-hl-ui";
    actionBtn.innerHTML = CATEGORY_KEYS.map(function (k) {
      return '<button type="button" class="cy-hl-opt" data-hl-cat="' + k + '"><span class="cy-hl-dot cy-hl-dot-' + k + '"></span>' + CATEGORIES[k].label + '</button>';
    }).join("");
    actionBtn.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target.closest("[data-hl-cat]") : null;
      if (t) { e.stopPropagation(); createFromSelection(t.getAttribute("data-hl-cat")); }
    });
    document.body.appendChild(actionBtn);

    pop = document.createElement("div");
    pop.id = "cy-hl-pop";
    pop.className = "cy-hl-ui";
    pop.innerHTML = '<p class="cy-hl-pop-text"></p>' +
      '<div class="cy-hl-swatches">' + CATEGORY_KEYS.map(function (k) {
        return '<button type="button" class="cy-hl-sw" data-hl-cat="' + k + '"><span class="cy-hl-dot cy-hl-dot-' + k + '"></span>' + CATEGORIES[k].label + '</button>';
      }).join("") + '</div>' +
      '<button type="button" class="cy-hl-pop-del">Remove highlight</button>';
    pop.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target.closest("[data-hl-cat]") : null;
      if (t && popId) recolorItem(popId, t.getAttribute("data-hl-cat"));
    });
    pop.querySelector(".cy-hl-pop-del").addEventListener("click", function () {
      if (popId) removeItem(popId);
      hidePop();
    });
    document.body.appendChild(pop);

    fab = document.createElement("button");
    fab.type = "button";
    fab.id = "cy-hl-fab";
    fab.className = "cy-hl-ui";
    fab.innerHTML = 'Highlights <span class="cy-hl-count">0</span>';
    fab.addEventListener("click", function () { if (panelOpen) closePanel(); else openPanel(); });
    document.body.appendChild(fab);

    panel = document.createElement("div");
    panel.id = "cy-hl-panel";
    panel.className = "cy-hl-ui";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "My Highlights");
    panel.innerHTML =
      '<div class="cy-hl-head"><span class="cy-hl-title">My Highlights</span>' +
      '<button type="button" class="cy-hl-close" aria-label="Close">×</button></div>' +
      '<div class="cy-hl-filters"></div>' +
      '<div class="cy-hl-list"></div>' +
      '<div class="cy-hl-foot">Saved on this device. Sign in to keep highlights on your account.</div>';
    panel.querySelector(".cy-hl-close").addEventListener("click", closePanel);
    filtersEl = panel.querySelector(".cy-hl-filters");
    filtersEl.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target.closest("[data-hl-filter]") : null;
      if (t) { panelFilter = t.getAttribute("data-hl-filter") || "all"; renderPanel(); }
    });
    panel.addEventListener("click", function (e) {
      var t = e.target;
      if (t && t.getAttribute) {
        var j = t.getAttribute("data-hl-jump");
        var d = t.getAttribute("data-hl-del");
        if (j) jumpTo(j);
        else if (d) removeItem(d);
      }
    });
    document.body.appendChild(panel);
    listEl = panel.querySelector(".cy-hl-list");
    footEl = panel.querySelector(".cy-hl-foot");
    updateBadge();
    renderPanel();
  }

  /* ---------- Events ---------- */
  function bindEvents() {
    document.addEventListener("mouseup", function () { setTimeout(checkSelection, 10); });
    document.addEventListener("touchend", function () { setTimeout(checkSelection, 120); });
    var selTimer = null;
    document.addEventListener("selectionchange", function () {
      if (selTimer) return;
      selTimer = setTimeout(function () { selTimer = null; checkSelection(); }, 250);
    });
    document.addEventListener("mousedown", function (e) {
      var t = e.target;
      if (actionBtn && t !== actionBtn && !actionBtn.contains(t)) {
        var sel = window.getSelection();
        if (!sel || sel.isCollapsed) hideAction();
      }
      if (pop && pop.style.display === "block" && t !== pop && !pop.contains(t)) {
        if (!t.closest || !t.closest("mark.cy-hl")) hidePop();
      }
    });
    document.addEventListener("scroll", function () { hideAction(); }, true);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { closePanel(); hidePop(); hideAction(); } });
    document.addEventListener("click", function (e) {
      var t = e.target;
      if (t && t.closest) {
        var mark = t.closest("mark.cy-hl");
        if (mark) { showPop(mark); return; }
      }
      if (pop && pop.style.display === "block") {
        if (!t.closest || !t.closest("#cy-hl-pop")) hidePop();
      }
    });
    if (typeof MutationObserver !== "undefined") {
      var obs = new MutationObserver(function () { scheduleApply(); });
      obs.observe(document.body, { childList: true, subtree: true });
    }
  }

  /* ---------- Init ---------- */
  function init() {
    try { injectStyles(); } catch (e) {}
    try { buildUI(); } catch (e) {}
    try { bindEvents(); } catch (e) {}
    try {
      refreshItems();
      applyAll();
      var b = backend();
      if (b) {
        try {
          if (typeof b.onChange === "function") {
            b.onChange(function () {
              refreshItems();
              updateBadge();
              renderPanel();
              applyAll();
            });
          }
          if (typeof b.load === "function") {
            b.load().then(function () {
              refreshItems();
              updateBadge();
              renderPanel();
              applyAll();
              jumpFromHash();
            }).catch(function () {});
          }
        } catch (e) {}
      }
      jumpFromHash();
    } catch (e) {}
  }
  function jumpFromHash() {
    try {
      var m = (window.location.hash || "").match(/#cy-hl=([^&]+)/);
      if (!m) return;
      var id = decodeURIComponent(m[1]);
      var mark = document.querySelector('mark.cy-hl[data-hl-id="' + id + '"]');
      if (mark) setTimeout(function () { flash(mark); }, 300);
    } catch (e) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  /* Read-only status for tests and debugging. */
  window.CYHighlightsUI = {
    items: function () { return items.slice(); },
    appliedCount: function () { return Object.keys(applied).length; },
    notFound: function () { return Object.keys(notFound); },
    categories: function () { return CATEGORY_KEYS.slice(); },
    recolor: recolorItem,
    applyAll: applyAll,
    openPanel: openPanel,
    closePanel: closePanel,
    isPanelOpen: function () { return panelOpen; }
  };
})();
