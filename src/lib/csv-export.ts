import { toast } from "sonner";
import { adminFetch } from "@/lib/api-client";

/** Escape a value for CSV (RFC 4180) and neutralize spreadsheet formula injection. */
function escapeCsvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^(?:[\s\uFEFF]*[=+\-@]|[\t\r\n])/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [headers, ...rows].map((r) => r.map(escapeCsvCell).join(","));
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  triggerBlobDownload(filename, blob);
}

function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadDepositQueue(
  rows: ReadonlyArray<{ id: string }>
): Promise<void> {
  if (!rows.length) return;
  const toastId = toast.loading(`Menyiapkan ekspor CSV (${rows.length} akun)...`);
  try {
    const res = await adminFetch("/api/admin/deposits/export-csv", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: rows.map((r) => r.id) }),
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      toast.error(errJson?.error || "Gagal mengekspor CSV setoran.", { id: toastId });
      return;
    }

    const blob = await res.blob();
    triggerBlobDownload("antrean-setoran.csv", blob);
    toast.success(`CSV berhasil diunduh (${rows.length} akun).`, { id: toastId });
  } catch {
    toast.error("Gagal menghubungi server saat mengekspor CSV.", { id: toastId });
  }
}
