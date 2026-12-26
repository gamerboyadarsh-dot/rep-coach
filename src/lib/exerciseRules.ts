// Backward-compatible adapter around the new modular MovementEngine in src/lib/movement/.
import { MovementEngine } from './movement/engine';
import type {
  EngineFrameOutput,
  ExerciseType,
  HoldBreakdown,
  PoseLandmarkData,
  RepForensicRecord,
} from './movement/types';

export type { ExerciseType } from './movement/types';
export { LANDMARKS } from './movement/types';
export type Landmark = PoseLandmarkData;

export type RepState = 'standing' | 'descending' | 'bottom' | 'ascending' | 'out' | 'in' | 'planking' | 'resting';
export type PushupState = 'up' | 'descending' | 'bottom' | 'ascending';

export interface RepResult {
  repNumber: number;
  exercise: ExerciseType;
  goodForm: boolean;
  errors: string[];
  bottomAngle?: number;
  streak: number;
  power?: number;
  durationMs?: number;
  forensic?: RepForensicRecord;
}

class ExerciseLogicAdapter {
  private engine = new MovementEngine('squat');
  private activeExercise: ExerciseType = 'squat';

  reset(exercise?: ExerciseType) {
    if (exercise) this.activeExercise = exercise;
    this.engine.reset(this.activeExercise);
  }

  getEngine(): MovementEngine {
    return this.engine;
  }

  processFrame(
    exercise: ExerciseType,
    landmarks: Landmark[] | null,
    timestampMs: number,
    videoWidth = 1280,
    videoHeight = 720,
    unscoredMode = false
  ): EngineFrameOutput {
    if (this.activeExercise !== exercise) {
      this.activeExercise = exercise;
      this.engine.reset(exercise);
    }
    return this.engine.processFrame(landmarks, {
      timestampMs,
      videoWidth,
      videoHeight,
      unscoredMode,
    });
  }

  getResults(): RepResult[] {
    return this.engine.getRepRecords().map(r => ({
      repNumber: r.repNumber,
      exercise: r.exercise,
      goodForm: r.goodForm,
      errors: r.errors,
      bottomAngle: r.bottomAngleDeg,
      streak: r.streak,
      power: r.power,
      durationMs: r.durationMs,
      forensic: r,
    }));
  }

  getRepCount(): number {
    return this.engine.getRepCount();
  }

  getHoldSeconds(): number {
    return this.engine.getHoldSeconds();
  }

  getHoldBreakdown(): HoldBreakdown {
    return this.engine.getHoldBreakdown();
  }

  getCurrentErrors(): string[] {
    return this.engine.getCurrentErrors();
  }

  getFormScore(): number {
    return this.engine.getFormScore();
  }

  getCurrentStreak(): number {
    return this.engine.getCurrentStreak();
  }
}

export const exerciseLogic = new ExerciseLogicAdapter();
