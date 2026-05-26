import { getScrollDelay } from "../../config.js";
import { profiler } from "../../state.js";
import { sleep } from "../../util/sleep.js";
import type { ScrapedProfile, StatusCallback } from "../../types.js";
import { scrapeOneProfile } from "./scrape.js";

// Throttling: Discord rate-limits the user-profile fetch endpoint at around
// 60 requests / minute / token. We pace at ~1.2s base (≈50/min) and back off
// when consecutive failures pile up.
const BASE_DELAY_MS = 1200;
const RL_PAUSE_MS = 30000;
const MAX_RETRIES_PER_USER = 1;
const FAILURE_STREAK_THRESHOLD = 5;

function looksFailed(
  data: Partial<ScrapedProfile> & { error?: string },
): boolean {
  if (data.error || data._notReady) return true;
  return !data.displayName && !data.handle && !(data.roles && data.roles.length);
}

export async function runProfilerPhaseB(
  onStatus: StatusCallback,
  onProgress: () => void,
): Promise<void> {
  const users = Array.from(profiler.users.values());
  if (users.length === 0) {
    onStatus("⚠ Phase A produced 0 users. Run Phase A first.");
    return;
  }

  let i = 0;
  let consecutiveFailures = 0;

  for (const user of users) {
    if (profiler.shouldStopB) break;
    i++;
    onStatus(
      `Phase B — ${i}/${users.length}: ${user.username || user.userId}` +
        (consecutiveFailures > 0 ? ` (fails: ${consecutiveFailures})` : ""),
    );

    // If we hit a streak of failures, assume Discord throttled us and pause
    // for the rate-limit window before continuing.
    if (consecutiveFailures >= FAILURE_STREAK_THRESHOLD) {
      onStatus(
        `Rate-limit suspected — pausing ${RL_PAUSE_MS / 1000}s before user ${i}/${users.length}…`,
      );
      for (let s = 0; s < RL_PAUSE_MS / 500; s++) {
        if (profiler.shouldStopB) break;
        await sleep(500);
      }
      consecutiveFailures = 0;
    }

    let data: Partial<ScrapedProfile> & { error?: string } = {};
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
        const wait = 2000 + 1000 * attempt;
        onStatus(
          `Retrying ${user.username || user.userId} after ${wait}ms…`,
        );
        await sleep(wait);
      }
    }

    consecutiveFailures = looksFailed(data) ? consecutiveFailures + 1 : 0;

    // Drop the internal _notReady flag from the exported record.
    if (data._notReady) delete data._notReady;
    profiler.profiles.set(user.userId, { ...user, ...data });
    onProgress();

    // Per-iteration throttle. Honour the user's scrollDelay setting if they
    // cranked it up, but never go below the rate-limit-safe base.
    await sleep(Math.max(BASE_DELAY_MS, getScrollDelay()));
  }
}
