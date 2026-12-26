// Unified application settings & privacy consent storage.
// Fixes the historical camera device key mismatch between UserProfile and usePoseDetection.

export const SETTINGS_KEYS = {
  CAMERA_DEVICE_ID: 'repCoach_cameraDeviceId',
  LEGACY_CAMERA_DEVICE_ID: 'repCoach_camera_deviceId',
  THEME: 'repCoach_theme',
  VOICE: 'repCoach_voice',
  PERSONALITY: 'repCoach_personality',
  NOTIFICATIONS: 'repCoach_notifications',
  SHOW_SKELETON: 'repCoach_showSkeleton',
  SHOW_AR_AVATAR: 'repCoach_showArAvatar',
  CONSENT_EXTERNAL_VISION: 'repCoach_consentExternalVision',
  CONSENT_LOCAL_REPLAY: 'repCoach_consentLocalReplay',
  USER_GOALS: 'repCoach_userGoals',
} as const;

export type ThemeMode = 'dark' | 'light';
export type CoachPersonality = 'supportive' | 'drill_sergeant';

export interface AppSettings {
  cameraDeviceId: string;
  theme: ThemeMode;
  voiceEnabled: boolean;
  coachPersonality: CoachPersonality;
  notificationsEnabled: boolean;
  showSkeletonOverlay: boolean;
  showArAvatar: boolean;
  consentExternalVision: boolean;
  consentLocalReplay: boolean;
  userGoals: string[];
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private browsing errors cleanly
  }
}

export function getCameraDeviceId(): string {
  const current = readStorage(SETTINGS_KEYS.CAMERA_DEVICE_ID);
  if (current) return current;
  // One-time migration from legacy mismatched key
  const legacy = readStorage(SETTINGS_KEYS.LEGACY_CAMERA_DEVICE_ID);
  if (legacy) {
    writeStorage(SETTINGS_KEYS.CAMERA_DEVICE_ID, legacy);
    try {
      localStorage.removeItem(SETTINGS_KEYS.LEGACY_CAMERA_DEVICE_ID);
    } catch {
      // ignore
    }
    return legacy;
  }
  return '';
}

export function setCameraDeviceId(deviceId: string): void {
  writeStorage(SETTINGS_KEYS.CAMERA_DEVICE_ID, deviceId);
}

export function getThemeMode(): ThemeMode {
  return readStorage(SETTINGS_KEYS.THEME) === 'light' ? 'light' : 'dark';
}

export function setThemeMode(mode: ThemeMode): void {
  writeStorage(SETTINGS_KEYS.THEME, mode);
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('light-theme', mode === 'light');
    document.documentElement.dataset.theme = mode;
  }
}

export function getAppSettings(): AppSettings {
  let userGoals: string[] = [];
  const rawGoals = readStorage(SETTINGS_KEYS.USER_GOALS);
  if (rawGoals) {
    try {
      const parsed = JSON.parse(rawGoals);
      if (Array.isArray(parsed)) userGoals = parsed.filter(g => typeof g === 'string');
    } catch {
      userGoals = [];
    }
  }

  return {
    cameraDeviceId: getCameraDeviceId(),
    theme: getThemeMode(),
    voiceEnabled: readStorage(SETTINGS_KEYS.VOICE) !== 'false',
    coachPersonality: readStorage(SETTINGS_KEYS.PERSONALITY) === 'drill_sergeant' ? 'drill_sergeant' : 'supportive',
    notificationsEnabled: readStorage(SETTINGS_KEYS.NOTIFICATIONS) === 'true',
    showSkeletonOverlay: readStorage(SETTINGS_KEYS.SHOW_SKELETON) !== 'false',
    showArAvatar: readStorage(SETTINGS_KEYS.SHOW_AR_AVATAR) === 'true', // Off by default for performance
    consentExternalVision: readStorage(SETTINGS_KEYS.CONSENT_EXTERNAL_VISION) === 'true',
    consentLocalReplay: readStorage(SETTINGS_KEYS.CONSENT_LOCAL_REPLAY) === 'true',
    userGoals,
  };
}

export function updateAppSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void {
  switch (key) {
    case 'cameraDeviceId':
      setCameraDeviceId(String(value));
      break;
    case 'theme':
      setThemeMode(value as ThemeMode);
      break;
    case 'voiceEnabled':
      writeStorage(SETTINGS_KEYS.VOICE, String(Boolean(value)));
      break;
    case 'coachPersonality':
      writeStorage(SETTINGS_KEYS.PERSONALITY, String(value));
      break;
    case 'notificationsEnabled':
      writeStorage(SETTINGS_KEYS.NOTIFICATIONS, String(Boolean(value)));
      break;
    case 'showSkeletonOverlay':
      writeStorage(SETTINGS_KEYS.SHOW_SKELETON, String(Boolean(value)));
      break;
    case 'showArAvatar':
      writeStorage(SETTINGS_KEYS.SHOW_AR_AVATAR, String(Boolean(value)));
      break;
    case 'consentExternalVision':
      writeStorage(SETTINGS_KEYS.CONSENT_EXTERNAL_VISION, String(Boolean(value)));
      break;
    case 'consentLocalReplay':
      writeStorage(SETTINGS_KEYS.CONSENT_LOCAL_REPLAY, String(Boolean(value)));
      break;
    case 'userGoals':
      writeStorage(SETTINGS_KEYS.USER_GOALS, JSON.stringify(value));
      break;
  }
}
