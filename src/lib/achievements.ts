import {
  deleteAllUserCloudData,
  deleteMovementProfile,
  deleteWorkoutPlan,
  fetchCoachingEvents,
  fetchMovementProfiles,
  fetchUserStats,
  fetchWorkoutPlans,
  fetchWorkoutSessions,
  saveCoachingEvent,
  saveMovementProfile,
  saveUserStats,
  saveWorkoutPlan,
  saveWorkoutSessionRecord,
  updateWorkoutSessionNotes,
} from './firestore';
import { getExerciseDefinition } from './movement/exercises';
import type {
  CoachingEventRecord,
  ExerciseType,
  MovementBaseline,
  WorkoutPlan,
  WorkoutSessionRecord,
} from './movement/types';

export interface Badge {
  id: string;
  title: string;
  description: string;
  icon: string;
  unlockedAt?: number;
}

export interface WorkoutSession {
  id: string;
  date: number;
  exercise: string;
  reps: number;
  formScore: number;
  calories: number;
  durationSeconds: number;
  trackingMode?: 'reps' | 'hold';
  confidenceAvg?: number;
  consistencyIndex?: number | null;
}

export interface PersonalRecords {
  squat: number;
  pushup: number;
  lunge: number;
  bicep_curl: number;
  shoulder_press: number;
  jumping_jack: number;
  plank: number;
}

export interface UserStats {
  totalReps: number;
  totalWorkouts: number;
  highestStreak: number;
  currentDailyStreak: number;
  lastWorkoutDate: number | null;
  badges: Record<string, Badge>;
  workoutHistory: WorkoutSession[];
  personalRecords: PersonalRecords;
  weight?: number;
  height?: number;
  profilePicture?: string;
  xp: number;
}

export const DEFAULT_PERSONAL_RECORDS: PersonalRecords = {
  squat: 0,
  pushup: 0,
  lunge: 0,
  bicep_curl: 0,
  shoulder_press: 0,
  jumping_jack: 0,
  plank: 0,
};

export const defaultBadges: Record<string, Badge> = {
  first_workout: {
    id: 'first_workout',
    title: 'First Steps',
    description: 'Completed your first tracked session.',
    icon: '🎯',
  },
  calibrated: {
    id: 'calibrated',
    title: 'Movement Passport',
    description: 'Built your first personal movement baseline.',
    icon: '🧬',
  },
  century_club: {
    id: 'century_club',
    title: 'Century Club',
    description: 'Logged 100 total repetitions.',
    icon: '💯',
  },
  consistent_mover: {
    id: 'consistent_mover',
    title: 'Steady Mechanics',
    description: 'Reached 80+ Consistency Index on a session.',
    icon: '📐',
  },
  perfect_form: {
    id: 'perfect_form',
    title: 'Clean Execution',
    description: 'Completed 5+ assessed reps with 100% optimal form.',
    icon: '✨',
  },
  streak_3: {
    id: 'streak_3',
    title: 'Building Habit',
    description: 'Trained on 3 consecutive days (rest days are always okay).',
    icon: '🔥',
  },
};

const localKey = (prefix: string, userId: string) => `repCoach_${prefix}_${userId}`;

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues cleanly
  }
}

function getLocalStats(userId: string): UserStats | null {
  const parsed = readJSON<Partial<UserStats> | null>(`repCoachStats_v4_${userId}`, null);
  if (!parsed) return null;
  return {
    totalReps: parsed.totalReps || 0,
    totalWorkouts: parsed.totalWorkouts || 0,
    highestStreak: parsed.highestStreak || 0,
    currentDailyStreak: parsed.currentDailyStreak || 0,
    lastWorkoutDate: parsed.lastWorkoutDate || null,
    badges: { ...defaultBadges, ...(parsed.badges || {}) },
    workoutHistory: parsed.workoutHistory || [],
    personalRecords: { ...DEFAULT_PERSONAL_RECORDS, ...(parsed.personalRecords || {}) },
    weight: parsed.weight,
    height: parsed.height,
    profilePicture: parsed.profilePicture,
    xp: parsed.xp || 0,
  };
}

