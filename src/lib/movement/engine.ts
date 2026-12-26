import {
  angleBetween,
  angleToVertical,
  distanceBetween,
  getLandmarkConfidence,
  getPoint,
  timeAwareEma,
} from '../angles';
import { evaluateLandmarkConfidence } from './confidence';
import { getExerciseDefinition } from './exercises';
import {
  LANDMARKS,
  type AssessmentStatus,
  type EngineFrameOutput,
  type ExerciseCueDefinition,
  type ExerciseType,
  type FrameContext,
  type HoldBreakdown,
  type MovementBaseline,
  type MovementObservation,
  type PhaseSegment,
  type PoseLandmarkData,
  type RepForensicRecord,
  type RepPhase,
} from './types';

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Deterministic, timestamp-driven movement analysis engine.
 * - Uses aspect-ratio-corrected joint angles and time-aware EMA smoothing.
 * - Separates isometric hold duration (plank) strictly from repetition counts.
 * - Produces structured RepForensicRecord entries with phase timestamps, confidence, and evidence.
 * - Never classifies low-confidence tracking as bad form.
 */
export class MovementEngine {
  private exercise: ExerciseType = 'squat';
  private baseline: MovementBaseline | null = null;
  private preferredCueIds: Record<string, number> = {};

  private repCount = 0;
  private currentStreak = 0;
  private phase: RepPhase = 'setup';
  private repRecords: RepForensicRecord[] = [];
  private activeObservations: MovementObservation[] = [];
  private activeErrors: string[] = [];

  // Timing & smoothing
  private prevTimestampMs: number | null = null;
  private prevLandmarks: PoseLandmarkData[] | null = null;
  private smoothedPrimary: number | null = null;
  private smoothedLeft: number | null = null;
  private smoothedRight: number | null = null;
  private smoothedAux: number | null = null;

  // Per-rep tracking state
  private repStartedAtMs = 0;
  private phaseStartedAtMs = 0;
  private repPhaseSegments: PhaseSegment[] = [];
  private repStartAngle = 0;
  private repExtremeAngle = 0;
  private repLeftExtreme: number | null = null;
  private repRightExtreme: number | null = null;
  private repConfidences: number[] = [];
  private repStabilities: number[] = [];
  private repObservations: MovementObservation[] = [];
  private repErrorsSet = new Set<string>();
  private repSawLimited = false;
  private repSawNotAssessed = false;
  private repActiveCueId: string | undefined = undefined;
  private lastCycleResetMs = 0;

  // Jumping jack open tracking
  private jackPeakArmDeg = 0;
  private jackPeakLegRatio = 0;

  // Plank isometric hold tracking (strictly separate from repCount)
  private plankTotalHoldMs = 0;
  private plankAcceptableMs = 0;
  private plankDeviationMs = 0;
  private plankInsufficientMs = 0;
  private plankPauseCount = 0;
  private plankResetCount = 0;
  private plankWasHolding = false;
  private plankAngleSamples: number[] = [];
  private plankObservations: MovementObservation[] = [];
  private plankSawErrorCodes = new Set<string>();
  private plankStabilitySamples: number[] = [];

  constructor(exercise: ExerciseType = 'squat') {
    this.reset(exercise);
  }

  reset(exercise: ExerciseType = this.exercise, baseline: MovementBaseline | null = null) {
    this.exercise = exercise;
    this.baseline = baseline;

    const def = getExerciseDefinition(exercise);
    this.repCount = 0;
    this.currentStreak = 0;
    this.phase = def.trackingMode === 'hold' ? 'resting' : 'setup';
    this.repRecords = [];
    this.activeObservations = [];
    this.activeErrors = [];

    this.prevTimestampMs = null;
    this.prevLandmarks = null;
    this.smoothedPrimary = null;
    this.smoothedLeft = null;
    this.smoothedRight = null;
    this.smoothedAux = null;

    this.resetRepAccumulator(0, 0);

    this.jackPeakArmDeg = 0;
    this.jackPeakLegRatio = 0;

    this.plankTotalHoldMs = 0;
    this.plankAcceptableMs = 0;
    this.plankDeviationMs = 0;
    this.plankInsufficientMs = 0;
    this.plankPauseCount = 0;
    this.plankResetCount = 0;
    this.plankWasHolding = false;
    this.plankAngleSamples = [];
    this.plankObservations = [];
    this.plankSawErrorCodes.clear();
    this.plankStabilitySamples = [];
  }

  setBaseline(baseline: MovementBaseline | null) {
    this.baseline = baseline;
  }

  setPreferredCueScores(scores: Record<string, number>) {
    this.preferredCueIds = { ...scores };
  }

  setActiveCue(cueId: string | undefined) {
    this.repActiveCueId = cueId;
  }

  getExercise(): ExerciseType {
    return this.exercise;
  }

  getRepCount(): number {
    return this.repCount;
  }

  getRepRecords(): RepForensicRecord[] {
    return [...this.repRecords];
  }

  getCurrentErrors(): string[] {
    return [...this.activeErrors];
  }

  getCurrentStreak(): number {
    return this.currentStreak;
  }

  getHoldBreakdown(): HoldBreakdown {
    const avgHipAngleDeg =
      this.plankAngleSamples.length > 0
        ? round1(this.plankAngleSamples.reduce((a, b) => a + b, 0) / this.plankAngleSamples.length)
        : 0;
    const stabilityScore =
      this.plankStabilitySamples.length > 0
        ? Math.round(this.plankStabilitySamples.reduce((a, b) => a + b, 0) / this.plankStabilitySamples.length)
        : 100;
    return {
      totalHoldMs: Math.round(this.plankTotalHoldMs),
      acceptableAlignmentMs: Math.round(this.plankAcceptableMs),
      deviationMs: Math.round(this.plankDeviationMs),
      insufficientConfidenceMs: Math.round(this.plankInsufficientMs),
      pauseCount: this.plankPauseCount,
      resetCount: this.plankResetCount,
      averageHipAngleDeg: avgHipAngleDeg,
      stabilityScore,
      observations: [...this.plankObservations],
    };
  }

  getHoldSeconds(): number {
    return Math.floor(this.plankTotalHoldMs / 1000);
  }

  getFormScore(): number {
    const def = getExerciseDefinition(this.exercise);
    if (def.trackingMode === 'hold') {
      const assessedMs = this.plankAcceptableMs + this.plankDeviationMs;
      if (assessedMs === 0) return 100;
      return Math.round((this.plankAcceptableMs / assessedMs) * 100);
    }

    const assessed = this.repRecords.filter(r => r.status === 'optimal' || r.status === 'deviation_observed');
    if (assessed.length === 0) return 100;
    const good = assessed.filter(r => r.status === 'optimal').length;
    return Math.round((good / assessed.length) * 100);
  }

