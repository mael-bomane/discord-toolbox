import { SEL } from "./selectors.js";
import { createUI } from "./ui/panel.js";

/**
 * Wait until Discord's React app has mounted before injecting the UI.
 * Discord is a SPA, so the DOM may not be ready at document-idle.
 */
function init(): void {
  if (document.getElementById("stb-toggle")) return;

  if (!document.querySelector(SEL.appMount)) {
    setTimeout(init, 600);
    return;
  }

  createUI();

  // Re-mount the UI if it ever gets removed (hot-reload, SPA route change
  // that wipes <body>, etc.). Defensive — shouldn't fire in normal use.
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
