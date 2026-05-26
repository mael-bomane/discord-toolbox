import type {
  DiscordHistory,
  FiberHostElement,
  ReactFiber,
} from "../types.js";

/** Find React's per-element fiber key (e.g. `__reactFiber$xyz`). */
function getFiber(el: Element): ReactFiber | null {
  // Cast through unknown — Element doesn't have a string index signature
  // and React attaches its internal keys at runtime only.
  const host = el as unknown as FiberHostElement;
  const key = Object.keys(host).find(
    (k) =>
      k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"),
  );
  if (!key) return null;
  const fiber = host[key];
  if (!fiber || typeof fiber !== "object") return null;
  return fiber as ReactFiber;
}

/**
 * Walk a DOM element's React fiber upward, looking for a memoized prop named
 * `user` that is an object with an `id`. Modern Discord stores the
 * mentioned-user object only in React state — there is no DOM attribute for
 * it on join/welcome system messages.
 *
 * Confirmed to hit at fiber depth ~11 from a `<span class="username__…">`.
 */
export function userFromFiber(
  el: Element | null,
): { userId: string; username: string | null } | null {
  if (!el) return null;
  let fiber = getFiber(el);
  let depth = 0;
  while (fiber && depth < 30) {
    const props = fiber.memoizedProps;
    if (
      props &&
      typeof props === "object" &&
      "user" in props &&
      props.user &&
      typeof props.user === "object" &&
      "id" in props.user &&
      props.user.id != null
    ) {
      const user = props.user as { id: unknown; username?: unknown };
      return {
        userId: String(user.id),
        username:
          typeof user.username === "string" && user.username
            ? user.username
            : null,
      };
    }
    fiber = fiber.return;
    depth++;
  }
  return null;
}

/**
 * Locate Discord's React Router history singleton by walking the fiber tree
 * from #app-mount. Cached on first hit since the singleton is stable across
 * renders.
 *
 * Calling `history.push(path)` does an in-app SPA navigation — much faster
 * and cleaner than synthesising anchor clicks.
 */
let _historyCache: DiscordHistory | null = null;
export function getDiscordHistory(): DiscordHistory | null {
  if (_historyCache) return _historyCache;
  const appMount = document.getElementById("app-mount");
  if (!appMount) return null;
  const root = getFiber(appMount);
  if (!root) {
    // The root container's key is __reactContainer$ rather than __reactFiber$;
    // fall back to scanning all keys.
    const host = appMount as unknown as FiberHostElement;
    const containerKey = Object.keys(host).find((k) =>
      k.startsWith("__reactContainer$"),
    );
    if (!containerKey) return null;
    const containerFiber = host[containerKey] as ReactFiber | undefined;
    if (!containerFiber) return null;
    return walkFiberForHistory(containerFiber);
  }
  return walkFiberForHistory(root);
}

function walkFiberForHistory(start: ReactFiber): DiscordHistory | null {
  const seen = new Set<ReactFiber>();
  const stack: ReactFiber[] = [start];
  let visited = 0;
  while (stack.length && visited < 1500) {
    const node = stack.pop();
    if (!node || seen.has(node)) continue;
    seen.add(node);
    visited++;
    const props = node.memoizedProps;
    if (
      props &&
      typeof props === "object" &&
      "history" in props &&
      props.history &&
      typeof props.history === "object" &&
      "push" in props.history &&
      typeof props.history.push === "function"
    ) {
      _historyCache = props.history as DiscordHistory;
      return _historyCache;
    }
    if (node.child) stack.push(node.child);
    if (node.sibling) stack.push(node.sibling);
  }
  return null;
}

/** Force a re-lookup next time getDiscordHistory() is called. */
export function clearHistoryCache(): void {
  _historyCache = null;
}
