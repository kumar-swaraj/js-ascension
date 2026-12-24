import type { Invite, Save, User } from './types.ts';

export type ApiError = Error & { status?: number };
export type Session = { user: User; save: unknown };

async function call<T>(path: string, method = 'GET', data?: unknown, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    ...options,
  });
  const json = await res.json().catch(() => ({ error: 'The game server is not reachable' }));
  if (!res.ok || json.error) throw Object.assign(new Error(json.error ?? `Request failed (${res.status})`), { status: res.status });
  return json as T;
}

export const me = () => call<Session>('/me');
export const login = (username: string, password: string) => call<Session>('/login', 'POST', { username, password });
export const logout = (userId: string) => call<{ ok: boolean }>('/logout', 'POST', { userId });
export const putSave = (userId: string, save: Save, options?: RequestInit) => call<{ stored: boolean }>('/save', 'PUT', { userId, save }, options);
export const changePassword = (userId: string, current: string, password: string) => call<{ ok: boolean }>('/password', 'POST', { userId, current, password });
export const listInvites = () => call<{ invites: Invite[] }>('/invites');
export const createInvite = () => call<Invite & { token: string }>('/invites', 'POST', {});
export const revokeInvite = (id: string) => call<{ ok: boolean }>('/invites', 'DELETE', { id });
export const checkInvite = (token: string) => call<{ ok: boolean }>('/invites/check', 'POST', { token });
export const acceptInvite = (token: string, username: string, password: string) => call<Session>('/invites/accept', 'POST', { token, username, password });
