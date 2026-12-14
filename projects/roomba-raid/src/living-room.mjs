// Midnight Apartment • 2D illustration plates, in world units. Each stamp has
// one fixed-size backing surface for every run, seed, viewport and device DPR.
// The render pass owns the bitmaps, never the room's RNG, progress or geometry.
const INK = "#160f2e";
const TAU = Math.PI * 2;

function bake(w, h, scale, paint) {
  let canvas;
  return () => {
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = Math.ceil(w * scale);
      canvas.height = Math.ceil(h * scale);
      const g = canvas.getContext("2d");
      g.scale(scale, scale);
      g.lineJoin = g.lineCap = "round";
      paint(g);
    }
    return canvas;
  };
}

function wash(g, x, y, x2, y2, ...colors) {
  const gradient = g.createLinearGradient(x, y, x2, y2);
  colors.forEach((c, i) => gradient.addColorStop(i / (colors.length - 1), c));
  return gradient;
}

function pool(g, x, y, rx, ry, color, alpha = 1) {
  g.save();
  g.translate(x, y);
  g.scale(rx, ry);
  g.globalAlpha *= alpha;
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, 1);
  glow.addColorStop(0, color);
  glow.addColorStop(1, color + "00");
  g.fillStyle = glow;
  g.fillRect(-1, -1, 2, 2);
  g.restore();
}

function path(g, d, fill, edge, width = 2) {
  const p = new Path2D(d);
  if (fill) { g.fillStyle = fill; g.fill(p); }
  if (edge) { g.lineWidth = width; g.strokeStyle = edge; g.stroke(p); }
  return p;
}

function box(g, x, y, w, h, r, fill, edge, width) {
  return path(g, `M${x+r} ${y}h${w-2*r}q${r} 0 ${r} ${r}v${h-2*r}q0 ${r} -${r} ${r}h-${w-2*r}q-${r} 0 -${r} -${r}v-${h-2*r}q0 -${r} ${r} -${r}Z`, fill, edge, width);
}

function oval(g, x, y, rx, ry, fill, edge, width = 2) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, TAU);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (edge) { g.lineWidth = width; g.strokeStyle = edge; g.stroke(); }
}

function ring(g, r, color, width, portion = 1) {
  g.beginPath();
  g.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + TAU * portion);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}

function star(g, x, y, size, color) {
  g.save();
  g.translate(x, y);
  g.scale(size, size);
  path(g, "M0 -1.3Q.1 -.1 1 0Q.1 .1 0 1.3Q-.1 .1 -1 0Q-.1 -.1 0 -1.3", color);
  g.restore();
}

// The plank joints are staggered; each plank has a slightly different knot
// and long tapered fibres. Angle the *pattern*, not the playable geometry.
// The transform maps (512,256) → (576,0), (-512,1024) → (0,1152):
// seamless edges without sampling a rotated floor every frame.
const walnut = bake(576, 1152, 1, g => {
  g.fillStyle = "#14132f";
  g.fillRect(0, 0, 576, 1152);
  g.transform(.9, -.45, .45, .9, 0, 0);
  for (let j = 0; j < 20; j++) {
    for (let i = -3; i < 2; i++) {
      g.save();
      g.translate(i * 256 + (j % 4 * 117) % 256, j * 64);
      const n = (j % 4) * 2 + (i + 4) % 2;
      const top = ["#373563", "#3e3c6e", "#30335f", "#373e70", "#383660"][n % 5];
      g.fillStyle = wash(g, 0, 0, 18, 80, top, "#252445");
      g.fillRect(1, 1, 254, 62);
      path(g, "M3 62V2H254", null, "#bcb4ff32", 1.5);
      const x = 43 + (n * 53) % 158, y = 12 + (n * 17) % 37;
      oval(g, x, y, 10, 2, "#100d293b");
      for (let k = -2; k <= 2; k++) {
        if (!k) continue;
        const dy = k * 4;
        path(g, `M6 ${y+dy}Q${x-30} ${y+dy} ${x-18} ${y+dy*1.3}t40 0 T247 ${y+dy}`, null, "#18132e38", 1.2);
      }
      path(g, `M15 8l${n*4+29} 1M230 49l-${n*5+23} -1`, null, "#b7cfff20", 1);
      g.restore();
    }
  }
});

