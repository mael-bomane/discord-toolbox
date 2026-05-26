// All injected CSS for the toolbar button + floating panel. Discord doesn't
// expose a stable theming API for userscripts, so the colours are pinned to
// match Discord's dark theme manually.
export const STYLE = `
#stb-toggle {
  z-index: 9999;
  width: 18px; height: 18px;
  border: 1px solid color-mix(in oklab,hsl(233.333 calc(1*3.93%) 55.098%/1) 100%,#000 0%);
  background: #2B2D31; color: #fff; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 2px 8px rgba(0,0,0,.45);
  transition: background .15s;
  filter: grayscale(100%);
}
#stb-toggle:hover { background: #4752C4; filter: grayscale(0%) }
#stb-panel {
  position: fixed; top: 50px; right: 12px; z-index: 9998;
  width: 290px; background: #2B2D31; color: #DCDDDE;
  border: 1px solid #1E1F22; border-radius: 8px;
  padding: 16px; font-family: 'gg sans','Noto Sans',sans-serif;
  font-size: 14px; box-shadow: 0 4px 20px rgba(0,0,0,.55);
  display: none;
}
#stb-panel h3 {
  margin: 0 0 14px; font-size: 15px; color: #fff; font-weight: 700;
}
.stb-tabs {
  display: flex; gap: 4px; margin-bottom: 14px;
  border-bottom: 1px solid #1E1F22;
}
.stb-tab {
  flex: 1; background: transparent; border: none;
  color: #B5BAC1; padding: 8px 4px; cursor: pointer;
  font-size: 12px; font-weight: 600; text-transform: uppercase;
  letter-spacing: .04em;
  border-bottom: 2px solid transparent;
  transition: color .15s, border-color .15s;
}
.stb-tab:hover { color: #DCDDDE; }
.stb-tab.active { color: #fff; border-bottom-color: #5865F2; }
.stb-tab-pane { display: none; }
.stb-tab-pane.active { display: block; }
.stb-label {
  display: block; margin-bottom: 4px; font-size: 11px;
  color: #B5BAC1; font-weight: 700; text-transform: uppercase;
  letter-spacing: .04em;
}
.stb-input {
  width: 100%; box-sizing: border-box; background: #1E1F22;
  border: 1px solid #3F4147; border-radius: 4px;
  color: #DCDDDE; padding: 6px 8px; margin-bottom: 12px;
  font-size: 13px; outline: none; transition: border-color .15s;
}
.stb-input:focus { border-color: #5865F2; }
.stb-btn {
  border: none; border-radius: 4px; padding: 7px 14px;
  cursor: pointer; font-size: 13px; font-weight: 600;
  color: #fff; transition: filter .15s;
}
.stb-btn:hover { filter: brightness(1.12); }
.stb-btn:disabled { opacity: .4; cursor: not-allowed; filter: none; }
#stb-collector-start { background: #248046; }
#stb-collector-stop  { background: #DA373C; display: none; }
#stb-collector-export { background: #5865F2; display: none; }
#stb-count           { background: #4752C4; }
#stb-count-stop      { background: #DA373C; display: none; }
#stb-profiler-startA { background: #248046; }
#stb-profiler-stopA  { background: #DA373C; display: none; }
#stb-profiler-exportA { background: #5865F2; display: none; }
#stb-profiler-startB { background: #4752C4; }
#stb-profiler-stopB  { background: #DA373C; display: none; }
#stb-profiler-exportB { background: #5865F2; display: none; }
.stb-subhead {
  font-size: 11px; color: #B5BAC1; font-weight: 700;
  text-transform: uppercase; letter-spacing: .04em;
  margin: 12px 0 6px;
}
.stb-status {
  margin: 10px 0 4px; font-size: 12px; color: #B5BAC1;
  min-height: 16px; word-break: break-word;
}
#stb-collector-counter {
  font-size: 11px; color: #57F287; font-weight: 600; min-height: 14px;
}
#stb-count-result {
  font-size: 13px; color: #FAA61A; font-weight: 600; min-height: 16px;
}
#stb-profiler-counter {
  font-size: 11px; color: #57F287; font-weight: 600; min-height: 14px;
}
.stb-btn-row { display: flex; gap: 6px; flex-wrap: wrap; }
.stb-shared {
  margin-top: 14px; padding-top: 12px;
  border-top: 1px solid #1E1F22;
}
`;

