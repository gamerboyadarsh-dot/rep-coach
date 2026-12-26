import { describe, it, expect } from 'vitest';
import { MovementEngine } from '../src/lib/movement/engine';
import { LANDMARKS, type PoseLandmarkData } from '../src/lib/movement/types';

function baseLandmarks(vis = 0.95): PoseLandmarkData[] {
  const arr: PoseLandmarkData[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: vis,
    presence: vis,
  }));
  arr[LANDMARKS.LEFT_SHOULDER] = { x: 0.42, y: 0.22, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.RIGHT_SHOULDER] = { x: 0.58, y: 0.22, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.LEFT_ELBOW] = { x: 0.39, y: 0.35, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.RIGHT_ELBOW] = { x: 0.61, y: 0.35, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.LEFT_WRIST] = { x: 0.38, y: 0.48, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.RIGHT_WRIST] = { x: 0.62, y: 0.48, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.LEFT_HIP] = { x: 0.44, y: 0.50, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.RIGHT_HIP] = { x: 0.56, y: 0.50, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.LEFT_KNEE] = { x: 0.44, y: 0.72, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.RIGHT_KNEE] = { x: 0.56, y: 0.72, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.LEFT_ANKLE] = { x: 0.44, y: 0.90, z: 0, visibility: vis, presence: vis };
  arr[LANDMARKS.RIGHT_ANKLE] = { x: 0.56, y: 0.90, z: 0, visibility: vis, presence: vis };
  return arr;
}

function squatFrame(femurDeg: number, options?: { kneeValgus?: boolean; vis?: number }): PoseLandmarkData[] {
  const lm = baseLandmarks(options?.vis ?? 0.95);
  const rad = (femurDeg * Math.PI) / 180;
  const len = 0.22;
  const hipY = 0.5 + (femurDeg / 90) * 0.12;
  lm[LANDMARKS.LEFT_HIP].y = hipY;
  lm[LANDMARKS.RIGHT_HIP].y = hipY;
  const kneeXShift = options?.kneeValgus ? 0.055 : 0;
  lm[LANDMARKS.LEFT_KNEE] = {
    x: 0.44 - Math.sin(rad) * len * 0.6 + kneeXShift,
    y: hipY + Math.cos(rad) * len,
    z: 0,
    visibility: options?.vis ?? 0.95,
    presence: options?.vis ?? 0.95,
  };
  lm[LANDMARKS.RIGHT_KNEE] = {
    x: 0.56 + Math.sin(rad) * len * 0.6 - kneeXShift,
    y: hipY + Math.cos(rad) * len,
    z: 0,
    visibility: options?.vis ?? 0.95,
    presence: options?.vis ?? 0.95,
  };
  // Square aspect ratio 720x720 makes angle math clean in mock sequences
  return lm;
}

function plankFrame(hipDropNormalized = 0, vis = 0.95): PoseLandmarkData[] {
  const lm = baseLandmarks(vis);
  // Side-on horizontal plank
  lm[LANDMARKS.LEFT_SHOULDER] = { x: 0.20, y: 0.55, z: 0, visibility: vis, presence: vis };
  lm[LANDMARKS.RIGHT_SHOULDER] = { x: 0.20, y: 0.56, z: 0, visibility: vis, presence: vis };
  lm[LANDMARKS.LEFT_HIP] = { x: 0.50, y: 0.55 + hipDropNormalized, z: 0, visibility: vis, presence: vis };
  lm[LANDMARKS.RIGHT_HIP] = { x: 0.50, y: 0.56 + hipDropNormalized, z: 0, visibility: vis, presence: vis };
  lm[LANDMARKS.LEFT_ANKLE] = { x: 0.80, y: 0.55, z: 0, visibility: vis, presence: vis };
  lm[LANDMARKS.RIGHT_ANKLE] = { x: 0.80, y: 0.56, z: 0, visibility: vis, presence: vis };
  return lm;
}

function jackFrame(openFraction: number): PoseLandmarkData[] {
  const lm = baseLandmarks(0.95);
  const armAngle = openFraction * Math.PI * 0.85; // 0 = down, ~153° = overhead
  lm[LANDMARKS.LEFT_WRIST] = {
    x: 0.42 - Math.sin(armAngle) * 0.22,
    y: 0.22 + Math.cos(armAngle) * 0.22,
    z: 0,
    visibility: 0.95,
    presence: 0.95,
  };
  lm[LANDMARKS.RIGHT_WRIST] = {
    x: 0.58 + Math.sin(armAngle) * 0.22,
    y: 0.22 + Math.cos(armAngle) * 0.22,
    z: 0,
    visibility: 0.95,
    presence: 0.95,
  };
  const legSpread = 0.05 + openFraction * 0.14;
  lm[LANDMARKS.LEFT_ANKLE].x = 0.5 - legSpread;
  lm[LANDMARKS.RIGHT_ANKLE].x = 0.5 + legSpread;
  return lm;
}

