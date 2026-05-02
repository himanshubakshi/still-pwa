/**
 * aura.js — Canvas 2D renderer for the Still breath ring.
 *
 * Direct port of MonasticCircle / BreathRing.kt constants.
 * Pure drawing module: receives a scale value (0.18–1.0) and renders.
 * No state, no animation logic lives here.
 */

// -----------------------------------------------------------------------
// MonasticMetrics — mirrors RingGeometry in BreathRing.kt
// -----------------------------------------------------------------------
export const MonasticMetrics = {
  /** Normalized animation range — matches Animatable(0.18f) in Compose */
  MIN_INTERNAL_SCALE: 0.18,
  MAX_INTERNAL_SCALE: 1.0,

  /** Physical radius at rest: 20% of min(width, height)/2 */
  BASE_RADIUS_FRACTION: 0.20,

  /** Radius gained during full inhale; peak = 0.20 + 0.45 = 0.65 */
  EXPANSION_RADIUS_FRACTION: 0.45,

  /** Interior fill: pure void */
  INNER_FILL_ALPHA: 0.0,

  /** Stroke boundary opacity */
  OUTER_STROKE_ALPHA: 0.92,

  /** Logical stroke width in "dp equivalent" pixels (scaled by DPR in resize) */
  STROKE_WIDTH_DP: 1.5,
};

/**
 * Resize the canvas pixel buffer to match its CSS size × devicePixelRatio.
 * Must be called on initial load and on every window resize.
 *
 * @param {HTMLCanvasElement} canvas
 * @returns {CanvasRenderingContext2D} context pre-scaled for DPR
 */
export function resizeCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const cssWidth = canvas.offsetWidth;
  const cssHeight = canvas.offsetHeight;

  // Only resize if dimensions changed (avoids clearing canvas on no-op)
  if (canvas.width !== Math.round(cssWidth * dpr) ||
      canvas.height !== Math.round(cssHeight * dpr)) {
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
  }

  const ctx = canvas.getContext('2d');
  // Reset transform then apply DPR scale so all draw calls use logical pixels
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/**
 * Draw one frame of the breath ring.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cssWidth  — logical CSS width of the canvas
 * @param {number} cssHeight — logical CSS height of the canvas
 * @param {number} currentScale — current animation value in [0.18, 1.0]
 * @param {number} finalAlpha — master opacity for dissolve effects (0.0–1.0)
 */
export function drawBreathRing(ctx, cssWidth, cssHeight, currentScale, finalAlpha = 1.0) {
  // 1. Clear frame
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  // 2. Precise center
  const cx = cssWidth / 2;
  const cy = cssHeight / 2;
  const maxScreenRadius = Math.min(cssWidth, cssHeight) / 2;

  // 3. Normalize scale to 0.0→1.0 kinetic progress (mirrors Compose logic)
  const scaleRange = MonasticMetrics.MAX_INTERNAL_SCALE - MonasticMetrics.MIN_INTERNAL_SCALE;
  const progress = Math.max(0, Math.min(1,
    (currentScale - MonasticMetrics.MIN_INTERNAL_SCALE) / scaleRange
  ));

  // 4. Compute radius — BASE + (progress × EXPANSION)
  const radiusFraction =
    MonasticMetrics.BASE_RADIUS_FRACTION +
    (progress * MonasticMetrics.EXPANSION_RADIUS_FRACTION);
  const radius = maxScreenRadius * radiusFraction;

  // 5. Inner fill (zero alpha — pure void, kept for architectural symmetry)
  if (MonasticMetrics.INNER_FILL_ALPHA > 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${MonasticMetrics.INNER_FILL_ALPHA * finalAlpha})`;
    ctx.fill();
  }

  // 6. Minimalist outer stroke
  const strokeAlpha = MonasticMetrics.OUTER_STROKE_ALPHA * finalAlpha;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(255,255,255,${strokeAlpha})`;
  ctx.lineWidth = MonasticMetrics.STROKE_WIDTH_DP;
  ctx.stroke();
}
