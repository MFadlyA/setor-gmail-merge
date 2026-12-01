"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  Camera,
  User,
  Mail,
  Calendar,
  Wallet,
  ShieldCheck,
  ArrowUpRight,
  Target,
} from "lucide-react";
import { PageShell, Reveal } from "@/components/layout/page-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserProfile } from "@/context/user-profile-context";
import { formatIDR } from "@/lib/utils";
import { TarikSaldoModal } from "@/app/(user)/saldo/tarik-saldo-modal";
import { TelegramLinkCard } from "@/app/(user)/profil/telegram-link-card";

export function ProfilView() {
  const {
    userProfile,
    avatarImage,
    isLoading,
    siteConfig,
    updateAvatar,
    wallet,
    isWalletLoading,
    refreshWallet,
    refreshHistory,
  } = useUserProfile();

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = React.useState(false);

  const firstLetter = (userProfile.name || "P").trim().charAt(0).toUpperCase() || "P";

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedMimeTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedMimeTypes.includes(file.type)) {
      toast.error("Format gambar tidak didukung", {
        description: "Harap pilih foto berformat JPG, PNG, atau WebP.",
      });
      e.target.value = "";
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error("Ukuran foto terlalu besar", {
        description: "Ukuran maksimal foto profil adalah 2MB.",
      });
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      if (typeof dataUrl !== "string" || !/^data:image\/(jpeg|png|webp);base64,/i.test(dataUrl)) {
        toast.error("File gambar tidak valid");
        return;
      }
      await updateAvatar(dataUrl);
      toast.success("Foto profil berhasil diperbarui");
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  return (
    <PageShell>
      {/* Hidden file input for photo upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleImageUpload}
        className="hidden"
        aria-label="Upload foto profil"
      />

      <div className="space-y-6 pt-4 sm:pt-6">
        {/* Card 1: Main Profile & Saldo Akun Card */}
        <Reveal delay={40}>
          <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#121217]/85 p-4.5 shadow-2xl backdrop-blur-xl sm:p-5.5">
            {/* Ambient subtle glow */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 size-72 rounded-full bg-sky-500/10 blur-3xl"
            />

            {/* Header: Profil & Saldo Akun */}
            <div className="relative flex items-center justify-between gap-3 pb-5 border-b border-white/10">
              <div className="flex items-center gap-2">
                <span className="flex size-7.5 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/20 shadow-xs">
                  <User className="size-3.5 stroke-[2.2]" />
                </span>
                <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">Profil &amp; Saldo Akun</h3>
              </div>
            </div>

            {/* Bagian 1: Identitas User */}
            <div className="relative py-5 border-b border-white/10">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
                {isLoading ? (
                  <div className="flex items-center gap-4">
                    <Skeleton className="size-16 rounded-full shrink-0" />
                    <div className="space-y-2">
                      <Skeleton className="h-5 w-36 rounded-lg" />
                      <Skeleton className="h-3.5 w-48 rounded-md" />
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      title="Klik untuk ganti foto profil"
                      className="relative flex size-16 shrink-0 items-center justify-center rounded-full border-2 border-sky-400/30 bg-gradient-to-br from-sky-400 via-sky-500 to-blue-600 text-white shadow-lg shadow-sky-500/25 ring-3 ring-sky-500/20 cursor-pointer transition-transform hover:scale-105 active:scale-95"
                    >
                      {avatarImage ? (
                        <img
                          src={avatarImage}
                          alt={userProfile.name}
                          className="size-full rounded-full object-cover"
                        />
                      ) : (
                        <span className="text-xl font-black tracking-tight text-white select-none">
                          {firstLetter}
                        </span>
                      )}
                      <div className="absolute bottom-0 right-0 flex size-5.5 items-center justify-center rounded-full border-2 border-[#121217] bg-gradient-to-r from-sky-400 to-blue-600 text-white shadow-xs">
                        <Camera className="size-2.5" />
                      </div>
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-white truncate">
                          {userProfile.name}
                        </h2>
                        {userProfile.role?.toLowerCase() === "admin" && (
                          <>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                              <ShieldCheck className="size-3" />
                              Admin
                            </span>
                            <a
                              href="/admin"
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-all active:scale-95"
                            >
                              Dashboard Admin &rarr;
                            </a>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <Mail className="size-3.5 text-sky-400 shrink-0" />
                          <span className="truncate text-zinc-200 font-medium">{userProfile.email}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 shrink-0">
                          <Calendar className="size-3.5 text-sky-400 shrink-0" />
                          <span>Gabung {userProfile.joinedAt || "-"}</span>
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Bagian 2: Saldo Akun & Tombol Tarik Saldo */}
            <div className="relative pt-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-white/10 bg-black/40 px-4.5 py-4">
                <div>
                  <div className="flex items-center gap-1.5">
                    <Wallet className="size-3.5 text-sky-400" aria-hidden="true" />
                    <p className="text-[0.68rem] font-bold tracking-wider text-zinc-400 uppercase">
                      Saldo Akun
                    </p>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                    {isWalletLoading ? (
                      <Skeleton className="h-7 w-28 rounded-lg" />
                    ) : (
                      <span className="text-2xl sm:text-[1.85rem] font-black tracking-tight text-white tabular-nums leading-none">
                        {formatIDR(wallet.balance)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/20 bg-sky-500/10 px-2.5 py-0.5 text-[0.7rem] font-semibold text-sky-400">
                      <Target className="size-3 text-sky-400" aria-hidden="true" />
                      Min. {formatIDR(siteConfig?.min_withdrawal || wallet.minimumWithdrawal || 5000)}
                    </span>
                  </div>
                </div>

                <Button
                  size="md"
                  className="w-full sm:w-auto shadow-lg shadow-sky-500/25 bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 text-white font-bold rounded-xl px-6 py-2.5 cursor-pointer active:scale-95 shrink-0"
                  onClick={() => setIsWithdrawModalOpen(true)}
                  leftIcon={<ArrowUpRight className="size-4" aria-hidden="true" />}
                >
                  Tarik Saldo
                </Button>
              </div>
            </div>
          </section>
        </Reveal>

        {/* Card 2: Notifikasi Telegram Linking */}
        <Reveal delay={80}>
          <TelegramLinkCard />
        </Reveal>
      </div>

      {/* Modal Penarikan Saldo */}
      <TarikSaldoModal
        open={isWithdrawModalOpen}
        onClose={() => setIsWithdrawModalOpen(false)}
        balance={wallet.balance}
        minimum={wallet.minimumWithdrawal}
        initialMethod="DANA"
        onSuccess={() => {
          refreshWallet();
          refreshHistory();
        }}
      />
    </PageShell>
  );
}