// Knotted kilim: two bands of chevrons, interleaved weft, tassels and a
// quiet centre. The diagonals don't compete with pickups on the playable area.
function drawKilim(g) {
  g.translate(30, 10);
  box(g, -1, 5, 645, 443, 9, "#09092194");
  for (const side of [0, 640]) {
    g.save();
    g.translate(side, 0);
    if (side) g.scale(-1, 1);
    for (let i = 0; i < 53; i++) {
      const len = 14 + (i * 7) % 10, y = 10 + i * 8;
      path(g, `M1 ${y+1}q-8 2 -${len} ${i%5}m${len} -1l-${len-2} -3`, null, "#5d3a54", 4);
      path(g, `M0 ${y}q-8 2 -${len} ${i%5}m${len} -1l-${len-2} -3`, null, "#e7b685", 1.6);
      oval(g, -4, y, 3, 2.6, "#bb745e");
    }
    g.restore();
  }
  box(g, 0, 0, 640, 440, 7, wash(g, 12, 4, 500, 490, "#a65069", "#783554", "#522e53"), "#381e3e", 3);
  box(g, 6, 6, 628, 428, 5, null, "#cb806d", 3);
  box(g, 12, 12, 616, 416, 4, null, "#502344", 4);
  box(g, 37, 37, 566, 366, 4, wash(g, 0, 57, 0, 399, "#693458", "#512947", "#663657"), "#ebac75", 3);
  box(g, 44, 44, 552, 352, 3, null, "#b55e61", 3);
  for (const [x, y, rot, count] of [[20, 24, 0, 20], [20, 416, 0, 20], [24, 40, Math.PI/2, 12], [616, 40, Math.PI/2, 12]]) {
    g.save(); g.translate(x, y); g.rotate(rot);
    for (let n = 0; n < count; n++) {
      path(g, "M1 0L15 -9L29 0L15 9Z", n % 2 ? "#612549" : "#3a3358", "#e7a374", 1.6);
      path(g, "M10 0L15 -4L20 0L15 4Z", "#e59575");
      g.translate(30, 0);
    }
    g.restore();
  }
  for (let j = 0; j < 5; j++) for (let i = 0; i < 7; i++) {
    g.save(); g.translate(88 + i * 77, 80 + j * 70);
    path(g, "M-31 0L0 -26L31 0L0 26Z", null, "#db837229", 2);
    path(g, "M0 -15L5 -4L18 0L5 4L0 15L-5 4L-18 0L-5 -4Z", "#ce75613b");
    g.restore();
  }
  for (let y = 2; y < 440; y += 3) {
    g.fillStyle = y % 2 ? "#ffccac13" : "#1b102d29";
    g.fillRect(2, y, 636, 1);
  }
  for (let x = 2; x < 640; x += 5) {
    g.fillStyle = "#d9b7ff0d";
    g.fillRect(x, 1, 1, 438);
  }
}

// Cool oblique transom projection, with a plant's silhouette in the sill.
function drawMoonlight(g) {
  pool(g, 395, 122, 290, 430, "#6ba5ff", .47);
  g.transform(1, .1, -.49, 1, 280, -20);
  const beam = wash(g, 0, 0, 0, 493, "#a9eaff86", "#7ed8ff73", "#75b9ff45", "#7ecaff00");
  g.fillStyle = beam;
  for (let p = 0; p < 3; p++) {
    g.fillRect(p * 111, -14, 100, 145);
    g.fillRect(p * 111, 148, 100, 210);
    g.fillRect(p * 111, 377, 100, 118);
  }
  path(g, "M4 151H98M114 151H201M225 151H321", null, "#c8f0ffa6", 2);
  g.translate(302, 45);
  for (let i = 0; i < 7; i++) {
    g.rotate(.47);
    path(g, "M0 0Q-18 43 -7 66Q5 80 0 111Q26 57 0 0Z", "#29264d49");
  }
}

