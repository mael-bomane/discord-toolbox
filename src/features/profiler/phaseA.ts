import { CFG, getScrollDelay } from "../../config.js";
import { PROFILER_SEL, SEL } from "../../selectors.js";
import { profiler } from "../../state.js";
import {
  findScroller,
  getCurrentChannelId,
  getCurrentGuildId,
  scrollAndWaitForLoad,
} from "../../util/scroll.js";
import { sleep } from "../../util/sleep.js";
import { userFromFiber } from "../../util/fiber.js";
import type { StatusCallback } from "../../types.js";

// ─────────────────────────────────────────────────────────────────────────
// System message detection
// ─────────────────────────────────────────────────────────────────────────

/**
 * Multiple ways to detect a system message — Discord rotates class names
 * across deploys. We accept any of:
 *   - element with class containing "systemMessage" / "SystemMessage"
 *   - no <h3> AND no [class*="messageContent"] — strong heuristic that this
 *     is a system message rather than a user-authored one
 */
export function isSystemMessage(li: Element): boolean {
  if (li.querySelector(PROFILER_SEL.systemMessageInner)) return true;
  if (li.querySelector(PROFILER_SEL.systemMessageInnerAlt)) return true;

  const hasHeader = !!li.querySelector(PROFILER_SEL.messageHeader);
  const hasContent = !!li.querySelector(PROFILER_SEL.messageContent);
  if (!hasHeader && !hasContent) return true;

  return false;
}

// ─────────────────────────────────────────────────────────────────────────
// Joiner ID extraction
// ─────────────────────────────────────────────────────────────────────────

/**
 * Try several strategies to pull a user ID out of a system-message <li>.
 * Order:
 *   1. React fiber on the .username span (modern Discord — primary path).
 *   2. data-user-id attribute (older Discord variants).
 *   3. /users/{id} anchor href.
 *   4. Avatar img src — cdn.discordapp.com/avatars/{id}/{hash}.
 */
export function extractMentionedUser(
  li: Element,
): { userId: string; username: string | null } | null {
  // 1. React fiber via username span — most reliable on current Discord.
  const usernameEl = li.querySelector(PROFILER_SEL.username);
  if (usernameEl) {
    const fiberHit = userFromFiber(usernameEl);
    if (fiberHit) {
      return {
        userId: fiberHit.userId,
        username:
          fiberHit.username ||
          (usernameEl.textContent || "").trim() ||
          null,
      };
    }
  }

  // 2. data-user-id attribute fallback.
  const tagged = li.querySelector(SEL.dataUserId);
  if (tagged) {
    const id = tagged.getAttribute("data-user-id");
    if (id) {
      const nameEl =
        li.querySelector('strong[class*="username"]') ||
        li.querySelector(PROFILER_SEL.username) ||
        tagged;
      return {
        userId: id,
        username: (nameEl.textContent || "").trim() || null,
      };
    }
  }

  // 3. Profile anchor href.
  const anchor = li.querySelector<HTMLAnchorElement>('a[href*="/users/"]');
  if (anchor) {
    const m = anchor.href.match(/\/users\/(\d{10,20})/);
    if (m && m[1]) {
      return {
        userId: m[1],
        username: (anchor.textContent || "").trim() || null,
      };
    }
  }

  // 4. Avatar img src.
  const avatar = li.querySelector<HTMLImageElement>('img[src*="/avatars/"]');
  if (avatar) {
    const m = (avatar.src || "").match(/\/avatars\/(\d{10,20})\//);
    if (m && m[1]) {
      const nameEl = li.querySelector('strong, [class*="username"]');
      return {
        userId: m[1],
        username: (nameEl?.textContent || "").trim() || null,
      };
    }
  }

  return null;
}

function getMessageSnowflakeFromLi(liEl: Element): string | null {
  const m = liEl.id.match(/chat-messages-\d+-(\d+)/);
  return m?.[1] ?? null;
}

// ─────────────────────────────────────────────────────────────────────────
// Loop
// ─────────────────────────────────────────────────────────────────────────

/** Harvest joiner user refs from every visible system <li>. */
function processSystemMessages(channelId: string, guildId: string): number {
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
      messageLink:
        guildId && channelId && messageId
          ? `https://discord.com/channels/${guildId}/${channelId}/${messageId}`
          : null,
    });
    newFound++;
  });

  return newFound;
}

export async function runProfilerPhaseA(
  maxScrolls: number,
  onStatus: StatusCallback,
  onProgress: () => void,
): Promise<void> {
  const scroller = findScroller();
  if (!scroller) {
    onStatus("⚠ Could not find the message scroller. Is a channel open?");
    return;
  }

  const channelId = getCurrentChannelId();
  const guildId = getCurrentGuildId();
  let noNewConsecutive = 0;
  let scrollsDone = 0;

  // Diagnostic dump — helps tune system-message detection after Discord
  // class-name redeploys. Open DevTools → Console to inspect.
  const ol = document.querySelector(SEL.messagesOL);
  if (ol) {
    const samples = Array.from(ol.querySelectorAll(SEL.messageItem)).slice(
      0,
      3,
    );
    console.log(
      "[STB:profiler] Phase A starting — sampling first",
      samples.length,
      "<li> elements for diagnostics:",
    );
    samples.forEach((li, i) => {
      console.log(`[STB:profiler] <li> #${i}`, {
        id: li.id,
        isSystem: isSystemMessage(li),
        mention: extractMentionedUser(li),
        html: li.outerHTML.slice(0, 1500),
      });
    });
  }

  onStatus("Scanning visible system messages…");
  processSystemMessages(channelId, guildId);
  onProgress();

  while (!profiler.shouldStopA && scrollsDone < maxScrolls) {
    onStatus(
      `Phase A — scrolling… (${scrollsDone + 1} / ${maxScrolls}) — ${profiler.users.size} users`,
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
          `Reached top of history. ${profiler.users.size} unique user(s) collected.`,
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
