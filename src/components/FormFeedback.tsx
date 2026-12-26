import type { TrackingQualityTier } from '../lib/movement/types';

interface Props {
  errors: string[];
  trackingTier?: TrackingQualityTier;
  activeCue?: string | null;
}

const errorMap: Record<string, { message: string; type: 'warning' | 'error' }> = {
  shallow_squat: { message: 'Lower slightly deeper if comfortable', type: 'warning' },
  shallow_lunge: { message: 'Bend slightly deeper if comfortable', type: 'warning' },
  knees_caving_in: { message: 'Guide knees outward over your toes', type: 'error' },
  hips_sagging: { message: 'Brace midsection — hips dropped', type: 'warning' },
  sagging_hips: { message: 'Lift hips slightly to level your line', type: 'error' },
  piked_hips: { message: 'Lower hips slightly to level your line', type: 'warning' },
  poor_alignment: { message: 'Adjust torso alignment', type: 'warning' },
  partial_rep: { message: 'Aim for fuller range if comfortable', type: 'warning' },
  fast_descent: { message: 'Slow your lowering phase for control', type: 'warning' },
  fast_lowering: { message: 'Lower more slowly for steadier tempo', type: 'warning' },
  low_arms: { message: 'Raise arms higher overhead', type: 'warning' },
  lazy_legs: { message: 'Step or jump feet slightly wider', type: 'warning' },
  asymmetric_depth: { message: 'Notice left–right depth difference', type: 'warning' },
  asymmetric_curl: { message: 'Notice left–right timing difference', type: 'warning' },
  asymmetric_press: { message: 'Keep both hands rising evenly', type: 'warning' },
};

export function FormFeedback({ errors, trackingTier = 'GOOD_TRACKING', activeCue }: Props) {
  if (trackingTier === 'NOT_ASSESSED') {
    return (
      <div className="mx-auto mt-2 hud-panel px-5 py-2 border border-amber-400/40 bg-slate-950/85 text-amber-300 shadow-lg">
        <span className="font-bold tracking-wide text-xs sm:text-sm uppercase keep-white">
          Not Assessed — Adjust camera visibility
        </span>
      </div>
    );
  }

  if (activeCue) {
    return (
      <div className="mx-auto mt-2 hud-panel px-5 py-2.5 border border-lime-400/50 bg-slate-950/90 text-lime-200 shadow-lg max-w-lg text-center">
        <span className="block text-[10px] uppercase tracking-widest text-lime-400 font-bold mb-0.5">
          Coaching Cue
        </span>
        <span className="font-semibold text-sm sm:text-base keep-white">{activeCue}</span>
      </div>
    );
  }

  if (errors.length === 0) {
    return (
      <div className="mx-auto mt-2 hud-panel px-4 py-1.5 border border-cyan-400/40 bg-slate-950/80 text-cyan-300">
        <span className="font-bold tracking-wider text-xs uppercase">
          {trackingTier === 'LIMITED_TRACKING' ? 'Limited Tracking — No major deviation' : 'Tracking Optimal'}
        </span>
      </div>
    );
  }

  const info = errorMap[errors[0]] || { message: errors[0].replace(/_/g, ' '), type: 'warning' };
  const borderColor = info.type === 'error' ? 'border-red-500/70 text-red-200' : 'border-amber-400/70 text-amber-200';
  const dotColor = info.type === 'error' ? 'bg-red-500' : 'bg-amber-400';

  return (
    <div className={`mx-auto mt-2 hud-panel px-5 py-2.5 bg-slate-950/90 border ${borderColor} shadow-xl flex items-center gap-3 max-w-lg`}>
      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`} />
      <span className="font-bold tracking-wide text-sm sm:text-base keep-white">{info.message}</span>
    </div>
  );
}
