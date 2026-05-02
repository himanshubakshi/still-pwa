/**
 * app.js — State machine + rAF loop for Still PWA.
 *
 * State machine: Idle → Inhale → HoldIn → Exhale → HoldOut → (loop) → Idle
 * Tap to start. Tap during session to cancel.
 *
 * No framework. No build step. Pure ES modules.
 */

import { drawBreathRing, resizeCanvas, MonasticMetrics } from './aura.js';

// -----------------------------------------------------------------------
// Presets — { inhale, holdIn, exhale, holdOut, cycles }
// Cycles chosen so total duration ≈ 5 minutes per preset.
// Default: 4-0-4-0 coherent (38 × 8s = 304s ≈ 5 min) — matches native app.
// -----------------------------------------------------------------------
const PRESETS = {
  coherent: { inhale: 4000, holdIn: 0,    exhale: 4000, holdOut: 0,    cycles: 38 },
  box:      { inhale: 4000, holdIn: 4000, exhale: 4000, holdOut: 4000, cycles: 18 },
  longex:   { inhale: 4000, holdIn: 2000, exhale: 6000, holdOut: 2000, cycles: 21 },
};

let activePreset = { ...PRESETS.coherent };

// -----------------------------------------------------------------------
// Easing — cubic-bezier(0.42, 0, 0.58, 1) — identical to Compose Easings.Breath
// -----------------------------------------------------------------------
function cubicBezierEasing(x1, y1, x2, y2) {
  return function ease(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let u = t;
    for (let i = 0; i < 8; i++) {
      const dx = bx(x1, x2, u) - t;
      if (Math.abs(dx) < 1e-6) break;
      u -= dx / bdx(x1, x2, u);
    }
    return by(y1, y2, u);
  };
}
function bx(x1, x2, t)  { return 3*(1-t)*(1-t)*t*x1 + 3*(1-t)*t*t*x2 + t*t*t; }
function by(y1, y2, t)  { return 3*(1-t)*(1-t)*t*y1 + 3*(1-t)*t*t*y2 + t*t*t; }
function bdx(x1, x2, t) { return 3*(1-t)*(1-t)*x1 + 6*(1-t)*t*(x2-x1) + 3*t*t*(1-x2); }

const breathEase = cubicBezierEasing(0.42, 0.0, 0.58, 1.0);

// -----------------------------------------------------------------------
// Phase enum
// -----------------------------------------------------------------------
const Phase = Object.freeze({
  IDLE:     'idle',
  INHALE:   'inhale',
  HOLD_IN:  'hold_in',
  EXHALE:   'exhale',
  HOLD_OUT: 'hold_out',
  SETTLING: 'settling',
});

// -----------------------------------------------------------------------
// State
// -----------------------------------------------------------------------
let phase = Phase.IDLE;
let cyclesCompleted = 0;

let phaseStartTime   = null;
let phaseStartScale  = MonasticMetrics.MIN_INTERNAL_SCALE;
let phaseTargetScale = MonasticMetrics.MIN_INTERNAL_SCALE;
let phaseDurationMs  = 0;

let currentScale      = MonasticMetrics.MIN_INTERNAL_SCALE;
let sessionStartTime  = null;
let sessionDurationMs = 0;

let rafId = null;

// Wake Lock
let wakeLock = null;

// prefers-reduced-motion
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// -----------------------------------------------------------------------
// DOM refs
// -----------------------------------------------------------------------
const canvas      = document.getElementById('breathCanvas');
const tapTarget   = document.getElementById('tapTarget');
const hintEl      = document.getElementById('hint');
const phaseLabel  = document.getElementById('phaseLabel');
const ariaLive    = document.getElementById('ariaLive');
const installHint = document.getElementById('installHint');
const presetBtns  = document.querySelectorAll('.preset-btn');
// SVG progress arc
const progressArc = document.getElementById('progressArc');

let ctx = resizeCanvas(canvas);

// -----------------------------------------------------------------------
// Progress arc
// -----------------------------------------------------------------------
const ARC_CIRCUMFERENCE = 2 * Math.PI * 8; // r=8 in viewBox 20×20

function updateProgressArc(fraction) {
  if (!progressArc) return;
  const filled = ARC_CIRCUMFERENCE * Math.min(1, Math.max(0, fraction));
  progressArc.style.strokeDashoffset = ARC_CIRCUMFERENCE - filled;
}

