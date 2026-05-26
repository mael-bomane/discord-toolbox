import { sleep } from "./sleep.js";

/**
 * Resolve when a selector matches in the DOM, or after `timeout` ms. Uses
 * MutationObserver so we don't poll on a fixed cadence.
 */
export function waitForElement<T extends Element = Element>(
  selector: string,
  timeout = 2000,
  root: Document | Element = document,
): Promise<T | null> {
  return new Promise((resolve) => {
    const existing = root.querySelector<T>(selector);
    if (existing) {
      resolve(existing);
      return;
    }
    let done = false;
    const obs = new MutationObserver(() => {
      const el = root.querySelector<T>(selector);
      if (el && !done) {
        done = true;
        obs.disconnect();
        clearTimeout(t);
        resolve(el);
      }
    });
    obs.observe(root === document ? document.body : (root as Element), {
      childList: true,
      subtree: true,
    });
    const t = setTimeout(() => {
      if (done) return;
      done = true;
      obs.disconnect();
      resolve(null);
    }, timeout);
  });
}

/** Send Escape to close popover/modal. */
export function pressEscape(): void {
  const ev = new KeyboardEvent("keydown", {
    key: "Escape",
    code: "Escape",
    keyCode: 27,
    which: 27,
    bubbles: true,
    cancelable: true,
  });
  document.activeElement?.dispatchEvent(ev);
  document.body.dispatchEvent(ev);
}

/**
 * Press Escape repeatedly until no [role="dialog"] remains in the DOM, or
 * we exhaust 4 attempts. Important for Phase B — a stuck dialog blocks
 * subsequent profile clicks.
 */
export async function closeAllDialogs(): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (!document.querySelector('[role="dialog"]')) return true;
    pressEscape();
    await sleep(200);
  }
  return !document.querySelector('[role="dialog"]');
}
