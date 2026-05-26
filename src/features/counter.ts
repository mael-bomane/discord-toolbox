import { CFG, getScrollDelay } from "../config.js";
import { SEL } from "../selectors.js";
import { counter } from "../state.js";
import { findScroller, scrollAndWaitForLoad } from "../util/scroll.js";
import { sleep } from "../util/sleep.js";
import type { StatusCallback } from "../types.js";

// Discord snowflake: top 42 bits = ms offset from Discord epoch (2015-01-01).
const DISCORD_EPOCH = 1420070400000n;

function snowflakeToTimestamp(snowflake: string): number {
  try {
    return Number((BigInt(snowflake) >> 22n) + DISCORD_EPOCH);
  } catch {
    return 0;
  }
}

function getMessageSnowflake(liEl: Element): string | null {
  const m = liEl.id.match(/chat-messages-\d+-(\d+)/);
  return m?.[1] ?? null;
}

/** Returns true once a message older than cutoffTs is seen → stop scrolling. */
function processMessagesForCount(cutoffTs: number): boolean {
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

export async function runCountLoop(
  maxScrolls: number,
  onStatus: StatusCallback,
  onProgress: () => void,
): Promise<void> {
  const scroller = findScroller();
  if (!scroller) {
    onStatus("⚠ Could not find the message scroller. Is a channel open?");
    return;
  }

  const cutoffTs = Date.now() - 24 * 60 * 60 * 1000;
  let scrollsDone = 0;
  let noNewConsecutive = 0;

  onStatus("Scanning visible messages…");
  if (processMessagesForCount(cutoffTs)) {
    onProgress();
    onStatus(`Done! ${counter.messagesIn24h} message(s) in the last 24 h.`);
    return;
  }
  onProgress();

  while (!counter.shouldStop && scrollsDone < maxScrolls) {
    onStatus(
      `Scrolling up… (${scrollsDone + 1} / ${maxScrolls}) — ${counter.messagesIn24h} so far`,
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
          `Reached the top of history. ${counter.messagesIn24h} message(s) in the last 24 h.`,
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
