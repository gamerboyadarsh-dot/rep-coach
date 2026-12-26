import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  GitCompare,
  Download,
  Trophy,
  Sparkles,
  Search,
  AlertTriangle,
  History,
  TrendingUp,
} from 'lucide-react';
import {
  loadCoachingEvents,
  loadDetailedSessions,
  loadMovementProfiles,
} from '../lib/achievements';
import {
  compareWorkoutSessions,
  computeExtendedPersonalRecords,
  generateExportableMovementReport,
} from '../lib/movement/analytics';
import type {
  CoachingEventRecord,
  MovementBaseline,
  RepForensicRecord,
  WorkoutSessionRecord,
} from '../lib/movement/types';
import { RepForensicsModal } from './RepForensicsModal';

interface Props {
  userId: string;
  isGuest: boolean;
  username: string;
  initialTab?: 'history' | 'trends' | 'compare' | 'coaching' | 'records';
}

export function AnalyticsView({ userId, isGuest, username, initialTab = 'history' }: Props) {
  const [tab, setTab] = useState<'history' | 'trends' | 'compare' | 'coaching' | 'records'>(initialTab);
  const [trendExercise, setTrendExercise] = useState<string>('');
  const [sessions, setSessions] = useState<WorkoutSessionRecord[]>([]);
  const [profiles, setProfiles] = useState<MovementBaseline[]>([]);
  const [coachingEvents, setCoachingEvents] = useState<CoachingEventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [compareIdA, setCompareIdA] = useState<string>('');
  const [compareIdB, setCompareIdB] = useState<string>('');
  const [inspectedRep, setInspectedRep] = useState<RepForensicRecord | null>(null);
  const [filterExercise, setFilterExercise] = useState<string>('all');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [s, p, c] = await Promise.all([
          loadDetailedSessions(userId, isGuest),
          loadMovementProfiles(userId, isGuest),
          loadCoachingEvents(userId, isGuest),
        ]);
        setSessions(s);
        setProfiles(p);
        setCoachingEvents(c);
        if (s.length > 0) {
          setSelectedSessionId(s[0].id);
          setTrendExercise(s[0].exercise);
          setCompareIdA(s[0].id);
          if (s.length > 1) setCompareIdB(s[1].id);
        }
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [userId, isGuest]);

  const filteredSessions = useMemo(
    () => (filterExercise === 'all' ? sessions : sessions.filter(s => s.exercise === filterExercise)),
    [sessions, filterExercise]
  );

  const selectedSession = useMemo(
    () => sessions.find(s => s.id === selectedSessionId) || null,
    [sessions, selectedSessionId]
  );

  const compareResult = useMemo(() => {
    const a = sessions.find(s => s.id === compareIdA);
    const b = sessions.find(s => s.id === compareIdB);
    if (!a || !b || a.id === b.id) return null;
    return compareWorkoutSessions(a, b);
  }, [sessions, compareIdA, compareIdB]);

  const trendSeries = useMemo(() => {
    const matching = sessions
      .filter(s => s.exercise === trendExercise)
      .slice()
      .sort((a, b) => a.endedAt - b.endedAt)
      .slice(-12);

    return matching.map(s => {
      const valid = s.repRecords.filter(r => r.trackingTier !== 'NOT_ASSESSED');
      const avg = (vals: number[]) => (vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null);
      const rom = avg(valid.map(r => r.romDeg).filter((v): v is number => v !== undefined));
      const tempo = avg(valid.map(r => r.durationMs));
      const sym = avg(valid.map(r => r.symmetryDiffDeg).filter((v): v is number => v !== undefined));
      return {
        id: s.id,
        label: new Date(s.endedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        cameraView: s.cameraView || 'unknown',
        rom: rom !== null ? Math.round(rom * 10) / 10 : null,
        tempoSec: tempo !== null ? Math.round((tempo / 1000) * 100) / 100 : null,
        symmetry: sym !== null ? Math.round(sym * 10) / 10 : null,
        confidence: s.confidenceAvg ?? 0,
        consistency: s.consistencyIndex,
      };
    });
  }, [sessions, trendExercise]);

  const records = useMemo(() => computeExtendedPersonalRecords(sessions), [sessions]);

  const handleDownloadReport = () => {
    const md = generateExportableMovementReport({
      username,
      sessions,
      baselines: profiles,
      coachingEvents,
      selectedSession,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `repcoach-movement-report-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col items-center min-h-screen pt-24 pb-16 px-4 sm:px-6 relative z-10 w-full max-w-6xl mx-auto">
      <div className="w-full flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <div className="text-meta text-lime-400 mb-1">Longitudinal Movement Intelligence</div>
          <h1 className="text-display text-white">Analytics, History & Forensics</h1>
        </div>
        <button
          onClick={handleDownloadReport}
          className="surface-float border border-white/10 hover:border-lime-500/40 px-4 py-2.5 rounded-xl text-sm font-semibold text-white flex items-center gap-2 transition-colors self-start md:self-auto"
        >
          <Download className="w-4 h-4 text-lime-400" /> Export Movement Report
        </button>
      </div>

      {/* Tabs */}
      <div className="w-full flex flex-wrap gap-2 mb-6 surface-raised p-1.5 rounded-2xl">
        {[
          { id: 'history', label: 'History & Forensics', icon: History },
          { id: 'trends', label: 'Trends', icon: TrendingUp },
          { id: 'compare', label: 'Session Compare', icon: GitCompare },
          { id: 'coaching', label: 'Coaching Response', icon: Sparkles },
          { id: 'records', label: 'Personal Records', icon: Trophy },
        ].map(item => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id as typeof tab)}
              className={`px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors ${
                tab === item.id
                  ? 'bg-lime-500 text-slate-950'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <Icon className="w-4 h-4" /> {item.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="w-full py-16 text-center text-slate-400">Loading movement analytics…</div>
      ) : sessions.length === 0 ? (
        <div className="w-full surface-raised p-12 text-center">
          <Activity className="w-10 h-10 text-slate-500 mx-auto mb-3" />
          <h2 className="text-lg font-bold text-white mb-1">Insufficient Data Yet</h2>
          <p className="text-body max-w-md mx-auto">
            RepCoach never fabricates charts or statistics. Complete a workout session to inspect rep forensics, consistency trends, and coaching response observations.
          </p>
        </div>
      ) : (
        <>
          {tab === 'history' && (
            <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 surface-raised p-5 flex flex-col gap-3 max-h-[680px] overflow-y-auto">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-meta">Sessions ({filteredSessions.length})</span>
                  <select
                    value={filterExercise}
                    onChange={e => setFilterExercise(e.target.value)}
                    className="bg-slate-900 border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white"
                  >
                    <option value="all">All exercises</option>
                    {Array.from(new Set(sessions.map(s => s.exercise))).map(ex => (
                      <option key={ex} value={ex}>{ex.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                </div>
                {filteredSessions.map(s => (
                  <button
                    key={s.id}
                    onClick={() => setSelectedSessionId(s.id)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors ${
                      selectedSessionId === s.id
                        ? 'border-lime-500/60 bg-lime-500/10'
                        : 'border-white/5 bg-slate-900/40 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white capitalize">{s.exercise.replace(/_/g, ' ')}</span>
                      <span className="text-xs font-semibold text-lime-400">{s.formScore}% quality</span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1 flex items-center justify-between">
                      <span>{new Date(s.endedAt).toLocaleString()}</span>
                      <span>{s.exercise === 'plank' ? `${s.reps}s hold` : `${s.reps} reps`}</span>
                    </div>
                  </button>
                ))}
              </div>

              <div className="lg:col-span-7 surface-raised p-6">
                {!selectedSession ? (
                  <div className="text-slate-400 text-sm">Select a session to inspect.</div>
                ) : (
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-xl font-bold text-white capitalize">
                          {selectedSession.exercise.replace(/_/g, ' ')}
                        </h2>
                        <p className="text-xs text-slate-400">
                          {new Date(selectedSession.endedAt).toLocaleString()} • Completion: {selectedSession.completionReason.replace(/_/g, ' ')}
                        </p>
                      </div>
                      <span className="text-xs px-2.5 py-1 rounded-full border border-white/10 bg-slate-900/50 text-slate-300">
                        {selectedSession.trackingTier.replace(/_/g, ' ')} ({selectedSession.confidenceAvg}%)
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <KpiBox label={selectedSession.exercise === 'plank' ? 'Hold Time' : 'Reps'} value={selectedSession.exercise === 'plank' ? `${selectedSession.reps}s` : `${selectedSession.reps}`} />
                      <KpiBox label="Active Time" value={`${selectedSession.durationSeconds}s`} sub={`Paused ${Math.round(selectedSession.pauseDurationMs / 1000)}s`} />
                      <KpiBox label="Assessed Quality" value={`${selectedSession.formScore}%`} />
                      <KpiBox
                        label="Consistency Index"
                        value={selectedSession.consistencyIndex !== null ? `${selectedSession.consistencyIndex}/100` : 'N/A'}
                        sub={selectedSession.consistencyIndex === null ? 'Needs ≥3 confident reps' : 'Lower CV = higher score'}
                      />
                    </div>

                    {selectedSession.holdBreakdown && (
                      <div className="p-4 rounded-xl border border-white/10 bg-slate-900/40 space-y-2">
                        <div className="text-meta">Isometric Plank Duration Breakdown</div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="p-2 rounded-lg bg-lime-500/10 border border-lime-500/20">
                            <div className="text-lg font-bold text-lime-400">{Math.round(selectedSession.holdBreakdown.acceptableAlignmentMs / 1000)}s</div>
                            <div className="text-[10px] text-slate-400">Aligned</div>
                          </div>
                          <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
                            <div className="text-lg font-bold text-amber-400">{Math.round(selectedSession.holdBreakdown.deviationMs / 1000)}s</div>
                            <div className="text-[10px] text-slate-400">Deviation</div>
                          </div>
                          <div className="p-2 rounded-lg bg-slate-500/10 border border-slate-500/20">
                            <div className="text-lg font-bold text-slate-300">{Math.round(selectedSession.holdBreakdown.insufficientConfidenceMs / 1000)}s</div>
                            <div className="text-[10px] text-slate-400">Low Conf</div>
                          </div>
                        </div>
                      </div>
                    )}

                    {selectedSession.repRecords.length > 0 && (
                      <div>
                        <div className="text-meta mb-2">Repetition Forensics (click any rep to inspect)</div>
                        <div className="overflow-x-auto max-h-[340px] border border-white/10 rounded-xl">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-900/80 sticky top-0 text-slate-400 uppercase">
                              <tr>
                                <th className="py-2.5 px-3">Rep</th>
                                <th className="py-2.5 px-3">Status</th>
                                <th className="py-2.5 px-3">ROM</th>
                                <th className="py-2.5 px-3">Tempo</th>
                                <th className="py-2.5 px-3">Conf</th>
                                <th className="py-2.5 px-3 text-right">Inspect</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5">
                              {selectedSession.repRecords.map(rep => (
                                <tr
                                  key={rep.id}
                                  onClick={() => setInspectedRep(rep)}
                                  className="hover:bg-white/5 cursor-pointer"
                                >
                                  <td className="py-2.5 px-3 font-bold text-white">#{rep.repNumber}</td>
                                  <td className="py-2.5 px-3 capitalize text-slate-300">{rep.status.replace(/_/g, ' ')}</td>
                                  <td className="py-2.5 px-3 text-slate-300">{rep.romDeg !== undefined ? `${rep.romDeg}°` : '—'}</td>
                                  <td className="py-2.5 px-3 text-slate-300">{(rep.durationMs / 1000).toFixed(2)}s</td>
                                  <td className="py-2.5 px-3 text-slate-300">{rep.confidenceScore}%</td>
                                  <td className="py-2.5 px-3 text-right">
                                    <Search className="w-3.5 h-3.5 text-lime-400 inline" />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'trends' && (
            <div className="w-full surface-raised p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-section">Longitudinal Movement Trends</h2>
                  <p className="text-xs text-slate-400">
                    Measured strictly from recorded sessions of the same exercise — never fabricated.
                  </p>
                </div>
                <select
                  value={trendExercise}
                  onChange={e => setTrendExercise(e.target.value)}
                  className="bg-slate-900 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                >
                  {Array.from(new Set(sessions.map(s => s.exercise))).map(ex => (
                    <option key={ex} value={ex}>{ex.replace(/_/g, ' ')}</option>
                  ))}
                </select>
              </div>

              {new Set(trendSeries.map(p => p.cameraView)).size > 1 && (
                <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Multiple camera views detected in this series — compare points cautiously.
                </div>
              )}

              {trendSeries.length < 2 ? (
                <div className="py-8 text-center text-sm text-slate-400">
                  At least 2 recorded sessions for this exercise are required to display a trend.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <TrendBarChart title="Avg Range of Motion (°)" unit="°" points={trendSeries.map(p => ({ label: p.label, value: p.rom }))} barClass="bg-lime-500" />
                  <TrendBarChart title="Avg Rep Tempo (s)" unit="s" points={trendSeries.map(p => ({ label: p.label, value: p.tempoSec }))} barClass="bg-sky-500" />
                  <TrendBarChart title="Avg L–R Difference (°)" unit="°" points={trendSeries.map(p => ({ label: p.label, value: p.symmetry }))} barClass="bg-purple-500" />
                  <TrendBarChart title="Tracking Confidence (%)" unit="%" points={trendSeries.map(p => ({ label: p.label, value: p.confidence }))} barClass="bg-emerald-500" />
                </div>
              )}
            </div>
          )}

          {tab === 'compare' && (
            <div className="w-full surface-raised p-6 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-meta mb-1.5">Current Session</label>
                  <select
                    value={compareIdA}
                    onChange={e => setCompareIdA(e.target.value)}
                    className="w-full bg-slate-900 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white"
                  >
                    {sessions.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.exercise.replace(/_/g, ' ')} — {new Date(s.endedAt).toLocaleString()} ({s.reps} reps/s)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-meta mb-1.5">Previous Session</label>
                  <select
                    value={compareIdB}
                    onChange={e => setCompareIdB(e.target.value)}
                    className="w-full bg-slate-900 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white"
                  >
                    {sessions.map(s => (
                      <option key={s.id} value={s.id}>
                        {s.exercise.replace(/_/g, ' ')} — {new Date(s.endedAt).toLocaleString()} ({s.reps} reps/s)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!compareResult ? (
                <div className="text-sm text-slate-400">Select two distinct sessions to compare.</div>
              ) : (
                <>
                  {compareResult.warning && (
                    <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" /> {compareResult.warning}
                    </div>
                  )}
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    <DeltaBox label="Volume Delta" value={`${compareResult.repsDelta >= 0 ? '+' : ''}${compareResult.repsDelta}`} />
                    <DeltaBox label="Quality Delta" value={`${compareResult.formScoreDelta >= 0 ? '+' : ''}${compareResult.formScoreDelta}%`} />
                    <DeltaBox label="Duration Delta" value={`${compareResult.durationDeltaSec >= 0 ? '+' : ''}${compareResult.durationDeltaSec}s`} />
                    <DeltaBox label="Avg ROM Delta" value={compareResult.avgRomDeltaDeg !== null ? `${compareResult.avgRomDeltaDeg >= 0 ? '+' : ''}${compareResult.avgRomDeltaDeg}°` : 'N/A'} />
                    <DeltaBox label="Avg Tempo Delta" value={compareResult.avgTempoDeltaMs !== null ? `${compareResult.avgTempoDeltaMs >= 0 ? '+' : ''}${compareResult.avgTempoDeltaMs}ms` : 'N/A'} />
                    <DeltaBox label="Confidence Delta" value={`${compareResult.confidenceDelta >= 0 ? '+' : ''}${compareResult.confidenceDelta}%`} />
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'coaching' && (
            <div className="w-full surface-raised p-6 space-y-4">
              <div>
                <h2 className="text-section mb-1">Verified Adaptive Coaching Log</h2>
                <p className="text-xs text-slate-400">
                  Tracks observable pre-cue vs post-cue feature changes. Single observations are never treated as proof of causation.
                </p>
              </div>
              {coachingEvents.length === 0 ? (
                <div className="text-sm text-slate-400 py-8 text-center">
                  No coaching cue follow-up observations recorded yet. Complete more reps when a cue is active.
                </div>
              ) : (
                <div className="space-y-3">
                  {coachingEvents.map(ev => (
                    <div key={ev.id} className="p-4 rounded-xl border border-white/10 bg-slate-900/45 flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-white text-sm">
                          {ev.exercise.replace(/_/g, ' ')} — "{ev.cueLabel}"
                        </span>
                        <span className={`text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full border ${
                          ev.outcome === 'improved'
                            ? 'text-lime-400 border-lime-500/30 bg-lime-500/10'
                            : ev.outcome === 'unexpected_direction'
                            ? 'text-red-400 border-red-500/30 bg-red-500/10'
                            : 'text-slate-300 border-white/15 bg-white/5'
                        }`}>
                          {ev.outcome.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300">{ev.summary}</p>
                      <div className="text-[11px] text-slate-400 font-mono">
                        Target: {ev.targetFeature.replace(/_/g, ' ')} | Pre conf: {ev.preConfidenceAvg}% → Post conf: {ev.postConfidenceAvg}%
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'records' && (
            <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-5">
              <RecordCard title="Best Volume (Reps / Hold)" entries={Object.entries(records.bestVolume).map(([k, v]) => ({ label: k.replace(/_/g, ' '), value: k === 'plank' ? `${v}s` : `${v} reps` }))} />
              <RecordCard title="Best Assessed Quality" entries={Object.entries(records.bestQualityScore).map(([k, v]) => ({ label: k.replace(/_/g, ' '), value: `${v}%` }))} />
              <RecordCard title="Best Consistency Index" entries={Object.entries(records.bestConsistency).map(([k, v]) => ({ label: k.replace(/_/g, ' '), value: `${v}/100` }))} />
            </div>
          )}
        </>
      )}

      {inspectedRep && (
        <RepForensicsModal rep={inspectedRep} onClose={() => setInspectedRep(null)} />
      )}
    </div>
  );
}

function KpiBox({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="p-3 rounded-xl border border-white/10 bg-slate-900/45">
      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">{label}</div>
      <div className="text-xl font-bold text-white mt-0.5">{value}</div>
      {sub && <div className="text-[10px] text-slate-400 mt-0.5">{sub}</div>}
    </div>
  );
}

function DeltaBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-4 rounded-xl border border-white/10 bg-slate-900/45">
      <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">{label}</div>
      <div className="text-2xl font-bold text-white mt-1">{value}</div>
    </div>
  );
}

function RecordCard({ title, entries }: { title: string; entries: Array<{ label: string; value: string }> }) {
  return (
    <div className="surface-raised p-6">
      <h3 className="text-section mb-4 flex items-center gap-2">
        <Trophy className="w-4 h-4 text-yellow-400" /> {title}
      </h3>
      {entries.length === 0 ? (
        <p className="text-xs text-slate-400">No qualifying records yet.</p>
      ) : (
        <div className="space-y-2.5">
          {entries.map(e => (
            <div key={e.label} className="flex items-center justify-between p-2.5 rounded-lg bg-slate-900/40 border border-white/5">
              <span className="capitalize text-sm text-slate-300">{e.label}</span>
              <span className="font-bold text-lime-400 text-sm">{e.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TrendBarChart({
  title,
  unit,
  points,
  barClass,
}: {
  title: string;
  unit: string;
  points: Array<{ label: string; value: number | null }>;
  barClass: string;
}) {
  const validVals = points.map(p => p.value).filter((v): v is number => v !== null && v > 0);
  const maxVal = validVals.length > 0 ? Math.max(...validVals) : 1;

  return (
    <div className="p-4 rounded-xl border border-white/10 bg-slate-900/45">
      <div className="text-xs font-semibold text-white mb-3">{title}</div>
      {validVals.length === 0 ? (
        <div className="h-28 flex items-center justify-center text-xs text-slate-500">Not measured for this exercise</div>
      ) : (
        <div className="h-28 flex items-end gap-2">
          {points.map((p, i) => {
            const pct = p.value !== null && p.value > 0 ? Math.max(10, (p.value / maxVal) * 100) : 0;
            return (
              <div key={i} className="flex-1 flex flex-col items-center h-full justify-end">
                <div className="text-[10px] font-mono text-slate-300 mb-1">{p.value !== null ? `${p.value}${unit}` : '—'}</div>
                <div className="w-full flex-1 bg-slate-950/60 rounded-t-md flex items-end overflow-hidden">
                  <div className={`w-full rounded-t-md ${barClass}`} style={{ height: `${pct}%` }} />
                </div>
                <div className="text-[9px] text-slate-500 mt-1 truncate max-w-full">{p.label}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