function saveLocalStats(userId: string, stats: UserStats) {
  writeJSON(`repCoachStats_v4_${userId}`, stats);
}

export function getRankFromXP(xp: number): { name: string; icon: string; color: string } {
  if (xp < 500) return { name: 'Starter', icon: '⚪', color: 'text-slate-400' };
  if (xp < 2000) return { name: 'Mover', icon: '🥉', color: 'text-amber-500' };
  if (xp < 6000) return { name: 'Consistent', icon: '🥈', color: 'text-sky-400' };
  if (xp < 15000) return { name: 'Focused', icon: '🥇', color: 'text-yellow-400' };
  return { name: 'Specialist', icon: '💎', color: 'text-lime-400' };
}

export async function loadStats(userId: string, isGuest: boolean): Promise<UserStats> {
  const defaultStats: UserStats = {
    totalReps: 0,
    totalWorkouts: 0,
    highestStreak: 0,
    currentDailyStreak: 0,
    lastWorkoutDate: null,
    badges: { ...defaultBadges },
    workoutHistory: [],
    personalRecords: { ...DEFAULT_PERSONAL_RECORDS },
    xp: 0,
  };

  const localStats = getLocalStats(userId) || defaultStats;
  if (isGuest) return localStats;

  const remoteStats = await fetchUserStats(userId);
  if (!remoteStats) return localStats;

  if ((localStats.totalWorkouts || 0) > (remoteStats.totalWorkouts || 0)) {
    saveUserStats(userId, localStats).catch(() => {});
    return localStats;
  }

  return {
    ...defaultStats,
    ...remoteStats,
    badges: { ...defaultBadges, ...(remoteStats.badges || {}) },
    workoutHistory: remoteStats.workoutHistory || [],
    personalRecords: { ...DEFAULT_PERSONAL_RECORDS, ...(remoteStats.personalRecords || {}) },
  };
}

export async function saveStats(userId: string, stats: UserStats, isGuest: boolean) {
  saveLocalStats(userId, stats);
  if (!isGuest) {
    await saveUserStats(userId, stats);
  }
}

// ==================== SCALABLE SESSION RECORDS ====================

export async function loadDetailedSessions(userId: string, isGuest: boolean): Promise<WorkoutSessionRecord[]> {
  const local = readJSON<WorkoutSessionRecord[]>(localKey('sessions_v2', userId), []);
  if (isGuest) return local;

  const remote = await fetchWorkoutSessions(userId, 60);
  if (remote.length === 0) return local;

  // Merge by unique ID, preserving newest local unsynced sessions
  const map = new Map<string, WorkoutSessionRecord>();
  for (const s of remote) map.set(s.id, s);
  for (const s of local) {
    if (!map.has(s.id)) map.set(s.id, s);
  }
  const merged = Array.from(map.values()).sort((a, b) => b.endedAt - a.endedAt).slice(0, 100);
  writeJSON(localKey('sessions_v2', userId), merged);
  return merged;
}

