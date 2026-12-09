/* ChangeYourself — sign-in gate for the Resources study pages.
   Loaded as the first script in <body> on each of the 4 on-site study
   pages (study-hub, simple-notes, di-maths-explainer, june-2026-papers),
   so the gate is up before any study content parses.

   Behaviour (mirrors the mock app's front-door gate):
   - Signed out: a fixed, full-viewport, opaque overlay covers the page
     and the study content is hidden (display:none) until sign-in. The
     overlay has Create account / Sign in buttons that open the CYAuth
     modal (same modal as the nav Login button; the auth modal sits above
     the overlay, z-index 120 vs 100, and is exempt from the hiding rule).
   - Signed in: the overlay is removed and the content is revealed.
   - Sign-in without reload: subscribes to the Supabase auth state via
     CYSupa.ready, so signing in through the modal reveals the page as
     soon as the session appears (the modal stays put when the profile is
     complete; an incomplete profile redirects to /dashboard/ instead).
   - Auth unavailable or the check errors: fail OPEN, like the mock
     app's requireSignIn — a broken auth stack must not brick the
     study material.

   This is a client-side front door only, like the mock tests' gate:
   the page HTML is still delivered, so it stops casual reading, not
   view-source. The real enforcement for mock tests is the server RPCs;
   these study pages have no server data, so there is nothing to enforce
   beyond this overlay. Do not present it as security.

   No localStorage use (nothing to persist), no scroll calls. If any
   part of the gate fails to build, it fails open: the hiding class is
   removed and the page shows as before. */
(function () {
  var GATE_ID = "cy-gate";
  var POLL_MS = 100;
  var WAIT_MS = 8000; /* same bound as supabase.js's own client-load timeout */
  var gated = true;

  function inject() {
    var style = document.createElement("style");
    style.id = "cy-gate-style";
    style.textContent = [
      /* While gated, hide every direct body child except the gate itself
         and the auth modal (#authBack, appended by auth.js). The modal
         must stay usable or nobody could sign in. */
      "html.cy-gate-on body>*:not(#cy-gate):not(#authBack){display:none!important;}",
      "#cy-gate{position:fixed;inset:0;z-index:100;display:flex;align-items:flex-start;overflow-y:auto;background:var(--bg,#0a0a0f);}",
      "#cy-gate .cy-gate-card{margin:auto;background:#0F172A;border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:30px 26px 26px;max-width:420px;width:calc(100% - 40px);text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.5);color:#fff;}",
      "#cy-gate .cy-gate-logo{width:52px;height:52px;border-radius:14px;}",
      "#cy-gate .cy-gate-title{font-size:22px;font-weight:800;line-height:1.25;margin:14px 0 8px;color:#fff;}",
      "#cy-gate .cy-gate-text{font-size:15px;line-height:1.55;color:#cbd5e1;margin:0 0 20px;}",
      "#cy-gate .cy-gate-btn{display:block;width:100%;padding:12px 16px;border-radius:12px;font-size:15px;font-weight:700;cursor:pointer;border:0;}",
      "#cy-gate .cy-gate-primary{background:#7c3aed;color:#fff;margin-bottom:10px;}",
      "#cy-gate .cy-gate-primary:hover{background:#6d28d9;}",
      "#cy-gate .cy-gate-secondary{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.28);}",
      "#cy-gate .cy-gate-note{font-size:13px;line-height:1.5;color:#94a3b8;margin:16px 0 0;}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(style);

    var overlay = document.createElement("div");
    overlay.id = GATE_ID;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "Sign in to read this");
    overlay.innerHTML =
      '<div class="cy-gate-card">' +
        '<img class="cy-gate-logo" src="/logo.png" alt="ChangeYourself">' +
        '<div class="cy-gate-title">Sign in to read this</div>' +
        '<p class="cy-gate-text">These study materials are free &mdash; create an account or sign in to keep reading.</p>' +
        '<button type="button" class="cy-gate-btn cy-gate-primary" id="cyGateCreate">Create account</button>' +
        '<button type="button" class="cy-gate-btn cy-gate-secondary" id="cyGateSignin">Sign in</button>' +
        '<p class="cy-gate-note">Free forever. Your progress is saved to your account.</p>' +
      '</div>';
    document.body.appendChild(overlay);
    document.documentElement.classList.add("cy-gate-on");

    var createBtn = document.getElementById("cyGateCreate");
    var signinBtn = document.getElementById("cyGateSignin");
    if (createBtn) createBtn.addEventListener("click", openSignIn);
    if (signinBtn) signinBtn.addEventListener("click", openSignIn);
  }

  function reveal() {
    if (!gated) return;
    gated = false;
    try { document.documentElement.classList.remove("cy-gate-on"); } catch (e) {}
    try {
      var o = document.getElementById(GATE_ID);
      if (o && o.parentNode) o.parentNode.removeChild(o);
    } catch (e) {}
  }

  /* Same fallback as the mock app's openSignInModal: the CYAuth modal
     first, the nav Login button if auth.js has not loaded yet. auth.js
     is injected right after supabase.js, so by the time a reader clicks,
     CYAuth is normally already there; the short retry covers the gap. */
  function openSignIn() {
    var tries = 0;
    (function attempt() {
      if (window.CYAuth && window.CYAuth.openModal) { window.CYAuth.openModal(); return; }
      tries++;
      if (tries < 25) { setTimeout(attempt, 200); return; }
      var b = document.getElementById("loginBtn");
      if (b) { try { b.click(); } catch (e) {} }
    })();
  }

  /* Reveal the moment a session appears, without a reload. */
  function subscribe() {
    try {
      var ready = window.CYSupa && window.CYSupa.ready;
      if (!ready || typeof ready.then !== "function") return;
      ready.then(function (client) {
        if (!client || !client.auth || typeof client.auth.onAuthStateChange !== "function") return;
        client.auth.onAuthStateChange(function (event, session) {
          if (session && session.user) reveal();
        });
      }).catch(function () {});
    } catch (e) {}
  }

  function check() {
    var waited = 0;
    (function poll() {
      if (window.CYSupa && typeof window.CYSupa.getUser === "function") {
        subscribe();
        window.CYSupa.getUser().then(function (user) {
          if (user) reveal();
          /* Signed out: stay gated; the auth-state listener above
             reveals the page if they sign in through the modal. */
        }).catch(function () { reveal(); });
        return;
      }
      waited += POLL_MS;
      if (waited >= WAIT_MS) { reveal(); return; }
      setTimeout(poll, POLL_MS);
    })();
  }

  try {
    inject();
  } catch (e) {
    /* Gate failed to build: fail open so the page still shows. */
    try { document.documentElement.classList.remove("cy-gate-on"); } catch (e2) {}
    gated = false;
    return;
  }
  check();

  /* Read-only status for tests and debugging. No reveal handle: the
     gate is a front door, and the reveal path is the auth check above. */
  window.CYGate = {
    isGated: function () { return gated; }
  };
})();
