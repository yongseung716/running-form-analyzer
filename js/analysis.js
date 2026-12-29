// analysis.js — 2D 러닝 폼 측정·판정 로직 (외부 의존성 없음)
//
// 좌표 규약: "작업 좌표(working)" = x * aspect, y 그대로.
//   → 1 단위 = 프레임 높이. 화면 픽셀 변환은 px = x * H, py = y * H.
// 방향 규약(dir): +1 = 화면 왼쪽→오른쪽, -1 = 오른쪽→왼쪽.
//   dir 를 곱한 값을 "앞쪽(forward)" 양수로 쓴다.

export const LM = Object.freeze({
  NOSE: 0, L_EYE: 2, R_EYE: 5, L_EAR: 7, R_EAR: 8,
  L_SH: 11, R_SH: 12, L_EL: 13, R_EL: 14, L_WR: 15, R_WR: 16,
  L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26, L_ANKLE: 27, R_ANKLE: 28,
  L_HEEL: 29, R_HEEL: 30, L_FOOT: 31, R_FOOT: 32,
});

export const SIDE = Object.freeze({
  L: { hip: 23, knee: 25, ankle: 27, heel: 29, foot: 31, sh: 11, el: 13, wr: 15, hand: 19 },
  R: { hip: 24, knee: 26, ankle: 28, heel: 30, foot: 32, sh: 12, el: 14, wr: 16, hand: 20 },
});

/* ------------------------------------------------------------------ */
/* 기본 기하 헬퍼                                                       */
/* ------------------------------------------------------------------ */

export function toWorking(lm, aspect) {
  const out = new Array(33);
  for (let i = 0; i < 33; i++) {
    const p = lm[i];
    if (p) out[i] = { x: p.x * aspect, y: p.y, v: p.visibility ?? p.v ?? 1, z: p.z ?? 0 };
    else out[i] = { x: 0, y: 0, v: 0, z: 0 };
  }
  return out;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: (a.v + b.v) / 2 });

export function angleAt(a, b, c) {
  const ux = a.x - b.x, uy = a.y - b.y, wx = c.x - b.x, wy = c.y - b.y;
  const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
  if (lu < 1e-9 || lw < 1e-9) return NaN;
  const d = (ux * wx + uy * wy) / (lu * lw);
  return Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI;
}

export function kneeFlex(h, k, a) { return 180 - angleAt(h, k, a); }
export function elbowFlex(s, e, w) { return 180 - angleAt(s, e, w); }

// 아래 방향 벡터(p→q)가 앞쪽으로 기울어진 각도 (deg). 앞이 +.
export function angleFromDown(p, q, dir) {
  return Math.atan2(dir * (q.x - p.x), q.y - p.y) * 180 / Math.PI;
}

// 몸통(골반→어깨)이 수직에서 앞으로 기울어진 각도 (deg). 앞이 +.
export function torsoLean(hipMid, shMid, dir) {
  return Math.atan2(dir * (shMid.x - hipMid.x), hipMid.y - shMid.y) * 180 / Math.PI;
}

// 발(뒤꿈치→발끝)이 수평선 아래로 향한 각도 (deg). 발끝이 아래면 + (전족/뒤꿈치 들림), 뒤꿈치 착지면 −.
export function footPitch(heel, toe, dir) {
  const fx = dir * (toe.x - heel.x);
  const fy = toe.y - heel.y;
  return Math.atan2(fy, Math.max(1e-4, fx)) * 180 / Math.PI;
}

const median = (arr) => {
  if (!arr.length) return NaN;
  const a = arr.slice().sort((x, y) => x - y);
  const n = a.length;
  return n % 2 ? a[n >> 1] : (a[(n >> 1) - 1] + a[n >> 1]) / 2;
};
const quantile = (arr, q) => {
  if (!arr.length) return NaN;
  const a = arr.slice().sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.floor((a.length - 1) * q)))];
};

/* ------------------------------------------------------------------ */
/* 공통 컨텍스트: 신장(추정)·지면                                              */
/* ------------------------------------------------------------------ */

export function makeContext(frames) {
  const aspect = frames[0]?.aspect || 16 / 9;
  const torsos = [];
  const footYs = [];
  for (const f of frames) {
    const p = toWorking(f.lm, aspect);
    const hm = mid(p[23], p[24]), sm = mid(p[11], p[12]);
    if (Math.min(p[11].v, p[12].v, p[23].v, p[24].v) > 0.4) torsos.push(dist(hm, sm));
    for (const i of [29, 30, 31, 32]) if (p[i].v > 0.3) footYs.push(p[i].y);
  }
  const torso = torsos.length ? median(torsos) : 0.25;
  const height = Math.max(0.05, torso / 0.30); // 골반-어깨 길이 ≈ 신장의 30%
  const groundY = footYs.length ? quantile(footYs, 0.985) : 0.95;
  return { aspect, height, torso, groundY };
}

function detectDirection(prepped) {
  let score = 0, n = 0;
  for (const f of prepped) {
    const p = f.pts;
    for (const [h, t] of [[29, 31], [30, 32]]) {
      if (p[t].v > 0.4 && p[h].v > 0.4) {
        const dx = p[t].x - p[h].x;
        if (Math.abs(dx) > 0.005) { score += Math.sign(dx) * Math.min(1, Math.abs(dx) / 0.03); n++; }
      }
    }
  }
  if (n >= 4 && Math.abs(score) / n > 0.25) return score > 0 ? 1 : -1;
  // 보조: 코 vs 귀
  let s2 = 0, n2 = 0;
  for (const f of prepped) {
    const p = f.pts;
    const earMidX = (p[7].x + p[8].x) / 2;
    if (p[0].v > 0.4 && Math.max(p[7].v, p[8].v) > 0.4) {
      const dx = p[0].x - earMidX;
      if (Math.abs(dx) > 0.004) { s2 += Math.sign(dx); n2++; }
    }
  }
  if (n2 >= 4 && Math.abs(s2) / n2 > 0.3) return s2 > 0 ? 1 : -1;
  // 보조: 골반 중심의 이동 방향
  if (prepped.length >= 2) {
    const dx = prepped[prepped.length - 1].pts[23].x - prepped[0].pts[23].x;
    if (Math.abs(dx) > 0.01) return dx > 0 ? 1 : -1;
  }
  return 1;
}

const visOf = (p, inds) => {
  let s = 0;
  for (const i of inds) s += p[i].v || 0;
  return s / inds.length;
};

/* ------------------------------------------------------------------ */
/* 접지 구간(스탠스) 탐지                                                */
/* ------------------------------------------------------------------ */

function footBottom(p, I) {
  return Math.max(p[I.heel].y, p[I.foot].y);
}

// 연속 contact 구간 목록. {start, end, len, partial}
function stanceRuns(prepped, leg, ctx) {
  const I = SIDE[leg];
  const thr = ctx.groundY - ctx.height * 0.012;
  const runs = [];
  let start = -1;
  for (let i = 0; i < prepped.length; i++) {
    const p = prepped[i].pts;
    const ok = p[I.heel].v > 0.25 && p[I.foot].v > 0.25 &&
      footBottom(p, I) >= thr &&
      p[I.ankle].y > ctx.groundY - ctx.height * 0.22;
    if (ok && start < 0) start = i;
    if ((!ok || i === prepped.length - 1) && start >= 0) {
      const end = ok ? i : i - 1;
      runs.push({ start, end, len: end - start + 1, partial: start === 0 || end === prepped.length - 1 });
      start = -1;
    }
  }
  return runs.filter(r => r.len >= 1);
}

/* ------------------------------------------------------------------ */
/* 측면 분석                                                             */
/* ------------------------------------------------------------------ */