// Rug and mullions share the same fixed world placement across all layouts.
const rugAndLight = bake(880, 814, 1, g => {
  g.save(); g.translate(0, 350); drawKilim(g); g.restore();
  g.save(); g.translate(200, 0); drawMoonlight(g); g.restore();
});

// Cheap additive passes: paint the two soft spill shapes once and pulse
// their opacity. The screen and reading lamp still follow their own furniture.
const lampSpill = bake(252, 291, 1, g => pool(g, 126, 145.5, 126, 145.5, "#ff8844"));
const screenSpill = bake(296, 144, 1, g => {
  g.scale(.5, .5);
  g.translate(296, 268);
  pool(g, 0, 0, 295, 268, "#36dbff", .55);
  path(g, "M-133 0L-199 -183H212L133 0Z", wash(g, 0, -183, 0, 0, "#34edff00", "#51ddff80"));
  path(g, "M-112 0L-151 -160H-105L-93 0ZM20 0L35 -136H53L39 0Z", wash(g, 0, -160, 0, 0, "#87faff00", "#a3f9ff54"));
});

let woodPattern;
export function drawLivingFloor(g, layout, time) {
  const { width, height } = layout;
  g.save();
  g.beginPath(); g.rect(0, 0, width, height); g.clip();
  woodPattern ??= g.createPattern(walnut(), "repeat");
  g.fillStyle = woodPattern;
  g.fillRect(0, 0, width, height);
  g.drawImage(rugAndLight(), 390, 0);
  g.restore();
  if (time != null) drawLivingSpills(g, layout, time);
}

// The ambient plate above can be tiled. Keep the two breathing overlays live.
export function drawLivingSpills(g, layout, time) {
  g.save();
  g.beginPath(); g.rect(0, 0, layout.width, layout.height); g.clip();
  const sofa = layout.obstacles.find(ob => ob.kind === "sofa");
  const lampX = sofa ? sofa.x + 102 : 641;
  // Seed 7 has no sofa; only a warm spill from outside the frame.
  g.globalAlpha = .46 + .055 * Math.sin(time * 1.5);
  g.drawImage(lampSpill(), lampX - 252, (sofa ? sofa.y + 30 : 43) - 291, 504, 582);
  const tv = layout.obstacles.find(ob => ob.kind === "tv");
  if (tv) {
    g.globalAlpha = .94 + .06 * Math.sin(time * 2.1);
    g.drawImage(screenSpill(), tv.x + tv.w / 2 - 296, tv.y - 268, 592, 288);
  }
  g.restore();
}

function pillow(g, x, y, tilt, light, dark) {
  g.save(); g.translate(x, y); g.rotate(tilt);
  const outline = "M-31 -30Q-13 -25 8 -28Q23 -30 30 -35Q26 -15 33 9L36 25Q15 21 -9 29Q-30 34 -33 29Q-25 8 -31 -30Z";
  oval(g, 3, 23, 33, 10, "#190f2d99");
  path(g, outline, wash(g, -8, -29, 11, 29, light, light, dark), INK, 3);
  path(g, "M-28 -26Q-20 -21 -24 12M-18 -24Q2 -20 25 -29M28 20L16 13", null, "#fff8da8e", 2.2);
  path(g, "M-30 27L-13 13L-18 23M28 -29L22 -14L18 -9M33 21L21 18L13 25", "#35154164");
  // Hand-embroidered crescent and little cross stitches.
  path(g, "M7 -15A15 15 0 1 0 16 7A14 14 0 0 1 7 -15Z", "#ffe4a1", "#633151", 1.5);
  star(g, 12, -6, 5, "#fff7c1");
  g.restore();
}