  private resetRepAccumulator(timestampMs: number, startAngle: number) {
    this.repStartedAtMs = timestampMs;
    this.phaseStartedAtMs = timestampMs;
    this.repPhaseSegments = [];
    this.repStartAngle = startAngle;
    this.repExtremeAngle = startAngle;
    this.repLeftExtreme = null;
    this.repRightExtreme = null;
    this.repConfidences = [];
    this.repStabilities = [];
    this.repObservations = [];
    this.repErrorsSet = new Set<string>();
    this.repSawLimited = false;
    this.repSawNotAssessed = false;
  }

  private transitionPhase(nextPhase: RepPhase, timestampMs: number, peakAngleDeg?: number) {
    if (this.phase === nextPhase) return;
    if (this.phaseStartedAtMs > 0 && timestampMs >= this.phaseStartedAtMs) {
      this.repPhaseSegments.push({
        phase: this.phase,
        startMs: Math.round(this.phaseStartedAtMs),
        endMs: Math.round(timestampMs),
        durationMs: Math.round(timestampMs - this.phaseStartedAtMs),
        peakAngleDeg: peakAngleDeg !== undefined ? round1(peakAngleDeg) : undefined,
      });
    }
    this.phase = nextPhase;
    this.phaseStartedAtMs = timestampMs;
  }

  private recordObservation(obs: MovementObservation) {
    if (!this.repErrorsSet.has(obs.code)) {
      this.repErrorsSet.add(obs.code);
      this.repObservations.push(obs);
    }
  }

  private selectTopCue(errorCodes: string[]): ExerciseCueDefinition | null {
    if (errorCodes.length === 0) return null;
    const def = getExerciseDefinition(this.exercise);
    const matching = def.cues.filter(c => errorCodes.includes(c.errorCode));
    if (matching.length === 0) return null;
    matching.sort((a, b) => (this.preferredCueIds[b.id] ?? 0) - (this.preferredCueIds[a.id] ?? 0));
    return matching[0];
  }

  private finalizeRep(timestampMs: number, endAngle: number): RepForensicRecord {
    this.transitionPhase('completion', timestampMs, endAngle);

    const def = getExerciseDefinition(this.exercise);
    const durationMs = Math.max(100, Math.round(timestampMs - this.repStartedAtMs));
    const confidenceScore =
      this.repConfidences.length > 0
        ? Math.round(this.repConfidences.reduce((a, b) => a + b, 0) / this.repConfidences.length)
        : 0;
    const stabilityScore =
      this.repStabilities.length > 0
        ? Math.round(this.repStabilities.reduce((a, b) => a + b, 0) / this.repStabilities.length)
        : 0;

    const descentSeg = this.repPhaseSegments.find(s => s.phase === 'descent' || s.phase === 'concentric' || s.phase === 'open');
    const bottomSeg = this.repPhaseSegments.find(s => s.phase === 'bottom' || s.phase === 'peak');
    const ascentSeg = this.repPhaseSegments.find(s => s.phase === 'ascent' || s.phase === 'eccentric' || s.phase === 'close');

    const descentDurationMs = descentSeg?.durationMs;
    const bottomHoldMs = bottomSeg?.durationMs;
    const ascentDurationMs = ascentSeg?.durationMs;
    const tempoRatio =
      descentDurationMs && ascentDurationMs && ascentDurationMs > 0
        ? round1(descentDurationMs / ascentDurationMs)
        : undefined;

    const romDeg = round1(Math.abs(this.repExtremeAngle - this.repStartAngle));
    const symmetryDiffDeg =
      this.repLeftExtreme !== null && this.repRightExtreme !== null
        ? round1(Math.abs(this.repLeftExtreme - this.repRightExtreme))
        : undefined;

    // Tempo & symmetry checks at completion
    const minDescent = def.thresholds.minDescentMs ?? def.thresholds.minEccentricMs ?? 0;
    if (
      !this.repSawNotAssessed &&
      confidenceScore >= 55 &&
      minDescent > 0 &&
      descentDurationMs !== undefined &&
      descentDurationMs < minDescent &&
      descentDurationMs > 0
    ) {
      const code = this.exercise === 'bicep_curl' ? 'fast_lowering' : 'fast_descent';
      const measuredMs = this.exercise === 'bicep_curl' ? (ascentDurationMs ?? descentDurationMs) : descentDurationMs;
      if (measuredMs < minDescent) {
        this.recordObservation({
          code,
          label: 'Fast lowering phase',
          severity: 'warning',
          phase: this.exercise === 'bicep_curl' ? 'eccentric' : 'descent',
          measuredValue: measuredMs,
          expectedRange: `>= ${minDescent}ms`,
          confidence: confidenceScore,
          explanation: `Lowering phase completed in ${measuredMs}ms; a steadier pace improves consistency.`,
        });
      }
    }

    const symThreshold = def.thresholds.symmetryWarnDeg;
    if (
      !this.repSawNotAssessed &&
      confidenceScore >= 60 &&
      symThreshold &&
      symmetryDiffDeg !== undefined &&
      symmetryDiffDeg > symThreshold
    ) {
      const symCode =
        this.exercise === 'bicep_curl'
          ? 'asymmetric_curl'
          : this.exercise === 'shoulder_press'
          ? 'asymmetric_press'
          : 'asymmetric_depth';
      this.recordObservation({
        code: symCode,
        label: 'Left–right difference observed',
        severity: 'info',
        phase: 'bottom',
        measuredValue: symmetryDiffDeg,
        expectedRange: `<= ${symThreshold}°`,
        confidence: confidenceScore,
        explanation: `Left and right peak angles differed by ${symmetryDiffDeg}°. Small natural differences are normal.`,
      });
    }

    const trackingTier =
      this.repSawNotAssessed || confidenceScore < Math.round(def.minLimitedConfidence * 100)
        ? 'NOT_ASSESSED'
        : this.repSawLimited || confidenceScore < Math.round(def.minGoodConfidence * 100)
        ? 'LIMITED_TRACKING'
        : 'GOOD_TRACKING';

    const errors = trackingTier === 'NOT_ASSESSED' ? [] : Array.from(this.repErrorsSet);

    // Crucial confidence-aware rule: low confidence is NEVER classified as bad form.
    let status: AssessmentStatus;
    if (trackingTier === 'NOT_ASSESSED') {
      status = 'not_assessed';
    } else if (trackingTier === 'LIMITED_TRACKING' && errors.length === 0) {
      status = 'uncertain';
    } else if (errors.some(e => this.repObservations.find(o => o.code === e)?.severity !== 'info')) {
      status = 'deviation_observed';
    } else {
      status = 'optimal';
    }

    const goodForm = status === 'optimal';
    this.repCount += 1;
    if (status === 'optimal') {
      this.currentStreak += 1;
    } else if (status === 'deviation_observed') {
      this.currentStreak = 0;
    }

    const power =
      ascentDurationMs && ascentDurationMs > 0 && status === 'optimal'
        ? Math.min(300, Math.round((1000 / ascentDurationMs) * 100))
        : 0;

    const baselineDeltaRomDeg =
      this.baseline?.avgRomDeg !== undefined ? round1(romDeg - this.baseline.avgRomDeg) : undefined;
    const baselineDeltaTempoMs =
      this.baseline?.avgTempoMs !== undefined ? Math.round(durationMs - this.baseline.avgTempoMs) : undefined;

    const whyAssessed =
      status === 'not_assessed'
        ? `Insufficient tracking confidence (${confidenceScore}%). Rep counted without penalizing form.`
        : status === 'uncertain'
        ? `Limited tracking confidence (${confidenceScore}%). No strong deviation observed, kept as uncertain.`
        : status === 'deviation_observed'
        ? `Assessed with ${confidenceScore}% confidence. Observed: ${this.repObservations.map(o => o.label).join('; ')}.`
        : `Assessed with ${confidenceScore}% confidence. All measured features fell within configured thresholds.`;

    const record: RepForensicRecord = {
      id: `rep_${this.exercise}_${this.repCount}_${Math.round(timestampMs)}`,
      repNumber: this.repCount,
      exercise: this.exercise,
      startedAtMs: Math.round(this.repStartedAtMs),
      completedAtMs: Math.round(timestampMs),
      durationMs,
      descentDurationMs,
      bottomHoldMs,
      ascentDurationMs,
      phases: [...this.repPhaseSegments],
      romDeg,
      bottomAngleDeg: round1(this.repExtremeAngle),
      topAngleDeg: round1(this.repStartAngle),
      symmetryDiffDeg,
      tempoRatio,
      stabilityScore,
      confidenceScore,
      trackingTier,
      status,
      goodForm,
      errors,
      observations: [...this.repObservations],
      streak: this.currentStreak,
      power,
      whyAssessed,
      coachingCueId: this.repActiveCueId,
      baselineDeltaRomDeg,
      baselineDeltaTempoMs,
    };

    this.repRecords.push(record);
    this.activeObservations = [...this.repObservations];
    this.activeErrors = [...errors];
    this.phase = def.trackingMode === 'hold' ? 'resting' : 'setup';
    this.resetRepAccumulator(timestampMs, endAngle);
    this.lastCycleResetMs = timestampMs;

    return record;
  }