export function analyzeSide(frames) {
  const ctx = makeContext(frames);
  const aspect = ctx.aspect;
  const prepped = frames.map(f => ({ t: f.t, pts: toWorking(f.lm, aspect) }));
  const dir = detectDirection(prepped);
  ctx.dir = dir;
  ctx.view = 'side';

  // 가까운 쪽(가시성 높은 쪽)
  let vL = 0, vR = 0;
  for (const f of prepped) {
    vL += visOf(f.pts, [11, 13, 15, 23, 25, 27, 29]);
    vR += visOf(f.pts, [12, 14, 16, 24, 26, 28, 30]);
  }
  const nearSide = vR >= vL ? 'R' : 'L';
  const farSide = nearSide === 'R' ? 'L' : 'R';
  ctx.nearSide = nearSide;

  const runsNear = stanceRuns(prepped, nearSide, ctx);
  const runsFar = stanceRuns(prepped, farSide, ctx);

  // 우선 순위: 완전한 구간 + 가까운 쪽 다리 + 가시성
  const scoreRun = (r, leg) => {
    let v = 0;
    const I = SIDE[leg];
    for (let i = r.start; i <= r.end; i++) v += visOf(prepped[i].pts, [I.hip, I.knee, I.ankle, I.heel]);
    v /= Math.max(1, r.len);
    return (r.partial ? 0 : 10) + (leg === nearSide ? 3 : 0) + v + Math.min(2, r.len * 0.05);
  };
  const cands = [
    ...runsNear.map(r => ({ r, leg: nearSide })),
    ...runsFar.map(r => ({ r, leg: farSide })),
  ].sort((a, b) => scoreRun(b.r, b.leg) - scoreRun(a.r, a.leg));

  const scenes = [];
  const fallback = cands.length === 0;
  let leg = nearSide;

  if (!fallback) {
    const best = cands[0];
    leg = best.leg;
    const { start, end } = best.r;
    const I = SIDE[leg];

    // 착지: 접지 첫 구간 중 발이 가장 앞(또는 첫 프레임)
    let icIdx = start;
    let bestFwd = -Infinity;
    for (let i = start; i <= Math.min(end, start + 2); i++) {
      const p = prepped[i].pts;
      const hipMidX = (p[23].x + p[24].x) / 2;
      const fwd = dir * (p[I.ankle].x - hipMidX);
      if (fwd > bestFwd) { bestFwd = fwd; icIdx = i; }
    }
    // 중간지지: 골반 수직선과 발목이 가장 가까운 순간
    let midIdx = start, bestAbs = Infinity;
    for (let i = icIdx; i <= end; i++) {
      const p = prepped[i].pts;
      const hipMidX = (p[23].x + p[24].x) / 2;
      const off = Math.abs(dir * (p[I.ankle].x - hipMidX));
      if (off < bestAbs) { bestAbs = off; midIdx = i; }
    }
    if (midIdx < icIdx) midIdx = icIdx;
    const toeoffIdx = end;

    // 회수: 같은 다리의 다음 스윙 구간에서 무릎 굴곡 최대
    const sameRuns = leg === nearSide ? runsNear : runsFar;
    const next = sameRuns.find(r => r.start > toeoffIdx);
    const swStart = toeoffIdx + 1;
    const swEnd = next ? next.start - 1 : prepped.length - 1;
    let recIdx = Math.min(prepped.length - 1, swStart);
    let bestFlex = -Infinity;
    for (let i = swStart; i <= Math.max(swStart, swEnd); i++) {
      const p = prepped[i].pts;
      const f = kneeFlex(p[I.hip], p[I.knee], p[I.ankle]);
      if (f > bestFlex) { bestFlex = f; recIdx = i; }
    }
    if (swEnd < swStart) {
      // 스윙 구간이 없으면 전체에서 무릎 굴곡 최대
      bestFlex = -Infinity;
      for (let i = 0; i < prepped.length; i++) {
        const p = prepped[i].pts;
        const f = kneeFlex(p[I.hip], p[I.knee], p[I.ankle]);
        if (f > bestFlex) { bestFlex = f; recIdx = i; }
      }
    }

    scenes.push({ id: 'contact', idx: icIdx, leg });
    scenes.push({ id: 'mid', idx: midIdx, leg });
    scenes.push({ id: 'toeoff', idx: toeoffIdx, leg });
    scenes.push({ id: 'recovery', idx: recIdx, leg });
  } else {
    // 폴백: 접지 탐지 실패 — 각도 기반 추정
    const I = SIDE[nearSide];
    let icIdx = 0, midIdx = 0, toeIdx = 0, recIdx = 0, bestFlex = -Infinity;
    let bestLow = -Infinity, bestAbs = Infinity, bestBack = -Infinity;
    for (let i = 0; i < prepped.length; i++) {
      const p = prepped[i].pts;
      const hipMidX = (p[23].x + p[24].x) / 2;
      const off = dir * (p[I.ankle].x - hipMidX);
      if (p[I.ankle].y > bestLow) { bestLow = p[I.ankle].y; icIdx = i; }
      if (Math.abs(off) < bestAbs) { bestAbs = Math.abs(off); midIdx = i; }
      if (-off > bestBack) { bestBack = -off; toeIdx = i; }
      const f = kneeFlex(p[I.hip], p[I.knee], p[I.ankle]);
      if (f > bestFlex) { bestFlex = f; recIdx = i; }
    }
    scenes.push({ id: 'contact', idx: icIdx, leg: nearSide, fallback: true });
    scenes.push({ id: 'mid', idx: midIdx, leg: nearSide, fallback: true });
    scenes.push({ id: 'toeoff', idx: toeIdx, leg: nearSide, fallback: true });
    scenes.push({ id: 'recovery', idx: recIdx, leg: nearSide, fallback: true });
  }

  // 이름·시각 정리
  const titles = {
    contact: ['착지', 'Initial Contact'],
    mid: ['중간 지지', 'Mid-Stance'],
    toeoff: ['밀어내기', 'Toe-Off'],
    recovery: ['뒷다리 회수', 'Recovery'],
  };
  for (const s of scenes) {
    s.title = titles[s.id][0];
    s.en = titles[s.id][1];
    s.t = prepped[s.idx].t;
    s.t0 = prepped[0].t;
    s.t1 = prepped[prepped.length - 1].t;
  }

  // 사이클 지표
  const I = SIDE[nearSide];
  const elbowVals = [];
  const armAngles = [];
  for (const f of prepped) {
    const p = f.pts;
    if (Math.min(p[I.sh].v, p[I.el].v, p[I.wr].v) > 0.4) {
      const ef = elbowFlex(p[I.sh], p[I.el], p[I.wr]);
      if (isFinite(ef) && ef > 15 && ef < 175) elbowVals.push(ef);
      if (Math.min(p[I.sh].v, p[I.el].v) > 0.4) armAngles.push(angleFromDown(p[I.sh], p[I.el], dir));
    }
  }
  const armFwdMax = armAngles.length ? Math.max(...armAngles) : NaN;
  const armBackMax = armAngles.length ? -Math.min(...armAngles) : NaN;

  // 케이던스: 양발 접지 시작 시각
  const events = [];
  for (const r of [...runsNear.map(r => ({ r, leg: nearSide })), ...runsFar.map(r => ({ r, leg: farSide }))]) {
    if (r.r.start === 0) continue; // 영상 시작과 겹친 구간은 시작 시각 불명
    events.push(prepped[r.r.start].t);
  }
  events.sort((a, b) => a - b);
  const uniq = [];
  for (const t of events) if (!uniq.length || t - uniq[uniq.length - 1] > 0.12) uniq.push(t);
  const diffs = [];
  for (let i = 1; i < uniq.length; i++) diffs.push(uniq[i] - uniq[i - 1]);
  let cadence = NaN, cadenceReliable = false, cadenceNote = '접지 반복이 부족해 추정 불가';
  if (diffs.length >= 2) {
    const md = median(diffs);
    const spread = (Math.max(...diffs) - Math.min(...diffs)) / md;
    if (md > 0.18 && md < 0.75) {
      cadence = 60 / md;
      cadenceReliable = spread <= 0.18;
      cadenceNote = cadenceReliable
        ? `접지 ${diffs.length + 1}회 기준`
        : '접지 간격이 불규칙해 참고용 추정';
      if (!cadenceReliable) cadence = NaN;
    }
  }

  return {
    view: 'side',
    ctx,
    srcFrames: frames,
    scenes,
    cycle: {
      elbowMed: elbowVals.length ? median(elbowVals) : NaN,
      armFwdMax, armBackMax,
      armRange: (isFinite(armFwdMax) && isFinite(armBackMax)) ? armFwdMax + armBackMax : NaN,
      cadence, cadenceReliable, cadenceNote,
      fallback,
    },
    quality: qualityFlags(prepped, ctx),
  };
}