const settee = bake(494, 178, 2, g => {
  g.translate(6, 30);
  for (const x of [22, 425]) {
    box(g, x, 115, 29, 19, 4, wash(g, x, 117, x + 29, 117, "#743a38", "#34132c", "#120f29"), INK);
  }
  box(g, 3, 38, 474, 90, 24, wash(g, 0, 108, 0, 128, "#573062", "#2a173f"), INK, 4);
  path(g, "M8 85Q-1 7 20 4Q234 -1 462 3Q490 4 472 92Z", "#38204d", INK, 4);
  for (let i = 0; i < 3; i++) {
    g.save(); g.translate(24 + i * 144, 0);
    const back = path(g, "M0 57Q-7 9 4 3C23 -3 106 -1 138 2Q151 4 145 59Q66 68 0 57Z", wash(g, 0, 0, -3, 62, "#b278c6", "#7e498c", "#4a2864"), INK, 3.2);
    g.save(); g.clip(back);
    path(g, "M7 54C-3 4 11 6 33 5L129 7Q143 7 140 53", null, "#e9b0de96", 2.1);
    for (const x of [39, 103]) {
      g.save(); g.translate(x, 31);
      pool(g, 0, 0, 29, 20, "#3a124c", .65);
      path(g, "M-3 1L-19 11L-3 5L1 4L22 12L6 1L13 -12L0 -2L-17 -12Z", "#441c5659");
      oval(g, 0, 0, 4, 3.5, "#482052", "#be75ae", 1);
      g.restore();
    }
    g.restore();
    path(g, "M-2 71Q-1 53 10 54Q69 58 134 54Q145 51 144 70L146 94Q144 112 130 113Q63 117 10 113Q-3 111 -2 95Z", wash(g, 0, 50, 3, 117, "#4a254f", "#92559a", "#a568ae", "#723a80", "#482259"), INK, 3);
    path(g, "M4 93Q8 102 23 101Q77 103 131 100L140 96", null, "#f7bdedad", 2);
    path(g, "M5 71L12 85L10 72L25 65M143 87L127 94L139 92M41 56Q56 61 59 70Q57 63 51 57", "#2e173d88");
    g.restore();
  }
  for (const x of [0, 480]) {
    g.save(); g.translate(x, 0); if (x) g.scale(-1, 1);
    path(g, "M-1 43Q1 23 21 26Q42 28 38 53Q32 85 42 102Q45 122 26 124Q1 127 0 106Z", wash(g, 0, 65, 40, 66, "#84468b", "#b568ad", "#653569"), INK, 3.5);
    path(g, "M5 103Q17 97 38 102Q41 122 21 120Q2 122 5 103Z", "#512956");
    path(g, "M6 86L7 45Q9 29 25 33M8 104Q17 100 31 103", null, "#ffd5ef80", 2.5);
    g.restore();
  }
  // A striped knitted throw, sagging over the front rather than painted on.
  path(g, "M283 3Q321 -6 376 5C382 30 363 46 377 77L388 122Q376 131 357 128Q327 123 295 133C286 112 303 99 291 75Q274 43 283 3Z", wash(g, 285, 0, 392, 0, "#354267", "#5192a1", "#326078", "#5fa2ac", "#284069"), INK, 3);
  for (const y of [12, 18, 100, 111, 117]) {
    path(g, `M${y > 50 ? 298 : 285} ${y}q24 -7 48 -1t34 0`, null, "#f5cc91ca", y === 111 ? 5 : 2);
  }
  for (let i = 0; i < 16; i++) {
    path(g, `M${297 + i * 5.5} ${127 - 3 * Math.sin(i / 3)}l${(i%3)-1} ${4+(i%4)}`, null, "#9cbdc6", 2.6);
  }
  path(g, "M297 22C283 63 316 65 310 97M345 5Q337 44 345 65M372 78Q368 57 370 36", null, "#9bfff188", 2.2);
  pillow(g, 167, 65, -.24, "#ffaf82", "#b3415c");
  pillow(g, 393, 66, .27, "#99c2ff", "#48529a");
  pool(g, 365, 24, 144, 140, "#6cc9ff", .23);
  pool(g, 89, 27, 127, 114, "#ff9349", .43);
  // Brass clip-on reading lamp, linen panels and a weighted pull cord.
  path(g, "M69 22V4Q69 -8 84 -8H104", null, INK, 9);
  path(g, "M68 21V5Q68 -9 84 -9H105", null, "#da9060", 4);
  path(g, "M117 11V36", null, "#713650", 2.6);
  oval(g, 117, 36, 3, 4, "#ffd272", INK, 1.3);
  path(g, "M75 12L86 -19Q101 -26 117 -19L130 12Z", wash(g, 0, -22, 0, 14, "#da614a", "#ffab56", "#ffed9e"), INK, 3);
  path(g, "M91 -17L85 10M100 -18L99 8M111 -18L116 10", null, "#fff1a398", 2);
  oval(g, 102, 12, 28, 6, "#ffdf74", "#6d342f", 2);
  oval(g, 102, 13, 21, 4, "#fffbd2");
  pool(g, 102, 15, 54, 34, "#ffe481", .54);
});

