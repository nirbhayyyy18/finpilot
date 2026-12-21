"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  Bell,
  Bot,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Compass,
  CreditCard,
  Eye,
  EyeOff,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PiggyBank,
  Repeat,
  Search,
  Settings,
  Sparkles,
  Sun,
  Target,
  TrendingUp,
  Upload,
  Users,
  X,
} from "lucide-react";
import { apiFetch, refreshAccessToken, streamSsePost } from "@/lib/api";
import { clearAuthSession, getAccessToken, getAuthUser } from "@/lib/auth";
import { formatMinor } from "@/lib/money";
import { isNativeCapacitor } from "@/mobile/platform";
import { clearMobileRefreshToken, getMobileRefreshToken } from "@/mobile/secureStorage";
import { useUiStore } from "@/stores/ui-store";
import { Button } from "@/components/ui/primitives";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/import", label: "Import", icon: Upload },
  { href: "/budgets", label: "Budgets", icon: PiggyBank },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/subscriptions", label: "Subscriptions", icon: Repeat },
  { href: "/insights", label: "Insights", icon: TrendingUp },
  { href: "/assistant", label: "AI Assistant", icon: Bot },
  { href: "/tax", label: "Tax Optimizer", icon: Calculator },
  { href: "/groups", label: "Groups", icon: Users },
  { href: "/net-worth", label: "Net Worth & Cards", icon: CreditCard },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    sidebarCollapsed,
    toggleSidebar,
    maskAmounts,
    toggleMaskAmounts,
    theme,
    toggleTheme,
    chatDrawerOpen,
    setChatDrawerOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
  } = useUiStore();

  const [authReady, setAuthReady] = useState(() => Boolean(getAccessToken()));
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [drawerPrompt, setDrawerPrompt] = useState("");
  const [drawerReply, setDrawerReply] = useState("");
  const [drawerLoading, setDrawerLoading] = useState(false);

  const user = getAuthUser();

  useEffect(() => {
    let active = true;
    (async () => {
      if (!getAccessToken()) {
        const refreshed = await refreshAccessToken();
        if (!refreshed && active) {
          router.replace("/login");
          return;
        }
      }
      if (active) setAuthReady(true);
    })();
    return () => {
      active = false;
    };
  }, [router]);

  // Keyboard shortcuts: Cmd/Ctrl+K (search) and Cmd/Ctrl+J (AI drawer)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setChatDrawerOpen(!chatDrawerOpen);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commandPaletteOpen, chatDrawerOpen, setCommandPaletteOpen, setChatDrawerOpen]);

  const unreadQuery = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: () => apiFetch<{ data: { unreadCount: number } }>("/api/notifications/unread-count"),
    enabled: authReady,
  });

  const searchResults = useQuery({
    queryKey: ["global-search", searchQuery],
    queryFn: () =>
      apiFetch<{
        data: {
          transactions: Array<{ id: string; merchantName: string | null; rawDescription: string; amountMinor: string; direction: string }>;
          goals: Array<{ id: string; name: string; targetMinor: string; savedMinor: string }>;
          accounts: Array<{ id: string; name: string; type: string }>;
        };
      }>(`/api/insights/search?q=${encodeURIComponent(searchQuery)}`),
    enabled: authReady && commandPaletteOpen && searchQuery.trim().length >= 2,
  });

  const handleLogout = async () => {
    try {
      const mobileRefresh = isNativeCapacitor() ? await getMobileRefreshToken() : null;
      await apiFetch("/api/auth/logout", {
        method: "POST",
        ...(mobileRefresh ? { body: JSON.stringify({ refreshToken: mobileRefresh }) } : {}),
      });
    } catch {
      // ignore
    }
    clearAuthSession();
    await clearMobileRefreshToken();
    router.push("/");
  };

  const askQuickAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drawerPrompt.trim() || drawerLoading) return;
    setDrawerLoading(true);
    setDrawerReply("");
    try {
      await streamSsePost("/api/ai/chat/stream", { message: drawerPrompt }, {
        onEvent: (event, data) => {
          if (event === "token" && data && typeof data === "object" && "text" in data) {
            setDrawerReply((prev) => prev + String((data as { text: string }).text));
          }
        },
      });
    } catch {
      setDrawerReply("Unable to reach AI assistant right now.");
    } finally {
      setDrawerLoading(false);
    }
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)]">
        <div className="flex items-center gap-3 text-sm text-[var(--text-muted)]">
          <Sparkles className="h-5 w-5 animate-pulse text-indigo-500" />
          <span>Loading FinPilot workspace...</span>
        </div>
      </div>
    );
  }

  const unreadCount = unreadQuery.data?.data?.unreadCount ?? 0;

  return (
    <div className="flex min-h-screen text-[var(--text)]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface-solid)] transition-all duration-200 ${
          sidebarCollapsed ? "w-16" : "w-60"
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[var(--border)] px-3">
          <Link href="/dashboard" className="flex items-center gap-2.5 font-bold tracking-tight">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-emerald-500 text-white shadow-sm shadow-indigo-500/30">
              <Compass className="h-4 w-4" />
            </span>
            {!sidebarCollapsed ? <span className="text-base fin-gradient-text">FinPilot</span> : null}
          </Link>
          <button
            onClick={toggleSidebar}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-2)]"
            aria-label="Toggle sidebar"
          >
            {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-all ${
                  active
                    ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30 shadow-sm"
                    : "text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? "text-indigo-400" : ""}`} />
                {!sidebarCollapsed ? <span className="truncate">{item.label}</span> : null}
                {!sidebarCollapsed && item.href === "/notifications" && unreadCount > 0 ? (
                  <span className="ml-auto rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border)] p-3">
          {!sidebarCollapsed && user ? (
            <div className="mb-2 truncate text-xs text-[var(--text-muted)]">
              <div className="font-medium text-[var(--text)] truncate">{user.fullName || user.email}</div>
              {user.isDemo ? <span className="text-amber-400">Demo Mode</span> : null}
            </div>
          ) : null}
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-rose-400"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed ? <span>Log out</span> : null}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 safe-pt border-b border-[var(--border)] bg-[var(--surface-solid)]/95 px-4 backdrop-blur-xl">
          <div className="flex h-14 items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 md:hidden hover:bg-[var(--surface-2)]"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              onClick={() => setCommandPaletteOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search transactions, goals...</span>
              <kbd className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px]">⌘K</kbd>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={toggleMaskAmounts} title="Mask amounts">
              {maskAmounts ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{maskAmounts ? "Unmask" : "Mask ₹"}</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Link
              href="/notifications"
              className="relative rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--surface-2)]"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 ? (
                <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500" />
              ) : null}
            </Link>
            <Button size="sm" onClick={() => setChatDrawerOpen(true)}>
              <Bot className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ask AI (⌘J)</span>
            </Button>
          </div>
          </div>
        </header>

        <main className="flex-1 p-4 pb-24 md:p-6 md:pb-6">{children}</main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-20 safe-pb border-t border-[var(--border)] bg-[var(--surface-solid)]/95 backdrop-blur-xl md:hidden">
        <div className="flex h-14 items-center justify-around">
        {[
          { href: "/dashboard", label: "Home", icon: LayoutDashboard },
          { href: "/transactions", label: "Txns", icon: ArrowLeftRight },
          { href: "/import", label: "Import", icon: Upload },
          { href: "/insights", label: "Insights", icon: TrendingUp },
          { href: "/assistant", label: "AI", icon: Bot },
        ].map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 text-[11px] ${
                active ? "text-indigo-400 font-semibold" : "text-[var(--text-muted)]"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </Link>
          );
        })}
        </div>
      </nav>

      {/* Mobile Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="relative z-10 w-68 safe-pt bg-[var(--surface-solid)] p-4 border-r border-[var(--border)] overflow-y-auto shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-emerald-500 text-white">
                  <Compass className="h-3.5 w-3.5" />
                </span>
                <span className="fin-gradient-text">FinPilot</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-2)]"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                      active
                        ? "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30"
                        : "text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
          <div className="flex-1 bg-black/70 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
        </div>
      ) : null}

      {/* Global Command Palette (⌘K) */}
      {commandPaletteOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-sm pt-20 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-solid)] p-4 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-[var(--border)] pb-3">
              <Search className="h-4 w-4 text-[var(--text-muted)]" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transactions, goals, accounts, or jump to page..."
                className="w-full bg-transparent text-sm outline-none"
              />
              <button onClick={() => setCommandPaletteOpen(false)}>
                <X className="h-4 w-4 text-[var(--text-muted)]" />
              </button>
            </div>
            <div className="mt-3 max-h-80 overflow-y-auto space-y-3 text-sm">
              {searchQuery.trim().length < 2 ? (
                <div className="grid grid-cols-2 gap-1.5">
                  {NAV_ITEMS.slice(0, 8).map((n) => (
                    <button
                      key={n.href}
                      onClick={() => {
                        setCommandPaletteOpen(false);
                        router.push(n.href);
                      }}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-xs hover:bg-[var(--surface-2)]"
                    >
                      <n.icon className="h-3.5 w-3.5 text-indigo-400" />
                      <span>Go to {n.label}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  {searchResults.data?.data?.transactions?.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => {
                        setCommandPaletteOpen(false);
                        router.push(`/transactions?search=${encodeURIComponent(t.merchantName || t.rawDescription)}`);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 hover:bg-[var(--surface-2)]"
                    >
                      <span className="truncate">{t.merchantName || t.rawDescription}</span>
                      <span className="tabular-nums text-xs font-medium">
                        {formatMinor(t.amountMinor, "INR", { masked: maskAmounts })}
                      </span>
                    </button>
                  ))}
                  {searchResults.data?.data?.goals?.map((g) => (
                    <button
                      key={g.id}
                      onClick={() => {
                        setCommandPaletteOpen(false);
                        router.push("/goals");
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 hover:bg-[var(--surface-2)]"
                    >
                      <span>Goal: {g.name}</span>
                      <span className="text-xs text-[var(--text-muted)]">
                        {formatMinor(g.targetMinor, "INR", { masked: maskAmounts })}
                      </span>
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Floating AI Assistant Drawer (⌘J) */}
      {chatDrawerOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
          <div className="flex h-full w-full max-w-md flex-col border-l border-[var(--border-strong)] bg-[var(--surface-solid)] p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2 font-semibold">
                <Bot className="h-5 w-5 text-indigo-400" />
                <span>Quick FinPilot AI</span>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href="/assistant"
                  onClick={() => setChatDrawerOpen(false)}
                  className="text-xs text-indigo-400 hover:underline"
                >
                  Full screen
                </Link>
                <button onClick={() => setChatDrawerOpen(false)}>
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto py-4 text-sm whitespace-pre-wrap">
              {drawerReply || (
                <p className="text-[var(--text-muted)]">
                  Ask anything in English or Hinglish, e.g. &ldquo;Is mahine Swiggy pe kitna kharch hua?&rdquo; or &ldquo;Compare Old vs New tax on 15L.&rdquo;
                </p>
              )}
            </div>
            <form onSubmit={askQuickAi} className="flex gap-2 border-t border-[var(--border)] pt-3">
              <input
                value={drawerPrompt}
                onChange={(e) => setDrawerPrompt(e.target.value)}
                placeholder="Ask FinPilot AI..."
                className="fin-input flex-1 px-3 py-2 text-sm"
              />
              <Button type="submit" disabled={drawerLoading}>
                {drawerLoading ? "..." : "Send"}
              </Button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
