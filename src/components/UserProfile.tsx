import { useEffect, useState, useRef } from 'react';
import {
  Trophy,
  Activity,
  Flame,
  LogOut,
  Settings,
  Video,
  Sun,
  Moon,
  Bell,
  Camera,
  Mic,
  Shield,
  Download,
  Trash2,
} from 'lucide-react';
import { sfx } from '../lib/sounds';
import {
  exportAllUserData,
  getRankFromXP,
  loadStats,
  saveStats,
  wipeAllUserData,
  type UserStats,
} from '../lib/achievements';
import {
  getAppSettings,
  setThemeMode,
  updateAppSetting,
  type CoachPersonality,
} from '../lib/settings';
import { CountUpNumber } from './CountUpNumber';

interface Props {
  userId: string;
  isGuest: boolean;
  username: string;
  photoURL?: string | null;
  onLogout: () => void;
  onPhotoUpdate?: (photo: string) => void;
}

export function UserProfile({ userId, isGuest, username, photoURL, onLogout, onPhotoUpdate }: Props) {
  const [stats, setStats] = useState<UserStats | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);

  const initial = getAppSettings();
  const [selectedCamera, setSelectedCamera] = useState(initial.cameraDeviceId);
  const [isLightMode, setIsLightMode] = useState(initial.theme === 'light');
  const [notificationsEnabled, setNotificationsEnabled] = useState(initial.notificationsEnabled);
  const [voiceEnabled, setVoiceEnabled] = useState(initial.voiceEnabled);
  const [coachPersonality, setCoachPersonality] = useState<CoachPersonality>(initial.coachPersonality);
  const [consentExternalVision, setConsentExternalVision] = useState(initial.consentExternalVision);
  const [consentLocalReplay, setConsentLocalReplay] = useState(initial.consentLocalReplay);
  const [showSkeleton, setShowSkeleton] = useState(initial.showSkeletonOverlay);
  const [showArAvatar, setShowArAvatar] = useState(initial.showArAvatar);
  const [weight, setWeight] = useState<number | ''>('');
  const [height, setHeight] = useState<number | ''>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function load() {
      const data = await loadStats(userId, isGuest);
      setStats(data);
      setWeight(data.weight || '');
      setHeight(data.height || '');
    }
    load();

    if (navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices().then(devices => {
        const videoDevices = devices.filter(d => d.kind === 'videoinput');
        setCameras(videoDevices);
        const saved = getAppSettings().cameraDeviceId;
        if (saved && videoDevices.find(d => d.deviceId === saved)) {
          setSelectedCamera(saved);
        } else if (videoDevices.length > 0) {
          setSelectedCamera(videoDevices[0].deviceId);
        }
      }).catch(() => {});
    }
  }, [userId, isGuest]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = event => {
      const img = new Image();
      img.onload = async () => {
        const canvas = document.createElement('canvas');
        const maxSize = 200;
        let w = img.width;
        let h = img.height;
        if (w > h && w > maxSize) { h *= maxSize / w; w = maxSize; }
        else if (h > maxSize) { w *= maxSize / h; h = maxSize; }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const base64 = canvas.toDataURL('image/jpeg', 0.8);
          if (stats) {
            const updated = { ...stats, profilePicture: base64 };
            setStats(updated);
            await saveStats(userId, updated, isGuest);
          }
          onPhotoUpdate?.(base64);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleBodyMetricSave = async (field: 'weight' | 'height', raw: string) => {
    const num = raw === '' ? '' : Number(raw);
    if (field === 'weight') setWeight(num);
    else setHeight(num);
    if (stats) {
      const updated = { ...stats, [field]: typeof num === 'number' && num > 0 ? num : undefined };
      setStats(updated);
      await saveStats(userId, updated, isGuest);
    }
  };

  const toggleTheme = () => {
    const next = !isLightMode;
    setIsLightMode(next);
    setThemeMode(next ? 'light' : 'dark');
    sfx.playClick();
  };

  const handleCameraChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value;
    setSelectedCamera(id);
    updateAppSetting('cameraDeviceId', id);
  };

  const toggleVoice = () => {
    const next = !voiceEnabled;
    setVoiceEnabled(next);
    sfx.setVoiceEnabled(next);
    updateAppSetting('voiceEnabled', next);
  };

  const toggleNotifications = async () => {
    if (!notificationsEnabled && window.Notification) {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setStatusMessage('Notification permission was declined by your browser.');
        return;
      }
    }
    const next = !notificationsEnabled;
    setNotificationsEnabled(next);
    updateAppSetting('notificationsEnabled', next);
  };

  const handleExportData = async () => {
    const data = await exportAllUserData(userId, isGuest);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `repcoach-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('Full data export downloaded.');
  };

  const handleDeleteAllData = async () => {
    const confirmed = confirm(
      'Permanently delete all your RepCoach sessions, Movement Passport baselines, plans, and coaching events?'
    );
    if (!confirmed) return;
    await wipeAllUserData(userId, isGuest);
    setStatusMessage('All RepCoach workout data has been deleted.');
    const refreshed = await loadStats(userId, isGuest);
    setStats(refreshed);
  };

  const safeStats = stats || ({ totalReps: 0, totalWorkouts: 0, currentDailyStreak: 0, highestStreak: 0, xp: 0, badges: {} } as UserStats);
  const rank = getRankFromXP(safeStats.xp || 0);
  const badgesList = Object.values(safeStats.badges || {});

  const bmi =
    typeof weight === 'number' && typeof height === 'number' && height > 0
      ? (weight / ((height / 100) * (height / 100))).toFixed(1)
      : null;

  return (
    <div className="flex flex-col items-center min-h-screen pt-24 pb-16 px-4 sm:px-6 relative z-10 w-full max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="surface-hero w-full p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-6">
        <div className="relative cursor-pointer group shrink-0" onClick={() => fileInputRef.current?.click()}>
          <input type="file" accept="image/*" ref={fileInputRef} className="hidden" onChange={handleImageUpload} />
          {safeStats.profilePicture || photoURL ? (
            <img src={safeStats.profilePicture || photoURL!} alt={username} className="w-24 h-24 rounded-2xl border border-white/10 object-cover" />
          ) : (
            <div className="w-24 h-24 rounded-2xl bg-slate-800 border border-white/10 flex items-center justify-center text-3xl font-bold text-white">
              {username.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="absolute inset-0 rounded-2xl bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
            <Camera className="w-6 h-6 text-white" />
          </div>
        </div>

        <div className="flex-1 text-center sm:text-left">
          <h1 className="text-display text-white">{username}</h1>
          <div className="flex items-center justify-center sm:justify-start gap-2 mt-1">
            <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 ${rank.color}`}>
              {rank.icon} {rank.name}
            </span>
            {isGuest && (
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/25">
                Guest Mode
              </span>
            )}
          </div>
        </div>

        <button
          onClick={() => { sfx.playClick(); onLogout(); }}
          className="px-5 py-2.5 rounded-xl border border-red-500/30 text-red-400 hover:bg-red-500 hover:text-white font-semibold text-sm flex items-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" /> Sign Out
        </button>
      </div>

      {statusMessage && (
        <div className="w-full p-3.5 rounded-xl bg-lime-500/10 border border-lime-500/30 text-lime-300 text-xs">
          {statusMessage}
        </div>
      )}

      {/* Career Stats */}
      <div className="w-full grid grid-cols-3 gap-4">
        <div className="surface-raised p-5 text-center">
          <div className="text-meta flex items-center justify-center gap-1 mb-1">
            <Activity className="w-3.5 h-3.5 text-lime-400" /> Reps
          </div>
          <div className="text-3xl font-black text-white"><CountUpNumber value={safeStats.totalReps} /></div>
        </div>
        <div className="surface-raised p-5 text-center">
          <div className="text-meta flex items-center justify-center gap-1 mb-1">
            <Trophy className="w-3.5 h-3.5 text-sky-400" /> Best Streak
          </div>
          <div className="text-3xl font-black text-white"><CountUpNumber value={safeStats.highestStreak} /></div>
        </div>
        <div className="surface-raised p-5 text-center">
          <div className="text-meta flex items-center justify-center gap-1 mb-1">
            <Flame className="w-3.5 h-3.5 text-orange-400" /> Daily Streak
          </div>
          <div className="text-3xl font-black text-orange-400"><CountUpNumber value={safeStats.currentDailyStreak} /></div>
        </div>
      </div>

      <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Preferences & Device Settings */}
        <div className="surface-raised p-6 space-y-4">
          <h2 className="text-section flex items-center gap-2">
            <Settings className="w-4 h-4 text-slate-400" /> Preferences & Camera
          </h2>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-meta mb-1">Weight (kg)</label>
              <input
                type="number"
                value={weight}
                onChange={e => handleBodyMetricSave('weight', e.target.value)}
                placeholder="70"
                className="w-full bg-slate-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-meta mb-1">Height (cm)</label>
              <input
                type="number"
                value={height}
                onChange={e => handleBodyMetricSave('height', e.target.value)}
                placeholder="175"
                className="w-full bg-slate-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
              />
            </div>
          </div>
          {bmi && (
            <div className="text-xs text-slate-400">
              Calculated BMI reference: <strong className="text-white">{bmi}</strong> (general indicator only, not a medical measure).
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/5">
            <div className="flex items-center gap-2 text-sm text-white font-medium">
              <Video className="w-4 h-4 text-lime-400" /> Default Camera
            </div>
            <select
              value={selectedCamera}
              onChange={handleCameraChange}
              className="max-w-[200px] bg-slate-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
            >
              {cameras.length === 0 ? (
                <option value="">System default</option>
              ) : (
                cameras.map((c, i) => (
                  <option key={c.deviceId} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>
                ))
              )}
            </select>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-white font-medium">
              <Mic className="w-4 h-4 text-pink-400" /> Coaching Tone
            </div>
            <select
              value={coachPersonality}
              onChange={e => {
                const v = e.target.value as CoachPersonality;
                setCoachPersonality(v);
                updateAppSetting('coachPersonality', v);
              }}
              className="bg-slate-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
            >
              <option value="supportive">Supportive</option>
              <option value="drill_sergeant">Direct / High-Energy</option>
            </select>
          </div>

          <SettingToggle label="Theme Mode" sub={isLightMode ? 'Light theme (native tokens)' : 'Dark theme'} icon={isLightMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-400" />} checked={isLightMode} onToggle={toggleTheme} />
          <SettingToggle label="Spoken Coaching" sub="Voice cues & rep milestones" icon={<Mic className="w-4 h-4 text-lime-400" />} checked={voiceEnabled} onToggle={toggleVoice} />
          <SettingToggle label="Skeleton Overlay" sub="Show tracked pose lines on camera" icon={<Activity className="w-4 h-4 text-sky-400" />} checked={showSkeleton} onToggle={() => { const n = !showSkeleton; setShowSkeleton(n); updateAppSetting('showSkeletonOverlay', n); }} />
          <SettingToggle label="3D AR Avatar (Optional)" sub="Extra GPU load during live workout" icon={<Activity className="w-4 h-4 text-purple-400" />} checked={showArAvatar} onToggle={() => { const n = !showArAvatar; setShowArAvatar(n); updateAppSetting('showArAvatar', n); }} />
          <SettingToggle label="Notifications" sub="Optional workout reminders" icon={<Bell className="w-4 h-4 text-yellow-400" />} checked={notificationsEnabled} onToggle={toggleNotifications} />
        </div>

        {/* Privacy & Data Controls */}
        <div className="surface-raised p-6 space-y-4">
          <h2 className="text-section flex items-center gap-2">
            <Shield className="w-4 h-4 text-lime-400" /> Privacy & Data Controls
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Pose detection runs locally inside your browser. Camera frames never leave your device unless you explicitly opt in below.
          </p>

          <SettingToggle
            label="External AI Snapshot Analysis"
            sub="Allow sending 1 frame to /api/vision-coach when form deviates repeatedly"
            icon={<Camera className="w-4 h-4 text-sky-400" />}
            checked={consentExternalVision}
            onToggle={() => {
              const n = !consentExternalVision;
              setConsentExternalVision(n);
              updateAppSetting('consentExternalVision', n);
            }}
          />
          <SettingToggle
            label="Optional Local Video Replay"
            sub="Keep a short in-memory buffer of your best rep for review (never uploaded)"
            icon={<Video className="w-4 h-4 text-lime-400" />}
            checked={consentLocalReplay}
            onToggle={() => {
              const n = !consentLocalReplay;
              setConsentLocalReplay(n);
              updateAppSetting('consentLocalReplay', n);
            }}
          />

          <div className="pt-4 border-t border-white/10 space-y-2.5">
            <button
              onClick={handleExportData}
              className="w-full surface-float border border-white/15 hover:border-lime-500/40 text-white font-semibold py-2.5 px-4 rounded-xl text-sm flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4 text-lime-400" /> Export All My Data (JSON)
            </button>
            <button
              onClick={handleDeleteAllData}
              className="w-full border border-red-500/30 hover:bg-red-500/15 text-red-400 font-semibold py-2.5 px-4 rounded-xl text-sm flex items-center justify-center gap-2"
            >
              <Trash2 className="w-4 h-4" /> Delete All Workout Data
            </button>
          </div>
        </div>
      </div>

      {/* Achievements */}
      <div className="w-full surface-raised p-6">
        <h2 className="text-section mb-4 flex items-center gap-2">
          <Trophy className="w-4 h-4 text-yellow-400" /> Achievements
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {badgesList.map(badge => {
            const unlocked = Boolean(badge.unlockedAt);
            return (
              <div
                key={badge.id}
                className={`p-4 rounded-xl border ${
                  unlocked ? 'border-lime-500/30 bg-lime-500/10' : 'border-white/5 bg-slate-900/30 opacity-60'
                } flex items-center gap-3`}
              >
                <span className={`text-3xl ${!unlocked ? 'grayscale' : ''}`}>{badge.icon}</span>
                <div>
                  <div className="font-bold text-sm text-white">{badge.title}</div>
                  <div className="text-xs text-slate-400">{badge.description}</div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SettingToggle({
  label,
  sub,
  icon,
  checked,
  onToggle,
}: {
  label: string;
  sub: string;
  icon: React.ReactNode;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="flex items-start gap-2.5 min-w-0">
        <span className="mt-0.5 shrink-0">{icon}</span>
        <div>
          <div className="text-sm font-semibold text-white">{label}</div>
          <div className="text-[11px] text-slate-400">{sub}</div>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={`w-12 h-6 rounded-full p-0.5 transition-colors shrink-0 ${checked ? 'bg-lime-500' : 'bg-slate-700'}`}
      >
        <div className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-6' : 'translate-x-0'}`} />
      </button>
    </div>
  );
}
