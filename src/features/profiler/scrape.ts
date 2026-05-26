import { PROFILER_SEL } from "../../selectors.js";
import {
  closeAllDialogs,
  pressEscape,
  waitForElement,
} from "../../util/dom.js";
import { userFromFiber } from "../../util/fiber.js";
import { sleep } from "../../util/sleep.js";
import type { HarvestedUser, ScrapedProfile } from "../../types.js";
import { jumpToMessageLink } from "./navigate.js";

// ─────────────────────────────────────────────────────────────────────────
// Modal scrape
// ─────────────────────────────────────────────────────────────────────────

/**
 * Scrape a fully-rendered user profile modal (the "user-profile-modal-v2"
 * panel that opens after clicking "View Full Profile" in the popout).
 *
 * Discord uses CSS-modules class names like `connection__9bfb9` — selectors
 * target the stable prefix + the `__` / `_` separator so we hit the leaf
 * element without also matching wrappers like `connectionInfo__9bfb9`.
 */
export function extractProfileData(modal: Element): ScrapedProfile {
  const data: ScrapedProfile = {
    displayName: null,
    handle: null,
    memberSinceDiscord: null,
    memberSinceServer: null,
    roles: [],
    connections: [],
    raw: { headings: [] },
  };

  // Display name (e.g. "Kolamori"). Avoid matching `displayNameRow__` /
  // `displayNameTrailing__` which are wrapper classes.
  const dn = Array.from(
    modal.querySelectorAll(PROFILER_SEL.displayName),
  ).find((el) => !/Row|Trailing/.test(el.className));
  if (dn) data.displayName = dn.textContent?.trim() || null;

  // Handle (e.g. "kolamori") — text under display name.
  const handle = modal.querySelector(PROFILER_SEL.handle);
  if (handle) data.handle = handle.textContent?.trim() || null;

  // Member Since: two rows in a `memberSinceWrapper_…` block.
  //   Row 1 text: "Discord<date>"        e.g. "Discord1 Nov 2019"
  //   Row 2 text: "<server name><date>"  e.g. "Ruche 00 - Juan Branco8 May 2026"
  // Date format depends on Discord locale — we keep raw text and only strip
  // the "Discord" prefix from row 1.
  const msRows = modal.querySelectorAll(PROFILER_SEL.memberSinceRow);
  const row0 = msRows[0];
  if (row0) {
    data.memberSinceDiscord =
      (row0.textContent || "").replace(/^Discord/, "").trim() || null;
  }
  const row1 = msRows[1];
  if (row1) {
    data.memberSinceServer = (row1.textContent || "").trim() || null;
  }

  // Roles — `roleName_…` is the visible label inside each role tag.
  modal.querySelectorAll(PROFILER_SEL.roleName).forEach((r) => {
    const t = r.textContent?.trim();
    if (t) data.roles.push(t);
  });

  // Connections — each `connection__…` is one platform (Steam, PSN, etc.).
  // platformIcon is an <img alt="X Logo">; we strip the trailing " Logo".
  modal.querySelectorAll(PROFILER_SEL.connection).forEach((c) => {
    const platformEl = c.querySelector(PROFILER_SEL.platformIcon);
    let platform =
      platformEl?.getAttribute("alt") ||
      platformEl?.getAttribute("aria-label") ||
      null;
    if (platform) platform = platform.replace(/\s*Logo\s*$/i, "").trim();

    const handleEl =
      c.querySelector(PROFILER_SEL.accountNameText) ||
      c.querySelector(PROFILER_SEL.accountName);
    const handleText = handleEl?.textContent?.trim() || null;
    const url = c.querySelector<HTMLAnchorElement>("a[href]")?.href || null;
    if (handleText || platform) {
      data.connections.push({ platform, handle: handleText, url });
    }
  });

  // Diagnostic — every h1/h2 text. Helps spot DOM changes after redeploys.
  modal.querySelectorAll("h1, h2").forEach((h) => {
    const t = h.textContent?.trim();
    if (t) data.raw.headings.push(t);
  });

  return data;
}

// ─────────────────────────────────────────────────────────────────────────
// DOM finders
// ─────────────────────────────────────────────────────────────────────────

