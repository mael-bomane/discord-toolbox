// Tunables. The script is a single file at runtime — these are *runtime*
// constants, not build-time. Edit and rebuild to apply.

export const CFG = {
  /** Max ms to wait for Discord to inject new <li>s after a scroll-to-top. */
  mutationTimeout: 1400,
  /** Settle delay after a mutation fires before we scan the DOM. */
  mutationSettle: 180,
  /** Stop scrolling after this many consecutive scrolls produced no new msgs. */
  maxNoNew: 5,
} as const;

export const SCROLL_DELAY_KEY = "dac-scroll-delay";
export const SCROLL_DELAY_DEFAULT = 500;
export const SCROLL_DELAY_MIN = 100;
export const SCROLL_DELAY_MAX = 2000;

/**
 * Initial value loaded from localStorage. Wrapped in try/catch — a
 * SecurityError on storage access (incognito, sandboxed iframe) would
 * otherwise crash init() before the toggle button mounts.
 *
 * `scrollDelay` is mutable at runtime via the speed slider. Other modules
 * read it via the getter to always see the latest value.
 */
let _scrollDelay = (() => {
  try {
    const saved = parseInt(localStorage.getItem(SCROLL_DELAY_KEY) ?? "", 10);
    return saved >= SCROLL_DELAY_MIN && saved <= SCROLL_DELAY_MAX
      ? saved
      : SCROLL_DELAY_DEFAULT;
  } catch {
    return SCROLL_DELAY_DEFAULT;
  }
})();

export const getScrollDelay = (): number => _scrollDelay;

export const setScrollDelay = (ms: number): void => {
  _scrollDelay = ms;
  try {
    localStorage.setItem(SCROLL_DELAY_KEY, String(ms));
  } catch {
    /* storage blocked */
  }
};
