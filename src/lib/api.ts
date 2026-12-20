import { auth } from './firebase.ts';

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const currentUser = auth.currentUser;
  if (currentUser) {
    const token = await currentUser.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  }
  const resp = await fetch(url, { ...options, headers });
  const text = await resp.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text || `HTTP ${resp.status}` };
  }
  if (!resp.ok) {
    const message =
      (json as { error?: string; errorMessage?: string })?.error ||
      (json as { errorMessage?: string })?.errorMessage ||
      `Request failed with status ${resp.status}`;
    throw new Error(message);
  }
  return json as T;
}
