import {
  exportToTxt,
  runCollectorLoop,
} from "../../features/collector.js";
import { collector, resetCollector } from "../../state.js";

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not in panel HTML`);
  return el as T;
}

function setStatus(msg: string): void {
  $("stb-collector-status").textContent = msg;
}

function refreshCounter(): void {
  $("stb-collector-counter").innerHTML =
    `Messages scanned: <b>${collector.messagesScanned}</b>&nbsp;&nbsp;` +
    `Images: <b>${collector.imagesFound}</b>&nbsp;&nbsp;` +
    `Files: <b>${collector.filesFound}</b>`;
}

export function bindCollector(): void {
  const startBtn = $<HTMLButtonElement>("stb-collector-start");
  const stopBtn = $<HTMLButtonElement>("stb-collector-stop");
  const exportBtn = $<HTMLButtonElement>("stb-collector-export");

  startBtn.addEventListener("click", async () => {
    const userId = $<HTMLInputElement>("stb-userid").value.trim();
    const channelId = $<HTMLInputElement>("stb-channel").value.trim();
    const maxScrolls = Math.max(
      1,
      parseInt($<HTMLInputElement>("stb-collector-maxscroll").value, 10) || 300,
    );

    if (!userId) {
      alert("Please enter a User ID.");
      return;
    }
    if (!/^\d{10,20}$/.test(userId)) {
      alert("User ID must be a numeric Discord snowflake (10–20 digits).");
      return;
    }
    if (!channelId) {
      alert("Please enter a channel ID.");
      return;
    }

    collector.isRunning = true;
    resetCollector();
    refreshCounter();

    startBtn.style.display = "none";
    stopBtn.style.display = "inline-block";
    exportBtn.style.display = "none";
    setStatus("Starting…");

    try {
      await runCollectorLoop(userId, maxScrolls, setStatus, refreshCounter);

      if (collector.shouldStop) {
        setStatus(
          `Stopped. ${collector.imagesFound} image(s), ${collector.filesFound} file(s).`,
        );
      } else {
        setStatus(
          `Done! ${collector.imagesFound} image(s), ${collector.filesFound} file(s).`,
        );
      }
    } catch (err) {
      setStatus("Error: " + (err instanceof Error ? err.message : String(err)));
      console.error("[STB:collector]", err);
    }

    collector.isRunning = false;
    startBtn.style.display = "inline-block";
    stopBtn.style.display = "none";
    if (collector.urlsByMessage.size > 0)
      exportBtn.style.display = "inline-block";
  });

  stopBtn.addEventListener("click", () => {
    collector.shouldStop = true;
    setStatus("Stopping after current scroll…");
  });

  exportBtn.addEventListener("click", () => {
    const userId = $<HTMLInputElement>("stb-userid").value.trim();
    const channelId = $<HTMLInputElement>("stb-channel").value.trim();
    exportToTxt(userId, channelId);
  });
}
