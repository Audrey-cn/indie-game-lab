export function installRaceTerminalStyle() {
  if (document.getElementById("lunar-race-style")) return;
  const style=document.createElement("style");
  style.id="lunar-race-style";
  style.textContent=`
    :is(#race-hud,#race-podium-backdrop,#race-kd-cinematic) {
      --race-paper:#e5e7e7; --race-quiet:#adb8bc; --race-line:#87989d65;
      --race-brass:#d7ae76; --race-glass:#11191fe8;
      --race-mono: ui-monospace,"SF Mono",Consolas,"PingFang SC",monospace;
      color:var(--race-paper); font-family:var(--race-mono);
    }
    body[data-mission="race"] #speed-lines-fx{display:none;}
    #race-hud { position:fixed;inset:0;z-index:68;pointer-events:none; }
    #race-hud[hidden],#race-podium-backdrop[hidden]{display:none!important;}
    .race-top-left,.race-top-right {
      position:absolute;top:max(12px, env(safe-area-inset-top));
      display:flex;gap:8px;align-items:start;
    }
    .race-top-left{left:max(14px, env(safe-area-inset-left));flex-wrap:wrap;}
    .race-top-right{right:max(14px, env(safe-area-inset-right));flex-direction:column;align-items:end;}
    :is(.race-pos-badge,.race-lap-pill,.race-minimap,.race-bottom-dash,.race-status-toast,
        .race-live-badge,.race-rival-alert,.race-finish-wreath,.race-shock-prompt,.race-kd-stamp) {
      border:1px solid var(--race-line);background:var(--race-glass);
    }
    .race-pos-badge{display:flex;align-items:baseline;gap:5px;padding:7px 10px;border-top-color:var(--race-brass);}
    .race-pos-num{font-size:28px;font-weight:760;line-height:1;min-width:3ch;}
    .race-pos-sub{font-size:11px;color:var(--race-quiet);}
    .race-lap-pill{padding:6px 9px;display:grid;gap:4px;max-width:215px;}
    .race-lap-pill span:first-child{font-size:9px;letter-spacing:.07em;color:var(--race-quiet);}
    .race-lap-pill strong{font-size:14px;line-height:1;font-weight:650;}
    :is(#race-hud,#race-podium-backdrop) button {
      pointer-events:auto;min-height:34px;border:1px solid var(--race-line);
      background:#151d23eb;color:var(--race-paper);cursor:pointer;font-family:var(--race-mono);
      box-shadow:none;text-shadow:none; border-radius:0;
    }
    :is(#race-hud,#race-podium-backdrop) button:not(:disabled):is(:hover,:focus-visible,[data-kb-focus="true"]) {
      border-color:var(--race-brass);color:#f8e9d2;background:#29251e;
    }
    :is(.race-map-switch-btn,.race-quit-btn){padding:5px 10px;font-size:11px;}
    .race-minimap{width:114px;height:114px;border-top-color:#a9babf;background:#091116e8;}
    .race-center-banner{
      position:absolute;top:23%;left:50%;transform:translateX(-50%);padding:7px 15px;
      font-size:clamp(15px,2.9vw,30px);letter-spacing:.1em;font-weight:650;
      background:#0f151be8;border-top:1px solid var(--race-brass);opacity:0;
      font-variant-numeric:tabular-nums;white-space:nowrap;
    }
    :is(.race-status-toast,.race-live-badge,.race-rival-alert,.race-shock-prompt,.race-finish-wreath){
      position:absolute;left:50%;transform:translateX(-50%);
      width:max-content;max-width:min(90vw,560px);text-align:center;
      padding:5px 11px;font-size:11px;line-height:1.4;opacity:0;
    }
    .race-status-toast{top:13%;}
    .race-live-badge{bottom:116px;}
    .race-rival-alert{bottom:148px;color:var(--race-brass);}
    .race-shock-prompt{top:33%;color:var(--race-brass);}
    .race-finish-wreath{top:23%;border-top-color:var(--race-brass);padding:14px 24px;}
    .race-finish-wreath strong{display:block;font-size:clamp(16px,3vw,31px);font-weight:650;letter-spacing:.10em;}
    .race-finish-wreath span{color:var(--race-quiet);display:block;margin-top:5px;font-size:10px;}
    :is(.race-status-toast,.race-live-badge,.race-rival-alert,.race-shock-prompt,.race-finish-wreath)[data-show="true"]{opacity:1;}
    #race-hud:has(.race-finish-wreath[data-show="true"]) :is(.race-live-badge,.race-rival-alert,.race-status-toast){opacity:0;}
    #race-kd-cinematic{position:fixed;inset:0;z-index:67;pointer-events:none;opacity:0;}
    #race-kd-cinematic[data-active="true"]{opacity:1;}
    .race-kd-bar-top,.race-kd-bar-bot{position:absolute;left:0;right:0;height:20px;background:#10171bf4;}
    .race-kd-bar-top{top:0;border-bottom:1px solid #82949770;}
    .race-kd-bar-bot{bottom:0;border-top:1px solid #82949770;}
    .race-kd-stamp{position:absolute;top:18%;left:50%;transform:translateX(-50%);padding:7px 13px;text-align:center;}
    .race-kd-stamp strong{display:block;font-size:clamp(13px,2vw,21px);color:var(--race-brass);}
    .race-kd-stamp span{font-size:10px;color:var(--race-quiet);}
    #race-kd-cinematic[data-active="true"] ~ #race-hud :is(.race-status-toast,.race-live-badge,.race-rival-alert){opacity:0;}

    .race-bottom-dash{
      position:absolute;right:max(14px,env(safe-area-inset-right));bottom:max(13px,env(safe-area-inset-bottom));
      width:min(386px,90vw);padding:9px 13px;border-top-color:#91a0a5;
      display:grid;gap:6px;
    }
    .race-dash-head,.race-speed-box{display:flex;align-items:baseline;gap:7px;}
    .race-dash-head{justify-content:space-between;}
    .race-speed-val{font-size:29px;font-weight:760;line-height:.94;font-variant-numeric:tabular-nums;min-width:3ch;}
    .race-speed-unit,.race-slope-tag,.race-nitro-state,.race-gear-pill{font-size:10px;color:var(--race-quiet);}
    .race-gear-pill{padding:2px 4px;border:1px solid var(--race-line);}
    .race-nitro-state:is([data-active="nitro"],[data-active="shock"],[data-ready="shock"]){color:var(--race-brass);}
    .race-nitro-track{position:relative;height:5px;border:1px solid var(--race-line);background:#070d10;}
    .race-nitro-fill{width:45%;height:100%;background:#95aab4;}
    .race-nitro-fill:is([data-tier="shock-on"],[data-tier="shock-ready"]){background:#cba46c;}
    .race-nitro-thresh{position:absolute;left:70%;height:7px;top:-2px;border-left:1px solid #f2d4a3;}
    .race-controls-hint{display:flex;flex-wrap:wrap;gap:3px 10px;font-size:9px;color:var(--race-quiet);}

    .race-mobile-btns{display:none;position:absolute;right:max(13px,env(safe-area-inset-right));bottom:108px;gap:6px;}
    body[data-input="touch"] .race-mobile-btns{display:flex;}
    .race-touch-btn{width:52px;height:48px;font-size:9px;touch-action:none;}
    .race-touch-btn.shock:not(:disabled){border-color:var(--race-brass);color:var(--race-brass);}
    .race-touch-btn:disabled{opacity:.42;cursor:not-allowed;}

    #race-podium-backdrop{
      position:fixed;inset:0;z-index:145;background:#05090ccc;
      display:grid;place-items:center;padding:clamp(12px,3vw,32px);overflow:auto;
      backdrop-filter:blur(6px);overscroll-behavior:contain;
    }
    .race-podium-card{
      box-sizing:border-box;width:min(835px,100%);max-height:100%;overflow:auto;
      display:grid;gap:15px;text-align:start;padding:clamp(15px,3vw,26px);
      background:var(--race-glass);border:1px solid var(--race-line);border-top-color:#adbdc0;
    }
    .race-terminal-heading{display:grid;gap:7px;}
    .race-terminal-heading h2{font-size:clamp(19px,3vw,29px);margin:0;font-weight:720;}
    .race-kicker{font-size:10px;letter-spacing:.15em;color:var(--race-quiet);}
    .race-terminal-help,.race-terminal-summary{font-size:11px;line-height:1.45;color:var(--race-quiet);}
    .race-podium-rank{font-size:clamp(23px,4vw,39px);font-weight:650;color:var(--race-paper);}
    .race-podium-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;}
    .race-podium-stat{display:grid;gap:5px;padding:8px 9px;border:1px solid var(--race-line);background:#172128c0;}
    .race-podium-stat span{font-size:10px;color:var(--race-quiet);}
    .race-podium-stat strong{font-size:14px;white-space:nowrap;}
    .race-podium-stat:last-child strong{color:var(--race-brass);}
    .race-podium-actions,.race-map-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}
    .race-map-actions{justify-content:space-between;}
    .race-podium-actions button{padding:7px 10px;}
    .race-podium-actions .primary{border-color:#998361;background:#29251e;color:#f0d9b8;}
    .race-map-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;}
    .race-map-card{display:grid;align-content:space-between;gap:10px;text-align:start;padding:11px 12px;min-width:0;}
    .race-map-index{font-size:10px;color:var(--race-quiet);font-weight:600;letter-spacing:.10em;}
    .race-map-title{font-size:15px;font-weight:700;display:block;margin:4px 0;}
    .race-map-note{font-size:10px;line-height:1.5;color:var(--race-quiet);display:block;}
    .race-map-action{border-top:1px solid var(--race-line);padding-top:7px;color:var(--race-quiet);font-size:10px;}
    .race-map-card[data-kb-focus="true"] .race-map-action{color:var(--race-brass);}
    @media (max-width:640px) {
      .race-map-grid{grid-template-columns:1fr;}
      .race-top-left{max-width:calc(100% - 114px);gap:5px;}
      .race-lap-pill{max-width:128px;}
      .race-minimap{width:74px;height:74px;}
      .race-podium-stats{grid-template-columns:repeat(2,minmax(0,1fr));}
      .race-bottom-dash{width:min(260px,88vw);padding:8px;}
      .race-nitro-state{font-size:9px;}
      .race-controls-hint{display:none;}
      .race-mobile-btns{bottom:max(86px,calc(env(safe-area-inset-bottom) + 72px));}
      .race-live-badge{bottom:142px;}
      .race-rival-alert{bottom:171px;}
    }
    @media (max-height:450px) {
      .race-minimap{width:70px;height:70px;}
      .race-podium-card{gap:8px;}
      .race-controls-hint{display:none;}
      .race-center-banner{top:26%;}
      .race-finish-wreath{top:31%;}
    }
  `;
  document.head.append(style);
}
