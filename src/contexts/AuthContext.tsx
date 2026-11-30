import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  deleteUser,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleAuthProvider } from '../lib/firebase';
import { handleFirestoreError, OperationType } from '../lib/firestoreError';
import {
  AVATAR_OPTIONS,
  BOOTSTRAPPED_ADMIN_EMAILS,
  isAllowedAspiraEmail,
  type UserPrivate,
} from '../lib/types';

const DOMAIN_ERROR_MSG =
  'Sign-in blocked: Please use the official email provided by Aspira Diagnostics (@aspiradiagnostics.com) only.';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserPrivate | null;
  loading: boolean;
  authError: string | null;
  isAdmin: boolean;
  isHost: boolean;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  updateMyProfile: (updates: { displayName: string; avatar: string; department: string }) => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserPrivate | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const rejectingRef = useRef(false);

  async function rejectUnauthorizedUser(user: User) {
    rejectingRef.current = true;
    setFirebaseUser(null);
    setProfile(null);
    setAuthError(DOMAIN_ERROR_MSG);
    try {
      await deleteUser(user);
    } catch {
      // Ignore if account cannot be deleted client-side
    }
    await signOut(auth).catch(() => {});
    rejectingRef.current = false;
    setLoading(false);
  }

  async function syncProfile(user: User): Promise<UserPrivate | null> {
    if (!isAllowedAspiraEmail(user.email)) {
      throw new Error(DOMAIN_ERROR_MSG);
    }
    const path = `users/${user.uid}`;
    try {
      const userRef = doc(db, 'users', user.uid);
      const pubRef = doc(db, 'publicProfiles', user.uid);
      const snap = await getDoc(userRef);

      if (snap.exists()) {
        const existing = snap.data() as UserPrivate;
        setProfile(existing);
        return existing;
      }

      const email = (user.email || '').toLowerCase();
      const isBootAdmin =
        user.emailVerified && BOOTSTRAPPED_ADMIN_EMAILS.includes(email);
      const initialRole = isBootAdmin ? 'admin' : 'employee';
      const defaultName =
        (user.displayName || email.split('@')[0] || 'Learner').trim().slice(0, 80);
      const defaultAvatar =
        AVATAR_OPTIONS[user.uid.charCodeAt(0) % AVATAR_OPTIONS.length];

      const batch = writeBatch(db);
      const now = serverTimestamp();
      const newPrivate = {
        uid: user.uid,
        email: user.email || '',
        displayName: defaultName,
        avatar: defaultAvatar,
        department: '',
        role: initialRole,
        disabled: false,
        createdAt: now,
        updatedAt: now,
      };
      const newPublic = {
        uid: user.uid,
        displayName: defaultName,
        avatar: defaultAvatar,
        department: '',
        role: initialRole,
        disabled: false,
        updatedAt: now,
      };

      batch.set(userRef, newPrivate);
      batch.set(pubRef, newPublic);
      await batch.commit();

      const createdSnap = await getDoc(userRef);
      const created = createdSnap.exists() ? (createdSnap.data() as UserPrivate) : null;
      setProfile(created);
      return created;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setFirebaseUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      if (!isAllowedAspiraEmail(user.email) || !user.emailVerified) {
        await rejectUnauthorizedUser(user);
        return;
      }

      if (rejectingRef.current) return;
      setFirebaseUser(user);
      setAuthError(null);
      try {
        await syncProfile(user);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to load profile.');
      } finally {
        setLoading(false);
      }
    });
    return unsub;
  }, []);

  async function signInWithGoogle() {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      if (!isAllowedAspiraEmail(cred.user.email) || !cred.user.emailVerified) {
        await rejectUnauthorizedUser(cred.user);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Domain not authorized for sign-in (${host}). Ask an admin to add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`
        );
        return;
      }
      const msg = err instanceof Error ? err.message : 'Sign in failed.';
      setAuthError(msg);
    }
  }

  async function logout() {
    await signOut(auth);
    setProfile(null);
  }

  async function updateMyProfile(updates: {
    displayName: string;
    avatar: string;
    department: string;
  }) {
    if (!firebaseUser || !profile) return;
    const cleanName = updates.displayName.trim().slice(0, 80);
    if (!cleanName) throw new Error('Display name cannot be empty.');
    const cleanAvatar = AVATAR_OPTIONS.includes(updates.avatar)
      ? updates.avatar
      : profile.avatar;
    const cleanDept = updates.department.trim().slice(0, 80);

    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      batch.update(doc(db, 'users', firebaseUser.uid), {
        displayName: cleanName,
        avatar: cleanAvatar,
        department: cleanDept,
        updatedAt: now,
      });
      batch.update(doc(db, 'publicProfiles', firebaseUser.uid), {
        displayName: cleanName,
        avatar: cleanAvatar,
        department: cleanDept,
        updatedAt: now,
      });
      await batch.commit();
      setProfile({
        ...profile,
        displayName: cleanName,
        avatar: cleanAvatar,
        department: cleanDept,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
    }
  }

  async function getIdToken(): Promise<string | null> {
    if (!firebaseUser) return null;
    try {
      return await firebaseUser.getIdToken();
    } catch {
      return null;
    }
  }

  const isAdmin = Boolean(profile && profile.role === 'admin' && !profile.disabled);
  const isHost = Boolean(
    profile && (profile.role === 'host' || profile.role === 'admin') && !profile.disabled
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        loading,
        authError,
        isAdmin,
        isHost,
        signInWithGoogle,
        logout,
        updateMyProfile,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
