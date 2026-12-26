import { useEffect, useState } from 'react';
import { Calendar, Plus, Trash2, Play, Timer, RotateCcw } from 'lucide-react';
import { EXERCISE_LIST, getExerciseDefinition } from '../lib/movement/exercises';
import { loadWorkoutPlans, persistWorkoutPlan, removeWorkoutPlan } from '../lib/achievements';
import type { ExerciseType, WorkoutPlan, WorkoutPlanItem } from '../lib/movement/types';

interface Props {
  userId: string;
  isGuest: boolean;
  onStartPlanExercise: (exercise: ExerciseType, goal: number) => void;
}

export function WorkoutPlannerView({ userId, isGuest, onStartPlanExercise }: Props) {
  const [plans, setPlans] = useState<WorkoutPlan[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [draftItems, setDraftItems] = useState<WorkoutPlanItem[]>([
    { exercise: 'squat', target: 12, sets: 2, restSeconds: 45 },
    { exercise: 'pushup', target: 10, sets: 2, restSeconds: 45 },
  ]);

  // Smart Rest Timer state
  const [restSecondsLeft, setRestSecondsLeft] = useState(0);
  const [restRunning, setRestRunning] = useState(false);

  const refresh = async () => {
    const data = await loadWorkoutPlans(userId, isGuest);
    setPlans(data);
  };

  useEffect(() => {
    refresh();
  }, [userId, isGuest]);

  useEffect(() => {
    if (!restRunning || restSecondsLeft <= 0) {
      if (restSecondsLeft <= 0) setRestRunning(false);
      return;
    }
    const id = window.setInterval(() => {
      setRestSecondsLeft(prev => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [restRunning, restSecondsLeft]);

  const addItem = () => {
    setDraftItems(prev => [...prev, { exercise: 'plank', target: 30, sets: 2, restSeconds: 45 }]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || draftItems.length === 0) return;
    const now = Date.now();
    const plan: WorkoutPlan = {
      id: `plan_${now}`,
      name: name.trim(),
      description: description.trim(),
      createdAt: now,
      updatedAt: now,
      items: draftItems,
    };
    await persistWorkoutPlan(userId, isGuest, plan);
    setName('');
    setDescription('');
    await refresh();
  };

  const handleDelete = async (id: string) => {
    await removeWorkoutPlan(userId, isGuest, id);
    await refresh();
  };

  const startRest = (seconds: number) => {
    setRestSecondsLeft(seconds);
    setRestRunning(true);
  };

  return (
    <div className="flex flex-col items-center min-h-screen pt-24 pb-16 px-4 sm:px-6 relative z-10 w-full max-w-6xl mx-auto">
      <div className="w-full flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
        <div>
          <div className="flex items-center gap-2 text-meta text-lime-400 mb-1">
            <Calendar className="w-4 h-4" /> Workout Planner & Rest Timer
          </div>
          <h1 className="text-display text-white">Structured Routines</h1>
        </div>

        {/* Smart Rest Timer */}
        <div className="surface-float p-4 rounded-2xl flex items-center gap-4">
          <Timer className="w-5 h-5 text-sky-400" />
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Rest Timer</div>
            <div className="text-2xl font-black font-mono text-white">{restSecondsLeft}s</div>
          </div>
          <div className="flex gap-1.5">
            {[30, 45, 60].map(sec => (
              <button
                key={sec}
                onClick={() => startRest(sec)}
                className="px-2.5 py-1.5 text-xs font-bold rounded-lg bg-slate-900 border border-white/10 text-slate-200 hover:border-lime-400/50"
              >
                {sec}s
              </button>
            ))}
            <button
              onClick={() => { setRestRunning(false); setRestSecondsLeft(0); }}
              aria-label="Reset rest timer"
              className="p-1.5 rounded-lg bg-slate-900 border border-white/10 text-slate-400 hover:text-white"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Create Routine Form */}
        <form onSubmit={handleSave} className="lg:col-span-5 surface-raised p-6 space-y-4 h-fit">
          <h2 className="text-section">Create a Routine</h2>
          <div>
            <label className="block text-meta mb-1">Plan Name</label>
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="e.g., Morning Full-Body Control"
              required
              className="w-full bg-slate-900 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-meta mb-1">Notes (Optional)</label>
            <input
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Focus on smooth tempo"
              className="w-full bg-slate-900 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white"
            />
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-meta">Exercises</span>
              <button
                type="button"
                onClick={addItem}
                className="text-xs font-semibold text-lime-400 flex items-center gap-1 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            {draftItems.map((item, idx) => {
              const def = getExerciseDefinition(item.exercise);
              return (
                <div key={idx} className="p-3 rounded-xl bg-slate-900/50 border border-white/10 space-y-2">
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={item.exercise}
                      onChange={e =>
                        setDraftItems(prev =>
                          prev.map((it, i) => (i === idx ? { ...it, exercise: e.target.value as ExerciseType } : it))
                        )
                      }
                      className="col-span-5 bg-slate-950 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white"
                    >
                      {EXERCISE_LIST.map(ex => (
                        <option key={ex.id} value={ex.id}>{ex.shortName}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      value={item.target}
                      onChange={e =>
                        setDraftItems(prev =>
                          prev.map((it, i) => (i === idx ? { ...it, target: Number(e.target.value) || 1 } : it))
                        )
                      }
                      aria-label="Target"
                      title={def.trackingMode === 'hold' ? 'Target seconds' : 'Target reps'}
                      className="col-span-3 bg-slate-950 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white"
                    />
                    <span className="col-span-2 text-[11px] text-slate-400">
                      {def.trackingMode === 'hold' ? 'sec' : 'reps'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDraftItems(prev => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove exercise"
                      className="col-span-2 text-right text-slate-400 hover:text-red-400"
                    >
                      <Trash2 className="w-4 h-4 inline" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
                    <label className="flex items-center justify-between gap-2 bg-slate-950/60 border border-white/5 rounded-lg px-2 py-1">
                      <span>Sets</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={item.sets}
                        onChange={e =>
                          setDraftItems(prev =>
                            prev.map((it, i) => (i === idx ? { ...it, sets: Math.max(1, Number(e.target.value) || 1) } : it))
                          )
                        }
                        className="w-12 bg-transparent text-right text-white font-semibold focus:outline-none"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 bg-slate-950/60 border border-white/5 rounded-lg px-2 py-1">
                      <span>Rest (s)</span>
                      <input
                        type="number"
                        min={5}
                        max={300}
                        value={item.restSeconds}
                        onChange={e =>
                          setDraftItems(prev =>
                            prev.map((it, i) => (i === idx ? { ...it, restSeconds: Math.max(5, Number(e.target.value) || 30) } : it))
                          )
                        }
                        className="w-12 bg-transparent text-right text-white font-semibold focus:outline-none"
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="submit"
            className="w-full bg-lime-500 hover:bg-lime-400 text-slate-950 font-bold py-2.5 rounded-xl transition-colors"
          >
            Save Routine
          </button>
        </form>

        {/* Saved Plans */}
        <div className="lg:col-span-7 space-y-4">
          {plans.length === 0 ? (
            <div className="surface-raised p-10 text-center text-slate-400 text-sm">
              No saved routines yet. Create one on the left to launch exercises with preset targets and rest timers.
            </div>
          ) : (
            plans.map(plan => (
              <div key={plan.id} className="surface-raised p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-white">{plan.name}</h3>
                    {plan.description && <p className="text-xs text-slate-400 mt-0.5">{plan.description}</p>}
                  </div>
                  <button
                    onClick={() => handleDelete(plan.id)}
                    aria-label={`Delete ${plan.name}`}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-2">
                  {plan.items.map((item, idx) => {
                    const def = getExerciseDefinition(item.exercise);
                    return (
                      <div key={idx} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/45 border border-white/5">
                        <div>
                          <div className="font-semibold text-sm text-white">{def.name}</div>
                          <div className="text-xs text-slate-400">
                            Target: {item.target} {def.trackingMode === 'hold' ? 's hold' : 'reps'} • Rest {item.restSeconds}s
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => startRest(item.restSeconds)}
                            className="px-3 py-1.5 rounded-lg border border-white/10 text-xs text-slate-300 hover:border-sky-400/40"
                          >
                            Rest
                          </button>
                          <button
                            onClick={() => onStartPlanExercise(item.exercise, item.target)}
                            className="px-3 py-1.5 rounded-lg bg-lime-500 hover:bg-lime-400 text-slate-950 font-bold text-xs flex items-center gap-1"
                          >
                            <Play className="w-3.5 h-3.5" /> Start
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
