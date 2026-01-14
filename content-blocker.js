// content-blocker.js — BibleVerse Gate (Focus Gate behavior w/ cooldown + custom messages)

(function () {
  // ─────────────────────────────────────────────────────────
  // Small helpers
  // ─────────────────────────────────────────────────────────
  const now = () => Date.now();

  const storageGet = (keys) =>
    new Promise((resolve) =>
      chrome.storage.local.get(keys, (res) => resolve(res || {}))
    );

  const storageSet = (obj) =>
    new Promise((resolve) => chrome.storage.local.set(obj, resolve));

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const getHostname = (hint) => {
    try {
      const h =
        (hint || window.location.hostname || "")
          .replace(/^www\./, "")
          .toLowerCase();
      return h;
    } catch {
      return "";
    }
  };

  // ─────────────────────────────────────────────────────────
  // Message entrypoint from background.js
  // ─────────────────────────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== "SHOW_OVERLAY") return;

    // Avoid multiple overlays in the same page lifecycle
    if (sessionStorage.getItem("bvg_done") === "true") return;
    if (window.hasRunBibleVerseGate) return;
    window.hasRunBibleVerseGate = true;

    const host = getHostname(msg.hostname);
    // Slight delay to let page settle (same as Focus Gate)
    setTimeout(() => showBibleVerseGate(host), 500);
  });

  // ─────────────────────────────────────────────────────────
  // Main flow: decide what to show (custom message vs verse),
  // enforce cooldown per-site, then launch typing overlay
  // ─────────────────────────────────────────────────────────
  async function showBibleVerseGate(hostname) {
    try {
      // Pull current settings/state
      const {
        cooldownEnabled = false,
        cooldownDuration = 30 * 60 * 1000, // 30 min default
        customMessages = [], // array of { text, sites: [] }
        cooldownMap = {}, // { [hostname]: number (resume timestamp) }
      } = await storageGet([
        "cooldownEnabled",
        "cooldownDuration",
        "customMessages",
        "cooldownMap",
      ]);

      // Cooldown short-circuit
      if (cooldownEnabled && hostname) {
        const resumeAt = Number(cooldownMap[hostname] || 0);
        if (resumeAt && now() < resumeAt) {
          // Still cooling down — don't show overlay
          window.hasRunBibleVerseGate = false;
          return;
        }
      }

      // Pick message: prefer custom message for this host
      const siteMatch = (msg) =>
        Array.isArray(msg?.sites) && msg.sites.some((s) => s === hostname);
      const matching = customMessages.filter(siteMatch);

      let payload = null; // { text, reference? }
      if (matching.length > 0) {
        // If multiple match, pick a random custom message
        const pick = matching[Math.floor(Math.random() * matching.length)];
        payload = { text: pick.text || "", reference: "" };
      } else {
        // Fallback to random verse from local file
        payload = await getRandomVerse();
      }

      if (!payload || !payload.text) {
        // If something odd, bail gracefully
        window.hasRunBibleVerseGate = false;
        return;
      }

      // Launch UI overlay and wait until completed
      await launchTypingOverlay(payload.text, payload.reference || "");

      // On success: mark session + apply cooldown for this host (if enabled)
      sessionStorage.setItem("bvg_done", "true");
      if (cooldownEnabled && hostname) {
        const updated = { ...(cooldownMap || {}) };
        updated[hostname] = now() + Number(cooldownDuration || 0);
        await storageSet({ cooldownMap: updated });
      }

      // Let background know we’re done (so it doesn’t re-trigger this tab)
      chrome.runtime.sendMessage({ type: "VERSE_COMPLETED" });
    } catch (err) {
      console.warn("BibleVerse Gate overlay error:", err);
    } finally {
      // Allow it to trigger again in a future navigation as needed
      window.hasRunBibleVerseGate = false;
    }
  }

  async function getRandomVerse() {
    try {
      const url = chrome.runtime.getURL("verses.min.json");
      const res = await fetch(url);
      const arr = await res.json();

      if (!Array.isArray(arr) || arr.length === 0) return null;
      const v = arr[Math.floor(Math.random() * arr.length)] || {};
      // Support both {text, reference} and {text, ref}
      return { text: v.text || "", reference: v.reference || v.ref || "" };
    } catch (e) {
      // Safe fallback
      return {
        text: "A man without self-control is like a city without walls.",
        reference: "Proverbs 25:28",
      };
    }
  }

  // ─────────────────────────────────────────────────────────
  // UI Overlay (typing challenge)
  //  - Large centered text
  //  - Green/red live feedback
  //  - Preserves your original look/feel
  //  - SPA resilience + focus trapping
  // ─────────────────────────────────────────────────────────
  async function launchTypingOverlay(text, reference) {
    if (document.getElementById("bvg-overlay-root")) return;

    // Block page scroll under overlay
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";

    // Styles (scoped)
    const style = document.createElement("style");
    style.textContent = `
      #bvg-overlay-root {
        position: fixed !important;
        inset: 0;
        background: rgba(0,0,0,0.93);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        font-family: "Inter", system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif;
        color: #fff;
        z-index: 2147483647 !important;
        opacity: 0;
        animation: bvgFadeIn 200ms ease forwards;
      }
      @keyframes bvgFadeIn { to { opacity: 1; } }

      #bvg-instructions {
        font-size: 1.2rem;
        color: #d8d8d8;
        margin-bottom: 18px;
        text-align: center;
        letter-spacing: 0.3px;
      }

      #bvg-verse {
        display: inline-block;
        text-align: center;
        white-space: normal;
        overflow-wrap: break-word;
        word-break: normal;
        max-width: min(900px, 85vw);
        line-height: 2.4rem;
        font-size: clamp(1.2rem, 2.6vw, 2.0rem);
        margin-bottom: 18px;
      }

      #bvg-verse .word { display: inline-block; white-space: nowrap; }
      #bvg-verse span {
        padding: 0 2px;
        transition: color 80ms linear, border-color 80ms linear, background-color 100ms ease;
        display: inline-block;
      }
      .bvg-untyped { color: #9aa4ad; background: none; }
      .bvg-correct { color: #2ecc71; background: none; }
      .bvg-incorrect { color: #ff6b6b; background: none; }
      .bvg-space.bvg-incorrect {
        background-color: rgba(255,107,107,0.25);
        border-radius: 2px;
      }
      #bvg-verse span.bvg-active {
        border-bottom: 3px solid #5c8de0;
        animation: bvgPulse 1200ms ease-in-out infinite;
      }
      @keyframes bvgPulse {
        0%,100% { border-color:#5c8de0; opacity:1; }
        50% { border-color:#3b6bd1; opacity:0.65; }
      }

      #bvg-ref {
        color: #c9d4ff;
        font-size: 1rem;
        margin-top: 6px;
        margin-bottom: 22px;
        text-align: center;
        font-weight: 600;
        letter-spacing: 0.3px;
      }

      #bvg-actions {
        display: flex;
        gap: 12px;
      }

      .bvg-btn {
        font-size: 1rem;
        color: #fff;
        background: rgba(255,255,255,0.08);
        border: 1px solid rgba(255,255,255,0.5);
        border-radius: 10px;
        padding: 10px 18px;
        cursor: pointer;
        letter-spacing: 0.3px;
        backdrop-filter: blur(6px);
        transition: all 180ms ease;
      }
      .bvg-btn:hover {
        background: rgba(255,255,255,0.18);
        border-color: rgba(255,255,255,0.85);
        transform: translateY(-1px);
      }

      #bvg-note {
        margin-top: 18px;
        font-size: 0.95rem;
        color: #bdbdbd;
        text-align: center;
        font-style: italic;
        opacity: 0.92;
        line-height: 1.45rem;
        max-width: 80%;
      }

      @media (max-width: 540px) {
        #bvg-instructions { font-size: 1rem; }
        #bvg-verse { line-height: 2rem; }
      }
    `;
    document.head.appendChild(style);

    // Root
    const root = document.createElement("div");
    root.id = "bvg-overlay-root";

    // Instructions
    const inst = document.createElement("div");
    inst.id = "bvg-instructions";
    inst.textContent =
      (reference && reference.trim())
        ? "Type the Bible verse (spaces included):"
        : "Type the message (spaces included):";
    root.appendChild(inst);

    // Verse container
    const verseBox = document.createElement("div");
    verseBox.id = "bvg-verse";
    root.appendChild(verseBox);

    // Reference (only when we have an actual verse reference)
    if (reference && reference.trim()) {
      const ref = document.createElement("div");
      ref.id = "bvg-ref";
      ref.textContent = reference;
      root.appendChild(ref);
    }

    // Actions
    const actions = document.createElement("div");
    actions.id = "bvg-actions";

    const closeBtn = document.createElement("button");
    closeBtn.className = "bvg-btn";
    closeBtn.textContent = "✖ Close Site";
    closeBtn.addEventListener("click", () => {
      cleanup();
      chrome.runtime.sendMessage({ type: "CLOSE_TAB" });
    });
    actions.appendChild(closeBtn);

    root.appendChild(actions);

    // Gentle nudge
    const note = document.createElement("div");
    note.id = "bvg-note";
    note.textContent =
      "“If you’re here without purpose, take a breath and reflect.”";
    root.appendChild(note);

    document.body.appendChild(root);

    // Keep overlay present (SPAs sometimes remove nodes)
    const observer = new MutationObserver(() => {
      if (!document.body.contains(root)) {
        document.body.appendChild(root);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // Build spans (group into word wrappers so wrapping looks nice)
    const spans = [];
    const words = text.split(/(\s+)/);
    words.forEach((token) => {
      if (token.trim() === "") {
        const space = document.createElement("span");
        space.innerHTML = "&nbsp;";
        space.classList.add("bvg-space", "bvg-untyped");
        verseBox.appendChild(space);
        spans.push(space);
      } else {
        const wrap = document.createElement("span");
        wrap.classList.add("word");
        for (const ch of token) {
          const s = document.createElement("span");
          s.textContent = ch;
          s.classList.add("bvg-untyped");
          wrap.appendChild(s);
          spans.push(s);
        }
        verseBox.appendChild(wrap);
      }
    });

    // Hidden input to capture keystrokes
    const input = document.createElement("textarea");
    Object.assign(input.style, {
      opacity: 0,
      position: "fixed",
      left: "-9999px",
      top: "-9999px",
      pointerEvents: "none",
    });
    document.body.appendChild(input);
    input.focus();

    // Keep focus in overlay
    root.addEventListener("click", () => input.focus());
    input.addEventListener("blur", () => setTimeout(() => input.focus(), 0));

    // Active caret highlight
    let lastActive = -1;
    const setActive = (idx) => {
      if (lastActive >= 0 && lastActive < spans.length) {
        spans[lastActive].classList.remove("bvg-active");
      }
      if (idx >= 0 && idx < spans.length) {
        spans[idx].classList.add("bvg-active");
        lastActive = idx;
      } else {
        lastActive = -1;
      }
    };
    setActive(0);

    // Typing handler
    const expectedFull = text.replace(/\u00A0/g, " "); // normalize nbsp
    input.addEventListener("input", () => {
      const typed = input.value;
      let complete = true;

      const max = Math.max(spans.length, expectedFull.length);
      for (let i = 0; i < max; i++) {
        const expected =
          spans[i]?.textContent === "\u00A0"
            ? " "
            : spans[i]?.textContent ?? "";
        const got = typed[i];
        const span = spans[i];

        if (!span) {
          complete = false;
          continue;
        }

        span.classList.remove("bvg-correct", "bvg-incorrect", "bvg-untyped");

        if (got == null) {
          span.classList.add("bvg-untyped");
          complete = false;
        } else if (got === expected) {
          span.classList.add("bvg-correct");
        } else {
          span.classList.add("bvg-incorrect");
          complete = false;
        }
      }

      const progress = Math.min(typed.length, spans.length);
      setActive(progress);

      if (complete && typed.length >= expectedFull.length) {
        // Completed successfully
        finish();
      }
    });

    // Cleanup function
    function cleanup() {
      try {
        observer && observer.disconnect();
      } catch {}
      try {
        document.documentElement.style.overflow = prevOverflow || "";
      } catch {}
      try {
        input.remove();
      } catch {}
      try {
        root.remove();
      } catch {}
      try {
        style.remove();
      } catch {}
    }

    async function finish() {
      // Little micro-delay to let user see full green state
      await sleep(120);
      cleanup();
      // Resolve to caller
      finishedResolver?.();
    }

    // Return a promise that resolves when completed
    let finishedResolver;
    const donePromise = new Promise((res) => (finishedResolver = res));
    return donePromise;
  }
})();
