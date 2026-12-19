// The room Lulu lives in when she runs as a web app (iPad, phone, any browser): a wall whose colour follows the time
// of day, a wooden floor she walks on, and a baseboard. The desktop app never draws this; there she lives on your screen.
type RGB = [number, number, number];
// [hour, wall top, wall bottom, floor]
const KEYS: [number, RGB, RGB, RGB][] = [
  [0, [26, 30, 52], [44, 46, 74], [34, 30, 38]],
  [5.5, [60, 62, 96], [214, 166, 150], [70, 56, 56]],
  [8, [196, 214, 234], [246, 226, 204], [168, 132, 98]],
  [13, [204, 224, 240], [247, 238, 220], [176, 140, 104]],
  [17, [236, 190, 140], [248, 214, 168], [160, 118, 84]],
  [19.5, [96, 82, 128], [210, 140, 130], [96, 70, 70]],
  [22, [30, 34, 60], [48, 50, 80], [38, 34, 42]],
  [24, [26, 30, 52], [44, 46, 74], [34, 30, 38]],
];
function at(clock: number): { top: RGB; bot: RGB; floor: RGB } {
  const c = ((clock % 24) + 24) % 24;
  let i = 0;
  while (i < KEYS.length - 2 && c >= KEYS[i + 1]![0]) i++;
  const a = KEYS[i]!, b = KEYS[i + 1]!;
  const t = Math.min(1, Math.max(0, (c - a[0]) / (b[0] - a[0])));
  const mix = (x: RGB, y: RGB): RGB => [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  return { top: mix(a[1], b[1]), bot: mix(a[2], b[2]), floor: mix(a[3], b[3]) };
}
const css = (c: RGB, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

export function drawScene(ctx: CanvasRenderingContext2D, clock: number, W: number, H: number, floorY: number) {
  const k = at(clock);
  const g = ctx.createLinearGradient(0, 0, 0, floorY);
  g.addColorStop(0, css(k.top)); g.addColorStop(1, css(k.bot));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, floorY);
  // floor: planks running across, slightly lighter at the back
  const fg = ctx.createLinearGradient(0, floorY, 0, H);
  fg.addColorStop(0, css(k.floor.map((v) => Math.min(255, v * 1.12)) as RGB)); fg.addColorStop(1, css(k.floor.map((v) => v * 0.86) as RGB));
  ctx.fillStyle = fg; ctx.fillRect(0, floorY, W, H - floorY);
  ctx.fillStyle = css([0, 0, 0], 0.12);
  const rows = 3;
  for (let r = 1; r <= rows; r++) ctx.fillRect(0, floorY + ((H - floorY) * r) / (rows + 1), W, 1);
  // baseboard and the soft shadow where wall meets floor
  ctx.fillStyle = css(k.floor.map((v) => Math.min(255, v * 1.28)) as RGB); ctx.fillRect(0, floorY - 8, W, 8);
  ctx.fillStyle = css([0, 0, 0], 0.14); ctx.fillRect(0, floorY, W, 3);
}
