import { X, CheckCircle2, AlertTriangle, HelpCircle, Clock, ShieldCheck, Activity } from 'lucide-react';
import type { RepForensicRecord } from '../lib/movement/types';

interface Props {
  rep: RepForensicRecord;
  onClose: () => void;
}

const phaseColors: Record<string, string> = {
  setup: 'bg-slate-600',
  descent: 'bg-sky-500',
  concentric: 'bg-sky-500',
  open: 'bg-sky-500',
  bottom: 'bg-lime-500',
  peak: 'bg-lime-500',
  ascent: 'bg-indigo-500',
  eccentric: 'bg-indigo-500',
  close: 'bg-indigo-500',
  completion: 'bg-slate-500',
};

export function RepForensicsModal({ rep, onClose }: Props) {
  const totalPhaseMs = Math.max(
    1,
    rep.phases.reduce((sum, p) => sum + Math.max(1, p.durationMs), 0)
  );

  const statusMeta =
    rep.status === 'optimal'
      ? { label: 'Optimal', color: 'text-lime-400 border-lime-500/30 bg-lime-500/10', Icon: CheckCircle2 }
      : rep.status === 'deviation_observed'
      ? { label: 'Deviation Observed', color: 'text-amber-400 border-amber-500/30 bg-amber-500/10', Icon: AlertTriangle }
      : rep.status === 'uncertain'
      ? { label: 'Uncertain Assessment', color: 'text-sky-400 border-sky-500/30 bg-sky-500/10', Icon: HelpCircle }
      : { label: 'Not Assessed (Low Confidence)', color: 'text-slate-300 border-slate-500/30 bg-slate-500/10', Icon: HelpCircle };

  const StatusIcon = statusMeta.Icon;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Repetition ${rep.repNumber} Forensics`}
    >
      <div className="surface-float border border-white/10 rounded-2xl w-full max-w-2xl max-h-[88vh] overflow-y-auto p-6 sm:p-7 shadow-2xl">
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <div className="text-meta mb-1">Repetition Forensics</div>
            <h2 className="text-2xl font-bold text-white flex items-center gap-3">
              Rep #{rep.repNumber}
              <span className="text-sm font-medium text-slate-400 capitalize">
                {rep.exercise.replace(/_/g, ' ')}
              </span>
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close forensics dialog"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Banner */}
        <div className={`p-4 rounded-xl border mb-6 flex items-start gap-3 ${statusMeta.color}`}>
          <StatusIcon className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-sm">{statusMeta.label}</div>
            <p className="text-xs opacity-90 mt-1 leading-relaxed">{rep.whyAssessed}</p>
          </div>
        </div>

        {/* Movement Phase Timeline */}
        <div className="mb-6">
          <div className="flex items-center gap-2 text-meta mb-2">
            <Clock className="w-3.5 h-3.5 text-lime-400" /> Phase Timeline ({rep.durationMs} ms total)
          </div>
          <div className="w-full h-9 rounded-xl overflow-hidden flex border border-white/10 bg-slate-900/60">
            {rep.phases.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                No phase breakdown captured
              </div>
            ) : (
              rep.phases.map((seg, idx) => {
                const widthPct = Math.max(8, (seg.durationMs / totalPhaseMs) * 100);
                return (
                  <div
                    key={`${seg.phase}-${idx}`}
                    className={`${phaseColors[seg.phase] || 'bg-slate-600'} h-full flex flex-col items-center justify-center text-[10px] font-bold text-white border-r border-black/30 last:border-r-0 px-1`}
                    style={{ width: `${widthPct}%` }}
                    title={`${seg.phase}: ${seg.durationMs}ms${seg.peakAngleDeg !== undefined ? ` (peak ${seg.peakAngleDeg}°)` : ''}`}
                  >
                    <span className="truncate max-w-full uppercase">{seg.phase}</span>
                    <span className="opacity-80">{seg.durationMs}ms</span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Measured Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6">
          <MetricTile label="Range of Motion" value={rep.romDeg !== undefined ? `${rep.romDeg}°` : 'N/A'} sub={rep.baselineDeltaRomDeg !== undefined ? `${rep.baselineDeltaRomDeg >= 0 ? '+' : ''}${rep.baselineDeltaRomDeg}° vs baseline` : undefined} />
          <MetricTile label="Peak / Bottom Angle" value={rep.bottomAngleDeg !== undefined ? `${rep.bottomAngleDeg}°` : 'N/A'} />
          <MetricTile label="Tempo (Total)" value={`${(rep.durationMs / 1000).toFixed(2)}s`} sub={rep.baselineDeltaTempoMs !== undefined ? `${rep.baselineDeltaTempoMs >= 0 ? '+' : ''}${rep.baselineDeltaTempoMs}ms vs baseline` : undefined} />
          <MetricTile label="Descent / Ascent" value={rep.descentDurationMs ? `${(rep.descentDurationMs / 1000).toFixed(2)}s / ${((rep.ascentDurationMs ?? 0) / 1000).toFixed(2)}s` : 'N/A'} />
          <MetricTile label="L–R Difference" value={rep.symmetryDiffDeg !== undefined ? `${rep.symmetryDiffDeg}°` : 'N/A'} sub="Small differences are natural" />
          <MetricTile label="Tracking Confidence" value={`${rep.confidenceScore}%`} sub={`${rep.trackingTier.replace(/_/g, ' ')} • Stability ${rep.stabilityScore}%`} />
        </div>

        {/* Observations */}
        <div className="mb-6">
          <div className="flex items-center gap-2 text-meta mb-3">
            <Activity className="w-3.5 h-3.5 text-sky-400" /> Observations ({rep.observations.length})
          </div>
          {rep.observations.length === 0 ? (
            <div className="p-4 rounded-xl border border-white/5 bg-slate-900/40 text-sm text-slate-400 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-lime-400" />
              No rule deviations observed within the confidence threshold for this repetition.
            </div>
          ) : (
            <div className="space-y-2">
              {rep.observations.map((obs, idx) => (
                <div key={`${obs.code}-${idx}`} className="p-3.5 rounded-xl border border-white/10 bg-slate-900/50">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-semibold text-sm text-white">{obs.label}</span>
                    <span className="text-[11px] font-mono text-slate-400 uppercase">
                      {obs.phase} • {obs.confidence}% conf
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">{obs.explanation}</p>
                  {(obs.measuredValue !== undefined || obs.expectedRange) && (
                    <div className="text-[11px] text-slate-400 mt-1 font-mono">
                      Measured: {obs.measuredValue ?? 'n/a'} {obs.expectedRange ? `| Target range: ${obs.expectedRange}` : ''}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={onClose}
          className="w-full bg-lime-500 hover:bg-lime-400 text-slate-950 font-bold py-2.5 rounded-xl transition-colors"
        >
          Close Inspector
        </button>
      </div>
    </div>
  );
}

function MetricTile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="p-3 rounded-xl border border-white/10 bg-slate-900/45">
      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold mb-1">{label}</div>
      <div className="text-lg font-bold text-white leading-tight">{value}</div>
      {sub && <div className="text-[10px] text-slate-400 mt-1">{sub}</div>}
    </div>
  );
}
