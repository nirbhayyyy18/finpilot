import { create } from "zustand";

interface UiState {
  sidebarCollapsed: boolean;
  maskAmounts: boolean;
  chatDrawerOpen: boolean;
  commandPaletteOpen: boolean;
  theme: "light" | "dark";
  language: "en" | "hinglish";
  toggleSidebar: () => void;
  toggleMaskAmounts: () => void;
  setMaskAmounts: (val: boolean) => void;
  setChatDrawerOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setTheme: (theme: "light" | "dark") => void;
  toggleTheme: () => void;
  toggleLanguage: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  maskAmounts: false,
  chatDrawerOpen: false,
  commandPaletteOpen: false,
  theme: "dark",
  language: "en",
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  toggleMaskAmounts: () => set((s) => ({ maskAmounts: !s.maskAmounts })),
  setMaskAmounts: (val) => set({ maskAmounts: val }),
  setChatDrawerOpen: (open) => set({ chatDrawerOpen: open }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setTheme: (theme) => {
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("dark", theme === "dark");
    }
    if (typeof window !== "undefined") {
      window.localStorage.setItem("finpilot_theme", theme);
    }
    set({ theme });
  },
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === "dark" ? "light" : "dark";
      if (typeof document !== "undefined") {
        document.documentElement.classList.toggle("dark", next === "dark");
      }
      if (typeof window !== "undefined") {
        window.localStorage.setItem("finpilot_theme", next);
      }
      return { theme: next };
    }),
  toggleLanguage: () => set((s) => ({ language: s.language === "en" ? "hinglish" : "en" })),
}));
