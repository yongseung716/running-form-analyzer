// render.js — 캔버스 오버레이·샘플 배경·PNG(장면별/요약 카드) 합성

import { SIDE } from './analysis.js';

export const COLORS = {
  emerald: '#34d399', cyan: '#22d3ee', amber: '#fbbf24', orange: '#fb923c', coral: '#fb7185',
  white: '#f8fafc', ink: '#0b1220',
};

const FONT = 'system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';

/* ------------------------------------------------------------------ */
/* 작은 그리기 헬퍼                                                      */
/* ------------------------------------------------------------------ */

function roundRect(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

function line(c, a, b) {
  c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
}
function dline(c, a, b, color, lw, dash) {
  c.save(); c.setLineDash(dash || [lw * 3, lw * 3]); c.strokeStyle = color; c.lineWidth = lw;
  line(c, a, b); c.restore();
}
function dot(c, p, r, fill, stroke, lw) {
  c.save();
  c.beginPath(); c.arc(p.x, p.y, r, 0, Math.PI * 2);
  c.fillStyle = fill; c.fill();
  if (stroke) { c.lineWidth = lw || r * 0.5; c.strokeStyle = stroke; c.stroke(); }
  c.restore();
}
function drawArc(c, cx, cy, p1x, p1y, p2x, p2y, r, color, lw) {
  let a1 = Math.atan2(p1y - cy, p1x - cx);
  let a2 = Math.atan2(p2y - cy, p2x - cx);
  let d = a2 - a1;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  c.save();
  c.setLineDash([]);
  c.beginPath(); c.arc(cx, cy, r, a1, a1 + d, d < 0);
  c.strokeStyle = color; c.lineWidth = lw; c.lineCap = 'round'; c.stroke();
  c.restore();
}

// 한 프레임 오버레이 안에서 그린 라벨 사각형(겹침 방지용). null이면 충돌 회피를 쓰지 않는다.
let placedPillRects = null;
let lastPillRects = [];

// 마지막 drawOverlay 호출에서 실제로 그린 라벨 사각형 목록 (겹침 검증용)
export function getLastPillRects() { return lastPillRects; }

export function drawPill(c, W, H, text, x, y, fs, color, anchor = 'c', opts = {}) {
  fs = Math.round(fs);
  c.save();
  c.font = `700 ${fs}px ${FONT}`;
  const tw = c.measureText(text).width;
  const padX = fs * 0.5, h = Math.round(fs * 1.62);
  const w = Math.round(tw + padX * 2);
  let x0 = anchor === 'l' ? x : anchor === 'r' ? x - w : x - w / 2;
  let y0 = y - h / 2;
  x0 = Math.max(4, Math.min(W - w - 4, x0));
  y0 = Math.max(4, Math.min(H - h - 4, y0));
  let moved = false;
  if (placedPillRects && opts.collide !== false) {
    const gap = Math.max(3, Math.round(fs * 0.14));
    const hits = (rx, ry) => placedPillRects.some((p) => !(
      rx + w + gap <= p.x || p.x + p.w + gap <= rx ||
      ry + h + gap <= p.y || p.y + p.h + gap <= ry));
    if (hits(x0, y0)) {
      const stepY = Math.round(h + gap);
      const stepX = Math.max(8, Math.round(fs * 0.9));
      let best = null;
      for (let k = 1; k <= 12 && !best; k++) {
        const cands = [];
        for (const sy of [1, -1]) {
          const yy = y0 + sy * k * stepY;
          if (yy >= 4 && yy + h <= H - 4) cands.push({ x: x0, y: yy });
        }
        for (const sx of [1, -1]) {
          const xx = x0 + sx * k * stepX;
          if (xx >= 4 && xx + w <= W - 4) cands.push({ x: xx, y: y0 });
        }
        for (const cd of cands) { if (!hits(cd.x, cd.y)) { best = cd; break; } }
      }
      if (best) { moved = true; x0 = best.x; y0 = best.y; }
    }
    placedPillRects.push({ x: x0, y: y0, w, h });
  }
  if (moved) {
    // 라벨이 원래 자리에서 밀려났으면 원래 기준점과 라벨을 가는 선으로 이어 준다
    const nx = Math.max(x0, Math.min(x0 + w, x));
    const ny = Math.max(y0, Math.min(y0 + h, y));
    c.save();
    c.strokeStyle = color; c.globalAlpha = 0.6; c.lineWidth = Math.max(1.5, fs * 0.07);
    c.beginPath(); c.moveTo(x, y); c.lineTo(nx, ny); c.stroke();
    c.restore();
  }
  roundRect(c, x0, y0, w, h, h * 0.32);
  c.fillStyle = opts.bg || 'rgba(7,12,22,0.86)';
  c.fill();
  c.lineWidth = Math.max(2, fs * 0.085);
  c.strokeStyle = color;
  c.stroke();
  c.fillStyle = opts.fg || '#f8fafc';
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.fillText(text, x0 + padX, y0 + h / 2 + fs * 0.04);
  c.restore();
  return { x: x0, y: y0, w, h };
}

/* ------------------------------------------------------------------ */
/* 샘플 데모 배경                                                        */
/* ------------------------------------------------------------------ */

export function drawSampleBackground(c, W, H, view) {
  const s = H / 720;
  const cx = W / 2;
  if (view === 'rear') {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#071120'); g.addColorStop(0.55, '#0c1c30'); g.addColorStop(1, '#0a1626');
    c.fillStyle = g; c.fillRect(0, 0, W, H);

    // 지평선 빛무리
    const hy = 336 * s;
    const rg = c.createRadialGradient(cx, hy, 10 * s, cx, hy, 520 * s);
    rg.addColorStop(0, 'rgba(52,211,153,0.16)'); rg.addColorStop(1, 'rgba(52,211,153,0)');
    c.fillStyle = rg; c.fillRect(0, 0, W, H);

    // 도로(원근)
    const topW = 190 * s, botW = 1500 * s;
    c.beginPath();
    c.moveTo(cx - topW, hy); c.lineTo(cx + topW, hy); c.lineTo(cx + botW, H); c.lineTo(cx - botW, H); c.closePath();
    const rg2 = c.createLinearGradient(0, hy, 0, H);
    rg2.addColorStop(0, '#13273f'); rg2.addColorStop(1, '#0d1e33');
    c.fillStyle = rg2; c.fill();
    c.strokeStyle = 'rgba(148,163,184,0.30)'; c.lineWidth = Math.max(1.5, 3 * s);
    c.beginPath(); c.moveTo(cx - topW, hy); c.lineTo(cx - botW, H); c.stroke();
    c.beginPath(); c.moveTo(cx + topW, hy); c.lineTo(cx + botW, H); c.stroke();

    // 중앙 점선
    c.fillStyle = 'rgba(251,191,36,0.16)';
    for (let i = 0; i < 9; i++) {
      const u0 = i / 9, u1 = u0 + 0.055;
      const y0 = hy + (H - hy) * Math.pow(u0, 1.7);
      const y1 = hy + (H - hy) * Math.pow(Math.min(1, u1), 1.7);
      const w0 = (4 + 28 * u0) * s, w1 = (4 + 28 * Math.min(1, u1)) * s;
      c.beginPath(); c.moveTo(cx - w0, y0); c.lineTo(cx + w0, y0); c.lineTo(cx + w1, y1); c.lineTo(cx - w1, y1); c.closePath(); c.fill();
    }

    // 수평선 안개
    const hg = c.createLinearGradient(0, hy - 40 * s, 0, hy + 40 * s);
    hg.addColorStop(0, 'rgba(148,163,184,0)'); hg.addColorStop(0.5, 'rgba(148,163,184,0.10)'); hg.addColorStop(1, 'rgba(148,163,184,0)');
    c.fillStyle = hg; c.fillRect(0, hy - 40 * s, W, 80 * s);
  } else {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#091525'); g.addColorStop(0.6, '#0d2036'); g.addColorStop(1, '#0a1729');
    c.fillStyle = g; c.fillRect(0, 0, W, H);

    const rg = c.createRadialGradient(W * 0.8, H * 0.12, 10 * s, W * 0.8, H * 0.12, W * 0.6);
    rg.addColorStop(0, 'rgba(34,211,238,0.13)'); rg.addColorStop(1, 'rgba(34,211,238,0)');
    c.fillStyle = rg; c.fillRect(0, 0, W, H);

    // 트랙
    const gy = 664 * s;
    const tg = c.createLinearGradient(0, gy, 0, H);
    tg.addColorStop(0, '#15283f'); tg.addColorStop(1, '#0b1829');
    c.fillStyle = tg; c.fillRect(0, gy, W, H - gy);
    c.strokeStyle = 'rgba(226,232,240,0.42)'; c.lineWidth = Math.max(1.5, 3 * s);
    c.beginPath(); c.moveTo(0, gy); c.lineTo(W, gy); c.stroke();

    // 레인 라인
    c.save();
    c.setLineDash([46 * s, 34 * s]);
    c.strokeStyle = 'rgba(248,250,252,0.13)'; c.lineWidth = Math.max(1.5, 3 * s);
    c.beginPath(); c.moveTo(0, gy + 40 * s); c.lineTo(W, gy + 40 * s); c.stroke();
    c.restore();
  }

  // 비네트
  const vg = c.createRadialGradient(cx, H * 0.52, H * 0.35, cx, H * 0.52, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.34)');
  c.fillStyle = vg; c.fillRect(0, 0, W, H);

  // 워터마크
  c.save();
  c.font = `600 ${Math.round(15 * s)}px ${FONT}`;
  c.fillStyle = 'rgba(226,232,240,0.42)';
  c.textBaseline = 'top'; c.textAlign = 'left';
  c.fillText('샘플 데모 · 합성 스켈레톤 데이터', 18 * s, 14 * s);
  c.restore();
}

/* ------------------------------------------------------------------ */
/* 오버레이                                                             */
/* ------------------------------------------------------------------ */

const BONES = [
  [11, 12, 'torso'], [23, 24, 'torso'], [11, 23, 'torso'], [12, 24, 'torso'],
  [7, 11, 'head'], [8, 12, 'head'], [0, 7, 'head'], [0, 8, 'head'],
  [11, 13, 'L'], [13, 15, 'L'], [15, 19, 'L'], [15, 17, 'L'],
  [12, 14, 'R'], [14, 16, 'R'], [16, 20, 'R'], [16, 18, 'R'],
  [23, 25, 'L'], [25, 27, 'L'], [27, 29, 'L'], [27, 31, 'L'], [29, 31, 'L'],
  [24, 26, 'R'], [26, 28, 'R'], [28, 30, 'R'], [28, 32, 'R'], [30, 32, 'R'],
];

export function drawOverlay(c, W, H, opts) {
  const prev = placedPillRects;
  placedPillRects = [];
  try {
    drawOverlayInner(c, W, H, opts);
    lastPillRects = placedPillRects.slice();
  } finally {
    placedPillRects = prev;
  }
}

function drawOverlayInner(c, W, H, opts) {
  const { view, sceneId, pts, ctx, raw = {}, items = [], compact = false } = opts;
  const tg = { lines: true, angles: true, refs: true, ...(opts.toggles || {}) };
  const S = H;                 // 좌표 단위: 프레임 높이 (T 가 픽셀 좌표로 변환)
  const U = Math.min(W, H);    // 글자·선 두께·여백 단위: 세로 영상에서도 과대해지지 않게 짧은 변 기준
  const T = (p) => ({ x: p.x * S, y: p.y * S });
  const lw = Math.max(1.5, U * (compact ? 0.007 : 0.0048));
  const fs = U * (compact ? 0.072 : 0.052);
  const statusOf = (key) => (items.find(i => i.key === key) || {}).status || 'good';
  const statusColor = (st) => (st === 'good' ? COLORS.amber : st === 'warn' ? COLORS.orange : COLORS.coral);
  const accentOf = (key) => statusColor(statusOf(key));
  const gy = (ctx?.groundY ?? 0.95) * S;

  const hipMid = { x: (pts[23].x + pts[24].x) / 2, y: (pts[23].y + pts[24].y) / 2 };
  const shMid = { x: (pts[11].x + pts[12].x) / 2, y: (pts[11].y + pts[12].y) / 2 };
  const hm = T(hipMid), sm = T(shMid);
  const nearSide = ctx?.nearSide || 'R';
  const limbColor = (side) => {
    if (view === 'rear') return side === 'R' ? COLORS.emerald : COLORS.cyan;
    return side === nearSide ? COLORS.emerald : COLORS.cyan;
  };

  /* --- 기준선 --- */
  if (tg.refs) {
    if (view === 'side') {
      dline(c, { x: 0, y: gy }, { x: W, y: gy }, 'rgba(226,232,240,0.42)', lw);
      dline(c, { x: hm.x, y: (hipMid.y - 0.44 * ctx.height) * S }, { x: hm.x, y: gy }, 'rgba(34,211,238,0.55)', lw);
      if (!compact && (sceneId === 'contact' || sceneId === 'mid' || sceneId === 'recovery')) {
        dline(c, { x: hm.x - U * 0.28, y: hm.y }, { x: hm.x + U * 0.28, y: hm.y }, 'rgba(226,232,240,0.22)', lw);
      }
      // 기준선 라벨: 무게중심 대신 골반 중심을 근사치로 쓴 수직선임을 표시
      if (!compact) {
        drawPill(c, W, H, '골반(근사 중심) 수직선', W - U * 0.02, H - U * 0.045, Math.round(fs * 0.78), 'rgba(34,211,238,0.8)', 'r', { bg: 'rgba(7,12,22,0.74)' });
      }
    } else {
      const clColor = sceneId === 'armSwing' ? 'rgba(34,211,238,0.85)' : 'rgba(34,211,238,0.55)';
      dline(c, { x: hm.x, y: (shMid.y - 0.03) * S }, { x: hm.x, y: gy + U * 0.02 }, clColor, lw);
      dline(c, { x: hm.x - U * 0.135, y: hm.y }, { x: hm.x + U * 0.135, y: hm.y }, 'rgba(226,232,240,0.35)', lw);
      dline(c, { x: sm.x - U * 0.165, y: sm.y }, { x: sm.x + U * 0.165, y: sm.y }, 'rgba(226,232,240,0.28)', lw);
    }
  }

  /* --- 뼈대 --- */
  if (tg.lines) {
    c.save();
    c.lineCap = 'round'; c.lineJoin = 'round';
    const order = view === 'side'
      ? [nearSide === 'R' ? 'L' : 'R', 'head', 'torso', nearSide]
      : ['L', 'head', 'torso', 'R'];
    for (const grp of order) {
      for (const [a, b, tag] of BONES) {
        if (tag !== grp) continue;
        const pa = pts[a], pb = pts[b];
        if (!pa || !pb || Math.min(pa.v, pb.v) < 0.25) continue;
        let color, width, alpha;
        if (tag === 'torso') { color = COLORS.amber; width = lw * 2.1; alpha = 0.95; }
        else if (tag === 'head') { color = '#e2e8f0'; width = lw * 1.5; alpha = 0.55; }
        else {
          const isNear = view === 'side' ? tag === nearSide : tag === 'R';
          color = limbColor(tag); width = lw * (isNear ? 2.4 : 1.9); alpha = isNear ? 1 : (view === 'side' ? 0.55 : 0.85);
        }
        c.globalAlpha = alpha;
        c.strokeStyle = color; c.lineWidth = width;
        line(c, T(pa), T(pb));
      }
    }
    c.globalAlpha = 1;
    for (const i of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]) {
      const p = pts[i];
      if (!p || p.v < 0.25) continue;
      let fill = COLORS.white;
      if (i === 11 || i === 12) fill = COLORS.amber;
      else if (i === 13 || i === 15 || i === 23 || i === 25 || i === 27 || i === 29 || i === 31) fill = limbColor('L');
      else if (i === 14 || i === 16 || i === 24 || i === 26 || i === 28 || i === 30 || i === 32) fill = limbColor('R');
      dot(c, T(p), U * (compact ? 0.013 : 0.009), fill, 'rgba(7,12,22,0.9)', lw * 0.9);
    }
    c.restore();
  }

  if (!tg.lines && !tg.angles) return;

  /* ================= 측면 장면별 ================= */
  if (view === 'side') {
    const leg = raw.leg || ctx.nearSide || 'R';
    const I = SIDE[leg];
    const hp = T(pts[I.hip]), kn = T(pts[I.knee]), an = T(pts[I.ankle]), he = T(pts[I.heel]), toe = T(pts[I.foot]);
    const shp = T(pts[I.sh]), elp = T(pts[I.el]), wrp = T(pts[I.wr]);

    if (sceneId === 'contact') {
      const trunk = raw.trunkIC ?? raw.trunkLean;
      const shin = raw.shinAngle;
      const knee = raw.kneeIC ?? raw.kneeFlex;
      const ov = raw.overstridePct;
      const elb = raw.elbowFlex;

      if (tg.lines) {
        if (!compact) {
          c.save(); c.strokeStyle = COLORS.amber; c.lineWidth = lw * 2.4; c.globalAlpha = 0.9;
          line(c, hm, sm); c.restore();
          drawArc(c, hm.x, hm.y, hm.x, hm.y - S, sm.x, sm.y, U * 0.11, accentOf('trunk'), lw * 1.3);
          // 정강이 세로 기준선 + 각도
          const vRef = { x: kn.x, y: kn.y + U * 0.17 };
          dline(c, kn, vRef, 'rgba(248,250,252,0.5)', lw, [U * 0.012, U * 0.012]);
          drawArc(c, kn.x, kn.y, vRef.x, vRef.y, an.x, an.y, U * 0.07, accentOf('shin'), lw * 1.3);
          // 오버스트라이드 치수선
          const by = gy + U * 0.024;
          dline(c, { x: hm.x, y: gy }, { x: hm.x, y: by + U * 0.012 }, 'rgba(34,211,238,0.7)', lw, [U * 0.008, U * 0.008]);
          dline(c, { x: an.x, y: an.y }, { x: an.x, y: by + U * 0.012 }, 'rgba(34,211,238,0.9)', lw, [U * 0.008, U * 0.008]);
          c.save(); c.strokeStyle = accentOf('overstride'); c.lineWidth = lw * 1.6;
          line(c, { x: hm.x, y: by }, { x: an.x, y: by });
          line(c, { x: hm.x, y: by - U * 0.012 }, { x: hm.x, y: by + U * 0.012 });
          line(c, { x: an.x, y: by - U * 0.012 }, { x: an.x, y: by + U * 0.012 });
          c.restore();
          drawArc(c, elp.x, elp.y, shp.x, shp.y, wrp.x, wrp.y, U * 0.065, accentOf('elbow'), lw * 1.3);
        }
        // 무릎 굴곡 (항상)
        drawArc(c, kn.x, kn.y, hp.x, hp.y, an.x, an.y, U * 0.115, accentOf('kneeIC'), lw * 1.4);
      }
      if (tg.angles) {
        drawPill(c, W, H, `무릎 ${fmtDeg(knee)}°`, kn.x - U * 0.035, kn.y + U * 0.035, fs, accentOf('kneeIC'), 'r');
        if (!compact) {
          drawPill(c, W, H, `상체 ${fmtDeg(trunk)}°`, sm.x - U * 0.022, sm.y + U * 0.05, fs, accentOf('trunk'), 'r');
          drawPill(c, W, H, `정강이 ${fmtSigned(shin)}°`, (kn.x + an.x) / 2 + U * 0.05, (kn.y + an.y) / 2 + U * 0.02, fs, accentOf('shin'), 'l');
          drawPill(c, W, H, `앞나옴 ${fmtPct(ov)}%`, hm.x - U * 0.022, gy - U * 0.055, fs, accentOf('overstride'), 'r');
          drawPill(c, W, H, `팔꿈치 ${fmtDeg(elb)}°`, elp.x - U * 0.035, elp.y, fs, accentOf('elbow'), 'r');
        }
      }
      return;
    }

    if (sceneId === 'mid') {
      const knee = raw.kneeMid ?? raw.kneeFlex;
      const trunk = raw.trunkMid ?? raw.trunkLean;
      const elb = raw.elbowFlex;
      if (tg.lines) {
        drawArc(c, kn.x, kn.y, hp.x, hp.y, an.x, an.y, U * 0.115, accentOf('kneeMid'), lw * 1.4);
        if (!compact) {
          drawArc(c, hm.x, hm.y, hm.x, hm.y - S, sm.x, sm.y, U * 0.11, accentOf('trunk'), lw * 1.3);
          c.save(); c.strokeStyle = accentOf('kneeMid'); c.lineWidth = lw * 1.2; c.globalAlpha = 0.85;
          line(c, { x: hm.x, y: an.y - U * 0.022 }, { x: hm.x, y: an.y + U * 0.022 });
          line(c, { x: hm.x - U * 0.012, y: an.y }, { x: an.x, y: an.y });
          c.restore();
          drawArc(c, elp.x, elp.y, shp.x, shp.y, wrp.x, wrp.y, U * 0.065, accentOf('elbow'), lw * 1.3);
        }
      }
      if (tg.angles) {
        drawPill(c, W, H, `무릎 ${fmtDeg(knee)}°`, kn.x - U * 0.035, kn.y + U * 0.045, fs, accentOf('kneeMid'), 'r');
        if (!compact) {
          drawPill(c, W, H, `상체 ${fmtDeg(trunk)}°`, sm.x - U * 0.022, sm.y + U * 0.05, fs, accentOf('trunk'), 'r');
          drawPill(c, W, H, `골반선 ${fmtSigned(raw.ankleFwdPct ?? 0)}%`, an.x, an.y + U * 0.07, fs, accentOf('kneeMid'), 'c');
        }
      }
      return;
    }

    if (sceneId === 'toeoff') {
      const ext = raw.kneeExt;
      const thigh = raw.thighBack;
      if (tg.lines) {
        drawArc(c, kn.x, kn.y, hp.x, hp.y, an.x, an.y, U * 0.115, accentOf('kneeExt'), lw * 1.4);
        if (!compact) drawArc(c, hm.x, hm.y, hm.x, hm.y + S, kn.x, kn.y, U * 0.11, accentOf('thighBack'), lw * 1.3);
      }
      if (tg.angles) {
        drawPill(c, W, H, `신전 ${fmtDeg(ext)}°`, kn.x + U * 0.035, kn.y - U * 0.015, fs, accentOf('kneeExt'), 'l');
        if (!compact) {
          drawPill(c, W, H, `대퇴 ${fmtDeg(thigh)}°`, hm.x - U * 0.03, hm.y + U * 0.085, fs, accentOf('thighBack'), 'r');
          drawPill(c, W, H, `발끝 ${fmtDeg(raw.footPitchToeoff)}°`, toe.x + U * 0.025, toe.y - U * 0.055, fs, accentOf('thighBack'), 'l');
        }
      }
      return;
    }

    if (sceneId === 'recovery') {
      const knee = raw.kneeRec ?? raw.kneeFlex;
      if (tg.lines) {
        drawArc(c, kn.x, kn.y, hp.x, hp.y, an.x, an.y, U * 0.115, accentOf('kneeRec'), lw * 1.4);
        if (!compact) {
          dline(c, he, { x: he.x, y: gy }, 'rgba(34,211,238,0.75)', lw, [U * 0.01, U * 0.01]);
          c.save(); c.strokeStyle = accentOf('kneeRec'); c.lineWidth = lw * 1.3;
          line(c, { x: he.x - U * 0.015, y: he.y }, { x: he.x + U * 0.015, y: he.y });
          line(c, { x: he.x - U * 0.015, y: gy }, { x: he.x + U * 0.015, y: gy });
          c.restore();
        }
      }
      if (tg.angles) {
        drawPill(c, W, H, `무릎 ${fmtDeg(knee)}°`, kn.x - U * 0.035, kn.y, fs, accentOf('kneeRec'), 'r');
        if (!compact) drawPill(c, W, H, `뒤꿈치 높이 ${fmtDeg(raw.heelHeightPct)}%`, he.x - U * 0.03, (he.y + gy) / 2, fs, accentOf('kneeRec'), 'r');
      }
      return;
    }
  }

  /* ================= 후면 장면별 ================= */
  if (view === 'rear') {
    const hl = T(pts[23]), hr = T(pts[24]), sl = T(pts[11]), sr = T(pts[12]);
    const centerX = hm.x;

    const pelvicCol = (v) => { const a = Math.abs(v); return a <= 5 ? COLORS.amber : a <= 8 ? COLORS.orange : COLORS.coral; };
    const shoulderCol = (v) => { const a = Math.abs(v); return a <= 3 ? COLORS.amber : a <= 5 ? COLORS.orange : COLORS.coral; };
    const kneeCol = (v) => { const a = Math.abs(v); return a <= 2.5 ? COLORS.amber : a <= 4.5 ? COLORS.orange : COLORS.coral; };
    const footCol = (v) => ((v < -6 || v > 85) ? COLORS.coral : (v < -1 || v > 65) ? COLORS.orange : COLORS.amber);

    const drawPelvic = (emphasize) => {
      const tilt = raw.pelvicTilt ?? 0;
      const col = pelvicCol(tilt);
      if (tg.lines) {
        c.save(); c.strokeStyle = emphasize ? col : COLORS.amber; c.lineWidth = lw * 2.6; c.lineCap = 'round';
        line(c, hl, hr); c.restore();
        const lowPt = tilt >= 0 ? hr : hl;
        drawArc(c, hm.x, hm.y, hm.x - S, hm.y, lowPt.x, lowPt.y, U * 0.135, col, lw * 1.4);
      }
      if (tg.angles) {
        const highSide = tilt >= 0 ? -1 : 1;
        drawPill(c, W, H, `골반 ${fmtAbs(tilt)}°`, hm.x + highSide * U * 0.155, hm.y, fs, col, highSide < 0 ? 'r' : 'l');
      }
    };
    const drawShoulder = () => {
      const tilt = raw.shoulderTilt ?? 0;
      const col = shoulderCol(tilt);
      if (tg.lines) {
        c.save(); c.strokeStyle = COLORS.emerald; c.lineWidth = lw * 2.2; c.globalAlpha = 0.95;
        line(c, sl, sr); c.restore();
        const lowPt = tilt >= 0 ? sr : sl;
        drawArc(c, sm.x, sm.y, sm.x - S, sm.y, lowPt.x, lowPt.y, U * 0.165, col, lw * 1.3);
      }
      if (tg.angles) {
        const highSide = tilt >= 0 ? -1 : 1;
        drawPill(c, W, H, `어깨 ${fmtAbs(tilt)}°`, sm.x + highSide * U * 0.185, sm.y, fs, col, highSide < 0 ? 'r' : 'l');
      }
    };
    const drawKneeAlign = (leg) => {
      const I = SIDE[leg];
      const hp = T(pts[I.hip]), kn = T(pts[I.knee]), an = T(pts[I.ankle]);
      const vg = raw.kneeValgusPct ?? 0;
      const off = raw.ankleOffsetPct ?? 0;
      const col = kneeCol(vg);
      if (tg.lines) {
        dline(c, hp, an, 'rgba(248,250,252,0.65)', lw, [U * 0.012, U * 0.012]);
        c.save(); c.strokeStyle = col; c.lineWidth = lw * 2.2; c.lineCap = 'round';
        line(c, hp, kn); line(c, kn, an); c.restore();
        dot(c, kn, U * 0.014, col, 'rgba(7,12,22,0.9)', lw);
        const by = gy + U * 0.026;
        dline(c, { x: an.x, y: an.y }, { x: an.x, y: by + U * 0.012 }, 'rgba(34,211,238,0.85)', lw, [U * 0.008, U * 0.008]);
        c.save(); c.strokeStyle = footCol(off); c.lineWidth = lw * 1.5;
        line(c, { x: centerX, y: by }, { x: an.x, y: by });
        line(c, { x: centerX, y: by - U * 0.012 }, { x: centerX, y: by + U * 0.012 });
        line(c, { x: an.x, y: by - U * 0.012 }, { x: an.x, y: by + U * 0.012 });
        c.restore();
      }
      if (tg.angles && !compact) {
        const outer = leg === 'R' ? (ctx.sideSign >= 0 ? 1 : -1) : (ctx.sideSign >= 0 ? -1 : 1);
        drawPill(c, W, H, `무릎 ${vg >= 0 ? '안쪽' : '밖'} ${fmtAbs(vg)}%`, kn.x + outer * U * 0.055, kn.y + U * 0.02, fs, col, outer > 0 ? 'l' : 'r');
        drawPill(c, W, H, `착지 ${fmtSigned(off)}%`, an.x + outer * U * 0.05, gy - U * 0.06, fs, footCol(off), outer > 0 ? 'l' : 'r');
      }
    };

    if (sceneId === 'leftMid' || sceneId === 'rightMid') {
      const leg = sceneId === 'leftMid' ? 'L' : 'R';
      if (tg.lines) {
        c.save(); c.strokeStyle = COLORS.amber; c.lineWidth = lw * 1.8; c.globalAlpha = 0.9;
        line(c, hm, sm); c.restore();
      }
      drawPelvic(false);
      if (!compact) drawShoulder();
      drawKneeAlign(leg);
      return;
    }
    if (sceneId === 'maxDrop') {
      if (tg.lines) {
        c.save(); c.strokeStyle = COLORS.amber; c.lineWidth = lw * 1.8; c.globalAlpha = 0.9;
        line(c, hm, sm); c.restore();
      }
      if (!compact) drawShoulder();
      drawPelvic(true);
      return;
    }
    if (sceneId === 'armSwing') {
      if (tg.lines) {
        c.save(); c.strokeStyle = COLORS.emerald; c.lineWidth = lw * 2.0; c.globalAlpha = 0.85;
        line(c, sl, sr); c.restore();
        const wl = T(pts[15]), wr = T(pts[16]);
        dot(c, wl, U * 0.022, COLORS.cyan, 'rgba(7,12,22,0.95)', lw * 1.2);
        dot(c, wr, U * 0.022, COLORS.emerald, 'rgba(7,12,22,0.95)', lw * 1.2);
        const cross = raw.crossoverPct ?? 0;
        if (cross > 0.5) {
          const cw = (raw.crossR ?? 0) >= (raw.crossL ?? 0) ? wr : wl;
          c.save(); c.strokeStyle = COLORS.coral; c.lineWidth = lw * 1.8;
          line(c, cw, { x: centerX, y: cw.y }); c.restore();
        }
      }
      if (tg.angles) {
        const cross = raw.crossoverPct ?? 0;
        const col = cross <= 4 ? COLORS.amber : cross <= 8 ? COLORS.orange : COLORS.coral;
        drawPill(c, W, H, cross > 0.5 ? `교차 ${fmtAbs(cross)}%` : '중심선 교차 없음', centerX, hm.y + U * (compact ? 0.16 : 0.105), fs, col, 'c');
      }
      return;
    }
  }
}

