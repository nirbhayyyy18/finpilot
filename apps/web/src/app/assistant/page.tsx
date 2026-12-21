"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Check, Loader2, Send, Sparkles, ThumbsDown, ThumbsUp, Wrench, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AppShell } from "@/components/app-shell";
import { AiMarkdown } from "@/components/ai-markdown";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { apiFetch, streamSsePost } from "@/lib/api";
import { formatDateShort } from "@/lib/money";

interface SessionItem {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ChartSpec {
  type?: string;
  title?: string;
  data?: Array<{ label: string; value: number }>;
}

interface PendingAction {
  actionId: string;
  kind?: string;
  summary?: string;
  status?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  toolCalls?: Array<{ name?: string; summary?: string }> | null;
  chartSpec?: ChartSpec | null;
  pendingAction?: PendingAction | null;
  createdAt?: string;
}

const SUGGESTED_PROMPTS = [
  "Is mahine ka total kharcha aur budget status batao",
  "Should I choose Old or New tax regime for ₹15L salary with ₹1.5L 80C?",
  "Which categories am I overspending in compared to last month?",
  "Create a ₹1,20,000 Emergency Fund goal by next year",
];

function InlineChart({ spec }: { spec: ChartSpec }) {
  const data = spec.data ?? [];
  if (data.length === 0) return null;
  return (
    <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      {spec.title ? <div className="mb-2 text-xs font-semibold">{spec.title}</div> : null}
      <div className="h-44 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} />
            <Tooltip />
            <Bar dataKey="value" fill="#6366f1" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default function AssistantPage() {
  const queryClient = useQueryClient();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [optimisticUserPrompt, setOptimisticUserPrompt] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [activeTools, setActiveTools] = useState<string[]>([]);
  const [streamChart, setStreamChart] = useState<ChartSpec | null>(null);
  const [streamAction, setStreamAction] = useState<PendingAction | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resolvedActions, setResolvedActions] = useState<Record<string, string>>({});
  const [ratedMessages, setRatedMessages] = useState<Record<string, string>>({});

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const initial = params.get("session");
    if (initial) setSessionId(initial);
  }, []);

  const selectSession = (id: string | null) => {
    setSessionId(id);
    if (typeof window !== "undefined") {
      const url = id ? `/assistant?session=${encodeURIComponent(id)}` : "/assistant";
      window.history.replaceState(null, "", url);
    }
  };

  const sessionsQ = useQuery({
    queryKey: ["ai-sessions"],
    queryFn: () => apiFetch<{ data: SessionItem[] }>("/api/ai/sessions"),
  });

  const sessionDetailQ = useQuery({
    queryKey: ["ai-session-detail", sessionId],
    enabled: Boolean(sessionId),
    queryFn: () =>
      apiFetch<{ data: { session: SessionItem; messages: ChatMessage[] } }>(`/api/ai/sessions/${sessionId}`),
  });

