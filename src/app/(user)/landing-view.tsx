"use client";

import * as React from "react";
import { Modal } from "@/components/ui/modal";
import { AuthCard } from "./login/auth-card";
import { CinematicFooter } from "@/components/ui/motion-footer";
import { PlayCircle, X, Sparkles, Copy, Send, Wallet, ArrowRight } from "lucide-react";
import { useUserProfile } from "@/context/user-profile-context";
import { checkIsAdminSession } from "@/lib/supabase/session-bridge";
import { formatIDR } from "@/lib/utils";
import type { PublicActiveEmailRequest } from "@/lib/email-requests";

interface LandingViewProps {
  onAuthSuccess?: () => void;
  defaultModalMode?: "login" | "register" | null;
}

export function LandingView({
  onAuthSuccess,
  defaultModalMode = null,
}: LandingViewProps) {
  const { siteConfig } = useUserProfile();
  const [authModal, setAuthModal] = React.useState<{
    open: boolean;
    mode: "login" | "register";
  }>({
    open: Boolean(defaultModalMode),
    mode: defaultModalMode || "register",
  });

  const [isTutorialOpen, setIsTutorialOpen] = React.useState(false);
  const [activeEmailRequests, setActiveEmailRequests] = React.useState<PublicActiveEmailRequest[]>([]);

  React.useEffect(() => {
    let active = true;
    fetch("/api/email-requests", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json?.success && Array.isArray(json.requests)) {
          setActiveEmailRequests(json.requests);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const pricePerGmail = siteConfig?.price_per_gmail || 1500;
  const activeWalletNames = React.useMemo(() => {
    const names: string[] = [];
    if (siteConfig?.is_dana_active !== false) names.push("DANA");
    if (siteConfig?.is_gopay_active !== false) names.push("GoPay");
    if (siteConfig?.is_ovo_active !== false) names.push("OVO");
    if (siteConfig?.is_shopeepay_active !== false) names.push("ShopeePay");
    return names.length > 0 ? names.join(", ") : "E-Wallet";
  }, [siteConfig]);

  const openAuth = (mode: "login" | "register") => {
    setAuthModal({ open: true, mode });
  };

  const closeAuth = () => {
    setAuthModal((prev) => ({ ...prev, open: false }));
  };

  return (
    <div className="relative min-h-dvh w-full overflow-x-hidden bg-[#07080d] text-[#f8fafc] select-none">
      {/* 1 Page Dark Fullscreen View */}
      <CinematicFooter
        singlePage={true}
        giantText="SETOR GMAIL"
        onPill1Click={() => openAuth("login")}
        onPill2Click={() => openAuth("register")}
        craftedByText="Winter"
        siteConfig={siteConfig}
      />

      {/* Seksi Sedang Dibutuhkan (Active Request Email) */}
      {activeEmailRequests.length > 0 && (
        <section
          aria-label="Sedang Dibutuhkan"
          className="relative z-20 mx-auto max-w-6xl px-4 sm:px-8 pb-16 pt-4"
        >
          <div className="rounded-3xl border border-emerald-400/25 bg-gradient-to-br from-[#0c141d] via-[#0b1019] to-[#08131a] p-5 sm:p-7 shadow-[0_20px_50px_-15px_rgba(16,185,129,0.2)]">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
                  <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Sedang Dibutuhkan
                </span>
                <h2 className="mt-2 text-lg sm:text-2xl font-black tracking-tight text-white">
                  Permintaan Akun Gmail Aktif
                </h2>
                <p className="text-xs sm:text-sm text-zinc-400 mt-0.5">
                  Setor sekarang dan dapatkan harga khusus selama kuota masih tersedia.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openAuth("register")}
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-emerald-500 to-sky-500 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-slate-950 shadow-lg shadow-emerald-500/25 hover:brightness-110 transition cursor-pointer"
              >
                <span>Setor Sekarang</span>
                <ArrowRight className="size-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activeEmailRequests.map((reqItem) => {
                const pct = Math.min(
                  100,
                  Math.round(
                    (reqItem.fulfilled_count / Math.max(1, reqItem.quantity)) * 100
                  )
                );
                return (
                  <div
                    key={reqItem.id}
                    className="rounded-2xl border border-white/10 bg-black/40 p-4 sm:p-5 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="inline-block rounded-lg bg-sky-500/15 border border-sky-400/30 px-2.5 py-0.5 text-[11px] font-bold text-sky-300">
                          {reqItem.category_label}
                        </span>
                        <p className="mt-2 text-xl sm:text-2xl font-black text-emerald-300 tabular-nums">
                          {formatIDR(reqItem.price_per_account)}
                          <span className="text-xs font-semibold text-zinc-400 ml-1">
                            / akun
                          </span>
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-[11px] text-zinc-400 block">Sisa Kuota</span>
                        <span className="text-base font-extrabold text-white tabular-nums">
                          {reqItem.remaining} akun
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 tabular-nums">
                        <span>
                          Terpenuhi {reqItem.fulfilled_count} / {reqItem.quantity}
                        </span>
                        <span className="text-emerald-300 font-bold">{pct}%</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden border border-white/10">
                        <div
                          className="h-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {reqItem.note && (
                      <p className="text-xs text-zinc-300 bg-white/[0.03] rounded-xl px-3 py-2 border border-white/5">
                        {reqItem.note}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* POPUP MODAL: Masuk & Daftar Akun */}
      <Modal
        open={authModal.open}
        onClose={closeAuth}
        labelledBy="auth-modal-title"
      >
        <AuthCard
          initialMode={authModal.mode}
          isModal={true}
          onClose={closeAuth}
          onSuccess={async () => {
            closeAuth();
            try {
              const { isAdmin } = await checkIsAdminSession();
              if (isAdmin) {
                window.location.href = "/admin";
                return;
              }
            } catch {}
            if (onAuthSuccess) {
              onAuthSuccess();
              return;
            }
            if (typeof window !== "undefined" && window.location.pathname !== "/") {
              window.location.href = "/";
            }
          }}
        />
      </Modal>

      {/* POPUP MODAL: Panduan Cara Kerja (Visual & Mudah Dipahami) */}
      <Modal
        open={isTutorialOpen}
        onClose={() => setIsTutorialOpen(false)}
        labelledBy="tutorial-modal-title"
      >
        <div className="relative p-5 sm:p-7 text-white bg-[#10121a]">
          <button
            type="button"
            onClick={() => setIsTutorialOpen(false)}
            className="absolute top-4 right-4 p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Tutup panduan"
          >
            <X className="size-5" />
          </button>

          <div className="flex items-center gap-3.5 mb-5 pr-8">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-lg shadow-sky-500/25">
              <PlayCircle className="size-6" />
            </span>
            <div>
              <h3 id="tutorial-modal-title" className="text-lg font-black text-white tracking-tight">
                Cara Kerja Setor Gmail
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                4 langkah mudah ubah akun Gmail baru jadi saldo e-wallet
              </p>
            </div>
          </div>

          <div className="space-y-3 my-5 text-sm">
            <div className="flex items-start gap-3.5 rounded-2xl bg-white/[0.04] p-3.5 border border-white/10">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400">
                <Sparkles className="size-4" />
              </span>
              <div>
                <strong className="block text-white text-xs sm:text-sm">1. Generate Nama Unik</strong>
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                  Daftar/Masuk ke akunmu, buka menu <strong>Setor</strong>, lalu klik tombol <strong>Generate Gmail</strong> untuk mendapatkan nama akun &amp; password wajib.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 rounded-2xl bg-white/[0.04] p-3.5 border border-white/10">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-400">
                <Copy className="size-4" />
              </span>
              <div>
                <strong className="block text-white text-xs sm:text-sm">2. Buat Akun Gmail Baru di Google</strong>
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                  Daftarkan akun Gmail baru secara manual sesuai persis dengan nama hasil generate, umur 18+, dan tanpa nomor/email pemulihan.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 rounded-2xl bg-white/[0.04] p-3.5 border border-white/10">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
                <Send className="size-4" />
              </span>
              <div>
                <strong className="block text-white text-xs sm:text-sm">3. Cek Status LIVE &amp; Setorkan</strong>
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                  Tempel daftar Gmail ke kolom setoran, klik <strong>Cek Status</strong> untuk memastikan akun sudah aktif, lalu klik <strong>Kirim Setoran</strong>.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 rounded-2xl bg-emerald-950/40 p-3.5 border border-emerald-500/30">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-400">
                <Wallet className="size-4" />
              </span>
              <div>
                <strong className="block text-emerald-300 text-xs sm:text-sm">
                  4. Terima {formatIDR(pricePerGmail)}/Akun &amp; Tarik Saldo
                </strong>
                <p className="text-xs text-emerald-200/85 mt-0.5 leading-relaxed">
                  Begitu setoran diterima admin, saldo otomatis masuk ke dompetmu dan siap dicairkan ke {activeWalletNames}!
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsTutorialOpen(false);
              openAuth("register");
            }}
            className="btn-shimmer w-full py-3.5 rounded-2xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 text-white font-extrabold text-sm shadow-lg shadow-sky-500/30 hover:shadow-sky-500/45 transition-all active:scale-[0.99] cursor-pointer inline-flex items-center justify-center gap-2"
          >
            <span>Mulai Daftar Gratis Sekarang</span>
            <ArrowRight className="size-4" />
          </button>
        </div>
      </Modal>
    </div>
  );
}

export default LandingView;
