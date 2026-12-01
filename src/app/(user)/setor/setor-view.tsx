"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Check,
  Copy,
  ScrollText,
  Send,
  Sparkles,
  Trash2,
  ShieldCheck,
  RefreshCw,
  Clock,
  CheckCircle2,
  ChevronDown,
  Calendar,
  ShieldAlert,
  KeyRound,
  Mail,
  PlayCircle,
  Plus,
} from "lucide-react";
import { PageShell, Reveal } from "@/components/layout/page-shell";
import { Modal, ModalCloseButton } from "@/components/ui/modal";
import { defaultPassword } from "@/lib/mock-data";
import { TotpGeneratorCard } from "./totp-generator-card";
import { SeekableVideoPlayer } from "./seekable-video-player";
import { cn, formatIDR } from "@/lib/utils";
import {
  getStoredGeneratedGmails,
  saveStoredGeneratedGmails,
  saveStoredSubmittedGmails,
  getStoredCheckStatusMap,
  saveStoredCheckStatusMap,
} from "@/lib/generated-storage";
import { getCurrentAuthUser, insertUserDeposits } from "@/lib/supabase";
import { secureRandomInt, isValidStrictGmail } from "@/lib/security";
import { useUserProfile } from "@/context/user-profile-context";
import { type TotpAccount, isValidBase32Secret, normalizeSecret } from "@/lib/totp";
import type { PublicActiveEmailRequest } from "@/lib/email-requests";

const TOTP_STORAGE_KEY = "setorgmail_totp_accounts_v2";

function getStoredTotpAccounts(): TotpAccount[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(TOTP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TotpAccount =>
        Boolean(item && typeof item.email === "string" && typeof item.secret === "string")
    );
  } catch {
    return [];
  }
}

function saveStoredTotpAccounts(list: TotpAccount[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(TOTP_STORAGE_KEY, JSON.stringify(list));
  } catch { }
}

export interface SetoranCheckItem {
  index: number;
  email: string;
  password?: string;
  status:
  | "LIVE"
  | "UNREGISTERED"
  | "SUDAH DISETOR"
  | "DIABAIKAN"
  | "INVALID";
  reason: string;
}

interface OldEmailRow {
  id: string;
  email: string;
  password: string;
  secretKey: string;
}

