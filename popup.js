// popup.js — main logic for BibleVerse Gate popup

const powerBtn = document.getElementById("powerBtn");
const controls = document.getElementById("controls");
const offMessage = document.getElementById("offMessage");
const addBtn = document.getElementById("addSiteBtn");
const dashBtn = document.getElementById("openDashboardBtn");

// ─────────────────────────────────────────────
// Load saved power state
// ─────────────────────────────────────────────
chrome.storage.local.get("extensionEnabled", ({ extensionEnabled = true }) => {
  updatePowerUI(extensionEnabled);
});

// ─────────────────────────────────────────────
// Power button toggle
// ─────────────────────────────────────────────
powerBtn.addEventListener("click", async () => {
  const data = await chrome.storage.local.get("extensionEnabled");
  const newState = !data.extensionEnabled;
  await chrome.storage.local.set({ extensionEnabled: newState });
  updatePowerUI(newState);
});

// ─────────────────────────────────────────────
// Update popup UI based on power state
// ─────────────────────────────────────────────
function updatePowerUI(isOn) {
  if (isOn) {
    powerBtn.classList.add("on");
    powerBtn.classList.remove("off");
    controls.style.display = "block";
    offMessage.style.display = "none";
  } else {
    powerBtn.classList.add("off");
    powerBtn.classList.remove("on");
    controls.style.display = "none";
    offMessage.style.display = "block";
  }
}

// ─────────────────────────────────────────────
// Open Dashboard button
// ─────────────────────────────────────────────
dashBtn.addEventListener("click", () => {
  chrome.tabs.create({ url: "dashboard_build/index.html" });
});

// ─────────────────────────────────────────────
// Add current site to guarded list (with ExtPay verification)
// ─────────────────────────────────────────────
addBtn.addEventListener("click", async () => {
  addBtn.disabled = true;
  addBtn.textContent = "Adding...";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || !tab.url.startsWith("http")) {
      showToast("❌ Invalid page. Open a website first.");
      resetButton();
      return;
    }

    const hostname = new URL(tab.url).hostname.replace(/^www\./, "").toLowerCase();

    const data = await chrome.storage.local.get(["guardedSites", "isPremium", "hasGracePlan"]);
    const guardedSites = data.guardedSites || [];

    // 🔹 Check ExtPay status live (fallback to stored isPremium)
    let proStatus = data.isPremium;
    try {
      if (typeof ExtPay === "function") {
        const extpay = ExtPay("bibleverse-gate");
        const user = await extpay.getUser();
        if (user?.paid) proStatus = true;
      } else {
        console.warn("⚠️ ExtPay not available in popup");
      }
    } catch (err) {
      console.warn("⚠️ ExtPay check failed in popup:", err);
    }

    const freeLimit = 2;
    const graceLimit = Infinity;
    const premiumLimit = Infinity;
    const siteLimit = proStatus ? premiumLimit : data.hasGracePlan ? graceLimit : freeLimit;

    // Already added
    if (guardedSites.includes(hostname)) {
      showToast(`${hostname} is already guarded.`);
      resetButton();
      return;
    }

    // Free plan limit reached
    if (guardedSites.length >= siteLimit) {
      showToast("Free Plan: 2 sites max. Upgrade to Pro for unlimited ✨");
      resetButton();
      return;
    }

    // Add new site
    guardedSites.push(hostname);
    await chrome.storage.local.set({ guardedSites });
    showToast(`${hostname} added to guarded sites ✅`);
  } catch (err) {
    console.error("❌ Error adding site:", err);
    showToast("⚠️ Something went wrong.");
  } finally {
    resetButton();
  }
});

function resetButton() {
  addBtn.disabled = false;
  addBtn.textContent = "Add Current Site";
}

// ─────────────────────────────────────────────
// Toast (matches blue glow popup style)
// ─────────────────────────────────────────────
function showToast(message) {
  const oldToast = document.getElementById("toast");
  if (!oldToast) return;

  oldToast.textContent = message;
  oldToast.classList.add("show");

  setTimeout(() => {
    oldToast.classList.remove("show");
  }, 2500);
}
