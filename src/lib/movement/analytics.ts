import type {
  CoachingEventRecord,
  ExerciseType,
  MovementBaseline,
  RepForensicRecord,
  WorkoutSessionRecord,
} from './types';

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function coeffOfVariation(values: number[]): number | null {
  if (values.length < 2) return null;
  const m = mean(values);
  if (Math.abs(m) < 0.0001) return null;
  const sd = Math.sqrt(values.reduce((sum, v) => sum + (v - m) ** 2, 0) / values.length);
  return sd / Math.abs(m);
}

/**
 * Transparent Exercise Consistency Index (0–100).
 * Combines normalized coefficient of variation (CV) across ROM, rep duration, and stability
 * among confidently tracked repetitions. Returns null when fewer than 3 confident reps exist.
 */
export function computeExerciseConsistencyIndex(repRecords: RepForensicRecord[]): number | null {
  const valid = repRecords.filter(r => r.trackingTier !== 'NOT_ASSESSED' && r.confidenceScore >= 50);
  if (valid.length < 3) return null;

  const roms = valid.map(r => r.romDeg).filter((v): v is number => v !== undefined && v > 0);
  const tempos = valid.map(r => r.durationMs).filter(v => v > 0);
  const stabs = valid.map(r => r.stabilityScore);

  const romCv = coeffOfVariation(roms);
  const tempoCv = coeffOfVariation(tempos);
  const stabCv = coeffOfVariation(stabs);

  const components: number[] = [];
  if (romCv !== null) components.push(Math.max(0, Math.min(100, 100 - romCv * 220)));
  if (tempoCv !== null) components.push(Math.max(0, Math.min(100, 100 - tempoCv * 180)));
  if (stabCv !== null) components.push(Math.max(0, Math.min(100, 100 - stabCv * 150)));

  if (components.length === 0) return null;
  return Math.round(mean(components));
}

export interface SessionComparisonResult {
  comparable: boolean;
  warning?: string;
  exercise: ExerciseType;
  repsDelta: number;
  durationDeltaSec: number;
  formScoreDelta: number;
  consistencyDelta: number | null;
  avgRomDeltaDeg: number | null;
  avgTempoDeltaMs: number | null;
  confidenceDelta: number;
}

/**
 * Compares two workout sessions strictly when exercise and tracking conditions are compatible.
 */
export function compareWorkoutSessions(
  current: WorkoutSessionRecord,
  previous: WorkoutSessionRecord
): SessionComparisonResult {
  const avgRom = (s: WorkoutSessionRecord) => {
    const vals = (s.repRecords || []).filter(r => r.trackingTier !== 'NOT_ASSESSED' && r.romDeg !== undefined).map(r => r.romDeg!);
    return vals.length > 0 ? mean(vals) : null;
  };
  const avgTempo = (s: WorkoutSessionRecord) => {
    const vals = (s.repRecords || []).filter(r => r.trackingTier !== 'NOT_ASSESSED').map(r => r.durationMs);
    return vals.length > 0 ? mean(vals) : null;
  };

  let comparable = true;
  let warning: string | undefined;

  if (current.exercise !== previous.exercise) {
    comparable = false;
    warning = 'Different exercises selected — metrics are not directly comparable.';
  } else if (current.cameraView && previous.cameraView && current.cameraView !== previous.cameraView) {
    comparable = false;
    warning = `Camera view changed (${previous.cameraView} → ${current.cameraView}). Interpret differences carefully.`;
  } else if (Math.abs((current.confidenceAvg ?? 0) - (previous.confidenceAvg ?? 0)) > 25) {
    warning = 'Tracking confidence differed substantially between these two sessions.';
  }

  const curRom = avgRom(current);
  const prevRom = avgRom(previous);
  const curTempo = avgTempo(current);
  const prevTempo = avgTempo(previous);

  return {
    comparable,
    warning,
    exercise: current.exercise,
    repsDelta: current.reps - previous.reps,
    durationDeltaSec: current.durationSeconds - previous.durationSeconds,
    formScoreDelta: current.formScore - previous.formScore,
    consistencyDelta:
      current.consistencyIndex !== null && previous.consistencyIndex !== null
        ? current.consistencyIndex - previous.consistencyIndex
        : null,
    avgRomDeltaDeg:
      curRom !== null && prevRom !== null ? Math.round((curRom - prevRom) * 10) / 10 : null,
    avgTempoDeltaMs: curTempo !== null && prevTempo !== null ? Math.round(curTempo - prevTempo) : null,
    confidenceDelta: (current.confidenceAvg ?? 0) - (previous.confidenceAvg ?? 0),
  };
}

export interface MovementPersonalRecords {
  bestVolume: Partial<Record<ExerciseType, number>>;
  bestQualityScore: Partial<Record<ExerciseType, number>>;
  bestConsistency: Partial<Record<ExerciseType, number>>;
  bestHoldSeconds: number;
}