  const confirmAction = useMutation({
    mutationFn: ({ actionId, decision }: { actionId: string; decision: "confirm" | "cancel" }) =>
      apiFetch(`/api/ai/actions/${actionId}/confirm`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      }),
    onSuccess: (_, vars) => {
      setResolvedActions((prev) => ({ ...prev, [vars.actionId]: vars.decision }));
      void queryClient.invalidateQueries({ queryKey: ["ai-session-detail", sessionId] });
      void queryClient.invalidateQueries({ queryKey: ["budgets"] });
      void queryClient.invalidateQueries({ queryKey: ["goals"] });
    },
  });

  const sendFeedback = useMutation({
    mutationFn: ({ id, rating }: { id: string; rating: "up" | "down" }) =>
      apiFetch(`/api/ai/messages/${id}/feedback`, {
        method: "POST",
        body: JSON.stringify({ rating }),
      }),
    onSuccess: (_, vars) => {
      setRatedMessages((prev) => ({ ...prev, [vars.id]: vars.rating }));
    },
  });

  const sendPrompt = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || streaming) return;
    setErrorMsg(null);
    setInput("");
    setOptimisticUserPrompt(trimmed);
    setStreaming(true);
    setStreamText("");
    setActiveTools([]);
    setStreamChart(null);
    setStreamAction(null);

    let resolvedSid = sessionId;

    try {
      await streamSsePost(
        "/api/ai/chat/stream",
        { sessionId: sessionId || undefined, message: trimmed },
        {
          onEvent: (event, data) => {
            const obj = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
            if (event === "tool_start" && typeof obj.name === "string") {
              setActiveTools((prev) => [...prev, obj.name as string]);
            } else if (event === "token" && typeof obj.text === "string") {
              setStreamText((prev) => prev + obj.text);
            } else if (event === "chart") {
              setStreamChart(obj as ChartSpec);
            } else if (event === "confirm") {
              setStreamAction(obj as unknown as PendingAction);
            } else if (event === "done") {
              const sid = typeof obj.sessionId === "string" ? obj.sessionId : null;
              if (sid) {
                resolvedSid = sid;
                selectSession(sid);
              }
            } else if (event === "error") {
              setErrorMsg(typeof obj.message === "string" ? obj.message : "Assistant error");
            }
          },
        },
      );
      await queryClient.invalidateQueries({ queryKey: ["ai-sessions"] });
      if (resolvedSid) {
        await queryClient.invalidateQueries({ queryKey: ["ai-session-detail", resolvedSid] });
      }
      setOptimisticUserPrompt(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to reach AI assistant.");
    } finally {
      setStreaming(false);
    }
  };

  const messages = sessionDetailQ.data?.data?.messages ?? [];

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl grid gap-6 lg:grid-cols-[260px_1fr]">
        <Card className="flex flex-col gap-3 h-fit">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Conversations</h2>
            <Button size="sm" variant="secondary" onClick={() => selectSession(null)}>
              + New Chat
            </Button>
          </div>
          <div className="space-y-1.5 max-h-[60vh] overflow-y-auto">
            {(sessionsQ.data?.data ?? []).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => selectSession(s.id)}
                className={`w-full rounded-xl px-3 py-2 text-left text-xs transition ${
                  sessionId === s.id
                    ? "bg-indigo-600/20 text-indigo-300 border border-indigo-500/30"
                    : "hover:bg-[var(--surface-2)] text-[var(--text-muted)]"
                }`}
              >
                <div className="truncate font-medium text-[var(--text)]">{s.title || "Untitled Chat"}</div>
                <div className="mt-0.5 text-[10px]">{formatDateShort(s.updatedAt)}</div>
              </button>
            ))}
          </div>
        </Card>

        <Card className="flex min-h-[72vh] flex-col justify-between gap-4">
          <div className="space-y-4 overflow-y-auto pr-1">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 border border-indigo-500/25 text-indigo-400">
                  <Bot className="h-5 w-5" />
                </div>
                <div>
                  <h1 className="text-lg font-bold">FinPilot AI Copilot</h1>
                  <p className="text-xs text-[var(--text-muted)]">
                    Tool-grounded ledger answers (PII-masked). Always confirms before creating budgets or goals.
                  </p>
                </div>
              </div>
              <Badge variant="info">Hinglish + English</Badge>
            </div>

            {messages.length === 0 && !streaming && !optimisticUserPrompt ? (
              <div className="space-y-4 py-6">
                <p className="text-sm text-[var(--text-muted)]">
                  Ask about your transactions, budgets, spending spikes, forecasts, or Old vs New tax regime:
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {SUGGESTED_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => void sendPrompt(p)}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-left text-xs transition hover:border-indigo-500/50 hover:bg-[var(--surface-hover)]"
                    >
                      <Sparkles className="mb-1.5 h-3.5 w-3.5 text-indigo-400" />
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((m) => {
              const actionStatus = m.pendingAction ? resolvedActions[m.pendingAction.actionId] || m.pendingAction.status : null;
              return (
                <div
                  key={m.id}
                  className={`flex flex-col gap-2 rounded-2xl p-4 text-sm ${
                    m.role === "user"
                      ? "ml-auto max-w-[85%] bg-indigo-600/20 border border-indigo-500/30"
                      : "mr-auto w-full max-w-[92%] bg-[var(--surface-2)] border border-[var(--border)]"
                  }`}
                >
                  {m.role === "assistant" ? (
                    <AiMarkdown content={m.content} />
                  ) : (
                    <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                  )}
                  {m.chartSpec ? <InlineChart spec={m.chartSpec} /> : null}
                  {m.pendingAction ? (
                    <div className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-2">
                      <div className="font-semibold text-amber-300">
                        Action Proposed: {m.pendingAction.summary || m.pendingAction.kind || "Confirm action"}
                      </div>
                      {actionStatus === "confirm" || actionStatus === "confirmed" ? (
                        <Badge variant="income">Confirmed &amp; Executed</Badge>
                      ) : actionStatus === "cancel" || actionStatus === "cancelled" ? (
                        <Badge variant="neutral">Cancelled</Badge>
                      ) : (
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            onClick={() =>
                              confirmAction.mutate({ actionId: m.pendingAction!.actionId, decision: "confirm" })
                            }
                          >
                            <Check className="h-3.5 w-3.5" /> Confirm
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              confirmAction.mutate({ actionId: m.pendingAction!.actionId, decision: "cancel" })
                            }
                          >
                            <X className="h-3.5 w-3.5" /> Cancel
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : null}
                  {m.role === "assistant" && m.id ? (
                    <div className="flex items-center gap-2 pt-1 text-[var(--text-muted)]">
                      <button
                        type="button"
                        onClick={() => sendFeedback.mutate({ id: m.id, rating: "up" })}
                        className={`rounded p-1 hover:bg-[var(--surface)] ${ratedMessages[m.id] === "up" ? "text-emerald-400" : ""}`}
                        title="Helpful"
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => sendFeedback.mutate({ id: m.id, rating: "down" })}
                        className={`rounded p-1 hover:bg-[var(--surface)] ${ratedMessages[m.id] === "down" ? "text-rose-400" : ""}`}
                        title="Needs improvement"
                      >
                        <ThumbsDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}

            {streaming && optimisticUserPrompt ? (
              <div className="ml-auto max-w-[85%] rounded-2xl bg-indigo-600/20 border border-indigo-500/30 p-4 text-sm">
                {optimisticUserPrompt}
              </div>
            ) : null}

            {streaming ? (
              <div className="mr-auto w-full max-w-[92%] rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm space-y-2">
                {activeTools.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {activeTools.map((t, idx) => (
                      <Badge key={`${t}-${idx}`} variant="info">
                        <Wrench className="h-3 w-3" /> {t}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Thinking with live financial tools...</span>
                </div>
                {streamText ? <AiMarkdown content={streamText} /> : null}
                {streamChart ? <InlineChart spec={streamChart} /> : null}
                {streamAction ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-2">
                    <div className="font-semibold text-amber-300">{streamAction.summary || "Confirm action"}</div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={() => confirmAction.mutate({ actionId: streamAction.actionId, decision: "confirm" })}
                      >
                        Confirm
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => confirmAction.mutate({ actionId: streamAction.actionId, decision: "cancel" })}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {errorMsg ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
                {errorMsg}
              </div>
            ) : null}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPrompt(input);
            }}
            className="space-y-2 border-t border-[var(--border)] pt-3"
          >
            <div className="flex gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask FinPilot in English or Hinglish..."
                className="fin-input h-10 flex-1 px-3 text-sm"
              />
              <Button type="submit" disabled={streaming || !input.trim()}>
                <Send className="h-4 w-4" /> Send
              </Button>
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              Educational guidance only — verify numbers before making tax, investment, or credit decisions.
            </p>
          </form>
        </Card>
      </div>
    </AppShell>
  );
}
