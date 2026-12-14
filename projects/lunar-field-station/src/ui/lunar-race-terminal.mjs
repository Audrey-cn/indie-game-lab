export function installRaceTerminalStyle() {
  if (document.getElementById("lunar-race-style")) return;
  const style = document.createElement("style");
  style.id = "lunar-race-style";
  style.textContent = `
    body[data-mission="race"] #speed-lines-fx { display:none; }
    body[data-mission="race"] .controls { background:none;border:0;box-shadow:none; }
    body[data-mission="race"] .joystick {
      background:radial-gradient(transparent 42%,#09162255 44%,transparent 49%);
      box-shadow:none;border-color:#d8e2ec9c;
    }
    body[data-mission="race"] .joystick-puck { background:#131e2b8c;box-shadow:none; }
    #race-hud {
      --race-left:max(var(--visor-safe,16px),calc(env(safe-area-inset-left) + 8px));
      --race-right:max(var(--visor-safe,16px),calc(env(safe-area-inset-right) + 8px));
      --race-top:max(16px,calc(env(safe-area-inset-top) + 7px));
      --race-floor:max(16px,calc(env(safe-area-inset-bottom) + 7px));
      position:fixed;inset:0;z-index:68;pointer-events:none;
      color:var(--visor-ink);font-family:var(--visor-mono);text-shadow:var(--visor-shadow);
      font-variant-numeric:tabular-nums;
    }
    #race-hud[hidden],#race-podium-backdrop[hidden] { display:none!important; }
    .race-top-left,.race-top-right {
      position:absolute;top:var(--race-top);display:flex;gap:12px;align-items:start;
    }
    .race-top-left { left:var(--race-left);max-width:calc(100% - 150px); }
    .race-top-right { right:var(--race-right);flex-direction:column;align-items:end; }
    .race-pos-badge {
      display:grid;grid-template-columns:auto auto;align-items:baseline;gap:1px 4px;
      border-inline-start:1px solid var(--visor-accent);padding-inline:9px 2px;
    }
    .race-micro-label { grid-column:1/-1;color:var(--visor-muted);font-size:9px;letter-spacing:.14em; }
    .race-pos-num { font-size:clamp(27px,4vw,45px);font-weight:690;line-height:1;white-space:nowrap; }
    .race-pos-sub { font-size:10px;color:var(--visor-muted);white-space:nowrap; }
    .race-lap-pill { padding:3px 0 4px;border-top:var(--visor-fine);display:grid;gap:4px;min-inline-size:0; }
    .race-lap-pill span:first-child { font-size:9px;letter-spacing:.08em;color:var(--visor-muted); }
    .race-lap-pill strong { font-size:clamp(16px,2vw,23px);line-height:1;font-weight:560;white-space:nowrap; }
    #race-hud button {
      pointer-events:auto;min-height:44px;background:transparent;color:var(--visor-ink);
      border:0;border-inline-start:var(--visor-fine);border-radius:0;
      box-shadow:none;text-shadow:var(--visor-shadow);font-family:var(--visor-mono);
    }
    #race-hud button:not(:disabled):is(:hover,:focus-visible) { border-color:var(--visor-accent);color:var(--visor-accent);background:#ffd19315; }
    :is(.race-map-switch-btn,.race-quit-btn) { padding:5px 9px;font-size:11px; }
    .race-minimap {
      width:108px;height:108px;border-radius:50%;border:var(--visor-fine);
      background:radial-gradient(circle,transparent 49%,#b9d0e029 50%,transparent 51%);
    }
    .race-message-lane {
      position:absolute;top:22%;left:50%;transform:translateX(-50%);
      inline-size:max-content;max-inline-size:min(72vw,500px);text-align:center;
      display:grid;justify-items:center;gap:4px;pointer-events:none;
    }
    .race-center-banner {
      grid-row:1;font-size:clamp(15px,2.9vw,30px);letter-spacing:.09em;
      font-weight:640;color:var(--visor-ink);opacity:0;text-wrap:balance;
    }
    :is(.race-status-toast,.race-live-badge,.race-rival-alert,.race-shock-prompt,.race-finish-wreath) {
      inline-size:fit-content;max-inline-size:100%;font-size:11px;line-height:1.35;
      padding:2px 5px;display:none;
    }
    :is(.race-status-toast,.race-live-badge,.race-rival-alert,.race-shock-prompt,.race-finish-wreath)[data-show="true"] { display:block; }
    :is(.race-rival-alert,.race-shock-prompt) { color:var(--visor-accent); }
    .race-finish-wreath { border-top:1px solid var(--visor-accent);padding:7px 15px; }
    .race-finish-wreath strong { display:block;font-size:clamp(17px,3vw,31px);font-weight:650;letter-spacing:.09em; }
    .race-finish-wreath span { color:var(--visor-muted);display:block;margin-top:4px;font-size:10px; }
    #race-hud:has(.race-finish-wreath[data-show="true"]) :is(.race-live-badge,.race-rival-alert,.race-status-toast,.race-shock-prompt,.race-center-banner) { display:none; }
    #race-kd-cinematic { position:fixed;inset:0;z-index:67;pointer-events:none;opacity:0;color:var(--visor-ink);text-shadow:var(--visor-shadow); }
    #race-kd-cinematic[data-active="true"] { opacity:1; }
    .race-kd-bar-top,.race-kd-bar-bot { position:absolute;left:0;right:0;height:12px;background:linear-gradient(#080c0fde,transparent); }
    .race-kd-bar-top { top:0; }
    .race-kd-bar-bot { bottom:0;transform:rotate(180deg); }
    .race-kd-stamp { position:absolute;top:55%;left:50%;transform:translateX(-50%);padding:5px 8px;text-align:center;border-top:var(--visor-fine);font-family:var(--visor-mono);max-width:90vw; }
    .race-kd-stamp strong { display:block;font-size:clamp(13px,2vw,20px);color:var(--visor-accent); }
    .race-kd-stamp span { font-size:10px;color:var(--visor-muted); }
    body:has(#race-kd-cinematic[data-active="true"]) .race-message-lane { visibility:hidden; }
    .race-bottom-dash {
      position:absolute;right:var(--race-right);bottom:var(--race-floor);
      width:min(355px,88vw);display:grid;gap:7px;
    }
    .race-dash-head,.race-speed-box { display:flex;align-items:baseline;gap:7px; }
    .race-dash-head { justify-content:space-between; }
    .race-speed-val { font-size:clamp(34px,5vw,57px);font-weight:650;line-height:.92;min-width:3ch; }
    :is(.race-speed-unit,.race-slope-tag,.race-nitro-state,.race-gear-pill) { font-size:10px;color:var(--visor-muted); }
    .race-slope-tag { white-space:nowrap; }
    .race-gear-pill { border-inline-start:var(--visor-fine);padding-inline-start:5px; }
    .race-nitro-state:is([data-active="nitro"],[data-active="shock"],[data-ready="shock"]) { color:var(--visor-accent); }
    .race-nitro-track {
      position:relative;height:4px;background:#8cadea29;box-shadow:0 0 0 1px #080d13b5;
    }
    .race-nitro-fill { width:45%;height:100%;background:#c6d8e4; }
    .race-nitro-fill:is([data-tier="shock-on"],[data-tier="shock-ready"]) { background:var(--visor-accent); }
    .race-nitro-thresh { position:absolute;left:70%;height:8px;top:-2px;border-left:1px solid var(--visor-accent); }
    .race-controls-hint { display:flex;flex-wrap:wrap;gap:3px 10px;font-size:9px;color:var(--visor-muted); }

    .race-controls-hint span:last-child { white-space:nowrap; }

    .race-mobile-btns { display:none;position:absolute;right:var(--race-right);bottom:calc(var(--race-floor) + 64px);gap:6px; }
    body[data-input="touch"] .race-mobile-btns { display:flex; }
    body[data-input="touch"] .race-controls-hint { display:none; }
    body[data-input="touch"] .race-bottom-dash { width:min(230px,calc(100% - (var(--joystick-size, 94px) + 42px))); }
    #race-hud .race-touch-btn {
      width:52px;height:48px;font-size:9px;touch-action:none;border:var(--visor-fine);
      background:#07101755;
    }
    #race-hud .race-touch-btn.shock:not(:disabled) { border-color:var(--visor-accent);color:var(--visor-accent); }
    #race-hud .race-touch-btn:disabled { opacity:.58;cursor:not-allowed; }

    #race-podium-backdrop {
      position:fixed;inset:0;z-index:145;display:grid;place-items:center;
      grid-template-rows:minmax(0,1fr);grid-template-columns:minmax(0,1fr);
      padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right))
              max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));
      overscroll-behavior:contain;
    }
    .race-podium-card { display:grid;gap:clamp(9px,2.4vmin,20px);text-align:start; }
    .race-terminal-heading { display:grid;gap:3px; }
    .race-terminal-heading h2 { margin-bottom:4px; }
    .race-terminal-help,.race-terminal-summary { font-size:11px;line-height:1.45;color:var(--visor-muted); }
    .race-podium-card .race-podium-rank { font-size:clamp(26px,6vmin,46px);font-variant-numeric:tabular-nums; }
    .race-podium-stats { display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0; }
    .race-podium-stat { display:grid;gap:5px;padding:8px;border-top:var(--visor-fine);border-bottom:var(--visor-fine); }
    .race-podium-stat + .race-podium-stat { border-inline-start:var(--visor-fine); }
    .race-podium-stat span { font-size:10px;color:var(--visor-muted); }
    .race-podium-stat strong { font:620 14px/1.2 var(--visor-mono); }
    .race-podium-stat:last-child strong { color:var(--visor-accent); }
    .race-podium-actions,.race-map-actions { display:flex;flex-wrap:wrap;gap:8px;align-items:center; }
    .race-map-actions { justify-content:space-between; }
    .race-map-grid { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px; }
    .race-map-grid .race-map-card { display:grid;align-content:space-between;gap:10px;text-align:start;padding:10px 11px;min-width:0; }
    .race-map-index { font:550 9px/1.2 var(--visor-mono);color:var(--visor-muted);letter-spacing:.1em; }
    .race-map-title { font-size:15px;font-weight:640;display:block;margin:4px 0; }
    .race-map-note { font-size:11px;line-height:1.4;color:var(--visor-muted);display:block; }
    .race-map-action { border-top:var(--visor-fine);padding-top:6px;color:var(--visor-muted);font:500 9px/1.2 var(--visor-mono); }
    .race-map-card[data-kb-focus="true"] .race-map-action { color:var(--visor-accent); }
    @media (max-width:640px) {
      .race-top-left { flex-wrap:wrap;gap:6px; }
      .race-map-switch-btn { flex-basis:100%; }
      .race-minimap { width:72px;height:72px; }
      .race-map-grid { grid-template-columns:1fr; }
      .race-podium-stats { grid-template-columns:repeat(2,minmax(0,1fr)); }
      .race-podium-stat:nth-child(3) { border-inline-start:0; }
      .race-podium-stat:nth-child(n + 3) { border-top:0; }
      .race-bottom-dash { width:min(253px,88vw); }
      .race-controls-hint { display:none; }
    }
    @media (max-height:450px) {
      #race-hud { --race-top:max(9px,env(safe-area-inset-top));--race-floor:max(10px,env(safe-area-inset-bottom)); }
      .race-minimap { width:65px;height:65px; }
      .race-top-right { gap:5px; }
      .race-controls-hint { display:none; }
      .race-speed-val { font-size:34px; }
      .race-message-lane { top:27%; }
    }
  `;
  document.head.append(style);
}
