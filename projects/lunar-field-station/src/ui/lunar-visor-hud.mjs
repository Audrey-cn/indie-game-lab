// Angles are clockwise from -Z, matching the north-up radar and forward (-sin yaw, -cos yaw).
const degrees = 180 / Math.PI;
const wrap = angle => ((angle % 360) + 360) % 360;
export const signedBearing = (bearing, heading) => wrap(bearing - heading + 180) - 180;
const span = 75;

export function compassFrame(state, crystals, relics) {
  const heading = wrap(-state.yaw * degrees);
  const ticks = [], markers = [];
  for (let i = Math.ceil((heading - span) / 5) * 5; i <= heading + span; i += 5) {
    const bearing = wrap(i);
    const label = bearing % 90 === 0 ? "NESW"[bearing / 90] : bearing % 30 === 0 ? String(bearing) : "";
    ticks.push({offset: i - heading, label, long: bearing % 15 === 0});
  }
  function mark(kind, x, z) {
    const dx = x - state.x, dz = z - state.z;
    const distance = Math.hypot(dx, dz);
    const offset = distance < .05 ? 0 : signedBearing(Math.atan2(dx, -dz) * degrees, heading);
    markers.push({kind, offset, distance});
  }
  mark("base", 0, 0);
  crystals.forEach(({x,z}, i) => { if (!(state.mask & (1 << i))) mark("sample", x, z); });
  for (const r of relics) if (r.revealed && !r.collected) mark("relic", r.x, r.z);
  return {heading, ticks, markers};
}

// One narrow canvas, no new WebGL objects or RAF. CSS controls the physical width;
// the backing store only changes on a resize. The existing radar clock drives redraws.
export function createVisorCompass(canvas, t) {
  const ctx = canvas.getContext("2d");
  const root = document.body;
  const ink = getComputedStyle(root);
  const token = key => ink.getPropertyValue("--visor-" + key).trim();
  const white = token("ink"), amber = token("accent"), font = token("mono");
  const colors = {base:amber, sample:"#b6ecf7", relic:"#e1d0ff"};
  let width = 0;
  new ResizeObserver(([entry]) => {
    width = Math.round(entry.contentRect.width);
    if (!width) return;
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(62 * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }).observe(canvas);
  return (state, crystals, relics) => {
    if (!width) return;
    const {heading, ticks, markers} = compassFrame(state, crystals, relics);
    const cx = width / 2;
    const head = String(Math.round(heading) % 360).padStart(3, "0") + "°";
    const names = {base:t("基地","BASE"), sample:t("晶样","ORE"), relic:t("遗迹","SITE")};
    const aria = t("车头方位 ","Heading ") + head;
    if (canvas.getAttribute("aria-label") !== aria) canvas.setAttribute("aria-label", aria);
    ctx.clearRect(0, 0, width, 62);
    ctx.textAlign = "center";
    ctx.fillStyle = amber;
    ctx.font = "600 13px " + font;
    ctx.fillText(head, cx, 12);
    ctx.fillStyle = "#f0f8ff88";
    ctx.fillRect(0, 35, width, 1);
    for (const {offset, label, long} of ticks) {
      const x = Math.round(cx + offset / span * (cx-6));
      const h = label ? 9 : long ? 6 : 3;
      const cardinal = label.length === 1;
      ctx.fillStyle = cardinal ? white : "#d3e0e5c7";
      ctx.fillRect(x, 35 - h, 1, h);
      if (label && x > 10 && x < width - 10) {
        ctx.font = (cardinal ? "bold 12px " : "10px ") + font;
        ctx.fillText(label, x, 24);
      }
    }
    ctx.fillStyle = amber;
    ctx.fillRect(Math.round(cx)-1, 27, 2, 13);
    // Keep all visible direction ticks. Label the nearest representative of each class
    // and pin off-scale contacts to a directional endpoint instead of wrapping behind.
    const occupied = [], labeled = new Set();
    for (const {kind, distance, offset} of markers.sort((a,b)=>a.distance-b.distance)) {
      const edge = Math.abs(offset)>span;
      const x = Math.round(cx + Math.max(-1,Math.min(1,offset/span)) * (cx-6));
      ctx.fillStyle = colors[kind];
      if (!edge) ctx.fillRect(x-1, 38, 2, 5);
      const label = (edge && offset<0 ? "‹ " : "") + names[kind] + (edge && offset>0 ? " ›" : "");
      ctx.font = "600 10px " + font;
      const half = Math.ceil(ctx.measureText(label).width/2)+4;
      const at = Math.max(half, Math.min(width-half,x));
      if (labeled.has(kind) || occupied.some(box => at+half > box[0] && at-half < box[1])) continue;
      ctx.fillText(label, at, 56);
      occupied.push([at-half,at+half]);
      labeled.add(kind);
    }
  };
}
