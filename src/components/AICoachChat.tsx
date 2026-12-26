import React, { useState, useRef, useEffect } from 'react';
import { MessageCircle, X, Send, Paperclip, FileText, Image as ImageIcon, Loader2, ShieldAlert } from 'lucide-react';
import {
  sendChatMessageToCoach,
  fileToBase64,
  type ChatMessage,
  type CoachContextSummary,
} from '../lib/genAI';
import {
  loadCoachingEvents,
  loadDetailedSessions,
  loadMovementProfiles,
  loadStats,
} from '../lib/achievements';

interface Props {
  userId?: string | null;
  isGuest?: boolean;
}

const MAX_FILE_BYTES = 1_800_000;

export function AICoachChat({ userId, isGuest = true }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'model',
      tag: 'guidance',
      source: 'local_deterministic',
      text: "Hi! I'm RepCoach AI. Ask me about your recorded sessions, movement baselines, or exercise setup. I distinguish measured facts from general guidance and never invent workout data.",
    },
  ]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadConsent, setUploadConsent] = useState(false);
  const [errorNote, setErrorNote] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  const buildContextSummary = async (): Promise<CoachContextSummary | undefined> => {
    if (!userId) return undefined;
    try {
      const [stats, sessions, baselines, coachingEvents] = await Promise.all([
        loadStats(userId, isGuest),
        loadDetailedSessions(userId, isGuest),
        loadMovementProfiles(userId, isGuest),
        loadCoachingEvents(userId, isGuest),
      ]);
      return {
        totalWorkouts: stats.totalWorkouts,
        totalReps: stats.totalReps,
        currentDailyStreak: stats.currentDailyStreak,
        recentSessions: sessions.slice(0, 6).map(s => ({
          exercise: s.exercise,
          date: new Date(s.endedAt).toISOString().slice(0, 10),
          reps: s.reps,
          holdSeconds: s.exercise === 'plank' ? s.reps : undefined,
          formScore: s.formScore,
          confidenceTier: s.trackingTier,
          topObservations: s.repRecords.flatMap(r => r.observations.map(o => o.label)).slice(0, 3),
        })),
        baselines: baselines.map(b => ({
          exercise: b.exercise,
          sampleCount: b.sampleCount,
          avgRomDeg: b.avgRomDeg,
          avgTempoMs: b.avgTempoMs,
          symmetryDiffDeg: b.avgSymmetryDiffDeg,
          confidenceAvg: b.avgConfidenceScore,
        })),
        recentCoachingOutcomes: coachingEvents.slice(0, 5).map(e => ({
          exercise: e.exercise,
          cueLabel: e.cueLabel,
          outcome: e.outcome,
        })),
      };
    } catch {
      return undefined;
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorNote(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setErrorNote('File is larger than 1.8 MB. Please choose a smaller image or PDF.');
      return;
    }
    setSelectedFile(file);
    setUploadConsent(false);
  };

  const handleSend = async () => {
    if (!input.trim() && !selectedFile) return;
    if (selectedFile && !uploadConsent) {
      setErrorNote('Please check the consent box before uploading an image or PDF.');
      return;
    }
    setErrorNote(null);

    let attachmentData: ChatMessage['attachment'];
    if (selectedFile) {
      const base64 = await fileToBase64(selectedFile);
      attachmentData = {
        data: base64,
        mimeType: selectedFile.type,
        fileName: selectedFile.name,
      };
    }

    const userMsg: ChatMessage = {
      role: 'user',
      text: input.trim(),
      attachment: attachmentData,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSelectedFile(null);
    setUploadConsent(false);
    setIsTyping(true);

    const contextSummary = await buildContextSummary();
    const reply = await sendChatMessageToCoach(messages.slice(1), userMsg.text, {
      attachment: attachmentData ? { data: attachmentData.data, mimeType: attachmentData.mimeType } : undefined,
      consentGranted: Boolean(attachmentData),
      contextSummary,
    });

    setMessages(prev => [
      ...prev,
      {
        role: 'model',
        text: reply.text,
        tag: reply.tag,
        source: reply.source,
      },
    ]);
    setIsTyping(false);
  };

  const tagLabel = (tag?: ChatMessage['tag']) => {
    if (tag === 'measured') return 'Measured Facts';
    if (tag === 'interpretation') return 'AI Interpretation';
    if (tag === 'safety') return 'Safety Note';
    if (tag === 'guidance') return 'General Guidance';
    return null;
  };

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        aria-label="Open RepCoach AI Coach"
        className={`fixed bottom-5 right-5 w-14 h-14 bg-lime-500 hover:bg-lime-400 text-slate-950 rounded-full shadow-xl flex items-center justify-center transition-transform ${
          isOpen ? 'scale-0 pointer-events-none' : 'scale-100'
        } z-40`}
      >
        <MessageCircle size={26} />
      </button>

      <div
        className={`fixed bottom-5 right-5 w-[min(24rem,calc(100vw-2rem))] h-[min(34rem,calc(100vh-5rem))] surface-float border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all duration-200 origin-bottom-right z-50 ${
          isOpen ? 'scale-100 opacity-100' : 'scale-90 opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-3 bg-slate-900/80 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2 text-white font-bold text-sm">
              <MessageCircle className="text-lime-400" size={18} /> RepCoach AI
            </div>
            <div className="text-[10px] text-slate-400">
              {isGuest ? 'Local grounded mode (sign in for cloud AI)' : 'Context-aware coaching assistant'}
            </div>
          </div>
          <button onClick={() => setIsOpen(false)} aria-label="Close AI Coach" className="text-slate-400 hover:text-white p-1">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((msg, idx) => {
            const label = msg.role === 'model' ? tagLabel(msg.tag) : null;
            return (
              <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[88%] rounded-2xl p-3 text-sm ${
                    msg.role === 'user'
                      ? 'bg-lime-500 text-slate-950 font-medium rounded-br-sm'
                      : 'bg-slate-900/80 text-slate-200 border border-white/10 rounded-bl-sm'
                  }`}
                >
                  {label && (
                    <div className={`text-[10px] uppercase tracking-wider font-bold mb-1 ${
                      msg.tag === 'safety' ? 'text-amber-400' : msg.tag === 'measured' ? 'text-sky-400' : 'text-lime-400'
                    }`}>
                      {label}
                    </div>
                  )}
                  {msg.attachment && (
                    <div className="mb-1.5 p-1.5 bg-black/15 rounded-lg flex items-center gap-1.5 text-xs">
                      {msg.attachment.mimeType.startsWith('image') ? <ImageIcon size={13} /> : <FileText size={13} />}
                      <span className="truncate">{msg.attachment.fileName || 'Attachment'}</span>
                    </div>
                  )}
                  {msg.text && <p className="whitespace-pre-wrap leading-relaxed text-[13px]">{msg.text}</p>}
                </div>
              </div>
            );
          })}
          {isTyping && (
            <div className="flex justify-start">
              <div className="bg-slate-900/80 border border-white/10 rounded-2xl px-4 py-3 text-xs text-slate-400 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-lime-400" /> Thinking…
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {errorNote && (
          <div className="px-3 py-2 bg-amber-500/15 border-t border-amber-500/30 text-amber-200 text-xs flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" /> {errorNote}
          </div>
        )}

        {selectedFile && (
          <div className="px-3 py-2 bg-slate-900/90 border-t border-white/10 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-200">
              <span className="truncate flex items-center gap-1.5">
                {selectedFile.type.startsWith('image') ? <ImageIcon size={14} className="text-lime-400" /> : <FileText size={14} className="text-lime-400" />}
                {selectedFile.name}
              </span>
              <button onClick={() => setSelectedFile(null)} className="text-slate-400 hover:text-red-400">
                <X size={14} />
              </button>
            </div>
            <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={uploadConsent}
                onChange={e => setUploadConsent(e.target.checked)}
                className="mt-0.5 accent-lime-500"
              />
              <span>I consent to upload this file to the server AI endpoint for this single request.</span>
            </label>
          </div>
        )}

        <div className="p-2.5 bg-slate-900/80 border-t border-white/10">
          <div className="flex items-end gap-1.5 bg-slate-950/70 border border-white/10 rounded-xl p-1">
            <input
              type="file"
              ref={fileInputRef}
              className="hidden"
              accept="image/jpeg,image/png,application/pdf"
              onChange={handleFileChange}
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach image or PDF"
              className="p-2 text-slate-400 hover:text-lime-400"
            >
              <Paperclip size={18} />
            </button>
            <textarea
              className="flex-1 bg-transparent text-white text-sm resize-none outline-none py-1.5 px-1 min-h-[36px] max-h-[96px]"
              placeholder="Ask about progress or form…"
              rows={1}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
            />
            <button
              onClick={handleSend}
              disabled={isTyping || (!input.trim() && !selectedFile)}
              aria-label="Send message"
              className="p-2 bg-lime-500 text-slate-950 rounded-lg hover:bg-lime-400 disabled:opacity-40"
            >
              <Send size={16} />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
