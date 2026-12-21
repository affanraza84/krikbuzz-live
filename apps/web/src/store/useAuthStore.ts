"use client";

import { create } from "zustand";
import type { AuthResponse, AuthUser } from "@krikbuzz/shared";

const STORAGE_KEY = "krikbuzz_auth_v1";

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  hydrated: boolean;
  hydrate: () => void;
  setSession: (auth: AuthResponse) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  user: null,
  hydrated: false,

  hydrate: () => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AuthResponse;
        if (parsed.token && parsed.user) {
          set({ token: parsed.token, user: parsed.user, hydrated: true });
          return;
        }
      }
    } catch {
      // Ignore corrupt storage entries.
    }
    set({ hydrated: true });
  },

  setSession: (auth) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(auth));
    }
    set({ token: auth.token, user: auth.user, hydrated: true });
  },

  logout: () => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    set({ token: null, user: null, hydrated: true });
  },
}));