const consoleTV = bake(494, 125, 1.5, g => {
  g.translate(7, 10);
  box(g, 2, 4, 476, 101, 13, "#331931", INK, 4);
  box(g, 0, 0, 480, 87, 12, wash(g, 0, 0, 0, 87, "#bb755e", "#613949"), INK, 4);
  for (const x of [17, 400]) {
    box(g, x, 7, 63, 67, 8, "#272538", INK, 3);
    oval(g, x+32, 39, 23, 23, "#131933", "#8ca3c9", 2);
    oval(g, x+32, 39, 13, 13, "#3f5075", INK, 2);
    oval(g, x+32, 39, 6, 6, "#607fa1");
    oval(g, x+29, 36, 3, 2, "#c1e6ff");
  }
  box(g, 92, -3, 296, 74, 15, "#14142c", "#9aa9d6", 2);
  const glass = box(g, 101, 4, 278, 57, 10, wash(g, 0, 4, 0, 61, "#21d7ff", "#728eff", "#ed82b7"), "#91feff", 2);
  g.save(); g.clip(glass);
  path(g, "M100 58L160 27L183 39L206 17L265 49L304 31L382 56V62H100Z", "#33336f");
  oval(g, 299, 20, 12, 12, "#fdfadb");
  path(g, "M109 50L158 -5H192L130 61H110ZM168 61L235 0H245L180 61Z", "#e5fcff44");
  for (let y = 6; y < 60; y += 4) {
    g.fillStyle = "#effaff25";
    g.fillRect(100, y, 280, 1);
  }
  g.restore();
  pool(g, 228, 12, 205, 87, "#54faff", .36);
});

export function drawLivingSolid(g, ob, time) {
  if (ob.kind !== "sofa" && ob.kind !== "tv") return false;
  const { x, y, w, h } = ob;
  g.save();
  g.translate(x, y);
  pool(g, w / 2, h + 8, w * .62, 52, "#0b0524", .94);
  box(g, 4, 10, w - 1, h + 3, 20, "#0b062584");
  box(g, 7, 8, w - 10, h, 17, "#06041b97");
  if (ob.kind === "sofa") {
    g.drawImage(settee(), -6, -30, w + 14, h + 48);
  } else {
    g.drawImage(consoleTV(), -7, -10, w + 14, h + 20);
  }
  g.restore();
  if (time != null) drawLivingGlow(g, ob, time);
  return true;
}

export function drawLivingGlow(g, ob, time) {
  if (ob.kind === "sofa") pool(g, ob.x + 102, ob.y + 24, 110, 92, "#ffad44", .21 + .07 * Math.sin(time * 1.5));
  if (ob.kind === "tv") pool(g, ob.x + ob.w / 2, ob.y + 15, 203, 61, "#36edff", .24 + .07 * Math.sin(time * 2.1));
}

