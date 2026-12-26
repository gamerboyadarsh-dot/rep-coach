import type {
  CameraViewType,
  ExerciseType,
  MovementBaseline,
  RepForensicRecord,
} from './types';

function mean(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function stdDev(values: number[]): number | undefined {
  if (values.length < 2) return undefined;
  const m = mean(values)!;
  const variance = values.reduce((sum, v) => sum + (v - m) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function round1(v: number | undefined): number | undefined {
  return v === undefined ? undefined : Math.round(v * 10) / 10;
}

/**
 * Builds or updates a user's Personal Movement Passport baseline for an exercise
 * using only sufficiently confident repetition records.
 * Never labels natural individual variation as a defect or medical standard.
 */
export function buildMovementBaseline(
  exercise: ExerciseType,
  repRecords: RepForensicRecord[],
  cameraView: CameraViewType,
  aspectRatio: number,
  existing?: MovementBaseline | null,
  now = Date.now()
): MovementBaseline | null {
  const validReps = repRecords.filter(
    r => r.exercise === exercise && r.trackingTier !== 'NOT_ASSESSED' && r.confidenceScore >= 52
  );
  if (validReps.length === 0) return existing ?? null;

  const roms = validReps.map(r => r.romDeg).filter((v): v is number => v !== undefined && v > 0);
  const bottoms = validReps.map(r => r.bottomAngleDeg).filter((v): v is number => v !== undefined);
  const descents = validReps.map(r => r.descentDurationMs).filter((v): v is number => v !== undefined && v > 0);
  const ascents = validReps.map(r => r.ascentDurationMs).filter((v): v is number => v !== undefined && v > 0);
  const tempos = validReps.map(r => r.durationMs).filter(v => v > 0);
  const syms = validReps.map(r => r.symmetryDiffDeg).filter((v): v is number => v !== undefined);
  const stabs = validReps.map(r => r.stabilityScore);
  const confs = validReps.map(r => r.confidenceScore);

  const prevWeight = existing ? Math.min(existing.sampleCount, 12) : 0;
  const newWeight = validReps.length;
  const totalWeight = prevWeight + newWeight;

  const blend = (prevVal: number | undefined, nextVal: number | undefined): number | undefined => {
    if (nextVal === undefined) return prevVal;
    if (prevVal === undefined || !existing || prevWeight === 0) return nextVal;
    return (prevVal * prevWeight + nextVal * newWeight) / totalWeight;
  };

  const recalibrationCheck = shouldRecommendRecalibration(existing, cameraView, aspectRatio);

  return {
    exercise,
    calibratedAt: existing?.calibratedAt ?? now,
    updatedAt: now,
    sampleCount: (existing?.sampleCount ?? 0) + validReps.length,
    cameraView,
    aspectRatio: Math.round(aspectRatio * 100) / 100,
    avgRomDeg: round1(blend(existing?.avgRomDeg, mean(roms))),
    stdRomDeg: round1(stdDev(roms) ?? existing?.stdRomDeg),
    avgBottomAngleDeg: round1(blend(existing?.avgBottomAngleDeg, mean(bottoms))),
    avgDescentMs: blend(existing?.avgDescentMs, mean(descents)) !== undefined ? Math.round(blend(existing?.avgDescentMs, mean(descents))!) : undefined,
    avgAscentMs: blend(existing?.avgAscentMs, mean(ascents)) !== undefined ? Math.round(blend(existing?.avgAscentMs, mean(ascents))!) : undefined,
    avgTempoMs: blend(existing?.avgTempoMs, mean(tempos)) !== undefined ? Math.round(blend(existing?.avgTempoMs, mean(tempos))!) : undefined,
    avgSymmetryDiffDeg: round1(blend(existing?.avgSymmetryDiffDeg, mean(syms))),
    avgStabilityScore: Math.round(blend(existing?.avgStabilityScore, mean(stabs)) ?? 0),
    avgConfidenceScore: Math.round(blend(existing?.avgConfidenceScore, mean(confs)) ?? 0),
    recalibrationRecommended: recalibrationCheck.recommended,
    recalibrationReason: recalibrationCheck.reason,
  };
}

export function shouldRecommendRecalibration(
  baseline: MovementBaseline | null | undefined,
  currentView: CameraViewType,
  currentAspectRatio: number
): { recommended: boolean; reason?: string } {
  if (!baseline) return { recommended: true, reason: 'No baseline recorded yet for this exercise.' };
  if (baseline.cameraView !== currentView) {
    return {
      recommended: true,
      reason: `Camera view changed from ${baseline.cameraView} to ${currentView}. Recalibrate for fairer comparisons.`,
    };
  }
  if (Math.abs(baseline.aspectRatio - currentAspectRatio) > 0.35) {
    return {
      recommended: true,
      reason: 'Camera orientation/aspect ratio changed significantly since calibration.',
    };
  }
  const ageDays = (Date.now() - baseline.updatedAt) / (1000 * 60 * 60 * 24);
  if (ageDays > 45) {
    return {
      recommended: true,
      reason: 'Baseline is over 45 days old — a fresh calibration keeps references current.',
    };
  }
  return { recommended: false };
}

export interface PassportComparison {
  exercise: ExerciseType;
  romDeltaDeg?: number;
  tempoDeltaMs?: number;
  symmetryDeltaDeg?: number;
  stabilityDelta?: number;
  comparable: boolean;
  note: string;
}

export function compareSessionToBaseline(
  baseline: MovementBaseline | null | undefined,
  sessionReps: RepForensicRecord[],
  cameraView?: CameraViewType
): PassportComparison | null {
  if (!baseline) return null;
  const valid = sessionReps.filter(r => r.trackingTier !== 'NOT_ASSESSED');
  if (valid.length === 0) {
    return {
      exercise: baseline.exercise,
      comparable: false,
      note: 'Not enough confident reps to compare against your baseline.',
    };
  }

  if (cameraView && cameraView !== baseline.cameraView) {
    return {
      exercise: baseline.exercise,
      comparable: false,
      note: `Camera view (${cameraView}) differs from baseline view (${baseline.cameraView}). Avoid direct comparison.`,
    };
  }

  const avgRom = mean(valid.map(r => r.romDeg).filter((v): v is number => v !== undefined));
  const avgTempo = mean(valid.map(r => r.durationMs));
  const avgSym = mean(valid.map(r => r.symmetryDiffDeg).filter((v): v is number => v !== undefined));
  const avgStab = mean(valid.map(r => r.stabilityScore));

  return {
    exercise: baseline.exercise,
    comparable: true,
    romDeltaDeg: avgRom !== undefined && baseline.avgRomDeg !== undefined ? round1(avgRom - baseline.avgRomDeg) : undefined,
    tempoDeltaMs: avgTempo !== undefined && baseline.avgTempoMs !== undefined ? Math.round(avgTempo - baseline.avgTempoMs) : undefined,
    symmetryDeltaDeg: avgSym !== undefined && baseline.avgSymmetryDiffDeg !== undefined ? round1(avgSym - baseline.avgSymmetryDiffDeg) : undefined,
    stabilityDelta: avgStab !== undefined ? Math.round(avgStab - baseline.avgStabilityScore) : undefined,
    note: 'Comparison reflects observable changes relative to your own baseline under similar view conditions.',
  };
}