describe('MovementEngine deterministic tracking', () => {
  it('segments a clean squat rep with phase timestamps', () => {
    const engine = new MovementEngine('squat');
    const sequence = [
      10, 15, 20, 35, 48, 60, 72, 82, 88, 90, 90, 80, 66, 52, 38, 22, 12,
    ];
    let t = 0;
    for (const deg of sequence) {
      engine.processFrame(squatFrame(deg), { timestampMs: t, videoWidth: 720, videoHeight: 720 });
      t += 120;
    }
    const reps = engine.getRepRecords();
    expect(reps.length).toBe(1);
    expect(reps[0].exercise).toBe('squat');
    expect(reps[0].phases.some(p => p.phase === 'descent')).toBe(true);
    expect(reps[0].phases.some(p => p.phase === 'bottom')).toBe(true);
    expect(reps[0].phases.some(p => p.phase === 'ascent')).toBe(true);
    expect(reps[0].confidenceScore).toBeGreaterThan(70);
  });

  it('tracks plank hold duration strictly separate from repCount (fixes double-increment bug)', () => {
    const engine = new MovementEngine('plank');
    let t = 0;
    // Hold good plank for 4.0 seconds (100 frames x 40ms)
    for (let i = 0; i < 100; i++) {
      engine.processFrame(plankFrame(0), { timestampMs: t, videoWidth: 720, videoHeight: 720 });
      t += 40;
    }
    // Never treat hold seconds as reps!
    expect(engine.getRepCount()).toBe(0);
    expect(engine.getRepRecords().length).toBe(0);
    const hold = engine.getHoldBreakdown();
    expect(hold.totalHoldMs).toBeGreaterThanOrEqual(3500);
    expect(hold.acceptableAlignmentMs).toBeGreaterThanOrEqual(3500);
    expect(hold.deviationMs).toBe(0);
  });

  it('distinguishes sagging hips and low confidence during plank hold', () => {
    const engine = new MovementEngine('plank');
    let t = 0;
    for (let i = 0; i < 40; i++) {
      engine.processFrame(plankFrame(0, 0.95), { timestampMs: t, videoWidth: 720, videoHeight: 720 });
      t += 50;
    }
    // Sagging hips (~155° hip angle: inside plank band 145-162°, flagged as deviation)
    for (let i = 0; i < 40; i++) {
      engine.processFrame(plankFrame(0.065, 0.95), { timestampMs: t, videoWidth: 720, videoHeight: 720 });
      t += 50;
    }
    // Occluded/low confidence frames
    for (let i = 0; i < 20; i++) {
      engine.processFrame(plankFrame(0, 0.1), { timestampMs: t, videoWidth: 720, videoHeight: 720 });
      t += 50;
    }
    const hold = engine.getHoldBreakdown();
    expect(hold.acceptableAlignmentMs).toBeGreaterThan(1000);
    expect(hold.deviationMs).toBeGreaterThan(500);
    expect(hold.insufficientConfidenceMs).toBeGreaterThan(500);
    expect(engine.getRepCount()).toBe(0);
  });

  it('counts jumping jack using fixed shoulder abduction geometry', () => {
    const engine = new MovementEngine('jumping_jack');
    const opens = [0, 0.2, 0.5, 0.85, 1, 1, 0.8, 0.4, 0.1, 0];
    let t = 0;
    for (const f of opens) {
      engine.processFrame(jackFrame(f), { timestampMs: t, videoWidth: 720, videoHeight: 720 });
      t += 80;
    }
    expect(engine.getRepCount()).toBe(1);
    expect(engine.getRepRecords()[0].exercise).toBe('jumping_jack');
  });

  it('never counts or falsely penalizes reps during empty/low-confidence frames', () => {
    const engine = new MovementEngine('squat');
    let t = 0;
    for (let i = 0; i < 15; i++) {
      const out = engine.processFrame(squatFrame(70, { vis: 0.15 }), {
        timestampMs: t,
        videoWidth: 720,
        videoHeight: 720,
      });
      expect(out.trackingTier).toBe('NOT_ASSESSED');
      expect(out.errors.length).toBe(0);
      t += 60;
    }
    expect(engine.getRepCount()).toBe(0);
  });
});
