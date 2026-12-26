export type ExerciseType =
  | 'squat'
  | 'pushup'
  | 'lunge'
  | 'bicep_curl'
  | 'shoulder_press'
  | 'jumping_jack'
  | 'plank';

export type TrackingMode = 'reps' | 'hold';

export type TrackingQualityTier = 'GOOD_TRACKING' | 'LIMITED_TRACKING' | 'NOT_ASSESSED';

export type AssessmentStatus = 'optimal' | 'deviation_observed' | 'uncertain' | 'not_assessed';

export type CameraViewType = 'front' | 'angled' | 'side';

export type RepPhase =
  | 'setup'
  | 'descent'
  | 'bottom'
  | 'ascent'
  | 'completion'
  | 'concentric'
  | 'peak'
  | 'eccentric'
  | 'open'
  | 'close'
  | 'planking'
  | 'resting'
  | 'uncertain';

export interface PoseLandmarkData {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
  presence?: number;
}

export interface FrameContext {
  timestampMs: number;
  videoWidth: number;
  videoHeight: number;
  cameraView?: CameraViewType;
  unscoredMode?: boolean;
}

export interface LandmarkConfidenceReport {
  tier: TrackingQualityTier;
  score: number; // 0..100
  visibilityAvg: number; // 0..100
  presenceAvg: number; // 0..100
  stabilityScore: number; // 0..100
  missingLandmarks: number[];
  outOfFrame: boolean;
  unstableJump: boolean;
  guidance: string[];
  readyToScore: boolean;
  bodyCoveragePct: number;
  cameraViewEstimate: CameraViewType;
}

export interface PhaseSegment {
  phase: RepPhase;
  startMs: number;
  endMs: number;
  durationMs: number;
  peakAngleDeg?: number;
}

export interface MovementObservation {
  code: string;
  label: string;
  severity: 'info' | 'warning' | 'deviation';
  phase: RepPhase;
  measuredValue?: number;
  expectedRange?: string;
  confidence: number; // 0..100
  explanation: string;
}

export interface RepForensicRecord {
  id: string;
  repNumber: number;
  exercise: ExerciseType;
  startedAtMs: number;
  completedAtMs: number;
  durationMs: number;
  descentDurationMs?: number;
  bottomHoldMs?: number;
  ascentDurationMs?: number;
  phases: PhaseSegment[];
  romDeg?: number;
  bottomAngleDeg?: number;
  topAngleDeg?: number;
  symmetryDiffDeg?: number;
  tempoRatio?: number; // descent / ascent
  stabilityScore: number; // 0..100
  confidenceScore: number; // 0..100
  trackingTier: TrackingQualityTier;
  status: AssessmentStatus;
  goodForm: boolean;
  errors: string[];
  observations: MovementObservation[];
  streak: number;
  power?: number;
  whyAssessed: string;
  coachingCueId?: string;
  baselineDeltaRomDeg?: number;
  baselineDeltaTempoMs?: number;
}

export interface HoldBreakdown {
  totalHoldMs: number;
  acceptableAlignmentMs: number;
  deviationMs: number;
  insufficientConfidenceMs: number;
  pauseCount: number;
  resetCount: number;
  averageHipAngleDeg: number;
  stabilityScore: number;
  observations: MovementObservation[];
}

export interface ExerciseCueDefinition {
  id: string;
  errorCode: string;
  targetFeature: 'depth' | 'descent_control' | 'symmetry' | 'alignment' | 'range_of_motion' | 'tempo' | 'stability';
  shortCue: string;
  detailedTip: string;
  direction: 'increase' | 'decrease' | 'stabilize';
}

export interface WarmupSuggestion {
  name: string;
  duration: string;
  purpose: string;
}

export interface ExerciseDefinition {
  id: ExerciseType;
  name: string;
  shortName: string;
  subtitle: string;
  description: string;
  trackingMode: TrackingMode;
  equipment: string;
  targetMuscles: string[];
  recommendedView: CameraViewType;
  viewInstructions: string;
  requiredLandmarks: number[];
  optionalLandmarks: number[];
  minGoodConfidence: number; // 0..1
  minLimitedConfidence: number; // 0..1
  met: number;
  previewImage: string;
  phases: RepPhase[];
  instructions: string[];
  cues: ExerciseCueDefinition[];
  warmups: WarmupSuggestion[];
  thresholds: Record<string, number>;
}

