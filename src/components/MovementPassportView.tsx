import { useEffect, useState } from 'react';
import { Fingerprint, RefreshCw, Trash2, Play, ShieldCheck, AlertCircle, Camera } from 'lucide-react';
import { EXERCISE_LIST } from '../lib/movement/exercises';
import { loadMovementProfiles, resetMovementProfile } from '../lib/achievements';
import type { ExerciseType, MovementBaseline } from '../lib/movement/types';

interface Props {
  userId: string;
  isGuest: boolean;
  onStartCalibration: (exercise: ExerciseType) => void;
}

export function MovementPassportView({ userId, isGuest, onStartCalibration }: Props) {
  const [profiles, setProfiles] = useState<MovementBaseline[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    setLoading(true);
    try {
      const data = await loadMovementProfiles(userId, isGuest);
      setProfiles(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, [userId, isGuest]);

  const handleReset = async (ex: ExerciseType) => {
    if (!confirm(`Reset your personal movement baseline for ${ex.replace(/_/g, ' ')}?`)) return;
    await resetMovementProfile(userId, isGuest, ex);
    await refresh();
  };

  const profileMap = new Map<ExerciseType, MovementBaseline>(profiles.map(p => [p.exercise, p]));
  const calibratableExercises = EXERCISE_LIST.filter(e => e.trackingMode === 'reps');
  const completedCount = calibratableExercises.filter(e => profileMap.has(e.id)).length;
  const completionPct = Math.round((completedCount / calibratableExercises.length) * 100);

  return (
    <div className="flex flex-col items-center min-h-screen pt-24 pb-16 px-4 sm:px-6 relative z-10 w-full max-w-6xl mx-auto">
      <div className="w-full surface-hero p-6 sm:p-8 mb-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 text-meta text-lime-400 mb-2">
              <Fingerprint className="w-4 h-4" /> Personal Movement Passport
            </div>
            <h1 className="text-display text-white mb-2">Your Observable Movement Profile</h1>
            <p className="text-body max-w-2xl">
              RepCoach compares your repetitions against both exercise rules and your own calibrated baselines — never labeling natural individual differences as defects or medical standards.
            </p>
          </div>
          <div className="surface-float p-5 min-w-[200px] text-center">
            <div className="text-meta mb-1">Passport Completion</div>
            <div className="text-4xl font-black text-hero-gradient">{completionPct}%</div>
            <div className="text-xs text-slate-400 mt-1">
              {completedCount} / {calibratableExercises.length} exercises calibrated
            </div>
          </div>
        </div>

        <div className="mt-6 p-4 rounded-xl border border-white/10 bg-slate-900/40 text-xs text-slate-300 flex items-start gap-3">
          <ShieldCheck className="w-4 h-4 text-lime-400 shrink-0 mt-0.5" />
          <span>
            Privacy & Calibration Note: Baselines are calculated locally from pose landmarks with adequate tracking confidence. Natural movement differences are preserved as personal context, not medical diagnoses.
          </span>
        </div>
      </div>

      {loading ? (
        <div className="w-full text-center py-16 text-slate-400">Loading movement profiles…</div>
      ) : (
        <div className="w-full grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {calibratableExercises.map(ex => {
            const baseline = profileMap.get(ex.id);
            return (
              <div key={ex.id} className="surface-raised p-6 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-white">{ex.name}</h2>
                    <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                      <Camera className="w-3.5 h-3.5" /> Recommended: {ex.recommendedView} view
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                      baseline
                        ? 'text-lime-400 border-lime-500/30 bg-lime-500/10'
                        : 'text-slate-400 border-white/10 bg-white/5'
                    }`}
                  >
                    {baseline ? 'Calibrated' : 'Not Set'}
                  </span>
                </div>

                {baseline ? (
                  <div className="space-y-3 flex-1">
                    <div className="grid grid-cols-2 gap-2.5">
                      <StatCell label="Avg ROM" value={baseline.avgRomDeg !== undefined ? `${baseline.avgRomDeg}°` : 'N/A'} />
                      <StatCell label="Avg Tempo" value={baseline.avgTempoMs !== undefined ? `${(baseline.avgTempoMs / 1000).toFixed(2)}s` : 'N/A'} />
                      <StatCell label="L–R Diff" value={baseline.avgSymmetryDiffDeg !== undefined ? `${baseline.avgSymmetryDiffDeg}°` : 'N/A'} />
                      <StatCell label="Confidence" value={`${baseline.avgConfidenceScore}%`} />
                    </div>
                    <div className="text-xs text-slate-400 space-y-1">
                      <div>Samples: <span className="text-white font-semibold">{baseline.sampleCount} reps</span> • View: <span className="capitalize text-white">{baseline.cameraView}</span></div>
                      <div>Last updated: {new Date(baseline.updatedAt).toLocaleDateString()}</div>
                    </div>
                    {baseline.recalibrationRecommended && (
                      <div className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{baseline.recalibrationReason || 'Recalibration recommended.'}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex-1 p-4 rounded-xl border border-dashed border-white/10 bg-slate-900/30 text-xs text-slate-400 leading-relaxed">
                    {ex.viewInstructions} Complete 3–5 comfortable reps during calibration to record your initial baseline.
                  </div>
                )}

                <div className="flex gap-2 mt-auto pt-2">
                  <button
                    onClick={() => onStartCalibration(ex.id)}
                    className="flex-1 bg-lime-500 hover:bg-lime-400 text-slate-950 font-bold text-sm py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition-colors"
                  >
                    {baseline ? <RefreshCw className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    {baseline ? 'Update Baseline' : 'Calibrate'}
                  </button>
                  {baseline && (
                    <button
                      onClick={() => handleReset(ex.id)}
                      aria-label={`Reset ${ex.name} baseline`}
                      className="p-2.5 rounded-xl border border-red-500/30 text-red-400 hover:bg-red-500/15 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StatCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-2.5 rounded-lg border border-white/10 bg-slate-900/45">
      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">{label}</div>
      <div className="text-base font-bold text-white">{value}</div>
    </div>
  );
}
