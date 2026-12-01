"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  Wallet,
  Target,
  Zap,
  CheckCircle2,
  LogOut,
  MessageCircle,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { PageShell, Reveal } from "@/components/layout/page-shell";
import { TarikSaldoModal } from "./saldo/tarik-saldo-modal";
import { RiwayatSection } from "./riwayat/riwayat-view";
import { ProfileIdentityCard } from "@/components/user/profile-identity-card";
import { formatIDR } from "@/lib/utils";
import { useUserProfile } from "@/context/user-profile-context";
import { Skeleton } from "@/components/ui/skeleton";
import { updateUserDepositsContact } from "@/lib/supabase";

export function DashboardView() {
  const [tarikModalOpen, setTarikModalOpen] = React.useState(false);
  const [depositSuccessPopup, setDepositSuccessPopup] = React.useState<{
    count: number;
    totalEarnings: number;
    depositIds: string[];
  } | null>(null);
  const [contactInput, setContactInput] = React.useState("");
  const [isSavingContact, setIsSavingContact] = React.useState(false);

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem("setorgmail_contact_info") || "";
      if (saved) setContactInput(saved);
      const raw = sessionStorage.getItem("setorgmail_deposit_success_popup");
      if (raw) {
        sessionStorage.removeItem("setorgmail_deposit_success_popup");
        const parsed = JSON.parse(raw);
        setDepositSuccessPopup({
          count: Number(parsed?.count) || 1,
          totalEarnings: Number(parsed?.totalEarnings) || 0,
          depositIds: Array.isArray(parsed?.depositIds) ? parsed.depositIds : [],
        });
      }
    } catch {}
  }, []);

  const handleConfirmSuccessPopup = async () => {
    if (!depositSuccessPopup) return;
    const clean = contactInput.trim();
    if (clean.length < 4) {
      toast.error("Kontak Telegram / WhatsApp wajib diisi", {
        description: "Masukkan @username Telegram atau nomor WhatsApp Anda jika email butuh tindak lanjut.",
      });
      return;
    }

    setIsSavingContact(true);
    try {
      try {
        localStorage.setItem("setorgmail_contact_info", clean);
      } catch {}
      await updateUserDepositsContact(depositSuccessPopup.depositIds, clean);
      toast.success("Kontak tindak lanjut berhasil disimpan!");
      setDepositSuccessPopup(null);
    } finally {
      setIsSavingContact(false);
    }
  };

  const {
    wallet,
    siteConfig,
    isWalletLoading,
    refreshWallet,
    refreshHistory,
  } = useUserProfile();

  const pricePerGmail = siteConfig?.price_per_gmail || 1500;
  const minWithdrawal = siteConfig?.min_withdrawal || wallet.minimumWithdrawal || 5000;

  return (
    <PageShell>
      <div className="flex flex-col justify-center min-h-[calc(100dvh-10rem)] py-5 sm:py-8">
        <div className="w-full my-auto space-y-5 sm:space-y-6">
          {/* Hero row: Saldo Dompet Kamu + Profil & Notifikasi Telegram */}
          <div className="grid gap-4 md:gap-5 lg:grid-cols-2 lg:items-stretch">
            {/* Balance card */}
            <Reveal delay={60}>
              <Card className="relative h-full overflow-hidden border-white/12 bg-gradient-to-b from-[#151824]/92 via-[#11131c]/95 to-[#0c0d14]/95 shadow-2xl backdrop-blur-2xl">
                {/* Top specular line */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-sky-400/50 to-transparent"
                />
                {/* Decorative gradient wash */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-24 -right-16 size-60 rounded-full bg-sky-500/15 blur-3xl"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-28 -left-20 size-56 rounded-full bg-indigo-500/12 blur-3xl"
                />

                <div className="relative flex h-full flex-col justify-between gap-4 p-5 sm:p-6">
                  {/* Header: Saldo + nominal */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-400 via-sky-500 to-blue-600 text-white shadow-md shadow-sky-500/30 ring-1 ring-white/15">
                          <Wallet className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
                        </span>
                        <p className="text-xs font-bold tracking-wider text-zinc-300 uppercase">
                          Saldo
                        </p>
                      </div>
                      {isWalletLoading ? (
                        <div className="mt-2 py-0.5">
                          <Skeleton className="h-9 w-40 rounded-lg bg-zinc-800" />
                        </div>
                      ) : (
                        <p className="mt-2 text-[2.15rem] leading-none font-black tracking-tight text-white tabular-nums sm:text-[2.45rem] drop-shadow-[0_2px_18px_rgba(56,189,248,0.18)]">
                          {formatIDR(wallet.balance)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Rate & Min Withdrawal balanced 2-column strip */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-2xl border border-white/8 bg-black/30 px-3.5 py-2.5">
                      <div className="flex items-center gap-1.5 text-[0.65rem] font-bold uppercase tracking-wider text-sky-300/85">
                        <Zap className="size-3 text-sky-400 fill-sky-400/30 shrink-0" aria-hidden="true" />
                        <span>Harga / Gmail</span>
                      </div>
                      <p className="mt-1 text-sm sm:text-base font-black text-white tabular-nums">
                        {formatIDR(pricePerGmail)}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-white/8 bg-black/30 px-3.5 py-2.5">
                      <div className="flex items-center gap-1.5 text-[0.65rem] font-bold uppercase tracking-wider text-zinc-400">
                        <Target className="size-3 text-sky-400 shrink-0" aria-hidden="true" />
                        <span>Min. Penarikan</span>
                      </div>
                      <p className="mt-1 text-sm sm:text-base font-black text-white tabular-nums">
                        {formatIDR(minWithdrawal)}
                      </p>
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => setTarikModalOpen(true)}
                      className="btn-shimmer inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 px-4 text-[0.9rem] font-bold text-white shadow-lg shadow-sky-500/30 transition-all duration-300 ease-out hover:from-sky-300 hover:to-blue-500 hover:shadow-sky-500/45 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 active:scale-[0.99] cursor-pointer"
                    >
                      <Wallet className="size-4" aria-hidden="true" />
                      Tarik Saldo
                    </button>
                  </div>
                </div>
              </Card>
            </Reveal>

            {/* Profil & Notifikasi Telegram Card */}
            <Reveal delay={110}>
              <ProfileIdentityCard />
            </Reveal>
          </div>

          {/* Ringkasan Setor & Riwayat Transaksi */}
          <div className="mt-5">
            <RiwayatSection />
          </div>
        </div>
      </div>

      <TarikSaldoModal
        open={tarikModalOpen}
        onClose={() => setTarikModalOpen(false)}
        onSuccess={() => {
          refreshWallet();
          refreshHistory();
        }}
        balance={wallet.balance}
        minimum={minWithdrawal}
      />

      {depositSuccessPopup && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="w-full max-w-md rounded-3xl border border-emerald-500/30 bg-gradient-to-b from-[#151824] via-[#11131c] to-[#0c0d14] p-6 text-center shadow-[0_25px_70px_-15px_rgba(0,0,0,0.9),0_0_40px_-10px_rgba(16,185,129,0.25)]">
            <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-400 shadow-lg shadow-emerald-500/20">
              <CheckCircle2 className="size-8" />
            </div>

            <h3 className="mt-4 text-lg sm:text-xl font-black text-white tracking-tight">
              Setoran Berhasil Dikirim!
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-zinc-400">
              <strong className="text-emerald-300">{depositSuccessPopup.count} akun Gmail</strong> sedang dalam antrean pengecekan admin.
            </p>

            <div className="mt-4 rounded-2xl border border-amber-500/35 bg-amber-950/35 p-3.5 text-left flex items-start gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300 border border-amber-400/30 mt-0.5">
                <LogOut className="size-4" />
              </span>
              <div className="text-xs sm:text-[13px] leading-relaxed text-amber-200">
                <p className="font-extrabold text-amber-300">Penting!</p>
                <p className="mt-0.5">
                  Jangan lupa <strong>logout akun Gmail yang sudah disetor</strong> dari perangkat Anda agar proses pengecekan oleh Admin berjalan lancar.
                </p>
              </div>
            </div>

            <div className="mt-3.5 rounded-2xl border border-sky-500/30 bg-sky-950/25 p-3.5 text-left space-y-2">
              <div className="flex items-center gap-2">
                <MessageCircle className="size-4 text-sky-400 shrink-0" />
                <label
                  htmlFor="followup-contact-input"
                  className="text-xs font-extrabold text-sky-200 tracking-tight"
                >
                  Username Telegram / Kontak WhatsApp
                </label>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-300">
                Apabila email yang disetor butuh tindak lanjut, Admin akan menghubungi Anda melalui kontak ini.
              </p>
              <input
                id="followup-contact-input"
                type="text"
                value={contactInput}
                onChange={(e) => setContactInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleConfirmSuccessPopup();
                  }
                }}
                placeholder="Contoh: @username_tg atau 0812xxxxxxx"
                maxLength={80}
                className="w-full rounded-xl border border-white/15 bg-black/55 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-white placeholder-zinc-500 focus:border-sky-400/60 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
              />
            </div>

            <button
              type="button"
              disabled={isSavingContact}
              onClick={handleConfirmSuccessPopup}
              className="mt-5 w-full rounded-2xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 disabled:opacity-60 py-3 text-sm font-extrabold text-white shadow-lg shadow-sky-500/30 transition-all active:scale-[0.99] cursor-pointer"
            >
              {isSavingContact ? "Menyimpan Kontak..." : "OK"}
            </button>
          </div>
        </div>
      )}
    </PageShell>
  );
}