/* ------------------------------------------------------------------ */
/* 측면: 장면별 원시 측정값                                               */
/* ------------------------------------------------------------------ */

export function sideSceneEval(id, pts, ctx, leg) {
  const I = SIDE[leg];
  const dir = ctx.dir;
  const hip = pts[I.hip], knee = pts[I.knee], ankle = pts[I.ankle], heel = pts[I.heel], toe = pts[I.foot];
  const hipMid = mid(pts[23], pts[24]);
  const shMid = mid(pts[11], pts[12]);
  const out = { leg };
  out.kneeFlex = kneeFlex(hip, knee, ankle);
  out.trunkLean = torsoLean(hipMid, shMid, dir);
  out.elbowFlex = elbowFlex(pts[I.sh], pts[I.el], pts[I.wr]);
  out.armAngle = angleFromDown(pts[I.sh], pts[I.el], dir);
  out.ankleFwdPct = dir * (ankle.x - hipMid.x) / ctx.height * 100;
  out.heelHeightPct = (ctx.groundY - heel.y) / ctx.height * 100;

  if (id === 'contact') {
    out.overstridePct = out.ankleFwdPct;
    out.shinAngle = angleFromDown(knee, ankle, dir);
    out.kneeIC = out.kneeFlex;
    out.trunkIC = out.trunkLean;
    out.footPitch = footPitch(heel, toe, dir);
    out.strikeType = out.footPitch < -8 ? 'heel' : out.footPitch > 8 ? 'forefoot' : 'midfoot';
  } else if (id === 'mid') {
    out.kneeMid = out.kneeFlex;
    out.trunkMid = out.trunkLean;
  } else if (id === 'toeoff') {
    out.kneeExt = angleAt(hip, knee, ankle);
    out.thighBack = -angleFromDown(hip, knee, dir);
    out.trunkToeoff = out.trunkLean;
    out.footPitchToeoff = footPitch(heel, toe, dir);
  } else if (id === 'recovery') {
    out.kneeRec = out.kneeFlex;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 판정 규칙 (한국어)                                                     */
/* ------------------------------------------------------------------ */

const f0 = (v) => (isFinite(v) ? Math.round(v).toString() : '–');
const f1 = (v) => (isFinite(v) ? (Math.round(v * 10) / 10).toFixed(1) : '–');
const sgn1 = (v) => (isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}` : '–');
const sgn0 = (v) => (isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(0)}` : '–');

export const STRIKE_LABEL = { heel: '뒤꿈치(후족) 착지 경향', midfoot: '중족(플랫) 착지 경향', forefoot: '앞발(전족) 착지 경향' };
export const LEG_KO = { L: '왼쪽', R: '오른쪽' };
export const LEG_SHORT = { L: '왼발', R: '오른발' };

// 좋은 자세 각도 기준표: 지표별 쉬운 설명·한 줄 팁·게이지 축.
// gauge 의 goodMin~goodMax / warnMin~warnMax 는 위 판정(status) 경계와 같은 값이다.
export const METRIC_GUIDE = {
  side: {
    overstride: {
      what: '착지 순간 발목이 골반(근사 무게중심) 수직선보다 몸 앞으로 나온 정도예요(신장 대비 %).',
      lowTip: '보폭이 짧아 추진력이 약할 수 있어요.',
      highTip: '발이 몸보다 앞에 닿아 제동 충격이 커져요(무릎·정강이 부담).',
      tip: '이론상 정확한 기준은 몸 전체 무게중심(COM) 수직선이고, 2D 영상에서는 골반 중심을 근사 무게중심으로 써요.',
      gauge: { min: -4, max: 20, goodMin: -4, goodMax: 6, warnMin: -4, warnMax: 10, unit: '%' },
    },
    shin: {
      what: '착지 순간 정강이가 세로에서 앞(+) 또는 뒤(−)로 기울어진 각도예요.',
      lowTip: '뒤로 기울면(음수) 무릎이 발보다 앞서 충격이 무릎에 몰릴 수 있어요.',
      highTip: '앞으로 기울면(양수) 발이 몸 앞에 닿아 제동이 걸려요.',
      gauge: { min: -20, max: 20, goodMin: -8, goodMax: 8, warnMin: -13, warnMax: 13, unit: '°' },
    },
    kneeIC: {
      what: '착지 순간 엉덩이–무릎–발목이 굽은 각도예요.',
      lowTip: '15° 미만으로 거의 펴져 있으면 충격이 그대로 무릎으로 전해져요.',
      highTip: '32°를 넘게 많이 굽으면 보폭이 짧고 추진이 둔해질 수 있어요.',
      gauge: { min: 0, max: 60, goodMin: 15, goodMax: 32, warnMin: 8, warnMax: 42, unit: '°' },
    },
    kneeMid: {
      what: '몸을 받아 넘기는 중간 지지 순간의 무릎 굴곡 각도예요. 이때 발목이 골반(근사 중심) 수직선 아래로 들어오면 좋아요.',
      lowTip: '32° 미만으로 너무 펴지면 충격을 흡수하지 못해 위로 올라와요.',
      highTip: '50°를 넘게 굽으면 무릎·허벅지 부담이 커지고 탄력이 떨어져요.',
      gauge: { min: 15, max: 70, goodMin: 32, goodMax: 50, warnMin: 22, warnMax: 58, unit: '°' },
    },
    trunk: {
      what: '골반–어깨 선이 수직에서 앞으로 기울어진 각도예요.',
      lowTip: '5° 미만으로 너무 서거나 뒤로 젖혀지면 추진이 약해요.',
      highTip: '12°를 넘게 숙이면 시야가 아래로 쏠리고 허리 부담이 커져요.',
      gauge: { min: -5, max: 25, goodMin: 5, goodMax: 12, warnMin: 2, warnMax: 16, unit: '°' },
    },
    kneeExt: {
      what: '발이 떨어지기 직전 엉덩이–무릎–발목이 펴진 각도예요.',
      lowTip: '150° 미만이면 다리를 덜 펴서 뒤로 밀어내는 추진력이 약해요.',
      highTip: '180°에 가깝게 완전히 펴는 건 괜찮지만, 무릎이 뒤로 꺾이지 않게 해요.',
      gauge: { min: 110, max: 180, goodMin: 150, goodMax: 180, warnMin: 135, warnMax: 180, unit: '°' },
    },
    thighBack: {
      what: '밀어내기 순간 허벅지가 골반 아래 수직선에서 뒤로 기울어진 각도예요.',
      lowTip: '14° 미만이면 엉덩이(고관절)를 덜 써서 추진이 약해요.',
      highTip: '너무 크면 보폭이 과해지고 허벅지 앞쪽·고관절 부담이 커질 수 있어요.',
      gauge: { min: 0, max: 35, goodMin: 14, goodMax: 35, warnMin: 7, warnMax: 35, unit: '°' },
    },
    kneeRec: {
      what: '뒷다리를 앞으로 회수할 때 무릎이 접힌 최대 각도예요.',
      lowTip: '85° 미만이면 발뒤꿈치가 엉덩이 쪽으로 덜 올라와 회수가 무거워요.',
      highTip: '125°를 넘으면 발뒤꿈치가 엉덩이에 붙어 햄스트링 부담이 커져요.',
      gauge: { min: 50, max: 150, goodMin: 85, goodMax: 125, warnMin: 70, warnMax: 140, unit: '°' },
    },
    elbow: {
      what: '착지 장면 기준 팔꿈치를 굽힌 각도예요.',
      lowTip: '75° 미만으로 펴지면 팔이 길어져 스윙이 무거워져요.',
      highTip: '105°를 넘게 굽히면 팔에 힘이 들어 어깨가 경직돼요.',
      gauge: { min: 30, max: 140, goodMin: 75, goodMax: 105, warnMin: 60, warnMax: 120, unit: '°' },
    },
    armSwing: {
      what: '위팔이 수직에서 앞·뒤로 흔들린 최대 각도와 그 합이에요.',
      lowTip: '앞 18°·뒤 12°보다 작으면 팔로 리듬을 못 만들 수 있어요.',
      highTip: '총 100°를 넘으면 상체가 비틀려 에너지가 새요.',
      gauge: { min: 0, max: 160, goodMin: 0, goodMax: 100, warnMin: 0, warnMax: 125, unit: '°', caption: '총 스윙' },
    },
    cadence: {
      what: '1분당 발이 착지하는 횟수예요(접지 간격에서 추정).',
      lowTip: '165 spm 미만이면 보폭이 커져 오버스트라이드가 생기기 쉬워요.',
      highTip: '185 spm를 넘으면 보폭이 짧아져 종아리·발목 피로가 늘 수 있어요.',
      gauge: { min: 140, max: 210, goodMin: 165, goodMax: 185, warnMin: 155, warnMax: 195, unit: ' spm' },
    },
    strike: {
      what: '착지 순간 발이 지면과 닿는 각도로 본 착지 유형이에요(뒤꿈치·중족·앞발).',
      tip: '뒤꿈치·중족·앞발 착지 모두 장단이 있어요. 옳고 그름보다 다른 지표와 함께 참고하세요.',
      gauge: null,
    },
  },
  rear: {
    pelvicDrop: {
      what: '한 발로 지지할 때 반대쪽 골반이 아래로 떨어진 최대 각도예요.',
      lowTip: '작을수록 골반이 수평을 잘 유지해요(0°에 가까울수록 좋아요).',
      highTip: '5°를 넘으면 중둔근이 약해 지지 다리 반대쪽 골반이 떨어져요.',
      gauge: { min: 0, max: 15, goodMin: 0, goodMax: 5, warnMin: 0, warnMax: 8, unit: '°' },
    },
    kneeValgus: {
      what: '지지할 때 무릎이 엉덩이–발목 선에서 안쪽(+)·바깥쪽(−)으로 벗어난 정도예요(다리 길이 대비 %).',
      lowTip: '바깥(−)으로 벌어지면 엉덩이 안정이 약할 수 있어요.',
      highTip: '안쪽(+)으로 무너지면 무릎 관절 부담이 커져요.',
      gauge: { min: -8, max: 8, goodMin: -2.5, goodMax: 2.5, warnMin: -4.5, warnMax: 4.5, unit: '%' },
    },
    footCross: {
      what: '지지 순간 발이 몸 중심선에서 안쪽(음수)·바깥쪽(양수)으로 얼마나 떨어졌는지예요(어깨너비 대비 %).',
      lowTip: '안쪽으로 넘으면(음수) 발이 몸 앞을 가로질러 균형이 흔들려요(크로스오버).',
      highTip: '65%를 넘게 넓으면 발이 벌어져 골반이 좌우로 흔들려요.',
      gauge: { min: -15, max: 100, goodMin: -1, goodMax: 65, warnMin: -6, warnMax: 85, unit: '%' },
    },
    wristCross: {
      what: '손목이 몸 중심선을 안쪽으로 넘어간 최대 거리예요(어깨너비 대비 %).',
      lowTip: '0%에 가까울수록 팔이 몸 옆에서 앞뒤로 곧게 흔들려요.',
      highTip: '4%를 넘으면 팔이 몸 앞을 가로질러 상체가 비틀려요.',
      gauge: { min: 0, max: 20, goodMin: 0, goodMax: 4, warnMin: 0, warnMax: 8, unit: '%' },
    },
    shoulderTilt: {
      what: '어깨선이 수평에서 좌우로 기울어진 최대 각도예요.',
      lowTip: '0°에 가까울수록 어깨가 수평을 잘 유지해요.',
      highTip: '3°를 넘으면 한쪽 어깨·팔에 힘이 쏠려요.',
      gauge: { min: 0, max: 10, goodMin: 0, goodMax: 3, warnMin: 0, warnMax: 5, unit: '°' },
    },
    trunkLat: {
      what: '몸통이 좌우로 기울어진 최대 각도예요.',
      lowTip: '0°에 가까울수록 상체가 곧게 유지돼요.',
      highTip: '4°를 넘으면 중심이 한쪽으로 쏠려 골반·발목에 부담이 가요.',
      gauge: { min: 0, max: 12, goodMin: 0, goodMax: 4, warnMin: 0, warnMax: 7, unit: '°' },
    },
    armSym: {
      what: '왼팔·오른팔의 위아래 스윙 높이 차이예요(%).',
      lowTip: '작을수록 좌우 팔 스윙이 고르게 대칭돼요.',
      highTip: '10%를 넘으면 한쪽 팔 스윙이 작아 좌우 균형이 무너져요.',
      gauge: { min: 0, max: 40, goodMin: 0, goodMax: 10, warnMin: 0, warnMax: 20, unit: '%' },
    },
  },
};

export function sideReport(a, raw) {
  const items = [];
  const c = raw.contact || {}, m = raw.mid || {}, t = raw.toeoff || {}, r = raw.recovery || {};
  const cyc = a.cycle;
  const add = (o) => { if (o) items.push(o); };

  // 1. 오버스트라이드
  if (isFinite(c.overstridePct)) {
    const v = c.overstridePct;
    add({
      key: 'overstride', scene: 'contact', priority: 10, label: '착지 오버스트라이드',
      num: v, valueText: `${sgn1(v)}%`, refShort: '≤6%', refText: '신장 대비 6% 이하',
      status: v <= 6 ? 'good' : v <= 10 ? 'warn' : 'bad',
      shortGood: '착지가 몸 아래 가까워요', shortFix: '보폭을 조금 줄여 보세요',
      goodText: '착지 발이 몸통 바로 아래 가까이 들어와 오버스트라이드가 적어요.',
      fixText: '착지 발이 몸보다 앞에 나와 있어요. 보폭을 5%만 줄이고 케이던스를 분당 5~10걸음 올려 보세요(메트로놈 170~180).',
    });
  }
  // 2. 착지 정강이 각도
  if (isFinite(c.shinAngle)) {
    const v = c.shinAngle, av = Math.abs(v);
    add({
      key: 'shin', scene: 'contact', priority: 7, label: '착지 정강이 각도',
      num: v, valueText: `${sgn1(v)}°`, refShort: '±8°', refText: '세로 기준 ±8° 이내',
      status: av <= 8 ? 'good' : av <= 13 ? 'warn' : 'bad',
      shortGood: '정강이 각도 안정', shortFix: '정강이를 세로에 가깝게',
      goodText: '착지 순간 정강이가 세로에 가까워 충격이 곧게 전달돼요.',
      fixText: v > 0
        ? '착지 때 정강이가 앞으로 기울어요(오버스트라이드). 발이 몸 아래에 닿도록 살짝 끌어당기듯 내려놓아 보세요.'
        : '착지 때 무릎이 발보다 많이 앞서요. 발을 몸 아래에 차분히 내려놓도록 보폭을 조금 조절해 보세요.',
    });
  }
  // 3. 착지 무릎 굴곡
  if (isFinite(c.kneeIC)) {
    const v = c.kneeIC;
    const st = (v >= 15 && v <= 32) ? 'good' : ((v >= 8 && v < 15) || (v > 32 && v <= 42)) ? 'warn' : 'bad';
    add({
      key: 'kneeIC', scene: 'contact', priority: 8, label: '착지 무릎 굴곡',
      num: v, valueText: `${f0(v)}°`, refShort: '15~32°', refText: '15~32°',
      status: st,
      shortGood: '무릎 충격 흡수 좋아요', shortFix: '착지 무릎 굴곡을 조절해요',
      goodText: '착지 때 무릎이 적절히 굽어 충격을 부드럽게 흡수해요.',
      fixText: v < 15
        ? '착지 때 무릎이 거의 펴져 있어요. 무릎 힘을 살짝 빼고 부드럽게 받아 주세요.'
        : '착지 때 무릎이 많이 굽어 있어요. 보폭을 줄이고 착지를 가볍게 가져가 보세요.',
    });
  }
  // 4. 중간지지 무릎 굴곡
  if (isFinite(m.kneeMid)) {
    const v = m.kneeMid;
    const st = (v >= 32 && v <= 50) ? 'good' : ((v >= 22 && v < 32) || (v > 50 && v <= 58)) ? 'warn' : 'bad';
    add({
      key: 'kneeMid', scene: 'mid', priority: 9, label: '중간지지 무릎 굴곡',
      num: v, valueText: `${f0(v)}°`, refShort: '32~50°', refText: '32~50°',
      status: st,
      shortGood: '중간 지지 안정적', shortFix: '중간 지지 무릎을 살짝 굽혀요',
      goodText: '중간 지지에서 무릎이 적당히 굽어 하중을 잘 받아 줘요.',
      fixText: v < 32
        ? '중간 지지에서 무릎이 너무 펴져 충격이 그대로 올라와요. 무릎을 살짝 굽힌 채 몸을 넘겨 주세요.'
        : '중간 지지에서 무릎이 너무 많이 굽어요. 상체를 세우고 엉덩이로 지지해 보세요.',
    });
  }
  // 5. 상체 전경각
  if (isFinite(m.trunkMid)) {
    const v = m.trunkMid;
    const st = (v >= 5 && v <= 12) ? 'good' : ((v >= 2 && v < 5) || (v > 12 && v <= 16)) ? 'warn' : 'bad';
    add({
      key: 'trunk', scene: 'mid', priority: 6, label: '상체 전경각',
      num: v, valueText: `앞 ${f1(v)}°`, refShort: '5~12°', refText: '앞으로 5~12°',
      status: st,
      shortGood: '상체 기울기 좋아요', shortFix: '상체를 5~10° 앞으로',
      goodText: '상체가 5~12° 앞으로 기울어 추진에 좋은 몸통 자세예요.',
      fixText: v < 5
        ? '상체가 너무 수직이거나 뒤로 젖혀져요. 발목부터 몸 전체를 5~10° 앞으로 기울여 보세요(허리만 꺾지 말고).'
        : '상체가 너무 앞으로 숙여졌어요. 시선은 정면, 배에 힘을 주고 상체를 조금 세워 보세요.',
    });
  }
  // 6. 밀어내기 무릎 신전
  if (isFinite(t.kneeExt)) {
    const v = t.kneeExt;
    add({
      key: 'kneeExt', scene: 'toeoff', priority: 9, label: '밀어내기 무릎 신전',
      num: v, valueText: `${f0(v)}°`, refShort: '≥150°', refText: '150° 이상',
      status: v >= 150 ? 'good' : v >= 135 ? 'warn' : 'bad',
      shortGood: '밀어내기 추진 좋아요', shortFix: '밀어내기 때 다리를 더 펴요',
      goodText: '밀어내기에서 뒷다리가 잘 펴져 추진력이 좋아요.',
      fixText: '밀어내기에서 다리가 덜 펴져요. 엉덩이까지 밀어내는 느낌으로 스트라이드 아웃 드릴 20m×3회를 해보세요.',
    });
  }
  // 7. 밀어내기 대퇴 후방각
  if (isFinite(t.thighBack)) {
    const v = t.thighBack;
    add({
      key: 'thighBack', scene: 'toeoff', priority: 5, label: '밀어내기 대퇴 후방각',
      num: v, valueText: `${f1(v)}°`, refShort: '≥14°', refText: '14° 이상',
      status: v >= 14 ? 'good' : v >= 7 ? 'warn' : 'bad',
      shortGood: '고관절 밀어내기 좋아요', shortFix: '뒤로 더 길게 밀어내요',
      goodText: '고관절까지 잘 밀어내요(뒤로 차는 각도가 충분).',
      fixText: '뒤로 차는 다리가 짧아요. 엎드려 다리 들기 12회×3세트와 가벼운 스트라이드로 고관절 신전을 늘려 보세요.',
    });
  }
  // 8. 뒷다리 회수 무릎 굴곡
  if (isFinite(r.kneeRec)) {
    const v = r.kneeRec;
    const st = (v >= 85 && v <= 125) ? 'good' : ((v >= 70 && v < 85) || (v > 125 && v <= 140)) ? 'warn' : 'bad';
    add({
      key: 'kneeRec', scene: 'recovery', priority: 8, label: '뒷다리 회수 무릎 굴곡',
      num: v, valueText: `${f0(v)}°`, refShort: '85~125°', refText: '85~125°',
      status: st,
      shortGood: '뒷다리 회수 가벼워요', shortFix: '회수 각도를 조절해요',
      goodText: '뒷다리 회수가 85~125°로 가볍고 효율적이에요.',
      fixText: v < 85
        ? '회수 때 발뒤꿈치가 엉덩이 쪽으로 충분히 안 올라와요. B스킵(발뒤꿈치 차기) 20m×3회를 해보세요.'
        : '발뒤꿈치가 엉덩이에 너무 세게 붙어요. 회수를 조금 낮추고 앞으로 가볍게 넘겨 주세요(햄스트링 부담).',
    });
  }
  // 9. 팔꿈치 각도 (착지 장면 기준)
  if (isFinite(c.elbowFlex)) {
    const v = c.elbowFlex;
    const st = (v >= 75 && v <= 105) ? 'good' : ((v >= 60 && v < 75) || (v > 105 && v <= 120)) ? 'warn' : 'bad';
    add({
      key: 'elbow', scene: 'contact', priority: 4, label: '팔꿈치 각도',
      num: v, valueText: `${f0(v)}°`, refShort: '75~105°', refText: '75~105°',
      status: st,
      shortGood: '팔꿈치 각도 좋아요', shortFix: '팔꿈치를 90° 가까이',
      goodText: '팔꿈치 각도가 75~105°로 안정적이에요.',
      fixText: v < 75
        ? '팔꿈치를 90° 가까이 굽히고 앞뒤로만 가볍게 흔들어 보세요.'
        : '팔에 힘이 너무 들어가 있어요. 어깨 힘을 빼고 팔꿈치를 85~95°로 풀어 주세요.',
    });
  }
  // 10. 팔 스윙 범위 (사이클)
  if (isFinite(cyc.armFwdMax) && isFinite(cyc.armBackMax)) {
    const fw = cyc.armFwdMax, bk = cyc.armBackMax, rg = cyc.armRange;
    const good = fw >= 18 && bk >= 12 && rg <= 100;
    const warnOk = fw >= 10 && bk >= 6 && rg <= 125;
    add({
      key: 'armSwing', scene: 'cycle', priority: 4, label: '팔 스윙 범위',
      num: rg, valueText: `앞 +${f0(fw)}° / 뒤 −${f0(bk)}°`, refShort: '앞≥18°·뒤≥12°·총≤100°', refText: '앞 18°↑ · 뒤 12°↑, 총 100° 이내',
      status: good ? 'good' : warnOk ? 'warn' : 'bad',
      goodText: '팔 스윙 범위가 적절해 달리기 리듬이 좋아요.',
      fixText: rg > 100
        ? '팔 스윙이 너무 커서 상체가 흔들려요. 스윙 폭을 20~30% 줄여 보세요.'
        : '팔 스윙이 작아요. 어깨가 아니라 팔꿈치를 앞뒤로 "치오르듯" 흔들어 보세요.',
    });
  }
  // 11. 케이던스
  if (cyc.cadenceReliable && isFinite(cyc.cadence)) {
    const v = cyc.cadence;
    add({
      key: 'cadence', scene: 'cycle', priority: 7, label: '추정 케이던스',
      num: v, valueText: `${Math.round(v)} spm`, refShort: '165~185 spm', refText: '165~185 spm',
      status: (v >= 165 && v <= 185) ? 'good' : (v >= 155 && v <= 195) ? 'warn' : 'bad',
      goodText: '케이던스가 165~185로 효율 구간이에요.',
      fixText: v < 165
        ? '케이던스가 낮아요. 메트로놈을 분당 170~175에 맞춰 1분만 달려 보세요.'
        : '케이던스가 높아요. 보폭을 살짝 늘리고 상체를 편하게 두세요.',
    });
  } else {
    add({
      key: 'cadence', scene: 'cycle', priority: 7, label: '추정 케이던스',
      valueText: '추정 불가', refShort: '165~185 spm', refText: '165~185 spm', status: 'info',
      infoText: cyc.cadenceNote + ' — 5초 이상 연속으로 달린 영상이면 더 정확해요.',
    });
  }
  // 12. 착지 형태 (정보)
  if (c.strikeType) {
    add({
      key: 'strike', scene: 'cycle', priority: 1, label: '착지 형태',
      valueText: `${STRIKE_LABEL[c.strikeType]} (발 각도 ${sgn0(c.footPitch)}°)`, refShort: null, refText: '정보', status: 'info',
    });
  }
  // 착지 시 상체 각도는 정보로
  return finalizeReport(items, a);
}

export function finalizeReport(items, a) {
  const sev = { bad: 2, warn: 1, good: 0, info: -1 };
  const strengths = items.filter(i => i.status === 'good').sort((x, y) => y.priority - x.priority).slice(0, 5);
  const fixes = items.filter(i => i.status === 'warn' || i.status === 'bad')
    .sort((x, y) => (sev[y.status] - sev[x.status]) || (y.priority - x.priority)).slice(0, 4);
  const infos = items.filter(i => i.status === 'info');
  const missing = a.scenes.filter(s => s.fallback).length > 0 || a.quality?.noPose;
  return { items, strengths, fixes, infos, missingScenes: missing };
}

/* ------------------------------------------------------------------ */
/* 후면 분석                                                             */
/* ------------------------------------------------------------------ */

export function analyzeRear(frames) {
  const ctx = makeContext(frames);
  const aspect = ctx.aspect;
  const prepped = frames.map(f => ({ t: f.t, pts: toWorking(f.lm, aspect) }));
  ctx.dir = 1;
  ctx.view = 'rear';

  // 어깨너비·골반너비·좌우 부호
  const Ws = [], HWs = [], signs = [];
  for (const f of prepped) {
    const p = f.pts;
    const w = Math.abs(p[12].x - p[11].x);
    const hw = Math.abs(p[24].x - p[23].x);
    if (Math.min(p[11].v, p[12].v) > 0.4 && w > 0.02) Ws.push(w);
    if (Math.min(p[23].v, p[24].v) > 0.4 && hw > 0.01) HWs.push(hw);
    if (Math.min(p[23].v, p[24].v) > 0.4) signs.push(Math.sign(p[24].x - p[23].x) || 1);
  }
  ctx.W = Ws.length ? median(Ws) : ctx.height * 0.26;
  ctx.HW = HWs.length ? median(HWs) : ctx.W * 0.62;
  ctx.sideSign = signs.length ? (signs.reduce((s, x) => s + x, 0) >= 0 ? 1 : -1) : 1;

  const runsL = stanceRuns(prepped, 'L', ctx);
  const runsR = stanceRuns(prepped, 'R', ctx);

  const pickMid = (leg, runs) => {
    const I = SIDE[leg];
    const complete = runs.filter(r => !r.partial);
    const pool = complete.length ? complete : runs;
    if (!pool.length) {
      // 폴백: 발목이 가장 낮은 프레임
      let idx = 0, low = -Infinity;
      for (let i = 0; i < prepped.length; i++) {
        const y = prepped[i].pts[I.ankle].y;
        if (prepped[i].pts[I.ankle].v > 0.3 && y > low) { low = y; idx = i; }
      }
      return { idx, fallback: true };
    }
    const r = pool.slice().sort((x, y) => y.len - x.len)[0];
    // 스탠스 구간의 중앙 ≈ 중간 지지(Mid-Stance)
    const idx = Math.round((r.start + r.end) / 2);
    return { idx, fallback: false };
  };

  const midL = pickMid('L', runsL);
  const midR = pickMid('R', runsR);

  // 접지 중인 프레임 판정
  const contactFrame = (p) => {
    const thr = ctx.groundY - ctx.height * 0.012;
    const cL = Math.max(p[29].y, p[31].y) >= thr;
    const cR = Math.max(p[30].y, p[32].y) >= thr;
    return { cL, cR };
  };

  const pelvicSigned = (p) => Math.atan2(p[24].y - p[23].y, ctx.sideSign * (p[24].x - p[23].x)) * 180 / Math.PI;

  // 최대 골반 기울기 (접지 중 프레임, 가운데 지지 장면과 겹치지 않게)
  const excluded = new Set([midL.idx, midR.idx]);
  let maxIdx = -1, maxAbs = -1;
  let anyContact = false;
  for (let i = 0; i < prepped.length; i++) {
    const p = prepped[i].pts;
    const c = contactFrame(p);
    if (c.cL || c.cR) anyContact = true;
  }
  let bestAlt = -1, bestAltAbs = -1;
  for (let i = 0; i < prepped.length; i++) {
    const p = prepped[i].pts;
    const c = contactFrame(p);
    if (anyContact && !c.cL && !c.cR) continue;
    if (Math.min(p[23].v, p[24].v) < 0.3) continue;
    const a = Math.abs(pelvicSigned(p));
    if (a > maxAbs) { maxAbs = a; maxIdx = i; }
    let near = false;
    for (const e of excluded) if (Math.abs(e - i) <= 2) near = true;
    if (!near && a > bestAltAbs) { bestAltAbs = a; bestAlt = i; }
  }
  if (bestAlt >= 0 && maxAbs > 0 && bestAltAbs >= 0.85 * maxAbs) maxIdx = bestAlt;
  const maxDrop = maxIdx >= 0 ? { idx: maxIdx, fallback: false } : { idx: midR.idx, fallback: true };

  // 팔 스윙(앞으로) / 크로스오버 최대 순간
  let crossMax = -1, crossIdx = -1;
  let wristMinY = Infinity, wristMinIdx = 0;
  for (let i = 0; i < prepped.length; i++) {
    const p = prepped[i].pts;
    const cx = (p[23].x + p[24].x) / 2;
    if (Math.min(p[15].v, p[16].v) < 0.3) continue;
    const cr = (cx - p[16].x) * ctx.sideSign / ctx.W * 100; // 오른손목이 중심선을 넘은 정도(%)
    const cl = (p[15].x - cx) * ctx.sideSign / ctx.W * 100; // 왼손목이 넘은 정도: 왼쪽은 반대 방향
    const d = Math.max(cr, cl);
    if (d > crossMax) { crossMax = d; crossIdx = i; }
    const wy = Math.min(p[15].y, p[16].y);
    if (wy < wristMinY) { wristMinY = wy; wristMinIdx = i; }
  }
  let armIdx = wristMinIdx, armFallback = true;
  if (crossMax > 1.5 && crossIdx >= 0) { armIdx = crossIdx; armFallback = false; }

  const titles = {
    leftMid: ['왼발 지지', 'Mid-Stance L'],
    rightMid: ['오른발 지지', 'Mid-Stance R'],
    maxDrop: ['최대 골반 기울기', 'Pelvic Drop'],
    armSwing: ['팔 스윙 (앞으로)', 'Arm Swing'],
  };
  const defs = [
    { id: 'leftMid', idx: midL.idx, leg: 'L', fallback: midL.fallback },
    { id: 'rightMid', idx: midR.idx, leg: 'R', fallback: midR.fallback },
    { id: 'maxDrop', idx: maxDrop.idx, leg: null, fallback: maxDrop.fallback },
    { id: 'armSwing', idx: armIdx, leg: null, fallback: false },
  ];
  const scenes = defs.map(d => ({
    ...d, title: titles[d.id][0], en: titles[d.id][1],
    t: prepped[d.idx].t, t0: prepped[0].t, t1: prepped[prepped.length - 1].t,
  }));

  // 사이클 지표
  let shTiltMax = 0, trunkLeanMax = 0;
  let wrRangeL = 0, wrRangeR = 0;
  {
    const yL = [], yR = [];
    for (const f of prepped) {
      const p = f.pts;
      if (Math.min(p[11].v, p[12].v, p[23].v, p[24].v) > 0.4) {
        const st = Math.atan2(p[12].y - p[11].y, ctx.sideSign * (p[12].x - p[11].x)) * 180 / Math.PI;
        if (isFinite(st)) shTiltMax = Math.max(shTiltMax, Math.abs(st));
        const sm = mid(p[11], p[12]), hm = mid(p[23], p[24]);
        const tl = Math.atan2(sm.x - hm.x, hm.y - sm.y) * 180 / Math.PI;
        if (isFinite(tl)) trunkLeanMax = Math.max(trunkLeanMax, Math.abs(tl));
      }
      if (p[15].v > 0.4 && p[16].v > 0.4) { yL.push(p[15].y); yR.push(p[16].y); }
    }
    if (yL.length > 2) { wrRangeL = Math.max(...yL) - Math.min(...yL); wrRangeR = Math.max(...yR) - Math.min(...yR); }
  }
  const armAsym = (wrRangeL > 0.01 && wrRangeR > 0.01)
    ? Math.abs(wrRangeL - wrRangeR) / Math.max(wrRangeL, wrRangeR) * 100 : NaN;

  return {
    view: 'rear',
    ctx,
    srcFrames: frames,
    scenes,
    cycle: { shTiltMax, trunkLeanMax, wrRangeL, wrRangeR, armAsym },
    quality: qualityFlags(prepped, ctx),
  };
}

/* ------------------------------------------------------------------ */
/* 후면: 장면별 원시 측정값                                               */
/* ------------------------------------------------------------------ */

function rearLeg(pts, leg, ctx) {
  const I = SIDE[leg];
  const hip = pts[I.hip], knee = pts[I.knee], ankle = pts[I.ankle], heel = pts[I.heel], toe = pts[I.foot];
  const centerX = (pts[23].x + pts[24].x) / 2;
  const outward = leg === 'R' ? ctx.sideSign : -ctx.sideSign;
  const W = ctx.W || 0.2;
  const ankleOffsetPct = (ankle.x - centerX) * outward / W * 100;
  const dx = ankle.x - hip.x, dy = ankle.y - hip.y;
  const L = Math.hypot(dx, dy) || 1e-6;
  const t = ((knee.x - hip.x) * dx + (knee.y - hip.y) * dy) / (L * L);
  const projX = hip.x + dx * t;
  const off = knee.x - projX;
  const medialSign = -outward;
  const kneeValgusPct = off * medialSign / L * 100;
  const bottom = Math.max(heel.y, toe.y);
  const thr = ctx.groundY - ctx.height * 0.012;
  return {
    ankleOffsetPct, kneeValgusPct,
    contact: bottom >= thr,
    kneeAlign: { hip, knee, ankle, kneeValgusPct, leg },
    ankle, heel, toe, hip,
  };
}

export function rearSceneEval(id, pts, ctx) {
  const centerX = (pts[23].x + pts[24].x) / 2;
  const hipMidY = (pts[23].y + pts[24].y) / 2;
  const shMid = mid(pts[11], pts[12]);
  const W = Math.abs(pts[12].x - pts[11].x) || ctx.W || 0.2;
  const pelvicTilt = Math.atan2(pts[24].y - pts[23].y, ctx.sideSign * (pts[24].x - pts[23].x)) * 180 / Math.PI;
  const shoulderTilt = Math.atan2(pts[12].y - pts[11].y, ctx.sideSign * (pts[12].x - pts[11].x)) * 180 / Math.PI;
  const trunkLean = Math.atan2(shMid.x - centerX, hipMidY - shMid.y) * 180 / Math.PI;
  const L = rearLeg(pts, 'L', ctx);
  const R = rearLeg(pts, 'R', ctx);
  const out = {
    pelvicTilt, shoulderTilt, trunkLean,
    centerX, shMid, hipMid: { x: centerX, y: hipMidY }, W,
    leftLeg: L, rightLeg: R,
  };
  // 지지 다리 추정: 접지 중이거나 발목이 더 낮은(큰 y) 쪽
  let stanceSide = null;
  if (L.contact && !R.contact) stanceSide = 'L';
  else if (R.contact && !L.contact) stanceSide = 'R';
  else stanceSide = pts[27].y >= pts[28].y ? 'L' : 'R';
  out.stanceSide = stanceSide;
  out.dropSide = pelvicTilt >= 0 ? 'R' : 'L';

  if (id === 'leftMid' || id === 'rightMid') {
    out.leg = id === 'leftMid' ? 'L' : 'R';
    const leg = out.leg === 'L' ? L : R;
    out.kneeValgusPct = leg.kneeValgusPct;
    out.ankleOffsetPct = leg.ankleOffsetPct;
    out.legContact = leg.contact;
    out.stanceSide = out.leg;
  } else if (id === 'maxDrop') {
    out.leg = stanceSide;
  } else if (id === 'armSwing') {
    out.crossR = Math.max(0, (centerX - pts[16].x) * ctx.sideSign / W * 100);
    out.crossL = Math.max(0, (pts[15].x - centerX) * ctx.sideSign / W * 100);
    out.crossoverPct = Math.max(out.crossR, out.crossL);
    out.wristL = pts[15]; out.wristR = pts[16];
    out.wristYL = pts[15].y; out.wristYR = pts[16].y;
  }
  return out;
}

export function rearReport(a, raw) {
  const items = [];
  const lm = raw.leftMid || {}, rm = raw.rightMid || {}, md = raw.maxDrop || {}, as = raw.armSwing || {};
  const cyc = a.cycle;
  const add = (o) => items.push(o);

  // 1. 골반 낙하각 (최대 골반 기울기 장면 기준)
  if (isFinite(md.pelvicTilt)) {
    const v = Math.abs(md.pelvicTilt);
    const dropSide = md.dropSide, stSide = md.stanceSide;
    const note = (stSide && dropSide && stSide !== dropSide)
      ? `${LEG_SHORT[stSide]} 지지 시 ${LEG_KO[dropSide]} 골반이 낮아짐`
      : `${LEG_KO[dropSide]} 골반이 낮아짐`;
    add({
      key: 'pelvicDrop', scene: 'maxDrop', priority: 10, label: '골반 낙하각 (Pelvic Drop)',
      num: v, valueText: `${f1(v)}°`, refShort: '≤5°', refText: '5° 이하', note,
      status: v <= 5 ? 'good' : v <= 8 ? 'warn' : 'bad',
      shortGood: '골반 수평 유지', shortFix: '골반이 반대쪽으로 떨어져요',
      goodText: '지지할 때 골반이 좌우로 거의 기울지 않고 수평을 유지해요.',
      fixText: '지지 다리 반대쪽 골반이 낮아져요. 사이드 플랭크 30초×3세트, 힙 히치(벽 잡고 골반 올리기) 12회×3세트로 중둔근을 강화해 보세요.',
    });
  }
  // 2. 무릎 정렬 (내측 편위)
  if (isFinite(lm.kneeValgusPct) && isFinite(rm.kneeValgusPct)) {
    const l = lm.kneeValgusPct, r = rm.kneeValgusPct;
    const v = Math.abs(l) >= Math.abs(r) ? l : r;
    const av = Math.abs(v);
    const medial = v >= 0;
    add({
      key: 'kneeValgus', scene: 'leftMid', scene2: 'rightMid', priority: 9, label: '지지기 무릎 정렬',
      num: v, valueText: `${f1(v)}%`, refShort: '≤2.5%', refText: '안쪽·바깥 편위 2.5% 이하 (다리 길이 대비)',
      note: `왼발 지지 ${sgn1(l)}% · 오른발 지지 ${sgn1(r)}% (안쪽 +)`,
      status: av <= 2.5 ? 'good' : av <= 4.5 ? 'warn' : 'bad',
      shortGood: '무릎 정렬 안정적', shortFix: medial ? '무릎이 안쪽으로 무너져요' : '무릎이 바깥으로 벌어져요',
      goodText: '지지할 때 무릎이 엉덩이-발목 선을 따라 안정적으로 버텨요.',
      fixText: medial
        ? '지지할 때 무릎이 안쪽으로 무너져요. 발끝·무릎 방향을 맞추고 클램쉘 15회×3세트, 밴드 스쿼트로 엉덩이 옆 근육을 켜 주세요.'
        : '무릎이 바깥쪽으로 벌어져요. 발을 골반 너비로 두고 무릎이 발끝 방향을 따라가게 해보세요.',
    });
  }
  // 3. 착지 폭 / 크로스오버
  if (isFinite(lm.ankleOffsetPct) && isFinite(rm.ankleOffsetPct)) {
    const l = lm.ankleOffsetPct, r = rm.ankleOffsetPct;
    const inward = Math.min(l, r), outward = Math.max(l, r);
    const cross = Math.max(0, -inward);
    const wide = outward;
    let st = 'good';
    if (cross > 6 || wide > 85) st = 'bad';
    else if (cross > 1 || wide > 65) st = 'warn';
    add({
      key: 'footCross', scene: 'leftMid', scene2: 'rightMid', priority: 8, label: '발 착지 폭·크로스오버',
      num: inward, gaugeValue: inward < 0 ? inward : outward, valueText: `좌 ${sgn0(l)}% · 우 ${sgn0(r)}%`, refShort: '0~65%', refText: '중심선 침범 없이 바깥 65% 이하 (어깨너비 대비)',
      status: st,
      shortGood: '착지 폭 좋아요', shortFix: cross > 1 ? '발이 중심선을 넘어요' : '착지가 조금 넓어요',
      goodText: '양발이 몸 중심선을 넘지 않고 골반 아래에 차분히 착지해요.',
      fixText: cross > 1
        ? '발이 몸 앞 중심을 넘어 안쪽으로 교차해요(크로스오버). 발이 골반 바로 아래에 떨어지도록 케이던스를 살짝 올려 보세요.'
        : '발이 몸 밖으로 너무 넓게 떨어져요. 한 발을 몸 중심 가까이에 놓는 연습을 해보세요.',
    });
  }
  // 4. 팔 크로스오버 (팔 스윙 장면 기준)
  if (isFinite(as.crossoverPct)) {
    const v = as.crossoverPct;
    add({
      key: 'wristCross', scene: 'armSwing', priority: 7, label: '팔 크로스오버',
      num: v, valueText: v > 0.5 ? `중심선 +${f1(v)}%` : '교차 없음', refShort: '≤4%', refText: '중심선 침범 4% 이하',
      status: v <= 4 ? 'good' : v <= 8 ? 'warn' : 'bad',
      shortGood: '팔 크로스오버 없음', shortFix: '팔이 몸 앞을 넘어요',
      goodText: '팔이 몸 중심선을 넘지 않고 앞뒤로 곧게 흔들려요.',
      fixText: '팔이 몸 앞에서 안쪽으로 교차해요. 손이 몸 옆~배꼽 옆 선에서만 움직이게 하고, 팔꿈치를 90°로 유지해 보세요.',
    });
  }
  // 5. 어깨 수평
  if (isFinite(cyc.shTiltMax)) {
    const v = cyc.shTiltMax;
    add({
      key: 'shoulderTilt', scene: 'cycle', priority: 5, label: '어깨 좌우 기울기',
      num: v, valueText: `${f1(v)}°`, refShort: '≤3°', refText: '3° 이하',
      status: v <= 3 ? 'good' : v <= 5 ? 'warn' : 'bad',
      goodText: '어깨가 수평을 잘 유지해요.',
      fixText: '어깨가 좌우로 기울어요. 어깨 힘을 빼고 팔을 앞뒤로만 흔들어 수평을 유지해 보세요.',
    });
  }
  // 6. 상체 좌우 기울기
  if (isFinite(cyc.trunkLeanMax)) {
    const v = cyc.trunkLeanMax;
    add({
      key: 'trunkLat', scene: 'cycle', priority: 5, label: '상체 좌우 기울기',
      num: v, valueText: `${f1(v)}°`, refShort: '≤4°', refText: '4° 이하',
      status: v <= 4 ? 'good' : v <= 7 ? 'warn' : 'bad',
      goodText: '상체가 좌우로 거의 흔들리지 않고 곧게 유지돼요.',
      fixText: '상체가 한쪽으로 기울어요. 중심을 발바닥 가운데에 두고 좌우 흔들림을 줄여 보세요.',
    });
  }
  // 7. 팔 스윙 좌우 대칭
  if (isFinite(cyc.armAsym)) {
    const v = cyc.armAsym;
    add({
      key: 'armSym', scene: 'cycle', priority: 3, label: '팔 스윙 좌우 대칭',
      num: v, valueText: `${f0(v)}% 차이`, refShort: '≤10%', refText: '좌우 차이 10% 이하',
      status: v <= 10 ? 'good' : v <= 20 ? 'warn' : 'bad',
      goodText: '좌우 팔 스윙 높이가 거의 같아 균형이 좋아요.',
      fixText: '좌우 팔 스윙 높이가 달라요. 거울을 보고 양팔을 같은 높이로 흔드는 연습을 해보세요.',
    });
  } else {
    add({
      key: 'armSym', scene: 'cycle', priority: 3, label: '팔 스윙 좌우 대칭',
      valueText: '추정 불가', refShort: '≤10%', refText: '좌우 차이 10% 이하', status: 'info',
      infoText: '팔 스윙이 작게 잡혀 좌우 대칭을 계산하지 못했어요.',
    });
  }
  return finalizeReport(items, a);
}

/* ------------------------------------------------------------------ */
/* 품질 플래그                                                          */
/* ------------------------------------------------------------------ */

function qualityFlags(prepped, ctx) {
  let low = 0, n = 0;
  for (const f of prepped) {
    const p = f.pts;
    const core = [p[11], p[12], p[23], p[24], p[27], p[28]];
    let s = 0;
    for (const q of core) s += q.v || 0;
    if (s / core.length < 0.35) low++;
    n++;
  }
  let feetCut = false;
  for (const f of prepped) for (const i of [29, 30, 31, 32]) if (f.pts[i].y > 0.992) feetCut = true;
  return {
    lowVisRatio: n ? low / n : 0,
    small: ctx.height < 0.18,
    feetCut,
  };
}

/* ------------------------------------------------------------------ */
/* 뷰 자동 추천: 어깨너비 / 몸통길이 비율                                    */
/* ------------------------------------------------------------------ */

export function recommendView(frames) {
  if (!frames || !frames.length) return 'side';
  const aspect = frames[0].aspect || 16 / 9;
  const ratios = [];
  for (const f of frames) {
    const p = toWorking(f.lm, aspect);
    if (Math.min(p[11].v, p[12].v, p[23].v, p[24].v) < 0.4) continue;
    const w = Math.abs(p[12].x - p[11].x);
    const torso = dist(mid(p[23], p[24]), mid(p[11], p[12]));
    if (torso > 0.05) ratios.push(w / torso);
  }
  if (!ratios.length) return 'side';
  const r = median(ratios);
  return r > 0.55 ? 'rear' : 'side';
}
