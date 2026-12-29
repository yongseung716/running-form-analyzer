// samples.js — 샘플 데모용 합성 러닝 스켈레톤 (MediaPipe Pose 33점 형식)
// 외부 영상·이미지 없이, 실제 분석 파이프라인(장면 추출·각도·코칭)을 그대로 체험하기 위한 데이터.

export const SAMPLE_ASPECT = 16 / 9;
export const SAMPLE_W = 1280;
export const SAMPLE_H = 720;
export const SAMPLE_FPS = 60;
const CYCLE = 42;                 // 1걸음 주기(0.7초 → 케이던스 ≈ 171 spm)
export const SAMPLE_FRAMES = CYCLE * 2;
export const SAMPLE_DURATION = (SAMPLE_FRAMES - 1) / SAMPLE_FPS;

const D = Math.PI / 180;
const GY = 664;                   // 지면 y (px)
const TORSO = 178;
const THIGH = 138;
const SHIN = 140;
const FOOT = 86;
const ANKLE_SOLE = 16;
const UPPER_ARM = 96;
const FORE_ARM = 84;

/* ---------------------------- 측면 샘플 ---------------------------- */

// [phase, thigh(앞+), knee flexion, foot pitch(발끝 아래+)]
const SIDE_KEYS = [
  [0.00, 19, 22, 0],
  [0.06, 17, 32, 2],
  [0.10, 20, 42, 4],
  [0.18, 8, 34, 10],
  [0.27, -14, 24, 22],
  [0.36, -30, 12, 46],
  [0.42, -18, 45, 30],
  [0.50, 2, 85, 10],
  [0.60, 4, 116, -5],
  [0.72, 30, 100, -10],
  [0.86, 52, 62, -8],
  [0.94, 38, 34, -4],
  [1.00, 19, 22, 0],
];

function interpKeys(keys, p) {
  const n = keys.length;
  p = ((p % 1) + 1) % 1;
  let i = n - 2;
  for (let k = 0; k < n - 1; k++) { if (p < keys[k + 1][0]) { i = k; break; } }
  const a = keys[i], b = keys[i + 1];
  const u = (p - a[0]) / (b[0] - a[0] || 1);
  const e = (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, u)))) / 2;
  return [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e, a[3] + (b[3] - a[3]) * e];
}

function sideLeg(hx, hy, tDeg, kDeg, aDeg) {
  const t = tDeg * D, k = kDeg * D, a = aDeg * D;
  const knee = { x: hx + THIGH * Math.sin(t), y: hy + THIGH * Math.cos(t) };
  const sa = t - k;
  const ankle = { x: knee.x + SHIN * Math.sin(sa), y: knee.y + SHIN * Math.cos(sa) };
  const fx = Math.cos(a) * FOOT, fy = Math.sin(a) * FOOT;
  const heel = { x: ankle.x - 0.32 * fx, y: ankle.y - 0.32 * fy + ANKLE_SOLE };
  const toe = { x: ankle.x + 0.68 * fx, y: ankle.y + 0.68 * fy + ANKLE_SOLE };
  return { hip: { x: hx, y: hy }, knee, ankle, heel, toe };
}

function flightLift(p) {
  if (p > 0.36 && p < 0.50) return 12 * Math.sqrt(Math.sin(Math.PI * (p - 0.36) / 0.14));
  if (p > 0.86 && p < 1.00) return 12 * Math.sqrt(Math.sin(Math.PI * (p - 0.86) / 0.14));
  return 0;
}

function makeLM() {
  const lm = new Array(33);
  for (let i = 0; i < 33; i++) lm[i] = { x: 0.5, y: 0.5, z: 0, visibility: 0.5 };
  return lm;
}
const norm = (lm) => lm.map(p => ({ x: p.x / SAMPLE_W, y: p.y / SAMPLE_H, z: 0, visibility: p.visibility }));

