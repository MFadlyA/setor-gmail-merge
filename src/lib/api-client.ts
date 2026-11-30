/**
 * Frontend client helper for Admin API requests (H-6).
 * Relies on the browser's HttpOnly `sb-access-token` cookie (`credentials: "same-origin"`)
 * and attaches the anti-CSRF `X-Requested-With` header.
 */
export async function adminFetch(
  input: string | URL | Request,
  init?: RequestInit
): Promise<Response> {
  const headers = new Headers(init?.headers || {});

  if (!headers.has("X-Requested-With")) {
    headers.set("X-Requested-With", "XMLHttpRequest");
  }

  return fetch(input, {
    ...init,
    credentials: "same-origin",
    headers,
  });
}
