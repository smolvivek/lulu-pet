// Draws the little things in her world (see engine/props.ts) and the rainy-day mood. Everything is vector, no new art.
import type { Frame } from '../engine/types.ts';
import type { PropOut } from '../engine/props.ts';

function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.beginPath();
  for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.28 : r; const a = (i * Math.PI) / 4; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  ctx.closePath(); ctx.fill(); ctx.restore();
}

function one(ctx: CanvasRenderingContext2D, p: PropOut, t: number) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, p.a));
  switch (p.kind) {
    case 'mote': {
      // a firefly: yellow-green light. The dark olive rim keeps it visible on a bright desktop, where a pale glow vanishes.
      const r = p.s;
      glow(ctx, p.x, p.y, 8 * r, '160,230,30', 0.5);
      glow(ctx, p.x, p.y, 3.5 * r, '205,255,60', 0.95);
      ctx.fillStyle = 'rgba(70,100,0,0.55)'; ctx.beginPath(); ctx.arc(p.x, p.y, 1.7 * r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(236,255,130,1)'; ctx.beginPath(); ctx.arc(p.x, p.y, 1.25 * r, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'leaf': {
      ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = '#c4571c'; ctx.beginPath(); ctx.moveTo(-11, 0); ctx.quadraticCurveTo(0, -9, 11, 0); ctx.quadraticCurveTo(0, 8, -11, 0); ctx.fill();
      ctx.strokeStyle = '#7a3410'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(9, 0); ctx.stroke();
      break;
    }
    case 'flake': {
      ctx.translate(p.x, p.y); ctx.scale(p.s, p.s); ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) { const a = (i * Math.PI) / 3; ctx.beginPath(); ctx.moveTo(Math.cos(a) * -4.5, Math.sin(a) * -4.5); ctx.lineTo(Math.cos(a) * 4.5, Math.sin(a) * 4.5); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(150,170,200,0.5)'; ctx.lineWidth = 0.5; ctx.beginPath(); ctx.arc(0, 0, 5.4, 0, Math.PI * 2); ctx.stroke();
      break;
    }
    case 'butterfly': {
      ctx.translate(p.x, p.y); ctx.rotate(p.r);
      const w = p.v ? 1 : 0.35;
      ctx.fillStyle = 'rgba(255,255,255,0.97)'; ctx.strokeStyle = 'rgba(120,130,150,0.7)'; ctx.lineWidth = 0.8;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 5 * w, -3, 5.5 * w, 6.5, s * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(s * 4 * w, 4, 3.8 * w, 4.4, -s * 0.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = '#44484f'; ctx.fillRect(-0.7, -7, 1.4, 14);
      break;
    }
    case 'plane': {
      ctx.translate(p.x, p.y); ctx.scale(p.s * 1.6, 1.6); ctx.rotate(p.r);
      ctx.shadowColor = 'rgba(40,50,70,0.35)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 3;
      ctx.fillStyle = 'rgba(250,250,252,0.98)'; ctx.strokeStyle = 'rgba(90,100,125,0.9)'; ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-14, -7); ctx.lineTo(-8, 0); ctx.lineTo(-14, 5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(205,210,222,0.95)'; ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-8, 0); ctx.lineTo(-14, 5); ctx.closePath(); ctx.fill();
      break;
    }
    case 'ball': {
      ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = '#f4f1ea'; ctx.strokeStyle = 'rgba(110,105,95,0.8)'; ctx.lineWidth = 0.9;
      ctx.beginPath(); for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, r = 6.8 + (i % 2 ? -1.4 : 0.8); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-3, -2); ctx.lineTo(1, 2); ctx.moveTo(0, -4); ctx.lineTo(3, 0); ctx.stroke();
      break;
    }
    case 'trophy': {
      ctx.translate(p.x, p.y - 2);
      if (p.v === 0) { ctx.rotate(-0.25); ctx.fillStyle = '#d9822b'; ctx.beginPath(); ctx.moveTo(-9, 0); ctx.quadraticCurveTo(0, -9, 9, 0); ctx.quadraticCurveTo(0, 6, -9, 0); ctx.fill(); ctx.strokeStyle = '#8a4b14'; ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(8, -1); ctx.stroke(); }
      else if (p.v === 1) { ctx.rotate(-0.15); ctx.fillStyle = '#f2efe6'; ctx.strokeStyle = '#8f8a7a'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-13, 1); ctx.quadraticCurveTo(0, -10, 13, -2); ctx.quadraticCurveTo(0, 4, -13, 1); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-14, 2); ctx.lineTo(10, -3); ctx.stroke(); }
      else { ctx.strokeStyle = '#9aa3ad'; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-6, -2); ctx.lineTo(-6, -9); ctx.arc(-3, -9, 3, Math.PI, 0); ctx.lineTo(0, -1); ctx.arc(3, -1, 3, Math.PI, 0, true); ctx.lineTo(3, -12); ctx.arc(0, -12, 3, 0, Math.PI, true); ctx.stroke(); }
      break;
    }
    case 'sparkle': ctx.fillStyle = 'rgba(255,224,150,0.95)'; glow(ctx, p.x, p.y, 14, '255,214,120', 0.35); star(ctx, p.x, p.y, 5.5, p.r); break;
    case 'yarn': {
      const head = p.s === 1;
      if (head) { glow(ctx, p.x, p.y, 28, '255,170,90', 0.6); ctx.fillStyle = '#ff8f4a'; ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.arc(p.x, p.y, 5.5, 0.4, 2.6); ctx.stroke(); }
      else { ctx.fillStyle = 'rgba(255,150,80,0.6)'; ctx.beginPath(); ctx.arc(p.x, p.y, 2.5 + 2.5 * p.a, 0, Math.PI * 2); ctx.fill(); }
      break;
    }
  }
  void t;
  ctx.restore();
}

export function drawProps(ctx: CanvasRenderingContext2D, f: Frame, t: number) {
  for (const p of f.props) one(ctx, p, t);
}

/** Soft diagonal rain in a column behind her, keeping clear of the dry floor under any window. */
export function drawRain(ctx: CanvasRenderingContext2D, f: Frame, t: number, floorY: number, topY: number) {
  if (!f.rain) return;
  const cx = f.pos.x, half = 380;
  ctx.save();
  ctx.beginPath(); ctx.rect(cx - half, topY, half * 2, floorY - topY); 
  for (const r of f.dry) ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip('evenodd');
  const edge = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
  edge.addColorStop(0, 'rgba(160,185,215,0)'); edge.addColorStop(0.3, 'rgba(160,185,215,0.28)'); edge.addColorStop(0.7, 'rgba(160,185,215,0.28)'); edge.addColorStop(1, 'rgba(160,185,215,0)');
  ctx.strokeStyle = edge; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
  const H = floorY - topY, N = 46;
  ctx.beginPath();
  for (let i = 0; i < N; i++) {
    const seed = (i * 7919) % 997 / 997, seed2 = (i * 104729) % 991 / 991;
    const x = cx - half + seed * half * 2, speed = 520 + seed2 * 220;
    const y = topY + ((t * speed + seed2 * H * 3) % (H + 40)) - 20;
    ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 16);
  }
  ctx.stroke();
  ctx.restore();
}