function sidePoseAt(frameFloat) {
  const p = (((frameFloat % CYCLE) + CYCLE) % CYCLE) / CYCLE;
  const fR = interpKeys(SIDE_KEYS, p);
  const fL = interpKeys(SIDE_KEYS, p + 0.5);

  const relR = sideLeg(0, 0, fR[0], fR[1], fR[2]);
  const relL = sideLeg(0, 0, fL[0], fL[1], fL[2]);
  const bottom = Math.max(relR.heel.y, relR.toe.y, relL.heel.y, relL.toe.y);
  const hipY = GY - bottom - flightLift(p);
  const cx = 620 + 60 * (frameFloat / (SAMPLE_FRAMES - 1));

  const hipR = { x: cx + 3, y: hipY };
  const hipL = { x: cx - 3, y: hipY };
  const legR = sideLeg(hipR.x, hipR.y, fR[0], fR[1], fR[2]);
  const legL = sideLeg(hipL.x, hipL.y, fL[0], fL[1], fL[2]);

  // 몸통
  const lean = (6.2 + 2.2 * Math.sin(2 * Math.PI * (p - 0.25))) * D;
  const hipMid = { x: cx, y: hipY };
  const shMid = { x: hipMid.x + TORSO * Math.sin(lean), y: hipMid.y - TORSO * Math.cos(lean) };
  const shR = { x: shMid.x + 14, y: shMid.y - 2 };
  const shL = { x: shMid.x - 14, y: shMid.y + 2 };

  // 머리
  const hc = { x: shMid.x + 10, y: shMid.y - 68 };

  // 팔
  function arm(side) {
    const sh = side === 'R' ? shR : shL;
    const alpha = (side === 'R' ? -32 : 32) * Math.cos(2 * Math.PI * p) * D;
    const flex = (88 + 8 * Math.sin(2 * Math.PI * (p + (side === 'R' ? 0 : 0.5) - 0.1))) * D;
    const elbow = { x: sh.x + UPPER_ARM * Math.sin(alpha), y: sh.y + UPPER_ARM * Math.cos(alpha) };
    const fa = alpha + flex;
    const wrist = { x: elbow.x + FORE_ARM * Math.sin(fa), y: elbow.y + FORE_ARM * Math.cos(fa) };
    const hand = (dA, len) => ({ x: wrist.x + len * Math.sin(fa + dA), y: wrist.y + len * Math.cos(fa + dA) });
    return { elbow, wrist, index: hand(0, 24), pinky: hand(0.45, 16), thumb: hand(-0.5, 18) };
  }
  const aR = arm('R'), aL = arm('L');

  const lm = makeLM();
  const set = (i, pt, v = 0.97) => { lm[i] = { x: pt.x, y: pt.y, z: 0, visibility: v }; };

  set(0, { x: hc.x + 20, y: hc.y + 4 });               // nose
  set(1, { x: hc.x + 12, y: hc.y - 8 }, 0.9);          // L eye inner
  set(2, { x: hc.x + 8, y: hc.y - 10 }, 0.95);         // L eye
  set(3, { x: hc.x + 4, y: hc.y - 9 }, 0.9);
  set(4, { x: hc.x + 16, y: hc.y - 6 }, 0.9);          // R eye inner
  set(5, { x: hc.x + 14, y: hc.y - 8 }, 0.95);         // R eye
  set(6, { x: hc.x + 10, y: hc.y - 7 }, 0.9);
  set(7, { x: hc.x - 10, y: hc.y });                   // L ear
  set(8, { x: hc.x + 0, y: hc.y - 2 });                // R ear
  set(9, { x: hc.x + 15, y: hc.y + 12 }, 0.9);         // mouth L
  set(10, { x: hc.x + 18, y: hc.y + 11 }, 0.9);        // mouth R
  set(11, shL); set(12, shR);
  set(13, aL.elbow); set(14, aR.elbow);
  set(15, aL.wrist); set(16, aR.wrist);
  set(17, aL.pinky, 0.9); set(18, aR.pinky, 0.9);
  set(19, aL.index, 0.9); set(20, aR.index, 0.9);
  set(21, aL.thumb, 0.9); set(22, aR.thumb, 0.9);
  set(23, hipL); set(24, hipR);
  set(25, legL.knee); set(26, legR.knee);
  set(27, legL.ankle); set(28, legR.ankle);
  set(29, legL.heel); set(30, legR.heel);
  set(31, legL.toe); set(32, legR.toe);
  return norm(lm);
}