// -----------------------------------------------------------------------
// Phase label
// -----------------------------------------------------------------------
const PHASE_TEXT = {
  [Phase.INHALE]:   'Inhale',
  [Phase.HOLD_IN]:  'Hold',
  [Phase.EXHALE]:   'Exhale',
  [Phase.HOLD_OUT]: 'Hold',
};

function updatePhaseLabel(p) {
  if (!phaseLabel) return;
  const text = PHASE_TEXT[p] || '';
  if (text) {
    phaseLabel.textContent = text;
    phaseLabel.classList.remove('hidden');
    if (ariaLive) ariaLive.textContent = text;
  } else {
    phaseLabel.classList.add('hidden');
    if (ariaLive) ariaLive.textContent = '';
  }
}

// -----------------------------------------------------------------------
// Wake Lock
// -----------------------------------------------------------------------
async function requestWakeLock() {
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch {}
}
async function releaseWakeLock() {
  if (wakeLock) { await wakeLock.release(); wakeLock = null; }
}

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && phase !== Phase.IDLE && !wakeLock) {
    await requestWakeLock();
  }
  if (document.visibilityState === 'hidden') {
    await releaseWakeLock();
  }
});

// -----------------------------------------------------------------------
// Phase helpers
// -----------------------------------------------------------------------
function startPhase(newPhase, fromScale, toScale, durationMs) {
  phase = newPhase;
  phaseStartTime   = performance.now();
  phaseStartScale  = fromScale;
  phaseTargetScale = toScale;
  phaseDurationMs  = durationMs;
  updatePhaseLabel(newPhase);
}

function computeSessionDuration() {
  const { inhale, holdIn, exhale, holdOut, cycles } = activePreset;
  return (inhale + holdIn + exhale + holdOut) * cycles;
}

function beginSession() {
  cyclesCompleted   = 0;
  sessionStartTime  = performance.now();
  sessionDurationMs = computeSessionDuration();
  hintEl.classList.add('hidden');
  tapTarget.setAttribute('aria-label', 'Cancel session');
  updateProgressArc(0);
  startPhase(Phase.INHALE, currentScale, MonasticMetrics.MAX_INTERNAL_SCALE, activePreset.inhale);
}

function cancelSession() {
  startPhase(Phase.SETTLING, currentScale, MonasticMetrics.MIN_INTERNAL_SCALE, 1500);
  updatePhaseLabel(Phase.IDLE);
  releaseWakeLock();
}

function endSession() {
  startPhase(Phase.SETTLING, currentScale, MonasticMetrics.MIN_INTERNAL_SCALE, 1500);
  updatePhaseLabel(Phase.IDLE);
  releaseWakeLock();
}

function onPhaseComplete() {
  const { inhale, holdIn, exhale, holdOut } = activePreset;

  switch (phase) {
    case Phase.INHALE:
      if (holdIn > 0) {
        startPhase(Phase.HOLD_IN, MonasticMetrics.MAX_INTERNAL_SCALE, MonasticMetrics.MAX_INTERNAL_SCALE, holdIn);
      } else {
        startPhase(Phase.EXHALE, MonasticMetrics.MAX_INTERNAL_SCALE, MonasticMetrics.MIN_INTERNAL_SCALE, exhale);
      }
      break;

    case Phase.HOLD_IN:
      startPhase(Phase.EXHALE, MonasticMetrics.MAX_INTERNAL_SCALE, MonasticMetrics.MIN_INTERNAL_SCALE, exhale);
      break;

    case Phase.EXHALE:
      if (holdOut > 0) {
        startPhase(Phase.HOLD_OUT, MonasticMetrics.MIN_INTERNAL_SCALE, MonasticMetrics.MIN_INTERNAL_SCALE, holdOut);
      } else {
        cyclesCompleted += 1;
        if (cyclesCompleted >= activePreset.cycles) endSession();
        else startPhase(Phase.INHALE, MonasticMetrics.MIN_INTERNAL_SCALE, MonasticMetrics.MAX_INTERNAL_SCALE, inhale);
      }
      break;

    case Phase.HOLD_OUT:
      cyclesCompleted += 1;
      if (cyclesCompleted >= activePreset.cycles) endSession();
      else startPhase(Phase.INHALE, MonasticMetrics.MIN_INTERNAL_SCALE, MonasticMetrics.MAX_INTERNAL_SCALE, inhale);
      break;

    case Phase.SETTLING:
      phase = Phase.IDLE;
      currentScale = MonasticMetrics.MIN_INTERNAL_SCALE;
      hintEl.classList.remove('hidden');
      tapTarget.setAttribute('aria-label', 'Start breathing session');
      updateProgressArc(0);
      break;
  }
}

