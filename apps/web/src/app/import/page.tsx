"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AlertCircle, CheckCircle2, FileSpreadsheet, FileUp, Loader2, MessageSquareText, Plus, Sparkles, Upload, XCircle } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { API_BASE_URL, apiFetch, refreshAccessToken } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";
import { formatDateShort, formatMinor } from "@/lib/money";

interface StagingRow {
  id: string;
  rowNo: number;
  status: "pending" | "accepted" | "rejected" | "duplicate";
  raw?: { input?: { reason?: string } } | null;
  parsed: {
    occurredAt: string;
    amountMinor: string;
    direction: "debit" | "credit";
    description: string;
    merchantName?: string;
  } | null;
}

const SAMPLES = {
  csv: `Date,Narration,Debit,Credit
15/12/2026,UPI-SWIGGY-BANGALORE,459.00,
14/12/2026,NEFT SALARY CREDIT,,85000.00
13/12/2026,UPI-ZEPTO-GROCERY,799.00,`,
  upi: `Paid ₹349.00 to Swiggy on 15/12/2026
Received ₹2500.00 from Rahul on 14/12/2026`,
  sms: `Your A/c XX4321 debited for Rs. 1,299.00 on 15/12/2026 at AMAZON PAY.
Your A/c XX4321 credited with Rs. 15,000.00 on 12/12/2026 IMPS TRANSFER.`,
};

