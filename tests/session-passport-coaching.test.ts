import { describe, it, expect } from 'vitest';
import { WorkoutSessionController } from '../src/lib/movement/sessionController';
import { buildMovementBaseline, compareSessionToBaseline, shouldRecommendRecalibration } from '../src/lib/movement/passport';
import { evaluateCoachingResponse, computeCuePreferenceScores } from '../src/lib/movement/coaching';
import { computeExerciseConsistencyIndex, compareWorkoutSessions, generateExportableMovementReport } from '../src/lib/movement/analytics';
import { getExerciseDefinition } from '../src/lib/movement/exercises';
import type { RepForensicRecord } from '../src/lib/movement/types';

function makeRep(num: number, overrides?: Partial<RepForensicRecord>): RepForensicRecord {
  return {
    id: `rep_${num}`,
    repNumber: num,
    exercise: 'squat',
    startedAtMs: num * 3000,
    completedAtMs: num * 3000 + 2200,
    durationMs: 2200,
    descentDurationMs: 1100,
    ascentDurationMs: 900,
    phases: [],
    romDeg: 68,
    bottomAngleDeg: 78,
    topAngleDeg: 10,
    symmetryDiffDeg: 4,
    stabilityScore: 88,
    confidenceScore: 85,
    trackingTier: 'GOOD_TRACKING',
    status: 'optimal',
    goodForm: true,
    errors: [],
    observations: [],
    streak: num,
    whyAssessed: 'Test rep',
    ...overrides,
  };
}

describe('WorkoutSessionController', () => {
  it('computes identical active duration across manual and auto-goal completion and separates pause time', () => {
    const manual = new WorkoutSessionController();
    manual.prepare('squat', 10);
    manual.start(1000);
    manual.pause(6000);   // 5s active
    manual.resume(11000); // 5s paused
    manual.complete('manual', 16000); // +5s active = 10s total active

    const auto = new WorkoutSessionController();
    auto.prepare('squat', 10);
    auto.start(1000);
    auto.pause(6000);
    auto.resume(11000);
    auto.markGoalReached(16000);
    auto.complete('goal_reached', 17000);

    expect(manual.getActiveDurationMs()).toBe(10000);
    expect(manual.getPauseDurationMs()).toBe(5000);
    expect(auto.getActiveDurationMs()).toBe(10000);
    expect(auto.getPauseDurationMs()).toBe(5000);
  });

  it('prevents duplicate completion updates once finalized', () => {
    const ctrl = new WorkoutSessionController();
    ctrl.prepare('pushup', null);
    ctrl.start(1000);
    ctrl.complete('manual', 5000);
    const first = ctrl.getSnapshot();
    ctrl.complete('manual', 99999);
    const second = ctrl.getSnapshot();
    expect(second.endedAt).toBe(first.endedAt);
    expect(second.activeDurationMs).toBe(first.activeDurationMs);
  });
});

describe('Movement Passport & Coaching Loop', () => {
  it('builds baseline and flags recalibration when camera view changes', () => {
    const reps = [makeRep(1, { romDeg: 65 }), makeRep(2, { romDeg: 70 }), makeRep(3, { romDeg: 69 })];
    const baseline = buildMovementBaseline('squat', reps, 'angled', 16 / 9, null, 100000);
    expect(baseline).not.toBeNull();
    expect(baseline!.sampleCount).toBe(3);
    expect(baseline!.avgRomDeg).toBeCloseTo(68, 0);

    const recal = shouldRecommendRecalibration(baseline, 'side', 16 / 9);
    expect(recal.recommended).toBe(true);

    const comp = compareSessionToBaseline(baseline, reps, 'side');
    expect(comp?.comparable).toBe(false);
  });

  it('classifies coaching cue response as improved, tracking_changed, or insufficient_evidence', () => {
    const cue = getExerciseDefinition('squat').cues.find(c => c.id === 'squat_descent_tempo')!;
    const pre = [makeRep(1, { descentDurationMs: 420 }), makeRep(2, { descentDurationMs: 460 })];
    const postImproved = [makeRep(3, { descentDurationMs: 1100 }), makeRep(4, { descentDurationMs: 1200 })];
    const ev1 = evaluateCoachingResponse(cue, pre, postImproved, Date.now());
    expect(ev1.outcome).toBe('improved');

    const postLowConf = [makeRep(3, { descentDurationMs: 1100, confidenceScore: 42 }), makeRep(4, { descentDurationMs: 1200, confidenceScore: 40 })];
    const ev2 = evaluateCoachingResponse(cue, pre, postLowConf, Date.now());
    expect(ev2.outcome).toBe('tracking_changed');

    const ev3 = evaluateCoachingResponse(cue, pre, [makeRep(3)], Date.now());
    expect(ev3.outcome).toBe('insufficient_evidence');

    const prefs = computeCuePreferenceScores([ev1, ev2, ev3]);
    expect(prefs[cue.id]).toBeGreaterThan(0);
  });
});

describe('Analytics & Consistency Index', () => {
  it('returns null consistency with fewer than 3 confident reps and high score for repeatable reps', () => {
    expect(computeExerciseConsistencyIndex([makeRep(1), makeRep(2)])).toBeNull();
    const steady = computeExerciseConsistencyIndex([
      makeRep(1, { romDeg: 70, durationMs: 2200, stabilityScore: 90 }),
      makeRep(2, { romDeg: 71, durationMs: 2220, stabilityScore: 89 }),
      makeRep(3, { romDeg: 69, durationMs: 2180, stabilityScore: 91 }),
    ]);
    expect(steady).not.toBeNull();
    expect(steady!).toBeGreaterThan(90);
  });

  it('refuses direct comparison across different exercises and exports factual Markdown report', () => {
    const c1 = new WorkoutSessionController();
    c1.prepare('squat', 10); c1.start(1000); c1.complete('manual', 20000);
    const s1 = c1.buildRecord({ repRecords: [makeRep(1)], coachingEvents: [] });

    const c2 = new WorkoutSessionController();
    c2.prepare('pushup', 10); c2.start(1000); c2.complete('manual', 20000);
    const s2 = c2.buildRecord({ repRecords: [makeRep(1, { exercise: 'pushup' })], coachingEvents: [] });

    const diff = compareWorkoutSessions(s1, s2);
    expect(diff.comparable).toBe(false);

    const md = generateExportableMovementReport({
      username: 'TestAthlete',
      sessions: [s1],
      baselines: [],
      coachingEvents: [],
      selectedSession: s1,
    });
    expect(md).toContain('RepCoach — Personal Movement Intelligence Report');
    expect(md).toContain('not a medical diagnostic device');
  });
});
