// ==UserScript==
// @name         Discord Toolbox
// @namespace    https://tampermonkey.net/
// @version      1.1.0
// @description  Web-Scraping Suite : Message Counting, Attachments Extractor, Social Graph
// @author       You
// @match        https://discord.com/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

"use strict";
(() => {
  // src/selectors.ts
  var SEL = {
    appMount: "#app-mount",
    messagesOL: 'ol[data-list-id="chat-messages"]',
    messageItem: 'li[id^="chat-messages-"]',
    dataUserId: "[data-user-id]",
    linkCdn: 'a[href*="cdn.discordapp.com"]',
    linkMedia: 'a[href*="media.discordapp.net"]',
    anyImg: "img[src]",
    anyVideo: "video[src], video source[src]"
  };
  var PROFILER_SEL = {
    // Phase A — system-message detection
    systemMessageInner: '[class*="systemMessage" i]',
    systemMessageInnerAlt: '[class*="SystemMessage"]',
    messageHeader: "h3",
    messageContent: '[class*="messageContent"]',
    // Phase A / B — find user mention spans
    username: '[class*="username"]',
    // Phase B — popout & modal
    dialog: '[role="dialog"]',
    viewFullProfileBtn: '[aria-label="View Full Profile"]',
    profileModal: '[class*="user-profile-modal"]',
    // Phase B — profile field selectors
    displayName: '[class*="displayName__"]',
    handle: '[class*="userTagUsername__"]',
    memberSinceRow: '[class*="memberSince_"]',
    memberSinceWrapper: '[class*="memberSinceWrapper"]',
    roleName: '[class*="roleName_"]',
    connection: '[class*="connection__"]',
    platformIcon: '[class*="platformIcon__"]',
    accountNameText: '[class*="accountNameText__"]',
    accountName: '[class*="accountName__"]'
  };

  // src/config.ts
  var CFG = {
    /** Max ms to wait for Discord to inject new <li>s after a scroll-to-top. */
    mutationTimeout: 1400,
    /** Settle delay after a mutation fires before we scan the DOM. */
    mutationSettle: 180,
    /** Stop scrolling after this many consecutive scrolls produced no new msgs. */
    maxNoNew: 5
  };
  var SCROLL_DELAY_KEY = "dac-scroll-delay";
  var SCROLL_DELAY_DEFAULT = 500;
  var SCROLL_DELAY_MIN = 100;
  var SCROLL_DELAY_MAX = 2e3;
  var _scrollDelay = (() => {
    try {
      const saved = parseInt(localStorage.getItem(SCROLL_DELAY_KEY) ?? "", 10);
      return saved >= SCROLL_DELAY_MIN && saved <= SCROLL_DELAY_MAX ? saved : SCROLL_DELAY_DEFAULT;
    } catch {
      return SCROLL_DELAY_DEFAULT;
    }
  })();
  var getScrollDelay = () => _scrollDelay;
  var setScrollDelay = (ms) => {
    _scrollDelay = ms;
    try {
      localStorage.setItem(SCROLL_DELAY_KEY, String(ms));
    } catch {
    }
  };

  // src/state.ts
  var collector = {
    isRunning: false,
    shouldStop: false,
    collectedUrls: /* @__PURE__ */ new Set(),
    urlsByMessage: /* @__PURE__ */ new Map(),
    processedMsgIds: /* @__PURE__ */ new Set(),
    messagesScanned: 0,
    filesFound: 0,
    imagesFound: 0
  };
  function resetCollector() {
    collector.shouldStop = false;
    collector.collectedUrls.clear();
    collector.urlsByMessage.clear();
    collector.processedMsgIds.clear();
    collector.messagesScanned = 0;
    collector.filesFound = 0;
    collector.imagesFound = 0;
  }
  var counter = {
    shouldStop: false,
    countedMsgIds: /* @__PURE__ */ new Set(),
    messagesIn24h: 0
  };
  function resetCounter() {
    counter.shouldStop = false;
    counter.countedMsgIds.clear();
    counter.messagesIn24h = 0;
  }
  var profiler = {
    isRunningA: false,
    shouldStopA: false,
    users: /* @__PURE__ */ new Map(),
    processedSysMsgIds: /* @__PURE__ */ new Set(),
    isRunningB: false,
    shouldStopB: false,
    profiles: /* @__PURE__ */ new Map()
  };
  function resetPhaseA() {
    profiler.shouldStopA = false;
    profiler.users.clear();
    profiler.processedSysMsgIds.clear();
    profiler.profiles.clear();
  }
  function resetPhaseB() {
    profiler.shouldStopB = false;
    profiler.profiles.clear();
  }

  // src/util/scroll.ts
  function getCurrentChannelId() {
    const m = window.location.pathname.match(/\/channels\/\d+\/(\d+)/);
    return m?.[1] ?? "";
  }
  function getCurrentGuildId() {
    const m = window.location.pathname.match(/\/channels\/(\d+)\/\d+/);
    return m?.[1] ?? "";
  }
  function findScroller() {
    const ol = document.querySelector(SEL.messagesOL);
    if (!ol) return null;
    let el = ol.parentElement;
    while (el && el !== document.body) {
      if (el instanceof HTMLElement) {
        const style = getComputedStyle(el);
        const overflowY = style.overflowY;
        const canScroll = overflowY === "scroll" || overflowY === "auto";
        if (canScroll && el.scrollHeight > el.clientHeight) return el;
      }
      el = el.parentElement;
    }
    return null;
  }
  function scrollAndWaitForLoad(scroller) {
    return new Promise((resolve) => {
      const ol = document.querySelector(SEL.messagesOL);
      if (!ol) {
        resolve(0);
        return;
      }
      const before = ol.querySelectorAll(SEL.messageItem).length;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        obs.disconnect();
        clearTimeout(fallback);
        resolve(ol.querySelectorAll(SEL.messageItem).length - before);
      };
      const obs = new MutationObserver((mutations) => {
        if (mutations.some((m) => m.addedNodes.length > 0))
          setTimeout(finish, CFG.mutationSettle);
      });
      obs.observe(ol, { childList: true });
      const fallback = setTimeout(finish, CFG.mutationTimeout);
      scroller.scrollTop = 0;
    });
  }

  // src/util/sleep.ts
  var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // src/features/collector.ts
  function normalizeUrl(raw) {
    try {
      const u = new URL(raw);
      return u.origin + u.pathname;
    } catch {
      return raw.split("?")[0].split("#")[0];
    }
  }
  var NOISE_PATHS = [
    "/emojis/",
    "/avatars/",
    "/icons/",
    "/banners/",
    "/splashes/",
    "/role-icons/",
    "/stickers/",
    "/channel-icons/",
    "/embed/avatars/"
  ];
  var ATTACH_MARKER = "media.discordapp.net/attachments/";
  var ATTACH_EXT_RE = /\.(png|jpe?g|webp)(\?|$)/i;
  var IMAGE_EXT_RE = ATTACH_EXT_RE;
  function isNoise(url, el) {
    try {
      const path = new URL(url).pathname;
      if (NOISE_PATHS.some((p) => path.includes(p))) return true;
    } catch {
    }
    if (!el) return false;
    if (el.closest('[class*="emoji"]') || el.getAttribute("data-type") === "emoji" || el.getAttribute("aria-label") && el.getAttribute("role") === "img" && (el.naturalWidth <= 24 || parseInt(el.getAttribute("width") ?? "0", 10) <= 24)) {
      return true;
    }
    const w = el.naturalWidth || parseInt(el.getAttribute("width") ?? "0", 10);
    const h = el.naturalHeight || parseInt(el.getAttribute("height") ?? "0", 10);
    if (w > 0 && w <= 24 && h > 0 && h <= 24) return true;
    return false;
  }
  function isAttachmentUrl(url) {
    return url.includes(ATTACH_MARKER) && ATTACH_EXT_RE.test(url);
  }
  function extractAuthorId(liEl) {
    const tagged = liEl.querySelector(SEL.dataUserId);
    if (tagged) return tagged.getAttribute("data-user-id");
    const anchor = liEl.querySelector('a[href*="/users/"]');
    if (anchor) {
      const m = anchor.href.match(/\/users\/(\d{10,20})/);
      if (m && m[1]) return m[1];
    }
    const avatar = liEl.querySelector(
      'img[src*="/avatars/"]'
    );
    if (avatar) {
      const m = (avatar.src || "").match(/\/avatars\/(\d{10,20})\//);
      if (m && m[1]) return m[1];
    }
    return null;
  }
  function extractMedia(liEl) {
    const found = /* @__PURE__ */ new Map();
    function add(rawUrl, el) {
      if (!isAttachmentUrl(rawUrl)) return;
      if (isNoise(rawUrl, el)) return;
      const key = normalizeUrl(rawUrl);
      if (!found.has(key)) {
        found.set(key, {
          type: IMAGE_EXT_RE.test(key) ? "image" : "file",
          rawUrl
        });
      }
    }
    liEl.querySelectorAll(SEL.anyImg).forEach((img) => {
      if (!img.src || img.src.startsWith("data:")) return;
      add(img.src, img);
    });
    liEl.querySelectorAll(SEL.linkCdn).forEach((a) => add(a.href, null));
    liEl.querySelectorAll(SEL.linkMedia).forEach((a) => add(a.href, null));
    liEl.querySelectorAll(SEL.anyVideo).forEach((el) => {
      const src = el.src || el.getAttribute("src");
      if (src) add(src, null);
    });
    return found;
  }
  function processVisibleMessages(targetUserId, onProgress) {
    const ol = document.querySelector(SEL.messagesOL);
    if (!ol) return 0;
    let newFound = 0;
    let currentAuthorId = null;
    ol.querySelectorAll(SEL.messageItem).forEach((li) => {
      const msgId = li.id;
      const foundId = extractAuthorId(li);
      if (foundId) currentAuthorId = foundId;
      if (!collector.processedMsgIds.has(msgId)) {
        collector.processedMsgIds.add(msgId);
        collector.messagesScanned++;
      }
      if (!currentAuthorId) return;
      if (currentAuthorId !== targetUserId) return;
      extractMedia(li).forEach(({ type, rawUrl }, key) => {
        if (collector.collectedUrls.has(key)) return;
        collector.collectedUrls.add(key);
        if (type === "image") collector.imagesFound++;
        else collector.filesFound++;
        newFound++;
        let group = collector.urlsByMessage.get(msgId);
        if (!group) {
          group = [];
          collector.urlsByMessage.set(msgId, group);
        }
        group.push(rawUrl);
      });
    });
    if (newFound > 0) onProgress();
    return newFound;
  }
  async function runCollectorLoop(targetUserId, maxScrolls, onStatus, onProgress) {
    const scroller = findScroller();
    if (!scroller) {
      onStatus("\u26A0 Could not find the message scroller. Is a channel open?");
      return;
    }
    let noNewConsecutive = 0;
    let scrollsDone = 0;
    onStatus("Scanning visible messages\u2026");
    processVisibleMessages(targetUserId, onProgress);
    onProgress();
    while (!collector.shouldStop && scrollsDone < maxScrolls) {
      onStatus(`Scrolling up\u2026 (${scrollsDone + 1} / ${maxScrolls})`);
      const prevProcessed = collector.processedMsgIds.size;
      await scrollAndWaitForLoad(scroller);
      processVisibleMessages(targetUserId, onProgress);
      onProgress();
      const newMsgs = collector.processedMsgIds.size - prevProcessed;
      if (newMsgs === 0) {
        noNewConsecutive++;
        if (noNewConsecutive >= CFG.maxNoNew) {
          onStatus("Reached the top of the channel history.");
          break;
        }
      } else {
        noNewConsecutive = 0;
      }
      scrollsDone++;
      await sleep(getScrollDelay());
    }
  }
  function exportToTxt(userId, channelId) {
    if (collector.urlsByMessage.size === 0) {
      alert("No media URLs were collected.");
      return;
    }
    const timestamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:T]/g, "-").replace(/\.\d{3}Z$/, "");
    const filename = `discord_attachments_${userId}_${channelId}_${timestamp}.txt`;
    const blocks = [];
    collector.urlsByMessage.forEach((urls) => {
      if (urls.length > 0) blocks.push(urls.join("\n"));
    });
    const content = blocks.join("\n\n");
    const blob = new Blob([content], { type: "text/plain" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2e3);
  }

  // src/ui/bindings/collector.ts
  function $(id) {
    const el = document.getElementById(id);
    if (!el) throw new Error(`#${id} not in panel HTML`);
    return el;
  }
  function setStatus(msg) {
    $("stb-collector-status").textContent = msg;
  }
  function refreshCounter() {
    $("stb-collector-counter").innerHTML = `Messages scanned: <b>${collector.messagesScanned}</b>&nbsp;&nbsp;Images: <b>${collector.imagesFound}</b>&nbsp;&nbsp;Files: <b>${collector.filesFound}</b>`;
  }
  function bindCollector() {
    const startBtn = $("stb-collector-start");
    const stopBtn = $("stb-collector-stop");
    const exportBtn = $("stb-collector-export");
    startBtn.addEventListener("click", async () => {
      const userId = $("stb-userid").value.trim();
      const channelId = $("stb-channel").value.trim();
      const maxScrolls = Math.max(
        1,
        parseInt($("stb-collector-maxscroll").value, 10) || 300
      );
      if (!userId) {
        alert("Please enter a User ID.");
        return;
      }
      if (!/^\d{10,20}$/.test(userId)) {
        alert("User ID must be a numeric Discord snowflake (10\u201320 digits).");
        return;
      }
      if (!channelId) {
        alert("Please enter a channel ID.");
        return;
      }
      collector.isRunning = true;
      resetCollector();
      refreshCounter();
      startBtn.style.display = "none";
      stopBtn.style.display = "inline-block";
      exportBtn.style.display = "none";
      setStatus("Starting\u2026");
      try {
        await runCollectorLoop(userId, maxScrolls, setStatus, refreshCounter);
        if (collector.shouldStop) {
          setStatus(
            `Stopped. ${collector.imagesFound} image(s), ${collector.filesFound} file(s).`
          );
        } else {
          setStatus(
            `Done! ${collector.imagesFound} image(s), ${collector.filesFound} file(s).`
          );
        }
      } catch (err) {
        setStatus("Error: " + (err instanceof Error ? err.message : String(err)));
        console.error("[STB:collector]", err);
      }
      collector.isRunning = false;
      startBtn.style.display = "inline-block";
      stopBtn.style.display = "none";
      if (collector.urlsByMessage.size > 0)
        exportBtn.style.display = "inline-block";
    });
    stopBtn.addEventListener("click", () => {
      collector.shouldStop = true;
      setStatus("Stopping after current scroll\u2026");
    });
    exportBtn.addEventListener("click", () => {
      const userId = $("stb-userid").value.trim();
      const channelId = $("stb-channel").value.trim();
      exportToTxt(userId, channelId);
    });
  }

  // src/features/counter.ts
  var DISCORD_EPOCH = 1420070400000n;
  function snowflakeToTimestamp(snowflake) {
    try {
      return Number((BigInt(snowflake) >> 22n) + DISCORD_EPOCH);
    } catch {
      return 0;
    }
  }
  function getMessageSnowflake(liEl) {
    const m = liEl.id.match(/chat-messages-\d+-(\d+)/);
    return m?.[1] ?? null;
  }
  function processMessagesForCount(cutoffTs) {
    const ol = document.querySelector(SEL.messagesOL);
    if (!ol) return false;
    let reachedCutoff = false;
    ol.querySelectorAll(SEL.messageItem).forEach((li) => {
      const snowflake = getMessageSnowflake(li);
      if (!snowflake) return;
      const ts = snowflakeToTimestamp(snowflake);
      if (ts < cutoffTs) {
        reachedCutoff = true;
        return;
      }
      if (!counter.countedMsgIds.has(li.id)) {
        counter.countedMsgIds.add(li.id);
        counter.messagesIn24h++;
      }
    });
    return reachedCutoff;
  }
  async function runCountLoop(maxScrolls, onStatus, onProgress) {
    const scroller = findScroller();
    if (!scroller) {
      onStatus("\u26A0 Could not find the message scroller. Is a channel open?");
      return;
    }
    const cutoffTs = Date.now() - 24 * 60 * 60 * 1e3;
    let scrollsDone = 0;
    let noNewConsecutive = 0;
    onStatus("Scanning visible messages\u2026");
    if (processMessagesForCount(cutoffTs)) {
      onProgress();
      onStatus(`Done! ${counter.messagesIn24h} message(s) in the last 24 h.`);
      return;
    }
    onProgress();
    while (!counter.shouldStop && scrollsDone < maxScrolls) {
      onStatus(
        `Scrolling up\u2026 (${scrollsDone + 1} / ${maxScrolls}) \u2014 ${counter.messagesIn24h} so far`
      );
      const prevCounted = counter.countedMsgIds.size;
      await scrollAndWaitForLoad(scroller);
      if (processMessagesForCount(cutoffTs)) {
        onProgress();
        onStatus(`Done! ${counter.messagesIn24h} message(s) in the last 24 h.`);
        break;
      }
      onProgress();
      const newMsgs = counter.countedMsgIds.size - prevCounted;
      if (newMsgs === 0) {
        noNewConsecutive++;
        if (noNewConsecutive >= CFG.maxNoNew) {
          onStatus(
            `Reached the top of history. ${counter.messagesIn24h} message(s) in the last 24 h.`
          );
          break;
        }
      } else {
        noNewConsecutive = 0;
      }
      scrollsDone++;
      await sleep(getScrollDelay());
    }
  }

  // src/ui/bindings/counter.ts
  function $2(id) {
    const el = document.getElementById(id);
    if (!el) throw new Error(`#${id} not in panel HTML`);
    return el;
  }
  function setStatus2(msg) {
    $2("stb-count-status").textContent = msg;
  }
  function refreshDisplay() {
    $2("stb-count-result").innerHTML = `Messages in last 24 h: <b>${counter.messagesIn24h}</b>`;
  }
  function bindCounter() {
    const countBtn = $2("stb-count");
    const stopBtn = $2("stb-count-stop");
    countBtn.addEventListener("click", async () => {
      const maxScrolls = Math.max(
        1,
        parseInt($2("stb-count-maxscroll").value, 10) || 300
      );
      resetCounter();
      refreshDisplay();
      countBtn.style.display = "none";
      stopBtn.style.display = "inline-block";
      setStatus2("Counting messages in last 24 h\u2026");
      try {
        await runCountLoop(maxScrolls, setStatus2, refreshDisplay);
        if (counter.shouldStop)
          setStatus2(`Stopped. ${counter.messagesIn24h} message(s) counted.`);
      } catch (err) {
        setStatus2("Error: " + (err instanceof Error ? err.message : String(err)));
        console.error("[STB:counter]", err);
      }
      countBtn.style.display = "inline-block";
      stopBtn.style.display = "none";
    });
    stopBtn.addEventListener("click", () => {
      counter.shouldStop = true;
      setStatus2("Stopping after current scroll\u2026");
    });
  }

  // src/features/profiler/export.ts
  function exportProfilerJson(phase) {
    const channelId = getCurrentChannelId() || "unknown";
    const ts = (/* @__PURE__ */ new Date()).toISOString().replace(/[:T]/g, "-").replace(/\.\d{3}Z$/, "");
    const payload = phase === "A" ? Array.from(profiler.users.values()) : Array.from(profiler.profiles.values());
    const filename = `discord_profiles_phase${phase}_${channelId}_${ts}.json`;
    if (payload.length === 0) {
      alert(`Phase ${phase} has no data to export.`);
      return;
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json"
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2e3);
  }

  // src/util/fiber.ts
  function getFiber(el) {
    const host = el;
    const key = Object.keys(host).find(
      (k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$")
    );
    if (!key) return null;
    const fiber = host[key];
    if (!fiber || typeof fiber !== "object") return null;
    return fiber;
  }
  function userFromFiber(el) {
    if (!el) return null;
    let fiber = getFiber(el);
    let depth = 0;
    while (fiber && depth < 30) {
      const props = fiber.memoizedProps;
      if (props && typeof props === "object" && "user" in props && props.user && typeof props.user === "object" && "id" in props.user && props.user.id != null) {
        const user = props.user;
        return {
          userId: String(user.id),
          username: typeof user.username === "string" && user.username ? user.username : null
        };
      }
      fiber = fiber.return;
      depth++;
    }
    return null;
  }
  var _historyCache = null;
  function getDiscordHistory() {
    if (_historyCache) return _historyCache;
    const appMount = document.getElementById("app-mount");
    if (!appMount) return null;
    const root = getFiber(appMount);
    if (!root) {
      const host = appMount;
      const containerKey = Object.keys(host).find(
        (k) => k.startsWith("__reactContainer$")
      );
      if (!containerKey) return null;
      const containerFiber = host[containerKey];
      if (!containerFiber) return null;
      return walkFiberForHistory(containerFiber);
    }
    return walkFiberForHistory(root);
  }
  function walkFiberForHistory(start) {
    const seen = /* @__PURE__ */ new Set();
    const stack = [start];
    let visited = 0;
    while (stack.length && visited < 1500) {
      const node = stack.pop();
      if (!node || seen.has(node)) continue;
      seen.add(node);
      visited++;
      const props = node.memoizedProps;
      if (props && typeof props === "object" && "history" in props && props.history && typeof props.history === "object" && "push" in props.history && typeof props.history.push === "function") {
        _historyCache = props.history;
        return _historyCache;
      }
      if (node.child) stack.push(node.child);
      if (node.sibling) stack.push(node.sibling);
    }
    return null;
  }
  function clearHistoryCache() {
    _historyCache = null;
  }

  // src/features/profiler/phaseA.ts
  function isSystemMessage(li) {
    if (li.querySelector(PROFILER_SEL.systemMessageInner)) return true;
    if (li.querySelector(PROFILER_SEL.systemMessageInnerAlt)) return true;
    const hasHeader = !!li.querySelector(PROFILER_SEL.messageHeader);
    const hasContent = !!li.querySelector(PROFILER_SEL.messageContent);
    if (!hasHeader && !hasContent) return true;
    return false;
  }
  function extractMentionedUser(li) {
    const usernameEl = li.querySelector(PROFILER_SEL.username);
    if (usernameEl) {
      const fiberHit = userFromFiber(usernameEl);
      if (fiberHit) {
        return {
          userId: fiberHit.userId,
          username: fiberHit.username || (usernameEl.textContent || "").trim() || null
        };
      }
    }
    const tagged = li.querySelector(SEL.dataUserId);
    if (tagged) {
      const id = tagged.getAttribute("data-user-id");
      if (id) {
        const nameEl = li.querySelector('strong[class*="username"]') || li.querySelector(PROFILER_SEL.username) || tagged;
        return {
          userId: id,
          username: (nameEl.textContent || "").trim() || null
        };
      }
    }
    const anchor = li.querySelector('a[href*="/users/"]');
    if (anchor) {
      const m = anchor.href.match(/\/users\/(\d{10,20})/);
      if (m && m[1]) {
        return {
          userId: m[1],
          username: (anchor.textContent || "").trim() || null
        };
      }
    }
    const avatar = li.querySelector('img[src*="/avatars/"]');
    if (avatar) {
      const m = (avatar.src || "").match(/\/avatars\/(\d{10,20})\//);
      if (m && m[1]) {
        const nameEl = li.querySelector('strong, [class*="username"]');
        return {
          userId: m[1],
          username: (nameEl?.textContent || "").trim() || null
        };
      }
    }
    return null;
  }
  function getMessageSnowflakeFromLi(liEl) {
    const m = liEl.id.match(/chat-messages-\d+-(\d+)/);
    return m?.[1] ?? null;
  }
  function processSystemMessages(channelId, guildId) {
    const ol = document.querySelector(SEL.messagesOL);
    if (!ol) return 0;
    let newFound = 0;
    ol.querySelectorAll(SEL.messageItem).forEach((li) => {
      if (profiler.processedSysMsgIds.has(li.id)) return;
      profiler.processedSysMsgIds.add(li.id);
      if (!isSystemMessage(li)) return;
      const mention = extractMentionedUser(li);
      if (!mention || !mention.userId) return;
      if (profiler.users.has(mention.userId)) return;
      const messageId = getMessageSnowflakeFromLi(li);
      profiler.users.set(mention.userId, {
        userId: mention.userId,
        username: mention.username,
        msgId: li.id,
        messageId,
        channelId,
        guildId,
        messageLink: guildId && channelId && messageId ? `https://discord.com/channels/${guildId}/${channelId}/${messageId}` : null
      });
      newFound++;
    });
    return newFound;
  }
  async function runProfilerPhaseA(maxScrolls, onStatus, onProgress) {
    const scroller = findScroller();
    if (!scroller) {
      onStatus("\u26A0 Could not find the message scroller. Is a channel open?");
      return;
    }
    const channelId = getCurrentChannelId();
    const guildId = getCurrentGuildId();
    let noNewConsecutive = 0;
    let scrollsDone = 0;
    const ol = document.querySelector(SEL.messagesOL);
    if (ol) {
      const samples = Array.from(ol.querySelectorAll(SEL.messageItem)).slice(
        0,
        3
      );
      console.log(
        "[STB:profiler] Phase A starting \u2014 sampling first",
        samples.length,
        "<li> elements for diagnostics:"
      );
      samples.forEach((li, i) => {
        console.log(`[STB:profiler] <li> #${i}`, {
          id: li.id,
          isSystem: isSystemMessage(li),
          mention: extractMentionedUser(li),
          html: li.outerHTML.slice(0, 1500)
        });
      });
    }
    onStatus("Scanning visible system messages\u2026");
    processSystemMessages(channelId, guildId);
    onProgress();
    while (!profiler.shouldStopA && scrollsDone < maxScrolls) {
      onStatus(
        `Phase A \u2014 scrolling\u2026 (${scrollsDone + 1} / ${maxScrolls}) \u2014 ${profiler.users.size} users`
      );
      const prevProcessed = profiler.processedSysMsgIds.size;
      await scrollAndWaitForLoad(scroller);
      processSystemMessages(channelId, guildId);
      onProgress();
      const newMsgs = profiler.processedSysMsgIds.size - prevProcessed;
      if (newMsgs === 0) {
        noNewConsecutive++;
        if (noNewConsecutive >= CFG.maxNoNew) {
          onStatus(
            `Reached top of history. ${profiler.users.size} unique user(s) collected.`
          );
          break;
        }
      } else {
        noNewConsecutive = 0;
      }
      scrollsDone++;
      await sleep(getScrollDelay());
    }
  }

  // src/util/dom.ts
  function waitForElement(selector, timeout = 2e3, root = document) {
    return new Promise((resolve) => {
      const existing = root.querySelector(selector);
      if (existing) {
        resolve(existing);
        return;
      }
      let done = false;
      const obs = new MutationObserver(() => {
        const el = root.querySelector(selector);
        if (el && !done) {
          done = true;
          obs.disconnect();
          clearTimeout(t);
          resolve(el);
        }
      });
      obs.observe(root === document ? document.body : root, {
        childList: true,
        subtree: true
      });
      const t = setTimeout(() => {
        if (done) return;
        done = true;
        obs.disconnect();
        resolve(null);
      }, timeout);
    });
  }
  function pressEscape() {
    const ev = new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      keyCode: 27,
      which: 27,
      bubbles: true,
      cancelable: true
    });
    document.activeElement?.dispatchEvent(ev);
    document.body.dispatchEvent(ev);
  }
  async function closeAllDialogs() {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (!document.querySelector('[role="dialog"]')) return true;
      pressEscape();
      await sleep(200);
    }
    return !document.querySelector('[role="dialog"]');
  }

  // src/features/profiler/navigate.ts
  function jumpToMessageLink(messageLink) {
    let path;
    try {
      path = new URL(messageLink).pathname;
    } catch {
      path = messageLink;
    }
    const history = getDiscordHistory();
    if (history) {
      try {
        history.push(path);
        return;
      } catch (e) {
        console.warn(
          "[STB:profiler] history.push failed, falling back to anchor click",
          e
        );
        clearHistoryCache();
      }
    }
    const a = document.createElement("a");
    a.href = messageLink;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // src/features/profiler/scrape.ts
  function extractProfileData(modal) {
    const data = {
      displayName: null,
      handle: null,
      memberSinceDiscord: null,
      memberSinceServer: null,
      roles: [],
      connections: [],
      raw: { headings: [] }
    };
    const dn = Array.from(
      modal.querySelectorAll(PROFILER_SEL.displayName)
    ).find((el) => !/Row|Trailing/.test(el.className));
    if (dn) data.displayName = dn.textContent?.trim() || null;
    const handle = modal.querySelector(PROFILER_SEL.handle);
    if (handle) data.handle = handle.textContent?.trim() || null;
    const msRows = modal.querySelectorAll(PROFILER_SEL.memberSinceRow);
    const row0 = msRows[0];
    if (row0) {
      data.memberSinceDiscord = (row0.textContent || "").replace(/^Discord/, "").trim() || null;
    }
    const row1 = msRows[1];
    if (row1) {
      data.memberSinceServer = (row1.textContent || "").trim() || null;
    }
    modal.querySelectorAll(PROFILER_SEL.roleName).forEach((r) => {
      const t = r.textContent?.trim();
      if (t) data.roles.push(t);
    });
    modal.querySelectorAll(PROFILER_SEL.connection).forEach((c) => {
      const platformEl = c.querySelector(PROFILER_SEL.platformIcon);
      let platform = platformEl?.getAttribute("alt") || platformEl?.getAttribute("aria-label") || null;
      if (platform) platform = platform.replace(/\s*Logo\s*$/i, "").trim();
      const handleEl = c.querySelector(PROFILER_SEL.accountNameText) || c.querySelector(PROFILER_SEL.accountName);
      const handleText = handleEl?.textContent?.trim() || null;
      const url = c.querySelector("a[href]")?.href || null;
      if (handleText || platform) {
        data.connections.push({ platform, handle: handleText, url });
      }
    });
    modal.querySelectorAll("h1, h2").forEach((h) => {
      const t = h.textContent?.trim();
      if (t) data.raw.headings.push(t);
    });
    return data;
  }
  function findMentionInDom(userId) {
    const candidates = document.querySelectorAll(PROFILER_SEL.username);
    for (const el of candidates) {
      const u = userFromFiber(el);
      if (u && u.userId === userId) return el;
    }
    return null;
  }
  async function ensureMentionInDom(user) {
    let mention = findMentionInDom(user.userId);
    if (mention) return mention;
    if (!user.messageLink) return null;
    jumpToMessageLink(user.messageLink);
    const targetLiId = user.msgId;
    const deadline = Date.now() + 4e3;
    while (Date.now() < deadline) {
      if (targetLiId && document.getElementById(targetLiId)) break;
      await sleep(120);
    }
    await sleep(300);
    return findMentionInDom(user.userId);
  }
  async function waitForProfileData(modal, timeout = 3e3) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const hasMs = !!modal.querySelector(PROFILER_SEL.memberSinceRow);
      const hasConn = !!modal.querySelector(PROFILER_SEL.connection);
      const hasRole = !!modal.querySelector(PROFILER_SEL.roleName);
      const hasName = !!modal.querySelector(PROFILER_SEL.displayName);
      if (hasMs || hasConn || hasRole) return true;
      if (hasName && Date.now() - t0 > 500) return true;
      await sleep(120);
    }
    return false;
  }
  async function scrapeOneProfile(user) {
    await closeAllDialogs();
    const mention = await ensureMentionInDom(user);
    if (!mention) return { error: "mention not findable after jump" };
    mention.click();
    const popout = await waitForElement(PROFILER_SEL.dialog, 2500);
    if (!popout) {
      await closeAllDialogs();
      return { error: "popout did not open" };
    }
    await sleep(250);
    const viewFullBtn = popout.querySelector(
      PROFILER_SEL.viewFullProfileBtn
    );
    if (!viewFullBtn) {
      await closeAllDialogs();
      return { error: "no 'View Full Profile' button in popout" };
    }
    viewFullBtn.click();
    const modal = await waitForElement(PROFILER_SEL.profileModal, 3e3);
    if (!modal) {
      pressEscape();
      await sleep(120);
      pressEscape();
      return { error: "full profile modal did not open" };
    }
    const ready = await waitForProfileData(modal, 3e3);
    const data = extractProfileData(modal);
    if (!ready) data._notReady = true;
    await closeAllDialogs();
    return data;
  }

  // src/features/profiler/phaseB.ts
  var BASE_DELAY_MS = 1200;
  var RL_PAUSE_MS = 3e4;
  var MAX_RETRIES_PER_USER = 1;
  var FAILURE_STREAK_THRESHOLD = 5;
  function looksFailed(data) {
    if (data.error || data._notReady) return true;
    return !data.displayName && !data.handle && !(data.roles && data.roles.length);
  }
  async function runProfilerPhaseB(onStatus, onProgress) {
    const users = Array.from(profiler.users.values());
    if (users.length === 0) {
      onStatus("\u26A0 Phase A produced 0 users. Run Phase A first.");
      return;
    }
    let i = 0;
    let consecutiveFailures = 0;
    for (const user of users) {
      if (profiler.shouldStopB) break;
      i++;
      onStatus(
        `Phase B \u2014 ${i}/${users.length}: ${user.username || user.userId}` + (consecutiveFailures > 0 ? ` (fails: ${consecutiveFailures})` : "")
      );
      if (consecutiveFailures >= FAILURE_STREAK_THRESHOLD) {
        onStatus(
          `Rate-limit suspected \u2014 pausing ${RL_PAUSE_MS / 1e3}s before user ${i}/${users.length}\u2026`
        );
        for (let s = 0; s < RL_PAUSE_MS / 500; s++) {
          if (profiler.shouldStopB) break;
          await sleep(500);
        }
        consecutiveFailures = 0;
      }
      let data = {};
      let attempt = 0;
      while (attempt <= MAX_RETRIES_PER_USER) {
        try {
          data = await scrapeOneProfile(user);
        } catch (err) {
          data = { error: err instanceof Error ? err.message : String(err) };
        }
        if (!looksFailed(data)) break;
        attempt++;
        if (attempt <= MAX_RETRIES_PER_USER) {
          const wait = 2e3 + 1e3 * attempt;
          onStatus(
            `Retrying ${user.username || user.userId} after ${wait}ms\u2026`
          );
          await sleep(wait);
        }
      }
      consecutiveFailures = looksFailed(data) ? consecutiveFailures + 1 : 0;
      if (data._notReady) delete data._notReady;
      profiler.profiles.set(user.userId, { ...user, ...data });
      onProgress();
      await sleep(Math.max(BASE_DELAY_MS, getScrollDelay()));
    }
  }

  // src/ui/bindings/profiler.ts
  function $3(id) {
    const el = document.getElementById(id);
    if (!el) throw new Error(`#${id} not in panel HTML`);
    return el;
  }
  function setStatus3(msg) {
    $3("stb-profiler-status").textContent = msg;
  }
  function refreshCounter2() {
    $3("stb-profiler-counter").innerHTML = `Users (A): <b>${profiler.users.size}</b>&nbsp;&nbsp;Profiles (B): <b>${profiler.profiles.size}</b>`;
  }
  function bindProfiler() {
    const startA = $3("stb-profiler-startA");
    const stopA = $3("stb-profiler-stopA");
    const exportA = $3("stb-profiler-exportA");
    const startB = $3("stb-profiler-startB");
    const stopB = $3("stb-profiler-stopB");
    const exportB = $3("stb-profiler-exportB");
    startA.addEventListener("click", async () => {
      const maxScrolls = Math.max(
        1,
        parseInt($3("stb-profiler-maxscroll").value, 10) || 300
      );
      profiler.isRunningA = true;
      resetPhaseA();
      refreshCounter2();
      startA.style.display = "none";
      stopA.style.display = "inline-block";
      exportA.style.display = "none";
      exportB.style.display = "none";
      setStatus3("Phase A starting\u2026");
      try {
        await runProfilerPhaseA(maxScrolls, setStatus3, refreshCounter2);
        setStatus3(
          profiler.shouldStopA ? `Phase A stopped. ${profiler.users.size} user(s).` : `Phase A done. ${profiler.users.size} user(s).`
        );
      } catch (err) {
        setStatus3("Error: " + (err instanceof Error ? err.message : String(err)));
        console.error("[STB:profiler:A]", err);
      }
      profiler.isRunningA = false;
      startA.style.display = "inline-block";
      stopA.style.display = "none";
      if (profiler.users.size > 0) exportA.style.display = "inline-block";
    });
    stopA.addEventListener("click", () => {
      profiler.shouldStopA = true;
      setStatus3("Stopping Phase A after current scroll\u2026");
    });
    exportA.addEventListener("click", () => exportProfilerJson("A"));
    startB.addEventListener("click", async () => {
      if (profiler.users.size === 0) {
        alert("Run Phase A first to harvest users.");
        return;
      }
      profiler.isRunningB = true;
      resetPhaseB();
      refreshCounter2();
      startB.style.display = "none";
      stopB.style.display = "inline-block";
      exportB.style.display = "none";
      setStatus3("Phase B starting\u2026");
      try {
        await runProfilerPhaseB(setStatus3, refreshCounter2);
        setStatus3(
          profiler.shouldStopB ? `Phase B stopped. ${profiler.profiles.size}/${profiler.users.size} scraped.` : `Phase B done. ${profiler.profiles.size}/${profiler.users.size} scraped.`
        );
      } catch (err) {
        setStatus3("Error: " + (err instanceof Error ? err.message : String(err)));
        console.error("[STB:profiler:B]", err);
      }
      profiler.isRunningB = false;
      startB.style.display = "inline-block";
      stopB.style.display = "none";
      if (profiler.profiles.size > 0) exportB.style.display = "inline-block";
    });
    stopB.addEventListener("click", () => {
      profiler.shouldStopB = true;
      setStatus3("Stopping Phase B after current profile\u2026");
    });
    exportB.addEventListener("click", () => exportProfilerJson("B"));
  }

  // src/ui/style.ts
  var STYLE = `
#stb-toggle {
  z-index: 9999;
  width: 18px; height: 18px;
  border: 1px solid color-mix(in oklab,hsl(233.333 calc(1*3.93%) 55.098%/1) 100%,#000 0%);
  background: #2B2D31; color: #fff; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 2px 8px rgba(0,0,0,.45);
  transition: background .15s;
  filter: grayscale(100%);
}
#stb-toggle:hover { background: #4752C4; filter: grayscale(0%) }
#stb-panel {
  position: fixed; top: 50px; right: 12px; z-index: 9998;
  width: 290px; background: #2B2D31; color: #DCDDDE;
  border: 1px solid #1E1F22; border-radius: 8px;
  padding: 16px; font-family: 'gg sans','Noto Sans',sans-serif;
  font-size: 14px; box-shadow: 0 4px 20px rgba(0,0,0,.55);
  display: none;
}
#stb-panel h3 {
  margin: 0 0 14px; font-size: 15px; color: #fff; font-weight: 700;
}
.stb-tabs {
  display: flex; gap: 4px; margin-bottom: 14px;
  border-bottom: 1px solid #1E1F22;
}
.stb-tab {
  flex: 1; background: transparent; border: none;
  color: #B5BAC1; padding: 8px 4px; cursor: pointer;
  font-size: 12px; font-weight: 600; text-transform: uppercase;
  letter-spacing: .04em;
  border-bottom: 2px solid transparent;
  transition: color .15s, border-color .15s;
}
.stb-tab:hover { color: #DCDDDE; }
.stb-tab.active { color: #fff; border-bottom-color: #5865F2; }
.stb-tab-pane { display: none; }
.stb-tab-pane.active { display: block; }
.stb-label {
  display: block; margin-bottom: 4px; font-size: 11px;
  color: #B5BAC1; font-weight: 700; text-transform: uppercase;
  letter-spacing: .04em;
}
.stb-input {
  width: 100%; box-sizing: border-box; background: #1E1F22;
  border: 1px solid #3F4147; border-radius: 4px;
  color: #DCDDDE; padding: 6px 8px; margin-bottom: 12px;
  font-size: 13px; outline: none; transition: border-color .15s;
}
.stb-input:focus { border-color: #5865F2; }
.stb-btn {
  border: none; border-radius: 4px; padding: 7px 14px;
  cursor: pointer; font-size: 13px; font-weight: 600;
  color: #fff; transition: filter .15s;
}
.stb-btn:hover { filter: brightness(1.12); }
.stb-btn:disabled { opacity: .4; cursor: not-allowed; filter: none; }
#stb-collector-start { background: #248046; }
#stb-collector-stop  { background: #DA373C; display: none; }
#stb-collector-export { background: #5865F2; display: none; }
#stb-count           { background: #4752C4; }
#stb-count-stop      { background: #DA373C; display: none; }
#stb-profiler-startA { background: #248046; }
#stb-profiler-stopA  { background: #DA373C; display: none; }
#stb-profiler-exportA { background: #5865F2; display: none; }
#stb-profiler-startB { background: #4752C4; }
#stb-profiler-stopB  { background: #DA373C; display: none; }
#stb-profiler-exportB { background: #5865F2; display: none; }
.stb-subhead {
  font-size: 11px; color: #B5BAC1; font-weight: 700;
  text-transform: uppercase; letter-spacing: .04em;
  margin: 12px 0 6px;
}
.stb-status {
  margin: 10px 0 4px; font-size: 12px; color: #B5BAC1;
  min-height: 16px; word-break: break-word;
}
#stb-collector-counter {
  font-size: 11px; color: #57F287; font-weight: 600; min-height: 14px;
}
#stb-count-result {
  font-size: 13px; color: #FAA61A; font-weight: 600; min-height: 16px;
}
#stb-profiler-counter {
  font-size: 11px; color: #57F287; font-weight: 600; min-height: 14px;
}
.stb-btn-row { display: flex; gap: 6px; flex-wrap: wrap; }
.stb-shared {
  margin-top: 14px; padding-top: 12px;
  border-top: 1px solid #1E1F22;
}
`;
  var PANEL_HTML = `
<h3>Discord Toolbox</h3>

<div class="stb-tabs">
  <button class="stb-tab active" data-tab="collector">Attachments</button>
  <button class="stb-tab" data-tab="counter">24h Count</button>
  <button class="stb-tab" data-tab="profiler">Profiler</button>
</div>

<!-- Attachment Collector pane -->
<div class="stb-tab-pane active" data-pane="collector">
  <label class="stb-label" for="stb-channel">Channel ID</label>
  <input  class="stb-input" id="stb-channel"  placeholder="Channel ID" />

  <label class="stb-label" for="stb-userid">User ID</label>
  <input  class="stb-input" id="stb-userid" placeholder="e.g. 123456789012345678" />

  <label class="stb-label" for="stb-collector-maxscroll">Max scroll attempts</label>
  <input  class="stb-input" id="stb-collector-maxscroll" type="number"
          min="1" max="2000" value="300" />

  <div class="stb-btn-row">
    <button class="stb-btn" id="stb-collector-start">\u25B6 Start</button>
    <button class="stb-btn" id="stb-collector-stop">\u25A0 Stop</button>
    <button class="stb-btn" id="stb-collector-export">\u2193 Export .txt</button>
  </div>

  <div class="stb-status" id="stb-collector-status">Ready.</div>
  <div id="stb-collector-counter"></div>
</div>

<!-- 24h Counter pane -->
<div class="stb-tab-pane" data-pane="counter">
  <label class="stb-label" for="stb-count-maxscroll">Max scroll attempts</label>
  <input class="stb-input" id="stb-count-maxscroll" type="number"
         min="1" max="2000" value="300" />

  <div class="stb-btn-row">
    <button class="stb-btn" id="stb-count">\u23F1 Count 24h</button>
    <button class="stb-btn" id="stb-count-stop">\u25A0 Stop</button>
  </div>

  <div class="stb-status" id="stb-count-status">Ready.</div>
  <div id="stb-count-result"></div>
</div>

<!-- Profiler pane -->
<div class="stb-tab-pane" data-pane="profiler">
  <div class="stb-subhead">Phase A \u2014 harvest users</div>
  <label class="stb-label" for="stb-profiler-maxscroll">Max scroll attempts</label>
  <input class="stb-input" id="stb-profiler-maxscroll" type="number"
         min="1" max="2000" value="300" />
  <div class="stb-btn-row">
    <button class="stb-btn" id="stb-profiler-startA">\u25B6 Run A</button>
    <button class="stb-btn" id="stb-profiler-stopA">\u25A0 Stop</button>
    <button class="stb-btn" id="stb-profiler-exportA">\u2193 Export A</button>
  </div>

  <div class="stb-subhead">Phase B \u2014 scrape profiles</div>
  <div class="stb-btn-row">
    <button class="stb-btn" id="stb-profiler-startB">\u25B6 Run B</button>
    <button class="stb-btn" id="stb-profiler-stopB">\u25A0 Stop</button>
    <button class="stb-btn" id="stb-profiler-exportB">\u2193 Export B</button>
  </div>

  <div class="stb-status" id="stb-profiler-status">Ready.</div>
  <div id="stb-profiler-counter"></div>
</div>

<!-- Shared scroll-speed slider (applies to both features) -->
<div class="stb-shared">
  <label class="stb-label" for="stb-speed">
    Scroll speed delay: <span id="stb-speed-val"></span>ms
  </label>
  <input class="stb-input" id="stb-speed" type="range"
         min="100" max="2000" step="50"
         style="padding:0; cursor:pointer; margin-bottom:0;" />
</div>
`;

  // src/ui/toolbar.ts
  function watchForInbox(toggleBtn) {
    const TOOLBAR_BTN_SEL = '[aria-label="Inbox"]:not([role="dialog"]):not([aria-modal])';
    setInterval(() => {
      const toolbarBtn = document.querySelector(TOOLBAR_BTN_SEL);
      if (!toolbarBtn) {
        if (toggleBtn.parentElement !== document.body) {
          document.body.appendChild(toggleBtn);
          toggleBtn.style.position = "fixed";
          toggleBtn.style.top = "8px";
          toggleBtn.style.left = "auto";
          toggleBtn.style.right = "56px";
        }
        return;
      }
      if (toolbarBtn.previousElementSibling !== toggleBtn) {
        toolbarBtn.parentElement?.insertBefore(toggleBtn, toolbarBtn);
        toggleBtn.style.position = "";
        toggleBtn.style.top = "";
        toggleBtn.style.left = "";
        toggleBtn.style.right = "";
      }
    }, 300);
  }

  // src/ui/panel.ts
  function $4(id) {
    const el = document.getElementById(id);
    if (!el) throw new Error(`#${id} not in panel HTML`);
    return el;
  }
  function bindTabs(panelEl) {
    panelEl.querySelectorAll(".stb-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        panelEl.querySelectorAll(".stb-tab").forEach((t) => t.classList.remove("active"));
        panelEl.querySelectorAll(".stb-tab-pane").forEach((p) => p.classList.remove("active"));
        tab.classList.add("active");
        const target = tab.dataset.tab;
        const pane = panelEl.querySelector(
          `.stb-tab-pane[data-pane="${target}"]`
        );
        if (pane) pane.classList.add("active");
      });
    });
  }
  function bindSpeedSlider() {
    const slider = $4("stb-speed");
    const valSpan = $4("stb-speed-val");
    slider.min = String(SCROLL_DELAY_MIN);
    slider.max = String(SCROLL_DELAY_MAX);
    slider.value = String(getScrollDelay());
    valSpan.textContent = String(getScrollDelay());
    slider.addEventListener("input", () => {
      const next = parseInt(slider.value, 10);
      setScrollDelay(next);
      valSpan.textContent = String(next);
    });
  }
  function createUI() {
    const styleEl = document.createElement("style");
    styleEl.textContent = STYLE;
    document.head.appendChild(styleEl);
    const toggleBtn = document.createElement("button");
    toggleBtn.id = "stb-toggle";
    toggleBtn.title = "Discord Toolbox";
    toggleBtn.innerHTML = "\u{1F977}";
    toggleBtn.style.cssText += "position:fixed; top:8px; right:56px; left:auto;";
    const panelEl = document.createElement("div");
    panelEl.id = "stb-panel";
    panelEl.innerHTML = PANEL_HTML;
    document.body.append(toggleBtn, panelEl);
    watchForInbox(toggleBtn);
    bindTabs(panelEl);
    bindSpeedSlider();
    bindCollector();
    bindCounter();
    bindProfiler();
    toggleBtn.addEventListener("click", () => {
      const isOpen = panelEl.style.display !== "none";
      panelEl.style.display = isOpen ? "none" : "block";
      if (!isOpen && !collector.isRunning) {
        const ch = $4("stb-channel");
        if (ch) ch.value = getCurrentChannelId();
      }
    });
  }

  // src/main.ts
  function init() {
    if (document.getElementById("stb-toggle")) return;
    if (!document.querySelector(SEL.appMount)) {
      setTimeout(init, 600);
      return;
    }
    createUI();
    const observer = new MutationObserver(() => {
      if (!document.getElementById("stb-toggle")) createUI();
    });
    observer.observe(document.body, { childList: true });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
