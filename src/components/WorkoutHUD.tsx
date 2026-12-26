import { useEffect, useState } from 'react';
import {
  Activity,
  Flame,
  Volume2,
  VolumeX,
  Ghost,
  Mic,
  MicOff,
  Pause,
  Play,
  Eye,
  EyeOff,
  Box,
} from 'lucide-react';
import { FormFeedback } from './FormFeedback';
import { sfx } from '../lib/sounds';
import { getAppSettings } from '../lib/settings';
import { getExerciseDefinition } from '../lib/movement/exercises';
import type { GhostData } from '../lib/ghostChallenges';
import type {
  ExerciseCueDefinition,
  ExerciseType,
  HoldBreakdown,
  LandmarkConfidenceReport,
  RepPhase,
  TrackingQualityTier,
} from '../lib/movement/types';

interface Props {
  exercise: ExerciseType;
  repCount: number;
  holdSeconds: number;
  holdBreakdown?: HoldBreakdown;
  phase: RepPhase;
  errors: string[];
  formScore: number;
  confidence: LandmarkConfidenceReport | null;
  trackingTier: TrackingQualityTier;
  streak: number;
  goal: number | null;
  power?: number;
  activeCue?: ExerciseCueDefinition | null;
  ghostData?: GhostData | null;
  elapsedSeconds: number;
  isPaused: boolean;
  onTogglePause: () => void;
  showSkeleton: boolean;
  onToggleSkeleton: () => void;
  showArAvatar: boolean;
  onToggleArAvatar: () => void;
  isCalibrating: boolean;
  unscoredMode: boolean;
  onBeginScored: (unscored?: boolean) => void;
  voiceControlEnabled?: boolean;
  onToggleVoiceControl?: () => void;
  rhythmModeEnabled?: boolean;
  rhythmRating?: 'PERFECT' | 'GOOD' | 'MISS' | null;
  onEndSession: () => void;
}