export async function saveDetailedSession(
  userId: string,
  isGuest: boolean,
  session: WorkoutSessionRecord
): Promise<{ badges: Badge[]; calories: number; isNewPR: boolean; cloudSynced: boolean; cloudError?: string }> {
  // Prevent duplicate submission
  const localSessions = readJSON<WorkoutSessionRecord[]>(localKey('sessions_v2', userId), []);
  if (localSessions.some(s => s.id === session.id)) {
    return { badges: [], calories: session.calories, isNewPR: false, cloudSynced: true };
  }

  const stats = await loadStats(userId, isGuest);
  const newlyUnlocked: Badge[] = [];
  const def = getExerciseDefinition(session.exercise);
  const now = session.endedAt;

  // Compute calories with user's weight if recorded
  const weightKg = stats.weight && stats.weight > 0 ? stats.weight : 70;
  const durationHours = Math.max(1, session.durationSeconds) / 3600;
  const calories = session.reps > 0 ? Math.max(1, Math.round(def.met * weightKg * durationHours)) : 0;
  const finalSession: WorkoutSessionRecord = { ...session, calories };

  // Save locally first (offline-first resilience)
  const updatedLocal = [finalSession, ...localSessions].slice(0, 100);
  writeJSON(localKey('sessions_v2', userId), updatedLocal);

  if (finalSession.reps === 0) {
    return { badges: [], calories: 0, isNewPR: false, cloudSynced: true };
  }

  // Update summary entry (compact for legacy compatibility)
  const compact: WorkoutSession = {
    id: finalSession.id,
    date: finalSession.endedAt,
    exercise: finalSession.exercise,
    reps: finalSession.reps,
    formScore: finalSession.formScore,
    calories,
    durationSeconds: finalSession.durationSeconds,
    trackingMode: finalSession.trackingMode,
    confidenceAvg: finalSession.confidenceAvg,
    consistencyIndex: finalSession.consistencyIndex,
  };
  stats.workoutHistory = [compact, ...stats.workoutHistory].slice(0, 20);

  // XP & records (mindful — rewards quality & consistency, not just volume)
  let newXp = Math.min(400, finalSession.reps * 8);
  if (finalSession.formScore >= 90 && finalSession.assessedReps >= 5) newXp = Math.round(newXp * 1.4);
  if ((finalSession.consistencyIndex ?? 0) >= 80) newXp += 40;
  stats.xp = (stats.xp || 0) + newXp;

  let isNewPR = false;
  const prKey = finalSession.exercise as keyof PersonalRecords;
  if (finalSession.reps > (stats.personalRecords[prKey] || 0)) {
    stats.personalRecords[prKey] = finalSession.reps;
    isNewPR = true;
  }

  if (def.trackingMode === 'reps') {
    stats.totalReps += finalSession.reps;
  }
  stats.totalWorkouts += 1;

  // Daily streak
  const today = new Date(now).setHours(0, 0, 0, 0);
  if (stats.lastWorkoutDate) {
    const lastDay = new Date(stats.lastWorkoutDate).setHours(0, 0, 0, 0);
    const diffDays = Math.round((today - lastDay) / (1000 * 60 * 60 * 24));
    if (diffDays === 1) stats.currentDailyStreak += 1;
    else if (diffDays > 1) stats.currentDailyStreak = 1;
  } else {
    stats.currentDailyStreak = 1;
  }
  stats.lastWorkoutDate = now;
  stats.highestStreak = Math.max(stats.highestStreak, stats.currentDailyStreak);

  const unlock = (badgeId: string) => {
    if (stats.badges[badgeId] && !stats.badges[badgeId].unlockedAt) {
      stats.badges[badgeId].unlockedAt = now;
      newlyUnlocked.push(stats.badges[badgeId]);
    }
  };

  unlock('first_workout');
  if (stats.totalReps >= 100) unlock('century_club');
  if (finalSession.formScore === 100 && finalSession.assessedReps >= 5) unlock('perfect_form');
  if ((finalSession.consistencyIndex ?? 0) >= 80) unlock('consistent_mover');
  if (stats.currentDailyStreak >= 3) unlock('streak_3');

  saveLocalStats(userId, stats);

  // Persist coaching events locally
  if (finalSession.coachingEvents.length > 0) {
    const existingEvents = readJSON<CoachingEventRecord[]>(localKey('coachingEvents', userId), []);
    const mergedEvents = [...finalSession.coachingEvents, ...existingEvents].slice(0, 150);
    writeJSON(localKey('coachingEvents', userId), mergedEvents);
  }

  if (isGuest) {
    return { badges: newlyUnlocked, calories, isNewPR, cloudSynced: true };
  }

  try {
    await saveWorkoutSessionRecord(userId, finalSession);
    await saveUserStats(userId, stats);
    for (const ev of finalSession.coachingEvents) {
      await saveCoachingEvent(userId, ev);
    }
    return { badges: newlyUnlocked, calories, isNewPR, cloudSynced: true };
  } catch (err) {
    // Queue unsynced session ID for automatic retry when connectivity returns
    const pending = readJSON<string[]>(localKey('pendingSyncIds', userId), []);
    if (!pending.includes(finalSession.id)) {
      writeJSON(localKey('pendingSyncIds', userId), [...pending, finalSession.id]);
    }
    const e = err as { code?: string; message?: string };
    return {
      badges: newlyUnlocked,
      calories,
      isNewPR,
      cloudSynced: false,
      cloudError: e?.code || e?.message || 'sync_failed',
    };
  }
}

