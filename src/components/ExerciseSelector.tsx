import { useState, useEffect } from 'react';
import {
  Activity,
  Flame,
  Target,
  TrendingUp,
  History,
  Zap,
  Mic,
  MicOff,
  Fingerprint,
  Calendar,
  BarChart3,
  Play,
} from 'lucide-react';
import { sfx } from '../lib/sounds';
import {
  loadDetailedSessions,
  loadMovementProfiles,
  loadStats,
  getRankFromXP,
  type WorkoutSession,
} from '../lib/achievements';
import { EXERCISE_LIST } from '../lib/movement/exercises';
import type { ExerciseType, MovementBaseline } from '../lib/movement/types';
import { MuscleHeatmap } from './MuscleHeatmap';
import { SkeletonBlock, LoadingBoundary } from './Skeleton';
import { CountUpNumber } from './CountUpNumber';
import { SegmentedControl } from './SegmentedControl';

interface Props {
  userId: string;
  isGuest: boolean;
  username: string;
  onSelect: (exercise: ExerciseType, goal: number | null) => void;
  onPhotoUpdate?: (photo: string) => void;
  onOpenPassport: () => void;
  onOpenAnalytics: () => void;
  onOpenPlanner: () => void;
  isListening?: boolean;
  voiceControlEnabled?: boolean;
  onToggleVoiceControl?: () => void;
  rhythmModeEnabled?: boolean;
  onToggleRhythmMode?: () => void;
}