/** Walk all visible username spans, return the one whose fiber matches. */
export function findMentionInDom(userId: string): Element | null {
  const candidates = document.querySelectorAll(PROFILER_SEL.username);
  for (const el of candidates) {
    const u = userFromFiber(el);
    if (u && u.userId === userId) return el;
  }
  return null;
}

/**
 * Make sure the user's mention is in the DOM, jumping via message link
 * (in-app navigation) if needed.
 */
export async function ensureMentionInDom(
  user: HarvestedUser,
): Promise<Element | null> {
  let mention = findMentionInDom(user.userId);
  if (mention) return mention;

  if (!user.messageLink) return null;

  jumpToMessageLink(user.messageLink);

  // Poll for the target <li> to mount, then settle for the surrounding
  // virtual-list batch. Discord usually highlights the jumped message
  // within ~300ms.
  const targetLiId = user.msgId;
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    if (targetLiId && document.getElementById(targetLiId)) break;
    await sleep(120);
  }
  await sleep(300);

  return findMentionInDom(user.userId);
}

/**
 * Wait until the profile modal has actually loaded its profile fetch
 * (member-since rows or connections appear), not just the empty shell.
 * Returns true when ready, false on timeout.
 */
async function waitForProfileData(
  modal: Element,
  timeout = 3000,
): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const hasMs = !!modal.querySelector(PROFILER_SEL.memberSinceRow);
    const hasConn = !!modal.querySelector(PROFILER_SEL.connection);
    const hasRole = !!modal.querySelector(PROFILER_SEL.roleName);
    const hasName = !!modal.querySelector(PROFILER_SEL.displayName);
    // Member Since shows on essentially every profile — treat as primary
    // readiness signal. Fall back to displayName + grace for users with no
    // member-since rendered (gaming-profile layout).
    if (hasMs || hasConn || hasRole) return true;
    if (hasName && Date.now() - t0 > 500) return true;
    await sleep(120);
  }
  return false;
}

// ─────────────────────────────────────────────────────────────────────────
// One-profile orchestration
// ─────────────────────────────────────────────────────────────────────────

/**
 * Open a single user's full profile modal and return scraped data.
 *
 * Flow:
 *   1. Make sure any prior modal is closed (a stuck dialog blocks clicks).
 *   2. Locate (or jump to) a username span whose React fiber's
 *      memoizedProps.user.id matches.
 *   3. Click it → popout opens (a [role="dialog"]).
 *   4. Click [aria-label="View Full Profile"] → user-profile-modal-v2 opens.
 *   5. Wait for the profile fetch to actually populate the modal.
 *   6. Run extractProfileData on the modal.
 *   7. Press Escape until all dialogs are closed.
 */
export async function scrapeOneProfile(
  user: HarvestedUser,
): Promise<Partial<ScrapedProfile> & { error?: string }> {
  await closeAllDialogs();

  const mention = await ensureMentionInDom(user);
  if (!mention) return { error: "mention not findable after jump" };

  (mention as HTMLElement).click();

  const popout = await waitForElement(PROFILER_SEL.dialog, 2500);
  if (!popout) {
    await closeAllDialogs();
    return { error: "popout did not open" };
  }
  await sleep(250);

  const viewFullBtn = popout.querySelector<HTMLElement>(
    PROFILER_SEL.viewFullProfileBtn,
  );
  if (!viewFullBtn) {
    await closeAllDialogs();
    return { error: "no 'View Full Profile' button in popout" };
  }
  viewFullBtn.click();

  const modal = await waitForElement(PROFILER_SEL.profileModal, 3000);
  if (!modal) {
    pressEscape();
    await sleep(120);
    pressEscape();
    return { error: "full profile modal did not open" };
  }

  // Wait for the profile fetch to populate the modal. Empty shell renders
  // immediately but member-since/roles/connections arrive ~200–800ms later.
  // If never populates, suspect rate limit — caller should back off.
  const ready = await waitForProfileData(modal, 3000);
  const data = extractProfileData(modal);
  if (!ready) data._notReady = true;

  await closeAllDialogs();
  return data;
}