  private getLegacyState(): string {
    if (this.exercise === 'pushup') {
      if (this.phase === 'setup' || this.phase === 'completion') return 'up';
      if (this.phase === 'descent') return 'descending';
      if (this.phase === 'bottom') return 'bottom';
      if (this.phase === 'ascent') return 'ascending';
      return 'up';
    }
    if (this.exercise === 'jumping_jack') {
      if (this.phase === 'open') return 'out';
      return 'in';
    }
    if (this.exercise === 'plank') {
      return this.phase === 'planking' ? 'planking' : 'resting';
    }
    if (this.phase === 'setup' || this.phase === 'completion') return 'standing';
    if (this.phase === 'descent' || this.phase === 'concentric') return 'descending';
    if (this.phase === 'bottom' || this.phase === 'peak') return 'bottom';
    if (this.phase === 'ascent' || this.phase === 'eccentric') return 'ascending';
    return 'standing';
  }

  processFrame(landmarks: PoseLandmarkData[] | null, context: FrameContext): EngineFrameOutput {
    const def = getExerciseDefinition(this.exercise);
    const width = context.videoWidth > 0 ? context.videoWidth : 1280;
    const height = context.videoHeight > 0 ? context.videoHeight : 720;
    const aspectRatio = width / height;
    const now = context.timestampMs;
    const deltaMs = this.prevTimestampMs !== null ? Math.max(1, Math.min(250, now - this.prevTimestampMs)) : 40;
    this.prevTimestampMs = now;

    const confidence = evaluateLandmarkConfidence(landmarks, def, aspectRatio, {
      prevLandmarks: this.prevLandmarks,
      deltaMs,
    });
    this.prevLandmarks = landmarks ? landmarks.map(l => ({ ...l })) : null;

    if (!landmarks || landmarks.length === 0) {
      if (def.trackingMode === 'hold' && this.plankWasHolding) {
        this.plankInsufficientMs += deltaMs;
      }
      return {
        phase: this.phase,
        legacyState: this.getLegacyState(),
        trackingTier: 'NOT_ASSESSED',
        confidence,
        errors: [],
        observations: [],
        repCount: this.repCount,
        holdSeconds: this.getHoldSeconds(),
        holdBreakdown: def.trackingMode === 'hold' ? this.getHoldBreakdown() : undefined,
        formScore: this.getFormScore(),
        streak: this.currentStreak,
        activeCue: null,
      };
    }

    if (def.trackingMode === 'hold') {
      return this.processPlank(landmarks, width, height, now, deltaMs, confidence);
    }

    // Track per-rep quality samples while inside a repetition
    if (this.phase !== 'setup' && this.phase !== 'completion') {
      this.repConfidences.push(confidence.score);
      this.repStabilities.push(confidence.stabilityScore);
      if (confidence.tier === 'LIMITED_TRACKING') this.repSawLimited = true;
      if (confidence.tier === 'NOT_ASSESSED') this.repSawNotAssessed = true;
    }

    // Avoid advancing rep state machine on unusable frames
    if (confidence.tier === 'NOT_ASSESSED' && !context.unscoredMode) {
      return {
        phase: this.phase,
        legacyState: this.getLegacyState(),
        trackingTier: 'NOT_ASSESSED',
        confidence,
        errors: [],
        observations: [],
        repCount: this.repCount,
        holdSeconds: 0,
        formScore: this.getFormScore(),
        streak: this.currentStreak,
        activeCue: null,
      };
    }

    let completedRep: RepForensicRecord | undefined;
    let primaryAngleDeg: number | undefined;
    let symmetryDiffDeg: number | undefined;

    switch (this.exercise) {
      case 'squat':
        ({ completedRep, primaryAngleDeg, symmetryDiffDeg } = this.processSquat(landmarks, width, height, now, deltaMs, confidence.score));
        break;
      case 'pushup':
        ({ completedRep, primaryAngleDeg, symmetryDiffDeg } = this.processPushup(landmarks, width, height, now, deltaMs, confidence.score));
        break;
      case 'lunge':
        ({ completedRep, primaryAngleDeg, symmetryDiffDeg } = this.processLunge(landmarks, width, height, now, deltaMs, confidence.score));
        break;
      case 'bicep_curl':
        ({ completedRep, primaryAngleDeg, symmetryDiffDeg } = this.processBicepCurl(landmarks, width, height, now, deltaMs, confidence.score));
        break;
      case 'shoulder_press':
        ({ completedRep, primaryAngleDeg, symmetryDiffDeg } = this.processShoulderPress(landmarks, width, height, now, deltaMs, confidence.score));
        break;
      case 'jumping_jack':
        ({ completedRep, primaryAngleDeg } = this.processJumpingJack(landmarks, width, height, now, deltaMs, confidence.score));
        break;
    }

    const errors = [...this.activeErrors];
    const activeCue = this.selectTopCue(errors);

    return {
      phase: this.phase,
      legacyState: this.getLegacyState(),
      trackingTier: confidence.tier,
      confidence,
      errors,
      observations: [...this.activeObservations],
      repCount: this.repCount,
      holdSeconds: 0,
      completedRep,
      primaryAngleDeg: primaryAngleDeg !== undefined ? round1(primaryAngleDeg) : undefined,
      symmetryDiffDeg: symmetryDiffDeg !== undefined ? round1(symmetryDiffDeg) : undefined,
      formScore: this.getFormScore(),
      streak: this.currentStreak,
      activeCue,
    };
  }