// Bark-coloured bevel, inlaid endgrain, little worn nicks, a night-sky
// paperback with a folded corner and a paw print in the cup of coffee.
const coffee = bake(310, 186, 2, g => {
  g.translate(5, 4);
  box(g, 5, 21, 290, 142, 26, wash(g, 0, 129, 0, 169, "#9e5446", "#50263a", "#38192d"), INK, 4);
  box(g, 0, 5, 300, 145, 27, wash(g, 30, 125, 276, 135, "#773144", "#c26847", "#763445"), INK, 4);
  const top = box(g, 0, 0, 300, 139, 25, wash(g, 11, 0, 272, 147, "#d58a63", "#a25748", "#753c42"), "#32162b", 3);
  g.save(); g.clip(top);
  for (let k = 0; k < 19; k++) {
    const y = 4 + k * 7;
    path(g, `M4 ${y}q62 -6 114 0t97 0t90 0`, null, k % 2 ? "#fbb08432" : "#40172f42", k % 3 ? 1.5 : 3);
  }
  for (const [x, y, scale] of [[186, 110, 1], [141, 23, .68], [39, 95, .6]]) {
    g.save(); g.translate(x, y); g.scale(scale, scale);
    path(g, "M-50 1Q-35 0 -15 -5T28 0L56 3M-42 4Q-24 2 -15 5T31 4", null, "#6323389c", 1.2);
    oval(g, 1, 0, 15, 3, "#6c283f68");
    oval(g, -3, 0, 7, 1.6, "#5320318f");
    g.restore();
  }
  path(g, "M172 0L113 139H152L217 0ZM233 0L167 139H188L246 0Z", "#ffdcc318");
  g.restore();
  box(g, 6, 5, 288, 129, 21, null, "#ffb974ae", 2);
  path(g, "M16 15Q22 6 44 6H97M20 139L53 139M251 138Q286 140 294 126", null, "#ffc282ad", 2.8);
  path(g, "M89 133L102 135L97 146L94 141L86 140ZM222 143L226 135L235 136L230 141L228 146Z", "#58233e");
  path(g, "M94 142L88 141M225 136L222 142", null, "#fa9c70", 2);
  g.save(); g.translate(67, 71); g.rotate(-.21);
  box(g, -32, -36, 72, 92, 6, "#37132e80");
  box(g, -36, -42, 71, 89, 4, "#f5cb9e", INK);
  box(g, -36, -46, 71, 87, 4, wash(g, 0, -45, 15, 43, "#524e94", "#2567a2", "#e59d91"), INK, 3);
  box(g, -28, -39, 57, 74, 3, null, "#ffd098", 1.4);
  path(g, "M-30 -43V39M-31 17L-12 7L7 17L22 10L31 19V34H-28Z", "#302651", "#352e58", 2);
  oval(g, 3, -12, 14, 14, "#ffda86", "#472958", 1.4);
  path(g, "M-19 3Q-21 10 8 -6T27 -25", null, "#ffe6ac", 2.3);
  star(g, -14, -26, 4, "#ffe7b4");
  path(g, "M34 25L20 41H34Z", "#ffc779", INK, 1.5);
  path(g, "M-21 42V57L-15 52L-9 57V42", "#dd4466", INK, 1);
  g.restore();
  g.save(); g.translate(233, 59); g.rotate(.35);
  oval(g, 8, 16, 36, 29, "#44182c85");
  oval(g, 0, 8, 34, 29, "#d88a62", "#4d2032", 2);
  oval(g, 0, 5, 34, 29, "#dfac74", "#522137", 1.6);
  oval(g, 28, 0, 12, 9, null, INK, 10);
  oval(g, 28, 0, 12, 9, null, "#fff0c0", 5);
  oval(g, 0, -1, 25, 27, "#eed2ba", INK, 3);
  oval(g, 0, -7, 25, 22, "#fff3d9", "#533346", 1.5);
  oval(g, 0, -7, 20, 17, wash(g, 0, -26, 0, 13, "#391737", "#aa6042"), "#a06961", 1.3);
  oval(g, 0, -2, 7, 5, "#ffdab1");
  for (const x of [-9, 0, 9]) oval(g, x, x ? -11 : -15, 3.1, 3.5, "#ffdab1");
  g.restore();
});