export const PANEL_HTML = `
<h3>Discord Toolbox</h3>

<div class="stb-tabs">
  <button class="stb-tab active" data-tab="collector">Attachments</button>
  <button class="stb-tab" data-tab="counter">24h Count</button>
  <button class="stb-tab" data-tab="profiler">Profiler</button>
</div>

<!-- Attachment Collector pane -->
<div class="stb-tab-pane active" data-pane="collector">
  <label class="stb-label" for="stb-channel">Channel ID</label>
  <input  class="stb-input" id="stb-channel"  placeholder="Channel ID" />

  <label class="stb-label" for="stb-userid">User ID</label>
  <input  class="stb-input" id="stb-userid" placeholder="e.g. 123456789012345678" />

  <label class="stb-label" for="stb-collector-maxscroll">Max scroll attempts</label>
  <input  class="stb-input" id="stb-collector-maxscroll" type="number"
          min="1" max="2000" value="300" />

  <div class="stb-btn-row">
    <button class="stb-btn" id="stb-collector-start">▶ Start</button>
    <button class="stb-btn" id="stb-collector-stop">■ Stop</button>
    <button class="stb-btn" id="stb-collector-export">↓ Export .txt</button>
  </div>

  <div class="stb-status" id="stb-collector-status">Ready.</div>
  <div id="stb-collector-counter"></div>
</div>

<!-- 24h Counter pane -->
<div class="stb-tab-pane" data-pane="counter">
  <label class="stb-label" for="stb-count-maxscroll">Max scroll attempts</label>
  <input class="stb-input" id="stb-count-maxscroll" type="number"
         min="1" max="2000" value="300" />

  <div class="stb-btn-row">
    <button class="stb-btn" id="stb-count">⏱ Count 24h</button>
    <button class="stb-btn" id="stb-count-stop">■ Stop</button>
  </div>

  <div class="stb-status" id="stb-count-status">Ready.</div>
  <div id="stb-count-result"></div>
</div>

<!-- Profiler pane -->
<div class="stb-tab-pane" data-pane="profiler">
  <div class="stb-subhead">Phase A — harvest users</div>
  <label class="stb-label" for="stb-profiler-maxscroll">Max scroll attempts</label>
  <input class="stb-input" id="stb-profiler-maxscroll" type="number"
         min="1" max="2000" value="300" />
  <div class="stb-btn-row">
    <button class="stb-btn" id="stb-profiler-startA">▶ Run A</button>
    <button class="stb-btn" id="stb-profiler-stopA">■ Stop</button>
    <button class="stb-btn" id="stb-profiler-exportA">↓ Export A</button>
  </div>

  <div class="stb-subhead">Phase B — scrape profiles</div>
  <div class="stb-btn-row">
    <button class="stb-btn" id="stb-profiler-startB">▶ Run B</button>
    <button class="stb-btn" id="stb-profiler-stopB">■ Stop</button>
    <button class="stb-btn" id="stb-profiler-exportB">↓ Export B</button>
  </div>

  <div class="stb-status" id="stb-profiler-status">Ready.</div>
  <div id="stb-profiler-counter"></div>
</div>

<!-- Shared scroll-speed slider (applies to both features) -->
<div class="stb-shared">
  <label class="stb-label" for="stb-speed">
    Scroll speed delay: <span id="stb-speed-val"></span>ms
  </label>
  <input class="stb-input" id="stb-speed" type="range"
         min="100" max="2000" step="50"
         style="padding:0; cursor:pointer; margin-bottom:0;" />
</div>
`;