  private processSquat(
    landmarks: PoseLandmarkData[],
    width: number,
    height: number,
    now: number,
    deltaMs: number,
    confScore: number
  ) {
    const t = getExerciseDefinition('squat').thresholds;
    const lh = landmarks[LANDMARKS.LEFT_HIP];
    const rh = landmarks[LANDMARKS.RIGHT_HIP];
    const lk = landmarks[LANDMARKS.LEFT_KNEE];
    const rk = landmarks[LANDMARKS.RIGHT_KNEE];
    const la = landmarks[LANDMARKS.LEFT_ANKLE];
    const ra = landmarks[LANDMARKS.RIGHT_ANKLE];

    const leftOk = Math.min(getLandmarkConfidence(lh), getLandmarkConfidence(lk)) >= 0.35;
    const rightOk = Math.min(getLandmarkConfidence(rh), getLandmarkConfidence(rk)) >= 0.35;
    if (!leftOk && !rightOk) return { completedRep: undefined, primaryAngleDeg: undefined, symmetryDiffDeg: undefined };

    const leftDeg = leftOk ? angleToVertical(getPoint(lh, width, height), getPoint(lk, width, height)) : null;
    const rightDeg = rightOk ? angleToVertical(getPoint(rh, width, height), getPoint(rk, width, height)) : null;

    if (leftDeg !== null) this.smoothedLeft = timeAwareEma(this.smoothedLeft, leftDeg, deltaMs);
    if (rightDeg !== null) this.smoothedRight = timeAwareEma(this.smoothedRight, rightDeg, deltaMs);

    const rawAvg =
      leftDeg !== null && rightDeg !== null ? (leftDeg + rightDeg) / 2 : (leftDeg ?? rightDeg ?? 0);
    this.smoothedPrimary = timeAwareEma(this.smoothedPrimary, rawAvg, deltaMs);
    const angle = this.smoothedPrimary;
    const symDiff =
      this.smoothedLeft !== null && this.smoothedRight !== null
        ? Math.abs(this.smoothedLeft - this.smoothedRight)
        : undefined;

    // Continuous knee-valgus tracking during descent and bottom
    if (this.phase === 'descent' || this.phase === 'bottom') {
      if (this.smoothedLeft !== null && (this.repLeftExtreme === null || this.smoothedLeft > this.repLeftExtreme)) {
        this.repLeftExtreme = this.smoothedLeft;
      }
      if (this.smoothedRight !== null && (this.repRightExtreme === null || this.smoothedRight > this.repRightExtreme)) {
        this.repRightExtreme = this.smoothedRight;
      }
      if (angle > this.repExtremeAngle) this.repExtremeAngle = angle;

      const anklesOk = getLandmarkConfidence(la) >= 0.45 && getLandmarkConfidence(ra) >= 0.45;
      if (leftOk && rightOk && anklesOk && angle >= t.minDepthDeg * 0.8) {
        const ankleSpread = Math.abs((ra.x - la.x) * width);
        const kneeSpread = Math.abs((rk.x - lk.x) * width);
        if (ankleSpread > width * 0.04 && kneeSpread < ankleSpread * t.kneeValgusRatio) {
          this.recordObservation({
            code: 'knees_caving_in',
            label: 'Knees drifted inward',
            severity: 'deviation',
            phase: this.phase,
            measuredValue: round1((kneeSpread / ankleSpread) * 100),
            expectedRange: `>= ${Math.round(t.kneeValgusRatio * 100)}% of ankle width`,
            confidence: confScore,
            explanation: `Knee spacing narrowed to ${Math.round((kneeSpread / ankleSpread) * 100)}% of ankle spacing.`,
          });
          this.activeErrors = Array.from(this.repErrorsSet);
        }
      }
    }

    let completedRep: RepForensicRecord | undefined;

    switch (this.phase) {
      case 'setup':
        this.activeErrors = [];
        if (now - this.lastCycleResetMs > 250 && angle > t.descentStartDeg) {
          this.resetRepAccumulator(now, angle);
          this.transitionPhase('descent', now, angle);
        }
        break;

      case 'descent':
        if (angle >= t.bottomEnterDeg) {
          this.transitionPhase('bottom', now, angle);
        } else if (angle < t.standingDeg && now - this.phaseStartedAtMs > 500 && this.repExtremeAngle >= t.descentStartDeg + 6) {
          // Incomplete squat returned to standing
          this.recordObservation({
            code: 'shallow_squat',
            label: 'Shallow squat depth',
            severity: 'warning',
            phase: 'bottom',
            measuredValue: round1(this.repExtremeAngle),
            expectedRange: `>= ${t.minDepthDeg}°`,
            confidence: confScore,
            explanation: `Peak femur angle reached ${round1(this.repExtremeAngle)}°, below ${t.minDepthDeg}°.`,
          });
          completedRep = this.finalizeRep(now, angle);
        }
        break;

      case 'bottom':
        if (angle < t.bottomExitDeg) {
          this.transitionPhase('ascent', now, this.repExtremeAngle);
        }
        break;

      case 'ascent':
        if (angle <= t.standingDeg) {
          if (this.repExtremeAngle < t.minDepthDeg) {
            this.recordObservation({
              code: 'shallow_squat',
              label: 'Shallow squat depth',
              severity: 'warning',
              phase: 'bottom',
              measuredValue: round1(this.repExtremeAngle),
              expectedRange: `>= ${t.minDepthDeg}°`,
              confidence: confScore,
              explanation: `Peak femur angle reached ${round1(this.repExtremeAngle)}°, below ${t.minDepthDeg}°.`,
            });
          }
          completedRep = this.finalizeRep(now, angle);
        }
        break;
    }

    return { completedRep, primaryAngleDeg: angle, symmetryDiffDeg: symDiff };
  }