// These feet and their contact shadows stay *under* the player during a dive.
export function drawCoffeeUnderlay(g, table) {
  g.save();
  g.translate(table.x, table.y);
  pool(g, table.w / 2, table.h - 23, 182, 51, "#11071d", .89);
  box(g, 3, 7, table.w - 2, table.h - 3, 28, "#12081d85");
  for (const x of [19, table.w - 47]) {
    oval(g, x + 12, table.h, 24, 7, "#130820ad");
    box(g, x, table.h - 40, 26, 40, 6, wash(g, x, 0, x+26, 0, "#8b4c42", "#5d2d3b", "#2e1a31"), INK, 3);
    box(g, x, table.h - 9, 26, 6, 2, "#c48052", "#3e1930", 1.4);
  }
  g.restore();
}

// Visual-only mirror of main.mjs' native furniture interaction (<66, NOT
// the 76-unit mystery-crate range). Decaying progress isn't active search.
const SEARCH_RADIUS = 66;
export function drawCoffeeCover(g, table, player, spot, time) {
  const { x, y, w, h } = table;
  const gap = Math.max(x - player.x, player.x - x - w, y - player.y, player.y - y - h);
  const fade = Math.min(1, Math.max(0, (gap + 4) / (player.r + 18)));
  g.save();
  g.globalAlpha = .14 + .86 * fade * fade * (3 - 2 * fade);
  g.drawImage(coffee(), x - 5, y - 4, w + 10, h + 6);
  g.restore();
  if (!spot || spot.searched) return;

  const d = Math.hypot(player.x - spot.x, player.y - spot.y);
  const pulse = .5 + .5 * Math.sin(time * 3.3);
  g.save();
  // A gilded glint in the real gap between apron and rug. It must not be
  // hidden by the opaque top or mistaken for a dropped, free-floating coin.
  g.translate(spot.x, y + h - 16);
  g.globalAlpha = .18 + .82 * fade;
  pool(g, 0, 6, 120, 43, "#ff790e", .74 + .19 * pulse);
  path(g, "M-46 0L-81 40H76L47 0Z", wash(g, 0, 0, 0, 36, "#ffba24ae", "#ffa42600"));
  path(g, "M-15 1L-23 33H13L7 1ZM20 1L33 26H42L30 1Z", wash(g, 0, 0, 0, 30, "#fff3a3b7", "#ffb60c00"));
  oval(g, 0, -1, 61, 2.5, "#fff193");
  star(g, -31, 1, 8 + 3 * pulse, "#fffbd7");
  star(g, 20, 9, 5 - pulse, "#fffd99");
  star(g, 49, 4, 4 + pulse, "#fff0bf");
  g.restore();

  g.save();
  g.translate(spot.x, spot.y);
  if (d < SEARCH_RADIUS + 52 || spot.progress > 0) searchGauge(g, d, spot, "#ffe580");
  if (d > player.r + 24) {
    pool(g, 0, 0, 36, 35, "#ffba3d", .5 + pulse * .22);
    path(g, "M0 -16L15 0L0 16L-15 0Z", "#6c352b", "#ffdb62", 2.6);
    path(g, "M-3 -1A5 5 0 1 1 3 -1L4 7H-4Z", "#ffec8f");
  }
  g.restore();
}

function searchGauge(g, distance, spot, tint) {
  const active = distance < SEARCH_RADIUS;
  ring(g, SEARCH_RADIUS, "#321a2bad", 5);
  ring(g, SEARCH_RADIUS, active ? tint : tint + "98", active ? 3 : 2);
  if (spot.progress > 0) ring(g, SEARCH_RADIUS, active ? "#fffcea" : "#b7a0a7", 5, spot.progress);
  const label = active ? `${((1 - spot.progress) * (spot.duration || spot.openTime)).toFixed(1)}s` : "靠近搜索";
  box(g, -35, -86, 70, 20, 9, "#241c32ee", tint, 1.5);
  g.font = "900 12px sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "#fff4de";
  g.fillText(label, 0, -75);
}

