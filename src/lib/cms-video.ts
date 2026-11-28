export function parseCmsVideo(value: string) {
  const src = value.trim() || "/cara-kerja.mp4";
  if (src.length > 500 || /[\\\s]/.test(src)) return null;
  const local = src.startsWith("/") && !src.startsWith("//");
  if (!local && !src.startsWith("https://")) return null;
  try {
    const url = new URL(src, "https://local.invalid");
    if (url.username || url.password) return null;
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtu.be" || ["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
      const id = host === "youtu.be" ? url.pathname.slice(1)
        : url.pathname === "/watch" ? url.searchParams.get("v")
        : /^\/(?:shorts|embed)\/([\w-]+)$/.exec(url.pathname)?.[1];
      return id && /^[\w-]{11}$/.test(id) ? { type: "youtube" as const, id, src } : null;
    }
    return /\.(?:mp4|webm)$/i.test(url.pathname) ? { type: "file" as const, src } : null;
  } catch {
    return null;
  }
}
