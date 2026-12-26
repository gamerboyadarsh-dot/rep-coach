import { useState, lazy, Suspense } from 'react';
import { BookOpen, Camera, Flame, Activity, Play } from 'lucide-react';
import { sfx } from '../lib/sounds';
import { EXERCISE_LIST, getExerciseDefinition } from '../lib/movement/exercises';
import type { ExerciseType } from '../lib/movement/types';

const Heatmap3D = lazy(() => import('./Heatmap3D'));

interface Props {
  onStartExercise?: (exercise: ExerciseType) => void;
}

export function ExerciseGuide({ onStartExercise }: Props) {
  const [activeId, setActiveId] = useState<ExerciseType>('squat');
  const data = getExerciseDefinition(activeId);

  return (
    <div className="flex flex-col items-center min-h-screen pt-24 pb-16 px-4 sm:px-6 relative z-10 w-full max-w-6xl mx-auto">
      <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <div className="flex items-center gap-2 text-meta text-lime-400 mb-1">
            <BookOpen className="w-4 h-4" /> Exercise Library
          </div>
          <h1 className="text-display text-white">Movement Definitions & Setup</h1>
        </div>
        {onStartExercise && (
          <button
            onClick={() => onStartExercise(activeId)}
            className="bg-lime-500 hover:bg-lime-400 text-slate-950 font-bold text-sm py-2.5 px-5 rounded-xl flex items-center gap-2 self-start sm:self-auto"
          >
            <Play className="w-4 h-4" /> Launch {data.shortName}
          </button>
        )}
      </div>

      {/* Tabs for all 7 supported exercises */}
      <div className="w-full flex flex-wrap gap-2 mb-8 surface-raised p-2 rounded-2xl">
        {EXERCISE_LIST.map(ex => (
          <button
            key={ex.id}
            onClick={() => { sfx.playClick(); setActiveId(ex.id); }}
            className={`px-4 py-2 rounded-xl font-semibold text-xs sm:text-sm transition-colors ${
              activeId === ex.id
                ? 'bg-lime-500 text-slate-950'
                : 'text-slate-300 hover:text-white hover:bg-white/5'
            }`}
          >
            {ex.shortName}
          </button>
        ))}
      </div>

      <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 space-y-5">
          <div className="surface-raised p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-lime-500/15 text-lime-400 border border-lime-500/30">
                {data.trackingMode === 'hold' ? 'Duration-Based Hold' : 'Repetition-Based'}
              </span>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/5 text-slate-300 border border-white/10">
                {data.equipment}
              </span>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/20 flex items-center gap-1">
                <Camera className="w-3 h-3" /> {data.recommendedView} view
              </span>
            </div>

            <h2 className="text-2xl font-bold text-white mb-1">{data.name}</h2>
            <p className="text-body mb-6">{data.description}</p>

            <div className="text-meta mb-3">Execution Cues</div>
            <div className="space-y-3 mb-6">
              {data.instructions.map((inst, i) => (
                <div key={i} className="flex gap-3 items-start">
                  <span className="w-6 h-6 rounded-full bg-slate-900 border border-white/10 flex items-center justify-center text-xs font-bold text-lime-400 shrink-0">
                    {i + 1}
                  </span>
                  <p className="text-sm text-slate-300 leading-relaxed">{inst}</p>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl bg-slate-900/50 border border-white/10 text-xs text-slate-300">
              <strong className="text-white block mb-1">Recommended Camera Framing</strong>
              {data.viewInstructions}
            </div>
          </div>

          <div className="surface-raised p-6">
            <h3 className="text-section mb-3 flex items-center gap-2">
              <Flame className="w-4 h-4 text-orange-400" /> General Warm-Up Ideas
            </h3>
            <p className="text-xs text-slate-400 mb-3">
              General preparation suggestions (not medical prescriptions). Stop if anything causes discomfort.
            </p>
            <div className="space-y-2">
              {data.warmups.map((w, i) => (
                <div key={i} className="flex items-center justify-between p-3 rounded-xl bg-slate-900/45 border border-white/5 text-xs">
                  <div>
                    <div className="font-semibold text-white">{w.name}</div>
                    <div className="text-slate-400">{w.purpose}</div>
                  </div>
                  <span className="font-mono text-lime-400 shrink-0">{w.duration}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 space-y-5">
          <div className="surface-raised p-2 overflow-hidden">
            <div className="rounded-xl overflow-hidden aspect-video bg-slate-900 border border-white/5">
              <img
                src={data.previewImage}
                alt={`${data.name} setup reference`}
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className="surface-raised p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-meta flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-lime-400" /> Target Muscle Groups: {data.targetMuscles.join(', ')}
              </span>
            </div>
            <div className="rounded-xl overflow-hidden bg-slate-950/60 border border-white/5">
              <Suspense
                fallback={
                  <div className="h-[340px] flex items-center justify-center text-xs text-slate-400">
                    Loading 3D Body Model…
                  </div>
                }
              >
                <Heatmap3D history={[]} previewExercise={activeId} />
              </Suspense>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