export interface MovementBaseline {
  exercise: ExerciseType;
  calibratedAt: number;
  updatedAt: number;
  sampleCount: number;
  cameraView: CameraViewType;
  aspectRatio: number;
  avgRomDeg?: number;
  stdRomDeg?: number;
  avgBottomAngleDeg?: number;
  avgDescentMs?: number;
  avgAscentMs?: number;
  avgTempoMs?: number;
  avgSymmetryDiffDeg?: number;
  avgStabilityScore: number;
  avgConfidenceScore: number;
  recalibrationRecommended: boolean;
  recalibrationReason?: string;
}

export type CoachingOutcome =
  | 'improved'
  | 'no_meaningful_change'
  | 'unexpected_direction'
  | 'insufficient_evidence'
  | 'tracking_changed';

export interface CoachingEventRecord {
  id: string;
  sessionId?: string;
  exercise: ExerciseType;
  cueId: string;
  cueLabel: string;
  targetFeature: ExerciseCueDefinition['targetFeature'];
  presentedAt: number;
  preRepNumbers: number[];
  postRepNumbers: number[];
  preMetricValue: number | null;
  postMetricValue: number | null;
  preConfidenceAvg: number;
  postConfidenceAvg: number;
  outcome: CoachingOutcome;
  persistedAcrossNextSession?: boolean;
  summary: string;
}

export type SessionLifecycleState =
  | 'idle'
  | 'preparing'
  | 'calibrating'
  | 'ready'
  | 'running'
  | 'paused'
  | 'recovering'
  | 'goal_reached'
  | 'completing'
  | 'completed'
  | 'error';

export interface WorkoutSessionRecord {
  id: string;
  schemaVersion: number;
  date: number; // alias of endedAt for backward compatibility
  startedAt: number;
  endedAt: number;
  activeDurationMs: number;
  pauseDurationMs: number;
  durationSeconds: number;
  exercise: ExerciseType;
  trackingMode: TrackingMode;
  unscoredMode?: boolean;
  goal: number | null;
  completionReason: 'manual' | 'goal_reached' | 'interrupted';
  reps: number;
  assessedReps: number;
  uncertainReps: number;
  goodReps: number;
  holdBreakdown?: HoldBreakdown;
  formScore: number;
  consistencyIndex: number | null;
  confidenceAvg: number;
  trackingTier: TrackingQualityTier;
  calories: number;
  cameraView?: CameraViewType;
  aspectRatio?: number;
  repRecords: RepForensicRecord[];
  coachingEvents: CoachingEventRecord[];
  notes?: string;
}

export interface WorkoutPlanItem {
  exercise: ExerciseType;
  target: number; // reps or seconds for plank
  sets: number;
  restSeconds: number;
}

export interface WorkoutPlan {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  updatedAt: number;
  items: WorkoutPlanItem[];
}

export interface EngineFrameOutput {
  phase: RepPhase;
  legacyState: string;
  trackingTier: TrackingQualityTier;
  confidence: LandmarkConfidenceReport;
  errors: string[];
  observations: MovementObservation[];
  repCount: number;
  holdSeconds: number;
  holdBreakdown?: HoldBreakdown;
  completedRep?: RepForensicRecord;
  primaryAngleDeg?: number;
  symmetryDiffDeg?: number;
  formScore: number;
  streak: number;
  activeCue?: ExerciseCueDefinition | null;
}

export const LANDMARKS = {
  NOSE: 0,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
} as const;

export const LANDMARK_NAMES: Record<number, string> = {
  0: 'head',
  11: 'left shoulder',
  12: 'right shoulder',
  13: 'left elbow',
  14: 'right elbow',
  15: 'left wrist',
  16: 'right wrist',
  23: 'left hip',
  24: 'right hip',
  25: 'left knee',
  26: 'right knee',
  27: 'left ankle',
  28: 'right ankle',
};
