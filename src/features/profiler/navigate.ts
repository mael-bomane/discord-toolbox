import { clearHistoryCache, getDiscordHistory } from "../../util/fiber.js";

/**
 * In-app jump to a Discord message via React Router. Falls back to a
 * synthesised anchor click if the history singleton can't be located
 * (e.g. Discord ships a router-internals refactor that moves it).
 *
 * Synthesising an anchor click also works, but the click event sometimes
 * loses the JS execution context (Chrome detects navigation and
 * disconnects the CDP debugger). Calling history.push directly avoids
 * the click pipeline entirely — pure SPA route change.
 */
export function jumpToMessageLink(messageLink: string): void {
  let path: string;
  try {
    path = new URL(messageLink).pathname;
  } catch {
    path = messageLink;
  }

  const history = getDiscordHistory();
  if (history) {
    try {
      history.push(path);
      return;
    } catch (e) {
      console.warn(
        "[STB:profiler] history.push failed, falling back to anchor click",
        e,
      );
      clearHistoryCache();
    }
  }

  // Fallback — anchor click. Discord's link interceptor catches this for
  // same-origin /channels/ paths.
  const a = document.createElement("a");
  a.href = messageLink;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