export default function ImportPage() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"csv" | "pdf" | "upi" | "sms">("csv");
  const [accountId, setAccountId] = useState("");
  const [textInput, setTextInput] = useState("");
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [rows, setRows] = useState<StagingRow[]>([]);
  const [committing, setCommitting] = useState(false);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [commitSummary, setCommitSummary] = useState<{ imported: number; duplicates: number; autoCategorized?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const accountsQuery = useQuery({
    queryKey: ["accounts"],
    queryFn: () => apiFetch<{ data: Array<{ id: string; name: string }> }>("/api/accounts"),
  });

  const historyQuery = useQuery({
    queryKey: ["ingestions"],
    queryFn: () =>
      apiFetch<{ data: Array<{ id: string; fileType: string; status: string; totalRows: number; createdAt: string }> }>("/api/ingestions"),
  });

  const quickCreateAccount = useMutation({
    mutationFn: () =>
      apiFetch<{ data: { id: string } }>("/api/accounts", {
        method: "POST",
        body: JSON.stringify({ name: "Primary Savings Account", type: "bank", currency: "INR", openingBalanceMinor: "0" }),
      }),
    onSuccess: (res) => {
      setAccountId(res.data.id);
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["accounts"] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Could not create default account."),
  });

  const runPreview = async (targetMode: "csv" | "upi" | "sms", rawText: string) => {
    setError(null);
    setCommitSummary(null);
    const effectiveAccount = accountId || accountsQuery.data?.data?.[0]?.id || undefined;
    const endpoint =
      targetMode === "csv"
        ? "/api/ingestions/preview-csv"
        : targetMode === "upi"
          ? "/api/ingestions/preview-upi"
          : "/api/ingestions/preview-sms";
    const body =
      targetMode === "csv"
        ? { accountId: effectiveAccount, csv: rawText }
        : { accountId: effectiveAccount, text: rawText };
    const res = await apiFetch<{ data: { batch: { id: string }; rows: StagingRow[] } }>(endpoint, {
      method: "POST",
      body: JSON.stringify(body),
    });
    setBatchId(res.data.batch.id);
    setRows(res.data.rows);
  };

  const previewMutation = useMutation({
    mutationFn: () => runPreview(mode === "pdf" ? "csv" : mode, textInput),
    onError: (err) => setError(err instanceof Error ? err.message : "Failed to parse statement."),
  });

  const uploadPdfBuffer = async (buf: ArrayBuffer) => {
    setParsingPdf(true);
    setError(null);
    setCommitSummary(null);
    try {
      let token = getAccessToken();
      if (!token) token = await refreshAccessToken();
      const effectiveAccount = accountId || accountsQuery.data?.data?.[0]?.id;
      const qs = effectiveAccount ? `?accountId=${encodeURIComponent(effectiveAccount)}` : "";

      const postPdf = (bearer: string | null) =>
        fetch(`${API_BASE_URL}/api/ingestions/preview-pdf${qs}`, {
          method: "POST",
          credentials: "include",
          headers: {
            "content-type": "application/pdf",
            ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
          },
          body: buf,
        });

      let res = await postPdf(token);
      if (res.status === 401) {
        const refreshed = await refreshAccessToken();
        if (refreshed) res = await postPdf(refreshed);
      }

      const json = (await res.json().catch(() => null)) as {
        message?: string;
        data?: { batch: { id: string }; rows: StagingRow[] };
      } | null;

      if (!res.ok || !json?.data) {
        setError(json?.message || "Unable to extract text transactions from this PDF (scanned/image PDFs are not supported).");
        return;
      }
      setBatchId(json.data.batch.id);
      setRows(json.data.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload PDF statement.");
    } finally {
      setParsingPdf(false);
    }
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setSelectedFileName(file.name);
    setError(null);
    setCommitSummary(null);

    if (mode === "pdf" || file.name.toLowerCase().endsWith(".pdf")) {
      setMode("pdf");
      const buf = await file.arrayBuffer();
      await uploadPdfBuffer(buf);
      return;
    }

    try {
      const content = await file.text();
      setTextInput(content);
      setMode("csv");
      await runPreview("csv", content);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to parse uploaded file. Check column headers.");
    }
  };

  const toggleRowStatus = (rowId: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId || !r.parsed) return r;
        return { ...r, status: r.status === "rejected" ? "pending" : "rejected" };
      }),
    );
  };

  const acceptAllPending = async () => {
    if (!batchId || committing) return;
    setError(null);
    setCommitting(true);
    try {
      let effectiveAccount = accountId || accountsQuery.data?.data?.[0]?.id;
      if (!effectiveAccount) {
        const created = await apiFetch<{ data: { id: string } }>("/api/accounts", {
          method: "POST",
          body: JSON.stringify({ name: "Primary Bank Account", type: "bank", currency: "INR", openingBalanceMinor: "0" }),
        });
        effectiveAccount = created.data.id;
        setAccountId(effectiveAccount);
        await queryClient.invalidateQueries({ queryKey: ["accounts"] });
      }

      const rowUpdates = rows
        .filter((r) => r.parsed && (r.status === "pending" || r.status === "rejected"))
        .map((r) => ({
          id: r.id,
          status: r.status === "rejected" ? ("rejected" as const) : ("accepted" as const),
        }));

      if (rowUpdates.length === 0) {
        setError("No valid parsed rows available to import.");
        return;
      }

      await apiFetch(`/api/ingestions/${batchId}/rows`, {
        method: "PATCH",
        body: JSON.stringify({ rows: rowUpdates }),
      });

      const committed = await apiFetch<{ data: { imported: number; duplicates: number; autoCategorized?: number } }>(
        `/api/ingestions/${batchId}/commit`,
        { method: "POST", body: JSON.stringify({ accountId: effectiveAccount }) },
      );

      setCommitSummary(committed.data);
      setBatchId(null);
      setRows([]);
      setSelectedFileName(null);
      void queryClient.invalidateQueries({ queryKey: ["ingestions"] });
      void queryClient.invalidateQueries({ queryKey: ["transactions"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      void queryClient.invalidateQueries({ queryKey: ["net-worth"] });
      void queryClient.invalidateQueries({ queryKey: ["budgets"] });
      void queryClient.invalidateQueries({ queryKey: ["budgets-progress"] });
      void queryClient.invalidateQueries({ queryKey: ["insights"] });
      void queryClient.invalidateQueries({ queryKey: ["recurring"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["unread-notifications"] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to commit statement import.");
    } finally {
      setCommitting(false);
    }
  };

  const accounts = accountsQuery.data?.data ?? [];
  const readyRows = rows.filter((r) => r.parsed && r.status !== "rejected");
  const validCount = readyRows.length;
  const previewDebitMinor = readyRows
    .filter((r) => r.parsed?.direction === "debit")
    .reduce((sum, r) => sum + BigInt(r.parsed!.amountMinor), 0n);
  const previewCreditMinor = readyRows
    .filter((r) => r.parsed?.direction === "credit")
    .reduce((sum, r) => sum + BigInt(r.parsed!.amountMinor), 0n);

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Import Bank &amp; UPI Statements</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Upload CSV or text-based PDF bank statements, or paste UPI/Bank SMS alerts with deduplication and auto-categorization.
            </p>
          </div>
          {mode !== "pdf" ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setTextInput(SAMPLES[mode])}
            >
              <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
              Load Sample {mode.toUpperCase()}
            </Button>
          ) : null}
        </div>

        {accountsQuery.isFetched && accounts.length === 0 ? (
          <Card className="border-amber-500/30 bg-amber-500/10 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-amber-200">
              You do not have an account yet. Create a default bank account to save imported transactions into.
            </div>
            <Button size="sm" onClick={() => quickCreateAccount.mutate()} disabled={quickCreateAccount.isPending}>
              <Plus className="h-4 w-4" /> Create Primary Bank Account
            </Button>
          </Card>
        ) : null}

        <Card className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "csv", label: "CSV Statement", icon: FileSpreadsheet },
                { id: "pdf", label: "PDF Statement", icon: Upload },
                { id: "upi", label: "Paste UPI History", icon: MessageSquareText },
                { id: "sms", label: "Paste Bank SMS", icon: MessageSquareText },
              ] as const
            ).map((m) => (
              <Button
                key={m.id}
                variant={mode === m.id ? "primary" : "secondary"}
                size="sm"
                onClick={() => {
                  setMode(m.id);
                  setError(null);
                }}
              >
                <m.icon className="h-3.5 w-3.5" />
                {m.label}
              </Button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">Target Account</label>
              <select
                value={accountId || accounts[0]?.id || ""}
                onChange={(e) => setAccountId(e.target.value)}
                className="fin-input h-10 w-full px-3 text-sm"
              >
                {accounts.length === 0 ? (
                  <option value="">Auto-create Primary Bank Account</option>
                ) : null}
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
                Upload {mode === "pdf" ? "PDF Statement (.pdf)" : "CSV / Text Statement (.csv, .txt, .pdf)"}
              </label>
              <label className="fin-input flex h-10 cursor-pointer items-center justify-between px-3 text-xs hover:border-indigo-500/60">
                <span className="flex items-center gap-2 truncate text-[var(--text-muted)]">
                  <FileUp className="h-4 w-4 shrink-0 text-indigo-400" />
                  <span className="truncate">{selectedFileName || `Choose ${mode === "pdf" ? "PDF" : "CSV / PDF"} file...`}</span>
                </span>
                <span className="ml-2 rounded bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium text-indigo-300">
                  Browse
                </span>
                <input
                  type="file"
                  accept=".csv,.txt,.pdf"
                  onChange={(e) => {
                    void handleFileChange(e.target.files?.[0] ?? null);
                    e.currentTarget.value = "";
                  }}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {parsingPdf ? (
            <div className="flex items-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-sm text-indigo-300">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Extracting and parsing transactions from PDF...</span>
            </div>
          ) : null}

          {mode !== "pdf" ? (
            <div className="space-y-3">
              <textarea
                rows={6}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={SAMPLES[mode]}
                className="fin-input w-full p-3 font-mono text-xs leading-relaxed"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--text-muted)]">
                  Supports HDFC/ICICI/SBI/Axis CSVs (Date, Narration/Description, Debit/Credit or Amount).
                </span>
                <Button onClick={() => previewMutation.mutate()} disabled={!textInput.trim() || previewMutation.isPending}>
                  {previewMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Parsing...
                    </>
                  ) : (
                    "Parse & Preview Rows"
                  )}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              Select a text-based bank PDF above — rows will parse automatically into the staging preview below without storing the raw PDF on disk.
            </p>
          )}

          {error ? (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {commitSummary ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Imported <strong>{commitSummary.imported}</strong> new transaction(s)
                {commitSummary.autoCategorized ? ` (${commitSummary.autoCategorized} auto-categorized)` : ""}, skipped{" "}
                <strong>{commitSummary.duplicates}</strong> duplicate(s).
              </span>
            </div>
          ) : null}
        </Card>

        {rows.length > 0 ? (
          <Card className="space-y-4 border-indigo-500/35">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Review Parsed Rows ({validCount} ready / {rows.length} total)</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Credits: <span className="text-emerald-400 font-semibold tabular-nums">{formatMinor(previewCreditMinor, "INR", { showPlus: true })}</span>{" "}
                  &bull; Debits: <span className="text-rose-400 font-semibold tabular-nums">{formatMinor(previewDebitMinor, "INR")}</span>{" "}
                  &bull; Click any status pill to skip or include before committing.
                </p>
              </div>
              <Button onClick={() => void acceptAllPending()} disabled={committing || validCount === 0}>
                {committing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Importing...
                  </>
                ) : (
                  `Accept & Commit (${validCount})`
                )}
              </Button>
            </div>
            <div className="divide-y divide-[var(--border)] text-sm">
              {rows.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">
                      {r.parsed?.description || r.raw?.input?.reason || "Could not parse row"}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      Row #{r.rowNo} &bull; {r.parsed ? formatDateShort(r.parsed.occurredAt) : "Skipped"}
                      {r.parsed?.merchantName ? ` · ${r.parsed.merchantName}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {r.parsed ? (
                      <button type="button" onClick={() => toggleRowStatus(r.id)} className="cursor-pointer">
                        <Badge variant={r.status === "rejected" ? "neutral" : "info"}>
                          {r.status === "rejected" ? (
                            <>
                              <XCircle className="h-3 w-3" /> skipped
                            </>
                          ) : (
                            "ready"
                          )}
                        </Badge>
                      </button>
                    ) : (
                      <Badge variant="expense">invalid</Badge>
                    )}
                    <span
                      className={`tabular-nums font-semibold ${
                        r.parsed?.direction === "credit" ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {r.parsed
                        ? formatMinor(r.parsed.amountMinor, "INR", { showPlus: r.parsed.direction === "credit" })
                        : "—"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ) : null}

        <Card>
          <h2 className="mb-3 font-semibold">Recent Import Batches</h2>
          {(historyQuery.data?.data ?? []).length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">No statement uploads yet.</p>
          ) : (
            <div className="divide-y divide-[var(--border)] text-sm">
              {(historyQuery.data?.data ?? []).map((h) => (
                <div key={h.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <span className="font-medium uppercase">{h.fileType}</span> &bull; {h.totalRows} rows
                  </div>
                  <div className="flex items-center gap-3 text-xs text-[var(--text-muted)]">
                    <Badge variant={h.status === "committed" ? "income" : "warning"}>{h.status}</Badge>
                    <span>{formatDateShort(h.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