export async function updateSessionNotes(
  userId: string,
  isGuest: boolean,
  sessionId: string,
  notes: string
): Promise<void> {
  const safeNotes = notes.slice(0, 2000);
  const local = readJSON<WorkoutSessionRecord[]>(localKey('sessions_v2', userId), []);
  writeJSON(
    localKey('sessions_v2', userId),
    local.map(s => (s.id === sessionId ? { ...s, notes: safeNotes } : s))
  );
  if (!isGuest) {
    await updateWorkoutSessionNotes(userId, sessionId, safeNotes);
  }
}

export async function retryPendingSessionSync(userId: string, isGuest: boolean): Promise<number> {
  if (isGuest) return 0;
  const pendingIds = readJSON<string[]>(localKey('pendingSyncIds', userId), []);
  if (pendingIds.length === 0) return 0;

  const localSessions = readJSON<WorkoutSessionRecord[]>(localKey('sessions_v2', userId), []);
  const remaining: string[] = [];
  let syncedCount = 0;

  for (const id of pendingIds) {
    const record = localSessions.find(s => s.id === id);
    if (!record) continue;
    try {
      await saveWorkoutSessionRecord(userId, record);
      syncedCount += 1;
    } catch {
      remaining.push(id);
    }
  }

  writeJSON(localKey('pendingSyncIds', userId), remaining);
  if (syncedCount > 0) {
    const stats = await loadStats(userId, isGuest);
    await saveUserStats(userId, stats).catch(() => {});
  }
  return syncedCount;
}

// ==================== MOVEMENT PROFILES (PASSPORT) ====================

export async function loadMovementProfiles(userId: string, isGuest: boolean): Promise<MovementBaseline[]> {
  const local = readJSON<MovementBaseline[]>(localKey('movementProfiles', userId), []);
  if (isGuest) return local;
  const remote = await fetchMovementProfiles(userId);
  if (remote.length === 0) return local;
  const map = new Map<ExerciseType, MovementBaseline>();
  for (const p of remote) map.set(p.exercise, p);
  for (const p of local) {
    const existing = map.get(p.exercise);
    if (!existing || p.updatedAt > existing.updatedAt) map.set(p.exercise, p);
  }
  const merged = Array.from(map.values());
  writeJSON(localKey('movementProfiles', userId), merged);
  return merged;
}

export async function persistMovementProfile(
  userId: string,
  isGuest: boolean,
  profile: MovementBaseline
): Promise<void> {
  const local = readJSON<MovementBaseline[]>(localKey('movementProfiles', userId), []);
  const next = [...local.filter(p => p.exercise !== profile.exercise), profile];
  writeJSON(localKey('movementProfiles', userId), next);

  // Unlock Movement Passport badge
  const stats = await loadStats(userId, isGuest);
  if (stats.badges.calibrated && !stats.badges.calibrated.unlockedAt) {
    stats.badges.calibrated.unlockedAt = Date.now();
    await saveStats(userId, stats, isGuest).catch(() => {});
  }

  if (!isGuest) {
    await saveMovementProfile(userId, profile).catch(console.error);
  }
}

