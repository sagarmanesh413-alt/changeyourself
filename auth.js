/* ChangeYourself — auth UI: nav login button + sign-in modal.
   Owns the #loginBtn on every page (the old placeholder toast in
   main.js and the mock-test app is gone). Carries its own CSS so
   the modal works on the mock-test app too, which does not load
   styles.css. Never throws; if Supabase cannot load, the modal says so
   and the site keeps working signed-out. */
(function () {
  "use strict";
  if (window.__CYAuthLoaded) return;
  window.__CYAuthLoaded = true;

  var GOOGLE_LABEL = "Continue with Google";
  /* The 21 UGC NET subjects (same slugs and order as the mock app's
     SUBJECTS and the dashboard's SUBJECT_ORDER). The subject picker only
     ever offers these, so the server-side CHECK in migration 008 (widened
     by 042 to all 21) can never see an invalid value from this UI. */
  var SUBJECTS = [
    ["psychology", "Psychology"], ["commerce", "Commerce"],
    ["management", "Management"], ["english", "English"],
    ["political-science", "Political Science"], ["history", "History"],
    ["economics", "Economics"],
    ["computer-science", "Computer Science and Applications"],
    ["sociology", "Sociology"], ["law", "Law"],
    ["hindi", "Hindi"], ["geography", "Geography"],
    ["education", "Education"], ["sanskrit", "Sanskrit"],
    ["philosophy", "Philosophy"], ["anthropology", "Anthropology"],
    ["social-work", "Social Work"], ["home-science", "Home Science"],
    ["public-administration", "Public Administration"],
    ["library-information-science", "Library and Information Science"],
    ["mass-communication-journalism", "Mass Communication and Journalism"]
  ];
  /* Handoff to the dashboard onboarding step: the name/subject typed
     here are only saved AFTER the email code is verified. */
  var PREFILL_KEY = "cy-signup-prefill-v1";
  /* "create" (name + email + subject) or "signin" (email only).
     Create is the default: this modal is the registration screen. */
  var authMode = "create";

  /* ---------- Injected CSS (modal + user menu) ---------- */
  var css = [
    ".auth-back{position:fixed;inset:0;z-index:120;display:flex;align-items:flex-start;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:20px;background:rgba(0,0,0,.65);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);}",
    ".auth-back[hidden]{display:none;}",
    ".auth-modal{position:relative;width:min(420px,100%);margin:auto;padding:20px;border-radius:20px;background:#111111;border:1px solid rgba(255,255,255,.14);color:#ffffff;box-shadow:0 20px 60px rgba(0,0,0,.6);text-align:left;}",
    ".auth-modal h2{font-size:20px;font-weight:700;margin:0 0 6px;}",
    ".auth-modal p{color:#a1a1aa;font-size:15px;margin:0 0 14px;}",
    ".auth-modal p b{color:#ffffff;}",
    ".auth-close{position:absolute;top:12px;right:12px;width:32px;height:32px;border:1px solid rgba(255,255,255,.2);border-radius:50%;background:transparent;color:#ffffff;font-size:18px;line-height:1;cursor:pointer;}",
    ".auth-close:hover{background:rgba(255,255,255,.1);}",
    ".auth-google{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:11px 20px;border-radius:999px;border:1px solid rgba(255,255,255,.35);background:#ffffff;color:#000000;font-size:15px;font-weight:700;cursor:pointer;}",
    ".auth-google:hover{background:#ececec;}",
    ".auth-google:disabled{opacity:.6;cursor:wait;}",
    ".auth-sep{display:flex;align-items:center;gap:12px;margin:14px 0;color:#71717a;font-size:13px;}",
    ".auth-sep::before,.auth-sep::after{content:\"\";flex:1;height:1px;background:rgba(255,255,255,.14);}",
    ".auth-modal label{display:block;font-size:14px;font-weight:600;margin-bottom:6px;}",
    ".auth-modal input{width:100%;padding:11px 12px;margin-bottom:10px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.06);color:#ffffff;font:inherit;font-size:15px;}",
    ".auth-modal input::placeholder{color:#a1a1aa;}",
    ".auth-modal input:focus{outline:2px solid #7c3aed;outline-offset:1px;}",
    ".auth-modal .btn{width:100%;justify-content:center;}",
    "@media (max-width:480px){.auth-modal{padding:16px;border-radius:16px;}.auth-modal h2{font-size:19px;}}",
    ".auth-modal .btn:disabled{opacity:.6;cursor:wait;}",
    ".auth-msg{min-height:20px;margin:10px 0 0;color:#f87171;font-size:14px;text-align:center;}",
    ".auth-msg.ok{color:#4ade80;}",
    ".auth-link{display:block;margin:12px auto 0;padding:0;background:none;border:none;color:#a78bfa;font:inherit;font-size:14px;font-weight:600;cursor:pointer;text-decoration:underline;}",
    ".auth-mode{display:flex;gap:8px;margin:0 0 12px;}",
    ".auth-mode button{flex:1;padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:transparent;color:#a1a1aa;font:inherit;font-size:14px;font-weight:700;cursor:pointer;}",
    ".auth-mode button.on{border-color:#7c3aed;background:rgba(124,58,237,.2);color:#ffffff;}",
    ".auth-subj-dd{position:relative;width:100%;margin-bottom:10px;}",
    ".auth-subj-dd-btn{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:11px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.06);color:#ffffff;font:inherit;font-size:15px;text-align:left;cursor:pointer;}",
    ".auth-subj-dd-btn:focus{outline:2px solid #7c3aed;outline-offset:1px;}",
    ".auth-subj-dd-chev{color:#a78bfa;font-size:13px;}",
    ".auth-subj-dd-list{position:absolute;top:calc(100% + 6px);left:0;right:0;z-index:60;max-height:min(220px,38vh);overflow:auto;padding:6px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:#0F172A;box-shadow:0 16px 40px rgba(0,0,0,.55);}",
    ".auth-subj-dd.up .auth-subj-dd-list{top:auto;bottom:calc(100% + 6px);}",
    ".auth-subj-dd-list[hidden]{display:none;}",
    ".auth-subj-dd-opt{display:block;width:100%;padding:10px 12px;border:none;border-radius:8px;background:none;color:#ffffff;font:inherit;font-size:15px;text-align:left;cursor:pointer;}",
    ".auth-subj-dd-opt:hover,.auth-subj-dd-opt:focus{background:rgba(124,58,237,.25);outline:none;}",
    ".auth-subj-dd-opt.on{background:rgba(124,58,237,.35);font-weight:700;}",
    ".auth-note{color:#a1a1aa;font-size:13px;margin:0 0 14px;}",
    "html[data-theme=\"light\"] .auth-mode button{border-color:rgba(0,0,0,.2);color:#52525b;}",
    "html[data-theme=\"light\"] .auth-mode button.on{border-color:#7c3aed;background:rgba(124,58,237,.12);color:#111111;}",
    "html[data-theme=\"light\"] .auth-modal .auth-subj-dd-btn{border-color:rgba(0,0,0,.2);background:rgba(0,0,0,.04);color:#111111;}",
    "html[data-theme=\"light\"] .auth-modal .auth-subj-dd-chev{color:#6d28d9;}",
    "html[data-theme=\"light\"] .auth-modal .auth-subj-dd-list{background:#ffffff;border-color:rgba(0,0,0,.15);}",
    "html[data-theme=\"light\"] .auth-modal .auth-subj-dd-opt{color:#111111;}",
    "html[data-theme=\"light\"] .auth-modal .auth-subj-dd-opt:hover,html[data-theme=\"light\"] .auth-modal .auth-subj-dd-opt:focus{background:rgba(124,58,237,.12);}",
    "html[data-theme=\"light\"] .auth-note{color:#52525b;}", 
    ".auth-menu{position:absolute;top:calc(100% + 10px);right:8px;z-index:70;min-width:190px;padding:6px;border-radius:14px;background:#111111;border:1px solid rgba(255,255,255,.14);box-shadow:0 16px 40px rgba(0,0,0,.55);}",
    ".auth-menu[hidden]{display:none;}",
    ".auth-menu a,.auth-menu button{display:flex;width:100%;padding:10px 12px;border:none;border-radius:9px;background:none;color:#ffffff;font:inherit;font-size:14px;font-weight:600;text-align:left;text-decoration:none;cursor:pointer;}",
    ".auth-menu a:hover,.auth-menu button:hover{background:rgba(255,255,255,.1);}",
    ".auth-menu .auth-menu-email{display:block;padding:10px 12px;color:#a1a1aa;font-size:13px;border-bottom:1px solid rgba(255,255,255,.1);margin-bottom:4px;word-break:break-all;}",
    "html[data-theme=\"light\"] .auth-modal{background:#ffffff;border-color:rgba(0,0,0,.12);color:#111111;box-shadow:0 20px 60px rgba(0,0,0,.25);}",
    "html[data-theme=\"light\"] .auth-modal p{color:#52525b;}",
    "html[data-theme=\"light\"] .auth-modal p b{color:#111111;}",
    "html[data-theme=\"light\"] .auth-close{border-color:rgba(0,0,0,.25);color:#111111;}",
    "html[data-theme=\"light\"] .auth-close:hover{background:rgba(0,0,0,.06);}",
    "html[data-theme=\"light\"] .auth-google{border-color:rgba(0,0,0,.2);}",
    "html[data-theme=\"light\"] .auth-sep{color:#71717a;}",
    "html[data-theme=\"light\"] .auth-sep::before,html[data-theme=\"light\"] .auth-sep::after{background:rgba(0,0,0,.12);}",
    "html[data-theme=\"light\"] .auth-modal input{border-color:rgba(0,0,0,.2);background:rgba(0,0,0,.04);color:#111111;}",
    "html[data-theme=\"light\"] .auth-modal input::placeholder{color:#71717a;}",
    "html[data-theme=\"light\"] .auth-menu{background:#ffffff;border-color:rgba(0,0,0,.12);box-shadow:0 16px 40px rgba(0,0,0,.2);}",
    "html[data-theme=\"light\"] .auth-menu a,html[data-theme=\"light\"] .auth-menu button{color:#111111;}",
    "html[data-theme=\"light\"] .auth-menu a:hover,html[data-theme=\"light\"] .auth-menu button:hover{background:rgba(0,0,0,.06);}",
    "html[data-theme=\"light\"] .auth-menu .auth-menu-email{color:#52525b;border-bottom-color:rgba(0,0,0,.1);}"
  ].join("\n");
  try {
    var st = document.createElement("style");
    st.textContent = css;
    document.head.appendChild(st);
  } catch (e) {}

  var currentUser = null;

  function $(id) { return document.getElementById(id); }
  function showToast(msg) {
    var t = $("toast") || $("cyToast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 4000);
  }
  /* The name the user saved in their profile wins over the Google
     account name — Google's name can be an email-like handle
     (e.g. "changexecosystem") while the profile says "MANESH". */
  function displayName(user, profileName) {
    if (!user) return "";
    if (profileName) return String(profileName).split(" ")[0];
    var md = user.user_metadata || {};
    var name = md.full_name || md.name || "";
    if (name) return String(name).split(" ")[0];
    var email = user.email || "";
    return email ? email.split("@")[0] : "Account";
  }

  /* ---------- Modal ---------- */
  function buildModal() {
    if ($("authBack")) return;
    var back = document.createElement("div");
    back.className = "auth-back";
    back.id = "authBack";
    back.hidden = true;
    back.innerHTML =
      '<div class="auth-modal" role="dialog" aria-modal="true" aria-label="Sign in">' +
        '<button class="auth-close" id="authClose" type="button" aria-label="Close">\u00d7</button>' +
        '<h2 id="authTitle">Create your account</h2>' +
        '<p id="authSub">Pick your subject and we will send a 6-digit code to verify your email.</p>' +
        '<div class="auth-mode" role="group" aria-label="Sign-in mode">' +
          '<button type="button" id="authModeCreate" class="on">Create account</button>' +
          '<button type="button" id="authModeSignin">Sign in</button>' +
        '</div>' +
        '<button class="auth-google" id="authGoogle" type="button">' +
          '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.16 3.57-8.81z"/><path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3c-1.07.72-2.44 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.27 14.28A7.2 7.2 0 0 1 4.89 12c0-.79.14-1.56.38-2.28v-3.1H1.29a12 12 0 0 0 0 10.76l3.98-3.1z"/><path fill="#EA4335" d="M12 4.76c1.76 0 3.34.6 4.58 1.79l3.44-3.44A11.98 11.98 0 0 0 12 0 12 12 0 0 0 1.29 6.62l3.98 3.1C6.22 6.87 8.87 4.76 12 4.76z"/></svg>' +
          '<span>' + GOOGLE_LABEL + '</span>' +
        '</button>' +
        '<div class="auth-sep"><span>or use email</span></div>' +
        '<div id="authOtpStep1">' +
          '<div id="authCreateFields">' +
            '<label for="authName">Full name</label>' +
            '<input type="text" id="authName" placeholder="Your name" autocomplete="name">' +
          '</div>' +
          '<label for="authEmail">Email</label>' +
          '<input type="email" id="authEmail" placeholder="you@example.com" autocomplete="email">' +
          '<div id="authSubjWrap">' +
            '<label for="authSubject-btn">Choose your subject (UGC NET)</label>' +
            '<div class="auth-subj-dd" id="authSubjDd"></div>' +
          '</div>' +
          '<button class="btn btn-dark" id="authSendCode" type="button">Create account &amp; send code</button>' +
        '</div>' +
        '<div id="authOtpStep2" hidden>' +
          '<p>We sent a 6-digit code to <b id="authEmailEcho"></b>.</p>' +
          '<label for="authCode">Code</label>' +
          '<input type="text" id="authCode" inputmode="numeric" maxlength="6" placeholder="123456" autocomplete="one-time-code">' +
          '<button class="btn btn-dark" id="authVerify" type="button">Verify and sign in</button>' +
          '<button class="auth-link" id="authBackToEmail" type="button">Use a different email</button>' +
        '</div>' +
        '<p class="auth-msg" id="authMsg" role="status"></p>' +
      '</div>';
    document.body.appendChild(back);
    back.addEventListener("click", function (e) { if (e.target === back) closeModal(); });
    $("authClose").addEventListener("click", closeModal);
    $("authGoogle").addEventListener("click", onGoogle);
    $("authSendCode").addEventListener("click", onSendCode);
    $("authVerify").addEventListener("click", onVerify);
    $("authBackToEmail").addEventListener("click", function () {
      $("authOtpStep2").hidden = true;
      $("authOtpStep1").hidden = false;
      setMsg("");
    });
    $("authModeCreate").addEventListener("click", function () { setAuthMode("create"); });
    $("authModeSignin").addEventListener("click", function () { setAuthMode("signin"); });
    buildSubjectDropdown($("authSubjDd"), "authSubject", SUBJECTS, "Choose your subject (UGC NET)");
    setAuthMode(authMode);
    $("authName").addEventListener("keydown", function (e) { if (e.key === "Enter") onSendCode(); });
    $("authEmail").addEventListener("keydown", function (e) { if (e.key === "Enter") onSendCode(); });
    $("authCode").addEventListener("keydown", function (e) { if (e.key === "Enter") onVerify(); });
  }
  function setMsg(text, ok) {
    var m = $("authMsg");
    if (!m) return;
    m.textContent = text || "";
    m.className = "auth-msg" + (ok ? " ok" : "");
  }
  function openModal() {
    buildModal();
    var back = $("authBack");
    if (!back) return;
    back.hidden = false;
    setMsg("");
    var g = $("authGoogle");
    if (g) { g.disabled = false; g.querySelector("span").textContent = GOOGLE_LABEL; }
  }
  function closeModal() {
    var back = $("authBack");
    if (back) back.hidden = true;
  }
  function needSupa() {
    if (!window.CYSupa) {
      setMsg("Sign-in could not load — check your connection and reload the page.");
      return false;
    }
    return true;
  }
  function onGoogle() {
    if (!needSupa()) return;
    var g = $("authGoogle");
    g.disabled = true;
    g.querySelector("span").textContent = "Redirecting to Google…";
    setMsg("");
    window.CYSupa.signInWithGoogle().then(function (r) {
      if (!r.ok) {
        g.disabled = false;
        g.querySelector("span").textContent = GOOGLE_LABEL;
        setMsg(r.error || "Google sign-in failed. Try again.");
      }
      /* On success the browser leaves for Google — nothing more to do. */
    });
  }
  /* F-16: 60-second resend cooldown after a code is sent (modal session
     only — no persistence). The button stays disabled with a countdown
     label so the OTP endpoint cannot be spammed from the UI. */
  var sendCooldownTimer = null;
  function startSendCooldown(btn) {
    var left = 60;
    btn.disabled = true;
    btn.textContent = "Resend code in " + left + "s";
    if (sendCooldownTimer) clearInterval(sendCooldownTimer);
    sendCooldownTimer = setInterval(function () {
      left -= 1;
      if (left <= 0) {
        clearInterval(sendCooldownTimer);
        sendCooldownTimer = null;
        btn.disabled = false;
        btn.textContent = sendBtnLabel();
        return;
      }
      btn.textContent = "Resend code in " + left + "s";
    }, 1000);
  }
  function buildSubjectDropdown(wrap, inputId, items, placeholder) {
    if (!wrap) return null;
    wrap.innerHTML = "";
    var input = document.createElement("input");
    input.type = "hidden";
    input.id = inputId;
    input.value = "";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "auth-subj-dd-btn";
    btn.id = inputId + "-btn";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    var label = document.createElement("span");
    label.className = "auth-subj-dd-label";
    label.textContent = placeholder;
    var chev = document.createElement("span");
    chev.className = "auth-subj-dd-chev";
    chev.textContent = "\u25be";
    btn.appendChild(label);
    btn.appendChild(chev);
    var list = document.createElement("div");
    list.className = "auth-subj-dd-list";
    list.setAttribute("role", "listbox");
    list.hidden = true;
    var opts = [];
    function findItem(slug) {
      for (var i = 0; i < items.length; i++) { if (items[i][0] === slug) return items[i]; }
      return null;
    }
    function close() { list.hidden = true; btn.setAttribute("aria-expanded", "false"); wrap.classList.remove("up"); }
    function open() {
      list.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      try {
        var r = btn.getBoundingClientRect();
        var vh = window.innerHeight || 0;
        var listH = list.scrollHeight || 220;
        var below = vh - r.bottom;
        var above = r.top;
        wrap.classList.toggle("up", below < Math.min(listH, 220) && above > below);
      } catch (e) {}
    }
    function select(slug) {
      input.value = slug || "";
      var it = slug ? findItem(slug) : null;
      label.textContent = it ? it[1] : placeholder;
      opts.forEach(function (o) {
        var on = o.getAttribute("data-value") === slug;
        o.classList.toggle("on", on);
        o.setAttribute("aria-selected", on ? "true" : "false");
      });
      close();
      try { btn.focus(); } catch (e) {}
    }
    items.forEach(function (it) {
      var o = document.createElement("button");
      o.type = "button";
      o.className = "auth-subj-dd-opt";
      o.setAttribute("role", "option");
      o.setAttribute("data-value", it[0]);
      o.setAttribute("aria-selected", "false");
      o.textContent = it[1];
      o.addEventListener("click", function () { select(it[0]); });
      list.appendChild(o);
      opts.push(o);
    });
    function focusOpt(idx) {
      var o = opts[Math.max(0, Math.min(opts.length - 1, idx))];
      if (o) { try { o.focus(); } catch (e) {} }
    }
    function optIndex(el) {
      for (var i = 0; i < opts.length; i++) { if (opts[i] === el) return i; }
      return -1;
    }
    function selectedIndex() {
      for (var i = 0; i < opts.length; i++) { if (opts[i].classList.contains("on")) return i; }
      return -1;
    }
    btn.addEventListener("click", function (e) { e.stopPropagation(); if (list.hidden) { open(); } else { close(); } });
    btn.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (list.hidden) { open(); var si = selectedIndex(); focusOpt(si >= 0 ? si : 0); }
      } else if (e.key === "Escape") { close(); }
    });
    list.addEventListener("keydown", function (e) {
      var idx = optIndex(document.activeElement);
      if (e.key === "ArrowDown") { e.preventDefault(); focusOpt(idx + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); focusOpt(idx - 1); }
      else if (e.key === "Escape") { e.preventDefault(); close(); try { btn.focus(); } catch (err) {} }
    });
    document.addEventListener("click", function (e) { if (!wrap.contains(e.target)) close(); });
    // Close when the modal/backdrop scrolls (the card moves), but NOT
    // when the scroll comes from inside this list or from the page
    // behind the modal (the modal is fixed, so it did not move).
    // A chained wheel scroll past the list's edge used to close it.
    window.addEventListener("scroll", function (e) {
      if (list.hidden) return;
      var t = e.target;
      if (!t || t === document || t === window) return;
      if (t.contains && t.contains(wrap) && !list.contains(t)) close();
    }, true);
    wrap.addEventListener("focusout", function (e) {
      if (e.relatedTarget && !wrap.contains(e.relatedTarget)) close();
    });
    wrap.appendChild(input);
    wrap.appendChild(btn);
    wrap.appendChild(list);
    return { set: select, get: function () { return input.value; } };
  }
  function sendBtnLabel() { return authMode === "create" ? "Create account & send code" : "Send sign-in code"; }
  function setAuthMode(m) {
    authMode = m;
    var create = m === "create";
    var t = $("authTitle"), sub = $("authSub");
    if (t) t.textContent = create ? "Create your account" : "Sign in to ChangeYourself";
    if (sub) sub.textContent = create
      ? "Pick your subject and we will send a 6-digit code to verify your email."
      : "Your mock-test history, quiz rounds and profile are saved to your account.";
    var mc = $("authModeCreate"), ms = $("authModeSignin");
    if (mc) mc.classList.toggle("on", create);
    if (ms) ms.classList.toggle("on", !create);
    var cf = $("authCreateFields"), sw = $("authSubjWrap");
    if (cf) cf.hidden = !create;
    if (sw) sw.hidden = !create;
    var btn = $("authSendCode");
    if (btn && !btn.disabled) btn.textContent = sendBtnLabel();
    setMsg("");
  }
  function storePrefill(name, subject) {
    try { window.sessionStorage.setItem(PREFILL_KEY, JSON.stringify({ name: name, subject: subject })); } catch (e) {}
  }
  function onSendCode() {
    if (!needSupa()) return;
    var email = ($("authEmail").value || "").trim();
    if (!email || email.indexOf("@") < 1) { setMsg("Enter a valid email address."); return; }
    if (authMode === "create") {
      var name = ($("authName").value || "").trim();
      if (!name) { setMsg("Add your name to create your account."); return; }
      var subj = ($("authSubject").value || "");
      if (!subj) { setMsg("Pick your subject to create your account."); return; }
      storePrefill(name, subj);
    }
    var btn = $("authSendCode");
    btn.disabled = true;
    setMsg("");
    window.CYSupa.sendOtp(email).then(function (r) {
      if (!r.ok) { btn.disabled = false; setMsg(r.error || "Could not send the code. Try again."); return; }
      $("authEmailEcho").textContent = email;
      $("authOtpStep1").hidden = true;
      $("authOtpStep2").hidden = false;
      setMsg("Code sent. Check your inbox.", true);
      var code = $("authCode");
      if (code) code.focus();
      startSendCooldown(btn);
    });
  }
  function onVerify() {
    if (!needSupa()) return;
    var email = ($("authEmailEcho").textContent || "").trim();
    var code = ($("authCode").value || "").trim();
    if (code.length !== 6) { setMsg("Enter the 6-digit code from your email."); return; }
    var btn = $("authVerify");
    btn.disabled = true;
    setMsg("");
    window.CYSupa.verifyOtp(email, code).then(function (r) {
      btn.disabled = false;
      if (!r.ok) { setMsg(r.error || "That code did not work. Try again."); return; }
      closeModal();
      showToast("Signed in. Welcome back.");
      /* New accounts — or accounts still missing a required field —
         land on the dashboard, where the one-step onboarding collects
         only what is missing. Returning users with a complete profile
         stay where they are (never yanked out of a test). */
      try {
        var user = (r && r.user) || null;
        var go = function (u) {
          if (!u || typeof window.CYSupa.getProfile !== "function") { refreshNav(true); return; }
          window.CYSupa.getProfile(u.id).then(function (p) {
            var missing = !p || !p.full_name || !p.target_subject;
            if (missing) { try { window.location.href = "/dashboard/"; } catch (e) { refreshNav(true); } return; }
            refreshNav(true);
          }).catch(function () { refreshNav(true); });
        };
        if (user) go(user);
        else if (window.CYSupa.getUser) window.CYSupa.getUser().then(go).catch(function () { refreshNav(true); });
        else refreshNav(true);
      } catch (e) { refreshNav(true); }
    });
  }

  /* ---------- Nav: signed-in state + menu ---------- */
  function buildMenu(btn, user) {
    var nav = btn.closest("nav");
    if (!nav) return null;
    var old = nav.querySelector(".auth-menu");
    if (old) old.parentNode.removeChild(old);
    var menu = document.createElement("div");
    menu.className = "auth-menu";
    menu.id = "authMenu";
    menu.hidden = true;
    var emailEl = document.createElement("span");
    emailEl.className = "auth-menu-email";
    emailEl.textContent = user.email || "";
    menu.appendChild(emailEl);
    var dash = document.createElement("a");
    dash.href = "/dashboard/";
    dash.textContent = "Dashboard";
    menu.appendChild(dash);
    var out = document.createElement("button");
    out.type = "button";
    out.textContent = "Sign out";
    out.addEventListener("click", function () {
      if (window.CYSupa) {
        window.CYSupa.signOut().then(function () { window.location.reload(); });
      } else {
        window.location.reload();
      }
    });
    menu.appendChild(out);
    nav.appendChild(menu);
    return menu;
  }
  function paintNav(user, profileName) {
    var btn = $("loginBtn");
    if (!btn) return;
    if (!user) {
      btn.textContent = "Login";
      btn.onclick = function () { openModal(); };
      var old = document.querySelector(".auth-menu");
      if (old) old.parentNode.removeChild(old);
      return;
    }
    btn.textContent = displayName(user, profileName) + " \u25be";
    var menu = buildMenu(btn, user);
    btn.onclick = function (e) {
      e.stopPropagation();
      if (menu) menu.hidden = !menu.hidden;
    };
  }
  function refreshNav(reloadPage) {
    if (!window.CYSupa) { paintNav(null); return; }
    window.CYSupa.getUser().then(function (user) {
      currentUser = user;
      paintNav(user);
      /* Paint first with the Google name, then re-paint with the saved
         profile name when it arrives — never block the nav on it. */
      try {
        if (user && typeof window.CYSupa.getProfile === "function") {
          window.CYSupa.getProfile(user.id).then(function (p) {
            var name = (p && p.full_name) || "";
            if (name) paintNav(user, name);
          });
        }
      } catch (e) {}
      if (reloadPage && user && window.location.pathname.indexOf("/dashboard") === 0) {
        window.location.reload();
      }
    });
  }

  function init() {
    buildModal();
    /* Close the user menu on outside click / Escape. */
    document.addEventListener("click", function (e) {
      var menu = $("authMenu");
      if (menu && !menu.hidden) {
        var btn = $("loginBtn");
        if (btn && !btn.contains(e.target) && !menu.contains(e.target)) menu.hidden = true;
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        closeModal();
        var menu = $("authMenu");
        if (menu) menu.hidden = true;
      }
    });
    /* Signed-out by default until the session check returns. */
    paintNav(null);
    refreshNav(false);
    /* Open the modal when a page links here for sign-in (?auth=1). */
    try {
      if (window.location.search.indexOf("auth=1") !== -1) openModal();
    } catch (e) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  window.CYAuth = {
    buildSubjectDropdown: buildSubjectDropdown,
    openModal: openModal,
    closeModal: closeModal,
    refresh: function () { refreshNav(false); },
    getUser: function () { return currentUser; }
  };
})();
