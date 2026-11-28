"use client";

import * as React from "react";
import { CheckCircle2, XCircle, RotateCcw, AlertTriangle } from "lucide-react";
import { Modal } from "@/components/admin/ui/modal";
import { Button } from "@/components/admin/ui/button";
import { Textarea } from "@/components/admin/ui/input";

export type BulkDepositTargetStatus = "accepted" | "rejected" | "pending";

export interface BulkActionModalProps {
  isOpen: boolean;
  targetStatus: BulkDepositTargetStatus | null;
  count: number;
  totalRewardRp: number;
  isProcessing: boolean;
  onClose: () => void;
  onConfirm: (note: string) => void;
}

export function BulkActionModal({
  isOpen,
  targetStatus,
  count,
  totalRewardRp,
  isProcessing,
  onClose,
  onConfirm,
}: BulkActionModalProps) {
  const [note, setNote] = React.useState("");

  React.useEffect(() => {
    if (!isOpen || !targetStatus) return;
    if (targetStatus === "accepted") setNote("Disetujui massal oleh Admin");
    else if (targetStatus === "rejected") setNote("Ditolak massal oleh Admin");
    else setNote("Direset ke Pending secara massal oleh Admin");
  }, [isOpen, targetStatus]);

  if (!isOpen || !targetStatus) return null;

  const isAccept = targetStatus === "accepted";
  const isReject = targetStatus === "rejected";

  const title = isAccept
    ? `Konfirmasi Terima Massal (${count} Akun)`
    : isReject
      ? `Konfirmasi Tolak Massal (${count} Akun)`
      : `Konfirmasi Reset ke Pending (${count} Akun)`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      subtitle="Pastikan daftar akun yang dicentang sudah sesuai sebelum memproses."
      footer={
        <div className="flex items-center justify-end gap-2 w-full">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={isProcessing}>
            Batal
          </Button>
          <Button
            variant={isAccept ? "success" : isReject ? "danger" : "secondary"}
            size="sm"
            isLoading={isProcessing}
            onClick={() => onConfirm(note.trim())}
          >
            {isAccept ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                Ya, Terima {count} Akun
              </>
            ) : isReject ? (
              <>
                <XCircle className="w-3.5 h-3.5 mr-1" />
                Ya, Tolak {count} Akun
              </>
            ) : (
              <>
                <RotateCcw className="w-3.5 h-3.5 mr-1" />
                Ya, Reset {count} Akun
              </>
            )}
          </Button>
        </div>
      }
    >
      <div className="space-y-3.5 text-xs">
        <div
          className={`flex items-start gap-2.5 rounded-xl border p-3 ${
            isAccept
              ? "border-emerald-500/35 bg-emerald-950/30 text-emerald-200"
              : isReject
                ? "border-rose-500/35 bg-rose-950/30 text-rose-200"
                : "border-sky-500/35 bg-sky-950/30 text-sky-200"
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">
              {isAccept
                ? `Saldo dompet pengguna akan bertambah total Rp ${totalRewardRp.toLocaleString("id-ID")}.`
                : isReject
                  ? `${count} akun setoran akan ditandai Ditolak dan notifikasi dikirim ke pengguna.`
                  : `${count} akun akan dikembalikan ke status Menunggu Cek (Pending).`}
            </p>
            <p className="text-[11px] opacity-85">
              {isAccept
                ? "Setoran yang sudah diterima dan dicairkan tidak dapat dibatalkan kembali."
                : "Seluruh perubahan tercatat otomatis di Audit Log Admin."}
            </p>
          </div>
        </div>

        <Textarea
          label="Catatan / Alasan Massal"
          placeholder="Masukkan catatan verifikasi untuk seluruh akun terpilih..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={isProcessing}
        />
      </div>
    </Modal>
  );
}
