import {
  isAcceptedDepositStatus,
  isDepositLivePending,
  isDepositProblematic,
  isIssueCheckStatus,
  isPendingDepositStatus,
  isRejectedDepositStatus,
} from "@/lib/mock-data";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatRupiah(amount: number): string {
  const num = Number.isFinite(amount) ? Math.floor(amount) : 0;
  const sign = num < 0 ? "-" : "";
  const absStr = String(Math.abs(num)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}Rp${absStr}`;
}

export function maskPhone(phone?: string | null): string {
  const cleaned = String(phone || "").trim();
  if (!cleaned) return "-";
  if (cleaned.length <= 7) {
    return `${cleaned.slice(0, 2)}***${cleaned.slice(-2)}`;
  }
  return `${cleaned.slice(0, 4)}****${cleaned.slice(-3)}`;
}

export function formatWib(iso?: string | null): string {
  if (!iso) return "-";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "-";
  const wib = new Date(ms + WIB_OFFSET_MS);
  const dd = pad2(wib.getUTCDate());
  const mm = pad2(wib.getUTCMonth() + 1);
  const hh = pad2(wib.getUTCHours());
  const mi = pad2(wib.getUTCMinutes());
  return `${dd}/${mm} ${hh}:${mi} WIB`;
}

export function wibDayRange(offsetDays = 0): {
  startIso: string;
  endIso: string;
  label: string;
  dateKey: string;
} {
  const wibNow = new Date(Date.now() + WIB_OFFSET_MS + offsetDays * 86_400_000);
  const year = wibNow.getUTCFullYear();
  const month = wibNow.getUTCMonth();
  const day = wibNow.getUTCDate();

  const startMs = Date.UTC(year, month, day, 0, 0, 0, 0) - WIB_OFFSET_MS;
  const endMs = startMs + 86_400_000;

  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    label: `${pad2(day)}/${pad2(month + 1)}/${year}`,
    dateKey: `${year}-${pad2(month + 1)}-${pad2(day)}`,
  };
}

export function getWibHourNow(): number {
  return new Date(Date.now() + WIB_OFFSET_MS).getUTCHours();
}

export function depositStatusLabel(
  status?: string | null,
  checkStatus?: string | null
): string {
  if (isAcceptedDepositStatus(status)) return "Diterima";
  if (isRejectedDepositStatus(status)) return "Ditolak";
  if (isDepositLivePending(status, checkStatus)) return "Menunggu Persetujuan";
  if (isDepositProblematic(status, checkStatus)) return "Butuh Tindakan";
  if (isPendingDepositStatus(status)) return "Dicek";
  return "Dicek";
}

export function depositIssueHint(
  status?: string | null,
  checkStatus?: string | null
): string | null {
  if (isDepositLivePending(status, checkStatus)) {
    return "hasil cek bot: Live — menunggu admin";
  }
  if (!isDepositProblematic(status, checkStatus)) return null;
  const s = (
    isPendingDepositStatus(status) && isIssueCheckStatus(checkStatus)
      ? String(checkStatus || "")
      : String(status || "")
  )
    .toLowerCase()
    .trim();
  if (s === "need_2fa") return "butuh 2FA — lengkapi di web";
  if (s === "need_phone_verify") return "butuh verifikasi nomor HP — cek di web";
  if (s === "captcha_checkpoint") return "terkena captcha/checkpoint — cek di web";
  return "perlu dicek ulang di web";
}

export function categoryLabel(categoryId?: string | null): string {
  const c = String(categoryId || "").toLowerCase().trim();
  if (c === "good") return "Gmail Fresh";
  if (c === "bebas") return "Gmail Lama";
  return categoryId ? String(categoryId) : "Gmail";
}
