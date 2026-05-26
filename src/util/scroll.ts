import { CFG } from "../config.js";
import { SEL } from "../selectors.js";

export function getCurrentChannelId(): string {
  const m = window.location.pathname.match(/\/channels\/\d+\/(\d+)/);
  return m?.[1] ?? "";
}

export function getCurrentGuildId(): string {
  const m = window.location.pathname.match(/\/channels\/(\d+)\/\d+/);
  return m?.[1] ?? "";
}

/**
 * Walk up from the messages <ol> to find its scrollable ancestor. Discord
 * doesn't tag the scroll container, so we test computed overflowY on each
 * ancestor.
 */
export function findScroller(): HTMLElement | null {
  const ol = document.querySelector(SEL.messagesOL);
  if (!ol) return null;

  let el: Element | null = ol.parentElement;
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

/**
 * Scroll to top, resolve when Discord injects new <li>s (MutationObserver)
 * or after CFG.mutationTimeout — avoids fixed-sleep over/under-shoot.
 *
 * Returns the number of new <li>s added during the wait.
 */
export function scrollAndWaitForLoad(scroller: HTMLElement): Promise<number> {
  return new Promise((resolve) => {
    const ol = document.querySelector(SEL.messagesOL);
    if (!ol) {
      resolve(0);
      return;
    }

    const before = ol.querySelectorAll(SEL.messageItem).length;
    let settled = false;

    const finish = (): void => {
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