/* ---------------------------- 후면 샘플 ---------------------------- */

const REAR_CX = 640;
const REAR_TORSO = 178;
const REAR_SW = 150;   // 어깨너비
const REAR_HW = 92;    // 골반너비
const REAR_HIP_Y = 363;
const REAR_STANCE = 0.36;

const fdrop = (prog) => Math.sin(Math.PI * Math.pow(Math.max(0, Math.min(1, prog)), 1.5));

function rearPoseAt(frameFloat) {
  const p = (((frameFloat % CYCLE) + CYCLE) % CYCLE) / CYCLE;
  let hipY = REAR_HIP_Y, hipShiftX = 0, dropDelta = 0, valgusR = 0, valgusL = 0;

  if (p < REAR_STANCE) {                       // 오른발 지지
    const prog = p / REAR_STANCE;
    hipShiftX = 8 * Math.sin(Math.PI * prog);
    dropDelta = REAR_HW * Math.tan(-5.8 * D * fdrop(prog));  // 왼쪽 골반 낮아짐
    valgusR = 3.4 * Math.sin(Math.PI * prog);
  } else if (p < 0.5) {                        // 공중 구간
    const u = (p - REAR_STANCE) / 0.14;
    hipY = REAR_HIP_Y - 8 * Math.sin(Math.PI * u);
  } else if (p < 0.86) {                       // 왼발 지지
    const prog = (p - 0.5) / REAR_STANCE;
    hipShiftX = -8 * Math.sin(Math.PI * prog);
    dropDelta = REAR_HW * Math.tan(5.0 * D * fdrop(prog));   // 오른쪽 골반 낮아짐
    valgusL = 1.8 * Math.sin(Math.PI * prog);
  } else {                                     // 공중 구간
    const u = (p - 0.86) / 0.14;
    hipY = REAR_HIP_Y - 8 * Math.sin(Math.PI * u);
  }

  function leg(side) {
    const sgn = side === 'R' ? 1 : -1;
    const stStart = side === 'R' ? 0 : 0.5;
    const inStance = p >= stStart && p <= stStart + REAR_STANCE;
    const footX = REAR_CX + sgn * 30;
    let ankle;
    if (inStance) {
      ankle = { x: footX, y: 640 };
    } else {
      const u = side === 'R'
        ? (p < REAR_STANCE ? (p + 1 - REAR_STANCE) / 0.64 : (p - REAR_STANCE) / 0.64)
        : (p < 0.5 ? (p + 1 - 0.86) / 0.64 : (p - 0.86) / 0.64);
      const lift = 120 * Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.85);
      ankle = { x: REAR_CX + sgn * (30 - 4 * Math.sin(Math.PI * u)), y: 640 - lift };
    }
    const hip = { x: REAR_CX + hipShiftX + sgn * REAR_HW / 2, y: hipY + sgn * dropDelta / 2 };
    const vg = side === 'R' ? valgusR : valgusL;
    const medialSign = -sgn;
    const len = Math.hypot(ankle.x - hip.x, ankle.y - hip.y) || 1;
    const knee = {
      x: hip.x + 0.52 * (ankle.x - hip.x) + medialSign * vg / 100 * len,
      y: hip.y + 0.52 * (ankle.y - hip.y),
    };
    const heel = { x: ankle.x, y: ankle.y + 20 };
    const toe = { x: ankle.x, y: ankle.y + 2 };
    return { hip, knee, ankle, heel, toe };
  }
  const legL = leg('L'), legR = leg('R');

  const stDeg = 1.8 * Math.sin(2 * Math.PI * (p - 0.12));
  const shMid = {
    x: REAR_CX + 0.3 * hipShiftX + 3 * Math.sin(2 * Math.PI * (p - 0.1)),
    y: hipY - REAR_TORSO,
  };
  const shR = { x: shMid.x + REAR_SW / 2, y: shMid.y + REAR_SW / 2 * Math.tan(stDeg * D) };
  const shL = { x: shMid.x - REAR_SW / 2, y: shMid.y - REAR_SW / 2 * Math.tan(stDeg * D) };
  const hc = { x: shMid.x, y: shMid.y - 66 };

  function arm(side) {
    const sgn = side === 'R' ? 1 : -1;
    const sh = side === 'R' ? shR : shL;
    const fwd = side === 'R' ? -Math.cos(2 * Math.PI * p) : Math.cos(2 * Math.PI * p);
    const elbow = { x: sh.x + sgn * 20 - sgn * 6 * Math.max(0, fwd), y: sh.y + 44 + 6 * fwd };
    const wrist = { x: elbow.x + sgn * 6 - sgn * 26 * Math.pow(Math.max(0, fwd), 2), y: elbow.y + 46 - 36 * fwd };
    const hand = (dx, dy) => ({ x: wrist.x + sgn * dx, y: wrist.y + dy });
    return { elbow, wrist, index: hand(0, 20), pinky: hand(6, 12), thumb: hand(-8, 10) };
  }
  const aR = arm('R'), aL = arm('L');

  const lm = makeLM();
  const set = (i, pt, v = 0.97) => { lm[i] = { x: pt.x, y: pt.y, z: 0, visibility: v }; };
  set(0, { x: hc.x, y: hc.y + 4 });
  set(1, { x: hc.x - 4, y: hc.y - 8 }, 0.9);
  set(2, { x: hc.x - 12, y: hc.y - 10 }, 0.95);
  set(3, { x: hc.x - 20, y: hc.y - 8 }, 0.9);
  set(4, { x: hc.x + 4, y: hc.y - 8 }, 0.9);
  set(5, { x: hc.x + 12, y: hc.y - 10 }, 0.95);
  set(6, { x: hc.x + 20, y: hc.y - 8 }, 0.9);
  set(7, { x: hc.x - 26, y: hc.y });
  set(8, { x: hc.x + 26, y: hc.y });
  set(9, { x: hc.x - 8, y: hc.y + 14 }, 0.9);
  set(10, { x: hc.x + 8, y: hc.y + 14 }, 0.9);
  set(11, shL); set(12, shR);
  set(13, aL.elbow); set(14, aR.elbow);
  set(15, aL.wrist); set(16, aR.wrist);
  set(17, aL.pinky, 0.9); set(18, aR.pinky, 0.9);
  set(19, aL.index, 0.9); set(20, aR.index, 0.9);
  set(21, aL.thumb, 0.9); set(22, aR.thumb, 0.9);
  set(23, legL.hip); set(24, legR.hip);
  set(25, legL.knee); set(26, legR.knee);
  set(27, legL.ankle); set(28, legR.ankle);
  set(29, legL.heel); set(30, legR.heel);
  set(31, legL.toe); set(32, legR.toe);
  return norm(lm);
}

/* ---------------------------- 공개 API ---------------------------- */

export function samplePose(view, t) {
  const tf = Math.max(0, Math.min(SAMPLE_DURATION, t));
  const frameFloat = tf * SAMPLE_FPS;
  return {
    lm: view === 'rear' ? rearPoseAt(frameFloat) : sidePoseAt(frameFloat),
    aspect: SAMPLE_ASPECT,
    t: tf,
  };
}

export function getSampleFrames(view) {
  const frames = [];
  for (let i = 0; i < SAMPLE_FRAMES; i++) {
    const t = i / SAMPLE_FPS;
    const pose = samplePose(view, t);
    frames.push({ t, lm: pose.lm, aspect: SAMPLE_ASPECT });
  }
  return { frames, view, t0: 0, t1: SAMPLE_DURATION, dt: 1 / SAMPLE_FPS };
}