  private processPushup(
    landmarks: PoseLandmarkData[],
    width: number,
    height: number,
    now: number,
    deltaMs: number,
    confScore: number
  ) {
    const t = getExerciseDefinition('pushup').thresholds;
    const ls = landmarks[LANDMARKS.LEFT_SHOULDER];
    const rs = landmarks[LANDMARKS.RIGHT_SHOULDER];
    const le = landmarks[LANDMARKS.LEFT_ELBOW];
    const re = landmarks[LANDMARKS.RIGHT_ELBOW];
    const lw = landmarks[LANDMARKS.LEFT_WRIST];
    const rw = landmarks[LANDMARKS.RIGHT_WRIST];
    const lh = landmarks[LANDMARKS.LEFT_HIP];
    const rh = landmarks[LANDMARKS.RIGHT_HIP];
    const la = landmarks[LANDMARKS.LEFT_ANKLE];
    const ra = landmarks[LANDMARKS.RIGHT_ANKLE];

    const lVis = Math.min(getLandmarkConfidence(ls), getLandmarkConfidence(le), getLandmarkConfidence(lw));
    const rVis = Math.min(getLandmarkConfidence(rs), getLandmarkConfidence(re), getLandmarkConfidence(rw));
    const useLeft = lVis >= 0.35;
    const useRight = rVis >= 0.35;
    if (!useLeft && !useRight) return { completedRep: undefined, primaryAngleDeg: undefined, symmetryDiffDeg: undefined };

    const lDeg = useLeft ? angleBetween(getPoint(ls, width, height), getPoint(le, width, height), getPoint(lw, width, height)) : null;
    const rDeg = useRight ? angleBetween(getPoint(rs, width, height), getPoint(re, width, height), getPoint(rw, width, height)) : null;
    if (lDeg !== null) this.smoothedLeft = timeAwareEma(this.smoothedLeft, lDeg, deltaMs);
    if (rDeg !== null) this.smoothedRight = timeAwareEma(this.smoothedRight, rDeg, deltaMs);

    const rawElbow =
      lDeg !== null && rDeg !== null ? (lDeg * lVis + rDeg * rVis) / (lVis + rVis) : (lDeg ?? rDeg ?? 180);
    this.smoothedPrimary = timeAwareEma(this.smoothedPrimary, rawElbow, deltaMs);
    const elbowAngle = this.smoothedPrimary;
    const symDiff =
      this.smoothedLeft !== null && this.smoothedRight !== null
        ? Math.abs(this.smoothedLeft - this.smoothedRight)
        : undefined;

    // Optional body-line check if hip + ankle visible
    if (this.phase === 'descent' || this.phase === 'bottom') {
      if (this.smoothedLeft !== null && (this.repLeftExtreme === null || this.smoothedLeft < this.repLeftExtreme)) {
        this.repLeftExtreme = this.smoothedLeft;
      }
      if (this.smoothedRight !== null && (this.repRightExtreme === null || this.smoothedRight < this.repRightExtreme)) {
        this.repRightExtreme = this.smoothedRight;
      }
      if (elbowAngle < this.repExtremeAngle) this.repExtremeAngle = elbowAngle;

      const hip = useLeft ? lh : rh;
      const shoulder = useLeft ? ls : rs;
      const ankle = useLeft ? la : ra;
      if (Math.min(getLandmarkConfidence(hip), getLandmarkConfidence(ankle)) >= 0.45) {
        const lineDeg = angleBetween(
          getPoint(shoulder, width, height),
          getPoint(hip, width, height),
          getPoint(ankle, width, height)
        );
        this.smoothedAux = timeAwareEma(this.smoothedAux, lineDeg, deltaMs);
        if (this.smoothedAux < t.hipLineMinDeg) {
          this.recordObservation({
            code: 'hips_sagging',
            label: 'Torso alignment drift',
            severity: 'warning',
            phase: this.phase,
            measuredValue: round1(this.smoothedAux),
            expectedRange: `>= ${t.hipLineMinDeg}°`,
            confidence: confScore,
            explanation: `Shoulder–hip–ankle angle dipped to ${round1(this.smoothedAux)}°.`,
          });
        }
      }
    }

    let completedRep: RepForensicRecord | undefined;

    switch (this.phase) {
      case 'setup':
        this.activeErrors = [];
        if (now - this.lastCycleResetMs > 250 && elbowAngle < t.descentStartDeg) {
          this.resetRepAccumulator(now, elbowAngle);
          this.repExtremeAngle = elbowAngle;
          this.transitionPhase('descent', now, elbowAngle);
        }
        break;

      case 'descent':
        if (elbowAngle <= t.bottomEnterDeg) {
          this.transitionPhase('bottom', now, elbowAngle);
        } else if (elbowAngle >= t.extendedDeg && now - this.phaseStartedAtMs > 450 && this.repExtremeAngle < t.descentStartDeg - 8) {
          this.recordObservation({
            code: 'partial_rep',
            label: 'Partial elbow bend',
            severity: 'warning',
            phase: 'bottom',
            measuredValue: round1(this.repExtremeAngle),
            expectedRange: `<= ${t.partialRepDeg}°`,
            confidence: confScore,
            explanation: `Elbow reached ${round1(this.repExtremeAngle)}° at bottom instead of <= ${t.partialRepDeg}°.`,
          });
          completedRep = this.finalizeRep(now, elbowAngle);
        }
        break;

      case 'bottom':
        if (elbowAngle >= t.bottomExitDeg) {
          this.transitionPhase('ascent', now, this.repExtremeAngle);
        }
        break;

      case 'ascent':
        if (elbowAngle >= t.extendedDeg) {
          if (this.repExtremeAngle > t.partialRepDeg) {
            this.recordObservation({
              code: 'partial_rep',
              label: 'Partial elbow bend',
              severity: 'warning',
              phase: 'bottom',
              measuredValue: round1(this.repExtremeAngle),
              expectedRange: `<= ${t.partialRepDeg}°`,
              confidence: confScore,
              explanation: `Elbow reached ${round1(this.repExtremeAngle)}° at bottom.`,
            });
          }
          completedRep = this.finalizeRep(now, elbowAngle);
        }
        break;
    }

    return { completedRep, primaryAngleDeg: elbowAngle, symmetryDiffDeg: symDiff };
  }

