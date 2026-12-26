import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import type { UserStats } from './achievements';
import type {
  CoachingEventRecord,
  ExerciseType,
  MovementBaseline,
  WorkoutPlan,
  WorkoutSessionRecord,
} from './movement/types';

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export async function fetchUserStats(uid: string): Promise<UserStats | null> {
  if (!db) return null;
  try {
    const docSnap = await getDoc(doc(db, 'users', uid));
    if (docSnap.exists()) {
      return docSnap.data() as UserStats;
    }
  } catch (err) {
    console.error('[Firestore] Error fetching user stats:', err);
  }
  return null;
}

export async function saveUserStats(uid: string, stats: UserStats): Promise<void> {
  if (!db) return;
  try {
    // Keep summary doc lean by storing only compact metadata (last 20 legacy entries max)
    const compactStats = {
      ...stats,
      workoutHistory: (stats.workoutHistory || []).slice(0, 20),
    };
    await setDoc(doc(db, 'users', uid), stripUndefined(compactStats), { merge: true });
  } catch (err) {
    console.error('[Firestore] Save user summary failed:', err);
    throw err;
  }
}

export async function saveWorkoutSessionRecord(uid: string, session: WorkoutSessionRecord): Promise<void> {
  if (!db) return;
  const sessionRef = doc(db, 'users', uid, 'workoutSessions', session.id);
  const dateKey = new Date(session.endedAt).toISOString().slice(0, 10);
  const dailyRef = doc(db, 'users', uid, 'dailyActivity', dateKey);

  const batch = writeBatch(db);
  batch.set(sessionRef, stripUndefined(session), { merge: false });
  batch.set(
    dailyRef,
    {
      date: dateKey,
      updatedAt: Date.now(),
      lastExercise: session.exercise,
    },
    { merge: true }
  );
  await batch.commit();
}

export async function updateWorkoutSessionNotes(uid: string, sessionId: string, notes: string): Promise<void> {
  if (!db) return;
  await setDoc(doc(db, 'users', uid, 'workoutSessions', sessionId), { notes: notes.slice(0, 2000) }, { merge: true });
}

export async function fetchWorkoutSessions(uid: string, maxItems = 40): Promise<WorkoutSessionRecord[]> {
  if (!db) return [];
  try {
    const q = query(
      collection(db, 'users', uid, 'workoutSessions'),
      orderBy('endedAt', 'desc'),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as WorkoutSessionRecord);
  } catch (err) {
    console.error('[Firestore] Error fetching workoutSessions:', err);
    return [];
  }
}

export async function saveMovementProfile(uid: string, profile: MovementBaseline): Promise<void> {
  if (!db) return;
  await setDoc(doc(db, 'users', uid, 'movementProfiles', profile.exercise), stripUndefined(profile), {
    merge: true,
  });
}

export async function deleteMovementProfile(uid: string, exercise: ExerciseType): Promise<void> {
  if (!db) return;
  await deleteDoc(doc(db, 'users', uid, 'movementProfiles', exercise));
}

export async function fetchMovementProfiles(uid: string): Promise<MovementBaseline[]> {
  if (!db) return [];
  try {
    const snap = await getDocs(collection(db, 'users', uid, 'movementProfiles'));
    return snap.docs.map(d => d.data() as MovementBaseline);
  } catch (err) {
    console.error('[Firestore] Error fetching movementProfiles:', err);
    return [];
  }
}

export async function saveCoachingEvent(uid: string, event: CoachingEventRecord): Promise<void> {
  if (!db) return;
  await setDoc(doc(db, 'users', uid, 'coachingEvents', event.id), stripUndefined(event), { merge: true });
}

export async function fetchCoachingEvents(uid: string, maxItems = 50): Promise<CoachingEventRecord[]> {
  if (!db) return [];
  try {
    const q = query(
      collection(db, 'users', uid, 'coachingEvents'),
      orderBy('presentedAt', 'desc'),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => d.data() as CoachingEventRecord);
  } catch (err) {
    console.error('[Firestore] Error fetching coachingEvents:', err);
    return [];
  }
}

export async function saveWorkoutPlan(uid: string, plan: WorkoutPlan): Promise<void> {
  if (!db) return;
  await setDoc(doc(db, 'users', uid, 'workoutPlans', plan.id), stripUndefined(plan), { merge: true });
}

export async function deleteWorkoutPlan(uid: string, planId: string): Promise<void> {
  if (!db) return;
  await deleteDoc(doc(db, 'users', uid, 'workoutPlans', planId));
}

export async function fetchWorkoutPlans(uid: string): Promise<WorkoutPlan[]> {
  if (!db) return [];
  try {
    const snap = await getDocs(collection(db, 'users', uid, 'workoutPlans'));
    return snap.docs.map(d => d.data() as WorkoutPlan);
  } catch (err) {
    console.error('[Firestore] Error fetching workoutPlans:', err);
    return [];
  }
}

/**
 * Deletes a user's Firestore data across subcollections and summary doc.
 */
export async function deleteAllUserCloudData(uid: string): Promise<void> {
  if (!db) return;
  const subcollections = [
    'workoutSessions',
    'movementProfiles',
    'coachingEvents',
    'workoutPlans',
    'achievements',
    'dailyActivity',
  ];

  for (const sub of subcollections) {
    const snap = await getDocs(collection(db, 'users', uid, sub));
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach(d => batch.delete(d.ref));
      await batch.commit();
    }
  }
  await deleteDoc(doc(db, 'users', uid));
}
