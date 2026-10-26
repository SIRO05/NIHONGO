import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { api, ApiError } from '@/lib/api';
import { closeFileSession, openFileSession } from '@/lib/imports';
import { safeStorage } from '@/lib/storage';
import type { User } from '@/lib/types';
import { useProgress } from './progress';
import { useStudy } from './studyState';
import { useSettings } from './settings';
import { moveGuestTime } from '@/lib/guestTime';
import { useOwnCards } from '@/lib/ownCards';

interface AuthState {
  token: string | null;
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  refresh: () => Promise<void>;
  updatePrefs: (patch: Partial<Pick<User, 'name' | 'ui_lang' | 'trans_lang'>>) => Promise<void>;
}

async function onSignedIn(token: string, user: User, set: (s: Partial<AuthState>) => void) {
  set({ token, user });
  void openFileSession();
  void moveGuestTime(token); // the portable copy: time studied as a guest in this browser goes to the account
  // keep the language choices the visitor already made as a guest
  const { uiLang, transLang } = useSettings.getState();
  if (user.ui_lang !== uiLang || user.trans_lang !== transLang) {
    api<User>('/auth/me', { method: 'PATCH', body: { ui_lang: uiLang, trans_lang: transLang }, token })
      .then((u) => set({ user: u }))
      .catch(() => {});
  }
  await Promise.all([useProgress.getState().attachUser(user.id), useStudy.getState().attachUser(user.id)]);
  // own kanji cards a guest made in this browser go to the account
  void useOwnCards.getState().moveGuestCards().catch(() => 0).then(() => useOwnCards.getState().load(true));
}

export const useAuth = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      login: async (email, password) => {
        const r = await api<{ token: string; user: User }>('/auth/login', { body: { email, password }, token: null });
        await onSignedIn(r.token, r.user, set);
      },
      register: async (name, email, password) => {
        const r = await api<{ token: string; user: User }>('/auth/register', { body: { name, email, password }, token: null });
        await onSignedIn(r.token, r.user, set);
      },
      logout: () => {
        void useProgress.getState().flush();
        void useStudy.getState().flush();
        void closeFileSession();
        set({ token: null, user: null });
        useProgress.getState().detachUser();
        useStudy.getState().detachUser();
      },
      refresh: async () => {
        if (!get().token) return;
        try {
          const user = await api<User>('/auth/me');
          set({ user });
          void openFileSession();
          if (useProgress.getState().owner !== String(user.id)) await useProgress.getState().attachUser(user.id);
          if (useStudy.getState().owner !== String(user.id)) await useStudy.getState().attachUser(user.id);
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) get().logout();
        }
      },
      updatePrefs: async (patch) => {
        if (!get().token) return;
        const user = await api<User>('/auth/me', { method: 'PATCH', body: patch });
        set({ user });
      },
    }),
    { name: 'nihongo-auth', storage: createJSONStorage(() => safeStorage), partialize: (s) => ({ token: s.token, user: s.user }) },
  ),
);
