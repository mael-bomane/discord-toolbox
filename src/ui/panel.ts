import {
  SCROLL_DELAY_MAX,
  SCROLL_DELAY_MIN,
  getScrollDelay,
  setScrollDelay,
} from "../config.js";
import { collector } from "../state.js";
import { getCurrentChannelId } from "../util/scroll.js";
import { bindCollector } from "./bindings/collector.js";
import { bindCounter } from "./bindings/counter.js";
import { bindProfiler } from "./bindings/profiler.js";
import { PANEL_HTML, STYLE } from "./style.js";
import { watchForInbox } from "./toolbar.js";

function $<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not in panel HTML`);
  return el as T;
}

function bindTabs(panelEl: HTMLElement): void {
  panelEl.querySelectorAll<HTMLElement>(".stb-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      panelEl
        .querySelectorAll(".stb-tab")
        .forEach((t) => t.classList.remove("active"));
      panelEl
        .querySelectorAll(".stb-tab-pane")
        .forEach((p) => p.classList.remove("active"));
      tab.classList.add("active");
      const target = tab.dataset.tab;
      const pane = panelEl.querySelector(
        `.stb-tab-pane[data-pane="${target}"]`,
      );
      if (pane) pane.classList.add("active");
    });
  });
}

function bindSpeedSlider(): void {
  const slider = $<HTMLInputElement>("stb-speed");
  const valSpan = $("stb-speed-val");
  slider.min = String(SCROLL_DELAY_MIN);
  slider.max = String(SCROLL_DELAY_MAX);
  slider.value = String(getScrollDelay());
  valSpan.textContent = String(getScrollDelay());

  slider.addEventListener("input", () => {
    const next = parseInt(slider.value, 10);
    setScrollDelay(next);
    valSpan.textContent = String(next);
  });
}

/** Inject the toggle button + floating panel into the Discord page. */
export function createUI(): void {
  const styleEl = document.createElement("style");
  styleEl.textContent = STYLE;
  document.head.appendChild(styleEl);

  const toggleBtn = document.createElement("button");
  toggleBtn.id = "stb-toggle";
  toggleBtn.title = "Discord Toolbox";
  toggleBtn.innerHTML = "🥷";
  // Default position — JS owns positioning so the CSS rule stays clean.
  toggleBtn.style.cssText += "position:fixed; top:8px; right:56px; left:auto;";

  const panelEl = document.createElement("div");
  panelEl.id = "stb-panel";
  panelEl.innerHTML = PANEL_HTML;

  document.body.append(toggleBtn, panelEl);
  watchForInbox(toggleBtn);

  // Tabs + slider have to be wired after the panel is in the DOM but before
  // feature bindings run, so the elements are queryable.
  bindTabs(panelEl);
  bindSpeedSlider();

  // Feature bindings.
  bindCollector();
  bindCounter();
  bindProfiler();

  // Toggle panel open/close. Auto-fill the channel ID from URL on every
  // open since Discord is a SPA and channel changes silently.
  toggleBtn.addEventListener("click", () => {
    const isOpen = panelEl.style.display !== "none";
    panelEl.style.display = isOpen ? "none" : "block";
    if (!isOpen && !collector.isRunning) {
      const ch = $<HTMLInputElement>("stb-channel");
      if (ch) ch.value = getCurrentChannelId();
    }
  });
}