  private processLunge(
    landmarks: PoseLandmarkData[],
    width: number,
    height: number,
    now: number,
    deltaMs: number,
    confScore: number
  ) {
    const t = getExerciseDefinition('lunge').thresholds;
    const lh = landmarks[LANDMARKS.LEFT_HIP];
    const lk = landmarks[LANDMARKS.LEFT_KNEE];
    const la = landmarks[LANDMARKS.LEFT_ANKLE];
    const rh = landmarks[LANDMARKS.RIGHT_HIP];
    const rk = landmarks[LANDMARKS.RIGHT_KNEE];
    const ra = landmarks[LANDMARKS.RIGHT_ANKLE];

    const lOk = Math.min(getLandmarkConfidence(lh), getLandmarkConfidence(lk), getLandmarkConfidence(la)) >= 0.35;
    const rOk = Math.min(getLandmarkConfidence(rh), getLandmarkConfidence(rk), getLandmarkConfidence(ra)) >= 0.35;
    if (!lOk && !rOk) return { completedRep: undefined, primaryAngleDeg: undefined, symmetryDiffDeg: undefined };

    const lDeg = lOk ? angleBetween(getPoint(lh, width, height), getPoint(lk, width, height), getPoint(la, width, height)) : null;
    const rDeg = rOk ? angleBetween(getPoint(rh, width, height), getPoint(rk, width, height), getPoint(ra, width, height)) : null;

    // Lunge tracks the more-bent knee as primary indicator
    const rawMinKnee =
      lDeg !== null && rDeg !== null ? Math.min(lDeg, rDeg) : (lDeg ?? rDeg ?? 180);
    this.smoothedPrimary = timeAwareEma(this.smoothedPrimary, rawMinKnee, deltaMs);
    const kneeAngle = this.smoothedPrimary;

    if (this.phase === 'descent' || this.phase === 'bottom') {
      if (kneeAngle < this.repExtremeAngle) this.repExtremeAngle = kneeAngle;
    }

    let completedRep: RepForensicRecord | undefined;

    switch (this.phase) {
      case 'setup':
        this.activeErrors = [];
        if (now - this.lastCycleResetMs > 300 && kneeAngle < t.descentStartDeg) {
          this.resetRepAccumulator(now, kneeAngle);
          this.repExtremeAngle = kneeAngle;
          this.transitionPhase('descent', now, kneeAngle);
        }
        break;
      case 'descent':
        if (kneeAngle <= t.bottomEnterDeg) {
          this.transitionPhase('bottom', now, kneeAngle);
        }
        break;
      case 'bottom':
        if (kneeAngle >= t.bottomExitDeg) {
          this.transitionPhase('ascent', now, this.repExtremeAngle);
        }
        break;
      case 'ascent':
        if (kneeAngle >= t.standingDeg) {
          if (this.repExtremeAngle > t.minDepthDeg) {
            this.recordObservation({
              code: 'shallow_lunge',
              label: 'Shallow lunge depth',
              severity: 'warning',
              phase: 'bottom',
              measuredValue: round1(this.repExtremeAngle),
              expectedRange: `<= ${t.minDepthDeg}°`,
              confidence: confScore,
              explanation: `Deepest knee angle was ${round1(this.repExtremeAngle)}°.`,
            });
          }
          completedRep = this.finalizeRep(now, kneeAngle);
        }
        break;
    }

    return { completedRep, primaryAngleDeg: kneeAngle, symmetryDiffDeg: undefined };
  }

  private processBicepCurl(
    landmarks: PoseLandmarkData[],
    width: number,
    height: number,
    now: number,
    deltaMs: number,
    confScore: number
  ) {
    const t = getExerciseDefinition('bicep_curl').thresholds;
    const ls = landmarks[LANDMARKS.LEFT_SHOULDER];
    const le = landmarks[LANDMARKS.LEFT_ELBOW];
    const lw = landmarks[LANDMARKS.LEFT_WRIST];
    const rs = landmarks[LANDMARKS.RIGHT_SHOULDER];
    const re = landmarks[LANDMARKS.RIGHT_ELBOW];
    const rw = landmarks[LANDMARKS.RIGHT_WRIST];

    const lOk = Math.min(getLandmarkConfidence(ls), getLandmarkConfidence(le), getLandmarkConfidence(lw)) >= 0.35;
    const rOk = Math.min(getLandmarkConfidence(rs), getLandmarkConfidence(re), getLandmarkConfidence(rw)) >= 0.35;
    if (!lOk && !rOk) return { completedRep: undefined, primaryAngleDeg: undefined, symmetryDiffDeg: undefined };

    const lDeg = lOk ? angleBetween(getPoint(ls, width, height), getPoint(le, width, height), getPoint(lw, width, height)) : null;
    const rDeg = rOk ? angleBetween(getPoint(rs, width, height), getPoint(re, width, height), getPoint(rw, width, height)) : null;
    if (lDeg !== null) this.smoothedLeft = timeAwareEma(this.smoothedLeft, lDeg, deltaMs);
    if (rDeg !== null) this.smoothedRight = timeAwareEma(this.smoothedRight, rDeg, deltaMs);

    const rawAvg = lDeg !== null && rDeg !== null ? (lDeg + rDeg) / 2 : (lDeg ?? rDeg ?? 180);
    this.smoothedPrimary = timeAwareEma(this.smoothedPrimary, rawAvg, deltaMs);
    const elbowDeg = this.smoothedPrimary;
    const symDiff =
      this.smoothedLeft !== null && this.smoothedRight !== null
        ? Math.abs(this.smoothedLeft - this.smoothedRight)
        : undefined;

    if (this.phase === 'concentric' || this.phase === 'peak') {
      if (elbowDeg < this.repExtremeAngle) this.repExtremeAngle = elbowDeg;
      if (this.smoothedLeft !== null && (this.repLeftExtreme === null || this.smoothedLeft < this.repLeftExtreme)) {
        this.repLeftExtreme = this.smoothedLeft;
      }
      if (this.smoothedRight !== null && (this.repRightExtreme === null || this.smoothedRight < this.repRightExtreme)) {
        this.repRightExtreme = this.smoothedRight;
      }
    }

    let completedRep: RepForensicRecord | undefined;

    switch (this.phase) {
      case 'setup':
        this.activeErrors = [];
        if (now - this.lastCycleResetMs > 250 && elbowDeg < t.curlStartDeg) {
          this.resetRepAccumulator(now, elbowDeg);
          this.repExtremeAngle = elbowDeg;
          this.transitionPhase('concentric', now, elbowDeg);
        }
        break;
      case 'concentric':
        if (elbowDeg <= t.peakEnterDeg) {
          this.transitionPhase('peak', now, elbowDeg);
        } else if (elbowDeg >= t.extendedDeg && now - this.phaseStartedAtMs > 400 && this.repExtremeAngle < t.curlStartDeg - 10) {
          this.recordObservation({
            code: 'partial_rep',
            label: 'Incomplete curl peak',
            severity: 'warning',
            phase: 'peak',
            measuredValue: round1(this.repExtremeAngle),
            expectedRange: `<= ${t.partialPeakDeg}°`,
            confidence: confScore,
            explanation: `Peak elbow flexion reached ${round1(this.repExtremeAngle)}°.`,
          });
          completedRep = this.finalizeRep(now, elbowDeg);
        }
        break;
      case 'peak':
        if (elbowDeg >= t.peakExitDeg) {
          this.transitionPhase('eccentric', now, this.repExtremeAngle);
        }
        break;
      case 'eccentric':
        if (elbowDeg >= t.extendedDeg) {
          completedRep = this.finalizeRep(now, elbowDeg);
        }
        break;
    }

    return { completedRep, primaryAngleDeg: elbowDeg, symmetryDiffDeg: symDiff };
  }