export async function resetMovementProfile(
  userId: string,
  isGuest: boolean,
  exercise: ExerciseType
): Promise<void> {
  const local = readJSON<MovementBaseline[]>(localKey('movementProfiles', userId), []);
  writeJSON(
    localKey('movementProfiles', userId),
    local.filter(p => p.exercise !== exercise)
  );
  if (!isGuest) {
    await deleteMovementProfile(userId, exercise).catch(console.error);
  }
}

// ==================== COACHING EVENTS ====================

export async function loadCoachingEvents(userId: string, isGuest: boolean): Promise<CoachingEventRecord[]> {
  const local = readJSON<CoachingEventRecord[]>(localKey('coachingEvents', userId), []);
  if (isGuest) return local;
  const remote = await fetchCoachingEvents(userId, 60);
  if (remote.length === 0) return local;
  const map = new Map<string, CoachingEventRecord>();
  for (const e of remote) map.set(e.id, e);
  for (const e of local) if (!map.has(e.id)) map.set(e.id, e);
  return Array.from(map.values()).sort((a, b) => b.presentedAt - a.presentedAt).slice(0, 100);
}

// ==================== WORKOUT PLANS ====================

export async function loadWorkoutPlans(userId: string, isGuest: boolean): Promise<WorkoutPlan[]> {
  const local = readJSON<WorkoutPlan[]>(localKey('workoutPlans', userId), []);
  if (isGuest) return local;
  const remote = await fetchWorkoutPlans(userId);
  if (remote.length === 0) return local;
  const map = new Map<string, WorkoutPlan>();
  for (const p of remote) map.set(p.id, p);
  for (const p of local) if (!map.has(p.id)) map.set(p.id, p);
  const merged = Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  writeJSON(localKey('workoutPlans', userId), merged);
  return merged;
}

export async function persistWorkoutPlan(userId: string, isGuest: boolean, plan: WorkoutPlan): Promise<void> {
  const local = readJSON<WorkoutPlan[]>(localKey('workoutPlans', userId), []);
  const next = [plan, ...local.filter(p => p.id !== plan.id)];
  writeJSON(localKey('workoutPlans', userId), next);
  if (!isGuest) {
    await saveWorkoutPlan(userId, plan).catch(console.error);
  }
}

export async function removeWorkoutPlan(userId: string, isGuest: boolean, planId: string): Promise<void> {
  const local = readJSON<WorkoutPlan[]>(localKey('workoutPlans', userId), []);
  writeJSON(localKey('workoutPlans', userId), local.filter(p => p.id !== planId));
  if (!isGuest) {
    await deleteWorkoutPlan(userId, planId).catch(console.error);
  }
}

// ==================== DATA EXPORT & DELETION ====================

export async function exportAllUserData(userId: string, isGuest: boolean) {
  const [stats, sessions, profiles, coachingEvents, plans] = await Promise.all([
    loadStats(userId, isGuest),
    loadDetailedSessions(userId, isGuest),
    loadMovementProfiles(userId, isGuest),
    loadCoachingEvents(userId, isGuest),
    loadWorkoutPlans(userId, isGuest),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    schemaVersion: 2,
    stats,
    sessions,
    movementProfiles: profiles,
    coachingEvents,
    workoutPlans: plans,
  };
}

export async function wipeAllUserData(userId: string, isGuest: boolean): Promise<void> {
  const keys = [
    `repCoachStats_v4_${userId}`,
    localKey('sessions_v2', userId),
    localKey('movementProfiles', userId),
    localKey('coachingEvents', userId),
    localKey('workoutPlans', userId),
  ];
  for (const k of keys) {
    try {
      localStorage.removeItem(k);
    } catch {
      // ignore
    }
  }
  if (!isGuest) {
    await deleteAllUserCloudData(userId);
  }
}
