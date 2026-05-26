// Shared types across features. The fiber types are minimal — we only
// model the parts of React's internals we actually walk.

// ─────────────────────────────────────────────────────────────────────────
// React fiber (minimal shape — enough for our walks)
// ─────────────────────────────────────────────────────────────────────────

export interface ReactFiber {
  return: ReactFiber | null;
  child: ReactFiber | null;
  sibling: ReactFiber | null;
  memoizedProps: unknown;
  type: unknown;
}

/** Element augmented with React's internal __reactFiber$xxx key. */
export type FiberHostElement = Element & Record<string, unknown>;

// ─────────────────────────────────────────────────────────────────────────
// Discord history singleton (what React Router exposes on a Router provider)
// ─────────────────────────────────────────────────────────────────────────

export interface DiscordHistory {
  push: (path: string) => void;
  replace: (path: string) => void;
  go: (n: number) => void;
  goBack: () => void;
  goForward: () => void;
  listen: (cb: () => void) => () => void;
  location: { pathname: string; search: string; hash: string };
}

// ─────────────────────────────────────────────────────────────────────────
// Profiler types
// ─────────────────────────────────────────────────────────────────────────

/** Phase A output: one entry per joiner harvested from a system message. */
export interface HarvestedUser {
  userId: string;
  username: string | null;
  /** The full <li> id, e.g. "chat-messages-{channelId}-{messageId}". */
  msgId: string;
  /** Just the message snowflake portion. */
  messageId: string | null;
  channelId: string;
  guildId: string;
  /** Pre-built deep link for in-app navigation in Phase B. */
  messageLink: string | null;
}

/** A single platform connection (Steam, PSN, Spotify, etc.). */
export interface ProfileConnection {
  platform: string | null;
  handle: string | null;
  url: string | null;
}

/** Phase B output: HarvestedUser + scraped fields, or an error. */
export interface ScrapedProfile {
  displayName: string | null;
  handle: string | null;
  /** First member-since row text, with leading "Discord" stripped. */
  memberSinceDiscord: string | null;
  /** Second member-since row text — server name + join date concatenated. */
  memberSinceServer: string | null;
  roles: string[];
  connections: ProfileConnection[];
  /** Diagnostic — every <h1>/<h2> text seen in the modal. */
  raw: { headings: string[] };
  /** Internal flag — modal opened but profile fetch never populated. */
  _notReady?: boolean;
  /** Set when scraping failed at some step. */
  error?: string;
}

export type ProfileRecord = HarvestedUser & Partial<ScrapedProfile>;

// ─────────────────────────────────────────────────────────────────────────
// Collector types
// ─────────────────────────────────────────────────────────────────────────

export type AttachmentType = "image" | "file";

export interface MediaEntry {
  type: AttachmentType;
  /** Original URL with all query params — exported as-is. */
  rawUrl: string;
}

// ─────────────────────────────────────────────────────────────────────────
// UI status callback used by feature loops
// ─────────────────────────────────────────────────────────────────────────

export type StatusCallback = (msg: string) => void;
