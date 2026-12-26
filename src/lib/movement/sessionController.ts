import { getExerciseDefinition } from './exercises';
import type {
  CameraViewType,
  CoachingEventRecord,
  ExerciseType,
  HoldBreakdown,
  RepForensicRecord,
  SessionLifecycleState,
  TrackingQualityTier,
  WorkoutSessionRecord,
} from './types';
import { computeExerciseConsistencyIndex } from './analytics';

export const CURRENT_SESSION_SCHEMA_VERSION = 2;

export interface SessionSnapshot {
  sessionId: string;
  state: SessionLifecycleState;
  exercise: ExerciseType;
  goal: number | null;
  startedAt: number | null;
  endedAt: number | null;
  activeDurationMs: number;
  pauseDurationMs: number;
  unscoredMode: boolean;
  completionReason: 'manual' | 'goal_reached' | 'interrupted' | null;
}

/**
 * Single authoritative workout session lifecycle controller.
 * Ensures manual completion, automatic goal completion, pause/resume, and interruption
 * all compute identical activeDurationMs and pauseDurationMs and prevent duplicate submissions.
 */
export class WorkoutSessionController {
  private sessionId = '';
  private state: SessionLifecycleState = 'idle';
  private exercise: ExerciseType = 'squat';
  private goal: number | null = null;
  private startedAt: number | null = null;
  private endedAt: number | null = null;
  private activeSegmentStartedAt: number | null = null;
  private pauseStartedAt: number | null = null;
  private accumulatedActiveMs = 0;
  private accumulatedPauseMs = 0;
  private unscoredMode = false;
  private completionReason: 'manual' | 'goal_reached' | 'interrupted' | null = null;
  private finalized = false;

