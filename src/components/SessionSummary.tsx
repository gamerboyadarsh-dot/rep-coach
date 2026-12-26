import { useEffect, useState, useRef } from 'react';
import {
  Trophy,
  Activity,
  Medal,
  ArrowRight,
  CheckCircle2,
  XOctagon,
  Timer,
  Flame,
  Share2,
  Download,
  Search,
  Sparkles,
  HelpCircle,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { sfx } from '../lib/sounds';
import {
  loadMovementProfiles,
  persistMovementProfile,
  saveDetailedSession,
  updateSessionNotes,
  type Badge,
} from '../lib/achievements';
import { getAppSettings } from '../lib/settings';
import { buildMovementBaseline } from '../lib/movement/passport';
import { generateExportableMovementReport } from '../lib/movement/analytics';
import { saveGhostChallenge } from '../lib/ghostChallenges';
import type { RepForensicRecord, WorkoutSessionRecord } from '../lib/movement/types';
import { PRCelebration } from './PRCelebration';
import { RepForensicsModal } from './RepForensicsModal';

function formatDuration(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

interface Props {
  userId: string;
  isGuest: boolean;
  username: string;
  session: WorkoutSessionRecord;
  bestRepFrames?: string[];
  repTimestamps?: number[];
  onRestart: () => void;
  onOpenAnalytics: () => void;
}

function HighlightReplay({ frames }: { frames: string[] }) {
  const [frameIndex, setFrameIndex] = useState(0);

  useEffect(() => {
    if (!frames || frames.length === 0) return;
    const interval = window.setInterval(() => {
      setFrameIndex(i => (i + 1) % frames.length);
    }, 130);
    return () => window.clearInterval(interval);
  }, [frames]);

  if (!frames || frames.length === 0) return null;

  return (
    <div className="surface-raised p-4 text-center mb-8">
      <div className="text-meta mb-2">Optional Local Replay — Best Rep (Never Uploaded)</div>
      <div className="relative w-full max-w-md mx-auto aspect-video rounded-xl overflow-hidden border border-white/10 bg-black">
        <img src={frames[frameIndex]} className="w-full h-full object-contain" alt="Local replay frame" />
      </div>
    </div>
  );
}

export function SessionSummary({
  userId,
  isGuest,
  username,
  session,
  bestRepFrames,
  repTimestamps,
  onRestart,
  onOpenAnalytics,
}: Props) {
  const [unlockedBadges, setUnlockedBadges] = useState<Badge[]>([]);
  const [sessionCalories, setSessionCalories] = useState<number>(session.calories);
  const [isNewPR, setIsNewPR] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [inspectedRep, setInspectedRep] = useState<RepForensicRecord | null>(null);
  const [baselineUpdated, setBaselineUpdated] = useState(false);
  const [notes, setNotes] = useState(session.notes || '');
  const [notesSaved, setNotesSaved] = useState(false);
  const directTone = getAppSettings().coachPersonality === 'drill_sergeant';

  const hasProcessed = useRef(false);
  const isHold = session.trackingMode === 'hold';

  useEffect(() => {
    if (hasProcessed.current) return;
    hasProcessed.current = true;
    sfx.playCombo();

    if (session.reps === 0) return;

    (async () => {
      const result = await saveDetailedSession(userId, isGuest, session);
      setUnlockedBadges(result.badges);
      setSessionCalories(result.calories);
      setIsNewPR(result.isNewPR);

      if (!result.cloudSynced && result.cloudError) {
        setSaveError(
          result.cloudError === 'permission-denied'
            ? 'Session saved locally, but Firestore denied cloud sync. Deploy firestore.rules in Firebase Console.'
            : `Session saved locally, but cloud sync failed (${result.cloudError}).`
        );
      }

      // Automatically update Movement Passport baseline when enough confident reps exist
      if (!isHold && session.repRecords.filter(r => r.trackingTier !== 'NOT_ASSESSED').length >= 3) {
        try {
          const profiles = await loadMovementProfiles(userId, isGuest);
          const existing = profiles.find(p => p.exercise === session.exercise) || null;
          const next = buildMovementBaseline(
            session.exercise,
            session.repRecords,
            session.cameraView || 'front',
            session.aspectRatio || 16 / 9,
            existing
          );
          if (next) {
            await persistMovementProfile(userId, isGuest, next);
            setBaselineUpdated(true);
          }
        } catch {
          // non-fatal
        }
      }

      if (result.badges.length > 0 || result.isNewPR || session.formScore >= 85) {
        confetti({
          particleCount: 65,
          spread: 65,
          origin: { y: 0.7 },
          colors: ['#84cc16', '#22d3ee', '#eab308'],
        });
      }
    })();
  }, [userId, isGuest, session, isHold]);

  const handleShare = async () => {
    if (isSharing) return;
    sfx.playClick();
    setIsSharing(true);

    let challengeUrl = window.location.origin;
    if (!isGuest && repTimestamps && repTimestamps.length > 0) {
      const ghostId = await saveGhostChallenge({
        creatorName: username,
        exercise: session.exercise,
        goal: session.reps,
        timestamps: repTimestamps,
      });
      if (ghostId) {
        challengeUrl = `${window.location.origin}?challenge=${ghostId}`;
      }
    }

    const metricLabel = isHold ? `Hold: ${session.reps}s` : `Reps: ${session.reps}`;
    const text = `RepCoach | ${session.exercise.replace(/_/g, ' ').toUpperCase()} | ${metricLabel} | Quality: ${session.formScore}% | ${challengeUrl}`;
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
    setIsSharing(false);
  };

  const handleExport = () => {
    const md = generateExportableMovementReport({
      username,
      sessions: [session],
      baselines: [],
      coachingEvents: session.coachingEvents,
      selectedSession: session,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `repcoach-session-${session.exercise}-${new Date(session.endedAt).toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const scoreColor =
    session.formScore >= 80 ? 'text-lime-400' : session.formScore >= 55 ? 'text-amber-400' : 'text-red-400';

  return (
    <div className="flex flex-col items-center min-h-screen pt-24 pb-16 px-4 sm:px-6 relative z-10 w-full max-w-4xl mx-auto">
      <div className="surface-hero p-6 sm:p-10 w-full">
        <PRCelebration isNewPR={isNewPR} value={String(session.reps)} />

        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-lime-500/15 border border-lime-500/30 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <Medal className="w-8 h-8 text-lime-400" />
          </div>
          <h1 className="text-display text-white mb-2">Session Complete, {username}</h1>
          <p className="text-body">
            {session.exercise.replace(/_/g, ' ')} • Completed via{' '}
            <span className="text-white font-semibold">{session.completionReason.replace(/_/g, ' ')}</span>
            {baselineUpdated && ' • Movement Passport baseline updated'}
          </p>
          {session.reps > 0 && (
            <p className="text-xs text-lime-400/90 mt-2 font-medium">
              {directTone
                ? session.formScore >= 85
                  ? 'Sharp work. Keep that standard on the next session.'
                  : 'Tighten up the flagged deviations before adding volume.'
                : session.formScore >= 85
                ? 'Steady, controlled session — nice consistency.'
                : 'Good effort. Focus on one coaching cue at a time next session.'}
            </p>
          )}
        </div>

        {saveError && (
          <div className="mb-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
            {saveError}
          </div>
        )}

        {unlockedBadges.length > 0 && (
          <div className="mb-6 p-4 rounded-2xl bg-lime-500/10 border border-lime-500/25">
            <div className="text-meta text-lime-400 mb-2 flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5" /> Badges Unlocked
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {unlockedBadges.map(b => (
                <div key={b.id} className="flex items-center gap-3 p-3 rounded-xl bg-slate-900/60 border border-white/10">
                  <span className="text-2xl">{b.icon}</span>
                  <div>
                    <div className="font-bold text-white text-sm">{b.title}</div>
                    <div className="text-xs text-slate-400">{b.description}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Core KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
          <div className="surface-float p-4 text-center">
            <div className="text-meta mb-1 flex items-center justify-center gap-1">
              <Activity className="w-3.5 h-3.5 text-lime-400" /> {isHold ? 'Hold Time' : 'Reps'}
            </div>
            <div className="text-3xl font-black text-white">{isHold ? `${session.reps}s` : session.reps}</div>
          </div>
          <div className="surface-float p-4 text-center">
            <div className="text-meta mb-1 flex items-center justify-center gap-1">
              <CheckCircle2 className={`w-3.5 h-3.5 ${scoreColor}`} /> Assessed Quality
            </div>
            <div className={`text-3xl font-black ${scoreColor}`}>{session.formScore}%</div>
          </div>
          <div className="surface-float p-4 text-center">
            <div className="text-meta mb-1 flex items-center justify-center gap-1">
              <Timer className="w-3.5 h-3.5 text-sky-400" /> Active Time
            </div>
            <div className="text-3xl font-black text-white">{formatDuration(session.durationSeconds)}</div>
            {session.pauseDurationMs > 0 && (
              <div className="text-[10px] text-slate-400 mt-0.5">Paused {formatDuration(Math.round(session.pauseDurationMs / 1000))}</div>
            )}
          </div>
          <div className="surface-float p-4 text-center">
            <div className="text-meta mb-1 flex items-center justify-center gap-1">
              <Flame className="w-3.5 h-3.5 text-orange-400" /> Consistency / Est. Cals
            </div>
            <div className="text-2xl font-black text-white">
              {session.consistencyIndex !== null ? `${session.consistencyIndex}` : '—'}
              <span className="text-xs font-medium text-slate-400"> / {sessionCalories} kcal</span>
            </div>
          </div>
        </div>

        {/* Plank Isometric Breakdown */}
        {isHold && session.holdBreakdown && (
          <div className="surface-raised p-5 mb-8">
            <div className="text-meta mb-3">Isometric Hold Breakdown (Tracked Separately from Reps)</div>
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-xl bg-lime-500/10 border border-lime-500/20">
                <div className="text-xl font-bold text-lime-400">{Math.round(session.holdBreakdown.acceptableAlignmentMs / 1000)}s</div>
                <div className="text-xs text-slate-300">Acceptable Alignment</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
                <div className="text-xl font-bold text-amber-400">{Math.round(session.holdBreakdown.deviationMs / 1000)}s</div>
                <div className="text-xs text-slate-300">Deviation Observed</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-500/10 border border-slate-500/20">
                <div className="text-xl font-bold text-slate-300">{Math.round(session.holdBreakdown.insufficientConfidenceMs / 1000)}s</div>
                <div className="text-xs text-slate-300">Insufficient Confidence</div>
              </div>
            </div>
          </div>
        )}

        {/* Local Replay */}
        {bestRepFrames && bestRepFrames.length > 0 && <HighlightReplay frames={bestRepFrames} />}

        {/* Coaching Loop Events */}
        {session.coachingEvents.length > 0 && (
          <div className="surface-raised p-5 mb-8 space-y-2.5">
            <div className="text-meta flex items-center gap-1.5 text-lime-400">
              <Sparkles className="w-3.5 h-3.5" /> Adaptive Coaching Response Observations
            </div>
            {session.coachingEvents.map(ev => (
              <div key={ev.id} className="p-3 rounded-xl bg-slate-900/50 border border-white/10 text-xs text-slate-300">
                <div className="font-bold text-white mb-0.5">
                  "{ev.cueLabel}" — <span className="uppercase text-lime-400">{ev.outcome.replace(/_/g, ' ')}</span>
                </div>
                <p>{ev.summary}</p>
              </div>
            ))}
          </div>
        )}

        {/* Rep Forensics Table */}
        {session.repRecords.length > 0 && (
          <div className="surface-raised overflow-hidden mb-8">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <span className="text-meta">Repetition Forensics (click a row to inspect)</span>
              <span className="text-xs text-slate-400">
                {session.assessedReps} assessed • {session.uncertainReps} uncertain/unassessed
              </span>
            </div>
            <div className="max-h-[280px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900/80 sticky top-0 text-slate-400 uppercase">
                  <tr>
                    <th className="py-2.5 px-4">Rep</th>
                    <th className="py-2.5 px-4">Assessment</th>
                    <th className="py-2.5 px-4">ROM</th>
                    <th className="py-2.5 px-4">Conf</th>
                    <th className="py-2.5 px-4 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {session.repRecords.map(rep => (
                    <tr
                      key={rep.id}
                      onClick={() => setInspectedRep(rep)}
                      className="hover:bg-white/5 cursor-pointer"
                    >
                      <td className="py-2.5 px-4 font-bold text-white">#{rep.repNumber}</td>
                      <td className="py-2.5 px-4">
                        {rep.status === 'optimal' ? (
                          <span className="text-lime-400 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Optimal</span>
                        ) : rep.status === 'deviation_observed' ? (
                          <span className="text-amber-400 flex items-center gap-1"><XOctagon className="w-3.5 h-3.5" /> {rep.observations[0]?.label || 'Deviation'}</span>
                        ) : (
                          <span className="text-slate-400 flex items-center gap-1"><HelpCircle className="w-3.5 h-3.5" /> {rep.status.replace(/_/g, ' ')}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-slate-300">{rep.romDeg !== undefined ? `${rep.romDeg}°` : '—'}</td>
                      <td className="py-2.5 px-4 text-slate-300">{rep.confidenceScore}%</td>
                      <td className="py-2.5 px-4 text-right text-lime-400">
                        <Search className="w-3.5 h-3.5 inline" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Optional Session Notes */}
        <div className="surface-raised p-5 mb-8">
          <div className="flex items-center justify-between mb-2">
            <label htmlFor="session-notes" className="text-meta">Session Notes (Optional)</label>
            {notesSaved && <span className="text-[11px] font-semibold text-lime-400">Saved</span>}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="session-notes"
              type="text"
              maxLength={2000}
              value={notes}
              onChange={e => { setNotes(e.target.value); setNotesSaved(false); }}
              placeholder="e.g., Camera slightly further left, felt steady on descent"
              className="flex-1 bg-slate-900 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white"
            />
            <button
              onClick={async () => {
                await updateSessionNotes(userId, isGuest, session.id, notes);
                setNotesSaved(true);
              }}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-white"
            >
              Save Note
            </button>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            onClick={handleExport}
            className="surface-float border border-white/15 hover:border-lime-400/50 text-white font-semibold py-3 px-5 rounded-xl flex items-center justify-center gap-2 text-sm"
          >
            <Download className="w-4 h-4 text-lime-400" /> Export Report
          </button>
          <button
            onClick={handleShare}
            disabled={isSharing}
            className="surface-float border border-white/15 hover:border-sky-400/50 text-white font-semibold py-3 px-5 rounded-xl flex items-center justify-center gap-2 text-sm"
          >
            <Share2 className="w-4 h-4 text-sky-400" />
            {copied ? 'Copied!' : isGuest ? 'Copy Summary' : 'Copy Ghost Link'}
          </button>
          <button
            onClick={onOpenAnalytics}
            className="surface-float border border-white/15 hover:border-white/30 text-white font-semibold py-3 px-5 rounded-xl text-sm"
          >
            Full Analytics
          </button>
          <button
            onClick={() => { sfx.playClick(); onRestart(); }}
            className="flex-1 bg-lime-500 hover:bg-lime-400 text-slate-950 font-bold py-3 px-6 rounded-xl flex items-center justify-center gap-2 text-sm"
          >
            Done <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {inspectedRep && <RepForensicsModal rep={inspectedRep} onClose={() => setInspectedRep(null)} />}
    </div>
  );
}
