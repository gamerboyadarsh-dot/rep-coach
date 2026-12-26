import { describe, it, expect } from 'vitest';
import { angleBetween, angleToVertical, getPoint, timeAwareEma } from '../src/lib/angles';
import { evaluateLandmarkConfidence } from '../src/lib/movement/confidence';
import { getExerciseDefinition } from '../src/lib/movement/exercises';
import { LANDMARKS, type PoseLandmarkData } from '../src/lib/movement/types';

function makeStandingLandmarks(vis = 0.95, pres = 0.95): PoseLandmarkData[] {
  const arr: PoseLandmarkData[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: vis,
    presence: pres,
  }));
  arr[LANDMARKS.LEFT_SHOULDER] = { x: 0.42, y: 0.25, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.RIGHT_SHOULDER] = { x: 0.58, y: 0.25, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.LEFT_ELBOW] = { x: 0.39, y: 0.38, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.RIGHT_ELBOW] = { x: 0.61, y: 0.38, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.LEFT_WRIST] = { x: 0.38, y: 0.50, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.RIGHT_WRIST] = { x: 0.62, y: 0.50, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.LEFT_HIP] = { x: 0.44, y: 0.52, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.RIGHT_HIP] = { x: 0.56, y: 0.52, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.LEFT_KNEE] = { x: 0.44, y: 0.72, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.RIGHT_KNEE] = { x: 0.56, y: 0.72, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.LEFT_ANKLE] = { x: 0.44, y: 0.90, z: 0, visibility: vis, presence: pres };
  arr[LANDMARKS.RIGHT_ANKLE] = { x: 0.56, y: 0.90, z: 0, visibility: vis, presence: pres };
  return arr;
}

describe('angles & smoothing', () => {
  it('computes right angle and straight angle accurately', () => {
    expect(angleBetween({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(90, 1);
    expect(angleBetween({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(180, 1);
  });

  it('computes vertical segment angle accurately', () => {
    expect(angleToVertical({ x: 0, y: 0 }, { x: 0, y: 10 })).toBeCloseTo(0, 1);
    expect(angleToVertical({ x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(90, 1);
  });

  it('applies aspect-ratio correction so 16:9 diagonals differ from 1:1', () => {
    const a = { x: 0.4, y: 0.2 };
    const b = { x: 0.6, y: 0.4 };
    const degSquare = angleToVertical(getPoint(a, 1, 1), getPoint(b, 1, 1));
    const degWide = angleToVertical(getPoint(a, 1280, 720), getPoint(b, 1280, 720));
    expect(degSquare).toBeCloseTo(45, 1);
    expect(degWide).toBeGreaterThan(55);
  });

  it('timeAwareEma adapts consistently across frame rates', () => {
    const step60 = timeAwareEma(0, 100, 16, 100);
    const step20 = timeAwareEma(0, 100, 50, 100);
    expect(step20).toBeGreaterThan(step60);
    expect(step20).toBeLessThan(100);
  });
});

describe('confidence evaluation', () => {
  const squatDef = getExerciseDefinition('squat');

  it('returns NOT_ASSESSED when no person is detected', () => {
    const report = evaluateLandmarkConfidence(null, squatDef, 16 / 9);
    expect(report.tier).toBe('NOT_ASSESSED');
    expect(report.readyToScore).toBe(false);
    expect(report.guidance.length).toBeGreaterThan(0);
  });

  it('returns GOOD_TRACKING for fully visible, centered landmarks', () => {
    const lm = makeStandingLandmarks(0.95, 0.95);
    const report = evaluateLandmarkConfidence(lm, squatDef, 16 / 9);
    expect(report.tier).toBe('GOOD_TRACKING');
    expect(report.readyToScore).toBe(true);
    expect(report.score).toBeGreaterThanOrEqual(85);
  });

  it('returns NOT_ASSESSED when ankles and knees are occluded', () => {
    const lm = makeStandingLandmarks(0.95, 0.95);
    lm[LANDMARKS.LEFT_ANKLE].visibility = 0.1;
    lm[LANDMARKS.RIGHT_ANKLE].visibility = 0.1;
    lm[LANDMARKS.LEFT_KNEE].visibility = 0.15;
    lm[LANDMARKS.RIGHT_KNEE].visibility = 0.15;
    const report = evaluateLandmarkConfidence(lm, squatDef, 16 / 9);
    expect(report.tier).toBe('NOT_ASSESSED');
    expect(report.readyToScore).toBe(false);
    expect(report.guidance.some(g => g.toLowerCase().includes('feet') || g.toLowerCase().includes('ankle'))).toBe(true);
  });

  it('detects sudden landmark jumps as unstable', () => {
    const prev = makeStandingLandmarks(0.95, 0.95);
    const curr = makeStandingLandmarks(0.95, 0.95);
    curr[LANDMARKS.LEFT_KNEE].x = 0.85;
    const report = evaluateLandmarkConfidence(curr, squatDef, 16 / 9, { prevLandmarks: prev, deltaMs: 40 });
    expect(report.unstableJump).toBe(true);
    expect(report.stabilityScore).toBeLessThan(80);
  });

  it('respects low presence even if visibility is high', () => {
    const lm = makeStandingLandmarks(0.95, 0.2);
    const report = evaluateLandmarkConfidence(lm, squatDef, 16 / 9);
    expect(report.tier).toBe('NOT_ASSESSED');
    expect(report.readyToScore).toBe(false);
  });
});
