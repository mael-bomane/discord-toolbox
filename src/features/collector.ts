import { CFG, getScrollDelay } from "../config.js";
import { SEL } from "../selectors.js";
import { collector } from "../state.js";
import { findScroller, scrollAndWaitForLoad } from "../util/scroll.js";
import { sleep } from "../util/sleep.js";
import type { MediaEntry, StatusCallback } from "../types.js";

// ─────────────────────────────────────────────────────────────────────────
// URL helpers
// ─────────────────────────────────────────────────────────────────────────

function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return u.origin + u.pathname;
  } catch {
    return raw.split("?")[0]!.split("#")[0]!;
  }
}

const NOISE_PATHS = [
  "/emojis/",
  "/avatars/",
  "/icons/",
  "/banners/",
  "/splashes/",
  "/role-icons/",
  "/stickers/",
  "/channel-icons/",
  "/embed/avatars/",
];

const ATTACH_MARKER = "media.discordapp.net/attachments/";
const ATTACH_EXT_RE = /\.(png|jpe?g|webp)(\?|$)/i;
const IMAGE_EXT_RE = ATTACH_EXT_RE;

function isNoise(url: string, el: Element | null): boolean {
  try {
    const path = new URL(url).pathname;
    if (NOISE_PATHS.some((p) => path.includes(p))) return true;
  } catch {
    /* ignore bad URLs */
  }

  if (!el) return false;

  // Discord marks emoji <img>s with role="img" + aria-label and class names
  // containing "emoji". Tiny rendered size is also a strong signal.
  if (
    el.closest('[class*="emoji"]') ||
    el.getAttribute("data-type") === "emoji" ||
    (el.getAttribute("aria-label") &&
      el.getAttribute("role") === "img" &&
      ((el as HTMLImageElement).naturalWidth <= 24 ||
        parseInt(el.getAttribute("width") ?? "0", 10) <= 24))
  ) {
    return true;
  }

  const w =
    (el as HTMLImageElement).naturalWidth ||
    parseInt(el.getAttribute("width") ?? "0", 10);
  const h =
    (el as HTMLImageElement).naturalHeight ||
    parseInt(el.getAttribute("height") ?? "0", 10);
  if (w > 0 && w <= 24 && h > 0 && h <= 24) return true;

  return false;
}

function isAttachmentUrl(url: string): boolean {
  return url.includes(ATTACH_MARKER) && ATTACH_EXT_RE.test(url);
}

// ─────────────────────────────────────────────────────────────────────────
// Author + media extraction
// ─────────────────────────────────────────────────────────────────────────

/**
 * Discord groups consecutive messages from the same author. Only the first
 * <li> in a group has identifying elements. Try data-user-id, then profile
 * anchor href, then avatar img src.
 */
function extractAuthorId(liEl: Element): string | null {
  const tagged = liEl.querySelector(SEL.dataUserId);
  if (tagged) return tagged.getAttribute("data-user-id");

  const anchor = liEl.querySelector<HTMLAnchorElement>('a[href*="/users/"]');
  if (anchor) {
    const m = anchor.href.match(/\/users\/(\d{10,20})/);
    if (m && m[1]) return m[1];
  }

  const avatar = liEl.querySelector<HTMLImageElement>(
    'img[src*="/avatars/"]',
  );
  if (avatar) {
    const m = (avatar.src || "").match(/\/avatars\/(\d{10,20})\//);
    if (m && m[1]) return m[1];
  }

  return null;
}

/**
 * Sources scanned in priority: <img src>, then <a href> (cdn + media), then
 * <video src>. img.src wins over wrapping <a> for the same attachment.
 * Returns Map<dedupKey, {type, rawUrl}> — rawUrl keeps query params for export.
 */
function extractMedia(liEl: Element): Map<string, MediaEntry> {
  const found = new Map<string, MediaEntry>();

  function add(rawUrl: string, el: Element | null): void {
    if (!isAttachmentUrl(rawUrl)) return;
    if (isNoise(rawUrl, el)) return;
    const key = normalizeUrl(rawUrl);
    if (!found.has(key)) {
      found.set(key, {
        type: IMAGE_EXT_RE.test(key) ? "image" : "file",
        rawUrl,
      });
    }
  }

  liEl.querySelectorAll<HTMLImageElement>(SEL.anyImg).forEach((img) => {
    if (!img.src || img.src.startsWith("data:")) return;
    add(img.src, img);
  });

  liEl
    .querySelectorAll<HTMLAnchorElement>(SEL.linkCdn)
    .forEach((a) => add(a.href, null));
  liEl
    .querySelectorAll<HTMLAnchorElement>(SEL.linkMedia)
    .forEach((a) => add(a.href, null));

  liEl.querySelectorAll<HTMLMediaElement>(SEL.anyVideo).forEach((el) => {
    const src = el.src || el.getAttribute("src");
    if (src) add(src, null);
  });

  return found;
}

/**
 * Carry currentAuthorId forward across continuation messages (no per-li
 * author elements). Stores per-message URL groups for export.
 *
 * Returns the number of *new* media URLs collected this pass.
 */
function processVisibleMessages(
  targetUserId: string,
  onProgress: () => void,
): number {
  const ol = document.querySelector(SEL.messagesOL);
  if (!ol) return 0;

  let newFound = 0;
  let currentAuthorId: string | null = null;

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

// ─────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────

export async function runCollectorLoop(
  targetUserId: string,
  maxScrolls: number,
  onStatus: StatusCallback,
  onProgress: () => void,
): Promise<void> {
  const scroller = findScroller();
  if (!scroller) {
    onStatus("⚠ Could not find the message scroller. Is a channel open?");
    return;
  }

  let noNewConsecutive = 0;
  let scrollsDone = 0;

  onStatus("Scanning visible messages…");
  processVisibleMessages(targetUserId, onProgress);
  onProgress();

  while (!collector.shouldStop && scrollsDone < maxScrolls) {
    onStatus(`Scrolling up… (${scrollsDone + 1} / ${maxScrolls})`);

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

/**
 * Trigger a browser download of all collected URLs. Format: one block per
 * message (URLs joined by \n), blocks separated by a blank line.
 */
export function exportToTxt(userId: string, channelId: string): void {
  if (collector.urlsByMessage.size === 0) {
    alert("No media URLs were collected.");
    return;
  }

  const timestamp = new Date()
    .toISOString()
    .replace(/[:T]/g, "-")
    .replace(/\.\d{3}Z$/, "");

  const filename = `discord_attachments_${userId}_${channelId}_${timestamp}.txt`;

  const blocks: string[] = [];
  collector.urlsByMessage.forEach((urls) => {
    if (urls.length > 0) blocks.push(urls.join("\n"));
  });
  const content = blocks.join("\n\n");

  const blob = new Blob([content], { type: "text/plain" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