export function computeExtendedPersonalRecords(sessions: WorkoutSessionRecord[]): MovementPersonalRecords {
  const result: MovementPersonalRecords = {
    bestVolume: {},
    bestQualityScore: {},
    bestConsistency: {},
    bestHoldSeconds: 0,
  };

  for (const s of sessions) {
    if (s.exercise === 'plank') {
      const holdSec = s.holdBreakdown ? Math.floor(s.holdBreakdown.totalHoldMs / 1000) : s.reps;
      if (holdSec > result.bestHoldSeconds) result.bestHoldSeconds = holdSec;
      result.bestVolume.plank = Math.max(result.bestVolume.plank ?? 0, holdSec);
    } else {
      result.bestVolume[s.exercise] = Math.max(result.bestVolume[s.exercise] ?? 0, s.reps);
    }

    if (s.assessedReps >= 3 || (s.exercise === 'plank' && s.reps >= 10)) {
      result.bestQualityScore[s.exercise] = Math.max(result.bestQualityScore[s.exercise] ?? 0, s.formScore);
    }
    if (s.consistencyIndex !== null) {
      result.bestConsistency[s.exercise] = Math.max(result.bestConsistency[s.exercise] ?? 0, s.consistencyIndex);
    }
  }
  return result;
}

/**
 * Generates a structured Markdown movement report for export or sharing.
 * Only reports measured values from real session records.
 */
export function generateExportableMovementReport(params: {
  username: string;
  sessions: WorkoutSessionRecord[];
  baselines: MovementBaseline[];
  coachingEvents: CoachingEventRecord[];
  selectedSession?: WorkoutSessionRecord | null;
}): string {
  const lines: string[] = [];
  lines.push('# RepCoach — Personal Movement Intelligence Report');
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push(`Athlete: ${params.username}`);
  lines.push('');
  lines.push('> Disclaimer: RepCoach is an observational fitness coaching platform, not a medical diagnostic device.');
  lines.push('');

  lines.push('## Summary');
  lines.push(`- Total Sessions Logged: ${params.sessions.length}`);
  const totalReps = params.sessions.filter(s => s.exercise !== 'plank').reduce((sum, s) => sum + s.reps, 0);
  const totalPlankSec = params.sessions.filter(s => s.exercise === 'plank').reduce((sum, s) => sum + s.reps, 0);
  lines.push(`- Total Dynamic Reps: ${totalReps}`);
  lines.push(`- Total Plank Hold Time: ${totalPlankSec}s`);
  lines.push(`- Calibrated Baselines: ${params.baselines.length}`);
  lines.push(`- Coaching Cue Observations: ${params.coachingEvents.length}`);
  lines.push('');

  if (params.selectedSession) {
    const s = params.selectedSession;
    lines.push(`## Selected Session: ${s.exercise.replace(/_/g, ' ').toUpperCase()}`);
    lines.push(`- Date: ${new Date(s.endedAt).toLocaleString()}`);
    lines.push(`- Completion: ${s.completionReason}`);
    lines.push(`- Active Duration: ${s.durationSeconds}s (Paused: ${Math.round(s.pauseDurationMs / 1000)}s)`);
    lines.push(`- ${s.exercise === 'plank' ? 'Hold Time' : 'Repetitions'}: ${s.exercise === 'plank' ? `${s.reps}s` : s.reps}`);
    lines.push(`- Assessed Quality: ${s.formScore}%`);
    lines.push(`- Tracking Tier: ${s.trackingTier} (${s.confidenceAvg}% avg confidence)`);
    if (s.consistencyIndex !== null) {
      lines.push(`- Exercise Consistency Index: ${s.consistencyIndex}/100`);
    }
    if (s.holdBreakdown) {
      lines.push(`- Acceptable Alignment: ${Math.round(s.holdBreakdown.acceptableAlignmentMs / 1000)}s`);
      lines.push(`- Deviation Observed: ${Math.round(s.holdBreakdown.deviationMs / 1000)}s`);
      lines.push(`- Insufficient Confidence: ${Math.round(s.holdBreakdown.insufficientConfidenceMs / 1000)}s`);
    }
    lines.push('');
    if (s.repRecords.length > 0) {
      lines.push('### Repetition Forensics');
      lines.push('| Rep | Status | ROM | Tempo | Confidence | Observations |');
      lines.push('| --- | --- | --- | --- | --- | --- |');
      for (const r of s.repRecords) {
        const obs = r.observations.map(o => o.label).join('; ') || 'None';
        lines.push(`| #${r.repNumber} | ${r.status} | ${r.romDeg ?? '-'}° | ${r.durationMs}ms | ${r.confidenceScore}% | ${obs} |`);
      }
      lines.push('');
    }
  }

  if (params.baselines.length > 0) {
    lines.push('## Personal Movement Passport Baselines');
    for (const b of params.baselines) {
      lines.push(`- **${b.exercise.replace(/_/g, ' ')}** (${b.sampleCount} reps, view: ${b.cameraView}, avg confidence: ${b.avgConfidenceScore}%): ROM ${b.avgRomDeg ?? '-'}°, Tempo ${b.avgTempoMs ?? '-'}ms, Symmetry diff ${b.avgSymmetryDiffDeg ?? '-'}°`);
    }
    lines.push('');
  }

  if (params.coachingEvents.length > 0) {
    lines.push('## Recent Coaching Response Observations');
    for (const ev of params.coachingEvents.slice(0, 15)) {
      lines.push(`- [${ev.outcome}] ${ev.exercise.replace(/_/g, ' ')}: "${ev.cueLabel}" — ${ev.summary}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