const fmtDeg = (v) => (isFinite(v) ? Math.round(v).toString() : '–');
const fmtAbs = (v) => (isFinite(v) ? (Math.abs(Math.round(v * 10) / 10)).toFixed(1) : '–');
const fmtSigned = (v) => (isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}` : '–');
const fmtPct = (v) => (isFinite(v) ? (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1) : '–');

/* ------------------------------------------------------------------ */
/* PNG: 장면별 카드                                                       */
/* ------------------------------------------------------------------ */

export function buildSceneExportCanvas({ aspect, num, title, en, badge, badgeStatus, chips, caption, status, frameDraw, overlay }) {
  const W = 1080;
  const frameH = Math.round(W / aspect);
  const F = 186;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = frameH + F;
  const c = cv.getContext('2d');

  frameDraw(c, W, frameH);
  if (overlay) drawOverlay(c, W, frameH, { ...overlay, compact: false, toggles: { lines: true, angles: true, refs: true } });

  // 하단 패널
  c.fillStyle = '#0b1220';
  c.fillRect(0, frameH, W, F);
  const ag = c.createLinearGradient(0, 0, W, 0);
  ag.addColorStop(0, COLORS.emerald); ag.addColorStop(0.6, COLORS.cyan); ag.addColorStop(1, COLORS.amber);
  c.fillStyle = ag; c.fillRect(0, frameH, W, 5);

  c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  c.fillStyle = '#94a3b8'; c.font = `800 30px ${FONT}`;
  c.fillText(num, 40, frameH + 70);
  const nw = c.measureText(num).width;
  c.fillStyle = '#f8fafc'; c.font = `800 40px ${FONT}`;
  c.fillText(title, 40 + nw + 16, frameH + 72);
  const tw = c.measureText(title).width;
  c.fillStyle = '#64748b'; c.font = `600 22px ${FONT}`;
  c.fillText(en, 40 + nw + 16 + tw + 18, frameH + 70);

  // 상태 배지
  const bcol = badgeStatus === 'good' ? COLORS.emerald : COLORS.coral;
  c.font = `700 22px ${FONT}`;
  const bw = c.measureText(badge).width + 36;
  roundRect(c, W - 40 - bw, frameH + 40, bw, 42, 21);
  c.fillStyle = badgeStatus === 'good' ? 'rgba(52,211,153,0.16)' : 'rgba(251,113,133,0.16)';
  c.fill();
  c.strokeStyle = bcol; c.lineWidth = 2; c.stroke();
  c.fillStyle = bcol; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(badge, W - 40 - bw / 2, frameH + 62);
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';

  // 지표 칩 (폭을 넘으면 글자 크기를 줄여서 한 줄에 맞춤)
  const chipLine = chips.join('   ·   ');
  let chipFs = 24;
  c.font = `600 ${chipFs}px ${FONT}`;
  while (chipFs > 16 && c.measureText(chipLine).width > W - 80) {
    chipFs -= 1; c.font = `600 ${chipFs}px ${FONT}`;
  }
  c.fillStyle = '#cbd5e1';
  c.fillText(chipLine, 40, frameH + 122);
  // 코칭 캡션
  c.fillStyle = status === 'good' ? COLORS.emerald : '#fdba74';
  c.font = `700 26px ${FONT}`;
  c.fillText(caption, 40, frameH + 158);
  // 워터마크
  c.fillStyle = '#64748b'; c.font = `600 17px ${FONT}`; c.textAlign = 'right';
  c.fillText('러닝 폼 분석 · 참고용 2D 자동 분석', W - 40, frameH + 170);
  return cv;
}

/* ------------------------------------------------------------------ */
/* PNG: 4:5 요약 카드 (1080×1350)                                        */
/* ------------------------------------------------------------------ */

const THEMES = {
  dark: {
    bg: '#0a1120', bg2: '#0f1b30', panel: '#111d33', panelBorder: 'rgba(255,255,255,0.10)',
    text: '#f8fafc', muted: '#94a3b8', goodBg: 'rgba(52,211,153,0.10)', goodBorder: 'rgba(52,211,153,0.45)',
    fixBg: 'rgba(251,146,60,0.10)', fixBorder: 'rgba(251,146,60,0.5)', cellBg: '#0b1526',
  },
  light: {
    bg: '#eef2f8', bg2: '#f7f9fc', panel: '#ffffff', panelBorder: 'rgba(15,23,42,0.10)',
    text: '#0f172a', muted: '#5b6b82', goodBg: '#e6f7ef', goodBorder: 'rgba(5,150,105,0.5)',
    fixBg: '#fff1e2', fixBorder: 'rgba(234,88,12,0.5)', cellBg: '#0b1526',
  },
};

function wrapText(c, text, maxW) {
  const words = text.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? cur + ' ' + w : w;
    if (c.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; }
    else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}
function ellipsize(c, text, maxW) {
  if (c.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && c.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

export function buildSummaryCanvas({ theme = 'dark', title = '러닝 폼 분석 리포트', viewLabel, subtitle, scenes, strengths = [], fixes = [] }) {
  const th = THEMES[theme] || THEMES.dark;
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');

  // 배경
  const bg = c.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, th.bg); bg.addColorStop(1, th.bg2);
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  // 장식 원
  c.save();
  const glow = c.createRadialGradient(W * 0.88, 40, 10, W * 0.88, 40, 420);
  glow.addColorStop(0, theme === 'dark' ? 'rgba(52,211,153,0.20)' : 'rgba(5,150,105,0.14)');
  glow.addColorStop(1, 'rgba(52,211,153,0)');
  c.fillStyle = glow; c.fillRect(0, 0, W, 520);
  c.restore();

  const M = 52;

  // 헤더
  c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  c.fillStyle = th.text; c.font = `800 52px ${FONT}`;
  c.fillText(title, M, 96);
  c.fillStyle = th.muted; c.font = `600 24px ${FONT}`;
  c.fillText(subtitle, M, 138);
  // 뷰 배지
  c.font = `800 24px ${FONT}`;
  const vw = c.measureText(viewLabel).width + 44;
  roundRect(c, W - M - vw, 56, vw, 48, 24);
  c.fillStyle = theme === 'dark' ? 'rgba(52,211,153,0.16)' : '#d9f5e9';
  c.fill();
  c.strokeStyle = theme === 'dark' ? COLORS.emerald : '#059669'; c.lineWidth = 2.5; c.stroke();
  c.fillStyle = theme === 'dark' ? COLORS.emerald : '#047857';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(viewLabel, W - M - vw / 2, 81);
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  // 액센트 바
  const ab = c.createLinearGradient(M, 0, M + 230, 0);
  ab.addColorStop(0, COLORS.emerald); ab.addColorStop(1, COLORS.cyan);
  c.fillStyle = ab; roundRect(c, M, 158, 230, 6, 3); c.fill();

  // 장면 그리드 2×2
  const gap = 18;
  const cellW = (W - M * 2 - gap) / 2;
  const frameH = Math.round(cellW * 9 / 16);
  const stripH = 44;
  const rowH = frameH + stripH + gap;
  const gridTop = 186;

  scenes.slice(0, 4).forEach((sc, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = M + col * (cellW + gap);
    const y = gridTop + row * rowH;

    // 프레임 오프스크린
    const off = document.createElement('canvas');
    const aspect = sc.aspect || 16 / 9;
    let ow, oh;
    if (aspect >= 1) { ow = 1000; oh = Math.round(1000 / aspect); }
    else { oh = 1000; ow = Math.round(1000 * aspect); }
    off.width = ow; off.height = oh;
    const oc = off.getContext('2d');
    if (sc.frameDraw) sc.frameDraw(oc, ow, oh);
    if (sc.overlay) drawOverlay(oc, ow, oh, { ...sc.overlay, compact: true, toggles: { lines: true, angles: true, refs: true } });

    // 셀 (커버 크롭)
    c.save();
    roundRect(c, x, y, cellW, frameH, 16); c.clip();
    c.fillStyle = th.cellBg; c.fillRect(x, y, cellW, frameH);
    const srcAspect = ow / oh, dstAspect = cellW / frameH;
    let sx, sy, sw, sh;
    if (srcAspect > dstAspect) { sh = oh; sw = oh * dstAspect; sx = (ow - sw) / 2; sy = 0; }
    else { sw = ow; sh = ow / dstAspect; sx = 0; sy = (oh - sh) / 2; }
    c.drawImage(off, sx, sy, sw, sh, x, y, cellW, frameH);
    c.restore();
    // 테두리
    roundRect(c, x, y, cellW, frameH, 16);
    c.strokeStyle = th.panelBorder; c.lineWidth = 2; c.stroke();

    // 스트립
    const by = y + frameH + 32;
    c.textBaseline = 'alphabetic';
    c.fillStyle = COLORS.emerald; c.font = `800 22px ${FONT}`;
    c.fillText(sc.num, x + 4, by);
    const nw = c.measureText(sc.num).width;
    c.fillStyle = th.text; c.font = `800 24px ${FONT}`;
    c.fillText(sc.title, x + 4 + nw + 10, by);
    const tw = c.measureText(sc.title).width;
    c.fillStyle = th.muted; c.font = `600 21px ${FONT}`;
    const rest = ` · ${sc.stripText || ''}`;
    c.fillText(ellipsize(c, rest, cellW - (nw + 10 + tw) - 8), x + 4 + nw + 10 + tw, by);
  });

  // 요약 박스
  const gridBottom = gridTop + rowH + frameH + stripH;
  let y0 = gridBottom + 16;
  const maxBottom = H - 86;

  // 잘하는 점
  {
    c.font = `600 21px ${FONT}`;
    const lines = [];
    for (const s of strengths.slice(0, 3)) {
      const txt = `• ${s.goodText || s.label}`;
      for (const ln of wrapText(c, txt, W - M * 2 - 44)) lines.push(ln);
    }
    if (!lines.length) lines.push('• 측정된 장면이 적어 잘한 점을 찾지 못했어요.');
    const boxH = 54 + lines.length * 30 + 14;
    roundRect(c, M, y0, W - M * 2, boxH, 18);
    c.fillStyle = th.goodBg; c.fill(); c.strokeStyle = th.goodBorder; c.lineWidth = 2; c.stroke();
    c.fillStyle = '#10b981'; c.font = `800 26px ${FONT}`; c.textAlign = 'left';
    c.fillText('👍 잘하는 점', M + 22, y0 + 40);
    c.fillStyle = th.text; c.font = `600 21px ${FONT}`;
    lines.forEach((ln, i) => c.fillText(ln, M + 22, y0 + 74 + i * 30));
    y0 += boxH + 14;
  }

  // 고칠 점 & 드릴
  {
    const blocks = [];
    c.font = `600 21px ${FONT}`;
    for (const f of fixes.slice(0, 3)) {
      const head = `• ${f.label} ${f.valueText}${f.refShort ? ` · 권장 ${f.refShort}` : ''}${f.note ? ` — ${f.note}` : ''}`;
      const headLines = wrapText(c, head, W - M * 2 - 44).slice(0, 2);
      const drill = f.fixText ? wrapText(c, `→ ${f.fixText}`, W - M * 2 - 60).slice(0, 2) : [];
      blocks.push({ headLines, drill });
    }
    if (!blocks.length) blocks.push({ headLines: ['• 눈에 띄는 개선 포인트는 없어요. 지금 폼을 유지해 보세요!'], drill: [] });

    // 높이 계산
    const calcH = () => 54 + blocks.reduce((s, b) => s + b.headLines.length * 28 + b.drill.length * 25 + 10, 0) + 8;
    let boxH = calcH();
    while (y0 + boxH > maxBottom && blocks.length > 1) { blocks.pop(); boxH = calcH(); }
    roundRect(c, M, y0, W - M * 2, boxH, 18);
    c.fillStyle = th.fixBg; c.fill(); c.strokeStyle = th.fixBorder; c.lineWidth = 2; c.stroke();
    c.fillStyle = '#f97316'; c.font = `800 26px ${FONT}`;
    c.fillText('🔧 고칠 점 & 추천 드릴', M + 22, y0 + 40);
    let ly = y0 + 74;
    for (const b of blocks) {
      c.fillStyle = th.text; c.font = `700 21px ${FONT}`;
      for (const ln of b.headLines) { c.fillText(ln, M + 22, ly); ly += 28; }
      c.fillStyle = th.muted; c.font = `600 20px ${FONT}`;
      for (const ln of b.drill) { c.fillText(ln, M + 36, ly); ly += 25; }
      ly += 10;
    }
  }

  // 푸터
  c.fillStyle = th.muted; c.font = `600 17px ${FONT}`; c.textAlign = 'left';
  c.fillText('참고용 안내: 2D 영상 기반 자동 측정이며 의학적 진단이나 전문 코치 대면 평가를 대체하지 않습니다.', M, H - 44);
  c.textAlign = 'right';
  c.fillText('running-form-analyzer', W - M, H - 20);
  return cv;
}
