/**
 * Inserts the toggle button left of Discord's Inbox button. Falls back to
 * position:fixed in <body> if the toolbar hasn't mounted (SPA navigation).
 *
 * Polls every 300ms because Discord re-renders its toolbar on channel
 * switches and we lose our anchor every time.
 */
export function watchForInbox(toggleBtn: HTMLElement): void {
  const TOOLBAR_BTN_SEL =
    '[aria-label="Inbox"]:not([role="dialog"]):not([aria-modal])';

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
