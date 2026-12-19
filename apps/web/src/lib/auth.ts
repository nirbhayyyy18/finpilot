export interface AuthUser {
  id: string;
  email: string;
  fullName: string | null;
  role: string;
  isDemo?: boolean;
}

let inMemoryAccessToken: string | null = null;
let inMemoryUser: AuthUser | null = null;

const USER_STORAGE_KEY = "finpilot_user";

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAuthSession(token: string, user?: AuthUser | null): void {
  inMemoryAccessToken = token;
  if (user !== undefined) {
    inMemoryUser = user;
    if (typeof window !== "undefined") {
      if (user) window.sessionStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
      else window.sessionStorage.removeItem(USER_STORAGE_KEY);
    }
  }
}

export function getAuthUser(): AuthUser | null {
  if (inMemoryUser) return inMemoryUser;
  if (typeof window !== "undefined") {
    const raw = window.sessionStorage.getItem(USER_STORAGE_KEY);
    if (raw) {
      try {
        inMemoryUser = JSON.parse(raw) as AuthUser;
        return inMemoryUser;
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function clearAuthSession(): void {
  inMemoryAccessToken = null;
  inMemoryUser = null;
  if (typeof window !== "undefined") {
    window.sessionStorage.removeItem(USER_STORAGE_KEY);
  }
}