export function ExerciseSelector({
  userId,
  isGuest,
  username,
  onSelect,
  onPhotoUpdate,
  onOpenPassport,
  onOpenAnalytics,
  onOpenPlanner,
  isListening = false,
  voiceControlEnabled = false,
  onToggleVoiceControl,
  rhythmModeEnabled = false,
  onToggleRhythmMode,
}: Props) {
  const [lifetimeReps, setLifetimeReps] = useState(0);
  const [streak, setStreak] = useState(0);
  const [goal, setGoal] = useState<number | null>(null);
  const [recentWorkouts, setRecentWorkouts] = useState<WorkoutSession[]>([]);
  const [totalCalories, setTotalCalories] = useState(0);
  const [xp, setXp] = useState(0);
  const [chartData, setChartData] = useState<{ day: string; reps: number; calories: number }[]>([]);
  const [chartMode, setChartMode] = useState<'reps' | 'calories'>('reps');
  const [profilePicture, setProfilePicture] = useState<string | null>(null);
  const [baselines, setBaselines] = useState<MovementBaseline[]>([]);
  const [avgConsistency, setAvgConsistency] = useState<number | null>(null);
  const [isLoadingStats, setIsLoadingStats] = useState(true);

  const rank = getRankFromXP(xp);

  useEffect(() => {
    sfx.init();
    async function fetchAll() {
      setIsLoadingStats(true);
      try {
        const [stats, detailed, profiles] = await Promise.all([
          loadStats(userId, isGuest),
          loadDetailedSessions(userId, isGuest),
          loadMovementProfiles(userId, isGuest),
        ]);
        setLifetimeReps(stats.totalReps || 0);
        setStreak(stats.currentDailyStreak || 0);
        setXp(stats.xp || 0);
        setBaselines(profiles);
        if (stats.profilePicture) {
          setProfilePicture(stats.profilePicture);
          onPhotoUpdate?.(stats.profilePicture);
        }

        const history: WorkoutSession[] =
          detailed.length > 0
            ? detailed.map(d => ({
                id: d.id,
                date: d.endedAt,
                exercise: d.exercise,
                reps: d.reps,
                formScore: d.formScore,
                calories: d.calories,
                durationSeconds: d.durationSeconds,
                trackingMode: d.trackingMode,
                confidenceAvg: d.confidenceAvg,
                consistencyIndex: d.consistencyIndex,
              }))
            : stats.workoutHistory || [];

        setRecentWorkouts(history.slice(0, 4));
        setTotalCalories(history.reduce((sum, w) => sum + (w.calories || 0), 0));

        const consistencyVals = history
          .map(h => h.consistencyIndex)
          .filter((v): v is number => v !== null && v !== undefined);
        setAvgConsistency(
          consistencyVals.length > 0
            ? Math.round(consistencyVals.reduce((a, b) => a + b, 0) / consistencyVals.length)
            : null
        );

        const data = [];
        for (let i = 6; i >= 0; i--) {
          const d = new Date();
          d.setDate(d.getDate() - i);
          const label = d.toLocaleDateString(undefined, { weekday: 'short' });
          const start = new Date(d).setHours(0, 0, 0, 0);
          const end = new Date(d).setHours(23, 59, 59, 999);
          const dayItems = history.filter(w => w.date >= start && w.date <= end);
          data.push({
            day: label,
            reps: dayItems.filter(w => w.exercise !== 'plank').reduce((s, w) => s + w.reps, 0),
            calories: dayItems.reduce((s, w) => s + (w.calories || 0), 0),
          });
        }
        setChartData(data);
      } catch (err) {
        console.error('Failed to load dashboard data', err);
      } finally {
        setIsLoadingStats(false);
      }
    }
    fetchAll();
  }, [userId, isGuest]);

  const maxChartValue = Math.max(...chartData.map(d => (chartMode === 'reps' ? d.reps : d.calories)), 10);

  return (
    <div className="flex flex-col items-center min-h-screen pt-24 pb-16 px-4 sm:px-6 relative z-10 w-full max-w-6xl mx-auto">
      {/* Hero Summary Card */}
      <div className="surface-hero w-full p-6 sm:p-8 mb-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="relative shrink-0">
            {profilePicture ? (
              <img src={profilePicture} alt="Profile" className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl border border-white/10 object-cover" />
            ) : (
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-slate-800 border border-white/10 flex items-center justify-center text-2xl font-bold text-white">
                {username ? username.charAt(0).toUpperCase() : '?'}
              </div>
            )}
          </div>
          <div>
            <div className="text-meta text-lime-400 mb-0.5">Personal Movement Intelligence</div>
            <h1 className="text-display text-white">Welcome back, {username}</h1>
            <p className="text-xs text-slate-400 mt-1">
              {rank.name} • {xp} XP {isGuest && '• Guest Mode (local-only storage)'}
            </p>
            <div className="flex flex-wrap gap-2 mt-3">
              {onToggleVoiceControl && (
                <button
                  onClick={() => { sfx.playClick(); onToggleVoiceControl(); }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                    voiceControlEnabled
                      ? 'border-lime-500/50 bg-lime-500/15 text-lime-400'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  {voiceControlEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                  {voiceControlEnabled ? (isListening ? 'Listening…' : 'Voice On') : 'Voice Off'}
                </button>
              )}
              {onToggleRhythmMode && (
                <button
                  onClick={() => { sfx.playClick(); onToggleRhythmMode(); }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                    rhythmModeEnabled
                      ? 'border-purple-500/50 bg-purple-500/15 text-purple-300'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:text-white'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" /> {rhythmModeEnabled ? 'Rhythm On' : 'Rhythm Off'}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatTile icon={<Activity className="w-4 h-4 text-lime-400" />} label="Total Reps" value={<CountUpNumber value={lifetimeReps} />} />
          <StatTile icon={<Flame className="w-4 h-4 text-orange-400" />} label="Daily Streak" value={<CountUpNumber value={streak} />} />
          <StatTile icon={<Target className="w-4 h-4 text-sky-400" />} label="Consistency" value={avgConsistency !== null ? `${avgConsistency}` : '—'} />
          <StatTile icon={<Zap className="w-4 h-4 text-yellow-400" />} label="Est. kcal" value={<CountUpNumber value={totalCalories} />} />
        </div>
      </div>

      {/* Quick Feature Navigation */}
      <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <button
          onClick={() => { sfx.playClick(); onOpenPassport(); }}
          className="surface-raised p-5 text-left hover:border-lime-500/40 transition-colors flex items-start gap-4"
        >
          <div className="w-10 h-10 rounded-xl bg-lime-500/15 border border-lime-500/30 flex items-center justify-center shrink-0">
            <Fingerprint className="w-5 h-5 text-lime-400" />
          </div>
          <div>
            <div className="font-bold text-white text-sm">Movement Passport</div>
            <div className="text-xs text-slate-400 mt-0.5">
              {baselines.length} calibrated baseline{baselines.length === 1 ? '' : 's'}
            </div>
          </div>
        </button>

        <button
          onClick={() => { sfx.playClick(); onOpenAnalytics(); }}
          className="surface-raised p-5 text-left hover:border-sky-500/40 transition-colors flex items-start gap-4"
        >
          <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
            <BarChart3 className="w-5 h-5 text-sky-400" />
          </div>
          <div>
            <div className="font-bold text-white text-sm">Rep Forensics & Trends</div>
            <div className="text-xs text-slate-400 mt-0.5">Inspect reps, compare sessions & export</div>
          </div>
        </button>

        <button
          onClick={() => { sfx.playClick(); onOpenPlanner(); }}
          className="surface-raised p-5 text-left hover:border-purple-500/40 transition-colors flex items-start gap-4"
        >
          <div className="w-10 h-10 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center shrink-0">
            <Calendar className="w-5 h-5 text-purple-400" />
          </div>
          <div>
            <div className="font-bold text-white text-sm">Workout Planner</div>
            <div className="text-xs text-slate-400 mt-0.5">Custom routines & rest timer</div>
          </div>
        </button>
      </div>

      {/* Session Target & Exercise Grid */}
      <div className="w-full surface-raised p-6 mb-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-section flex items-center gap-2">
              <Play className="w-4 h-4 text-lime-400" /> Start a Tracked Session
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Camera readiness check runs before scoring begins. All pose detection runs locally on your device.
            </p>
          </div>
          <div className="w-full sm:w-auto">
            <SegmentedControl
              value={goal}
              onChange={(v) => { sfx.playClick(); setGoal(v); }}
              accentColor="from-lime-500 to-lime-400"
              options={[
                { value: null, label: '∞', sublabel: 'Free' },
                { value: 10, label: '10', sublabel: 'Target' },
                { value: 25, label: '25', sublabel: 'Target' },
                { value: 45, label: '45', sublabel: 'Target' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {EXERCISE_LIST.map(ex => {
            const hasBaseline = baselines.some(b => b.exercise === ex.id);
            return (
              <button
                key={ex.id}
                onClick={() => { sfx.playClick(); onSelect(ex.id, goal); }}
                className="group text-left rounded-2xl overflow-hidden border border-white/10 hover:border-lime-500/50 bg-slate-900/50 transition-all flex flex-col"
              >
                <div className="relative h-32 w-full overflow-hidden bg-slate-950">
                  <img
                    src={ex.previewImage}
                    alt={ex.name}
                    className="w-full h-full object-cover opacity-80 group-hover:opacity-100 group-hover:scale-105 transition-all duration-300"
                  />
                  <div className="absolute top-2.5 left-2.5 flex gap-1.5">
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-black/70 text-white border border-white/15">
                      {ex.trackingMode === 'hold' ? 'Hold Timer' : 'Reps'}
                    </span>
                    {hasBaseline && (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-lime-500/85 text-slate-950">
                        Calibrated
                      </span>
                    )}
                  </div>
                </div>
                <div className="p-4 flex-1 flex flex-col">
                  <h3 className="font-bold text-white group-hover:text-lime-400 transition-colors">{ex.name}</h3>
                  <p className="text-xs text-slate-400 mt-1 flex-1">{ex.subtitle}</p>
                  <div className="mt-3 text-[11px] font-semibold text-slate-400 flex items-center justify-between">
                    <span>{ex.recommendedView} view</span>
                    <span className="text-lime-400">Start →</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Analytics Chart + Recent History + 3D Muscle Heatmap */}
      <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-6">
          <div className="surface-raised p-6">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-section flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-lime-400" /> 7-Day Activity
              </h3>
              <div className="flex rounded-lg p-1 bg-slate-900/70 border border-white/10">
                <button
                  onClick={() => setChartMode('reps')}
                  className={`px-3 py-1 text-xs font-bold rounded-md ${chartMode === 'reps' ? 'bg-lime-500 text-slate-950' : 'text-slate-400'}`}
                >
                  Reps
                </button>
                <button
                  onClick={() => setChartMode('calories')}
                  className={`px-3 py-1 text-xs font-bold rounded-md ${chartMode === 'calories' ? 'bg-orange-500 text-white' : 'text-slate-400'}`}
                >
                  kcal
                </button>
              </div>
            </div>

            <div className="h-44 flex items-end justify-between gap-2.5">
              {chartData.map((d, i) => {
                const val = chartMode === 'reps' ? d.reps : d.calories;
                const pct = val === 0 ? 0 : Math.max(8, (val / maxChartValue) * 100);
                return (
                  <div key={i} className="flex-1 flex flex-col items-center h-full">
                    <div className="w-full flex-1 bg-slate-900/50 rounded-t-lg border border-white/5 flex items-end overflow-hidden relative group">
                      <div
                        className={`w-full rounded-t-lg transition-all duration-500 ${chartMode === 'reps' ? 'bg-lime-500/85' : 'bg-orange-500/85'}`}
                        style={{ height: `${pct}%` }}
                      />
                      {val > 0 && (
                        <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[10px] font-bold text-white opacity-0 group-hover:opacity-100">
                          {val}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-400 mt-2">{d.day}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="surface-raised p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-section flex items-center gap-2">
                <Target className="w-4 h-4 text-lime-400" /> 3D Muscle Heatmap
              </h3>
              <span className="text-xs text-slate-400">
                {recentWorkouts.length === 0 ? 'Complete a workout to activate' : 'From recorded sessions'}
              </span>
            </div>
            <LoadingBoundary isLoading={isLoadingStats} fallback={<SkeletonBlock className="w-full h-[360px] rounded-2xl" />}>
              <div className="rounded-2xl overflow-hidden border border-white/5 bg-slate-950/50">
                <MuscleHeatmap history={recentWorkouts} />
              </div>
            </LoadingBoundary>
          </div>
        </div>

        <div className="lg:col-span-5 surface-raised p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-section flex items-center gap-2">
              <History className="w-4 h-4 text-slate-400" /> Recent Sessions
            </h3>
            <button
              onClick={onOpenAnalytics}
              className="text-xs font-semibold text-lime-400 hover:underline"
            >
              View All History
            </button>
          </div>

          <LoadingBoundary
            isLoading={isLoadingStats}
            fallback={<div className="space-y-3">{[1, 2, 3].map(i => <SkeletonBlock key={i} className="w-full h-16 rounded-xl" />)}</div>}
          >
            {recentWorkouts.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-10 text-slate-400">
                <Activity className="w-9 h-9 text-slate-600 mb-3" />
                <p className="text-sm font-semibold text-white mb-1">No sessions recorded yet</p>
                <p className="text-xs max-w-[220px]">Select any exercise above to calibrate your camera and begin tracking.</p>
              </div>
            ) : (
              <div className="space-y-3 flex-1">
                {recentWorkouts.map(w => (
                  <button
                    key={w.id}
                    onClick={onOpenAnalytics}
                    className="w-full text-left p-4 rounded-xl border border-white/5 bg-slate-900/45 hover:border-lime-500/35 transition-colors flex justify-between items-center"
                  >
                    <div>
                      <div className="font-bold text-white capitalize text-sm">{w.exercise.replace(/_/g, ' ')}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {new Date(w.date).toLocaleString()}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-white text-sm">
                        {w.exercise === 'plank' ? `${w.reps}s hold` : `${w.reps} reps`}
                      </div>
                      <div className={`text-xs font-semibold ${w.formScore >= 80 ? 'text-lime-400' : 'text-amber-400'}`}>
                        {w.formScore}% quality
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </LoadingBoundary>
        </div>
      </div>
    </div>
  );
}

function StatTile({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) {
  return (
    <div className="surface-float p-3.5 rounded-xl min-w-[100px]">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-400 font-semibold mb-1">
        {icon} {label}
      </div>
      <div className="text-2xl font-black text-white">{value}</div>
    </div>
  );
}
