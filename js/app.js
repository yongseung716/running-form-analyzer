// app.js — 러닝 폼 분석 메인 컨트롤러

import {
  analyzeSide, analyzeRear, sideSceneEval, rearSceneEval, sideReport, rearReport,
  toWorking, recommendView, METRIC_GUIDE,
} from './analysis.js';
import { getSampleFrames, samplePose, SAMPLE_FPS, SAMPLE_DURATION } from './samples.js';
import {
  drawSampleBackground, drawOverlay, buildSceneExportCanvas, buildSummaryCanvas,
} from './render.js';

/* ------------------------------------------------------------------ */
/* 상수·DOM                                                             */
/* ------------------------------------------------------------------ */

const MP_VERSION = '0.10.14';
const MP_BUNDLE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;
const MP_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MP_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task';
const CLIP_MAX = 10;          // 분석 최대 구간(초)
const SAMPLE_FPS_VIDEO = 20;  // 프레임 샘플링 fps

const $ = (s) => document.querySelector(s);
const els = {
  hero: $('#hero'), analysis: $('#analysis'),
  dropZone: $('#dropZone'), btnUpload: $('#btnUpload'), fileInput: $('#fileInput'),
  btnSampleSide: $('#btnSampleSide'), btnSampleRear: $('#btnSampleRear'),
  statusBar: $('.status-bar'), sourcePill: $('#sourcePill'), btnNew: $('#btnNew'),
  progressWrap: $('#progressWrap'), progressText: $('#progressText'), progressBar: $('#progressBar'), btnCancel: $('#btnCancel'),
  errorBox: $('#errorBox'), resultArea: $('#resultArea'),
  tabSide: $('#tabSide'), tabRear: $('#tabRear'), recBadge: $('#recBadge'), viewHint: $('#viewHint'),
  qualityNotice: $('#qualityNotice'), sceneGrid: $('#sceneGrid'),
  reportViewTag: $('#reportViewTag'), goodList: $('#goodList'), fixList: $('#fixList'),
  infoList: $('#infoList'), metricsBody: $('#metricsBody'), viewLimits: $('#viewLimits'),
  criteriaList: $('#criteriaList'), criteriaSub: $('#criteriaSub'), criteriaViewTag: $('#criteriaViewTag'),
  criteriaCom: $('#criteriaCom'),
  summaryPreview: $('#summaryPreview'), btnSummaryPNG: $('#btnSummaryPNG'), exportSection: $('#exportSection'),
  toggles: Array.from(document.querySelectorAll('.toggle')),
  segBtns: Array.from(document.querySelectorAll('.seg-btn')),
};

const BADGE = { good: '좋아요', warn: '보완', bad: '개선 필요', info: '정보' };
const STATUS_KO = { good: '좋음', warn: '보완', bad: '개선 필요', info: '정보' };
const SEV = { bad: 2, warn: 1, good: 0, info: -1 };
const CHIP_LABEL = {
  overstride: '앞나옴', shin: '정강이', kneeIC: '무릎', kneeMid: '무릎', trunk: '상체',
  kneeExt: '신전', thighBack: '대퇴', kneeRec: '무릎', elbow: '팔꿈치',
  pelvicDrop: '골반', kneeValgus: '무릎', footCross: '착지', wristCross: '팔',
  shoulderTilt: '어깨', trunkLat: '상체', armSym: '좌우', armSwing: '스윙', cadence: '케이던스', strike: '착지',
};

const HINTS = {
  side: '측면 영상이에요. 진행 방향과 가까운 쪽 다리를 기준으로 <b>착지 → 중간 지지 → 밀어내기 → 뒷다리 회수</b> 순간을 자동으로 멈춰 분석했어요. 기준선은 <b>골반(엉덩이) 중심</b>을 근사 무게중심으로 쓴 수직선이에요(이론상 정확한 기준은 몸 전체 무게중심). 카드의 슬라이더와 −1/+1 버튼으로 시점을 미세 조정해 보세요.',
  rear: '후면 영상이에요. <b>왼발 지지 · 오른발 지지 · 최대 골반 기울기 · 팔 스윙</b> 순간을 기준으로 골반 수평·무릎 정렬·크로스오버를 분석했어요.',
};
const LIMITS = {
  side: '한계 안내: 2D 측면 영상에서는 카메라 각도·복장·가려짐에 따라 각도 오차가 ±3~5° 생길 수 있어요. 측정값은 참고용으로 보고, 슬라이더로 정확한 순간을 맞춰 주세요. 의학적 진단이나 전문 코치의 대면 평가를 대체하지 않습니다.',
  rear: '한계 안내: 2D 후면 스마트폰 영상에서는 발목 회내(프로네이션)·신발 뒤틀림의 정밀 각도는 측정이 제한됩니다. 카메라가 수평·정면이 아니면 골반·어깨 각도에 오차가 생길 수 있어요. 의학적 진단이나 전문 코치의 대면 평가를 대체하지 않습니다.',
};

const state = {
  mode: 'home',        // 'home' | 'sample' | 'video'
  view: null,          // 'side' | 'rear'
  recommended: null,
  toggles: { lines: true, angles: true, refs: true },
  theme: 'dark',
  job: 0,
  video: null,
  cur: null,
  detector: null,
  videoLabel: '',
};

class AppError extends Error {}

