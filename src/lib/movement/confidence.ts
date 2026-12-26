import { getLandmarkConfidence } from '../angles';
import {
  LANDMARK_NAMES,
  LANDMARKS,
  type CameraViewType,
  type ExerciseDefinition,
  type LandmarkConfidenceReport,
  type PoseLandmarkData,
  type TrackingQualityTier,
} from './types';

export interface ConfidenceEvaluationOptions {
  prevLandmarks?: PoseLandmarkData[] | null;
  deltaMs?: number;
  brightnessEstimate?: number | null; // 0..255 optional from video frame
}

const JUMP_THRESHOLD_PER_100MS = 0.24; // normalized screen units

/**
 * Estimates whether the person is viewed from front, angled, or side based on shoulder width
 * relative to torso height.
 */
export function estimateCameraView(landmarks: PoseLandmarkData[], aspectRatio = 16 / 9): CameraViewType {
  const ls = landmarks[LANDMARKS.LEFT_SHOULDER];
  const rs = landmarks[LANDMARKS.RIGHT_SHOULDER];
  const lh = landmarks[LANDMARKS.LEFT_HIP];
  const rh = landmarks[LANDMARKS.RIGHT_HIP];
  if (!ls || !rs || !lh || !rh) return 'front';

  const shoulderWidth = Math.hypot((rs.x - ls.x) * aspectRatio, rs.y - ls.y);
  const shoulderMidY = (ls.y + rs.y) / 2;
  const hipMidY = (lh.y + rh.y) / 2;
  const torsoHeight = Math.max(0.08, Math.abs(hipMidY - shoulderMidY));

  const ratio = shoulderWidth / torsoHeight;
  if (ratio < 0.34) return 'side';
  if (ratio < 0.56) return 'angled';
  return 'front';
}

/**
 * Evaluates landmark visibility, presence, framing, jump stability, and camera readiness
 * for a given exercise definition. Never treats low-confidence tracking as poor form.
 */
