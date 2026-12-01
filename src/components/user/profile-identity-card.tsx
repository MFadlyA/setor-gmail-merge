"use client";

import * as React from "react";
import { toast } from "sonner";
import { Camera, Mail, Calendar, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserProfile } from "@/context/user-profile-context";
import { TelegramLinkCard } from "@/app/(user)/profil/telegram-link-card";

export function ProfileIdentityCard({ className = "" }: { className?: string }) {
  const { userProfile, avatarImage, isLoading, updateAvatar } = useUserProfile();
  const fileInputRef = React.useRef<HTMLInputElement>(null);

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
    <Card
      className={`relative h-full overflow-hidden border-white/12 bg-gradient-to-b from-[#151824]/92 via-[#11131c]/95 to-[#0c0d14]/95 shadow-2xl backdrop-blur-2xl ${className}`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleImageUpload}
        className="hidden"
        aria-label="Upload foto profil"
      />

      {/* Top specular line — identical to Saldo Dompet Kamu card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-sky-400/50 to-transparent"
      />
      {/* Decorative gradient wash — identical to Saldo Dompet Kamu card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-16 size-60 rounded-full bg-sky-500/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -left-20 size-56 rounded-full bg-indigo-500/12 blur-3xl"
      />

      <div className="relative flex h-full flex-col justify-between gap-4 p-5 sm:p-6">
        {/* Identitas User: Kiri Avatar + Nama, Kanan Email + Tanggal Gabung (sejajar rapi) */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0 pb-3.5 border-b border-white/10">
          {isLoading ? (
            <div className="flex items-center gap-3.5 w-full">
              <Skeleton className="size-12 sm:size-13 rounded-full shrink-0" />
              <div className="space-y-2 flex-1">
                <Skeleton className="h-5 w-36 rounded-lg" />
                <Skeleton className="h-3.5 w-44 rounded-md" />
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 min-w-0">
                <div
                  onClick={() => fileInputRef.current?.click()}
                  title="Klik untuk ganti foto profil"
                  className="relative flex size-12 sm:size-13 shrink-0 items-center justify-center rounded-full border-2 border-sky-400/30 bg-gradient-to-br from-sky-400 via-sky-500 to-blue-600 text-white shadow-lg shadow-sky-500/25 ring-2 ring-sky-500/20 cursor-pointer transition-transform hover:scale-105 active:scale-95"
                >
                  {avatarImage ? (
                    <img
                      src={avatarImage}
                      alt={userProfile.name}
                      className="size-full rounded-full object-cover"
                    />
                  ) : (
                    <span className="text-base sm:text-lg font-black tracking-tight text-white select-none">
                      {firstLetter}
                    </span>
                  )}
                  <div className="absolute -bottom-0.5 -right-0.5 flex size-4.5 items-center justify-center rounded-full border-2 border-[#121217] bg-gradient-to-r from-sky-400 to-blue-600 text-white shadow-xs">
                    <Camera className="size-2.5" />
                  </div>
                </div>

                <div className="min-w-0 space-y-1">
                  <h2 className="text-base sm:text-[1.08rem] font-extrabold tracking-tight text-white truncate leading-tight">
                    {userProfile.name}
                  </h2>
                  {userProfile.role?.toLowerCase() === "admin" && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                        <ShieldCheck className="size-3" />
                        Admin
                      </span>
                      <a
                        href="/admin"
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-all active:scale-95"
                      >
                        Dashboard Admin &rarr;
                      </a>
                    </div>
                  )}
                </div>
              </div>

              {/* Kanan: Email & Tanggal Gabung */}
              <div className="flex flex-col sm:items-end gap-1 text-[11px] sm:text-xs text-zinc-400 min-w-0 sm:max-w-[54%] sm:text-right">
                <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                  <Mail className="size-3 text-sky-400 shrink-0" />
                  <span className="truncate text-zinc-200 font-medium">{userProfile.email}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 shrink-0 text-[11px] text-zinc-400">
                  <Calendar className="size-3 text-sky-400 shrink-0" />
                  <span>Gabung {userProfile.joinedAt || "-"}</span>
                </span>
              </div>
            </>
          )}
        </div>

        {/* Notifikasi Telegram Ringkas (tanpa kotak dalam) */}
        <TelegramLinkCard compact />
      </div>
    </Card>
  );
}
