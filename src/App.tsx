import React, { useEffect, useRef, useState, Suspense, useCallback } from 'react';
import { AnimatePresence } from 'framer-motion';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './lib/firebase';
import { SplashScreen } from './components/SplashScreen';
import { usePoseDetection, type PoseFramePayload } from './hooks/usePoseDetection';
import { useVoiceCommand } from './hooks/useVoiceCommand';
import { getVisionCoachingAdvice } from './lib/genAI';
import { rhythmEngine } from './lib/rhythmEngine';
import { sfx } from './lib/sounds';
import { loadGhostChallenge, type GhostData } from './lib/ghostChallenges';
import { loadCoachingEvents, loadMovementProfiles, loadStats, retryPendingSessionSync } from './lib/achievements';
import { getAppSettings, updateAppSetting } from './lib/settings';
import { MovementEngine } from './lib/movement/engine';
import { getExerciseDefinition } from './lib/movement/exercises';
import { WorkoutSessionController } from './lib/movement/sessionController';
import {
  computeCuePreferenceScores,
  evaluateCoachingResponse,
  selectSessionCue,
} from './lib/movement/coaching';
import type {
  CoachingEventRecord,
  ExerciseCueDefinition,
  ExerciseType,
  LandmarkConfidenceReport,
  RepForensicRecord,
  RepPhase,
  TrackingQualityTier,
  WorkoutSessionRecord,
} from './lib/movement/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AnimatedBackground } from './components/AnimatedBackground';
import './App.css';

const CameraView = React.lazy(() => import('./components/CameraView').then(m => ({ default: m.CameraView })));
const ExerciseSelector = React.lazy(() => import('./components/ExerciseSelector').then(m => ({ default: m.ExerciseSelector })));
const WorkoutHUD = React.lazy(() => import('./components/WorkoutHUD').then(m => ({ default: m.WorkoutHUD })));
const SessionSummary = React.lazy(() => import('./components/SessionSummary').then(m => ({ default: m.SessionSummary })));
const AuthScreen = React.lazy(() => import('./components/AuthScreen').then(m => ({ default: m.AuthScreen })));
const UserProfile = React.lazy(() => import('./components/UserProfile').then(m => ({ default: m.UserProfile })));
const ExerciseGuide = React.lazy(() => import('./components/ExerciseGuide').then(m => ({ default: m.ExerciseGuide })));
const MovementPassportView = React.lazy(() => import('./components/MovementPassportView').then(m => ({ default: m.MovementPassportView })));
const AnalyticsView = React.lazy(() => import('./components/AnalyticsView').then(m => ({ default: m.AnalyticsView })));
const WorkoutPlannerView = React.lazy(() => import('./components/WorkoutPlannerView').then(m => ({ default: m.WorkoutPlannerView })));
const ARAvatar = React.lazy(() => import('./components/ARAvatar').then(m => ({ default: m.ARAvatar })));
const AICoachChat = React.lazy(() => import('./components/AICoachChat').then(m => ({ default: m.AICoachChat })));

const FullScreenLoader = () => (
  <div className="flex flex-col items-center justify-center min-h-screen">
    <div className="w-10 h-10 border-4 border-slate-700 border-t-lime-500 rounded-full animate-spin" />
  </div>
);

type AppState =
  | 'auth'
  | 'selecting'
  | 'passport'
  | 'analytics'
  | 'planner'
  | 'guide'
  | 'workout'
  | 'summary'
  | 'profile';

interface PendingCueTracker {
  cue: ExerciseCueDefinition;
  presentedAt: number;
  preReps: RepForensicRecord[];
  startRepCount: number;
}