  prepare(exercise: ExerciseType, goal: number | null, unscoredMode = false): SessionSnapshot {
    this.sessionId = `ws_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    this.exercise = exercise;
    this.goal = goal;
    this.unscoredMode = unscoredMode;
    this.startedAt = null;
    this.endedAt = null;
    this.activeSegmentStartedAt = null;
    this.pauseStartedAt = null;
    this.accumulatedActiveMs = 0;
    this.accumulatedPauseMs = 0;
    this.completionReason = null;
    this.finalized = false;
    this.state = 'preparing';
    return this.getSnapshot();
  }

  enterCalibration(): SessionSnapshot {
    this.state = 'calibrating';
    return this.getSnapshot();
  }

  markReady(): SessionSnapshot {
    this.state = 'ready';
    return this.getSnapshot();
  }

  start(now = Date.now(), unscoredMode?: boolean): SessionSnapshot {
    if (unscoredMode !== undefined) this.unscoredMode = unscoredMode;
    if (this.state === 'running') return this.getSnapshot();
    this.startedAt = this.startedAt ?? now;
    this.activeSegmentStartedAt = now;
    this.pauseStartedAt = null;
    this.state = 'running';
    return this.getSnapshot(now);
  }

  pause(now = Date.now()): SessionSnapshot {
    if (this.state !== 'running') return this.getSnapshot(now);
    if (this.activeSegmentStartedAt !== null) {
      this.accumulatedActiveMs += Math.max(0, now - this.activeSegmentStartedAt);
      this.activeSegmentStartedAt = null;
    }
    this.pauseStartedAt = now;
    this.state = 'paused';
    return this.getSnapshot(now);
  }

  resume(now = Date.now()): SessionSnapshot {
    if (this.state !== 'paused' && this.state !== 'recovering') return this.getSnapshot(now);
    if (this.pauseStartedAt !== null) {
      this.accumulatedPauseMs += Math.max(0, now - this.pauseStartedAt);
      this.pauseStartedAt = null;
    }
    this.activeSegmentStartedAt = now;
    this.state = 'running';
    return this.getSnapshot(now);
  }

  markRecovering(): SessionSnapshot {
    if (this.state === 'running') {
      this.state = 'recovering';
    }
    return this.getSnapshot();
  }

  markError(): SessionSnapshot {
    this.state = 'error';
    return this.getSnapshot();
  }

  markGoalReached(now = Date.now()): SessionSnapshot {
    if (this.finalized) return this.getSnapshot(now);
    this.closeActiveClock(now);
    this.completionReason = 'goal_reached';
    this.state = 'goal_reached';
    return this.getSnapshot(now);
  }

  complete(reason: 'manual' | 'goal_reached' | 'interrupted', now = Date.now()): SessionSnapshot {
    if (this.finalized) return this.getSnapshot(now);
    this.closeActiveClock(now);
    this.completionReason = this.completionReason ?? reason;
    this.state = 'completed';
    this.finalized = true;
    return this.getSnapshot(now);
  }

  private closeActiveClock(now: number) {
    if (this.activeSegmentStartedAt !== null) {
      this.accumulatedActiveMs += Math.max(0, now - this.activeSegmentStartedAt);
      this.activeSegmentStartedAt = null;
    }
    if (this.pauseStartedAt !== null) {
      this.accumulatedPauseMs += Math.max(0, now - this.pauseStartedAt);
      this.pauseStartedAt = null;
    }
    if (this.startedAt === null) this.startedAt = now;
    this.endedAt = now;
  }

  getActiveDurationMs(now = Date.now()): number {
    if (this.activeSegmentStartedAt !== null) {
      return this.accumulatedActiveMs + Math.max(0, now - this.activeSegmentStartedAt);
    }
    return this.accumulatedActiveMs;
  }

  getPauseDurationMs(now = Date.now()): number {
    if (this.pauseStartedAt !== null) {
      return this.accumulatedPauseMs + Math.max(0, now - this.pauseStartedAt);
    }
    return this.accumulatedPauseMs;
  }

  getState(): SessionLifecycleState {
    return this.state;
  }

  isFinalized(): boolean {
    return this.finalized;
  }

  getSnapshot(now = Date.now()): SessionSnapshot {
    return {
      sessionId: this.sessionId,
      state: this.state,
      exercise: this.exercise,
      goal: this.goal,
      startedAt: this.startedAt,
      endedAt: this.endedAt,
      activeDurationMs: Math.round(this.getActiveDurationMs(now)),
      pauseDurationMs: Math.round(this.getPauseDurationMs(now)),
      unscoredMode: this.unscoredMode,
      completionReason: this.completionReason,
    };
  }

  buildRecord(params: {
    repRecords: RepForensicRecord[];
    holdBreakdown?: HoldBreakdown;
    coachingEvents: CoachingEventRecord[];
    weightKg?: number;
    cameraView?: CameraViewType;
    aspectRatio?: number;
    notes?: string;
    now?: number;
  }): WorkoutSessionRecord {
    const snap = this.getSnapshot(params.now);
    const def = getExerciseDefinition(snap.exercise);
    const durationSeconds = Math.max(0, Math.round(snap.activeDurationMs / 1000));
    const weightKg = params.weightKg && params.weightKg > 0 ? params.weightKg : 70;

    const isHold = def.trackingMode === 'hold';
    const reps = isHold
      ? Math.floor((params.holdBreakdown?.totalHoldMs ?? 0) / 1000)
      : params.repRecords.length;

    const assessedReps = params.repRecords.filter(
      r => r.status === 'optimal' || r.status === 'deviation_observed'
    ).length;
    const uncertainReps = params.repRecords.filter(
      r => r.status === 'uncertain' || r.status === 'not_assessed'
    ).length;
    const goodReps = params.repRecords.filter(r => r.status === 'optimal').length;

    let formScore = 0;
    if (isHold && params.holdBreakdown) {
      const assessedMs = params.holdBreakdown.acceptableAlignmentMs + params.holdBreakdown.deviationMs;
      formScore = assessedMs > 0 ? Math.round((params.holdBreakdown.acceptableAlignmentMs / assessedMs) * 100) : 0;
    } else if (assessedReps > 0) {
      formScore = Math.round((goodReps / assessedReps) * 100);
    }

    const confAvg =
      params.repRecords.length > 0
        ? Math.round(params.repRecords.reduce((s, r) => s + r.confidenceScore, 0) / params.repRecords.length)
        : params.holdBreakdown
        ? params.holdBreakdown.stabilityScore
        : 0;

    const trackingTier: TrackingQualityTier =
      confAvg >= 60 ? 'GOOD_TRACKING' : confAvg >= 38 ? 'LIMITED_TRACKING' : 'NOT_ASSESSED';

    const calories =
      reps > 0 ? Math.max(1, Math.round(def.met * weightKg * (Math.max(1, durationSeconds) / 3600))) : 0;

    const consistencyIndex = isHold ? null : computeExerciseConsistencyIndex(params.repRecords);

    const startedAt = snap.startedAt ?? Date.now();
    const endedAt = snap.endedAt ?? Date.now();

    return {
      id: snap.sessionId || `ws_${endedAt}`,
      schemaVersion: CURRENT_SESSION_SCHEMA_VERSION,
      date: endedAt,
      startedAt,
      endedAt,
      activeDurationMs: snap.activeDurationMs,
      pauseDurationMs: snap.pauseDurationMs,
      durationSeconds,
      exercise: snap.exercise,
      trackingMode: def.trackingMode,
      unscoredMode: snap.unscoredMode,
      goal: snap.goal,
      completionReason: snap.completionReason ?? 'manual',
      reps,
      assessedReps,
      uncertainReps,
      goodReps,
      holdBreakdown: params.holdBreakdown,
      formScore,
      consistencyIndex,
      confidenceAvg: confAvg,
      trackingTier,
      calories,
      cameraView: params.cameraView,
      aspectRatio: params.aspectRatio,
      repRecords: params.repRecords,
      coachingEvents: params.coachingEvents,
      notes: params.notes,
    };
  }
}
