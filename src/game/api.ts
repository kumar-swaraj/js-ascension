import type { Attempt, Invite, Players, RealmCard, Save, TrialResult, User } from './types.ts';
import type { Reply } from './sync.ts';
import type { Rank } from './rank.ts';

export type ApiError = Error & { status?: number };
export type Session = { user: User; save: unknown; revision: number };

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
export const putSave = (userId: string, save: Save, base: number, writeId: string, options?: RequestInit) =>
  call<Reply>('/save', 'PUT', { userId, save, base, writeId }, options);
export const changePassword = (userId: string, current: string, password: string) => call<{ ok: boolean }>('/password', 'POST', { userId, current, password });
export const listInvites = () => call<{ invites: Invite[] }>('/invites');
export const createInvite = () => call<Invite & { token: string }>('/invites', 'POST', {});
export const revokeInvite = (id: string) => call<{ ok: boolean }>('/invites', 'DELETE', { id });
export const checkInvite = (token: string) => call<{ ok: boolean }>('/invites/check', 'POST', { token });
export const acceptInvite = (token: string, username: string, password: string) => call<Session>('/invites/accept', 'POST', { token, username, password });
// `gates`: the ranks at which something opens.
export const realms = () => call<{ realms: RealmCard[]; gates: Rank[] }>('/realms');
export const startTrial = (userId: string) => call<Attempt>('/trial', 'POST', { userId });
export const submitTrial = (userId: string, attempt: string, answers: number[]) => call<TrialResult>('/trial/submit', 'POST', { userId, attempt, answers });
export const listPlayers = () => call<Players>('/players');
export const grantRealm = (userId: string, realm: string) => call<{ ok: boolean }>('/players', 'POST', { userId, realm });
export const revokeRealm = (userId: string, realm: string) => call<{ ok: boolean }>('/players', 'DELETE', { userId, realm });