function App() {
  const [appState, setAppState] = useState<AppState>('auth');
  const [isBooting, setIsBooting] = useState(true);
  const [authResolved, setAuthResolved] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [userPhoto, setUserPhoto] = useState<string | null>(null);
  const [isGuest, setIsGuest] = useState(false);

  const [exercise, setExercise] = useState<ExerciseType>('squat');
  const [goal, setGoal] = useState<number | null>(null);
  const [ghostData, setGhostData] = useState<GhostData | null>(null);
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  // Settings-driven overlays
  const [showSkeleton, setShowSkeleton] = useState(() => getAppSettings().showSkeletonOverlay);
  const [showArAvatar, setShowArAvatar] = useState(() => getAppSettings().showArAvatar);
  const [voiceControlEnabled, setVoiceControlEnabled] = useState(false);
  const [rhythmModeEnabled, setRhythmModeEnabled] = useState(false);
  const [rhythmRating, setRhythmRating] = useState<'PERFECT' | 'GOOD' | 'MISS' | null>(null);

  // Authoritative Movement Engine & Session Controller refs
  const engineRef = useRef<MovementEngine>(new MovementEngine('squat'));
  const sessionCtrlRef = useRef<WorkoutSessionController>(new WorkoutSessionController());
  const coachingEventsRef = useRef<CoachingEventRecord[]>([]);
  const pendingCueRef = useRef<PendingCueTracker | null>(null);
  const cuePrefsRef = useRef<Record<string, number>>({});
  const userWeightRef = useRef<number>(70);
  const frameBufferRef = useRef<string[]>([]);
  const frameCounterRef = useRef(0);
  const repTimestampsRef = useRef<number[]>([]);
  const bestRepFramesRef = useRef<string[]>([]);
  const consecutiveBadRepsRef = useRef(0);
  const isVisionRequestActiveRef = useRef(false);
  const lastViewRef = useRef<'front' | 'angled' | 'side'>('front');
  const lastAspectRef = useRef<number>(16 / 9);
  const goalTriggeredRef = useRef(false);

  // Throttled HUD state
  const [repCount, setRepCount] = useState(0);
  const [holdSeconds, setHoldSeconds] = useState(0);
  const [phase, setPhase] = useState<RepPhase>('setup');
  const [errors, setErrors] = useState<string[]>([]);
  const [formScore, setFormScore] = useState(100);
  const [confidence, setConfidence] = useState<LandmarkConfidenceReport | null>(null);
  const [trackingTier, setTrackingTier] = useState<TrackingQualityTier>('NOT_ASSESSED');
  const [power, setPower] = useState(0);
  const [activeCue, setActiveCue] = useState<ExerciseCueDefinition | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(true);
  const [unscoredMode, setUnscoredMode] = useState(false);
  const [completedSession, setCompletedSession] = useState<WorkoutSessionRecord | null>(null);
  const [bestRepFrames, setBestRepFrames] = useState<string[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => setIsBooting(false), 900);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!auth) {
      setAuthResolved(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, user => {
      if (user) {
        setUserId(user.uid);
        setUsername(user.displayName || user.email || 'Athlete');
        setUserPhoto(user.photoURL || null);
        setIsGuest(false);
        setAppState('selecting');
      } else {
        setUserId(null);
        setUsername(null);
        setUserPhoto(null);
        setIsGuest(false);
        setAppState('auth');
      }
      setAuthResolved(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!userId || isGuest) return;
    retryPendingSessionSync(userId, isGuest).catch(() => {});
    const onOnline = () => {
      retryPendingSessionSync(userId, isGuest).catch(() => {});
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [userId, isGuest]);

  // Active clock ticker (pauses accurately!)
  useEffect(() => {
    if (appState !== 'workout' || isCalibrating || isPaused) return;
    const id = window.setInterval(() => {
      setElapsedSeconds(Math.round(sessionCtrlRef.current.getActiveDurationMs() / 1000));
    }, 250);
    return () => window.clearInterval(id);
  }, [appState, isCalibrating, isPaused]);

  const finishSession = useCallback((reason: 'manual' | 'goal_reached' | 'interrupted') => {
    if (sessionCtrlRef.current.isFinalized()) return;

    // Close any pending coaching evaluation before saving
    if (pendingCueRef.current) {
      const pending = pendingCueRef.current;
      const postReps = engineRef.current.getRepRecords().slice(pending.startRepCount);
      const ev = evaluateCoachingResponse(
        pending.cue,
        pending.preReps,
        postReps,
        pending.presentedAt,
        sessionCtrlRef.current.getSnapshot().sessionId
      );
      coachingEventsRef.current.push(ev);
      pendingCueRef.current = null;
    }

    if (rhythmModeEnabled) rhythmEngine.stop();
    sessionCtrlRef.current.complete(reason);
    const def = getExerciseDefinition(engineRef.current.getExercise());
    const record = sessionCtrlRef.current.buildRecord({
      repRecords: engineRef.current.getRepRecords(),
      holdBreakdown: def.trackingMode === 'hold' ? engineRef.current.getHoldBreakdown() : undefined,
      coachingEvents: [...coachingEventsRef.current],
      weightKg: userWeightRef.current,
      cameraView: lastViewRef.current,
      aspectRatio: lastAspectRef.current,
    });
    setBestRepFrames([...bestRepFramesRef.current]);
    setCompletedSession(record);
    stopCamera();
    setAppState('summary');
  }, [rhythmModeEnabled]);

  const handlePoseFrame = useCallback((frame: PoseFramePayload) => {
    if (appState !== 'workout') return;
    if (isPaused) return;

    const eng = engineRef.current;
    const def = getExerciseDefinition(eng.getExercise());
    lastAspectRef.current = frame.videoHeight > 0 ? frame.videoWidth / frame.videoHeight : 16 / 9;

    const output = eng.processFrame(frame.landmarks, {
      timestampMs: frame.timestampMs,
      videoWidth: frame.videoWidth,
      videoHeight: frame.videoHeight,
      unscoredMode,
    });

    lastViewRef.current = output.confidence.cameraViewEstimate;
    setConfidence(output.confidence);
    setTrackingTier(output.trackingTier);
    setPhase(output.phase);

    if (isCalibrating) return;

    setErrors(output.errors);
    setFormScore(output.formScore);
    setRepCount(output.repCount);
    setHoldSeconds(output.holdSeconds);

    // Optional local video replay buffer (ONLY when user opted in, composites real video + skeleton!)
    const currentSettings = getAppSettings();
    if (currentSettings.consentLocalReplay || (currentSettings.consentExternalVision && !isGuest)) {
      frameCounterRef.current += 1;
      if (frameCounterRef.current % 3 === 0) {
        const snapshot = captureCompositeFrame(showSkeleton, 480);
        if (snapshot) {
          frameBufferRef.current.push(snapshot);
          if (frameBufferRef.current.length > 20) frameBufferRef.current.shift();
        }
      }
    }

    if (output.completedRep) {
      const rep = output.completedRep;
      repTimestampsRef.current.push(sessionCtrlRef.current.getActiveDurationMs());
      setPower(rep.power || 0);

      if (rep.status === 'optimal' && currentSettings.consentLocalReplay) {
        if (bestRepFramesRef.current.length === 0 || (rep.power || 0) >= 120) {
          bestRepFramesRef.current = [...frameBufferRef.current];
        }
      }

      if (rhythmModeEnabled) {
        const rating = rhythmEngine.evaluateHit();
        setRhythmRating(rating);
        window.setTimeout(() => setRhythmRating(null), 900);
      }

      // Evaluate any pending adaptive coaching cue after 3 follow-up reps
      const allReps = eng.getRepRecords();
      if (pendingCueRef.current && allReps.length - pendingCueRef.current.startRepCount >= 3) {
        const pending = pendingCueRef.current;
        const postReps = allReps.slice(pending.startRepCount);
        const ev = evaluateCoachingResponse(
          pending.cue,
          pending.preReps,
          postReps,
          pending.presentedAt,
          sessionCtrlRef.current.getSnapshot().sessionId
        );
        coachingEventsRef.current.push(ev);
        pendingCueRef.current = null;
        setActiveCue(null);
        eng.setActiveCue(undefined);
      } else if (!pendingCueRef.current) {
        const nextCue = selectSessionCue(eng.getExercise(), allReps, cuePrefsRef.current);
        if (nextCue) {
          pendingCueRef.current = {
            cue: nextCue,
            presentedAt: Date.now(),
            preReps: allReps.slice(-3),
            startRepCount: allReps.length,
          };
          setActiveCue(nextCue);
          eng.setActiveCue(nextCue.id);
          sfx.speakCue(nextCue.shortCue);
        }
      }

      // Optional external AI vision snapshot (ONLY with explicit consent!)
      if (rep.status === 'deviation_observed') {
        consecutiveBadRepsRef.current += 1;
        if (
          consecutiveBadRepsRef.current >= 3 &&
          currentSettings.consentExternalVision &&
          !isGuest &&
          !isVisionRequestActiveRef.current
        ) {
          const snap = frameBufferRef.current[frameBufferRef.current.length - 1];
          if (snap) {
            isVisionRequestActiveRef.current = true;
            getVisionCoachingAdvice(snap, eng.getExercise(), {
              consentGranted: true,
              observations: rep.observations.map(o => o.label),
              trackingStatus: rep.trackingTier,
            }).then(advice => {
              if (advice) sfx.speakCue(advice);
              consecutiveBadRepsRef.current = 0;
              window.setTimeout(() => { isVisionRequestActiveRef.current = false; }, 10_000);
            });
          }
        }
      } else if (rep.status === 'optimal') {
        consecutiveBadRepsRef.current = 0;
      }
    }

    // Unified automatic goal completion (computes identical activeDurationMs as manual!)
    const currentProgress = def.trackingMode === 'hold' ? output.holdSeconds : output.repCount;
    if (goal !== null && currentProgress >= goal && !goalTriggeredRef.current) {
      goalTriggeredRef.current = true;
      sessionCtrlRef.current.markGoalReached();
      window.setTimeout(() => finishSession('goal_reached'), 600);
    }
  }, [appState, isPaused, isCalibrating, unscoredMode, goal, rhythmModeEnabled, showSkeleton, isGuest, finishSession]);

  const {
    isLoaded,
    landmarks,
    cameraCount,
    videoRef,
    canvasRef,
    startCamera,
    stopCamera,
    toggleCamera,
    captureCompositeFrame,
    isFrontFacing,
    error: cameraError,
  } = usePoseDetection({
    onFrame: handlePoseFrame,
    drawSkeleton: showSkeleton,
    emitReactLandmarks: showArAvatar, // Only emit 25fps landmarks to React if user enabled 3D AR Avatar
  });

  const { command, isListening } = useVoiceCommand(
    voiceControlEnabled && (appState === 'selecting' || appState === 'workout')
  );

  const handleStartWorkout = async (
    selectedExercise: ExerciseType,
    selectedGoal: number | null,
    challenge?: GhostData
  ) => {
    setExercise(selectedExercise);
    setGoal(selectedGoal);
    setGhostData(challenge ?? null);
    setCompletedSession(null);
    setIsCalibrating(true);
    setIsPaused(false);
    setUnscoredMode(false);
    setActiveCue(null);
    setErrors([]);
    setFormScore(100);
    setRepCount(0);
    setHoldSeconds(0);
    setElapsedSeconds(0);
    setPower(0);
    setConfidence(null);
    setTrackingTier('NOT_ASSESSED');

    coachingEventsRef.current = [];
    pendingCueRef.current = null;
    frameBufferRef.current = [];
    frameCounterRef.current = 0;
    repTimestampsRef.current = [];
    bestRepFramesRef.current = [];
    consecutiveBadRepsRef.current = 0;
    goalTriggeredRef.current = false;

    let baseline = null;
    if (userId) {
      try {
        const [profiles, events, stats] = await Promise.all([
          loadMovementProfiles(userId, isGuest),
          loadCoachingEvents(userId, isGuest),
          loadStats(userId, isGuest),
        ]);
        baseline = profiles.find(p => p.exercise === selectedExercise) || null;
        cuePrefsRef.current = computeCuePreferenceScores(events);
        userWeightRef.current = stats.weight || 70;
      } catch {
        // non-fatal
      }
    }

    engineRef.current.reset(selectedExercise, baseline);
    engineRef.current.setPreferredCueScores(cuePrefsRef.current);
    sessionCtrlRef.current.prepare(selectedExercise, selectedGoal, false);
    sessionCtrlRef.current.enterCalibration();
    setAppState('workout');

    try {
      await startCamera();
    } catch (err) {
      console.error('Failed to start camera', err);
      sessionCtrlRef.current.markError();
    }
  };

  const handleBeginScored = (freeMode = false) => {
    sfx.playClick();
    setUnscoredMode(freeMode);
    setIsCalibrating(false);
    setIsPaused(false);
    sessionCtrlRef.current.start(Date.now(), freeMode);
    if (rhythmModeEnabled) rhythmEngine.start();
  };

  const handleTogglePause = () => {
    sfx.playClick();
    setIsPaused(prev => {
      if (!prev) {
        sessionCtrlRef.current.pause();
        if (rhythmModeEnabled) rhythmEngine.stop();
        return true;
      } else {
        sessionCtrlRef.current.resume();
        if (rhythmModeEnabled) rhythmEngine.start();
        return false;
      }
    });
  };

  useEffect(() => {
    if (!command) return;
    if (appState === 'selecting') {
      if (command === 'start_squats') handleStartWorkout('squat', null);
      if (command === 'start_pushups') handleStartWorkout('pushup', null);
      if (command === 'start_plank') handleStartWorkout('plank', null);
      if (command === 'start_jumping_jacks') handleStartWorkout('jumping_jack', null);
    } else if (appState === 'workout' && command === 'finish_workout') {
      finishSession('manual');
    }
  }, [command, appState]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const challengeId = params.get('challenge');
    if (challengeId && appState === 'selecting') {
      loadGhostChallenge(challengeId).then(data => {
        if (data && confirm(`Race against ${data.creatorName}'s ghost (${data.goal} ${data.exercise})?`)) {
          handleStartWorkout(data.exercise as ExerciseType, data.goal, data);
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      });
    }
  }, [appState]);

  const navItems: Array<{ id: AppState; label: string }> = [
    { id: 'selecting', label: 'Dashboard' },
    { id: 'passport', label: 'Passport' },
    { id: 'analytics', label: 'Analytics' },
    { id: 'planner', label: 'Planner' },
    { id: 'guide', label: 'Library' },
  ];

  return (
    <ErrorBoundary>
      <Suspense fallback={<FullScreenLoader />}>
        <div className="flex flex-col min-h-screen bg-transparent font-sans overflow-x-hidden relative z-0">
          <AnimatedBackground paused={appState === 'workout'} />
          <SplashScreen isVisible={isBooting || !authResolved} />
          <div className="noise-overlay" />

          {/* Clean Top Navigation */}
          {appState !== 'auth' && appState !== 'workout' && (
            <nav className="fixed top-0 left-0 right-0 px-4 sm:px-6 py-3 flex justify-between items-center z-50 backdrop-blur-xl bg-[var(--color-bg-base)]/80 border-b border-[var(--color-surface-border)]">
              <button
                onClick={() => { sfx.playClick(); setAppState('selecting'); }}
                className="flex items-center gap-2.5 cursor-pointer"
              >
                <div className="w-9 h-9 bg-lime-500 rounded-xl flex items-center justify-center shadow">
                  <img src="/repcoach-icon.svg" className="w-5 h-5" alt="RepCoach" />
                </div>
                <span className="font-black text-lg tracking-tight text-white hidden sm:inline">
                  RepCoach
                </span>
              </button>

              <div className="hidden md:flex items-center gap-1 bg-slate-900/50 p-1 rounded-xl border border-white/10">
                {navItems.map(item => (
                  <button
                    key={item.id}
                    onClick={() => { sfx.playClick(); setAppState(item.id); }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      appState === item.id
                        ? 'bg-lime-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <button
                onClick={() => {
                  sfx.playClick();
                  setAppState(appState === 'profile' ? 'selecting' : 'profile');
                }}
                className="flex items-center gap-2.5 bg-slate-900/70 hover:bg-slate-800 pl-1.5 pr-3.5 py-1 rounded-full border border-white/10 transition-colors"
              >
                {userPhoto ? (
                  <img src={userPhoto} alt="Profile" className="w-7 h-7 rounded-full object-cover" />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-lime-500 text-slate-950 flex items-center justify-center font-bold text-xs">
                    {username ? username.charAt(0).toUpperCase() : 'U'}
                  </div>
                )}
                <span className="font-semibold text-xs text-white">
                  {appState === 'profile' ? 'Back' : 'Profile'}
                </span>
              </button>
            </nav>
          )}

          {/* Mobile quick nav bar */}
          {appState !== 'auth' && appState !== 'workout' && (
            <div className="md:hidden fixed top-[57px] left-0 right-0 z-40 px-3 py-1.5 flex gap-1.5 overflow-x-auto backdrop-blur-xl bg-[var(--color-bg-base)]/80 border-b border-[var(--color-surface-border)]">
              {navItems.map(item => (
                <button
                  key={item.id}
                  onClick={() => setAppState(item.id)}
                  className={`px-3 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
                    appState === item.id ? 'bg-lime-500 text-slate-950' : 'text-slate-300 bg-white/5'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}

          <AnimatePresence mode="wait">
            {appState === 'auth' && (
              <AuthScreen
                key="auth"
                onLogin={(uid, uname, photo, guest) => {
                  sfx.playClick();
                  setIsGuest(Boolean(guest));
                  setUserId(uid);
                  setUsername(uname);
                  setUserPhoto(photo || null);
                  setAppState('selecting');
                }}
              />
            )}

            {appState === 'selecting' && userId && username && (
              <ExerciseSelector
                key="selecting"
                userId={userId}
                isGuest={isGuest}
                username={username}
                isListening={isListening}
                voiceControlEnabled={voiceControlEnabled}
                onToggleVoiceControl={() => setVoiceControlEnabled(v => !v)}
                rhythmModeEnabled={rhythmModeEnabled}
                onToggleRhythmMode={() => setRhythmModeEnabled(v => !v)}
                onSelect={(ex, selectedGoal) => handleStartWorkout(ex, selectedGoal)}
                onPhotoUpdate={p => setUserPhoto(p)}
                onOpenPassport={() => setAppState('passport')}
                onOpenAnalytics={() => setAppState('analytics')}
                onOpenPlanner={() => setAppState('planner')}
              />
            )}

            {appState === 'passport' && userId && (
              <MovementPassportView
                key="passport"
                userId={userId}
                isGuest={isGuest}
                onStartCalibration={ex => handleStartWorkout(ex, 5)}
              />
            )}

            {appState === 'analytics' && userId && username && (
              <AnalyticsView key="analytics" userId={userId} isGuest={isGuest} username={username} />
            )}

            {appState === 'planner' && userId && (
              <WorkoutPlannerView
                key="planner"
                userId={userId}
                isGuest={isGuest}
                onStartPlanExercise={(ex, target) => handleStartWorkout(ex, target)}
              />
            )}

            {appState === 'guide' && (
              <ExerciseGuide key="guide" onStartExercise={ex => handleStartWorkout(ex, null)} />
            )}

            {appState === 'profile' && userId && username && (
              <UserProfile
                key="profile"
                userId={userId}
                isGuest={isGuest}
                username={username}
                photoURL={userPhoto}
                onLogout={() => {
                  if (!isGuest) auth?.signOut();
                  else {
                    setUserId(null);
                    setUsername(null);
                    setAppState('auth');
                  }
                }}
                onPhotoUpdate={p => setUserPhoto(p)}
              />
            )}

            {appState === 'workout' && (
              <div key="workout" className="fixed inset-0 bg-black z-50">
                <CameraView
                  videoRef={videoRef}
                  canvasRef={canvasRef}
                  isLoaded={isLoaded}
                  error={cameraError}
                  isFrontFacing={isFrontFacing}
                  cameraCount={cameraCount}
                  onToggleCamera={toggleCamera}
                />

                {isLoaded && (
                  <>
                    {showArAvatar && <ARAvatar landmarks={landmarks} />}
                    <WorkoutHUD
                      exercise={exercise}
                      repCount={repCount}
                      holdSeconds={holdSeconds}
                      holdBreakdown={exercise === 'plank' ? engineRef.current.getHoldBreakdown() : undefined}
                      phase={phase}
                      errors={errors}
                      formScore={formScore}
                      confidence={confidence}
                      trackingTier={trackingTier}
                      streak={engineRef.current.getCurrentStreak()}
                      goal={goal}
                      power={power}
                      activeCue={activeCue}
                      ghostData={ghostData}
                      elapsedSeconds={elapsedSeconds}
                      isPaused={isPaused}
                      onTogglePause={handleTogglePause}
                      showSkeleton={showSkeleton}
                      onToggleSkeleton={() => {
                        setShowSkeleton(v => {
                          const n = !v;
                          updateAppSetting('showSkeletonOverlay', n);
                          return n;
                        });
                      }}
                      showArAvatar={showArAvatar}
                      onToggleArAvatar={() => {
                        setShowArAvatar(v => {
                          const n = !v;
                          updateAppSetting('showArAvatar', n);
                          return n;
                        });
                      }}
                      isCalibrating={isCalibrating}
                      unscoredMode={unscoredMode}
                      onBeginScored={handleBeginScored}
                      voiceControlEnabled={voiceControlEnabled}
                      onToggleVoiceControl={() => setVoiceControlEnabled(v => !v)}
                      rhythmModeEnabled={rhythmModeEnabled}
                      rhythmRating={rhythmRating}
                      onEndSession={() => finishSession('manual')}
                    />
                  </>
                )}
              </div>
            )}

            {appState === 'summary' && userId && username && completedSession && (
              <SessionSummary
                key="summary"
                userId={userId}
                isGuest={isGuest}
                username={username}
                session={completedSession}
                bestRepFrames={bestRepFrames}
                repTimestamps={repTimestampsRef.current}
                onRestart={() => setAppState('selecting')}
                onOpenAnalytics={() => setAppState('analytics')}
              />
            )}
          </AnimatePresence>

          {appState !== 'workout' && (
            <footer className="w-full py-6 text-center text-slate-500 text-xs mt-auto relative z-10 border-t border-[var(--color-surface-border)]">
              <p>RepCoach — Personal Movement Intelligence. Observational fitness coaching, not a medical device.</p>
              <div className="flex justify-center gap-4 mt-2">
                <button onClick={() => setLegalModal('privacy')} className="hover:text-lime-400">Privacy Policy</button>
                <span>•</span>
                <button onClick={() => setLegalModal('terms')} className="hover:text-lime-400">Terms of Service</button>
              </div>
            </footer>
          )}

          {legalModal && (
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
              <div className="surface-float border border-white/10 w-full max-w-2xl rounded-2xl p-6 max-h-[80vh] overflow-y-auto space-y-4">
                <h2 className="text-xl font-bold text-white">
                  {legalModal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
                </h2>
                <div className="text-slate-300 text-sm space-y-3 leading-relaxed">
                  {legalModal === 'privacy' ? (
                    <>
                      <p><strong>1. Local-First Pose Processing:</strong> Core pose estimation, repetition tracking, confidence assessment, Rep Forensics, and Movement Passport calculations run locally in your browser. Camera frames never leave your device during normal tracking.</p>
                      <p><strong>2. Explicit Consent for External AI:</strong> Sending a camera snapshot or attachment to the server-side AI endpoints (/api/vision-coach or /api/coach) requires explicit user opt-in. Images are not persisted by RepCoach.</p>
                      <p><strong>3. Data Control:</strong> You can export all recorded data as JSON or permanently delete your cloud/local records at any time from Profile → Privacy & Data Controls.</p>
                    </>
                  ) : (
                    <>
                      <p><strong>1. Observational Fitness Tool:</strong> RepCoach is an educational and observational fitness coaching platform, not a medical diagnostic device.</p>
                      <p><strong>2. Stop on Discomfort:</strong> Never ignore pain, dizziness, chest discomfort, or unusual symptoms. Consult a qualified healthcare professional before starting an exercise program.</p>
                      <p><strong>3. Accuracy Limitations:</strong> Computer vision measurements depend on camera angle, lighting, framing, and occlusion. Low-confidence observations are labeled Uncertain or Not Assessed rather than penalized.</p>
                    </>
                  )}
                </div>
                <button
                  onClick={() => setLegalModal(null)}
                  className="w-full bg-lime-500 hover:bg-lime-400 text-slate-950 font-bold py-2.5 rounded-xl"
                >
                  Close
                </button>
              </div>
            </div>
          )}

          {appState !== 'workout' && <AICoachChat userId={userId} isGuest={isGuest} />}
        </div>
      </Suspense>
    </ErrorBoundary>
  );
}

export default App;