export function WorkoutHUD({
  exercise,
  repCount,
  holdSeconds,
  holdBreakdown,
  phase,
  errors,
  formScore,
  confidence,
  trackingTier,
  streak,
  goal,
  power = 0,
  activeCue,
  ghostData,
  elapsedSeconds,
  isPaused,
  onTogglePause,
  showSkeleton,
  onToggleSkeleton,
  showArAvatar,
  onToggleArAvatar,
  isCalibrating,
  unscoredMode,
  onBeginScored,
  voiceControlEnabled = false,
  onToggleVoiceControl,
  rhythmModeEnabled = false,
  rhythmRating = null,
  onEndSession,
}: Props) {
  const def = getExerciseDefinition(exercise);
  const isHold = def.trackingMode === 'hold';
  const displayPrimary = isHold ? holdSeconds : repCount;

  const [prevValue, setPrevValue] = useState(displayPrimary);
  const [flash, setFlash] = useState(false);
  const [voiceOn, setVoiceOn] = useState(() => sfx.isVoiceEnabled());
  const [ghostRepCount, setGhostRepCount] = useState(0);

  useEffect(() => {
    if (!ghostData || isPaused || isCalibrating) return;
    const elapsedMs = elapsedSeconds * 1000;
    let count = 0;
    for (const ts of ghostData.timestamps) {
      if (elapsedMs >= ts) count++;
      else break;
    }
    setGhostRepCount(count);
  }, [ghostData, elapsedSeconds, isPaused, isCalibrating]);

  useEffect(() => {
    if (isCalibrating || isPaused) return;
    if (displayPrimary > prevValue) {
      if (!isHold) {
        setFlash(true);
        sfx.playRepComplete();
        setTimeout(() => setFlash(false), 260);
      }
      if (voiceOn) {
        const directTone = getAppSettings().coachPersonality === 'drill_sergeant';
        if (goal && displayPrimary === goal) {
          sfx.speakCue(directTone ? 'Target hit. Finish strong!' : 'Goal reached. Great work.');
        } else if (!isHold && displayPrimary % 5 === 0) {
          sfx.speakCue(directTone ? `${displayPrimary}! Keep pushing!` : `${displayPrimary}`);
        } else if (isHold && displayPrimary > 0 && displayPrimary % 15 === 0) {
          sfx.speakCue(directTone ? `${displayPrimary} seconds. Stay solid!` : `${displayPrimary} seconds`);
        }
      }
      setPrevValue(displayPrimary);
    }
  }, [displayPrimary, prevValue, isHold, isCalibrating, isPaused, voiceOn, goal]);

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    sfx.setVoiceEnabled(next);
    sfx.playClick();
  };

  const progress = goal ? Math.min(100, (displayPrimary / goal) * 100) : null;
  const confScore = confidence?.score ?? 0;

  const tierStyle =
    trackingTier === 'GOOD_TRACKING'
      ? 'text-lime-300 border-lime-400/40 bg-lime-950/60'
      : trackingTier === 'LIMITED_TRACKING'
      ? 'text-amber-300 border-amber-400/40 bg-amber-950/60'
      : 'text-red-300 border-red-400/40 bg-red-950/60';

  const tierLabel =
    trackingTier === 'GOOD_TRACKING'
      ? 'Good Tracking'
      : trackingTier === 'LIMITED_TRACKING'
      ? 'Limited Tracking'
      : 'Not Assessed';

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="live-workout-shell absolute inset-0 z-50 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
      {/* Top Bar */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap justify-between items-start gap-2">
          <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
            <div className="surface-float rounded-full px-4 py-1.5 flex items-center gap-2">
              <span className="text-xs font-bold text-white uppercase tracking-wide">{def.shortName}</span>
              <span className="text-[11px] font-mono text-slate-300">{formatTimer(elapsedSeconds)}</span>
            </div>

            <div className={`rounded-full px-3.5 py-1.5 border text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 backdrop-blur-md ${tierStyle}`}>
              <Activity className="w-3.5 h-3.5" />
              {tierLabel} ({confScore}%)
            </div>

            {unscoredMode && (
              <span className="rounded-full px-3 py-1 bg-slate-900/80 border border-white/20 text-[10px] uppercase font-bold text-slate-200">
                Unscored Mode
              </span>
            )}

            {streak > 1 && !isHold && (
              <div className="surface-float rounded-full px-3.5 py-1.5 border border-orange-500/40 flex items-center gap-1.5 text-orange-300 text-xs font-bold">
                <Flame className="w-3.5 h-3.5" /> {streak}x Streak
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
            <button
              onClick={onToggleSkeleton}
              aria-label={showSkeleton ? 'Hide skeleton overlay' : 'Show skeleton overlay'}
              title="Toggle skeleton overlay"
              className={`surface-float rounded-full p-2.5 border ${showSkeleton ? 'border-lime-400/50 text-lime-300' : 'border-white/10 text-slate-300'}`}
            >
              {showSkeleton ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>
            <button
              onClick={onToggleArAvatar}
              aria-label={showArAvatar ? 'Hide 3D avatar' : 'Show 3D avatar'}
              title="Toggle optional 3D skeleton avatar"
              className={`surface-float rounded-full p-2.5 border ${showArAvatar ? 'border-sky-400/50 text-sky-300' : 'border-white/10 text-slate-300'}`}
            >
              <Box className="w-4 h-4" />
            </button>
            {onToggleVoiceControl && (
              <button
                onClick={onToggleVoiceControl}
                aria-label="Toggle voice commands"
                className={`surface-float rounded-full p-2.5 border ${voiceControlEnabled ? 'border-lime-400/50 text-lime-300' : 'border-white/10 text-slate-300'}`}
              >
                {voiceControlEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              </button>
            )}
            <button
              onClick={toggleVoice}
              aria-label={voiceOn ? 'Mute spoken coaching' : 'Enable spoken coaching'}
              className="surface-float rounded-full p-2.5 border border-white/10 text-slate-200 hover:text-white"
            >
              {voiceOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 opacity-60" />}
            </button>
            {!isCalibrating && (
              <button
                onClick={onTogglePause}
                aria-label={isPaused ? 'Resume workout' : 'Pause workout'}
                className="surface-float rounded-full px-4 py-2 border border-white/15 text-xs font-bold text-white flex items-center gap-1.5"
              >
                {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                {isPaused ? 'Resume' : 'Pause'}
              </button>
            )}
            <button
              onClick={() => { sfx.playClick(); onEndSession(); }}
              className="rounded-full px-4 py-2 bg-red-600/90 hover:bg-red-500 text-white text-xs font-bold uppercase tracking-wider shadow-lg"
            >
              End
            </button>
          </div>
        </div>

        {/* Live Feedback / Cue Strip */}
        {!isCalibrating && !isPaused && (
          <FormFeedback
            errors={errors}
            trackingTier={trackingTier}
            activeCue={activeCue?.shortCue}
          />
        )}

        {rhythmModeEnabled && rhythmRating && !isCalibrating && (
          <div className="mx-auto mt-1 text-2xl font-black tracking-widest text-lime-300 drop-shadow-lg">
            {rhythmRating}!
          </div>
        )}
      </div>

      {/* Camera Readiness Calibration Overlay */}
      {isCalibrating && (
        <div className="mx-auto my-auto max-w-md w-full surface-float p-6 rounded-2xl border border-white/15 pointer-events-auto text-center space-y-4">
          <div className="text-xs font-bold uppercase tracking-widest text-lime-400">
            Camera Readiness Check
          </div>
          <h2 className="text-xl font-bold text-white">{def.name}</h2>
          <p className="text-xs text-slate-300 leading-relaxed">{def.viewInstructions}</p>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 rounded-xl bg-black/35 border border-white/10">
              <div className="text-[10px] text-slate-400 uppercase">Coverage</div>
              <div className="text-lg font-bold text-white">{confidence?.bodyCoveragePct ?? 0}%</div>
            </div>
            <div className="p-2.5 rounded-xl bg-black/35 border border-white/10">
              <div className="text-[10px] text-slate-400 uppercase">Confidence</div>
              <div className="text-lg font-bold text-white">{confScore}%</div>
            </div>
            <div className="p-2.5 rounded-xl bg-black/35 border border-white/10">
              <div className="text-[10px] text-slate-400 uppercase">View</div>
              <div className="text-lg font-bold text-white capitalize">{confidence?.cameraViewEstimate ?? '—'}</div>
            </div>
          </div>

          {confidence && confidence.guidance.length > 0 && (
            <ul className="text-left text-xs text-amber-200 bg-amber-950/50 border border-amber-400/30 rounded-xl p-3 space-y-1 list-disc list-inside">
              {confidence.guidance.map((g, i) => (
                <li key={i}>{g}</li>
              ))}
            </ul>
          )}

          <div className="flex flex-col gap-2">
            <button
              onClick={() => onBeginScored(false)}
              disabled={!confidence?.readyToScore}
              className="w-full py-3 rounded-xl font-bold text-sm bg-lime-500 hover:bg-lime-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 transition-colors"
            >
              {confidence?.readyToScore ? 'Ready — Start Scored Session' : 'Waiting for Clear Tracking…'}
            </button>
            <button
              onClick={() => onBeginScored(true)}
              className="w-full py-2 rounded-xl text-xs font-semibold text-slate-300 hover:text-white border border-white/15 hover:bg-white/5"
            >
              Start Unscored Practice Anyway
            </button>
          </div>
        </div>
      )}

      {/* Paused Overlay */}
      {isPaused && !isCalibrating && (
        <div className="mx-auto my-auto surface-float px-8 py-6 rounded-2xl border border-white/15 text-center pointer-events-auto">
          <div className="text-xl font-bold text-white mb-2">Session Paused</div>
          <p className="text-xs text-slate-300 mb-4">Pause time is tracked separately from active workout duration.</p>
          <button
            onClick={onTogglePause}
            className="px-6 py-2.5 rounded-xl bg-lime-500 hover:bg-lime-400 text-slate-950 font-bold text-sm"
          >
            Resume Session
          </button>
        </div>
      )}

      {/* Bottom Telemetry Strip */}
      <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-end gap-3">
        {/* Counter Card */}
        <div className="surface-float p-4 sm:p-5 rounded-2xl min-w-[165px] sm:min-w-[215px] pointer-events-auto">
          <div className="text-[10px] uppercase tracking-widest text-slate-300 font-bold mb-1">
            {isHold ? 'Plank Hold Duration' : 'Repetitions'}
          </div>
          <div className="flex items-baseline gap-2">
            <span className={`text-5xl sm:text-6xl font-black tracking-tight transition-transform ${flash ? 'scale-110 text-lime-300' : 'text-white'}`}>
              {isHold ? `${displayPrimary}s` : displayPrimary}
            </span>
            {goal && (
              <span className="text-xl font-bold text-slate-400">/ {isHold ? `${goal}s` : goal}</span>
            )}
          </div>
          {progress !== null && (
            <div className="mt-2.5 space-y-1.5">
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full bg-lime-400 transition-all duration-300" style={{ width: `${progress}%` }} />
              </div>
              {ghostData && (
                <div className="w-full h-2 rounded-full bg-white/10 relative overflow-hidden">
                  <div
                    className="h-full bg-purple-400 transition-all duration-300"
                    style={{ width: `${Math.min(100, (ghostRepCount / ghostData.goal) * 100)}%` }}
                  />
                  <Ghost className="w-3 h-3 text-purple-200 absolute -top-0.5 right-1" />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Metrics Card */}
        <div className="surface-float p-4 sm:p-5 rounded-2xl flex-1 sm:flex-none sm:min-w-[300px] pointer-events-auto">
          <div className="flex justify-between gap-4">
            <div>
              <div className="text-[10px] uppercase tracking-widest text-slate-300 font-bold">
                {unscoredMode ? 'Mode' : 'Assessed Quality'}
              </div>
              <div className="text-2xl sm:text-3xl font-black text-lime-300">
                {unscoredMode ? 'Free' : `${formScore}%`}
              </div>
            </div>
            {isHold && holdBreakdown ? (
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-widest text-slate-300 font-bold">Aligned / Dev</div>
                <div className="text-lg font-bold text-white">
                  {Math.round(holdBreakdown.acceptableAlignmentMs / 1000)}s / {Math.round(holdBreakdown.deviationMs / 1000)}s
                </div>
              </div>
            ) : (
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-widest text-slate-300 font-bold">Phase</div>
                <div className="text-lg font-bold text-sky-300 uppercase">{phase}</div>
              </div>
            )}
            {!isHold && power > 0 && (
              <div className="text-right hidden sm:block">
                <div className="text-[10px] uppercase tracking-widest text-slate-300 font-bold">Tempo Score</div>
                <div className="text-2xl font-black text-orange-300">{power}</div>
              </div>
            )}
          </div>
          {confidence?.guidance && confidence.guidance.length > 0 && !isCalibrating && (
            <div className="mt-2 pt-2 border-t border-white/10 text-[11px] text-amber-200 truncate">
              {confidence.guidance[0]}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
