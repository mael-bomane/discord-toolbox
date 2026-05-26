import { exportProfilerJson } from "../../features/profiler/export.js";
import { runProfilerPhaseA } from "../../features/profiler/phaseA.js";
import { runProfilerPhaseB } from "../../features/profiler/phaseB.js";
import { profiler, resetPhaseA, resetPhaseB } from "../../state.js";

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not in panel HTML`);
  return el as T;
}

function setStatus(msg: string): void {
  $("stb-profiler-status").textContent = msg;
}

function refreshCounter(): void {
  $("stb-profiler-counter").innerHTML =
    `Users (A): <b>${profiler.users.size}</b>&nbsp;&nbsp;` +
    `Profiles (B): <b>${profiler.profiles.size}</b>`;
}

export function bindProfiler(): void {
  const startA = $<HTMLButtonElement>("stb-profiler-startA");
  const stopA = $<HTMLButtonElement>("stb-profiler-stopA");
  const exportA = $<HTMLButtonElement>("stb-profiler-exportA");
  const startB = $<HTMLButtonElement>("stb-profiler-startB");
  const stopB = $<HTMLButtonElement>("stb-profiler-stopB");
  const exportB = $<HTMLButtonElement>("stb-profiler-exportB");

  // ── Phase A ─────────────────────────────────────────────────────────────
  startA.addEventListener("click", async () => {
    const maxScrolls = Math.max(
      1,
      parseInt($<HTMLInputElement>("stb-profiler-maxscroll").value, 10) || 300,
    );

    profiler.isRunningA = true;
    resetPhaseA();
    refreshCounter();

    startA.style.display = "none";
    stopA.style.display = "inline-block";
    exportA.style.display = "none";
    exportB.style.display = "none";
    setStatus("Phase A starting…");

    try {
      await runProfilerPhaseA(maxScrolls, setStatus, refreshCounter);
      setStatus(
        profiler.shouldStopA
          ? `Phase A stopped. ${profiler.users.size} user(s).`
          : `Phase A done. ${profiler.users.size} user(s).`,
      );
    } catch (err) {
      setStatus("Error: " + (err instanceof Error ? err.message : String(err)));
      console.error("[STB:profiler:A]", err);
    }

    profiler.isRunningA = false;
    startA.style.display = "inline-block";
    stopA.style.display = "none";
    if (profiler.users.size > 0) exportA.style.display = "inline-block";
  });

  stopA.addEventListener("click", () => {
    profiler.shouldStopA = true;
    setStatus("Stopping Phase A after current scroll…");
  });

  exportA.addEventListener("click", () => exportProfilerJson("A"));

  // ── Phase B ─────────────────────────────────────────────────────────────
  startB.addEventListener("click", async () => {
    if (profiler.users.size === 0) {
      alert("Run Phase A first to harvest users.");
      return;
    }

    profiler.isRunningB = true;
    resetPhaseB();
    refreshCounter();

    startB.style.display = "none";
    stopB.style.display = "inline-block";
    exportB.style.display = "none";
    setStatus("Phase B starting…");

    try {
      await runProfilerPhaseB(setStatus, refreshCounter);
      setStatus(
        profiler.shouldStopB
          ? `Phase B stopped. ${profiler.profiles.size}/${profiler.users.size} scraped.`
          : `Phase B done. ${profiler.profiles.size}/${profiler.users.size} scraped.`,
      );
    } catch (err) {
      setStatus("Error: " + (err instanceof Error ? err.message : String(err)));
      console.error("[STB:profiler:B]", err);
    }

    profiler.isRunningB = false;
    startB.style.display = "inline-block";
    stopB.style.display = "none";
    if (profiler.profiles.size > 0) exportB.style.display = "inline-block";
  });

  stopB.addEventListener("click", () => {
    profiler.shouldStopB = true;
    setStatus("Stopping Phase B after current profile…");
  });

  exportB.addEventListener("click", () => exportProfilerJson("B"));
}
