// background.js — monitors site visits and injects BibleVerse Gate overlay if needed

console.log("🔹 BibleVerse Gate background service worker loaded");

// ─────────────────────────────────────────────
// Initialize ExtensionPay (same as Focus Gate)
// ─────────────────────────────────────────────
let extpay = null;
try {
  importScripts("ExtPay.js");
  if (typeof ExtPay === "function") {
    extpay = ExtPay("bibleverse-gate"); // 👈 register your ExtensionPay ID
    extpay.startBackground();
    console.log("💳 ExtPay initialized successfully");
  } else {
    console.warn("⚠️ ExtPay.js loaded, but ExtPay() not defined");
  }
} catch (e) {
  console.warn("⚠️ ExtPay.js not found — skipping payments", e);
}

// ─────────────────────────────────────────────
// Track which sites have already been guarded
// ─────────────────────────────────────────────
const shownForTabs = new Map(); // { tabId → Set(hostnames) }
const completedTabs = new Set(); // Tabs where verse completed

// ─────────────────────────────────────────────
// Helper: Safely send message to content script
// ─────────────────────────────────────────────
async function sendMessageSafely(tabId, message) {
  try {
    await chrome.tabs.sendMessage(tabId, message);
    return true;
  } catch (err) {
    if (err.message && err.message.includes("Receiving end does not exist")) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ["content-blocker.js"],
        });
        await chrome.tabs.sendMessage(tabId, message);
        return true;
      } catch (injectErr) {
        console.warn("⚠️ Could not inject or message content script:", injectErr);
        return false;
      }
    } else {
      console.warn("⚠️ Unexpected sendMessage error:", err);
      return false;
    }
  }
}

// ─────────────────────────────────────────────
// Trigger overlay when visiting guarded sites
// ─────────────────────────────────────────────
chrome.webNavigation.onCommitted.addListener(async (details) => {
  try {
    if (details.frameId !== 0) return;
    const urlStr = details.url || "";
    if (!urlStr.startsWith("http")) return;

    const url = new URL(urlStr);
    const hostname = url.hostname.replace(/^www\./, "").toLowerCase();

    const {
      extensionEnabled = true,
      guardedSites = [],
      cooldownEnabled = false,
      cooldownDuration = 1800000, // 30 minutes default
      cooldownMap = {},
    } = await chrome.storage.local.get([
      "extensionEnabled",
      "guardedSites",
      "cooldownEnabled",
      "cooldownDuration",
      "cooldownMap",
    ]);

    if (!extensionEnabled) return;
    if (!guardedSites.includes(hostname)) return;

    // ✅ Check cooldown
    if (cooldownEnabled && cooldownMap[hostname] && Date.now() < cooldownMap[hostname]) {
      const minsLeft = Math.ceil((cooldownMap[hostname] - Date.now()) / 60000);
      console.log(`⏳ ${hostname} still cooling down (${minsLeft} min left)`);
      return;
    }

    // Skip if verse already completed in this tab
    if (completedTabs.has(details.tabId)) return;

    // Track shown hostnames per tab
    let shownSet = shownForTabs.get(details.tabId);
    if (!shownSet) {
      shownSet = new Set();
      shownForTabs.set(details.tabId, shownSet);
    }
    shownSet.add(hostname);

    // Check if overlay already active
    const [{ result: alreadyActive } = {}] = await chrome.scripting.executeScript({
      target: { tabId: details.tabId },
      func: () => !!window.hasRunBibleVerseGate,
    });
    if (alreadyActive) return;

    const sent = await sendMessageSafely(details.tabId, {
      type: "SHOW_OVERLAY",
      hostname,
    });

    if (sent) console.log(`✅ BibleVerse Gate triggered on: ${hostname}`);
  } catch (err) {
    console.error("❌ Error while triggering overlay:", err);
  }
});

// ─────────────────────────────────────────────
// Handle messages from content script
// ─────────────────────────────────────────────
chrome.runtime.onMessage.addListener(async (msg, sender) => {
  if (!sender.tab?.id) return;

  switch (msg.type) {
    case "VERSE_COMPLETED": {
      completedTabs.add(sender.tab.id);
      console.log(`📖 Verse completed in tab ${sender.tab.id}`);

      try {
        const tab = await chrome.tabs.get(sender.tab.id);
        const hostname = new URL(tab.url).hostname.replace(/^www\./, "").toLowerCase();
        const { cooldownEnabled, cooldownDuration, cooldownMap = {} } =
          await chrome.storage.local.get(["cooldownEnabled", "cooldownDuration", "cooldownMap"]);

        if (cooldownEnabled) {
          const expiry = Date.now() + (cooldownDuration || 1800000);
          cooldownMap[hostname] = expiry;
          await chrome.storage.local.set({ cooldownMap });
          console.log(`🕒 Cooldown started for ${hostname}`);
        }
      } catch (err) {
        console.warn("⚠️ Failed to apply cooldown:", err);
      }
      break;
    }

    case "CLOSE_TAB":
      console.log(`✖ Closing tab ${sender.tab.id}`);
      chrome.tabs.remove(sender.tab.id);
      break;
  }
});

// ─────────────────────────────────────────────
// Clean up when tabs close or replaced
// ─────────────────────────────────────────────
chrome.tabs.onRemoved.addListener((tabId) => {
  shownForTabs.delete(tabId);
  completedTabs.delete(tabId);
});
chrome.tabs.onReplaced.addListener((_addedTabId, removedTabId) => {
  shownForTabs.delete(removedTabId);
  completedTabs.delete(removedTabId);
});

// ─────────────────────────────────────────────
// Context Menu: "Guard this site"
// ─────────────────────────────────────────────
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "guardSite",
    title: "Guard this site with BibleVerse Gate",
    contexts: ["page"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "guardSite" || !tab.url || !tab.url.startsWith("http")) return;

  const hostname = new URL(tab.url).hostname.replace(/^www\./, "").toLowerCase();

  const { guardedSites = [], isPremium = false, hasGracePlan = false } =
    await chrome.storage.local.get(["guardedSites", "isPremium", "hasGracePlan"]);

  let proStatus = isPremium;
  try {
    if (extpay) {
      const user = await extpay.getUser();
      if (user?.paid) proStatus = true;
    }
  } catch (err) {
    console.warn("⚠️ Could not verify ExtensionPay user:", err);
  }

  const freeLimit = 2;
  const graceLimit = Infinity;
  const premiumLimit = Infinity;
  const siteLimit = proStatus ? premiumLimit : hasGracePlan ? graceLimit : freeLimit;

  if (guardedSites.length >= siteLimit && siteLimit !== Infinity) {
    if (chrome.notifications) {
      chrome.notifications.create({
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "BibleVerse Gate",
        message: "Free plan limit reached. Upgrade to add more sites ✨",
      });
    }
    return;
  }

  if (!guardedSites.includes(hostname)) {
    guardedSites.push(hostname);
    await chrome.storage.local.set({ guardedSites });
    console.log(`➕ Added to guarded sites: ${hostname}`);

    if (chrome.notifications) {
      chrome.notifications.create({
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "BibleVerse Gate",
        message: `${hostname} added to your guarded sites.`,
      });
    }
  } else {
    console.log(`⚠️ ${hostname} already exists in guarded sites.`);
    if (chrome.notifications) {
      chrome.notifications.create({
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: "BibleVerse Gate",
        message: `${hostname} is already guarded.`,
      });
    }
  }
});