// -----------------------------------------------------------------------
// rAF draw loop
// -----------------------------------------------------------------------
function tick(now) {
  rafId = requestAnimationFrame(tick);

  const cssWidth  = canvas.offsetWidth;
  const cssHeight = canvas.offsetHeight;

  if (phase === Phase.IDLE) {
    drawBreathRing(ctx, cssWidth, cssHeight, currentScale);
    return;
  }

  // Update session progress arc
  if (sessionStartTime && sessionDurationMs > 0) {
    updateProgressArc((now - sessionStartTime) / sessionDurationMs);
  }

  const elapsed     = now - phaseStartTime;
  const rawProgress = Math.min(1.0, elapsed / phaseDurationMs);

  if (prefersReducedMotion) {
    // Skip animation — snap scale, just advance phase timing
    currentScale = phaseTargetScale;
    drawBreathRing(ctx, cssWidth, cssHeight, currentScale);
    if (rawProgress >= 1.0) onPhaseComplete();
    return;
  }

  // Holds are constant scale — no easing needed
  const isHold = phase === Phase.HOLD_IN || phase === Phase.HOLD_OUT;
  const easedProgress = isHold ? 1.0 : breathEase(rawProgress);

  currentScale = phaseStartScale + easedProgress * (phaseTargetScale - phaseStartScale);
  drawBreathRing(ctx, cssWidth, cssHeight, currentScale);

  if (rawProgress >= 1.0) {
    currentScale = phaseTargetScale;
    onPhaseComplete();
  }
}

// -----------------------------------------------------------------------
// Preset switching (idle-only)
// -----------------------------------------------------------------------
presetBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    if (phase !== Phase.IDLE) return;
    const key = btn.dataset.preset;
    if (!PRESETS[key]) return;
    activePreset = { ...PRESETS[key] };
    presetBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
  });
});

// -----------------------------------------------------------------------
// Tap / click
// -----------------------------------------------------------------------
tapTarget.addEventListener('pointerdown', async (e) => {
  e.preventDefault();
  if (phase === Phase.IDLE) {
    await requestWakeLock();
    beginSession();
  } else if (phase !== Phase.SETTLING) {
    cancelSession();
  }
});

// -----------------------------------------------------------------------
// Resize
// -----------------------------------------------------------------------
window.addEventListener('resize', () => { ctx = resizeCanvas(canvas); });

// -----------------------------------------------------------------------
// Service Worker
// -----------------------------------------------------------------------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(err => {
      console.warn('[Still] SW registration failed:', err);
    });
  });
}

// -----------------------------------------------------------------------
// Install hint — show after 10 s on first visit
// -----------------------------------------------------------------------
(function setupInstallHint() {
  if (!installHint) return;
  if (localStorage.getItem('installHintShown')) return;

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = window.navigator.standalone ||
    window.matchMedia('(display-mode: standalone)').matches;
  if (isStandalone) return;

  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
  });

  setTimeout(() => {
    if (localStorage.getItem('installHintShown')) return;
    localStorage.setItem('installHintShown', '1');

    if (isIOS) {
      installHint.textContent = 'To install: tap Share → Add to Home Screen';
      installHint.classList.remove('hidden');
      setTimeout(() => installHint.classList.add('hidden'), 8000);
    } else if (deferredPrompt) {
      installHint.textContent = 'Add to home screen ↑';
      installHint.classList.remove('hidden');
      installHint.addEventListener('click', async () => {
        installHint.classList.add('hidden');
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
      }, { once: true });
    }
  }, 10000);
})();

// -----------------------------------------------------------------------
// Apple touch icons — generated programmatically via Canvas (no PNG assets)
// -----------------------------------------------------------------------
(function injectAppleTouchIcons() {
  [57, 76, 120, 152, 167, 180].forEach(size => {
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const x = c.getContext('2d');
    x.fillStyle = '#000';
    x.fillRect(0, 0, size, size);
    x.beginPath();
    x.arc(size / 2, size / 2, size * 0.38, 0, Math.PI * 2);
    x.strokeStyle = 'rgba(255,255,255,0.92)';
    x.lineWidth = size * 0.025;
    x.stroke();
    const link = document.createElement('link');
    link.rel = 'apple-touch-icon';
    link.sizes = `${size}x${size}`;
    link.href = c.toDataURL('image/png');
    document.head.appendChild(link);
  });
})();

// -----------------------------------------------------------------------
// Boot
// -----------------------------------------------------------------------
rafId = requestAnimationFrame(tick);
