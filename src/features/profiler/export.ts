import { profiler } from "../../state.js";
import { getCurrentChannelId } from "../../util/scroll.js";

export type Phase = "A" | "B";

/** Trigger a JSON download for the harvested users (A) or scraped profiles (B). */
export function exportProfilerJson(phase: Phase): void {
  const channelId = getCurrentChannelId() || "unknown";
  const ts = new Date()
    .toISOString()
    .replace(/[:T]/g, "-")
    .replace(/\.\d{3}Z$/, "");

  const payload =
    phase === "A"
      ? Array.from(profiler.users.values())
      : Array.from(profiler.profiles.values());

  const filename = `discord_profiles_phase${phase}_${channelId}_${ts}.json`;

  if (payload.length === 0) {
    alert(`Phase ${phase} has no data to export.`);
    return;
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
