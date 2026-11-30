"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Inbox,
  Plus,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/admin/ui/button";
import { adminFetch } from "@/lib/api-client";
import { formatIDR } from "@/lib/utils";
import type { EmailRequestCategoryId, EmailRequestRecord } from "@/lib/email-requests";

interface EmailRequestsTabProps {
  defaultFreshPrice: number;
  defaultOldPrice: number;
}

export function EmailRequestsTab({
  defaultFreshPrice,
  defaultOldPrice,
}: EmailRequestsTabProps) {
  const [requests, setRequests] = useState<EmailRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const [categoryId, setCategoryId] = useState<EmailRequestCategoryId>("good");
  const [quantity, setQuantity] = useState<string>("50");
  const [pricePerAccount, setPricePerAccount] = useState<string>(
    String(Math.max(500, defaultFreshPrice || 1500))
  );
  const [note, setNote] = useState<string>("");

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch("/api/admin/email-requests", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Gagal memuat daftar request email.");
      }
      setMigrationPending(Boolean(json.migrationPending));
      setRequests(Array.isArray(json.requests) ? json.requests : []);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal memuat daftar request email.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleCategoryChange = (next: EmailRequestCategoryId) => {
    setCategoryId(next);
    const suggested = next === "bebas" ? defaultOldPrice || 1000 : defaultFreshPrice || 1500;
    setPricePerAccount(String(Math.max(500, suggested)));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFeedback(null);

    const parsedQty = Math.floor(Number(quantity));
    const parsedPrice = Math.floor(Number(pricePerAccount));
    if (!Number.isFinite(parsedQty) || parsedQty < 1 || parsedQty > 100_000) {
      setFeedback({ type: "error", text: "Target jumlah akun harus antara 1 hingga 100.000." });
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 500 || parsedPrice > 100_000) {
      setFeedback({ type: "error", text: "Harga khusus per akun harus antara Rp 500 hingga Rp 100.000." });
      return;
    }

    setSubmitting(true);
    try {
      const res = await adminFetch("/api/admin/email-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category_id: categoryId,
          quantity: parsedQty,
          price_per_account: parsedPrice,
          note: note.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Gagal membuat request email baru.");
      }
      setFeedback({
        type: "success",
        text: `Request Email (${categoryId === "bebas" ? "Gmail Lama" : "Gmail Fresh"}) berhasil diaktifkan untuk ${parsedQty} akun @ ${formatIDR(parsedPrice)}.`,
      });
      setNote("");
      await loadRequests();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal membuat request email.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseRequest = async (reqItem: EmailRequestRecord) => {
    if (
      !window.confirm(
        `Tutup Request Email ${
          reqItem.category_id === "bebas" ? "Gmail Lama" : "Gmail Fresh"
        } (${reqItem.fulfilled_count}/${reqItem.quantity} terpenuhi)? Setoran baru akan kembali ke harga normal CMS.`
      )
    ) {
      return;
    }

    setClosingId(reqItem.id);
    setFeedback(null);
    try {
      const res = await adminFetch("/api/admin/email-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: reqItem.id, action: "close" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || "Gagal menutup request email.");
      }
      setFeedback({ type: "success", text: "Request Email berhasil ditutup." });
      await loadRequests();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal menutup request email.",
      });
    } finally {
      setClosingId(null);
    }
  };

  const activeRequests = requests.filter((r) => r.status === "active");
  const pastRequests = requests.filter((r) => r.status !== "active");

  return (
    <div className="space-y-5">
      {migrationPending && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-amber-100">Migrasi Database Belum Dijalankan</p>
            <p className="mt-0.5 text-amber-200/80">
              Jalankan file migrasi <code className="font-mono">supabase/migrations/20261201_email_requests.sql</code> di Supabase SQL Editor agar fitur Request Email aktif.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border p-3 text-xs flex items-center gap-2 ${
            feedback.type === "success"
              ? "border-emerald-500/40 bg-emerald-950/40 text-emerald-200"
              : "border-rose-500/40 bg-rose-950/40 text-rose-200"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Form Buat Request Baru */}
      <div className="bg-zinc-900/65 border border-zinc-800/90 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="pb-3 border-b border-zinc-800/80 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-400">
                <Inbox className="w-4 h-4" />
              </span>
              Buat Request Email Baru
            </h3>
            <p className="text-xs text-zinc-400 mt-1">
              Tentukan kuota dan harga khusus per akun. Membuat request baru untuk kategori yang sama otomatis menutup request aktif sebelumnya.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void loadRequests()}
            disabled={loading}
            className="text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Muat Ulang
          </Button>
        </div>

        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-zinc-300 block mb-1">
                Kategori Gmail
              </label>
              <select
                value={categoryId}
                onChange={(e) => handleCategoryChange(e.target.value as EmailRequestCategoryId)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
              >
                <option value="good">Gmail Fresh (good)</option>
                <option value="bebas">Gmail Lama (bebas)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-zinc-300 block mb-1">
                Target Jumlah Akun
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="50"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-zinc-300 block mb-1">
                Harga Khusus per Akun (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={pricePerAccount}
                onChange={(e) => setPricePerAccount(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="2000"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs font-mono text-zinc-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-zinc-300 block mb-1">
              Catatan / Keterangan (Opsional, ditampilkan ke User)
            </label>
            <input
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 200))}
              placeholder="Contoh: Butuh cepat hari ini! Bonus harga spesial."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              disabled={submitting || migrationPending}
              className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-4 py-2 rounded-xl cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              {submitting ? "Menyimpan..." : "Aktifkan Request Email"}
            </Button>
          </div>
        </form>
      </div>

      {/* Daftar Request Aktif */}
      <div className="bg-zinc-900/65 border border-zinc-800/90 rounded-2xl p-5 space-y-3 shadow-sm">
        <h4 className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
          Request Sedang Aktif ({activeRequests.length})
        </h4>
        {loading ? (
          <p className="text-xs text-zinc-400">Memuat data request email...</p>
        ) : activeRequests.length === 0 ? (
          <p className="text-xs text-zinc-400">
            Belum ada request email aktif. Semua setoran menggunakan harga normal dari tab Harga.
          </p>
        ) : (
          <div className="space-y-3">
            {activeRequests.map((reqItem) => {
              const pct = Math.min(
                100,
                Math.round(((reqItem.fulfilled_count || 0) / Math.max(1, reqItem.quantity)) * 100)
              );
              const remaining = Math.max(0, reqItem.quantity - reqItem.fulfilled_count);
              return (
                <div
                  key={reqItem.id}
                  className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                        Aktif
                      </span>
                      <span className="text-xs font-bold text-white">
                        {reqItem.category_id === "bebas" ? "Gmail Lama (bebas)" : "Gmail Fresh (good)"}
                      </span>
                      <span className="text-xs font-extrabold text-emerald-300 font-mono">
                        {formatIDR(reqItem.price_per_account)} / akun
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={closingId === reqItem.id}
                      onClick={() => void handleCloseRequest(reqItem)}
                      className="bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-rose-200 text-[11px] font-semibold px-2.5 py-1 rounded-lg cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5 mr-1" />
                      {closingId === reqItem.id ? "Menutup..." : "Tutup Request"}
                    </Button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-300">
                      <span>
                        Progress: <strong className="text-white">{reqItem.fulfilled_count}</strong> /{" "}
                        {reqItem.quantity} akun terpenuhi
                      </span>
                      <span className="text-emerald-300 font-semibold">Sisa {remaining} akun ({pct}%)</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 to-sky-400 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {reqItem.note && (
                    <p className="text-[11px] text-zinc-300 bg-black/30 rounded-lg px-2.5 py-1.5 border border-white/5">
                      Catatan: {reqItem.note}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Riwayat Request Terpenuhi / Ditutup */}
      {pastRequests.length > 0 && (
        <div className="bg-zinc-900/65 border border-zinc-800/90 rounded-2xl p-5 space-y-3 shadow-sm">
          <h4 className="text-xs font-bold text-zinc-400 uppercase tracking-wider">
            Riwayat Request ({pastRequests.length})
          </h4>
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {pastRequests.map((reqItem) => (
              <div
                key={reqItem.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/70 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                      reqItem.status === "fulfilled"
                        ? "bg-sky-500/15 text-sky-300 border-sky-500/35"
                        : "bg-zinc-800 text-zinc-400 border-zinc-700"
                    }`}
                  >
                    {reqItem.status === "fulfilled" ? "Terpenuhi" : "Ditutup"}
                  </span>
                  <span className="font-semibold text-zinc-200">
                    {reqItem.category_id === "bebas" ? "Gmail Lama" : "Gmail Fresh"}
                  </span>
                  <span className="text-zinc-400 font-mono">
                    {formatIDR(reqItem.price_per_account)}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-400 font-mono">
                  {reqItem.fulfilled_count}/{reqItem.quantity} akun
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
