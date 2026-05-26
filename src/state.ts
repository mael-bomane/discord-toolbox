import type { HarvestedUser, MediaEntry, ProfileRecord } from "./types.js";

// Each feature has a single mutable state object. Module-level singletons —
// the script runs once per page so a single instance is fine.

// ─────────────────────────────────────────────────────────────────────────
// Attachment Collector
// ─────────────────────────────────────────────────────────────────────────

export interface CollectorState {
  isRunning: boolean;
  shouldStop: boolean;
  /** Deduped, query-stripped media URL keys. */
  collectedUrls: Set<string>;
  /** Per-message URL groups for the export format. */
  urlsByMessage: Map<string, string[]>;
  processedMsgIds: Set<string>;
  messagesScanned: number;
  filesFound: number;
  imagesFound: number;
}

export const collector: CollectorState = {
  isRunning: false,
  shouldStop: false,
  collectedUrls: new Set(),
  urlsByMessage: new Map(),
  processedMsgIds: new Set(),
  messagesScanned: 0,
  filesFound: 0,
  imagesFound: 0,
};

export function resetCollector(): void {
  collector.shouldStop = false;
  collector.collectedUrls.clear();
  collector.urlsByMessage.clear();
  collector.processedMsgIds.clear();
  collector.messagesScanned = 0;
  collector.filesFound = 0;
  collector.imagesFound = 0;
}

// ─────────────────────────────────────────────────────────────────────────
// 24h Counter
// ─────────────────────────────────────────────────────────────────────────

export interface CounterState {
  shouldStop: boolean;
  countedMsgIds: Set<string>;
  messagesIn24h: number;
}

export const counter: CounterState = {
  shouldStop: false,
  countedMsgIds: new Set(),
  messagesIn24h: 0,
};

export function resetCounter(): void {
  counter.shouldStop = false;
  counter.countedMsgIds.clear();
  counter.messagesIn24h = 0;
}

// ─────────────────────────────────────────────────────────────────────────
// Profiler
// ─────────────────────────────────────────────────────────────────────────

export interface ProfilerState {
  // Phase A
  isRunningA: boolean;
  shouldStopA: boolean;
  users: Map<string, HarvestedUser>;
  processedSysMsgIds: Set<string>;

  // Phase B
  isRunningB: boolean;
  shouldStopB: boolean;
  profiles: Map<string, ProfileRecord>;
}

export const profiler: ProfilerState = {
  isRunningA: false,
  shouldStopA: false,
  users: new Map(),
  processedSysMsgIds: new Set(),

  isRunningB: false,
  shouldStopB: false,
  profiles: new Map(),
};

export function resetPhaseA(): void {
  profiler.shouldStopA = false;
  profiler.users.clear();
  profiler.processedSysMsgIds.clear();
  // Phase B output is always invalidated when Phase A re-runs.
  profiler.profiles.clear();
}

export function resetPhaseB(): void {
  profiler.shouldStopB = false;
  profiler.profiles.clear();
}

// Re-export MediaEntry so feature modules don't need a separate import path.
export type { MediaEntry };
