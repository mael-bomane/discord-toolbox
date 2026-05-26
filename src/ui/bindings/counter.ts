import { runCountLoop } from "../../features/counter.js";
import { counter, resetCounter } from "../../state.js";

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not in panel HTML`);
  return el as T;
}

function setStatus(msg: string): void {
  $("stb-count-status").textContent = msg;
}

function refreshDisplay(): void {
  $("stb-count-result").innerHTML =
    `Messages in last 24 h: <b>${counter.messagesIn24h}</b>`;
}

export function bindCounter(): void {
  const countBtn = $<HTMLButtonElement>("stb-count");
  const stopBtn = $<HTMLButtonElement>("stb-count-stop");

  countBtn.addEventListener("click", async () => {
    const maxScrolls = Math.max(
      1,
      parseInt($<HTMLInputElement>("stb-count-maxscroll").value, 10) || 300,
    );

    resetCounter();
    refreshDisplay();

    countBtn.style.display = "none";
    stopBtn.style.display = "inline-block";
    setStatus("Counting messages in last 24 h…");

    try {
      await runCountLoop(maxScrolls, setStatus, refreshDisplay);
      if (counter.shouldStop)
        setStatus(`Stopped. ${counter.messagesIn24h} message(s) counted.`);
    } catch (err) {
      setStatus("Error: " + (err instanceof Error ? err.message : String(err)));
      console.error("[STB:counter]", err);
    }

    countBtn.style.display = "inline-block";
    stopBtn.style.display = "none";
  });

  stopBtn.addEventListener("click", () => {
    counter.shouldStop = true;
    setStatus("Stopping after current scroll…");
  });
}
