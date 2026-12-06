// In-memory session token store (never stored in localStorage/sessionStorage)
let inMemoryAuthToken: string | null = null;

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token && token.trim() ? token.trim() : null;
}

export function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (inMemoryAuthToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${inMemoryAuthToken}`);
  }
  if (!headers.has("X-Requested-With")) {
    headers.set("X-Requested-With", "VoxClone");
  }
  return fetch(input, {
    ...init,
    headers,
    credentials: init.credentials ?? "include",
  });
}