/* ------------------------------------------------------------------ */
/* 유틸                                                                 */
/* ------------------------------------------------------------------ */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const sgn1e = (v) => (isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}` : '–');
const chipText = (c) => (c && c.ref ? `${c.text} (${c.ref})` : (c ? c.text : ''));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function once(el, ev, timeout) {
  return new Promise((resolve, reject) => {
    let done = false;
    const to = setTimeout(() => { if (!done) { done = true; el.removeEventListener(ev, h); reject(new Error('timeout')); } }, timeout);
    const h = () => { if (done) return; done = true; clearTimeout(to); el.removeEventListener(ev, h); resolve(); };
    el.addEventListener(ev, h);
  });
}

function seekVideo(video, t) {
  return new Promise((resolve, reject) => {
    if (Math.abs(video.currentTime - t) < 0.002 && video.readyState >= 2) return resolve();
    let done = false;
    const to = setTimeout(() => { if (!done) { done = true; video.removeEventListener('seeked', on); reject(new Error('seek timeout')); } }, 6000);
    const on = () => { if (done) return; done = true; clearTimeout(to); video.removeEventListener('seeked', on); resolve(); };
    video.addEventListener('seeked', on);
    try { video.currentTime = t; } catch (e) { clearTimeout(to); done = true; video.removeEventListener('seeked', on); reject(e); }
  });
}

function snapshotVideo(el, aspect) {
  const tw = Math.min(el.videoWidth || 1280, 1280);
  const th = Math.max(1, Math.round(tw / aspect));
  const cv = document.createElement('canvas'); cv.width = tw; cv.height = th;
  cv.getContext('2d').drawImage(el, 0, 0, tw, th);
  return cv;
}

function downloadCanvas(canvas, filename) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) return resolve(null);
      const a = document.createElement('a');
      const u = URL.createObjectURL(blob);
      a.href = u; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 5000);
      resolve(blob);
    }, 'image/png');
  });
}

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

/* ------------------------------------------------------------------ */
/* 화면 전환                                                            */
/* ------------------------------------------------------------------ */

function showAnalysisScreen(on) {
  els.hero.hidden = on;
  els.analysis.hidden = !on;
}
function setResultVisible(on) { els.resultArea.hidden = !on; }
function showProgress(on, text, pct) {
  els.progressWrap.hidden = !on;
  if (on) {
    if (text != null) els.progressText.textContent = text;
    if (pct != null) els.progressBar.style.width = `${pct}%`;
  }
}
function setProgress(text, pct) {
  els.progressText.textContent = text;
  els.progressBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
}
function hideError() { els.errorBox.hidden = true; els.errorBox.innerHTML = ''; }
function showError(html, { offerSample = false, retry = true } = {}) {
  els.errorBox.innerHTML = `<div>${html}</div>`;
  const row = document.createElement('div');
  row.className = 'error-actions';
  if (retry) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn btn-ghost btn-small'; b.textContent = '↺ 다시 시도';
    b.addEventListener('click', () => els.fileInput.click());
    row.appendChild(b);
  }
  if (offerSample) {
    const b1 = document.createElement('button');
    b1.type = 'button'; b1.className = 'btn btn-ghost btn-small'; b1.textContent = '측면 샘플 보기';
    b1.addEventListener('click', () => loadSampleMode('side'));
    const b2 = document.createElement('button');
    b2.type = 'button'; b2.className = 'btn btn-ghost btn-small'; b2.textContent = '후면 샘플 보기';
    b2.addEventListener('click', () => loadSampleMode('rear'));
    row.appendChild(b1); row.appendChild(b2);
  }
  if (row.childNodes.length) els.errorBox.appendChild(row);
  els.errorBox.hidden = false;
}
function updateSourcePill() {
  if (state.mode === 'sample') els.sourcePill.textContent = `샘플 데모 · ${state.view === 'rear' ? '후면' : '측면'}`;
  else if (state.mode === 'video') els.sourcePill.textContent = state.videoLabel || '동영상 분석';
}

/* ------------------------------------------------------------------ */
/* 샘플 모드                                                            */
/* ------------------------------------------------------------------ */

function loadSampleMode(view) {
  state.job++;
  if (state.video?.url) { URL.revokeObjectURL(state.video.url); state.video = null; }
  state.mode = 'sample';
  state.recommended = view;
  state.view = view;
  showAnalysisScreen(true);
  setResultVisible(true);
  hideError();
  showProgress(false);
  const { frames } = getSampleFrames(view);
  const analysis = view === 'side' ? analyzeSide(frames) : analyzeRear(frames);
  setupCurrent(analysis, frames, { sample: true, t0: 0, t1: SAMPLE_DURATION, dt: 1 / SAMPLE_FPS });
  renderAll();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

/* ------------------------------------------------------------------ */
/* 현재 분석 상태 구성                                                   */
/* ------------------------------------------------------------------ */

function setupCurrent(analysis, frames, opts) {
  const cur = {
    view: analysis.view, analysis, frames, sample: !!opts.sample,
    t0: opts.t0, t1: opts.t1, prepToken: 0, scenes: [], report: null,
  };
  analysis.scenes.forEach((def) => {
    const f = frames[def.idx];
    const scene = { def, t: def.t, pts: toWorking(f.lm, analysis.ctx.aspect), lm: f.lm, frameImg: null };
    evalScene(scene, cur);
    cur.scenes.push(scene);
  });
  cur.scenes.forEach((s, i) => { s.index = i; });
  state.cur = cur;
  if (!opts.sample) cur.prepToken++;
}

function evalScene(scene, cur = state.cur) {
  const a = cur.analysis;
  if (a.view === 'side') scene.raw = sideSceneEval(scene.def.id, scene.pts, a.ctx, scene.def.leg);
  else scene.raw = rearSceneEval(scene.def.id, scene.pts, a.ctx);
}

function worstStatus(items) {
  let w = 'info';
  for (const it of items) if (SEV[it.status] > SEV[w]) w = it.status;
  return w;
}

function refreshReports() {
  const cur = state.cur; if (!cur) return;
  const a = cur.analysis;
  const raws = {};
  for (const s of cur.scenes) raws[s.def.id] = s.raw;
  const report = a.view === 'side' ? sideReport(a, raws) : rearReport(a, raws);
  cur.report = report;

  for (const s of cur.scenes) {
    // 후면 왼발/오른발 지지 카드는 그 다리 자체의 값으로 표시·판정
    if (a.view === 'rear' && (s.def.id === 'leftMid' || s.def.id === 'rightMid')) {
      const vg = s.raw.kneeValgusPct, off = s.raw.ankleOffsetPct;
      const vgSt = Math.abs(vg) <= 2.5 ? 'good' : Math.abs(vg) <= 4.5 ? 'warn' : 'bad';
      const fcSt = (off < -6 || off > 85) ? 'bad' : (off < -1 || off > 65) ? 'warn' : 'good';
      s.status = worstStatus([{ status: vgSt }, { status: fcSt }]);
      s.badge = BADGE[s.status];
      const kvItem = report.items.find((i) => i.key === 'kneeValgus');
      const fcItem = report.items.find((i) => i.key === 'footCross');
      s.chips = [
        { text: `무릎 ${sgn1e(vg)}%`, ref: kvItem ? kvItem.refShort : '≤2.5%', status: vgSt },
        { text: `착지 ${sgn1e(off)}%`, ref: fcItem ? fcItem.refShort : '0~65%', status: fcSt },
      ];
      const legKo = s.def.id === 'leftMid' ? '왼발' : '오른발';
      if (s.status === 'good') { s.caption = `무릎 정렬·착지 폭 안정 (${legKo} 지지)`; s.captionStatus = 'good'; }
      else if (vgSt !== 'good') { s.caption = vg >= 0 ? '무릎이 안쪽으로 무너져요' : '무릎이 바깥으로 벌어져요'; s.captionStatus = vgSt; }
      else { s.caption = off < -1 ? '발이 중심선을 넘어요' : '착지가 조금 넓어요'; s.captionStatus = fcSt; }
      continue;
    }
    const rel = report.items.filter((i) => i.scene === s.def.id || i.scene2 === s.def.id);
    s.relItems = rel;
    const st = worstStatus(rel);
    s.status = st;
    s.badge = BADGE[st];
    const ordered = rel.slice().sort((x, y) => (y.priority || 0) - (x.priority || 0));
    s.chips = ordered.slice(0, 2).map((i) => ({
      text: `${CHIP_LABEL[i.key] || i.label} ${i.valueText}`, ref: i.refShort || null, status: i.status,
    }));
    if (s.def.id === 'recovery' && isFinite(s.raw.heelHeightPct)) {
      s.chips.push({ text: `뒤꿈치 높이 ${Math.round(s.raw.heelHeightPct)}%`, status: 'info' });
    }
    // 같은 장면 그림에 함께 그려지는 사이클 지표도 기준과 같이 보여 준다
    if (a.view === 'rear' && s.def.id === 'maxDrop') {
      const sh = report.items.find((i) => i.key === 'shoulderTilt');
      if (sh && sh.refShort) s.chips.push({ text: `어깨 ${sh.valueText}`, ref: sh.refShort, status: sh.status });
    }
    if (a.view === 'rear' && s.def.id === 'armSwing') {
      const sym = report.items.find((i) => i.key === 'armSym');
      if (sym && sym.refShort) s.chips.push({ text: `좌우 ${sym.valueText}`, ref: sym.refShort, status: sym.status });
    }
    const worst = rel.filter((i) => i.status === 'warn' || i.status === 'bad')
      .sort((x, y) => (SEV[y.status] - SEV[x.status]) || ((y.priority || 0) - (x.priority || 0)))[0];
    if (worst) {
      s.caption = worst.shortFix || worst.fixText;
      s.captionStatus = worst.status;
    } else {
      const good = ordered.find((i) => i.status === 'good');
      s.caption = good ? (good.shortGood || good.goodText) : '측정 완료';
      s.captionStatus = 'good';
    }
  }
}

/* ------------------------------------------------------------------ */
/* 장면 카드 DOM·캔버스                                                  */
/* ------------------------------------------------------------------ */

function drawSceneCanvas(scene) {
  const cur = state.cur; if (!cur || !scene.dom) return;
  const aspect = cur.analysis.ctx.aspect || 16 / 9;
  let W, H;
  if (aspect >= 1) { W = 1280; H = Math.max(2, Math.round(1280 / aspect)); }
  else { H = 1280; W = Math.max(2, Math.round(1280 * aspect)); }
  const cv = scene.dom.canvas;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const c = cv.getContext('2d');
  c.clearRect(0, 0, W, H);
  if (cur.sample) {
    drawSampleBackground(c, W, H, cur.view);
  } else if (scene.frameImg) {
    c.drawImage(scene.frameImg, 0, 0, W, H);
  } else {
    c.fillStyle = '#0b1220'; c.fillRect(0, 0, W, H);
  }
  drawOverlay(c, W, H, {
    view: cur.view, sceneId: scene.def.id, pts: scene.pts, ctx: cur.analysis.ctx,
    raw: scene.raw, items: cur.report.items, toggles: state.toggles,
  });
  if (scene.dom.loading) scene.dom.loading.hidden = cur.sample || !!scene.frameImg;
}

function updateSceneDom(scene) {
  const d = scene.dom; if (!d) return;
  d.badge.textContent = scene.badge;
  d.badge.className = `badge ${scene.status}`;
  d.chips.innerHTML = '';
  for (const ch of scene.chips) {
    const sp = document.createElement('span');
    sp.className = `chip ${ch.status === 'good' || ch.status === 'warn' || ch.status === 'bad' ? ch.status : ''}`;
    sp.innerHTML = `${esc(ch.text)}${ch.ref ? ` <span class="chip-ref">(${esc(ch.ref)})</span>` : ''}`;
    d.chips.appendChild(sp);
  }
  d.caption.textContent = scene.caption;
  d.caption.className = `scene-caption ${scene.captionStatus}`;
  d.time.textContent = `t = ${scene.t.toFixed(2)}s`;
  if (document.activeElement !== d.slider) d.slider.value = scene.t;
}

function buildSceneDom() {
  const cur = state.cur;
  els.sceneGrid.innerHTML = '';
  const step = cur.sample ? 1 / SAMPLE_FPS : 1 / 30;
  cur.scenes.forEach((scene, i) => {
    const card = document.createElement('article');
    card.className = 'scene-card';
    card.dataset.scene = scene.def.id;
    card.innerHTML = `
      <header class="scene-head">
        <span class="scene-num">${i + 1}</span>
        <div class="scene-titles"><h3>${esc(scene.def.title)} <span class="en">${esc(scene.def.en)}</span></h3></div>
        <span class="badge"></span>
      </header>
      <div class="scene-canvas-wrap">
        <canvas></canvas>
        <div class="canvas-loading"${cur.sample ? ' hidden' : ''}>프레임 불러오는 중…</div>
      </div>
      <div class="chips"></div>
      <div class="scrub-row">
        <button class="step-btn" type="button" data-step="-1" aria-label="1프레임 이전">−1</button>
        <input class="timeline" type="range" aria-label="${esc(scene.def.title)} 시점 조정">
        <button class="step-btn" type="button" data-step="1" aria-label="1프레임 다음">+1</button>
      </div>
      <div class="scrub-meta"><span class="time-label"></span><span class="step-info">±1프레임 = ${step.toFixed(3)}초</span></div>
      <p class="scene-caption"></p>
      <div class="scene-actions"><button class="btn btn-ghost btn-small save-png" type="button">⬇ PNG 저장</button></div>
    `;
    const q = (sel) => card.querySelector(sel);
    scene.dom = {
      card, canvas: q('canvas'), badge: q('.badge'), chips: q('.chips'),
      slider: q('.timeline'), time: q('.time-label'), caption: q('.scene-caption'),
      save: q('.save-png'), loading: q('.canvas-loading'),
    };
    const slider = scene.dom.slider;
    slider.min = String(cur.t0);
    slider.max = String(cur.t1);
    slider.step = cur.sample ? String(1 / SAMPLE_FPS) : '0.01';
    slider.value = String(scene.t);
    slider.addEventListener('input', () => setSceneTime(scene, +slider.value));
    card.querySelectorAll('.step-btn').forEach((b) => {
      b.addEventListener('click', () => setSceneTime(scene, +(scene.t + step * (+b.dataset.step)).toFixed(4)));
    });
    scene.dom.save.addEventListener('click', async () => {
      const btn = scene.dom.save;
      if (btn.disabled) return;
      btn.disabled = true;
      try { await saveScenePNG(scene); } finally { setTimeout(() => { btn.disabled = false; }, 500); }
    });
    els.sceneGrid.appendChild(card);
    updateSceneDom(scene);
    drawSceneCanvas(scene);
  });
}

/* ------------------------------------------------------------------ */
/* 장면 시점 조정                                                        */
/* ------------------------------------------------------------------ */

function setSceneTime(scene, t) {
  const cur = state.cur; if (!cur) return;
  t = Math.max(cur.t0, Math.min(cur.t1, t));
  scene.t = t;
  if (scene.dom) {
    scene.dom.slider.value = String(t);
    scene.dom.time.textContent = `t = ${t.toFixed(2)}s`;
  }
  if (cur.sample) {
    const pose = samplePose(cur.view, t);
    scene.lm = pose.lm;
    scene.pts = toWorking(pose.lm, cur.analysis.ctx.aspect);
    evalScene(scene, cur);
    refreshReports();
    updateSceneDom(scene);
    drawSceneCanvas(scene);
    updateReportDom();
    scheduleSummary();
  } else {
    applyVideoSceneTime(scene, t);
  }
}

async function applyVideoSceneTime(scene, t) {
  const cur = state.cur; const v = state.video;
  if (!cur || !v) return;
  scene.pendingT = t;
  if (scene.busy) return;
  scene.busy = true;
  const token = cur.prepToken;
  try {
    while (scene.pendingT != null) {
      const tt = scene.pendingT; scene.pendingT = null;
      if (state.cur !== cur || cur.prepToken !== token) break;
      try {
        const { lm, img } = await captureVideoFrame(tt);
        if (state.cur !== cur || cur.prepToken !== token) break;
        scene.frameImg = img;
        if (lm) { scene.lm = lm; scene.pts = toWorking(lm, cur.analysis.ctx.aspect); }
        scene.t = tt;
        evalScene(scene, cur);
        refreshReports();
        updateSceneDom(scene);
        drawSceneCanvas(scene);
        updateReportDom();
        scheduleSummary();
      } catch (e) { console.warn('[rfa] scene adjust failed', e); }
    }
  } finally { scene.busy = false; }
}

async function captureVideoFrame(t) {
  const v = state.video;
  const key = Math.round(t * 100) / 100;
  const cached = v.poseCache.get(key);
  let lm = cached ? cached.lm : null;
  await seekVideo(v.el, t);
  const img = snapshotVideo(v.el, v.aspect);
  if (!lm) {
    const work = document.createElement('canvas');
    const ww = Math.min(640, v.el.videoWidth || 640);
    work.width = ww; work.height = Math.max(1, Math.round(ww / v.aspect));
    work.getContext('2d').drawImage(v.el, 0, 0, work.width, work.height);
    let res = null;
    try { res = await state.detector.detect(work); } catch (e) { console.warn('[rfa] detect', e); }
    const l = res && res.landmarks && res.landmarks[0];
    if (l && l.length === 33) {
      lm = l.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0, visibility: p.visibility ?? 1 }));
      v.poseCache.set(key, { lm });
    }
  }
  return { lm, img };
}

async function loadVideoSceneFrames() {
  const cur = state.cur; if (!cur || cur.sample || !state.video) return;
  const v = state.video;
  const token = ++cur.prepToken;
  for (const scene of cur.scenes) {
    if (state.cur !== cur || cur.prepToken !== token) return;
    try {
      await seekVideo(v.el, scene.t);
      if (state.cur !== cur || cur.prepToken !== token) return;
      scene.frameImg = snapshotVideo(v.el, v.aspect);
      drawSceneCanvas(scene);
    } catch (e) { console.warn('[rfa] frame load', e); }
  }
}

/* ------------------------------------------------------------------ */
/* 리포트 DOM                                                            */
/* ------------------------------------------------------------------ */

function refPill(i) {
  return i.refShort ? `<span class="item-ref">권장 ${esc(i.refShort)}</span>` : '';
}

function gaugeHtml(item, g) {
  const v = item.gaugeValue ?? item.num;
  if (!g || !isFinite(v)) return '';
  const span = (g.max - g.min) || 1;
  const p = (x) => Math.max(0, Math.min(100, (x - g.min) / span * 100));
  const zone = (a, b, cls) => {
    if (!isFinite(a) || !isFinite(b)) return '';
    const l = p(a), r = p(b);
    if (r - l <= 0) return '';
    return `<span class="gauge-zone ${cls}" style="left:${l.toFixed(1)}%;width:${(r - l).toFixed(1)}%"></span>`;
  };
  const unit = g.unit || '';
  const zero = (g.min < 0 && g.max > 0)
    ? `<span class="gauge-zero" style="left:${p(0).toFixed(1)}%"></span>` : '';
  return `
    <div class="gauge" aria-hidden="true">
      <div class="gauge-track">
        ${zone(g.warnMin ?? g.min, g.warnMax ?? g.max, 'warn')}
        ${zone(g.goodMin ?? g.min, g.goodMax ?? g.max, 'good')}
        ${zero}
        <span class="gauge-mark ${esc(item.status)}" style="left:${p(v).toFixed(1)}%"></span>
      </div>
      <div class="gauge-axis"><span>${esc(g.min)}${esc(unit)}</span>${g.caption ? `<span class="gauge-cap">${esc(g.caption)}</span>` : ''}<span>${esc(g.max)}${esc(unit)}</span></div>
    </div>`;
}

function renderCriteria(cur) {
  const rep = cur.report; if (!rep) return;
  const view = cur.view;
  const guide = METRIC_GUIDE[view] || {};
  if (els.criteriaViewTag) els.criteriaViewTag.textContent = view === 'side' ? '측면 기준' : '후면 기준';
  if (els.criteriaSub) {
    els.criteriaSub.textContent = `${view === 'side' ? '측면' : '후면'} 핵심 지표 ${rep.items.length}개 · 내 측정값이 권장 범위 안에 있는지 바로 비교해 보세요. 초록 막대 구간이 권장 범위예요.`;
  }
  if (els.criteriaCom) els.criteriaCom.hidden = view !== 'side';
  if (!els.criteriaList) return;
  els.criteriaList.innerHTML = rep.items.map((i) => {
    const g = guide[i.key] || {};
    const tips = [];
    if (g.lowTip) tips.push(`<p class="crit-tip low"><span class="arrow">↓ 작으면</span><span>${esc(g.lowTip)}</span></p>`);
    if (g.highTip) tips.push(`<p class="crit-tip high"><span class="arrow">↑ 크면</span><span>${esc(g.highTip)}</span></p>`);
    if (g.tip) tips.push(`<p class="crit-tip note"><span class="arrow">ℹ</span><span>${esc(g.tip)}</span></p>`);
    return `
    <article class="crit-row ${esc(i.status)}" data-key="${esc(i.key)}">
      <div class="crit-top">
        <h3 class="crit-name">${esc(i.label)}</h3>
        <span class="st ${esc(i.status)}">${esc(STATUS_KO[i.status] || i.status)}</span>
      </div>
      <div class="crit-value-row">
        <span class="crit-val">${esc(i.valueText)}</span>
        ${i.refShort ? `<span class="crit-ref">권장 ${esc(i.refShort)}</span>` : ''}
      </div>
      ${i.note ? `<p class="crit-note">${esc(i.note)}</p>` : ''}
      ${gaugeHtml(i, g.gauge)}
      ${g.what ? `<p class="crit-desc">${esc(g.what)}</p>` : ''}
      ${tips.length ? `<div class="crit-tips">${tips.join('')}</div>` : ''}
    </article>`;
  }).join('');
}

function updateReportDom() {
  const cur = state.cur; if (!cur || !cur.report) return;
  const rep = cur.report;
  if (rep.strengths.length) {
    els.goodList.innerHTML = rep.strengths.map((i) => `
      <li><span class="item-head"><span class="item-label">${esc(i.label)}</span><span class="item-val">${esc(i.valueText)}</span>${refPill(i)}</span>
      <span class="item-text">${esc(i.goodText || '')}</span></li>`).join('');
  } else {
    els.goodList.innerHTML = '<li class="empty">잘한 점을 판정할 항목이 아직 없어요.</li>';
  }
  if (rep.fixes.length) {
    els.fixList.innerHTML = rep.fixes.map((i) => `
      <li class="${i.status}"><span class="item-head"><span class="item-label">${esc(i.label)}</span><span class="item-val">${esc(i.valueText)}</span>${refPill(i)}</span>
      ${i.note ? `<span class="item-note">${esc(i.note)}</span>` : ''}
      <span class="item-text drill">→ ${esc(i.fixText || '')}</span></li>`).join('');
  } else {
    els.fixList.innerHTML = '<li class="empty">눈에 띄는 고칠 점은 없어요. 지금 폼을 유지해 보세요! 👏</li>';
  }
  els.infoList.innerHTML = rep.infos.map((i) => `<li><b>${esc(i.label)}</b> ${esc(i.valueText)}${i.refShort ? ` · 권장 ${esc(i.refShort)}` : ''}${i.infoText ? ' — ' + esc(i.infoText) : ''}</li>`).join('');
  els.metricsBody.innerHTML = rep.items.map((i) => `<tr>
      <td>${esc(i.label)}</td>
      <td class="num">${esc(i.valueText)}${i.note ? `<br><span style="color:var(--muted);font-weight:500">${esc(i.note)}</span>` : ''}</td>
      <td>${esc(i.refText || '')}</td>
      <td><span class="st ${i.status}">${STATUS_KO[i.status] || i.status}</span></td></tr>`).join('');
  renderCriteria(cur);
}

/* ------------------------------------------------------------------ */
/* 통합 렌더                                                            */
/* ------------------------------------------------------------------ */

function renderAll() {
  const cur = state.cur; if (!cur) return;
  els.tabSide.setAttribute('aria-selected', String(cur.view === 'side'));
  els.tabRear.setAttribute('aria-selected', String(cur.view === 'rear'));
  els.recBadge.hidden = !state.recommended;
  els.recBadge.textContent = `자동 추천: ${state.recommended === 'rear' ? '후면' : '측면'}${cur.view === state.recommended ? ' ✓' : ''}`;
  els.viewHint.innerHTML = HINTS[cur.view];
  els.reportViewTag.textContent = cur.view === 'side' ? '측면 분석' : '후면 분석';
  els.viewLimits.textContent = LIMITS[cur.view];
  refreshReports();
  buildSceneDom();
  updateReportDom();
  updateTogglesDom();
  updateThemeDom();
  updateSourcePill();

  // 품질 안내
  const q = cur.analysis.quality || {};
  const notes = [];
  if (cur.sample) notes.push('지금은 <b>샘플 데모</b>예요 — 내장된 합성 스켈레톤으로 실제 영상 분석과 같은 파이프라인을 체험합니다.');
  if (q.small) notes.push('인물이 작게 잡혀 각도 정확도가 떨어질 수 있어요. 카메라를 러너에게 조금 더 가까이 두면 좋아요.');
  if (q.lowVisRatio > 0.3) notes.push('인물이 흐리거나 가려진 프레임이 많아 인식이 불안정했어요. 밝은 곳에서 몸에 맞는 옷으로 다시 찍어 보세요.');
  if (q.feetCut) notes.push('발끝이 화면 밖으로 잘렸을 수 있어요. 발뒤꿈치까지 화면에 들어오게 찍어 주세요.');
  if (cur.analysis.scenes.some((s) => s.fallback)) notes.push('일부 장면은 자동 탐지가 어려워 근사한 시점으로 잡았어요. 카드의 슬라이더로 시점을 맞춰 보세요.');
  els.qualityNotice.innerHTML = notes.join('<br>');
  els.qualityNotice.hidden = notes.length === 0;

  scheduleSummary();
}

function updateTogglesDom() {
  els.toggles.forEach((b) => {
    const on = !!state.toggles[b.dataset.toggle];
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}
function updateThemeDom() {
  els.segBtns.forEach((b) => {
    const on = b.dataset.theme === state.theme;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function toggleOverlay(key) {
  state.toggles[key] = !state.toggles[key];
  updateTogglesDom();
  const cur = state.cur; if (!cur) return;
  cur.scenes.forEach(drawSceneCanvas);
  scheduleSummary();
}

/* ------------------------------------------------------------------ */
/* 요약 카드 / PNG 저장                                                  */
/* ------------------------------------------------------------------ */

function frameDrawer(scene) {
  const cur = state.cur;
  return (c, W, H) => {
    if (cur.sample) drawSampleBackground(c, W, H, cur.view);
    else if (scene.frameImg) c.drawImage(scene.frameImg, 0, 0, W, H);
    else { c.fillStyle = '#0b1220'; c.fillRect(0, 0, W, H); }
  };
}

function sceneOverlay(scene) {
  const cur = state.cur;
  return { view: cur.view, sceneId: scene.def.id, pts: scene.pts, ctx: cur.analysis.ctx, raw: scene.raw, items: cur.report.items };
}

function summaryCanvas() {
  const cur = state.cur; if (!cur) return null;
  return buildSummaryCanvas({
    theme: state.theme,
    title: '러닝 폼 분석 리포트',
    viewLabel: cur.view === 'side' ? '측면 SIDE' : '후면 REAR',
    subtitle: `${cur.sample ? '샘플 데모' : '동영상 분석'} · ${todayStr()} · 2D 자동 측정`,
    scenes: cur.scenes.map((s, i) => ({
      num: ['①', '②', '③', '④'][i],
      title: s.def.title,
      stripText: s.chips.map((c) => c.text).join(' · '),
      aspect: cur.analysis.ctx.aspect,
      frameDraw: frameDrawer(s),
      overlay: sceneOverlay(s),
    })),
    strengths: cur.report.strengths,
    fixes: cur.report.fixes,
  });
}

let summaryRaf = null;
function scheduleSummary() {
  if (summaryRaf) return;
  summaryRaf = requestAnimationFrame(() => { summaryRaf = null; drawSummaryPreview(); });
}

function drawSummaryPreview() {
  const full = summaryCanvas(); if (!full) return;
  const pc = els.summaryPreview.getContext('2d');
  pc.clearRect(0, 0, els.summaryPreview.width, els.summaryPreview.height);
  pc.drawImage(full, 0, 0, els.summaryPreview.width, els.summaryPreview.height);
  state._summary = full;
}

function buildSceneCanvas(scene) {
  const cur = state.cur;
  return buildSceneExportCanvas({
    aspect: cur.analysis.ctx.aspect,
    num: ['①', '②', '③', '④'][scene.index],
    title: scene.def.title, en: scene.def.en,
    badge: scene.badge, badgeStatus: scene.status === 'info' ? 'good' : scene.status,
    chips: scene.chips.map(chipText),
    caption: scene.caption,
    status: scene.captionStatus,
    frameDraw: frameDrawer(scene),
    overlay: sceneOverlay(scene),
  });
}

async function saveScenePNG(scene) {
  const cur = state.cur;
  const cv = buildSceneCanvas(scene);
  const blob = await downloadCanvas(cv, `running-form-${cur.view}-${scene.index + 1}-${scene.def.id}.png`);
  return blob;
}

/* ------------------------------------------------------------------ */
/* 동영상 분석                                                          */
/* ------------------------------------------------------------------ */

async function ensureDetector() {
  if (state.detector) return state.detector;
  if (state._detectorPromise) return state._detectorPromise;
  state._detectorPromise = (async () => {
    const mp = await import(/* webpackIgnore: true */ MP_BUNDLE);
    const fileset = await mp.FilesetResolver.forVisionTasks(MP_WASM);
    const make = (delegate) => mp.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MP_MODEL, delegate },
      runningMode: 'IMAGE',
      numPoses: 1,
      minPoseDetectionConfidence: 0.4,
      minPosePresenceConfidence: 0.4,
    });
    let lm;
    try { lm = await make('GPU'); }
    catch (e1) {
      try { lm = await make('CPU'); }
      catch (e2) {
        const lite = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
        lm = await mp.PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: lite, delegate: 'CPU' },
          runningMode: 'IMAGE', numPoses: 1,
          minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4,
        });
      }
    }
    state.detector = lm;
    return lm;
  })();
  try { return await state._detectorPromise; }
  catch (e) { state._detectorPromise = null; throw e; }
}

async function handleVideoFile(file) {
  if (!file) return;
  const job = ++state.job;
  if (state.video?.url) URL.revokeObjectURL(state.video.url);
  state.mode = 'video'; state.video = null; state.cur = null; state.recommended = null;
  els.sceneGrid.innerHTML = '';
  els.goodList.innerHTML = ''; els.fixList.innerHTML = ''; els.infoList.innerHTML = ''; els.metricsBody.innerHTML = '';
  showAnalysisScreen(true);
  setResultVisible(false);
  hideError();
  showProgress(true, '영상을 불러오는 중…', 2);
  els.sourcePill.textContent = '동영상 분석 중…';

  let url = null;
  try {
    if (!/^video\//i.test(file.type || '') && !/\.(mp4|m4v|mov|webm|mkv|ogv)$/i.test(file.name || '')) {
      throw new AppError('영상 파일이 아닌 것 같아요. <b>MP4 · MOV · WebM</b> 영상을 올려 주세요.');
    }
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
    url = URL.createObjectURL(file);
    video.src = url;
    try { await once(video, 'loadedmetadata', 15000); }
    catch (e) { throw new AppError('영상을 읽지 못했어요. <b>MP4(H.264) 또는 WebM</b> 형식으로 다시 시도해 주세요.'); }
    let duration = video.duration;
    if (!isFinite(duration) || duration <= 0) {
      await new Promise((res) => {
        const h = () => { video.removeEventListener('seeked', h); res(); };
        video.addEventListener('seeked', h);
        try { video.currentTime = 1e7; } catch (e) { res(); }
        setTimeout(res, 1500);
      });
      duration = isFinite(video.duration) ? video.duration : CLIP_MAX;
      try { await seekVideo(video, 0); } catch (e) { /* ignore */ }
    }
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) throw new AppError('영상 해상도를 읽지 못했어요. 다른 영상 파일로 시도해 주세요.');
    const aspect = vw / vh;
    const clipEnd = Math.max(0.4, Math.min(duration || CLIP_MAX, CLIP_MAX));

    setProgress('AI 포즈 모델을 불러오는 중… (처음 한 번만 내려받아요)', 5);
    await ensureDetector();
    if (job !== state.job) { URL.revokeObjectURL(url); return; }

    // 20fps 샘플링
    const stepT = 1 / SAMPLE_FPS_VIDEO;
    const times = [];
    for (let t = 0; t < clipEnd - 0.03; t += stepT) times.push(Math.round(t * 1000) / 1000);
    if (!times.length) times.push(0);
    const workW = Math.min(640, vw), workH = Math.max(1, Math.round(workW / aspect));
    const work = document.createElement('canvas'); work.width = workW; work.height = workH;
    const wctx = work.getContext('2d');
    const frames = [];
    for (let i = 0; i < times.length; i++) {
      if (job !== state.job) { URL.revokeObjectURL(url); return; }
      const t = times[i];
      try { await seekVideo(video, t); } catch (e) { continue; }
      wctx.drawImage(video, 0, 0, workW, workH);
      let res = null;
      try { res = await state.detector.detect(work); } catch (e) { console.warn('[rfa] detect', e); }
      const lm = res && res.landmarks && res.landmarks[0];
      if (lm && lm.length === 33) {
        frames.push({ t, lm: lm.map((p) => ({ x: p.x, y: p.y, z: p.z ?? 0, visibility: p.visibility ?? 1 })), aspect });
      }
      setProgress(`포즈 분석 중… ${i + 1} / ${times.length} 프레임`, 6 + 88 * (i + 1) / times.length);
      if (i % 4 === 0) await sleep(0);
    }
    if (job !== state.job) { URL.revokeObjectURL(url); return; }
    if (frames.length < 4) {
      throw new AppError('영상에서 사람(전신)을 찾지 못했어요. <b>머리부터 발끝까지</b> 나오고 밝은 영상인지 확인해 주세요. 먼저 영상 없이 체험하려면 아래 <b>샘플 보기</b>를 눌러 보세요.');
    }

    state.video = {
      el: video, url, aspect, duration, clipEnd, vw, vh, frames,
      analyses: {}, poseCache: new Map(),
    };
    state.recommended = recommendView(frames);
    setProgress('핵심 장면을 추출하는 중…', 97);
    await sleep(20);
    state.videoLabel = `동영상 · 앞 ${Math.min(CLIP_MAX, Math.round(duration * 10) / 10)}초 · ${frames.length}프레임`;
    setProgress('렌더링 중…', 99);
    setResultVisible(true);
    activateVideoView(state.recommended);
    showProgress(false);
  } catch (err) {
    if (job !== state.job) { if (url) URL.revokeObjectURL(url); return; }
    showProgress(false);
    showError(err instanceof AppError
      ? err.message
      : '분석 중 문제가 생겼어요: ' + esc(err && err.message ? err.message : String(err)), { offerSample: true, retry: true });
  }
}

function activateVideoView(view) {
  const v = state.video; if (!v) return;
  let analysis = v.analyses[view];
  if (!analysis) {
    analysis = view === 'side' ? analyzeSide(v.frames) : analyzeRear(v.frames);
    v.analyses[view] = analysis;
  }
  state.view = view;
  const lastT = v.frames[v.frames.length - 1].t;
  const maxSceneT = Math.max(...analysis.scenes.map((s) => s.t));
  setupCurrent(analysis, v.frames, { sample: false, t0: 0, t1: Math.max(lastT, maxSceneT), dt: 1 / 30 });
  renderAll();
  loadVideoSceneFrames();
}

/* ------------------------------------------------------------------ */
/* 이벤트                                                               */
/* ------------------------------------------------------------------ */

function goHome() {
  state.job++;
  if (state.video?.url) URL.revokeObjectURL(state.video.url);
  state.mode = 'home'; state.video = null; state.cur = null; state.view = null; state.recommended = null;
  setResultVisible(true);
  showAnalysisScreen(false);
  hideError(); showProgress(false);
  els.sceneGrid.innerHTML = '';
  window.scrollTo({ top: 0, behavior: 'auto' });
}

els.btnUpload.addEventListener('click', () => els.fileInput.click());
els.fileInput.addEventListener('change', () => {
  const f = els.fileInput.files && els.fileInput.files[0];
  els.fileInput.value = '';
  if (f) handleVideoFile(f);
});
els.btnSampleSide.addEventListener('click', () => loadSampleMode('side'));
els.btnSampleRear.addEventListener('click', () => loadSampleMode('rear'));
els.btnNew.addEventListener('click', goHome);
els.btnCancel.addEventListener('click', goHome);

els.tabSide.addEventListener('click', () => switchView('side'));
els.tabRear.addEventListener('click', () => switchView('rear'));
function switchView(view) {
  if (state.mode === 'sample') { if (state.view !== view) loadSampleMode(view); return; }
  if (state.mode === 'video' && state.video) {
    if (state.view === view) return;
    activateVideoView(view);
  }
}

els.toggles.forEach((b) => b.addEventListener('click', () => toggleOverlay(b.dataset.toggle)));
els.segBtns.forEach((b) => b.addEventListener('click', () => {
  state.theme = b.dataset.theme;
  updateThemeDom();
  drawSummaryPreview();
}));

els.btnSummaryPNG.addEventListener('click', async () => {
  const cur = state.cur; if (!cur) return;
  const btn = els.btnSummaryPNG;
  btn.disabled = true;
  try {
    const cv = summaryCanvas();
    await downloadCanvas(cv, `running-form-summary-${cur.view}-${state.theme}.png`);
  } finally { setTimeout(() => { btn.disabled = false; }, 500); }
});

// 드래그 & 드롭
['dragenter', 'dragover'].forEach((ev) => els.dropZone.addEventListener(ev, (e) => {
  e.preventDefault(); e.stopPropagation(); els.dropZone.classList.add('drag-over');
}));
['dragleave', 'drop'].forEach((ev) => els.dropZone.addEventListener(ev, (e) => {
  e.preventDefault(); e.stopPropagation(); els.dropZone.classList.remove('drag-over');
}));
els.dropZone.addEventListener('drop', (e) => {
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) handleVideoFile(f);
});

/* ------------------------------------------------------------------ */
/* 디버그·검증용 핸들 (앱 동작에는 영향 없음)                               */
/* ------------------------------------------------------------------ */

window.__RFA__ = {
  state,
  loadSampleMode,
  getScenes: () => (state.cur ? state.cur.scenes.map((s) => ({
    id: s.def.id, title: s.def.title, leg: s.def.leg, t: s.t, status: s.status, badge: s.badge,
    caption: s.caption, chips: s.chips, raw: s.raw,
  })) : []),
  getReport: () => {
    if (!state.cur || !state.cur.report) return null;
    const r = state.cur.report;
    const map = (i) => ({ key: i.key, label: i.label, valueText: i.valueText, refShort: i.refShort, refText: i.refText, status: i.status, note: i.note, goodText: i.goodText, fixText: i.fixText });
    return { strengths: r.strengths.map(map), fixes: r.fixes.map(map), infos: r.infos.map(map), items: r.items.map(map) };
  },
  getAnalysis: () => {
    const cur = state.cur; if (!cur) return null;
    const a = cur.analysis;
    return { view: a.view, ctx: a.ctx, cycle: a.cycle, quality: a.quality, scenes: a.scenes, recommended: state.recommended };
  },
  summaryCanvas: () => summaryCanvas(),
  sceneCanvas: (i) => buildSceneCanvas(state.cur.scenes[i]),
  setSceneTime: (i, t) => setSceneTime(state.cur.scenes[i], t),
  setView: switchView,
  toggle: toggleOverlay,
  setTheme: (t) => { state.theme = t; updateThemeDom(); drawSummaryPreview(); },
  ensureDetector,
  detectCanvas: async (canvas) => { const d = await ensureDetector(); const r = await d.detect(canvas); return r && r.landmarks ? r.landmarks[0] : null; },
};

/* ------------------------------------------------------------------ */
/* 시작                                                                 */
/* ------------------------------------------------------------------ */

(function init() {
  const p = new URLSearchParams(location.search);
  const s = p.get('sample');
  if (s === 'side' || s === 'rear') loadSampleMode(s);
})();
