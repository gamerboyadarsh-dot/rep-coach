import { getExerciseDefinition } from './exercises';
import type {
  CoachingEventRecord,
  CoachingOutcome,
  ExerciseCueDefinition,
  RepForensicRecord,
} from './types';

function extractFeatureValue(rep: RepForensicRecord, feature: ExerciseCueDefinition['targetFeature']): number | null {
  switch (feature) {
    case 'depth':
    case 'range_of_motion':
      return rep.romDeg ?? null;
    case 'descent_control':
      return rep.descentDurationMs ?? rep.ascentDurationMs ?? null;
    case 'tempo':
      return rep.durationMs ?? null;
    case 'symmetry':
      return rep.symmetryDiffDeg ?? null;
    case 'stability':
    case 'alignment':
      return rep.stabilityScore;
    default:
      return null;
  }
}

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Evaluates whether a targeted movement feature changed meaningfully after a coaching cue was presented.
 * Uses strictly observational language — never claims causation from a single observation.
 */
export function evaluateCoachingResponse(
  cue: ExerciseCueDefinition,
  preReps: RepForensicRecord[],
  postReps: RepForensicRecord[],
  presentedAt: number,
  sessionId?: string
): CoachingEventRecord {
  const exercise = preReps[0]?.exercise ?? postReps[0]?.exercise ?? 'squat';
  const preValid = preReps.filter(r => r.trackingTier !== 'NOT_ASSESSED');
  const postValid = postReps.filter(r => r.trackingTier !== 'NOT_ASSESSED');

  const preValues = preValid
    .map(r => extractFeatureValue(r, cue.targetFeature))
    .filter((v): v is number => v !== null);
  const postValues = postValid
    .map(r => extractFeatureValue(r, cue.targetFeature))
    .filter((v): v is number => v !== null);

  const preConf = Math.round(avg(preValid.map(r => r.confidenceScore)) ?? 0);
  const postConf = Math.round(avg(postValid.map(r => r.confidenceScore)) ?? 0);
  const preAvg = avg(preValues);
  const postAvg = avg(postValues);

  let outcome: CoachingOutcome;
  let summary: string;

  if (preValues.length < 1 || postValues.length < 2) {
    outcome = 'insufficient_evidence';
    summary = `Insufficient confident reps after "${cue.shortCue}" to evaluate a change.`;
  } else if (Math.abs(postConf - preConf) > 22 || postConf < 50 || preConf < 50) {
    outcome = 'tracking_changed';
    summary = `Tracking confidence shifted (${preConf}% → ${postConf}%), so pre/post observations are not fairly comparable.`;
  } else if (preAvg === null || postAvg === null) {
    outcome = 'insufficient_evidence';
    summary = `Target feature "${cue.targetFeature}" was not consistently observable across reps.`;
  } else {
    const delta = postAvg - preAvg;
    const minMeaningfulDelta =
      cue.targetFeature === 'descent_control' || cue.targetFeature === 'tempo'
        ? 140
        : cue.targetFeature === 'symmetry'
        ? 3.0
        : cue.targetFeature === 'stability' || cue.targetFeature === 'alignment'
        ? 5.0
        : 4.5;

    if (Math.abs(delta) < minMeaningfulDelta) {
      outcome = 'no_meaningful_change';
      summary = `No meaningful change observed after "${cue.shortCue}" (${round1(preAvg)} → ${round1(postAvg)}).`;
    } else {
      const movedDesiredWay =
        cue.direction === 'increase'
          ? delta > 0
          : cue.direction === 'decrease'
          ? delta < 0
          : delta > 0; // stabilize favors higher stability score
      if (movedDesiredWay) {
        outcome = 'improved';
        summary = `Your ${cue.targetFeature.replace(/_/g, ' ')} shifted favorably after this cue (${round1(preAvg)} → ${round1(postAvg)}).`;
      } else {
        outcome = 'unexpected_direction';
        summary = `Your ${cue.targetFeature.replace(/_/g, ' ')} shifted in the opposite direction after this cue (${round1(preAvg)} → ${round1(postAvg)}).`;
      }
    }
  }

  return {
    id: `cue_${cue.id}_${presentedAt}`,
    sessionId,
    exercise,
    cueId: cue.id,
    cueLabel: cue.shortCue,
    targetFeature: cue.targetFeature,
    presentedAt,
    preRepNumbers: preValid.map(r => r.repNumber),
    postRepNumbers: postValid.map(r => r.repNumber),
    preMetricValue: preAvg !== null ? round1(preAvg) : null,
    postMetricValue: postAvg !== null ? round1(postAvg) : null,
    preConfidenceAvg: preConf,
    postConfidenceAvg: postConf,
    outcome,
    summary,
  };
}

/**
 * Lightweight personalized cue preference scoring from historical coaching events.
 * Prioritizes cues that were repeatedly followed by favorable changes under comparable tracking.
 */
export function computeCuePreferenceScores(events: CoachingEventRecord[]): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const ev of events) {
    if (ev.outcome === 'insufficient_evidence' || ev.outcome === 'tracking_changed') continue;
    const prev = scores[ev.cueId] ?? 0;
    if (ev.outcome === 'improved') scores[ev.cueId] = prev + 1.5;
    else if (ev.outcome === 'no_meaningful_change') scores[ev.cueId] = prev - 0.25;
    else if (ev.outcome === 'unexpected_direction') scores[ev.cueId] = prev - 0.75;
  }
  return scores;
}

/**
 * Picks the single most relevant coaching cue after repeated observed deviations
 * inside adequate confidence reps. Avoids spamming every frame.
 */
export function selectSessionCue(
  exercise: RepForensicRecord['exercise'],
  recentReps: RepForensicRecord[],
  cuePreferences: Record<string, number>
): ExerciseCueDefinition | null {
  const assessed = recentReps.slice(-4).filter(r => r.trackingTier !== 'NOT_ASSESSED' && r.confidenceScore >= 55);
  if (assessed.length < 2) return null;

  const counts = new Map<string, number>();
  for (const r of assessed) {
    for (const code of r.errors) {
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
  }

  const def = getExerciseDefinition(exercise);
  const candidates = def.cues
    .filter(c => (counts.get(c.errorCode) ?? 0) >= 2)
    .sort((a, b) => {
      const freqDiff = (counts.get(b.errorCode) ?? 0) - (counts.get(a.errorCode) ?? 0);
      if (freqDiff !== 0) return freqDiff;
      return (cuePreferences[b.id] ?? 0) - (cuePreferences[a.id] ?? 0);
    });

  return candidates[0] ?? null;
}
