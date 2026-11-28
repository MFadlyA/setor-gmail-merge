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
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDepositQueue(rows: ReadonlyArray<{
  id: string; created_at: string; category_id: string; status: string; amount: number;
}>) {
  downloadCsv("antrean-setoran.csv", ["ID Setoran", "Waktu Setor", "Kategori", "Status", "Nominal (Rp)"],
    rows.map(row => [row.id, row.created_at, row.category_id === "bebas" ? "Bebas" : "Fresh", row.status, row.amount]));
}