export function evaluateLandmarkConfidence(
  landmarks: PoseLandmarkData[] | null,
  exercise: ExerciseDefinition,
  aspectRatio = 16 / 9,
  options?: ConfidenceEvaluationOptions
): LandmarkConfidenceReport {
  if (!landmarks || landmarks.length === 0) {
    return {
      tier: 'NOT_ASSESSED',
      score: 0,
      visibilityAvg: 0,
      presenceAvg: 0,
      stabilityScore: 0,
      missingLandmarks: [...exercise.requiredLandmarks],
      outOfFrame: true,
      unstableJump: false,
      guidance: ['No person detected in frame. Step into view with clear lighting.'],
      readyToScore: false,
      bodyCoveragePct: 0,
      cameraViewEstimate: 'front',
    };
  }

  const required = exercise.requiredLandmarks;
  const missingLandmarks: number[] = [];
  let visSum = 0;
  let presSum = 0;
  let presentCount = 0;
  let outOfFrame = false;
  let maxJump = 0;

  const dt = Math.max(16, Math.min(250, options?.deltaMs ?? 40));

  for (const idx of required) {
    const lm = landmarks[idx];
    const conf = getLandmarkConfidence(lm);
    const vis = lm?.visibility ?? (lm ? 1 : 0);
    const pres = lm?.presence ?? (lm ? 1 : 0);

    visSum += vis;
    presSum += pres;

    if (!lm || conf < exercise.minLimitedConfidence) {
      missingLandmarks.push(idx);
    } else {
      presentCount += 1;
    }

    if (lm && (lm.x < 0.02 || lm.x > 0.98 || lm.y < 0.02 || lm.y > 0.98)) {
      outOfFrame = true;
    }

    if (lm && options?.prevLandmarks?.[idx] && conf >= exercise.minLimitedConfidence) {
      const prev = options.prevLandmarks[idx];
      const jump = Math.hypot(lm.x - prev.x, lm.y - prev.y);
      const normalizedJump = jump * (100 / dt);
      if (normalizedJump > maxJump) maxJump = normalizedJump;
    }
  }

  const denom = Math.max(1, required.length);
  const visibilityAvg = Math.round((visSum / denom) * 100);
  const presenceAvg = Math.round((presSum / denom) * 100);
  const bodyCoveragePct = Math.round((presentCount / denom) * 100);
  const unstableJump = maxJump > JUMP_THRESHOLD_PER_100MS;
  const stabilityScore = Math.max(0, Math.min(100, Math.round(100 - maxJump * 180)));

  // Conservative blend of visibility, presence, coverage, and stability
  const baseScore = Math.min(visibilityAvg, presenceAvg);
  const compositeScore = Math.max(
    0,
    Math.min(100, Math.round(baseScore * 0.55 + bodyCoveragePct * 0.3 + stabilityScore * 0.15))
  );

  // Side-view exercises (push-up / plank) only need ONE clear lateral chain to assess reasonably
  const leftChain = [LANDMARKS.LEFT_SHOULDER, LANDMARKS.LEFT_HIP, LANDMARKS.LEFT_ANKLE];
  const rightChain = [LANDMARKS.RIGHT_SHOULDER, LANDMARKS.RIGHT_HIP, LANDMARKS.RIGHT_ANKLE];
  const leftUpperChain = [LANDMARKS.LEFT_SHOULDER, LANDMARKS.LEFT_ELBOW, LANDMARKS.LEFT_WRIST];
  const rightUpperChain = [LANDMARKS.RIGHT_SHOULDER, LANDMARKS.RIGHT_ELBOW, LANDMARKS.RIGHT_WRIST];

  const chainOk = (indices: number[], threshold: number) =>
    indices.every(i => getLandmarkConfidence(landmarks[i]) >= threshold);

  let bilateralReady = missingLandmarks.length === 0;
  let unilateralFallback = false;

  if (exercise.id === 'plank') {
    bilateralReady = chainOk(leftChain, exercise.minGoodConfidence) || chainOk(rightChain, exercise.minGoodConfidence);
    unilateralFallback = chainOk(leftChain, exercise.minLimitedConfidence) || chainOk(rightChain, exercise.minLimitedConfidence);
  } else if (exercise.id === 'pushup') {
    bilateralReady =
      chainOk(leftUpperChain, exercise.minGoodConfidence) ||
      chainOk(rightUpperChain, exercise.minGoodConfidence);
    unilateralFallback =
      chainOk(leftUpperChain, exercise.minLimitedConfidence) ||
      chainOk(rightUpperChain, exercise.minLimitedConfidence);
  }

  let tier: TrackingQualityTier;
  if (unstableJump && compositeScore < 65) {
    tier = 'NOT_ASSESSED';
  } else if (
    (bilateralReady || (exercise.id === 'plank' && bilateralReady) || (exercise.id === 'pushup' && bilateralReady)) &&
    compositeScore >= Math.round(exercise.minGoodConfidence * 100) &&
    !unstableJump
  ) {
    tier = 'GOOD_TRACKING';
  } else if (
    (unilateralFallback || bodyCoveragePct >= 60) &&
    compositeScore >= Math.round(exercise.minLimitedConfidence * 100)
  ) {
    tier = 'LIMITED_TRACKING';
  } else {
    tier = 'NOT_ASSESSED';
  }

  const guidance: string[] = [];
  if (options?.brightnessEstimate !== null && options?.brightnessEstimate !== undefined && options.brightnessEstimate < 48) {
    guidance.push('Improve lighting in front of you for steadier tracking.');
  }
  if (outOfFrame) {
    guidance.push('Step slightly further back so your full target body area stays inside the frame.');
  }
  if (missingLandmarks.length > 0 && !bilateralReady) {
    const missingAnkles = missingLandmarks.includes(LANDMARKS.LEFT_ANKLE) || missingLandmarks.includes(LANDMARKS.RIGHT_ANKLE);
    const missingKnees = missingLandmarks.includes(LANDMARKS.LEFT_KNEE) || missingLandmarks.includes(LANDMARKS.RIGHT_KNEE);
    const missingWrists = missingLandmarks.includes(LANDMARKS.LEFT_WRIST) || missingLandmarks.includes(LANDMARKS.RIGHT_WRIST);
    if (missingAnkles) {
      guidance.push('Ensure your feet and ankles are visible in frame.');
    } else if (missingKnees) {
      guidance.push('Angle or lower the camera so your knees are clearly visible.');
    } else if (missingWrists) {
      guidance.push('Keep your hands and wrists inside the frame.');
    } else {
      const sampleNames = missingLandmarks.slice(0, 2).map(i => LANDMARK_NAMES[i] || `joint ${i}`).join(' and ');
      guidance.push(`Keep your ${sampleNames} clearly visible.`);
    }
  }
  if (unstableJump) {
    guidance.push('Keep the camera steady and avoid sudden background movement.');
  }

  const cameraViewEstimate = estimateCameraView(landmarks, aspectRatio);
  if (exercise.recommendedView === 'side' && cameraViewEstimate === 'front' && guidance.length < 2) {
    guidance.push('Turn sideways to the camera for clearer alignment tracking.');
  }

  return {
    tier,
    score: compositeScore,
    visibilityAvg,
    presenceAvg,
    stabilityScore,
    missingLandmarks,
    outOfFrame,
    unstableJump,
    guidance: guidance.slice(0, 3),
    readyToScore: tier === 'GOOD_TRACKING' || (tier === 'LIMITED_TRACKING' && !outOfFrame && bodyCoveragePct >= 75),
    bodyCoveragePct,
    cameraViewEstimate,
  };
}
