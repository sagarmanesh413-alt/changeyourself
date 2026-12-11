/* ChangeYourself — shared Supabase client.
   Loaded on every page that needs auth (injected by main.js on the small
   pages; explicit <script> tags on the mock-test app, quiz and dashboard).
   The Supabase JS client is loaded from the CDN lazily — only when
   something first needs it — so it never blocks page render. If the CDN
   is unreachable, every method below degrades silently (returns
   { ok: false }) and the site keeps working signed-out.
   Uses the publishable key (sb_publishable_...), NOT the legacy anon key
   (the dashboard warns legacy keys retire in early 2027). RLS on every
   table means the key alone can only ever read a user's own rows. */
(function () {
  "use strict";

  var SUPABASE_URL = "https://smwxlqawarlxtotyzcng.supabase.co";
  var SUPABASE_KEY = "sb_publishable_Y7aiInKmSasJ3_LB8PWB3A_kx-irDn2";
  /* F-12: the Supabase JS library is bundled locally (supabase-js.min.js,
     v2.45.4, sha256 96277ec00e19df476d7396a8a2586b41ed1033dcf680f5aa79b0c556059792b8)
     so no third-party script runs in the auth path and no CDN outage can
     break sign-in. The CDN is only a fallback if the local file fails. */
  var LOCAL_LIB = "/supabase-js.min.js";
  var CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";

  /* ---------- Guarded storage shim ----------
     Same pattern as the rest of the site: localStorage when it works,
     an in-memory object when it doesn't (some phone webviews throw).
     Supabase needs getItem/setItem/removeItem; never call localStorage
     directly. */
  var mem = {};
  var lsOK = false;
  try {
    window.localStorage.setItem("__cy_probe__", "1");
    window.localStorage.removeItem("__cy_probe__");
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

  /* ---------- Lazy client ----------
     The client is created on first use. The promise is shared, so
     parallel callers all wait on the same load. */
  var clientPromise = null;
  function makeClient() {
    try {
      if (!window.supabase || !window.supabase.createClient) return null;
      return window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: {
          storage: store,
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
    } catch (e) { return null; }
  }
  function loadClient() {
    if (clientPromise) return clientPromise;
    clientPromise = new Promise(function (resolve) {
      if (window.supabase && window.supabase.createClient) { resolve(makeClient()); return; }
      var done = false;
      function finish() { if (done) return; done = true; resolve(makeClient()); }
      try {
        var s = document.createElement("script");
        s.src = LOCAL_LIB;
        s.async = true;
        s.onload = finish;
        s.onerror = function () {
          /* Local file failed (e.g. an old deploy) — fall back to the pinned CDN. */
          try {
            var c = document.createElement("script");
            c.src = CDN;
            c.async = true;
            c.onload = finish;
            c.onerror = finish;
            document.head.appendChild(c);
          } catch (e2) { finish(); }
        };
        document.head.appendChild(s);
      } catch (e) { finish(); return; }
      /* Never hang the page on a slow or blocked CDN. */
      setTimeout(finish, 8000);
    });
    return clientPromise;
  }

  function fail(err) { return { ok: false, error: err ? String(err.message || err) : "unknown error" }; }

  var api = {
    /* Promise that resolves to the client, or null if it could not load. */
    ready: loadClient(),

    /* Session / user — null when signed out or when auth is unavailable. */
    getSession: function () {
      return loadClient().then(function (c) {
        if (!c) return null;
        return c.auth.getSession().then(function (r) {
          if (r.error) return null;
          return r.data.session || null;
        }).catch(function () { return null; });
      });
    },
    getUser: function () {
      return api.getSession().then(function (s) { return s ? s.user : null; });
    },

    /* ---------- Sign-in ---------- */
    signInWithGoogle: function () {
      return loadClient().then(function (c) {
        if (!c) return fail("Sign-in could not load — check your connection and try again.");
        return c.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: window.location.origin + "/dashboard/" }
        }).then(function (r) {
          return r.error ? fail(r.error) : { ok: true };
        }).catch(fail);
      });
    },
    sendOtp: function (email) {
      return loadClient().then(function (c) {
        if (!c) return fail("Sign-in could not load — check your connection and try again.");
        return c.auth.signInWithOtp({ email: email, options: { shouldCreateUser: true } })
          .then(function (r) { return r.error ? fail(r.error) : { ok: true }; })
          .catch(fail);
      });
    },
    verifyOtp: function (email, code) {
      return loadClient().then(function (c) {
        if (!c) return fail("Sign-in could not load — check your connection and try again.");
        return c.auth.verifyOtp({ email: email, token: code, type: "email" })
          .then(function (r) { return r.error ? fail(r.error) : { ok: true, user: r.data.user || null }; })
          .catch(fail);
      });
    },
    signOut: function () {
      return loadClient().then(function (c) {
        if (!c) return { ok: true };
        return c.auth.signOut().then(function () { return { ok: true }; }).catch(function () { return { ok: true }; });
      });
    },

    /* ---------- Profile ----------
       The profiles row is created automatically on signup by a trigger.
       Reads fall back to null (caller uses the auth user as fallback). */
    getProfile: function (userId) {
      return loadClient().then(function (c) {
        if (!c) return null;
        return c.from("profiles").select("*").eq("id", userId).maybeSingle()
          .then(function (r) { return r.error ? null : (r.data || null); })
          .catch(function () { return null; });
      });
    },
    /* Upsert: creates the row if the trigger has not (yet) made one.
       F-29: whitelist the columns — the caller cannot set id, email, or any
       other column by passing extra keys (mass assignment). */
    updateProfile: function (userId, email, fields) {
      return loadClient().then(function (c) {
        if (!c) return fail("Could not reach the server — check your connection and try again.");
        var ALLOWED = ["full_name", "date_of_birth", "qualification", "employment_status", "phone", "city", "target_subject", "tour_completed"];
        var row = { id: userId, email: email };
        ALLOWED.forEach(function (k) {
          if (fields && Object.prototype.hasOwnProperty.call(fields, k)) row[k] = fields[k];
        });
        return c.from("profiles").upsert(row, { onConflict: "id" }).select().single()
          .then(function (r) { return r.error ? fail(r.error) : { ok: true, data: r.data }; })
          .catch(fail);
      });
    },

    /* ---------- Plan (legacy entitlement reads) ----------
       Entitlements are no longer sold — the Test Series is free since
       28 Nov 2026, so no new entitlement rows are created. These reads
       stay for the dashboard plan card, which shows the free copy when
       there are none. */
    getEntitlement: function (userId, subject) {
      if (!subject) return Promise.resolve(null);
      return loadClient().then(function (c) {
        if (!c) return null;
        return c.from("entitlements").select("*")
          .eq("user_id", userId).eq("product", "mocktests:" + subject).eq("status", "active")
          .maybeSingle()
          .then(function (r) { return r.error ? null : (r.data || null); })
          .catch(function () { return null; });
      });
    },
    /* All active entitlements for the user (drives the dashboard plan card,
       which lists exactly which subjects are unlocked). */
    getEntitlements: function (userId) {
      return loadClient().then(function (c) {
        if (!c) return [];
        return c.from("entitlements").select("*")
          .eq("user_id", userId).eq("status", "active")
          .then(function (r) { return r.error ? [] : (r.data || []); })
          .catch(function () { return []; });
      });
    },

    /* ---------- Questions (server-side, F-01) ----------
       Fetches ONE set from the server (get_question_set) WITHOUT the answer
       keys. The server enforces sign-in only (all mock tests are free).
       Returns { ok, questions } or { ok:false, signInRequired:true } /
       { ok:false, error }. The notEntitled mapping below is a defensive
       backstop — the server no longer sends it to signed-in users. */
    getQuestionSet: function (subject, setNumber, lang) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        /* Hindi (2026-11-28, pilot: Psychology Set 1 only): p_lang is sent
           ONLY for 'hi', so every existing call keeps the exact 2-parameter
           shape (the 2-arg overload is the default-'en' path). */
        var params = { p_subject: subject, p_set_number: setNumber };
        if (lang === "hi") params.p_lang = "hi";
        return c.rpc("get_question_set", params)
          .then(function (r) {
            if (r.error) {
              var msg = String(r.error.message || "");
              if (/sign-in required/i.test(msg)) return { ok: false, signInRequired: true };
              if (/not entitled/i.test(msg)) return { ok: false, notEntitled: true };
              return { ok: false, error: msg };
            }
            return { ok: true, questions: r.data || [] };
          })
          .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },

    /* ---------- Server-side grading (F-03) ----------
       The browser never grades and never inserts a score. Answers go to
       submit_mock_attempt, which grades against the server-held keys,
       records a trusted attempt, and returns the score + the full review.
       A per-exam client key makes re-submission idempotent. */
    _clientKey: function () {
      try {
        if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
      } catch (e) {}
      return "k-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e9).toString(36);
    },
    submitMockAttempt: function (subject, setNumber, answers, durationSeconds, clientKey, lang, times) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        /* Stage 4 (migration 021): always call the 7-arg overload, sending
           p_lang ('en'|'hi') and p_times (per-question seconds, or null).
           If the 7-arg function does not exist yet (migration not run —
           PostgREST answers PGRST202 / "Could not find the function"),
           fall back to the legacy shape: 5-arg for English, 6-arg for
           Hindi, so mock submits keep working before the migration runs.
           The same client key is reused, so idempotency is preserved. */
        var key = clientKey || api._clientKey();
        var lang7 = (lang === "hi") ? "hi" : "en";
        function submitResult(r) {
          if (r.error) {
            var msg = String(r.error.message || r.error);
            if (/sign-in required/i.test(msg)) return { ok: false, signInRequired: true };
            return { ok: false, error: msg };
          }
          return { ok: true, result: r.data };
        }
        function legacySubmit() {
          var params = {
            p_subject: subject, p_set_number: setNumber,
            p_answers: answers, p_duration_seconds: durationSeconds,
            p_client_key: key
          };
          if (lang === "hi") params.p_lang = "hi";
          return c.rpc("submit_mock_attempt", params).then(submitResult);
        }
        return c.rpc("submit_mock_attempt", {
          p_subject: subject, p_set_number: setNumber,
          p_answers: answers, p_duration_seconds: durationSeconds,
          p_client_key: key, p_lang: lang7, p_times: (times || null)
        }).then(function (r) {
          if (r.error) {
            var msg = String(r.error.message || r.error);
            var code = String((r.error && r.error.code) || "");
            if (/PGRST202/i.test(code) || /PGRST202/i.test(msg) || /could not find the function/i.test(msg)) {
              return legacySubmit();
            }
            return submitResult(r);
          }
          return { ok: true, result: r.data };
        }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    /* ---------- Topic practice (Stage 4, migration 021) ----------
       Topic-wise tests draw HIGH-confidence questions only, from the
       server (get_topic_questions strips ans/why like get_question_set).
       All three RPCs require sign-in; anonymous callers get
       'sign-in required'. Until migration 021 runs, the RPCs return
       404 and the mock app keeps the topic section hidden. */
    getTopicPools: function (subject) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("get_topic_pools", { p_subject: subject })
          .then(function (r) {
            if (r.error) {
              var msg = String(r.error.message || "");
              if (/sign-in required/i.test(msg)) return { ok: false, signInRequired: true };
              return { ok: false, error: msg };
            }
            return { ok: true, pools: r.data || [] };
          })
          .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    /* p_difficulty is accepted server-side but ignored in v1 (difficulty
       is NULL by design); the client sends null and offers no picker. */
    getTopicQuestions: function (subject, topicId, count, subtopic, lang) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("get_topic_questions", {
          p_subject: subject, p_topic_id: topicId, p_count: count,
          p_difficulty: null, p_lang: (lang === "hi") ? "hi" : "en",
          p_subtopic: subtopic || null
        }).then(function (r) {
          if (r.error) {
            var msg = String(r.error.message || "");
            if (/sign-in required/i.test(msg)) return { ok: false, signInRequired: true };
            return { ok: false, error: msg };
          }
          return { ok: true, data: r.data };
        }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    submitTopicAttempt: function (subject, topicId, questions, answers, durationSeconds, clientKey, timed, lang, times) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("submit_topic_attempt", {
          p_subject: subject, p_topic_id: topicId,
          p_questions: questions, p_answers: answers,
          p_duration_seconds: durationSeconds,
          p_client_key: clientKey || api._clientKey(),
          p_timed: !!timed, p_lang: (lang === "hi") ? "hi" : "en",
          p_times: (times || null)
        }).then(function (r) {
          if (r.error) {
            var msg = String(r.error.message || "");
            if (/sign-in required/i.test(msg)) return { ok: false, signInRequired: true };
            return { ok: false, error: msg };
          }
          return { ok: true, result: r.data };
        }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    /* Stage 5: the caller's own rollup rows for one subject (whole-topic
       and subtopic rows). The client shows whole-topic accuracy on the
       topic cards; the dashboard (Stage 8) reads the same rows. */
    getMyTopicPerformance: function (subject) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("get_my_topic_performance", { p_subject: subject })
          .then(function (r) {
            if (r.error) {
              var msg = String(r.error.message || "");
              if (/sign-in required/i.test(msg)) return { ok: false, signInRequired: true };
              return { ok: false, error: msg };
            }
            return { ok: true, rows: r.data || [] };
          })
          .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    /* IA redesign Step 5 (migration 029): read one of the caller's own
       attempts back with its per-question review, for the history →
       review link. The server returns review_available=false with an
       empty questions array for pre-021 attempts (no response rows);
       the client shows an honest "Review unavailable" for those.
       Errors are propagated to the caller, never swallowed — the
       caller decides what to show. NOTE: the payload carries NO
       'user' field — the picked option was never stored (029 header);
       the review renders result + correct answer + explanation. */
    getAttemptReview: function (attemptId, lang) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("get_attempt_review", {
          p_attempt_id: attemptId, p_lang: (lang === "hi") ? "hi" : "en"
        }).then(function (r) {
          if (r.error) {
            var msg = String(r.error.message || "");
            if (/sign-in required/i.test(msg)) return { ok: false, signInRequired: true };
            if (/attempt not found/i.test(msg)) return { ok: false, notFound: true, error: msg };
            return { ok: false, error: msg };
          }
          return { ok: true, review: r.data };
        }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    /* Shared recommendation helper (IA redesign §3): ONE source for the
       three surfaces that rank "what to work on next" — the dashboard
       card, the mock home "Recommended for You", and the mock results
       weak areas. Reads min_sample_per_topic from recommendation_config
       (authenticated SELECT is allowed; default 5 if the select fails),
       then ranks the caller's own topic rollup rows for the subject:
       attempted >= min_sample only, weakest accuracy first, ties broken
       by most attempted. status is returned AS STORED — it stays
       'insufficient data' until Stage 6 computes it; no status labels
       are invented here. No difficulty values anywhere.
       Defensive: if getMyTopicPerformance is unavailable (call fails
       or returns no rows), this returns [] — callers render nothing
       rather than breaking. */
    getTopicRecommendations: function (subject) {
      return loadClient().then(function (c) {
        if (!c) return [];
        var minSample = 5;
        return c.from("recommendation_config").select("config_value")
          .eq("config_key", "min_sample_per_topic").maybeSingle()
          .then(function (r) {
            if (!r.error && r.data && r.data.config_value != null) {
              var n = Number(r.data.config_value);
              if (isFinite(n) && n > 0) minSample = n;
            }
            return api.getMyTopicPerformance(subject);
          })
          .catch(function () { return api.getMyTopicPerformance(subject); })
          .then(function (perf) {
            if (!perf || !perf.ok || !perf.rows) return [];
            var rows = perf.rows.filter(function (row) {
              return (row.attempted || 0) >= minSample;
            });
            rows.sort(function (a, b) {
              var accA = a.attempted ? a.correct / a.attempted : 1;
              var accB = b.attempted ? b.correct / b.attempted : 1;
              if (accA !== accB) return accA - accB;
              return (b.attempted || 0) - (a.attempted || 0);
            });
            return rows.map(function (row) {
              return {
                topicId: row.topic_id,
                topicName: row.topic_name,
                subtopic: row.subtopic,
                attempted: row.attempted,
                correct: row.correct,
                wrong: row.wrong,
                skipped: row.skipped,
                accuracy: row.attempted ? row.correct / row.attempted : null,
                status: row.status
              };
            });
          })
          .catch(function () { return []; });
      });
    },
    /* Classifications for one set (Stage 4 weak-areas join): the client
       joins the graded mock review to these rows by question_index to
       compute per-topic accuracy for the attempt just taken. Authenticated
       read policy; returns [] on any error so results never break. */
    getSetClassifications: function (subject, setNumber) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.from("topic_classifications")
          .select("subject_slug,set_no,question_index,topic_id,topic,subtopic,question_type")
          .eq("subject_slug", subject).eq("set_no", setNumber)
          .order("question_index", { ascending: true })
          .then(function (r) {
            if (r.error) return { ok: false, error: String(r.error.message || r.error) };
            return { ok: true, rows: r.data || [] };
          })
          .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    /* ---------- Offline packages (2026-11-25) ----------
       get_offline_package returns a downloadable package for one mock
       test — questions WITHOUT answer keys or explanations. The server
       requires sign-in; every set is downloadable by any signed-in user.
       The package carries package_md5 so a stale package is caught at sync time. */
    getOfflinePackage: function (subject, setNumber) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("get_offline_package", { p_subject: subject, p_set_number: setNumber })
          .then(function (r) {
            if (r.error) {
              var msg = String(r.error.message || "");
              if (/sign-in required/i.test(msg)) return { ok: false, signInRequired: true };
              if (/not entitled/i.test(msg)) return { ok: false, notEntitled: true };
              return { ok: false, error: msg };
            }
            return { ok: true, package: r.data };
          })
          .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    /* Sync an offline attempt: the server first checks the package
       version (a stale package is rejected, never graded against
       different questions), then delegates to submit_mock_attempt —
       same sign-in check, same server-side grading, same
       idempotency via the client key. */
    submitOfflineMockAttempt: function (subject, setNumber, answers, durationSeconds, clientKey, packageMd5) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("submit_offline_mock_attempt", {
          p_subject: subject, p_set_number: setNumber,
          p_answers: answers, p_duration_seconds: durationSeconds,
          p_client_key: clientKey || api._clientKey(), p_package_md5: packageMd5 || null
        }).then(function (r) {
          if (r.error) {
            var msg = String(r.error.message || "");
            if (/package outdated/i.test(msg)) return { ok: false, outdated: true, error: msg };
            if (/sign-in required/i.test(msg)) return { ok: false, signInRequired: true };
            if (/not entitled/i.test(msg)) return { ok: false, notEntitled: true };
            return { ok: false, error: msg };
          }
          return { ok: true, result: r.data };
        }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    /* ---------- Anonymous leaderboard (2026-11-25, migration 012) ----------
       Rankings are server-computed from verified mock attempts only and
       expose ONLY public aliases — never a name, email, phone or user id.
       Opt-in is required to appear; opting out removes the user at once. */
    getLeaderboardRanking: function (scope, subject, period, limit) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("leaderboard_get_ranking", {
          p_scope: scope, p_subject: subject || null, p_period: period, p_limit: limit || 50
        }).then(function (r) {
          if (r.error) return { ok: false, error: String(r.error.message || r.error) };
          return { ok: true, ranking: r.data };
        }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    getMyLeaderboardRank: function (scope, subject, period) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("leaderboard_get_me", {
          p_scope: scope, p_subject: subject || null, p_period: period
        }).then(function (r) {
          if (r.error) {
            var msg = String(r.error.message || "");
            if (/sign-in required/i.test(msg)) return { ok: false, signInRequired: true };
            return { ok: false, error: msg };
          }
          return { ok: true, me: r.data };
        }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    leaderboardOptIn: function (alias) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("leaderboard_opt_in", { p_alias: alias || null })
          .then(function (r) {
            if (r.error) return { ok: false, error: String(r.error.message || r.error) };
            return { ok: true, result: r.data };
          }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    leaderboardOptOut: function () {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("leaderboard_opt_out", {})
          .then(function (r) {
            if (r.error) return { ok: false, error: String(r.error.message || r.error) };
            return { ok: true, result: r.data };
          }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    leaderboardSetAlias: function (alias) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("leaderboard_set_alias", { p_alias: alias })
          .then(function (r) {
            if (r.error) return { ok: false, error: String(r.error.message || r.error) };
            return { ok: true, result: r.data };
          }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },
    /* Quiz rounds: the client sends the DATA indices of the round questions
       and the chosen answers; the server grades against the stored
       most-probable set and records a trusted attempt. */
    submitQuizAttempt: function (mode, indices, chosen, durationSeconds, clientKey) {
      return loadClient().then(function (c) {
        if (!c) return { ok: false, error: "no-client" };
        return c.rpc("submit_quiz_attempt", {
          p_mode: mode, p_indices: indices, p_chosen: chosen,
          p_duration_seconds: durationSeconds,
          p_client_key: clientKey || api._clientKey()
        }).then(function (r) {
          if (r.error) return { ok: false, error: String(r.error.message || r.error) };
          return { ok: true, result: r.data };
        }).catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
      });
    },

    /* ---------- Account deletion (F-15) ----------
       Deletes the caller's own account server-side (delete_own_account).
       The client never deletes auth.users. */
    deleteAccount: function () {
      return loadClient().then(function (c) {
        if (!c) return fail("Could not reach the server — check your connection and try again.");
        return c.rpc("delete_own_account", {})
          .then(function (r) { return r.error ? fail(r.error) : { ok: true }; })
          .catch(fail);
      });
    },

    /* ---------- Attempts (read) ----------
       F-28: paginate so the dashboard sees the FULL history, not just the
       most recent 200 rows. Pages of 200, up to 2000 rows total (a safety
       cap so a very heavy user cannot stall the dashboard). */
    fetchAttempts: function (userId) {
      return loadClient().then(function (c) {
        if (!c) return [];
        var all = [];
        function page(from) {
          return c.from("test_attempts").select("*")
            .eq("user_id", userId).order("completed_at", { ascending: false })
            .range(from, from + 199)
            .then(function (r) {
              if (r.error || !r.data || r.data.length === 0) return all;
              all = all.concat(r.data);
              if (r.data.length < 200 || all.length >= 2000) return all;
              return page(from + 200);
            })
            .catch(function () { return all; });
        }
        return page(0);
      });
    }
  };

  /* ---------- Completion marks (2026-12-05, migration 030) ----------
     Permanent green checks for resource items (study-hub topics,
     simple-notes units, DI types, June sets). Local-first dual-write:
       - the local mirror (guarded store, key cy-progress-v1) is written
         synchronously, so the check shows instantly and survives reloads
         on this device even when offline or signed out.
       - when signed in, the same key is upserted to user_completions;
         load() merges the server keys into the mirror.
     Mock sets and topic tests are NOT stored here — a submitted attempt
     in test_attempts is the completion signal, so callers read attempts.
     Offline limit (known): if the server write fails, the local mirror
     keeps the check on this device but it is not synced — there is no
     sync queue in this pass. Never throws, never prompts for sign-in. */
  var PROGRESS_KEY = "cy-progress-v1";
  var progressMap = null; /* key -> true, merged local + server */
  var progressListeners = [];
  function progressReadMirror() {
    try {
      var raw = store.getItem(PROGRESS_KEY);
      if (!raw) return { u: null, keys: [] };
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.keys || !(parsed.keys instanceof Array)) return { u: null, keys: [] };
      return { u: parsed.u || null, keys: parsed.keys };
    } catch (e) { return { u: null, keys: [] }; }
  }
  function progressWriteMirror(u, keys) {
    try { store.setItem(PROGRESS_KEY, JSON.stringify({ u: u || null, keys: keys })); } catch (e) {}
  }
  function progressKeys() {
    if (!progressMap) {
      progressMap = {};
      progressReadMirror().keys.forEach(function (k) { if (typeof k === "string" && k) progressMap[k] = true; });
    }
    return Object.keys(progressMap);
  }
  function progressNotify() {
    var keys = progressKeys();
    progressListeners.slice().forEach(function (fn) {
      try { fn(keys); } catch (e) {}
    });
  }
  function progressServerUpsert(key, userId) {
    return loadClient().then(function (c) {
      if (!c) return;
      return c.from("user_completions")
        .upsert({ user_id: userId, item_key: key, completed_at: new Date().toISOString() }, { onConflict: "user_id,item_key" })
        .then(function () {})
        .catch(function () {});
    }).catch(function () {});
  }
  function progressServerDelete(key, userId) {
    return loadClient().then(function (c) {
      if (!c) return;
      return c.from("user_completions").delete().eq("user_id", userId).eq("item_key", key)
        .then(function () {})
        .catch(function () {});
    }).catch(function () {});
  }
  var CYProgress = {
    /* Synchronous read of the merged set (local mirror + anything
       load() has merged in). Safe to call before load(). */
    has: function (key) { progressKeys(); return !!progressMap[key]; },
    all: function () { return progressKeys(); },
    /* Mark complete: local mirror now, server when signed in. */
    mark: function (key) {
      if (!key || typeof key !== "string") return;
      progressKeys();
      if (!progressMap[key]) {
        progressMap[key] = true;
        progressWriteMirror(progressReadMirror().u, progressKeys());
        progressNotify();
      }
      api.getUser().then(function (user) {
        if (!user) return;
        /* Remember whose mirror this is, so a different user signing in
           on this device does not inherit these marks (see load()). */
        var m = progressReadMirror();
        if (!m.u) progressWriteMirror(user.id, progressKeys());
        progressServerUpsert(key, user.id);
      }).catch(function () {});
    },
    /* Remove a mark (local + server when signed in). No UI calls this
       yet; the delete policy exists so unmarking can be added later. */
    unmark: function (key) {
      if (!key || typeof key !== "string") return;
      progressKeys();
      if (progressMap[key]) {
        delete progressMap[key];
        progressWriteMirror(progressReadMirror().u, progressKeys());
        progressNotify();
      }
      api.getUser().then(function (user) {
        if (!user) return;
        progressServerDelete(key, user.id);
      }).catch(function () {});
    },
    /* Merge server keys into the local mirror. Signed out: local marks
       stand as-is. Signed in as a different user than the mirror's
       owner: start from the server keys only. Resolves to the key array. */
    load: function () {
      progressKeys();
      return api.getUser().then(function (user) {
        if (!user) { progressNotify(); return progressKeys(); }
        var local = progressReadMirror();
        if (local.u && local.u !== user.id) progressMap = {};
        return loadClient().then(function (c) {
          if (!c) { progressNotify(); return progressKeys(); }
          return c.from("user_completions").select("item_key")
            .eq("user_id", user.id).limit(1000)
            .then(function (r) {
              if (!r.error && r.data) {
                r.data.forEach(function (row) { if (row && row.item_key) progressMap[row.item_key] = true; });
                progressWriteMirror(user.id, progressKeys());
              }
              progressNotify();
              return progressKeys();
            })
            .catch(function () { progressNotify(); return progressKeys(); });
        });
      }).catch(function () { progressNotify(); return progressKeys(); });
    },
    /* Register a callback invoked with the key array whenever the merged
       set changes (mark/unmark/load). Returns an unsubscribe function. */
    onChange: function (fn) {
      if (typeof fn !== "function") return function () {};
      progressListeners.push(fn);
      return function () {
        var i = progressListeners.indexOf(fn);
        if (i !== -1) progressListeners.splice(i, 1);
      };
    }
  };

  /* ---------- Highlights (2026-12-10, migration 043) ----------
     Highlighting tool for the Resources study pages: readers mark
     important words/sentences; highlights auto-save and can be
     reviewed later from a "My Highlights" panel. Same local-first
     dual-write as CYProgress:
       - the local mirror (guarded store, key cy-highlights-v1) is
         written synchronously, so a highlight shows instantly and
         survives reloads on this device even when offline or signed
         out. Mirror shape: { u: userId|null, items: [...] }; each
         item is { id, page, text, category, context_before,
         context_after, anchor, created_at } — text + context, never
         DOM ranges. Categories (migration 044): 'important' (yellow),
         'to-read' (blue), 'lookback' (green); rows without one
         default to 'important' on load.
       - when signed in, the same item is upserted to user_highlights
         (by client-generated uuid id, so two devices never collide);
         load() merges the server rows into the mirror and backfills
         local-only items to the server.
     Offline limit (known): if the server write fails, the local mirror
     keeps the highlight on this device but it is not synced — there is
     no sync queue in this pass. Never throws, never prompts. */
  var HL_KEY = "cy-highlights-v1";
  var HL_CATEGORIES = ["important", "to-read", "lookback"];
  function hlNormCategory(c) {
    return HL_CATEGORIES.indexOf(c) !== -1 ? c : "important";
  }
  var hlItemsMem = null; /* merged local + server items */
  var hlListeners = [];
  function hlUuid() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
    } catch (e) {}
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }
  function hlValidItem(it) {
    return it && typeof it.id === "string" && it.id
      && typeof it.page === "string" && it.page
      && typeof it.text === "string" && it.text;
  }
  function hlReadMirror() {
    try {
      var raw = store.getItem(HL_KEY);
      if (!raw) return { u: null, items: [] };
      var parsed = JSON.parse(raw);
      if (!parsed || !(parsed.items instanceof Array)) return { u: null, items: [] };
      /* v1 rows carry no category; they default to Important. */
      return { u: parsed.u || null, items: parsed.items.filter(hlValidItem).map(function (it) {
        it.category = hlNormCategory(it.category);
        return it;
      }) };
    } catch (e) { return { u: null, items: [] }; }
  }
  function hlWriteMirror(u, items) {
    try { store.setItem(HL_KEY, JSON.stringify({ u: u || null, items: items })); } catch (e) {}
  }
  function hlItems() {
    if (!hlItemsMem) hlItemsMem = hlReadMirror().items.slice();
    return hlItemsMem;
  }
  function hlNotify() {
    var items = hlItems().slice();
    hlListeners.slice().forEach(function (fn) {
      try { fn(items); } catch (e) {}
    });
  }
  function hlServerUpsert(item, userId) {
    return loadClient().then(function (c) {
      if (!c) return;
      return c.from("user_highlights")
        .upsert({
          id: item.id, user_id: userId, page: item.page, text: item.text,
          category: hlNormCategory(item.category),
          context_before: item.context_before || "",
          context_after: item.context_after || "",
          anchor: item.anchor || "", created_at: item.created_at || new Date().toISOString()
        }, { onConflict: "id" })
        .then(function () {})
        .catch(function () {});
    }).catch(function () {});
  }
  function hlServerDelete(id, userId) {
    return loadClient().then(function (c) {
      if (!c) return;
      return c.from("user_highlights").delete().eq("user_id", userId).eq("id", id)
        .then(function () {})
        .catch(function () {});
    }).catch(function () {});
  }
  var CYHighlights = {
    /* Synchronous read of the merged items (local mirror + anything
       load() has merged in). Safe to call before load(). */
    all: function () { return hlItems().slice(); },
    forPage: function (page) {
      return hlItems().filter(function (it) { return it.page === page; });
    },
    /* Save a highlight: local mirror now, server when signed in. */
    add: function (item) {
      if (!item || typeof item !== "object") return null;
      if (!item.id || typeof item.id !== "string") item.id = hlUuid();
      if (!item.text || typeof item.text !== "string") return null;
      if (!item.page || typeof item.page !== "string") item.page = window.location.pathname || "";
      item.category = hlNormCategory(item.category);
      item.context_before = item.context_before || "";
      item.context_after = item.context_after || "";
      item.anchor = item.anchor || "";
      item.created_at = item.created_at || new Date().toISOString();
      hlItems();
      var found = false;
      for (var i = 0; i < hlItemsMem.length; i++) {
        if (hlItemsMem[i].id === item.id) { hlItemsMem[i] = item; found = true; break; }
      }
      if (!found) hlItemsMem.push(item);
      hlWriteMirror(hlReadMirror().u, hlItemsMem);
      hlNotify();
      api.getUser().then(function (user) {
        if (!user) return;
        var m = hlReadMirror();
        if (!m.u) hlWriteMirror(user.id, hlItemsMem);
        hlServerUpsert(item, user.id);
      }).catch(function () {});
      return item;
    },
    /* Remove a highlight (local + server when signed in). */
    remove: function (id) {
      if (!id || typeof id !== "string") return;
      hlItems();
      var next = hlItemsMem.filter(function (it) { return it.id !== id; });
      if (next.length === hlItemsMem.length) return;
      hlItemsMem = next;
      hlWriteMirror(hlReadMirror().u, hlItemsMem);
      hlNotify();
      api.getUser().then(function (user) {
        if (!user) return;
        hlServerDelete(id, user.id);
      }).catch(function () {});
    },
    /* Merge server rows into the local mirror. Signed out: local items
       stand as-is. Signed in as a different user than the mirror's
       owner: start from the server rows only. Local-only items (made
       while signed out) are backfilled to the server. Resolves to the
       item array. */
    load: function () {
      hlItems();
      return api.getUser().then(function (user) {
        if (!user) { hlNotify(); return hlItems().slice(); }
        var local = hlReadMirror();
        return loadClient().then(function (c) {
          if (!c) { hlNotify(); return hlItems().slice(); }
          return c.from("user_highlights").select("*")
            .eq("user_id", user.id).order("created_at", { ascending: false }).limit(1000)
            .then(function (r) {
              var server = (!r.error && r.data) ? r.data.filter(hlValidItem).map(function (row) {
                /* Rows written before migration 044 carry no category. */
                row.category = hlNormCategory(row.category);
                return row;
              }) : [];
              var byId = {};
              if (local.u && local.u !== user.id) {
                /* Different signer: their server rows only. */
                hlItemsMem = server.slice();
              } else {
                server.forEach(function (row) { byId[row.id] = row; });
                hlItemsMem.forEach(function (it) { if (!byId[it.id]) byId[it.id] = it; });
                hlItemsMem = Object.keys(byId).map(function (k) { return byId[k]; });
                hlItemsMem.sort(function (a, b) {
                  return (b.created_at || "") < (a.created_at || "") ? -1 : 1;
                });
                /* Backfill local-only items to the server. */
                var serverIds = {};
                server.forEach(function (row) { serverIds[row.id] = true; });
                hlItemsMem.forEach(function (it) {
                  if (!serverIds[it.id]) hlServerUpsert(it, user.id);
                });
              }
              hlWriteMirror(user.id, hlItemsMem);
              hlNotify();
              return hlItems().slice();
            })
            .catch(function () { hlNotify(); return hlItems().slice(); });
        });
      }).catch(function () { hlNotify(); return hlItems().slice(); });
    },
    /* Register a callback invoked with the item array whenever the
       merged set changes (add/remove/load). Returns an unsubscribe. */
    onChange: function (fn) {
      if (typeof fn !== "function") return function () {};
      hlListeners.push(fn);
      return function () {
        var i = hlListeners.indexOf(fn);
        if (i !== -1) hlListeners.splice(i, 1);
      };
    }
  };

  window.CYSupa = api;
  window.CYProgress = CYProgress;
  window.CYHighlights = CYHighlights;
})();