// A little cyan glint in the gap, not a permanent HUD ring.
export function drawLivingSeam(g, player, spot, time) {
  const d = Math.hypot(player.x - spot.x, player.y - spot.y);
  g.save();
  g.translate(spot.x, spot.y);
  if (d < SEARCH_RADIUS + 10 || spot.progress > 0) searchGauge(g, d, spot, "#79faff");
  const pulse = .5 + .5 * Math.sin(time * 3.5 + spot.x);
  pool(g, 0, -6, 47, 36, "#14ebff", .45 + pulse * .14);
  oval(g, 0, -16, 28, 1.5, "#94ffff99");
  path(g, "M-13 -3L-7 -10H7L13 -3L0 11Z", "#26d2ed", INK, 3);
  path(g, "M-11 -3L-6 -9H6L11 -3ZM-6 -3L0 9V-3Z", "#a4fff9");
  path(g, "M0 9L6 -3H11Z", "#246bca");
  star(g, 11, -9, 5 + 2 * pulse, "#f5ffff");
  star(g, -16, 1, 3 + 2 * (1 - pulse), "#aeffff");
  g.restore();
}

const dock = bake(168, 176, 2, g => {
  g.translate(84, 82);
  oval(g, 1, 12, 78, 76, "#0f10277d");
  oval(g, 0, 9, 73, 73, wash(g, -74, 0, 74, 0, "#255765", "#10172e", "#1c3d56", "#0c1129", "#437386"), INK, 4);
  oval(g, 0, 0, 72, 72, wash(g, -52, -59, 40, 72, "#adf3e3", "#408991", "#183447", "#67b8ad"), INK, 3);
  ring(g, 67, "#1e4553", 5);
  oval(g, 0, 0, 60, 60, wash(g, -20, -66, 40, 65, "#0c2738", "#237269", "#153749"), "#0c1e32", 3);
  ring(g, 49, "#75ffb6", 3);
  ring(g, 44, "#156662", 2);
  for (let i = 0; i < 4; i++) {
    g.rotate(Math.PI / 2);
    oval(g, 46, 46, 4, 4, "#102e3e", "#77c0ba", 1.4);
    path(g, "M44 48L48 44", null, "#466786", 1.6);
  }
  path(g, "M5 -26L-17 4H-3L-9 25L17 -5H3L12 -26Z", "#adffc6", "#0e3940", 2);
});

export function drawDockPlate(g, pad, time) {
  const progress = Math.min(1, Math.max(0, pad.progress));
  const pulse = .5 + .5 * Math.sin(time * 3.2);
  g.save(); g.translate(pad.x, pad.y);
  pool(g, 0, 4, 128, 130, "#28f7ae", .5 + pulse * .12);
  g.scale(pad.radius / 72, pad.radius / 72);
  g.drawImage(dock(), -84, -82, 168, 176);
  ring(g, 72, "#6cfbb4", 2.5);
  pool(g, 0, 0, 69, 69, "#33f89c", .22 + pulse * .19);
  for (let i = 0; i < 12; i++) {
    g.save();
    g.rotate((i + .5) * TAU / 12);
    box(g, -9, -61, 18, 8, 3, "#256161", "#0e3039", 1.5);
    const charge = Math.min(1, progress * 12 - i);
    if (charge > 0) {
      g.fillStyle = "#bcffbd";
      g.fillRect(-8, -60, 16 * charge, 6);
    }
    g.restore();
  }
  for (const x of [-27, 27]) {
    box(g, x - 6, -15, 12, 30, 5, "#10263a", "#6fc2b6", 1);
    box(g, x - 4, -12, 8, 24, 3, progress > 0 ? "#fff8a2" : "#c47748");
  }
  g.restore();
}