  private processShoulderPress(
    landmarks: PoseLandmarkData[],
    width: number,
    height: number,
    now: number,
    deltaMs: number,
    confScore: number
  ) {
    const t = getExerciseDefinition('shoulder_press').thresholds;
    const ls = landmarks[LANDMARKS.LEFT_SHOULDER];
    const le = landmarks[LANDMARKS.LEFT_ELBOW];
    const lw = landmarks[LANDMARKS.LEFT_WRIST];
    const rs = landmarks[LANDMARKS.RIGHT_SHOULDER];
    const re = landmarks[LANDMARKS.RIGHT_ELBOW];
    const rw = landmarks[LANDMARKS.RIGHT_WRIST];

    const lOk = Math.min(getLandmarkConfidence(ls), getLandmarkConfidence(le), getLandmarkConfidence(lw)) >= 0.35;
    const rOk = Math.min(getLandmarkConfidence(rs), getLandmarkConfidence(re), getLandmarkConfidence(rw)) >= 0.35;
    if (!lOk && !rOk) return { completedRep: undefined, primaryAngleDeg: undefined, symmetryDiffDeg: undefined };

    const lDeg = lOk ? angleBetween(getPoint(ls, width, height), getPoint(le, width, height), getPoint(lw, width, height)) : null;
    const rDeg = rOk ? angleBetween(getPoint(rs, width, height), getPoint(re, width, height), getPoint(rw, width, height)) : null;
    if (lDeg !== null) this.smoothedLeft = timeAwareEma(this.smoothedLeft, lDeg, deltaMs);
    if (rDeg !== null) this.smoothedRight = timeAwareEma(this.smoothedRight, rDeg, deltaMs);

    const rawAvg = lDeg !== null && rDeg !== null ? (lDeg + rDeg) / 2 : (lDeg ?? rDeg ?? 90);
    this.smoothedPrimary = timeAwareEma(this.smoothedPrimary, rawAvg, deltaMs);
    const elbowDeg = this.smoothedPrimary;
    const symDiff =
      this.smoothedLeft !== null && this.smoothedRight !== null
        ? Math.abs(this.smoothedLeft - this.smoothedRight)
        : undefined;

    if (this.phase === 'concentric' || this.phase === 'peak') {
      if (elbowDeg > this.repExtremeAngle) this.repExtremeAngle = elbowDeg;
      if (this.smoothedLeft !== null && (this.repLeftExtreme === null || this.smoothedLeft > this.repLeftExtreme)) {
        this.repLeftExtreme = this.smoothedLeft;
      }
      if (this.smoothedRight !== null && (this.repRightExtreme === null || this.smoothedRight > this.repRightExtreme)) {
        this.repRightExtreme = this.smoothedRight;
      }
    }

    let completedRep: RepForensicRecord | undefined;

    switch (this.phase) {
      case 'setup':
        this.activeErrors = [];
        if (now - this.lastCycleResetMs > 250 && elbowDeg > t.pressStartDeg) {
          this.resetRepAccumulator(now, elbowDeg);
          this.repExtremeAngle = elbowDeg;
          this.transitionPhase('concentric', now, elbowDeg);
        }
        break;
      case 'concentric':
        if (elbowDeg >= t.topEnterDeg) {
          this.transitionPhase('peak', now, elbowDeg);
        } else if (elbowDeg <= t.bottomDeg && now - this.phaseStartedAtMs > 450 && this.repExtremeAngle > t.pressStartDeg + 10) {
          this.recordObservation({
            code: 'partial_rep',
            label: 'Incomplete top extension',
            severity: 'warning',
            phase: 'peak',
            measuredValue: round1(this.repExtremeAngle),
            expectedRange: `>= ${t.minTopDeg}°`,
            confidence: confScore,
            explanation: `Top elbow extension reached ${round1(this.repExtremeAngle)}°.`,
          });
          completedRep = this.finalizeRep(now, elbowDeg);
        }
        break;
      case 'peak':
        if (elbowDeg <= t.topExitDeg) {
          this.transitionPhase('eccentric', now, this.repExtremeAngle);
        }
        break;
      case 'eccentric':
        if (elbowDeg <= t.bottomDeg) {
          completedRep = this.finalizeRep(now, elbowDeg);
        }
        break;
    }

    return { completedRep, primaryAngleDeg: elbowDeg, symmetryDiffDeg: symDiff };
  }

  /**
   * Fixed jumping jack geometry:
   * Uses shoulder abduction angles (hip -> shoulder -> wrist) on both sides
   * and ankle spread normalized by shoulder width (distance-invariant).
   */
  private processJumpingJack(
    landmarks: PoseLandmarkData[],
    width: number,
    height: number,
    now: number,
    deltaMs: number,
    confScore: number
  ) {
    const t = getExerciseDefinition('jumping_jack').thresholds;
    const ls = landmarks[LANDMARKS.LEFT_SHOULDER];
    const rs = landmarks[LANDMARKS.RIGHT_SHOULDER];
    const lh = landmarks[LANDMARKS.LEFT_HIP];
    const rh = landmarks[LANDMARKS.RIGHT_HIP];
    const lw = landmarks[LANDMARKS.LEFT_WRIST];
    const rw = landmarks[LANDMARKS.RIGHT_WRIST];
    const la = landmarks[LANDMARKS.LEFT_ANKLE];
    const ra = landmarks[LANDMARKS.RIGHT_ANKLE];

    const leftArm = angleBetween(getPoint(lh, width, height), getPoint(ls, width, height), getPoint(lw, width, height));
    const rightArm = angleBetween(getPoint(rh, width, height), getPoint(rs, width, height), getPoint(rw, width, height));
    const rawArm = (leftArm + rightArm) / 2;
    this.smoothedPrimary = timeAwareEma(this.smoothedPrimary, rawArm, deltaMs, 75);
    const armDeg = this.smoothedPrimary;

    const shoulderSpan = Math.max(1, distanceBetween(getPoint(ls, width, height), getPoint(rs, width, height)));
    const ankleSpan = distanceBetween(getPoint(la, width, height), getPoint(ra, width, height));
    const rawLegRatio = ankleSpan / shoulderSpan;
    this.smoothedAux = timeAwareEma(this.smoothedAux, rawLegRatio, deltaMs, 75);
    const legRatio = this.smoothedAux;

    let completedRep: RepForensicRecord | undefined;

    if (this.phase === 'open') {
      if (armDeg > this.jackPeakArmDeg) this.jackPeakArmDeg = armDeg;
      if (legRatio > this.jackPeakLegRatio) this.jackPeakLegRatio = legRatio;
      if (armDeg > this.repExtremeAngle) this.repExtremeAngle = armDeg;
    }

    switch (this.phase) {
      case 'setup':
        this.activeErrors = [];
        if (now - this.lastCycleResetMs > 200 && armDeg > t.armOpenDeg * 0.72) {
          this.resetRepAccumulator(now, armDeg);
          this.jackPeakArmDeg = armDeg;
          this.jackPeakLegRatio = legRatio;
          this.transitionPhase('open', now, armDeg);
        }
        break;
      case 'open':
        if (armDeg < t.armCloseDeg && legRatio < t.legSpreadCloseRatio) {
          if (now - this.repStartedAtMs >= t.minCycleMs) {
            if (this.jackPeakArmDeg < t.armOpenDeg) {
              this.recordObservation({
                code: 'low_arms',
                label: 'Arms did not reach full abduction',
                severity: 'warning',
                phase: 'open',
                measuredValue: round1(this.jackPeakArmDeg),
                expectedRange: `>= ${t.armOpenDeg}°`,
                confidence: confScore,
                explanation: `Average shoulder abduction peaked at ${round1(this.jackPeakArmDeg)}°.`,
              });
            }
            if (this.jackPeakLegRatio < t.legSpreadOpenRatio) {
              this.recordObservation({
                code: 'lazy_legs',
                label: 'Narrow leg spread',
                severity: 'warning',
                phase: 'open',
                measuredValue: round1(this.jackPeakLegRatio),
                expectedRange: `>= ${t.legSpreadOpenRatio}x shoulder width`,
                confidence: confScore,
                explanation: `Ankle spread reached ${round1(this.jackPeakLegRatio)}x shoulder width.`,
              });
            }
            completedRep = this.finalizeRep(now, armDeg);
          } else {
            this.phase = 'setup';
            this.resetRepAccumulator(now, armDeg);
          }
        }
        break;
      default:
        this.phase = 'setup';
        break;
    }

    return { completedRep, primaryAngleDeg: armDeg };
  }

