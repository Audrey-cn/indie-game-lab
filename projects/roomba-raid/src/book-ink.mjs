// Shared ink, light and paper shapes. Coordinates stay in each illustration’s drawing space.
export const INK = "#160f2e";
export const TAU = Math.PI * 2;

export function wash(g, x, y, x2, y2, ...colors) {
  const gradient = g.createLinearGradient(x, y, x2, y2);
  colors.forEach((c, i) => gradient.addColorStop(i / (colors.length - 1), c));
  return gradient;
}

export function pool(g, x, y, rx, ry, color, alpha = 1) {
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

export function path(g, d, fill, edge, width = 2) {
  const p = new Path2D(d);
  if (fill) { g.fillStyle = fill; g.fill(p); }
  if (edge) { g.lineWidth = width; g.strokeStyle = edge; g.stroke(p); }
  return p;
}

export function box(g, x, y, w, h, r, fill, edge, width) {
  return path(g, `M${x+r} ${y}h${w-2*r}q${r} 0 ${r} ${r}v${h-2*r}q0 ${r} -${r} ${r}h-${w-2*r}q-${r} 0 -${r} -${r}v-${h-2*r}q0 -${r} ${r} -${r}Z`, fill, edge, width);
}

export function oval(g, x, y, rx, ry, fill, edge, width = 2) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, TAU);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (edge) { g.lineWidth = width; g.strokeStyle = edge; g.stroke(); }
}

export function ring(g, r, color, width, portion = 1) {
  g.beginPath();
  g.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + TAU * portion);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke();
}

export function star(g, x, y, size, color) {
  g.save();
  g.translate(x, y);
  g.scale(size, size);
  path(g, "M0 -1.3Q.1 -.1 1 0Q.1 .1 0 1.3Q-.1 .1 -1 0Q-.1 -.1 0 -1.3", color);
  g.restore();
}