function createEmptyOldEmailRow(seed?: number): OldEmailRow {
  return {
    id: `old-row-${seed ?? Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    email: "",
    password: "",
    secretKey: "",
  };
}

function parseSetorLine(rawLine: string): { email: string; password: string } {
  const pipeIdx = rawLine.indexOf("|");
  if (pipeIdx === -1) {
    return { email: rawLine.trim().toLowerCase(), password: "" };
  }
  return {
    email: rawLine.slice(0, pipeIdx).trim().toLowerCase(),
    password: rawLine.slice(pipeIdx + 1).trim(),
  };
}

/* ------------------------------------------------------------------ */
/* High-entropy Gmail Generator (Matching zero99 pattern)              */
/* Pattern: [4 random letters][name1][name2][2 digits]@gmail.com      */
/* Total combinations: > 100,000,000,000 (virtually 0% Google collision) */
/* ------------------------------------------------------------------ */

const PREFIX_CHARS = "abcdefghijklmnopqrstuvwxyz";

function randomPrefix(length = 4): string {
  let res = "";
  for (let i = 0; i < length; i++) {
    res += PREFIX_CHARS[secureRandomInt(PREFIX_CHARS.length)];
  }
  return res;
}

import { FIRST_NAMES, SECOND_NAMES } from "@/lib/generator-names";

const DOMAIN = "gmail.com";
const HISTORY_KEY = "setor_generated_gmails_history_v1";

function randomFrom<T>(list: T[]): T {
  return list[secureRandomInt(list.length)];
}

function generateSingleGmail(): string {
  const prefix = randomPrefix(4);
  const name1 = randomFrom(FIRST_NAMES);
  const name2 = randomFrom(SECOND_NAMES);
  const suffix = String(secureRandomInt(100)).padStart(2, "0");
  return `${prefix}${name1}${name2}${suffix}@${DOMAIN}`;
}

function getStoredHistory(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveToHistory(newEmails: string[]) {
  if (typeof window === "undefined") return;
  try {
    const history = getStoredHistory();
    newEmails.forEach((e) => history.add(e.toLowerCase()));
    localStorage.setItem(HISTORY_KEY, JSON.stringify(Array.from(history).slice(-10000)));
  } catch {
    // ignore
  }
}

function generateBatch(count: number, existingPool?: Set<string>): string[] {
  const history = getStoredHistory();
  const seen = new Set<string>();
  let attempts = 0;
  while (seen.size < count && attempts < 2000) {
    attempts++;
    const email = generateSingleGmail();
    const lower = email.toLowerCase();
    if (!seen.has(lower) && !history.has(lower) && (!existingPool || !existingPool.has(lower))) {
      seen.add(email);
    }
  }
  const result = Array.from(seen);
  saveToHistory(result);
  return result;
}

export function SetorView() {
  const router = useRouter();
  const [emails, setEmails] = React.useState("");
  const [oldEmailRows, setOldEmailRows] = React.useState<OldEmailRow[]>(() => [
    { id: "old-row-1", email: "", password: "", secretKey: "" },
  ]);
  const [depositMode, setDepositMode] = React.useState<"fresh" | "old">("fresh");
  const { deposits, refreshDeposits, refreshWallet, siteConfig } = useUserProfile();
  const activePassword = siteConfig?.default_password || defaultPassword;
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [copiedPassword, setCopiedPassword] = React.useState(false);
  const [showRulesModal, setShowRulesModal] = React.useState(false);
  const [showVideoTutorial, setShowVideoTutorial] = React.useState(false);

  // Generator State
  const [isMounted, setIsMounted] = React.useState(false);
  const [customCountInput, setCustomCountInput] = React.useState<number>(5);
  const [generatedList, setGeneratedList] = React.useState<string[]>([]);
  const [generatedPool, setGeneratedPool] = React.useState<Set<string>>(() => new Set());
  const [copiedEmail, setCopiedEmail] = React.useState<string | null>(null);

  // Setoran Checker State
  const [isCheckingSetoran, setIsCheckingSetoran] = React.useState(false);
  const [setoranCheckResults, setSetoranCheckResults] = React.useState<SetoranCheckItem[]>([]);
  const [hasCheckedSetoran, setHasCheckedSetoran] = React.useState(false);

  // Submitted & Check Status Tracking (synced with authoritative DB deposits)
  const [submittedSet, setSubmittedSet] = React.useState<Set<string>>(() => new Set());
  const [checkStatusMap, setCheckStatusMap] = React.useState<Record<string, "LIVE" | "UNREGISTERED">>({});
  const [totpAccounts, setTotpAccounts] = React.useState<TotpAccount[]>([]);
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
      .catch(() => { });
    return () => {
      active = false;
    };
  }, []);

  const totpByEmail = React.useMemo(() => {
    const map = new Map<string, string>();
    totpAccounts.forEach((acc) => {
      if (acc.email && acc.secret && isValidBase32Secret(acc.secret)) {
        map.set(acc.email.toLowerCase().trim(), acc.secret);
      }
    });
    return map;
  }, [totpAccounts]);

  const oldRowByEmail = React.useMemo(() => {
    const map = new Map<string, OldEmailRow>();
    oldEmailRows.forEach((row) => {
      const lower = row.email.trim().toLowerCase();
      if (lower && !map.has(lower)) {
        map.set(lower, row);
      }
    });
    return map;
  }, [oldEmailRows]);

  const effectiveTotpByEmail = React.useMemo(() => {
    const map = new Map<string, string>(totpByEmail);
    if (depositMode === "old") {
      oldEmailRows.forEach((row) => {
        const lower = row.email.trim().toLowerCase();
        const norm = normalizeSecret(row.secretKey);
        if (lower && norm && isValidBase32Secret(norm)) {
          map.set(lower, norm);
        }
      });
    }
    return map;
  }, [totpByEmail, depositMode, oldEmailRows]);

  const handleAddOldEmailRow = () => {
    if (oldEmailRows.length >= 10) {
      toast.warning("Maksimal 10 Gmail per setoran", {
        id: "max-10-old-email",
        description: "Setiap pengiriman dibatasi maksimal 10 akun Gmail.",
      });
      return;
    }
    setOldEmailRows((prev) => [...prev, createEmptyOldEmailRow(prev.length + 1)]);
  };

  const handleUpdateOldEmailRow = (
    rowId: string,
    field: "email" | "password" | "secretKey",
    value: string
  ) => {
    setOldEmailRows((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, [field]: value } : row))
    );
    if (field === "email") {
      setHasCheckedSetoran(false);
    }
  };

  const handleRemoveOldEmailRow = (rowId: string) => {
    setOldEmailRows((prev) => {
      if (prev.length <= 1) {
        return [{ id: prev[0]?.id || "old-row-1", email: "", password: "", secretKey: "" }];
      }
      return prev.filter((row) => row.id !== rowId);
    });
    setHasCheckedSetoran(false);
    setSetoranCheckResults([]);
  };

  // Mount effect: load existing generated batch, check statuses, and 2FA accounts from localStorage
  React.useEffect(() => {
    setIsMounted(true);
    const existing = getStoredGeneratedGmails();
    if (existing.length > 0) {
      setGeneratedList(existing);
      setGeneratedPool(new Set(existing.map((e) => e.toLowerCase())));
    }
    const statusMap = getStoredCheckStatusMap();
    if (Object.keys(statusMap).length > 0) {
      setCheckStatusMap(statusMap);
    }
    const storedTotp = getStoredTotpAccounts();
    if (storedTotp.length > 0) {
      setTotpAccounts(storedTotp);
    }
  }, []);

  const handleAddTotpAccount = (newAcc: TotpAccount) => {
    setTotpAccounts((prev) => {
      const next = [...prev.filter((a) => a.email.toLowerCase() !== newAcc.email.toLowerCase()), newAcc];
      saveStoredTotpAccounts(next);
      return next;
    });
  };

  // Sync submittedSet strictly with real database deposits so unsubmitted emails are never falsely blocked
  React.useEffect(() => {
    if (Array.isArray(deposits)) {
      const dbSet = new Set(deposits.map((d) => (d.gmail || "").toLowerCase()).filter(Boolean));
      setSubmittedSet(dbSet);
      saveStoredSubmittedGmails(Array.from(dbSet));
    }
  }, [deposits]);

  // Count unsubmitted generated emails based on actual submittedSet
  const unsubmittedCount = React.useMemo(() => {
    return generatedList.filter((email) => !submittedSet.has(email.toLowerCase())).length;
  }, [generatedList, submittedSet]);

  // Handle generating new batch with high-entropy guarantee (max 10, unified with Checker)
  const MAX_GENERATE_COUNT = 10;

  const handleGenerate = (count = customCountInput) => {
    const validCount = Math.max(1, Math.min(MAX_GENERATE_COUNT, count));
    const list = generateBatch(validCount, generatedPool);
    setGeneratedList(list);
    saveStoredGeneratedGmails(list);
    setGeneratedPool((prev) => {
      const next = new Set(prev);
      list.forEach((e) => next.add(e.toLowerCase()));
      return next;
    });
    toast.success(`${validCount} nama Gmail unik berhasil digenerate!`, {
      description: "Pola unik 100% segar & belum pernah didaftarkan di Google.",
    });
  };

  // Handle Generate Lagi: appends selected count to existing batch (max 10)
  const handleGenerateMore = (count = customCountInput) => {
    const currentCount = generatedList.length;
    if (currentCount >= MAX_GENERATE_COUNT) {
      toast.error(`Maksimal ${MAX_GENERATE_COUNT} Gmail telah tercapai!`);
      return;
    }
    const maxCanAdd = MAX_GENERATE_COUNT - currentCount;
    const toAdd = Math.min(Math.max(1, count), maxCanAdd);
    const newBatch = generateBatch(toAdd, generatedPool);
    const combined = [...generatedList, ...newBatch];

    setGeneratedList(combined);
    saveStoredGeneratedGmails(combined);
    setGeneratedPool((prev) => {
      const next = new Set(prev);
      newBatch.forEach((e) => next.add(e.toLowerCase()));
      return next;
    });

    if (currentCount + count > MAX_GENERATE_COUNT) {
      toast.info(
        `Ditambahkan ${toAdd} Gmail (maksimal ${MAX_GENERATE_COUNT} tercapai, total: ${MAX_GENERATE_COUNT} akun).`
      );
    } else {
      toast.success(`${toAdd} Gmail tambahan berhasil digenerate! Total: ${combined.length} akun.`);
    }
  };

  const handleDeleteGenerated = (index: number) => {
    const removedEmail = generatedList[index]?.toLowerCase();
    setGeneratedList((prev) => {
      const next = prev.filter((_, i) => i !== index);
      saveStoredGeneratedGmails(next);
      return next;
    });
    if (removedEmail) {
      setTotpAccounts((prev) => {
        const next = prev.filter((a) => a.email.toLowerCase() !== removedEmail);
        saveStoredTotpAccounts(next);
        return next;
      });
    }
    toast.info("1 Gmail dihapus dari daftar.");
  };

  const handleCopyOne = async (email: string) => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(email);
      toast.success(`Disalin: ${email}`);
      window.setTimeout(() => setCopiedEmail(null), 1800);
    } catch {
      toast.error("Gagal menyalin ke clipboard");
    }
  };

  const handleCopyAll = async () => {
    if (generatedList.length === 0) return;
    try {
      await navigator.clipboard.writeText(generatedList.join("\n"));
      toast.success(`${generatedList.length} Gmail disalin ke clipboard!`);
    } catch {
      toast.error("Gagal menyalin semua Gmail");
    }
  };

  const handleCopyUnsubmitted = async () => {
    const unsubmitted = generatedList.filter(
      (email) => !submittedSet.has(email.toLowerCase())
    );
    if (unsubmitted.length === 0) {
      toast.info("Semua Gmail sudah disetor!");
      return;
    }
    try {
      await navigator.clipboard.writeText(unsubmitted.join("\n"));
      toast.success(`${unsubmitted.length} Gmail belum disetor disalin!`);
    } catch {
      toast.error("Gagal menyalin");
    }
  };

  const handleCopyPassword = async () => {
    try {
      await navigator.clipboard.writeText(activePassword);
      setCopiedPassword(true);
      toast.success("Password wajib disalin ke clipboard!");
      window.setTimeout(() => setCopiedPassword(false), 2000);
    } catch {
      toast.error("Gagal menyalin password");
    }
  };

  const handleClearEmails = () => {
    if (depositMode === "old") {
      setOldEmailRows([{ id: "old-row-1", email: "", password: "", secretKey: "" }]);
    } else {
      setEmails("");
    }
    setHasCheckedSetoran(false);
    setSetoranCheckResults([]);
    toast.info("Kolom checker dikosongkan.");
  };

  /* ------------------------------------------------------------------ */
  /* Real-time Validation for Textarea / Old Email Rows                 */
  /* ------------------------------------------------------------------ */

  const { validCount, totalLines, isExceededMax, notGeneratedCount } =
    React.useMemo(() => {
      if (depositMode === "old") {
        const filledRows = oldEmailRows.filter((r) => r.email.trim().length > 0);
        const seen = new Set<string>();
        let valid = 0;

        filledRows.forEach((row) => {
          const lower = row.email.trim().toLowerCase();
          if (isValidStrictGmail(lower) && !seen.has(lower)) {
            valid++;
            seen.add(lower);
          }
        });

        return {
          validCount: valid,
          totalLines: filledRows.length,
          isExceededMax: oldEmailRows.length > 10,
          notGeneratedCount: 0,
        };
      }

      const rawLines = emails.split("\n");
      const cleanLines = rawLines.map((l) => l.trim()).filter(Boolean);
      const seen = new Set<string>();

      let valid = 0;
      let notGen = 0;

      const currentStored = typeof window !== "undefined" ? getStoredGeneratedGmails() : [];
      const historySet = typeof window !== "undefined" ? getStoredHistory() : new Set<string>();
      const combinedPool = new Set([
        ...Array.from(generatedPool).map((e) => e.toLowerCase()),
        ...currentStored.map((e) => e.toLowerCase()),
        ...Array.from(historySet).map((e) => e.toLowerCase()),
      ]);

      cleanLines.forEach((line) => {
        const parsed = parseSetorLine(line);
        const lower = parsed.email;
        const isGmail = isValidStrictGmail(lower);

        if (!isGmail || seen.has(lower)) {
          return;
        } else if (!combinedPool.has(lower)) {
          notGen++;
        } else {
          valid++;
          seen.add(lower);
        }
      });

      return {
        validCount: valid,
        totalLines: cleanLines.length,
        isExceededMax: cleanLines.length > 10,
        notGeneratedCount: notGen,
      };
    }, [emails, oldEmailRows, generatedPool, depositMode]);

  // Block Enter when already at 10 lines
  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter") {
      const target = e.currentTarget;
      const hasMultiLineSelection =
        target.selectionStart !== target.selectionEnd &&
        emails.slice(target.selectionStart, target.selectionEnd).includes("\n");
      const currentLineCount = emails.split("\n").length;
      if (!hasMultiLineSelection && currentLineCount >= 10) {
        e.preventDefault();
        toast.warning("Maksimal 10 Gmail per setoran", {
          id: "max-10-gmail",
          description: "Tidak bisa menekan Enter lagi karena sudah mencapai batas 10 baris.",
        });
      }
    }
  };

  // Hard cap textarea at 10 lines (including paste)
  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const normalized = e.target.value.replace(/\r\n/g, "\n");
    const lines = normalized.split("\n");

    if (lines.length > 10) {
      setEmails(lines.slice(0, 10).join("\n"));
      toast.warning("Maksimal 10 Gmail per setoran", {
        id: "max-10-gmail",
        description: "Jumlah baris otomatis dibatasi maksimal 10 Gmail.",
      });
    } else {
      setEmails(normalized);
    }
    setHasCheckedSetoran(false);
  };

  /* ------------------------------------------------------------------ */
  /* Checker untuk Kolom Setoran (Hanya cek Gmail hasil generate)       */
  /* Email non-generate: ABAIKAN dan beri status DIABAIKAN               */
  /* Email sudah disetor: Tidak dicek lagi                               */
  /* ------------------------------------------------------------------ */
  const handleCheckSetoran = async () => {
    const entries: Array<{ email: string; password: string; raw: string; rowNumber: number }> =
      depositMode === "old"
        ? oldEmailRows
            .map((row, idx) => ({
              email: row.email.trim().toLowerCase(),
              password: row.password.trim(),
              raw: row.email.trim(),
              rowNumber: idx + 1,
            }))
            .filter((r) => r.email.length > 0)
        : emails
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean)
            .map((line, idx) => {
              const parsed = parseSetorLine(line);
              return {
                email: parsed.email,
                password: parsed.password || activePassword,
                raw: line,
                rowNumber: idx + 1,
              };
            });

    if (entries.length === 0) {
      toast.error("Tidak ada Gmail untuk dicek", {
        description: "Masukkan minimal satu email pada kolom setoran.",
      });
      return;
    }

    if (entries.length > 10) {
      toast.error("Maksimal 10 Gmail per pengecekan!", {
        description: `Saat ini terdapat ${entries.length} Gmail. Maksimal 10 Gmail.`,
      });
      return;
    }

    if (depositMode === "old") {
      const missingPwRow = entries.find((entry) => !entry.password);
      if (missingPwRow) {
        toast.error(`Password baris ke-${missingPwRow.rowNumber} belum diisi!`, {
          description:
            "Isi kolom Password di samping setiap email lama sebelum menekan Cek Status.",
        });
        return;
      }
    }

    setIsCheckingSetoran(true);
    setHasCheckedSetoran(true);
    setSetoranCheckResults([]);

    const currentStored = typeof window !== "undefined" ? getStoredGeneratedGmails() : [];
    const historySet = typeof window !== "undefined" ? getStoredHistory() : new Set<string>();
    const allGeneratedSet = new Set<string>([
      ...Array.from(generatedPool).map((e) => e.toLowerCase()),
      ...currentStored.map((e) => e.toLowerCase()),
      ...Array.from(historySet).map((e) => e.toLowerCase()),
    ]);

    const items: SetoranCheckItem[] = [];
    const toQueryViaApi: { email: string; password: string; index: number }[] = [];
    const seenInBatch = new Set<string>();

    entries.forEach((entry, idx) => {
      const lower = entry.email;
      const isGmail = isValidStrictGmail(lower);

      if (!isGmail) {
        items.push({
          index: idx + 1,
          email: entry.email || entry.raw,
          status: "INVALID",
          reason: "Format email tidak valid (wajib @gmail.com, 6–30 karakter)",
        });
        return;
      }

      if (seenInBatch.has(lower)) {
        items.push({
          index: idx + 1,
          email: lower,
          status: "INVALID",
          reason: "Email duplikat di dalam daftar yang sama",
        });
        return;
      }
      seenInBatch.add(lower);

      const resolvedPassword = entry.password || (depositMode === "fresh" ? activePassword : "");

      // Email yang sudah disetor di database: TIDAK PERLU DICEK LAGI
      if (submittedSet.has(lower)) {
        items.push({
          index: idx + 1,
          email: lower,
          password: resolvedPassword,
          status: "SUDAH DISETOR",
          reason: "Email sudah disetor sebelumnya (tidak perlu dicek lagi)",
        });
        return;
      }

      if (depositMode === "fresh") {
        const isGenerated = allGeneratedSet.has(lower);

        if (!isGenerated) {
          // BUKAN HASIL GENERATE: ABAIKAN dan beri status
          items.push({
            index: idx + 1,
            email: lower,
            password: resolvedPassword,
            status: "DIABAIKAN",
            reason: "Bukan hasil Generate Gmail (Diabaikan)",
          });
          return;
        }
      }

      // Masuk antrian cek status ke API
      toQueryViaApi.push({ email: lower, password: resolvedPassword, index: idx + 1 });
    });

    if (toQueryViaApi.length > 0) {
      try {
        const res = await fetch("/api/gmail-check", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
          body: JSON.stringify({
            emails: toQueryViaApi.slice(0, 10).map((q) => q.email),
          }),
        });

        const updatedStatusMap = { ...checkStatusMap };

        if (res.ok) {
          const data = await res.json();
          const apiMap = new Map<
            string,
            { status: string; message: string; alreadyDeposited?: boolean }
          >();
          if (Array.isArray(data.results)) {
            data.results.forEach(
              (r: { email: string; status: string; message: string; alreadyDeposited?: boolean }) => {
                apiMap.set(r.email.toLowerCase(), {
                  status: String(r.status || "").toUpperCase(),
                  message: r.message,
                  alreadyDeposited: Boolean(r.alreadyDeposited),
                });
              }
            );
          }

          const newlyDetectedSubmitted: string[] = [];
          toQueryViaApi.forEach((q) => {
            const lowerEmail = q.email.toLowerCase();
            const apiRes = apiMap.get(lowerEmail);

            if (apiRes?.alreadyDeposited) {
              newlyDetectedSubmitted.push(lowerEmail);
              items.push({
                index: q.index,
                email: q.email,
                password: q.password,
                status: "SUDAH DISETOR",
                reason: "Email sudah pernah disetor sebelumnya (tidak bisa disetor ulang)",
              });
              return;
            }

            const status: "LIVE" | "UNREGISTERED" =
              apiRes?.status === "LIVE" ? "LIVE" : "UNREGISTERED";
            updatedStatusMap[lowerEmail] = status;
            items.push({
              index: q.index,
              email: q.email,
              password: q.password,
              status: status,
              reason:
                apiRes?.message ||
                (status === "LIVE"
                  ? "Akun aktif terdaftar di Google"
                  : "Belum pernah dibuat / Tersedia di Google"),
            });
          });

          if (newlyDetectedSubmitted.length > 0) {
            const mergedSubmitted = new Set([
              ...Array.from(submittedSet),
              ...newlyDetectedSubmitted,
            ]);
            setSubmittedSet(mergedSubmitted);
            saveStoredSubmittedGmails(Array.from(mergedSubmitted));
          }
        } else {
          toQueryViaApi.forEach((q) => {
            updatedStatusMap[q.email.toLowerCase()] = "UNREGISTERED";
            items.push({
              index: q.index,
              email: q.email,
              password: q.password,
              status: "UNREGISTERED",
              reason: "Akun tidak terdaftar di Google",
            });
          });
        }

        setCheckStatusMap(updatedStatusMap);
        saveStoredCheckStatusMap(updatedStatusMap);
      } catch {
        const updatedStatusMap = { ...checkStatusMap };
        toQueryViaApi.forEach((q) => {
          updatedStatusMap[q.email.toLowerCase()] = "UNREGISTERED";
          items.push({
            index: q.index,
            email: q.email,
            password: q.password,
            status: "UNREGISTERED",
            reason: "Akun tidak terdaftar di Google",
          });
        });
        setCheckStatusMap(updatedStatusMap);
        saveStoredCheckStatusMap(updatedStatusMap);
      }
    }

    items.sort((a, b) => a.index - b.index);
    setSetoranCheckResults(items);
    setIsCheckingSetoran(false);

    const ignoredCount = items.filter((r) => r.status === "DIABAIKAN").length;
    const liveCount = items.filter((r) => r.status === "LIVE").length;
    const unregCount = items.filter((r) => r.status === "UNREGISTERED").length;
    const alreadySubmitted = items.filter((r) => r.status === "SUDAH DISETOR").length;

    toast.success("Pemeriksaan Kolom Checker selesai!", {
      description: `${liveCount} Live · ${unregCount} Unregistered${alreadySubmitted > 0 ? ` · ${alreadySubmitted} Sudah Disetor` : ""
        }${ignoredCount > 0 ? ` · ${ignoredCount} Diabaikan` : ""}`,
    });
  };

  const liveCheckedResults = React.useMemo(() => {
    return setoranCheckResults.filter((r) => r.status === "LIVE");
  }, [setoranCheckResults]);

  const liveMissing2faCount = React.useMemo(() => {
    return liveCheckedResults.filter((r) => !effectiveTotpByEmail.has(r.email.toLowerCase())).length;
  }, [liveCheckedResults, effectiveTotpByEmail]);

  const liveResults = React.useMemo(() => {
    return liveCheckedResults.filter((r) => effectiveTotpByEmail.has(r.email.toLowerCase()));
  }, [liveCheckedResults, effectiveTotpByEmail]);

  // Daftar email kandidat untuk dropdown Winter 2FA:
  // - Mode Buat Email Baru: daftar email hasil generate
  // - Mode Setor Email Lama: daftar email valid yang diisi pada kolom email lama
  const totpCandidateEmails = React.useMemo(() => {
    if (depositMode === "fresh") return generatedList;
    const seen = new Set<string>();
    const list: string[] = [];
    oldEmailRows.forEach((row) => {
      const em = row.email.trim().toLowerCase();
      if (isValidStrictGmail(em) && !seen.has(em)) {
        seen.add(em);
        list.push(em);
      }
    });
    return list;
  }, [depositMode, generatedList, oldEmailRows]);

  const liveCount = liveResults.length;
  const rawLiveCount = liveCheckedResults.length;
  const isSetorServiceActive = siteConfig?.is_setor_active !== false;
  const isCheckerServiceActive = siteConfig?.is_checker_active !== false;
  const freshActiveRequest = React.useMemo(
    () => activeEmailRequests.find((r) => r.category_id === "good" && r.remaining > 0) || null,
    [activeEmailRequests]
  );
  const oldActiveRequest = React.useMemo(
    () => activeEmailRequests.find((r) => r.category_id === "bebas" && r.remaining > 0) || null,
    [activeEmailRequests]
  );
  const activeRequestForMode = depositMode === "fresh" ? freshActiveRequest : oldActiveRequest;
  const baseFreshPrice = siteConfig?.price_per_gmail || 1500;
  const baseOldPrice = siteConfig?.price_bebas ?? 1000;
  const freshPrice = freshActiveRequest ? freshActiveRequest.price_per_account : baseFreshPrice;
  const oldEmailPrice = oldActiveRequest ? oldActiveRequest.price_per_account : baseOldPrice;
  const pricePerGmail = depositMode === "fresh" ? freshPrice : oldEmailPrice;
  const calculatedEarnings = liveCount * pricePerGmail;

  const lastHoverToastTime = React.useRef(0);
  const handleHoverDisabledSubmit = () => {
    const now = Date.now();
    if (now - lastHoverToastTime.current > 3000) {
      lastHoverToastTime.current = now;
      if (hasCheckedSetoran && rawLiveCount > 0 && liveMissing2faCount > 0 && liveCount === 0) {
        toast.error(
          depositMode === "old"
            ? "Wajib isi Secret Key 2FA terlebih dahulu!"
            : "Wajib masukkan 2FA di kolom Winter 2FA dulu!",
          {
            description:
              depositMode === "old"
                ? "Email sudah LIVE, silakan isi kolom Secret Key 2FA di samping email & password sebelum setor."
                : "Email sudah LIVE, silakan masukkan Secret Key 2FA pada kolom Winter 2FA - TOTP terlebih dahulu sebelum setor.",
          }
        );
        return;
      }
      toast.error("Tidak ada email live untuk disetor", {
        description: !hasCheckedSetoran
          ? "Silakan klik tombol 'Cek Status' terlebih dahulu."
          : "Harap cek secara berkala, menunggu server google mencatat email yang kamu buat telah Aktif/Live.",
      });
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isSetorServiceActive) {
      toast.error("Layanan Setor Ditutup Sementara", {
        description: "Penerimaan setoran Gmail sedang dinonaktifkan sementara oleh Admin.",
      });
      return;
    }
    if (totalLines === 0) {
      toast.error("Masukkan minimal 1 Gmail");
      return;
    }
    if (isExceededMax) {
      toast.error("Maksimal 10 Gmail!", {
        description: `Saat ini terdapat ${totalLines} Gmail. Harap kurangi hingga maksimal 10 Gmail.`,
      });
      return;
    }
    if (!hasCheckedSetoran) {
      toast.error("Wajib periksa status terlebih dahulu!", {
        description: "Klik tombol 'Cek Status' untuk memvalidasi akun yang LIVE sebelum disetor.",
      });
      return;
    }
    if (rawLiveCount > 0 && liveCount === 0 && liveMissing2faCount > 0) {
      toast.error(
        depositMode === "old"
          ? "Wajib isi Secret Key 2FA terlebih dahulu!"
          : "Wajib masukkan 2FA di Winter 2FA terlebih dahulu!",
        {
          description:
            depositMode === "old"
              ? "Isi kolom Secret Key 2FA yang valid (Base32) untuk setiap email LIVE sebelum setor."
              : "Masukkan Secret Key 2FA untuk email LIVE di kolom Winter 2FA - TOTP baru bisa setor.",
        }
      );
      return;
    }
    if (liveCount === 0) {
      toast.error("Tidak ada email LIVE siap setor", {
        description: "Pastikan email berstatus LIVE dan sudah dimasukkan Secret Key 2FA-nya.",
      });
      return;
    }

    const liveItemsPayload = liveResults.map((r) => {
      const lower = r.email.toLowerCase();
      const rowPw = depositMode === "old" ? oldRowByEmail.get(lower)?.password.trim() || "" : "";
      const resolvedPw = (
        rowPw ||
        r.password ||
        (depositMode === "fresh" ? activePassword : "")
      ).trim();
      return {
        email: lower,
        password: resolvedPw,
        totp_secret: effectiveTotpByEmail.get(lower),
      };
    });

    if (liveItemsPayload.some((it) => !it.password)) {
      toast.error("Password email belum diisi!", {
        description: "Wajib mengisi Password di samping setiap email sebelum mengirim setoran.",
      });
      return;
    }

    setIsSubmitting(true);
    const totalEarnings = liveCount * pricePerGmail;
    const liveEmailList = liveResults.map((r) => r.email.toLowerCase());
    let savedContact = "";
    try {
      savedContact = localStorage.getItem("setorgmail_contact_info") || "";
    } catch { }

    (async () => {
      try {
        const user = await getCurrentAuthUser();
        if (!user) {
          toast.error("Sesi login berakhir", {
            description: "Silakan masuk kembali ke akun Anda sebelum menyetor Gmail.",
          });
          setIsSubmitting(false);
          return;
        }

        const categoryId = depositMode === "old" ? "bebas" : "good";
        const res = await insertUserDeposits(
          user.id,
          liveEmailList,
          categoryId,
          pricePerGmail,
          undefined,
          undefined,
          liveItemsPayload,
          savedContact || undefined
        );
        if (!res.success) {
          toast.error("Gagal menyetor Gmail", {
            description: res.error || "Terjadi kendala saat menyimpan setoran.",
          });
          setIsSubmitting(false);
          return;
        }

        await refreshDeposits();
        await refreshWallet();

        const submittedEmailSet = new Set(liveEmailList);

        // Tandai akun LIVE sebagai sudah disetor
        const newSubmitted = new Set([...Array.from(submittedSet), ...liveEmailList]);
        setSubmittedSet(newSubmitted);
        saveStoredSubmittedGmails(Array.from(newSubmitted));

        // Hapus email & 2FA yang berhasil disetor dari daftar Generate & Winter 2FA
        setGeneratedList((prev) => {
          const remaining = prev.filter((e) => !submittedEmailSet.has(e.toLowerCase()));
          saveStoredGeneratedGmails(remaining);
          return remaining;
        });
        setTotpAccounts((prev) => {
          const remaining = prev.filter((a) => !submittedEmailSet.has(a.email.toLowerCase()));
          saveStoredTotpAccounts(remaining);
          return remaining;
        });

        // Hapus baris email yang berhasil disetor dari input & hasil checker
        if (depositMode === "old") {
          setOldEmailRows((prev) => {
            const remaining = prev.filter(
              (row) => !submittedEmailSet.has(row.email.trim().toLowerCase())
            );
            return remaining.length > 0
              ? remaining
              : [{ id: "old-row-1", email: "", password: "", secretKey: "" }];
          });
        } else {
          const remainingLines = emails
            .split("\n")
            .filter((line) => {
              const trimmed = line.trim();
              if (!trimmed) return false;
              const parsed = parseSetorLine(trimmed);
              return !submittedEmailSet.has(parsed.email.toLowerCase());
            });
          setEmails(remainingLines.join("\n"));
        }

        setSetoranCheckResults((prev) => {
          const remainingResults = prev.filter(
            (item) => !submittedEmailSet.has(item.email.toLowerCase())
          );
          if (remainingResults.length === 0) {
            setHasCheckedSetoran(false);
          }
          return remainingResults;
        });

        const skippedNo2faNote =
          liveMissing2faCount > 0 ? ` (${liveMissing2faCount} email LIVE belum ada 2FA tidak ikut disetor)` : "";
        const nonLiveCount = totalLines - rawLiveCount;
        const partialNote =
          nonLiveCount > 0
            ? ` (${nonLiveCount} akun belum LIVE/diabaikan tidak ikut disetor)${skippedNo2faNote}`
            : skippedNo2faNote;

        toast.success(`${liveCount} Gmail berhasil disetor!${partialNote}`, {
          description: `Total ${formatIDR(totalEarnings)} jika di-ACC · Mengarahkan ke Beranda...`,
        });

        try {
          sessionStorage.setItem(
            "setorgmail_deposit_success_popup",
            JSON.stringify({
              count: liveCount,
              totalEarnings,
              depositIds: res.insertedIds || [],
            })
          );
        } catch { }

        router.push("/");
      } catch {
        toast.error("Gagal menyetor Gmail", {
          description: "Periksa koneksi internet Anda lalu coba lagi.",
        });
      } finally {
        setIsSubmitting(false);
      }
    })();
  };

  return (
    <PageShell>
      <div className="space-y-4 pt-2 sm:pt-4">
        {/* 1. Unified Section: Rules & Generate Gmail */}
        <Reveal delay={20}>
          <div className="relative overflow-hidden rounded-3xl border border-white/12 bg-gradient-to-b from-[#151824]/92 via-[#11131c]/95 to-[#0c0d14]/95 backdrop-blur-2xl p-4 sm:p-5 shadow-2xl space-y-4">
            {/* Specular Top Line */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-sky-400/50 to-transparent"
            />

            {/* Pilihan Jenis Setoran: Segmented Switch Compact */}
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="flex size-6.5 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 border border-sky-400/25">
                  <Mail className="size-3.5" />
                </span>
                <h3 className="text-xs sm:text-sm font-extrabold text-white tracking-tight">
                  Pilih Jenis Gmail
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-black/50 p-1">
                <button
                  type="button"
                  onClick={() => {
                    if (depositMode !== "fresh") {
                      setDepositMode("fresh");
                      setHasCheckedSetoran(false);
                      setSetoranCheckResults([]);
                    }
                  }}
                  className={cn(
                    "flex flex-wrap items-center justify-center sm:justify-between gap-1.5 rounded-xl px-3 py-2 text-left transition-all cursor-pointer",
                    depositMode === "fresh"
                      ? "bg-sky-500/15 border border-sky-400/45 text-white shadow-sm"
                      : "border border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]"
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                    <Sparkles className={cn("size-3.5 shrink-0", depositMode === "fresh" ? "text-sky-400" : "text-zinc-500")} />
                    <span>Buat Email Baru</span>
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[0.66rem] font-extrabold tabular-nums",
                      depositMode === "fresh"
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-400/35"
                        : "bg-white/5 text-zinc-400"
                    )}
                  >
                    {formatIDR(freshPrice)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (depositMode !== "old") {
                      setDepositMode("old");
                      setHasCheckedSetoran(false);
                      setSetoranCheckResults([]);
                    }
                  }}
                  className={cn(
                    "flex flex-wrap items-center justify-center sm:justify-between gap-1.5 rounded-xl px-3 py-2 text-left transition-all cursor-pointer",
                    depositMode === "old"
                      ? "bg-sky-500/15 border border-sky-400/45 text-white shadow-sm"
                      : "border border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]"
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                    <Send className={cn("size-3.5 shrink-0", depositMode === "old" ? "text-sky-400" : "text-zinc-500")} />
                    <span>Setor Email Lama</span>
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[0.66rem] font-extrabold tabular-nums",
                      depositMode === "old"
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-400/35"
                        : "bg-white/5 text-zinc-400"
                    )}
                  >
                    {formatIDR(oldEmailPrice)}
                  </span>
                </button>
              </div>
            </div>

            {/* Banner Request Email Aktif (Harga Khusus & Sisa Kuota) */}
            {activeRequestForMode && (
              <div className="rounded-2xl border border-emerald-400/35 bg-gradient-to-r from-emerald-950/55 via-sky-950/40 to-emerald-950/50 p-3.5 sm:p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-[0.65rem] font-extrabold uppercase tracking-wider text-emerald-300">
                      <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Request Aktif
                    </span>
                    <span className="text-xs sm:text-sm font-extrabold text-white">
                      {activeRequestForMode.category_label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {(depositMode === "fresh" ? baseFreshPrice : baseOldPrice) !==
                      activeRequestForMode.price_per_account && (
                        <span className="text-[0.7rem] text-zinc-400 line-through tabular-nums">
                          {formatIDR(depositMode === "fresh" ? baseFreshPrice : baseOldPrice)}
                        </span>
                      )}
                    <span className="rounded-full bg-emerald-500/20 border border-emerald-400/45 px-2.5 py-0.5 text-xs font-black text-emerald-200 tabular-nums">
                      {formatIDR(activeRequestForMode.price_per_account)} / akun
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[0.7rem] text-zinc-300">
                    <span>
                      Kuota tersisa:{" "}
                      <strong className="text-white tabular-nums">
                        {activeRequestForMode.remaining}
                      </strong>{" "}
                      dari {activeRequestForMode.quantity} akun
                    </span>
                    <span className="text-emerald-300 font-bold tabular-nums">
                      {activeRequestForMode.fulfilled_count}/{activeRequestForMode.quantity} terpenuhi
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-black/50 overflow-hidden border border-white/10">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-all duration-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (activeRequestForMode.fulfilled_count /
                              Math.max(1, activeRequestForMode.quantity)) *
                            100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                {activeRequestForMode.note && (
                  <p className="mt-2 text-[0.72rem] text-emerald-100/90 leading-relaxed">
                    {activeRequestForMode.note}
                  </p>
                )}
              </div>
            )}

            {/* Bagian 1: Rules Setoran Gmail (disembunyikan dalam tombol klik -> popup lengkap) */}
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              aria-haspopup="dialog"
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/40 px-3.5 py-2.5 text-left transition-all hover:border-sky-400/35 hover:bg-white/[0.04] active:scale-[0.995] cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 border border-sky-400/25">
                  <ScrollText className="size-3.5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-extrabold text-white tracking-tight leading-tight">
                    Rules Setoran Gmail
                  </h3>
                  <p className="text-[0.68rem] text-zinc-400 truncate mt-0.5">
                    Klik untuk membaca syarat &amp; ketentuan lengkap sebelum setor
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-1 text-[0.7rem] font-bold text-sky-300">
                Lihat Rules
              </span>
            </button>

            {/* Bagian 2: Generate Gmail (Hanya untuk mode Buat Email Baru) */}
            {depositMode === "fresh" && (
              <div id="step-generate" className="pt-3 border-t border-white/10 scroll-mt-20">
                {/* Header + Interactive 4-Step Progress Bar (clickable to jump) */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-sky-400" />
                    <h3 className="text-xs sm:text-sm font-extrabold text-white">Generate Gmail</h3>
                  </div>

                  {(() => {
                    const genFilled2faCount = generatedList.filter((e) =>
                      totpByEmail.has(e.toLowerCase())
                    ).length;
                    const step1Done = isMounted && generatedList.length > 0;
                    const step2Done =
                      step1Done && (copiedEmail !== null || totalLines > 0 || genFilled2faCount > 0);
                    const step3Done =
                      step1Done && generatedList.length > 0 && genFilled2faCount >= generatedList.length;
                    const step4Done = isMounted && hasCheckedSetoran && liveCount > 0;

                    const activeStepIdx = !step1Done
                      ? 0
                      : !step2Done
                        ? 1
                        : !step3Done
                          ? 2
                          : 3;

                    const steps = [
                      { step: "1", label: "Generate", done: step1Done, targetId: "step-generate" },
                      { step: "2", label: "Salin & Bikin", done: step2Done, targetId: "step-video-2fa" },
                      { step: "3", label: "Isi 2FA", done: step3Done, targetId: "step-totp-2fa" },
                      { step: "4", label: "Setor", done: step4Done, targetId: "step-submit-setor" },
                    ];

                    return (
                      <div className="flex flex-wrap items-center gap-1.5 text-[0.68rem] font-semibold">
                        {steps.map((item, idx) => {
                          const isCurrent = idx === activeStepIdx && !step4Done;
                          return (
                            <React.Fragment key={item.step}>
                              <button
                                type="button"
                                onClick={() =>
                                  document
                                    .getElementById(item.targetId)
                                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                                }
                                title={`Lompat ke langkah ${item.step}: ${item.label}`}
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 transition-all cursor-pointer",
                                  item.done
                                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                    : isCurrent
                                      ? "border-sky-400/70 bg-sky-500/20 text-white ring-2 ring-sky-400/30 shadow-xs"
                                      : "border-white/10 bg-black/40 text-zinc-400 hover:text-zinc-200 hover:border-white/20"
                                )}
                              >
                                <span
                                  className={cn(
                                    "font-mono text-[0.62rem] font-bold",
                                    item.done
                                      ? "text-emerald-300"
                                      : isCurrent
                                        ? "text-sky-300"
                                        : "text-zinc-500"
                                  )}
                                >
                                  {item.done ? "✓" : item.step}
                                </span>
                                <span>{item.label}</span>
                              </button>
                              {idx < 3 && <span className="text-zinc-600">→</span>}
                            </React.Fragment>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                {/* Generator Box: Jumlah Presets (1, 3, 5, 10) + Password Default Box + Tombol Generate */}
                <div className="mt-2.5 rounded-2xl border border-white/10 bg-black/40 p-3 sm:p-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-3 border-b border-white/10">
                    {/* Presets 1, 3, 5, 10 */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[0.7rem] font-bold text-zinc-400 uppercase tracking-wider mr-0.5">
                        Jumlah:
                      </span>
                      {[1, 3, 5, 10].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => {
                            setCustomCountInput(num);
                            if (generatedList.length === 0) {
                              handleGenerate(num);
                            }
                          }}
                          className={cn(
                            "px-3 py-1 text-xs font-bold rounded-lg border transition-all cursor-pointer",
                            customCountInput === num
                              ? "border-sky-500 bg-sky-500 text-white shadow-xs"
                              : "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white"
                          )}
                        >
                          {num}
                        </button>
                      ))}
                      <span className="text-[0.68rem] text-zinc-400 ml-1">
                        (maks. 10 akun)
                      </span>
                    </div>

                    {/* Password Default Box + Tombol Generate */}
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-950/40 px-2.5 py-1">
                        <span className="text-[0.68rem] font-semibold text-emerald-300">
                          Pass:
                        </span>
                        <span className="font-mono text-xs font-black text-white px-1.5 py-0.5 rounded bg-black/60 border border-emerald-500/30 select-all">
                          {activePassword}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyPassword}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 hover:text-white px-1.5 py-0.5 text-[0.68rem] font-bold transition-all active:scale-95 cursor-pointer"
                          title="Salin password default"
                        >
                          {copiedPassword ? (
                            <>
                              <Check className="size-3 text-emerald-400" />
                              <span>Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="size-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>

                      {generatedList.length === 0 && (
                        <button
                          type="button"
                          onClick={() => handleGenerate(customCountInput)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 text-white px-3.5 py-1.5 text-xs font-bold shadow-md shadow-sky-500/25 transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                        >
                          <Sparkles className="size-3.5" />
                          <span>Generate Gmail</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Generated Gmail Box */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-bold text-zinc-200">
                        Generated Gmail
                      </h4>
                      <p className="text-[0.7rem] text-zinc-400 font-medium">
                        Total:{" "}
                        <strong suppressHydrationWarning className="text-zinc-200">
                          {isMounted ? generatedList.length : 0}
                        </strong>{" "}
                        · Belum disetor:{" "}
                        <strong suppressHydrationWarning className="text-zinc-200">
                          {isMounted ? unsubmittedCount : 0}
                        </strong>
                      </p>
                    </div>

                    {/* Email rows or Empty state */}
                    {!isMounted ? (
                      <div className="py-4 text-center text-xs text-zinc-400">
                        Memuat daftar Gmail...
                      </div>
                    ) : generatedList.length === 0 ? (
                      <div className="py-4 px-3 text-center rounded-xl border border-white/10 bg-black/35">
                        <p className="text-xs text-zinc-400">
                          Belum ada Gmail — pilih jumlah di atas lalu klik{" "}
                          <strong className="text-sky-400">Generate Gmail</strong>.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                          {generatedList.map((email, idx) => {
                            const lower = email.toLowerCase();
                            const isSubmitted = submittedSet.has(lower);
                            const checkStatus = checkStatusMap[lower];

                            return (
                              <div
                                key={email + idx}
                                onClick={() => handleCopyOne(email)}
                                className="group flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/40 p-2 sm:px-3 hover:bg-white/5 hover:border-white/20 transition-colors cursor-pointer"
                                title="Klik untuk menyalin"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <Copy
                                    className={cn(
                                      "size-3.5 shrink-0 transition-colors",
                                      copiedEmail === email
                                        ? "text-emerald-400"
                                        : "text-zinc-500 group-hover:text-sky-400"
                                    )}
                                  />
                                  <span
                                    suppressHydrationWarning
                                    className="font-mono text-xs sm:text-[0.82rem] font-medium text-zinc-100 truncate select-all"
                                  >
                                    {email}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {/* Checklist kecil per email untuk status isi 2FA */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      document
                                        .getElementById("step-totp-2fa")
                                        ?.scrollIntoView({ behavior: "smooth", block: "center" });
                                    }}
                                    title={
                                      totpByEmail.has(lower)
                                        ? "Secret Key 2FA sudah diisi"
                                        : "Klik untuk isi Secret Key 2FA di bawah"
                                    }
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.65rem] font-bold border transition-colors cursor-pointer",
                                      totpByEmail.has(lower)
                                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                                        : "bg-zinc-800/80 text-zinc-400 border-white/10 hover:text-sky-300"
                                    )}
                                  >
                                    <span>{totpByEmail.has(lower) ? "✓ 2FA Terisi" : "○ Belum 2FA"}</span>
                                  </button>

                                  {/* Badge Status Cek */}
                                  {checkStatus && (
                                    <span
                                      suppressHydrationWarning
                                      className={cn(
                                        "rounded-full px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wider transition-colors",
                                        checkStatus === "LIVE"
                                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                                          : "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                                      )}
                                    >
                                      {checkStatus === "LIVE" ? "Live" : "Unregistered"}
                                    </span>
                                  )}

                                  {/* Badge Status Setor */}
                                  <span
                                    suppressHydrationWarning
                                    className={cn(
                                      "rounded-full px-2.5 py-0.5 text-[0.68rem] font-semibold transition-colors",
                                      isSubmitted
                                        ? "bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30"
                                        : "bg-white/10 text-zinc-400 border border-white/10"
                                    )}
                                  >
                                    {isSubmitted ? "Sudah Disetor" : "Belum Disetor"}
                                  </span>

                                  {/* Delete button */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteGenerated(idx);
                                    }}
                                    title="Hapus Gmail ini"
                                    className="p-1 text-zinc-500 hover:text-rose-400 transition-colors rounded cursor-pointer"
                                  >
                                    <Trash2 className="size-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <p className="mt-3 text-xs text-zinc-400 leading-relaxed">
                          Ketuk salah satu Gmail untuk menyalinnya satu per satu, atau gunakan tombol di bawah untuk menyalin banyak sekaligus.
                        </p>

                        {/* 3 Action Buttons */}
                        <div className="mt-3 space-y-2">
                          <button
                            type="button"
                            onClick={handleCopyAll}
                            className="w-full flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-black/40 py-2.5 px-4 font-semibold text-xs sm:text-sm text-zinc-200 hover:bg-white/5 hover:border-white/20 shadow-2xs transition-all active:scale-[0.99] cursor-pointer"
                          >
                            <Copy className="size-4 text-zinc-400" />
                            <span>Salin Semua Gmail</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleCopyUnsubmitted}
                            className="w-full flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-black/40 py-2.5 px-4 font-semibold text-xs sm:text-sm text-zinc-200 hover:bg-white/5 hover:border-white/20 shadow-2xs transition-all active:scale-[0.99] cursor-pointer"
                          >
                            <Copy className="size-4 text-zinc-400" />
                            <span>Salin Gmail Belum Disetor</span>
                          </button>

                          {/* Tombol Generate Lagi: hilang jika sudah mencapai maksimal 10 */}
                          {generatedList.length < MAX_GENERATE_COUNT && (
                            <button
                              type="button"
                              onClick={() => handleGenerateMore(customCountInput)}
                              className="w-full flex items-center justify-center gap-2 rounded-xl border border-sky-500/30 bg-sky-950/30 hover:bg-sky-950/50 py-2.5 px-4 font-semibold text-xs sm:text-sm text-sky-300 shadow-2xs transition-all active:scale-[0.99] cursor-pointer"
                            >
                              <Sparkles className="size-4 text-sky-400" />
                              <span>
                                Generate Lagi (+{Math.min(customCountInput, Math.max(0, MAX_GENERATE_COUNT - generatedList.length))})
                              </span>
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </Reveal>

        {/* 2.4. Video Tutorial Pasang 2FA (Tersembunyi secara default, klik untuk tampilkan & putar) */}
        <Reveal delay={40}>
          <div id="step-video-2fa" className="scroll-mt-20 rounded-3xl border border-white/10 bg-[#11131c]/90 p-3.5 sm:p-4 shadow-2xl backdrop-blur-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-400">
                  <PlayCircle className="size-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-extrabold text-white tracking-tight leading-tight">
                    Video Tutorial 2FA Google
                  </h3>
                  <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
                    {showVideoTutorial
                      ? "Geser garis durasi untuk melompat ke detik yang dibutuhkan."
                      : "Panduan singkat 1:30 cara pasang 2FA & ambil Secret Key."}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowVideoTutorial((prev) => !prev)}
                aria-expanded={showVideoTutorial}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer active:scale-95 shrink-0",
                  showVideoTutorial
                    ? "border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
                    : "bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 text-white shadow-md shadow-sky-500/25 hover:from-sky-300 hover:to-blue-500"
                )}
              >
                <PlayCircle className="size-3.5 shrink-0" />
                <span>{showVideoTutorial ? "Sembunyikan Video" : "Tampilkan & Putar"}</span>
                <ChevronDown
                  className={cn(
                    "size-3.5 transition-transform duration-200",
                    showVideoTutorial && "rotate-180"
                  )}
                />
              </button>
            </div>

            {showVideoTutorial && (
              <div className="mt-3.5 pt-3.5 border-t border-white/10 max-w-2xl mx-auto">
                <SeekableVideoPlayer src="/tutor-2fa.mp4" autoPlayOnMount />
              </div>
            )}
          </div>
        </Reveal>

        {/* 3. Form Kolom Setoran dengan Checker & Winter 2FA Terintegrasi */}
        <Reveal delay={60} className="relative z-30">
          <form id="step-submit-setor" onSubmit={handleSubmit} className="scroll-mt-20 rounded-3xl border border-white/10 bg-[#121217]/85 backdrop-blur-xl p-4 sm:p-5 shadow-2xl overflow-visible">
            {/* Header Kolom Checker & Setoran */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-sky-400" />
                <label className="text-xs sm:text-sm font-bold text-white">
                  Kolom Checker &amp; Setoran
                </label>
                {totalLines > 0 && (
                  <span
                    className={cn(
                      "text-[0.7rem] px-2 py-0.5 rounded-full font-semibold tabular-nums border",
                      isExceededMax
                        ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                        : "bg-sky-500/10 border-sky-500/30 text-sky-200"
                    )}
                  >
                    {totalLines} Gmail{isExceededMax ? " (Maks. 10)" : ""}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {(depositMode === "old"
                  ? oldEmailRows.length > 1 ||
                    oldEmailRows.some(
                      (r) => r.email.trim() || r.password.trim() || r.secretKey.trim()
                    )
                  : emails.trim().length > 0) && (
                  <button
                    type="button"
                    onClick={handleClearEmails}
                    className="inline-flex items-center gap-1 p-1.5 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer text-xs"
                    title="Kosongkan kolom"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Banner jika penerimaan setoran sedang ditutup di CMS */}
            {!isSetorServiceActive && (
              <div className="mb-3.5 flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-950/40 p-3.5 text-xs text-rose-200">
                <ShieldAlert className="size-4 shrink-0 text-rose-400 mt-0.5" />
                <div>
                  <p className="font-bold text-rose-300">Penerimaan Setoran Ditutup Sementara</p>
                  <p className="mt-0.5 text-rose-200/85 leading-relaxed">
                    Layanan pengiriman setoran Gmail sedang dinonaktifkan sementara oleh Admin. Silakan coba kembali beberapa saat lagi.
                  </p>
                </div>
              </div>
            )}

            {depositMode === "old" ? (
              <div className="space-y-2.5">
                {/* Header kolom desktop */}
                <div className="hidden sm:grid sm:grid-cols-[1.25fr_1fr_1.15fr_34px] gap-2 px-2.5 text-[11px] font-bold text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="size-3 text-sky-400" />
                    <span>
                      Email Gmail <span className="text-rose-400">*</span>
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="size-3 text-sky-400" />
                    <span>
                      Password <span className="text-rose-400">*</span>
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="size-3 text-sky-400" />
                    <span>
                      Secret Key 2FA <span className="text-rose-400">*</span>
                    </span>
                  </span>
                  <span aria-hidden="true" />
                </div>

                {/* Baris Email + Password + Secret Key */}
                <div className="space-y-2">
                  {oldEmailRows.map((row, idx) => {
                    const normalizedSecret = normalizeSecret(row.secretKey);
                    const hasTypedSecret = row.secretKey.trim().length > 0;
                    const isSecretValid =
                      Boolean(normalizedSecret) && isValidBase32Secret(normalizedSecret);
                    const hasFallbackTotp =
                      !hasTypedSecret &&
                      Boolean(row.email.trim()) &&
                      totpByEmail.has(row.email.trim().toLowerCase());

                    return (
                      <div
                        key={row.id}
                        className="rounded-2xl border border-white/10 bg-black/40 p-2.5 sm:p-2 transition-colors focus-within:border-sky-500/35"
                      >
                        <div className="flex items-center justify-between mb-2 sm:hidden">
                          <span className="text-[11px] font-bold text-sky-300">
                            Akun Gmail #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveOldEmailRow(row.id)}
                            title={oldEmailRows.length > 1 ? "Hapus baris ini" : "Kosongkan baris"}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="size-3" />
                            <span>{oldEmailRows.length > 1 ? "Hapus" : "Reset"}</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-[1.25fr_1fr_1.15fr_34px] gap-2 items-center">
                          {/* Kolom 1: Email */}
                          <div className="relative flex items-center">
                            <span className="hidden sm:inline-block absolute left-2.5 font-mono text-[11px] font-semibold text-zinc-500 select-none">
                              {idx + 1}.
                            </span>
                            <input
                              type="email"
                              value={row.email}
                              onChange={(e) =>
                                handleUpdateOldEmailRow(row.id, "email", e.target.value)
                              }
                              placeholder="contoh@gmail.com"
                              aria-label={`Email Gmail baris ${idx + 1}`}
                              spellCheck={false}
                              autoCapitalize="none"
                              autoCorrect="off"
                              className="w-full rounded-xl border border-white/12 bg-black/55 px-3 sm:pl-7 sm:pr-3 py-2 font-mono text-xs text-white placeholder:text-zinc-500 placeholder:font-sans focus:border-sky-500/70 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                            />
                          </div>

                          {/* Kolom 2: Password */}
                          <input
                            type="text"
                            value={row.password}
                            onChange={(e) =>
                              handleUpdateOldEmailRow(row.id, "password", e.target.value)
                            }
                            placeholder="Password email..."
                            aria-label={`Password baris ${idx + 1}`}
                            spellCheck={false}
                            autoCapitalize="none"
                            autoCorrect="off"
                            className="w-full rounded-xl border border-white/12 bg-black/55 px-3 py-2 font-mono text-xs text-white placeholder:text-zinc-500 placeholder:font-sans focus:border-sky-500/70 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                          />

                          {/* Kolom 3: Secret Key 2FA */}
                          <div className="relative flex items-center">
                            <input
                              type="text"
                              value={row.secretKey}
                              onChange={(e) =>
                                handleUpdateOldEmailRow(row.id, "secretKey", e.target.value)
                              }
                              placeholder={
                                hasFallbackTotp
                                  ? "Sudah terisi di Winter 2FA"
                                  : "Secret Key 2FA (Base32)..."
                              }
                              aria-label={`Secret Key 2FA baris ${idx + 1}`}
                              spellCheck={false}
                              autoCapitalize="characters"
                              autoCorrect="off"
                              className={cn(
                                "w-full rounded-xl border bg-black/55 pl-3 pr-8 py-2 font-mono text-xs text-white placeholder:text-zinc-500 placeholder:font-sans focus:outline-none focus:ring-2",
                                isSecretValid || hasFallbackTotp
                                  ? "border-emerald-500/45 focus:border-emerald-400/70 focus:ring-emerald-500/20"
                                  : hasTypedSecret
                                    ? "border-amber-500/55 focus:border-amber-400/70 focus:ring-amber-500/20"
                                    : "border-white/12 focus:border-sky-500/70 focus:ring-sky-500/20"
                              )}
                            />
                            {(isSecretValid || hasFallbackTotp) && (
                              <span
                                title="Secret Key 2FA valid"
                                className="pointer-events-none absolute right-2.5 text-emerald-400"
                              >
                                <CheckCircle2 className="size-3.5" />
                              </span>
                            )}
                            {hasTypedSecret && !isSecretValid && (
                              <span
                                title="Format Secret Key 2FA belum valid (Base32 min. 16 karakter)"
                                className="pointer-events-none absolute right-2.5 text-amber-400"
                              >
                                <ShieldAlert className="size-3.5" />
                              </span>
                            )}
                          </div>

                          {/* Tombol Hapus baris (desktop) */}
                          <button
                            type="button"
                            onClick={() => handleRemoveOldEmailRow(row.id)}
                            title={oldEmailRows.length > 1 ? "Hapus baris ini" : "Kosongkan baris"}
                            className="hidden sm:inline-flex size-[34px] items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-400 hover:text-rose-400 hover:border-rose-500/35 hover:bg-rose-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Tombol Tambah Lagi */}
                <button
                  type="button"
                  onClick={handleAddOldEmailRow}
                  disabled={oldEmailRows.length >= 10}
                  className={cn(
                    "w-full flex items-center justify-center gap-2 rounded-2xl border border-dashed py-2.5 px-4 text-xs font-bold transition-all",
                    oldEmailRows.length >= 10
                      ? "border-white/10 bg-white/[0.02] text-zinc-500 cursor-not-allowed"
                      : "border-sky-400/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/15 hover:border-sky-400/65 hover:text-white active:scale-[0.995] cursor-pointer"
                  )}
                >
                  <Plus className="size-4" />
                  <span>
                    {oldEmailRows.length >= 10
                      ? "Maksimal 10 Email Tercapai"
                      : `Tambah Lagi (${oldEmailRows.length}/10)`}
                  </span>
                </button>
              </div>
            ) : (
              <textarea
                rows={9}
                value={emails}
                onChange={handleTextareaChange}
                onKeyDown={handleTextareaKeyDown}
                placeholder="Tempel alamat @gmail.com di sini (1 baris 1 email, maks. 10)..."
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                className={cn(
                  "w-full min-h-[220px] rounded-2xl border p-4 font-mono text-xs sm:text-sm leading-relaxed text-white placeholder:text-zinc-500 placeholder:font-sans bg-black/40 outline-none transition-all resize-y",
                  isExceededMax
                    ? "border-rose-500 focus:ring-2 focus:ring-rose-500/30"
                    : "border-white/10 focus:border-sky-500/60 focus:ring-2 focus:ring-sky-500/20"
                )}
              />
            )}

            {/* Hasil Checker Setoran */}
            {hasCheckedSetoran && (
              <div className="mt-4 pt-4 border-t border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="size-4 text-sky-400" />
                    <h4 className="text-xs sm:text-sm font-bold text-white">
                      Hasil Pemeriksaan Kolom Checker
                    </h4>
                  </div>

                  {/* Badges Rekap */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="rounded-full bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-0.5 font-bold text-emerald-300 text-[0.7rem]">
                      {setoranCheckResults.filter((r) => r.status === "LIVE").length} Live
                    </span>
                    <span className="rounded-full bg-rose-500/20 border border-rose-500/40 px-2.5 py-0.5 font-bold text-rose-300 text-[0.7rem]">
                      {setoranCheckResults.filter((r) => r.status === "UNREGISTERED").length} Unregistered
                    </span>
                    {setoranCheckResults.filter((r) => r.status === "SUDAH DISETOR").length > 0 && (
                      <span className="rounded-full bg-sky-500/20 border border-sky-500/40 px-2.5 py-0.5 font-bold text-sky-300 text-[0.7rem]">
                        {setoranCheckResults.filter((r) => r.status === "SUDAH DISETOR").length} Sudah Disetor
                      </span>
                    )}
                    {liveMissing2faCount > 0 && (
                      <span className="rounded-full bg-amber-500/20 border border-amber-500/40 px-2.5 py-0.5 font-bold text-amber-300 text-[0.7rem]">
                        {liveMissing2faCount} Belum 2FA
                      </span>
                    )}
                    {setoranCheckResults.filter((r) => r.status === "DIABAIKAN").length > 0 && (
                      <span className="rounded-full bg-amber-500/20 border border-amber-500/40 px-2.5 py-0.5 font-bold text-amber-300 text-[0.7rem]">
                        {setoranCheckResults.filter((r) => r.status === "DIABAIKAN").length} Diabaikan
                      </span>
                    )}
                  </div>
                </div>

                {/* Detail list with max height */}
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                  {setoranCheckResults.map((item) => {
                    const needs2fa =
                      item.status === "LIVE" &&
                      !effectiveTotpByEmail.has(item.email.toLowerCase());
                    return (
                      <div
                        key={item.index + item.email}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/40 p-2 sm:px-3 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-zinc-500 text-[0.7rem] w-5 text-right shrink-0">
                            {item.index}.
                          </span>
                          <span className="font-mono text-xs text-zinc-200 font-medium truncate select-all">
                            {item.email}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {needs2fa && (
                            <span className="rounded-full px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wider border bg-amber-500/20 text-amber-300 border-amber-500/40">
                              Belum 2FA
                            </span>
                          )}
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wider border",
                              item.status === "LIVE" && "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
                              item.status === "UNREGISTERED" && "bg-rose-500/20 text-rose-300 border-rose-500/40",
                              item.status === "SUDAH DISETOR" && "bg-sky-500/20 text-sky-300 border-sky-500/40",
                              item.status === "DIABAIKAN" && "bg-amber-500/20 text-amber-300 border-amber-500/40",
                              item.status === "INVALID" && "bg-rose-500/20 text-rose-300 border-rose-500/40"
                            )}
                          >
                            {item.status}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyOne(item.email)}
                            title="Salin email"
                            className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                          >
                            <Copy className="size-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {liveMissing2faCount > 0 && (
                  <p className="mt-2 text-[0.72rem] text-amber-300 bg-amber-950/40 rounded-xl p-2.5 border border-amber-500/30 leading-relaxed">
                    {depositMode === "old" ? (
                      <>
                        ⚠️ <strong>Wajib isi Secret Key 2FA terlebih dahulu</strong> pada kolom{" "}
                        <strong>Secret Key 2FA</strong> di samping email yang LIVE sebelum mengirim setoran.
                      </>
                    ) : (
                      <>
                        ⚠️ <strong>Wajib masukkan Secret Key 2FA terlebih dahulu</strong> di kolom{" "}
                        <strong>Winter 2FA - TOTP</strong> untuk email yang LIVE sebelum mengirim setoran.
                      </>
                    )}
                  </p>
                )}

                {setoranCheckResults.some((r) => r.status === "DIABAIKAN") && (
                  <p className="mt-2 text-[0.72rem] text-amber-300 bg-amber-950/40 rounded-xl p-2.5 border border-amber-500/30 leading-relaxed">
                    ⚠️ <strong>Email bukan hasil generate diabaikan</strong> dari sistem setoran. Checker hanya memproses Gmail yang digenerate oleh akun Anda.
                  </p>
                )}

                {/* Notifikasi jika 0 yang LIVE setelah dicheck */}
                {hasCheckedSetoran && rawLiveCount === 0 && (
                  <div className="mt-3 rounded-2xl border border-amber-500/30 bg-amber-950/40 p-3.5 text-xs text-amber-200 flex items-start gap-2.5 shadow-xs animate-fade-up">
                    <Clock className="size-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="leading-relaxed">
                      <p className="font-bold text-amber-300">
                        Belum ada akun yang LIVE terdeteksi
                      </p>
                      <p className="mt-0.5 text-amber-300/80 text-[0.76rem] leading-relaxed">
                        Harap cek secara berkala, menunggu server google mencatat email yang kamu buat telah{" "}
                        <span className="font-black text-emerald-300 bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-500/40 shadow-xs underline underline-offset-2">
                          Aktif/Live
                        </span>
                        .
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Winter 2FA - TOTP di dalam Kolom Setoran (di bawah Kolom Checker) */}
            <div id="step-totp-2fa" className="scroll-mt-20 mt-4 pt-4 border-t border-white/10">
              <TotpGeneratorCard
                embedded
                mode={depositMode}
                candidateEmails={totpCandidateEmails}
                accounts={totpAccounts}
                onAddAccount={handleAddTotpAccount}
              />
            </div>

            {/* Bottom Row under Textarea */}
            <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-white/10">
              <div>
                <p className="text-xs sm:text-sm text-zinc-300">
                  {hasCheckedSetoran ? (
                    <>
                      Siap setor (LIVE + 2FA):{" "}
                      <strong className="font-bold text-emerald-400">{liveCount}</strong> akun
                      {liveMissing2faCount > 0 && (
                        <span className="text-amber-400 font-medium ml-1.5">
                          ({liveMissing2faCount} live belum 2FA)
                        </span>
                      )}
                      {setoranCheckResults.filter((r) => r.status === "UNREGISTERED").length > 0 && (
                        <span className="text-rose-400 font-medium ml-1.5">
                          ({setoranCheckResults.filter((r) => r.status === "UNREGISTERED").length} unregistered)
                        </span>
                      )}
                      {setoranCheckResults.filter((r) => r.status === "SUDAH DISETOR").length > 0 && (
                        <span className="text-sky-400 font-medium ml-1.5">
                          ({setoranCheckResults.filter((r) => r.status === "SUDAH DISETOR").length} sudah disetor)
                        </span>
                      )}
                      {depositMode === "fresh" && notGeneratedCount > 0 && (
                        <span className="text-amber-400 font-medium ml-1.5">
                          ({notGeneratedCount} diabaikan)
                        </span>
                      )}
                    </>
                  ) : depositMode === "old" ? (
                    <>
                      Terdeteksi: <strong className="font-bold text-white">{totalLines}</strong> baris diketik ·{" "}
                      <strong className="font-bold text-sky-300">{validCount}</strong> Gmail valid
                    </>
                  ) : (
                    <>
                      Terdeteksi: <strong className="font-bold text-white">{totalLines}</strong> baris diketik (
                      <strong className="font-bold text-emerald-400">{validCount}</strong> hasil generate valid)
                      {notGeneratedCount > 0 && (
                        <span className="text-amber-400 font-medium ml-1.5">
                          ({notGeneratedCount} diabaikan)
                        </span>
                      )}
                    </>
                  )}
                </p>

                {/* Muncul hanya apabila minimal 1 gmail LIVE siap setor */}
                {hasCheckedSetoran && liveCount > 0 && (
                  <p className="mt-1 text-xs sm:text-sm font-bold text-white">
                    Setor Gmail : {formatIDR(calculatedEarnings)} Jika di ACC
                    <span className="text-emerald-400 font-semibold text-xs ml-1">
                      ({liveCount} akun siap setor)
                    </span>
                  </p>
                )}

                <p className="mt-0.5 text-[0.75rem] text-zinc-400 font-medium">
                  {!hasCheckedSetoran
                    ? "Wajib isi 2FA & klik 'Cek Status' sebelum menyetor untuk memvalidasi akun LIVE."
                    : "Estimasi pengecekan 12-24 jam."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const candidateMissing2fa = totpCandidateEmails.filter(
                    (em) => !effectiveTotpByEmail.has(em.toLowerCase())
                  ).length;
                  const disabledSubmitHint = !isSetorServiceActive
                    ? "Setoran ditutup sementara"
                    : totalLines === 0
                      ? depositMode === "old"
                        ? "Isi data email dulu"
                        : "Tempel daftar Gmail dulu"
                      : !hasCheckedSetoran
                        ? candidateMissing2fa > 0
                          ? `Isi 2FA untuk ${candidateMissing2fa} akun lagi & Cek Status`
                          : "Klik 'Cek Status' dulu"
                        : rawLiveCount > 0 && liveMissing2faCount > 0 && liveCount === 0
                          ? `Isi 2FA untuk ${liveMissing2faCount} akun lagi`
                          : liveCount === 0
                            ? "Belum ada akun berstatus LIVE"
                            : null;

                  return (
                    <>
                      {/* Tombol Checker Kolom Setoran */}
                      <button
                        type="button"
                        onClick={handleCheckSetoran}
                        disabled={!isCheckerServiceActive || totalLines === 0 || isExceededMax || isCheckingSetoran}
                        title={
                          totalLines === 0
                            ? "Tempel minimal 1 Gmail terlebih dahulu"
                            : "Periksa status LIVE email di server Google"
                        }
                        className={cn(
                          "inline-flex flex-col items-center justify-center rounded-xl px-4 sm:px-5 py-2 text-xs sm:text-sm font-bold transition-all shadow-md active:scale-95 cursor-pointer",
                          isCheckerServiceActive && totalLines > 0 && !isExceededMax && !isCheckingSetoran
                            ? "bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 text-white shadow-sky-500/25 border border-sky-400/30"
                            : "bg-white/5 border border-white/10 text-zinc-400 cursor-not-allowed"
                        )}
                      >
                        <span className="inline-flex items-center gap-2">
                          {isCheckingSetoran ? (
                            <RefreshCw className="size-4 animate-spin text-white" />
                          ) : (
                            <ShieldCheck className="size-4 text-sky-300" />
                          )}
                          <span>{isCheckingSetoran ? "Memeriksa..." : "Cek Status"}</span>
                        </span>
                        {totalLines === 0 && (
                          <span className="text-[0.62rem] font-normal text-zinc-500">
                            Isi kolom email dulu
                          </span>
                        )}
                      </button>

                      {/* Tombol Kirim Setoran dengan teks alasan langsung pada tombol nonaktif */}
                      <div
                        className="relative group inline-block"
                        onMouseEnter={() => {
                          if (!hasCheckedSetoran || liveCount === 0) {
                            handleHoverDisabledSubmit();
                          }
                        }}
                      >
                        {disabledSubmitHint && (
                          <div className="pointer-events-none absolute -top-11 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-xl bg-black/90 border border-white/20 px-3 py-1.5 text-[0.72rem] font-bold text-white shadow-xl opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-30 flex items-center gap-1.5">
                            <span>{disabledSubmitHint}</span>
                            <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 border-4 border-transparent border-t-black" />
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={!isSetorServiceActive || !hasCheckedSetoran || liveCount === 0 || isExceededMax || isSubmitting}
                          title={disabledSubmitHint || "Kirim setoran sekarang"}
                          className={cn(
                            "inline-flex flex-col items-center justify-center rounded-xl px-5 sm:px-6 py-2 text-xs sm:text-sm font-semibold transition-all shadow-sm",
                            isSetorServiceActive && hasCheckedSetoran && liveCount > 0 && !isExceededMax
                              ? "bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white cursor-pointer active:scale-95 shadow-md shadow-sky-500/20 py-2.5"
                              : "bg-white/5 border border-white/10 text-zinc-400 cursor-not-allowed"
                          )}
                        >
                          <span className="inline-flex items-center gap-2">
                            <Send className="size-4" />
                            <span>
                              {isSubmitting
                                ? "Mengirim..."
                                : liveCount > 0
                                  ? `Kirim Setoran (${liveCount} LIVE)`
                                  : "Kirim Setoran"}
                            </span>
                          </span>
                          {disabledSubmitHint && !isSubmitting && (
                            <span className="text-[0.62rem] font-medium text-amber-300/85">
                              {disabledSubmitHint}
                            </span>
                          )}
                        </button>
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>
          </form>
        </Reveal>
      </div>
      <div className="pb-28 sm:pb-16" aria-hidden="true" />

      {/* Popup Rules Setoran Gmail (judul + detail aturan digabung langsung) */}
      <Modal
        open={showRulesModal}
        onClose={() => setShowRulesModal(false)}
        labelledBy="setor-rules-popup-title"
      >
        <div className="relative p-5 sm:p-6 text-white bg-[#10121a]">
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-white/10">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 border border-sky-400/30">
                <ScrollText className="size-4.5" />
              </span>
              <div>
                <h3
                  id="setor-rules-popup-title"
                  className="text-base sm:text-lg font-extrabold text-white tracking-tight"
                >
                  Rules Setoran Gmail
                </h3>
                <p className="text-[11px] text-zinc-400">
                  {depositMode === "fresh"
                    ? "Aturan untuk kategori Buat Email Baru (Gmail Fresh)"
                    : "Aturan untuk kategori Setor Email Lama"}
                </p>
              </div>
            </div>
            <ModalCloseButton onClick={() => setShowRulesModal(false)} />
          </div>

          {(() => {
            const detailTexts =
              siteConfig?.rules_detail_text && siteConfig.rules_detail_text.length > 0
                ? siteConfig.rules_detail_text
                : [
                    "Akun harus baru dibuat secara manual dan belum pernah didaftarkan ke platform/jasa lain.",
                    "Huruf dan angka pada Gmail wajib sama persis dengan hasil yang di-generate.",
                    "Atur tanggal dan tahun kelahiran akun Gmail di Google agar umur akun minimal 21 tahun (contoh: tahun 2000–2004).",
                    "Akun dilarang menautkan nomor HP pemulihan atau email pemulihan agar peninjauan oleh admin lancar tanpa kendala OTP.",
                  ];

            const ruleItems = [
              {
                icon: Sparkles,
                iconColor: "text-emerald-400",
                title:
                  depositMode === "fresh"
                    ? siteConfig?.rule_status || "Wajib Fresh (baru dibuat)"
                    : "Email Lama (sudah terdaftar)",
                detail:
                  depositMode === "fresh"
                    ? detailTexts[0]
                    : "Akun Gmail lama yang sudah aktif terdaftar di Google dan masih bisa diakses dengan password yang dimasukkan.",
              },
              {
                icon: CheckCircle2,
                iconColor: "text-sky-400",
                title:
                  depositMode === "fresh"
                    ? siteConfig?.rule_nama || "Wajib sama persis hasil generate"
                    : "Bebas (tidak perlu generate)",
                detail:
                  depositMode === "fresh"
                    ? detailTexts[1]
                    : "Nama email bebas, tidak perlu menggunakan generator. Pastikan alamat @gmail.com ditulis dengan benar.",
              },
              {
                icon: Calendar,
                iconColor: "text-amber-400",
                title: (siteConfig?.rule_usia || "Lahir 21+ tahun").replace(/18\+/g, "21+"),
                detail: detailTexts[2],
              },
              {
                icon: ShieldAlert,
                iconColor: "text-rose-400",
                title: siteConfig?.rule_keamanan || "Tanpa No HP / Email Pemulihan",
                detail: detailTexts[3],
              },
            ];

            return (
              <div className="mt-4 space-y-2.5">
                {ruleItems.map((rule, idx) => {
                  const RuleIcon = rule.icon;
                  return (
                    <div
                      key={idx}
                      className="rounded-2xl border border-white/10 bg-black/40 p-3.5"
                    >
                      <div className="flex items-center gap-2">
                        <RuleIcon className={cn("size-4 shrink-0", rule.iconColor)} />
                        <span className="text-xs sm:text-[0.82rem] font-bold text-white">
                          {rule.title}
                        </span>
                      </div>
                      {rule.detail && (
                        <p className="mt-1.5 pl-6 text-xs leading-relaxed text-zinc-300">
                          {rule.detail}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}

          <div className="mt-5">
            <button
              type="button"
              onClick={() => setShowRulesModal(false)}
              className="w-full rounded-2xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-sky-500/25 transition-all active:scale-[0.99] cursor-pointer"
            >
              Saya Mengerti
            </button>
          </div>
        </div>
      </Modal>
    </PageShell>
  );
}