import {
  type User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiClient } from '../services/apiClient';
import { auth, googleAuthProvider } from '../services/firebase';
import { firestoreService } from '../services/firestoreService';
import type { UserProfile } from '../types';
import { useTheme } from './useTheme';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  isAuthReady: boolean;
  needsEmailVerification: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshVerificationState: () => Promise<boolean>;
  logout: () => Promise<void>;
  updateProfileState: (
    updates: Partial<
      Pick<
        UserProfile,
        'name' | 'profileImage' | 'themePreference' | 'aiModelPreference' | 'chunkSizeTokens' | 'chunkOverlapTokens'
      >
    >
  ) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const { setThemePreference } = useTheme();

  const hydrateProfile = useCallback(
    async (user: User) => {
      if (!user.emailVerified) {
        setProfile(null);
        return;
      }
      const ensured = await firestoreService.ensureUserProfile({
        uid: user.uid,
        name: user.displayName || user.email?.split('@')[0] || 'Researcher',
        email: user.email || '',
        profileImage: user.photoURL || '',
      });
      setProfile(ensured);
      if (ensured.themePreference && ensured.themePreference !== 'system') {
        setThemePreference(ensured.themePreference);
      }
    },
    [setThemePreference]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          await hydrateProfile(user);
        } catch (err) {
          console.error('Failed to hydrate user profile:', err);
        }
      } else {
        setProfile(null);
      }
      setIsAuthReady(true);
    });
    return () => unsubscribe();
  }, [hydrateProfile]);

  const signInWithGoogle = useCallback(async () => {
    const result = await signInWithPopup(auth, googleAuthProvider);
    await apiClient.syncAuthSession('login');
    await hydrateProfile(result.user);
  }, [hydrateProfile]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      const result = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (result.user.emailVerified) {
        await apiClient.syncAuthSession('login');
        await hydrateProfile(result.user);
      }
    },
    [hydrateProfile]
  );

  const registerWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      await sendEmailVerification(cred.user);
      setFirebaseUser(auth.currentUser);
    },
    []
  );

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) throw new Error('No active account session.');
    await sendEmailVerification(auth.currentUser);
  }, []);

  const refreshVerificationState = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    const refreshed = auth.currentUser;
    setFirebaseUser(refreshed);
    if (refreshed.emailVerified) {
      await apiClient.syncAuthSession('login');
      await hydrateProfile(refreshed);
      return true;
    }
    return false;
  }, [hydrateProfile]);

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    await signOut(auth);
    setProfile(null);
  }, []);

  const updateProfileState = useCallback(
    async (
      updates: Partial<
        Pick<
          UserProfile,
          'name' | 'profileImage' | 'themePreference' | 'aiModelPreference' | 'chunkSizeTokens' | 'chunkOverlapTokens'
        >
      >
    ) => {
      if (!firebaseUser) return;
      await firestoreService.updateUserPreferences(firebaseUser.uid, updates);
      setProfile((prev) => (prev ? { ...prev, ...updates, updatedAt: Date.now() } : prev));
      if (updates.themePreference) {
        setThemePreference(updates.themePreference);
      }
    },
    [firebaseUser, setThemePreference]
  );

  const needsEmailVerification = Boolean(firebaseUser && !firebaseUser.emailVerified);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        isAuthReady,
        needsEmailVerification,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        resendVerificationEmail,
        refreshVerificationState,
        logout,
        updateProfileState,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