  /**
   * Isometric plank tracking — strictly separated from repCount.
   * Partitions duration into acceptable alignment, deviation observed, and insufficient confidence.
   */
  private processPlank(
    landmarks: PoseLandmarkData[],
    width: number,
    height: number,
    now: number,
    deltaMs: number,
    confidence: ReturnType<typeof evaluateLandmarkConfidence>
  ): EngineFrameOutput {
    const t = getExerciseDefinition('plank').thresholds;
    const ls = landmarks[LANDMARKS.LEFT_SHOULDER];
    const rs = landmarks[LANDMARKS.RIGHT_SHOULDER];
    const lh = landmarks[LANDMARKS.LEFT_HIP];
    const rh = landmarks[LANDMARKS.RIGHT_HIP];
    const la = landmarks[LANDMARKS.LEFT_ANKLE];
    const ra = landmarks[LANDMARKS.RIGHT_ANKLE];

    const lVis = Math.min(getLandmarkConfidence(ls), getLandmarkConfidence(lh), getLandmarkConfidence(la));
    const rVis = Math.min(getLandmarkConfidence(rs), getLandmarkConfidence(rh), getLandmarkConfidence(ra));
    const useLeft = lVis >= 0.35;
    const useRight = rVis >= 0.35;

    if ((!useLeft && !useRight) || confidence.tier === 'NOT_ASSESSED') {
      this.plankInsufficientMs += deltaMs;
      if (this.plankWasHolding) {
        this.plankPauseCount += 1;
        this.plankWasHolding = false;
      }
      this.phase = 'resting';
      return {
        phase: 'resting',
        legacyState: 'resting',
        trackingTier: 'NOT_ASSESSED',
        confidence,
        errors: [],
        observations: [],
        repCount: 0, // Isometric holds NEVER inflate repCount
        holdSeconds: this.getHoldSeconds(),
        holdBreakdown: this.getHoldBreakdown(),
        formScore: this.getFormScore(),
        streak: 0,
        activeCue: null,
      };
    }

    const lAngle = useLeft ? angleBetween(getPoint(ls, width, height), getPoint(lh, width, height), getPoint(la, width, height)) : null;
    const rAngle = useRight ? angleBetween(getPoint(rs, width, height), getPoint(rh, width, height), getPoint(ra, width, height)) : null;
    const rawHip = lAngle !== null && rAngle !== null ? (lAngle * lVis + rAngle * rVis) / (lVis + rVis) : (lAngle ?? rAngle ?? 0);
    this.smoothedPrimary = timeAwareEma(this.smoothedPrimary, rawHip, deltaMs);
    const hipAngle = this.smoothedPrimary;

    const activeShoulder = useLeft ? ls : rs;
    const activeHip = useLeft ? lh : rh;
    const activeAnkle = useLeft ? la : ra;
    const expectedHipY = (activeShoulder.y + activeAnkle.y) / 2;

    // Ensure person is actually horizontal-ish (plank) rather than standing upright at 180°
    const dx = Math.abs((activeAnkle.x - activeShoulder.x) * width);
    const dy = Math.abs((activeAnkle.y - activeShoulder.y) * height);
    const isHorizontalBody = dx > dy * 1.1;

    const errors: string[] = [];
    const observations: MovementObservation[] = [];

    if (isHorizontalBody && hipAngle >= t.plankEnterDeg) {
      this.phase = 'planking';
      this.plankWasHolding = true;
      this.plankTotalHoldMs += deltaMs;
      this.plankAngleSamples.push(hipAngle);
      this.plankStabilitySamples.push(confidence.stabilityScore);

      if (hipAngle >= t.goodAlignmentMinDeg) {
        this.plankAcceptableMs += deltaMs;
      } else {
        this.plankDeviationMs += deltaMs;
        if (activeHip.y > expectedHipY + t.sagOffsetRatio) {
          errors.push('sagging_hips');
          observations.push({
            code: 'sagging_hips',
            label: 'Hips sagging below line',
            severity: 'deviation',
            phase: 'planking',
            measuredValue: round1(hipAngle),
            expectedRange: `>= ${t.goodAlignmentMinDeg}°`,
            confidence: confidence.score,
            explanation: `Hip angle measured ${round1(hipAngle)}° with hip dropping below the shoulder–ankle line.`,
          });
        } else if (activeHip.y < expectedHipY - t.sagOffsetRatio) {
          errors.push('piked_hips');
          observations.push({
            code: 'piked_hips',
            label: 'Hips piked above line',
            severity: 'warning',
            phase: 'planking',
            measuredValue: round1(hipAngle),
            expectedRange: `>= ${t.goodAlignmentMinDeg}°`,
            confidence: confidence.score,
            explanation: `Hip angle measured ${round1(hipAngle)}° with hip rising above the shoulder–ankle line.`,
          });
        } else {
          errors.push('poor_alignment');
          observations.push({
            code: 'poor_alignment',
            label: 'Body alignment drift',
            severity: 'warning',
            phase: 'planking',
            measuredValue: round1(hipAngle),
            expectedRange: `>= ${t.goodAlignmentMinDeg}°`,
            confidence: confidence.score,
            explanation: `Hip alignment drifted to ${round1(hipAngle)}°.`,
          });
        }
        for (const obs of observations) {
          if (!this.plankSawErrorCodes.has(obs.code)) {
            this.plankSawErrorCodes.add(obs.code);
            this.plankObservations.push(obs);
          }
        }
      }
    } else {
      if (this.plankWasHolding) {
        this.plankResetCount += 1;
        this.plankWasHolding = false;
      }
      this.phase = 'resting';
    }

    this.activeErrors = errors;
    this.activeObservations = observations;
    void now;

    return {
      phase: this.phase,
      legacyState: this.phase,
      trackingTier: confidence.tier,
      confidence,
      errors,
      observations,
      repCount: 0, // Strictly zero: plank uses holdSeconds / holdBreakdown
      holdSeconds: this.getHoldSeconds(),
      holdBreakdown: this.getHoldBreakdown(),
      primaryAngleDeg: round1(hipAngle),
      formScore: this.getFormScore(),
      streak: 0,
      activeCue: this.selectTopCue(errors),
    };
  }
}
