import { useEffect, useState } from "react";
import "./dashboard.css";
import backgroundImg from "./assets/Gangsta Jesus.jpg";

export default function Dashboard() {
  const [guardedSites, setGuardedSites] = useState([]);
  const [isPro, setIsPro] = useState(false);
  const [toast, setToast] = useState(null);
  const [siteInput, setSiteInput] = useState("");
  const [planType, setPlanType] = useState("free");

  // Cooldown
  const [cooldownEnabled, setCooldownEnabled] = useState(false);
  const [cooldownDuration, setCooldownDuration] = useState(1800000);

  // Custom Messages
  const [customMessages, setCustomMessages] = useState([]);
  const [newMsg, setNewMsg] = useState("");
  const [selectedSites, setSelectedSites] = useState([]);
  const [editingIndex, setEditingIndex] = useState(null);

  // ExtPay instance (must match your ExtensionPay Permanent ID)
  const extpay = window.ExtPay?.("bibleverse-gate");

  // ─── Init ExtensionPay ───
  useEffect(() => {
    if (!extpay) {
      console.warn("⚠️ ExtPay not found on window. Did you include ExtPay.js in root?");
      return;
    }
    console.log("💳 Starting ExtPay background…");
    extpay.startBackground();

    (async () => {
      try {
        const user = await extpay.getUser();
        console.log("🔐 extpay.getUser() →", user);
        const paid = user.paid === true;
        setIsPro(paid);
        setPlanType(
          paid
            ? user.subscription?.interval === "year"
              ? "yearly"
              : "monthly"
            : "free"
        );
        await chrome.storage.local.set({ isPremium: paid });
      } catch (err) {
        console.warn("⚠️ ExtensionPay check failed:", err);
      }
    })();
  }, []); // eslint-disable-line

  // ─── Load & Sync ───
  useEffect(() => {
    chrome.storage.local.get(
      [
        "guardedSites",
        "isPremium",
        "customMessages",
        "cooldownEnabled",
        "cooldownDuration",
      ],
      (res) => {
        setGuardedSites(res.guardedSites || []);
        setIsPro(!!res.isPremium);
        setCustomMessages(res.customMessages || []);
        setCooldownEnabled(!!res.cooldownEnabled);
        setCooldownDuration(res.cooldownDuration || 1800000);
      }
    );
  }, []);

  useEffect(() => {
    const listener = (changes, area) => {
      if (area === "local" && changes.guardedSites)
        setGuardedSites(changes.guardedSites.newValue || []);
      if (area === "local" && changes.isPremium)
        setIsPro(!!changes.isPremium.newValue);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  // Toast
  const showToast = (msg, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 2500);
  };

  // ─── Cooldown handlers ───
  const toggleCooldown = async () => {
    const newValue = !cooldownEnabled;
    setCooldownEnabled(newValue);
    await chrome.storage.local.set({ cooldownEnabled: newValue });
    showToast(newValue ? "Cooldown enabled ✅" : "Cooldown disabled ❌");
  };

  const updateCooldownDuration = async (e) => {
    const value = parseInt(e.target.value, 10);
    setCooldownDuration(value);
    await chrome.storage.local.set({ cooldownDuration: value });
    showToast("Cooldown duration updated.");
  };

  // ─── Guarded Sites ───
  const handleAddSite = () => {
    const site = siteInput.trim().toLowerCase();
    if (!site) return;

    chrome.storage.local.get(["guardedSites", "isPremium"], (data) => {
      const current = data.guardedSites || [];
      const pro = !!data.isPremium;
      const limit = pro ? Infinity : 2;

      if (current.includes(site)) {
        showToast(`${site} is already added.`, false);
        return;
      }
      if (current.length >= limit) {
        showToast("Free Plan: 2 sites max. Upgrade to Pro for unlimited ✨", false);
        return;
      }

      const updated = [...current, site];
      setGuardedSites(updated);
      chrome.storage.local.set({ guardedSites: updated });
      setSiteInput("");
      showToast(`${site} added successfully!`);
    });
  };

  const handleRemoveSite = (site) => {
    const updated = guardedSites.filter((s) => s !== site);
    setGuardedSites(updated);
    chrome.storage.local.set({ guardedSites: updated });
    showToast(`${site} removed.`);
  };

  // ─── Suggested Sites ───
  const suggestedSites = [
    { name: "YouTube", icon: "▶️", url: "youtube.com" },
    { name: "Instagram", icon: "📸", url: "instagram.com" },
    { name: "Facebook", icon: "ⓕ", url: "facebook.com" },
    { name: "Twitter / X", icon: "𝕏", url: "x.com" },
    { name: "Reddit", icon: "🤖", url: "reddit.com" },
  ];

  const handleAddSuggested = (url) => {
    console.log("➕ Add suggested site:", url);
    chrome.storage.local.get(["guardedSites", "isPremium"], (data) => {
      const current = data.guardedSites || [];
      const pro = !!data.isPremium;
      const limit = pro ? Infinity : 2;

      if (current.includes(url)) {
        showToast(`${url} is already added.`, false);
        return;
      }
      if (current.length >= limit) {
        showToast("Free Plan: 2 sites max. Upgrade to Pro for unlimited ✨", false);
        return;
      }

      const updated = [...current, url];
      setGuardedSites(updated);
      chrome.storage.local.set({ guardedSites: updated });
      showToast(`${url} added successfully!`);
    });
  };

  // ─── Custom Messages ───
  const handleSaveMessage = () => {
    if (!newMsg.trim()) return showToast("Enter a message first.", false);
    if (selectedSites.length === 0)
      return showToast("Select at least one site.", false);

    let updated = [...customMessages];
    updated = updated.map((msg, idx) => {
      if (editingIndex !== null && idx === editingIndex) return msg;
      const filteredSites = msg.sites.filter((s) => !selectedSites.includes(s));
      return { ...msg, sites: filteredSites };
    });

    if (editingIndex !== null) {
      updated[editingIndex] = { text: newMsg, sites: selectedSites };
      setEditingIndex(null);
    } else {
      updated.push({ text: newMsg, sites: selectedSites });
    }

    setCustomMessages(updated);
    chrome.storage.local.set({ customMessages: updated });
    setNewMsg("");
    setSelectedSites([]);
    showToast("Custom message saved!");
  };

  const handleDeleteMessage = (index) => {
    const updated = customMessages.filter((_, i) => i !== index);
    setCustomMessages(updated);
    chrome.storage.local.set({ customMessages: updated });
    showToast("Message deleted.");
  };

  const handleEditMessage = (index) => {
    const msg = customMessages[index];
    setNewMsg(msg.text);
    setSelectedSites(msg.sites);
    setEditingIndex(index);
  };

  const toggleSiteSelection = (site) => {
    setSelectedSites((prev) =>
      prev.includes(site) ? prev.filter((s) => s !== site) : [...prev, site]
    );
  };

  // ─── Payments helpers with verbose logging ───
  const openPayment = async (nickname) => {
    if (!extpay) {
      console.error("❌ ExtPay missing. Include ExtPay.js and ensure it loads.");
      showToast("Payments unavailable (ExtPay missing).", false);
      return;
    }
    try {
      console.log("🧾 Opening payment page with nickname:", nickname);
      await extpay.openPaymentPage(nickname);
      console.log("✅ extpay.openPaymentPage() resolved");
    } catch (err) {
      console.error("❌ openPaymentPage failed:", err);
      showToast("Failed to open payment page", false);
    }
  };

  const openManagePortal = async () => {
    if (!extpay) {
      console.error("❌ ExtPay missing. Include ExtPay.js and ensure it loads.");
      showToast("Manage page unavailable (ExtPay missing).", false);
      return;
    }
    try {
      console.log("🧾 Opening manage portal (no nickname) …");
      await extpay.openPaymentPage(); // opens customer portal
      console.log("✅ Manage portal opened");
    } catch (err) {
      console.error("❌ Manage portal failed:", err);
      showToast("Couldn’t open manage page", false);
    }
  };

  // ─── Render ───
  return (
    <div className="dashboard">
      <div
        className="background-overlay"
        style={{
          backgroundImage: `url(${backgroundImg})`,
          filter: "brightness(0.45) saturate(130%) blur(3px)",
        }}
      ></div>

      <header className="header">
        <img
          src="../icons/icon128.png"
          alt="BibleVerse Gate"
          style={{
            width: "130px",
            height: "130px",
            borderRadius: "50%",
            marginBottom: "10px",
            objectFit: "cover",
          }}
        />
        <h1>🕊️ BibleVerse Gate</h1>
        <p>Pause, reflect, and strengthen your focus with Scripture.</p>
      </header>

      {/* 🕒 Cooldown */}
      <section className="glass-box cooldown-section">
        <div className="section-head">
          <h2>🕒 Reflection Cooldown</h2>
          <label className="switch">
            <input
              type="checkbox"
              checked={cooldownEnabled}
              onChange={toggleCooldown}
            />
            <span className="slider" />
          </label>
        </div>
        <p className="muted">
          After completing a Bible verse challenge, BibleVerse Gate will rest
          before prompting you again on that site.
        </p>
        {cooldownEnabled && (
          <div className="cooldown-row">
            <select
              className="cooldown-select styled-select"
              value={cooldownDuration}
              onChange={updateCooldownDuration}
            >
              <option value={300000}>5 Min</option>
              <option value={900000}>15 Min</option>
              <option value={1800000}>30 Min</option>
              <option value={3600000}>1 Hour</option>
              <option value={7200000}>2 Hours</option>
            </select>
            <span className="hint">Wait time before another verse appears.</span>
          </div>
        )}
      </section>

      {/* 🛡️ Guarded Sites */}
      <section className="glass-box guarded-section">
        <h2>🛡️ Guarded Sites</h2>
        <div className="add-site">
          <input
            type="text"
            placeholder="Enter website (e.g. youtube.com)"
            value={siteInput}
            onChange={(e) => setSiteInput(e.target.value)}
          />
        <button onClick={handleAddSite} className="btn primary">Add</button>
        </div>
        <p className="tip">💡 You can also add sites via the extension popup.</p>

        {guardedSites.length === 0 ? (
          <p>No sites added yet.</p>
        ) : (
          <div className="site-tags">
            {guardedSites.map((s, i) => (
              <div key={i} className="site-tag">
                <span>{s}</span>
                <button
                  className="remove-btn"
                  onClick={() => handleRemoveSite(s)}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ✨ Suggested sites */}
      <section className="glass-box suggested-section">
        <h2>✨ Suggested Sites</h2>
        <div className="suggested-grid">
          {suggestedSites.map((s, i) => (
            <div key={i} className="suggested-card">
              <div className="icon">{s.icon}</div>
              <div className="name">{s.name}</div>
              <button
                className="add-icon"
                onClick={() => handleAddSuggested(s.url)}
                title={`Add ${s.url}`}
              >
                +
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* ✍️ Custom Messages */}
      <section className="glass-box custom-section">
        <h2>✍️ Custom Messages</h2>
        <p>Create personalized faith reminders for your guarded sites.</p>

        <div className={`custom-controls ${!isPro ? "disabled" : ""}`}>
          {!isPro && (
            <div className="locked-overlay">
              <p>🔒 Upgrade to Pro to enable custom messages ✨</p>
            </div>
          )}

          <textarea
            placeholder="Type your custom reflection or verse reminder..."
            value={newMsg}
            onChange={(e) => setNewMsg(e.target.value)}
            disabled={!isPro}
          ></textarea>

          {guardedSites.length === 0 ? (
            <p className="small-note">No sites added yet.</p>
          ) : (
            <>
              <p className="small-note">Select sites for this message:</p>
              <div className="site-pills">
                {guardedSites.map((site, i) => (
                  <div
                    key={i}
                    className={`site-pill ${
                      selectedSites.includes(site) ? "selected" : ""
                    }`}
                    onClick={() => {
                      if (!isPro) return;
                      toggleSiteSelection(site);
                    }}
                  >
                    {site}
                  </div>
                ))}
              </div>
            </>
          )}

          <button
            className="btn primary"
            onClick={handleSaveMessage}
            disabled={!isPro}
          >
            {editingIndex !== null ? "Update Message" : "Save Message"}
          </button>

          {customMessages.length > 0 && (
            <div className="saved-messages horizontal-scroll">
              {customMessages.map((msg, i) => (
                <div key={i} className="message-card">
                  <h4>Message {i + 1}</h4>
                  <p className="msg-text">{msg.text}</p>
                  <div className="msg-sites">
                    {msg.sites.map((site, j) => (
                      <span key={j} className="site-tag-pill">
                        {site}
                      </span>
                    ))}
                  </div>
                  <div className="msg-actions">
                    <button onClick={() => handleEditMessage(i)}>Edit</button>
                    <button onClick={() => handleDeleteMessage(i)}>Delete</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ☀️ Plan Section */}
      <section className="glass-box plan-section">
        <h2>☀️ Your Plan</h2>

        {!isPro ? (
          <div className="plan-grid">
            <div className="plan-card free">
              <h3>🆓 Free Plan</h3>
              <p>
                Guard up to <strong>2 sites</strong>
                <br />
                Default Bible verses only
              </p>
            </div>

            <div className="plan-card pro-monthly">
              <h3>💰 Pro Monthly</h3>
              <p>
                <strong>$1.99 / month</strong>
                <br />
                Unlimited sites + custom messages
              </p>
              <button
                className="btn primary"
                onClick={() => openPayment("plan-monthly")}
              >
                Upgrade Monthly
              </button>
            </div>

            <div className="plan-card pro-yearly">
              <h3>💎 Pro Yearly</h3>
              <p>
                <strong>$14.99 / year</strong>
                <br />
                Unlimited sites + custom messages — save 35%
              </p>
              <button
                className="btn primary"
                onClick={() => openPayment("plan-yearly")}
              >
                Upgrade Yearly
              </button>
            </div>
          </div>
        ) : (
          <div className="active-plan">
            <p>
              ⭐ You’re on{" "}
              <strong>
                {planType === "yearly"
                  ? "Pro Yearly ($14.99/yr)"
                  : "Pro Monthly ($1.99/mo)"}
              </strong>
            </p>
            <button className="btn primary" onClick={openManagePortal}>
              Manage Plan
            </button>
          </div>
        )}
      </section>

      {/* 💬 Feedback */}
      <section className="glass-box contact-section">
        <h2>💬 Feedback & Support</h2>
        <p>BibleVerse Gate v1.1 — your feedback helps us grow 🙏</p>
        <form action="https://formspree.io/f/mzzjnapr" method="POST">
          <input type="text" name="name" placeholder="Your name" required />
          <input type="email" name="email" placeholder="Your email" required />
          <textarea name="message" placeholder="Your message..." required />
          <button type="submit" className="btn primary">
            Send Message
          </button>
        </form>
      </section>

      <footer className="version-footer">
        <p>🕊️ BibleVerse Gate v1.1.0</p>
      </footer>

      {toast && (
        <div className={`toast ${toast.ok ? "ok" : "err"}`}>{toast.msg}</div>
      )}
    </div>
  );
}
