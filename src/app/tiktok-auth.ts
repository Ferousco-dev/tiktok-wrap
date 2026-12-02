import type { AppConfig } from '../config/env';

export interface TikTokProfile {
  displayName: string;
  avatarUrl?: string;
}

export type CallbackResult =
  | { kind: 'none' }
  | { kind: 'code'; code: string }
  | { kind: 'error'; message: string };

export const AUTHORIZE_URL = 'https://www.tiktok.com/v2/auth/authorize/';
export const SESSION_ENDPOINT = '/api/tiktok/session';
const STATE_KEY = 'scrollback:tiktok-state';
const PROFILE_KEY = 'scrollback-profile';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function randomState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function authorizeUrl(tiktok: NonNullable<AppConfig['tiktok']>, state: string): string {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set('client_key', tiktok.clientKey);
  url.searchParams.set('scope', 'user.info.basic');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', tiktok.redirectUri);
  url.searchParams.set('state', state);
  return url.toString();
}

export function beginLogin(tiktok: NonNullable<AppConfig['tiktok']>, store: Store = sessionStorage, go = (u: string) => location.assign(u)) {
  const state = randomState();
  store.setItem(STATE_KEY, state);
  go(authorizeUrl(tiktok, state));
}

export function readCallback(href: string, store: Store = sessionStorage): CallbackResult {
  const url = new URL(href);
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  if (!code && !error) return { kind: 'none' };

  const expected = store.getItem(STATE_KEY);
  store.removeItem(STATE_KEY);
  if (error) return { kind: 'error', message: 'TikTok sign-in was cancelled.' };
  if (!expected || url.searchParams.get('state') !== expected) {
    return { kind: 'error', message: 'That sign-in link expired. Try again.' };
  }
  return { kind: 'code', code: code! };
}

export async function exchangeCode(code: string, redirectUri: string, fetchImpl: typeof fetch = fetch): Promise<TikTokProfile> {
  const res = await fetchImpl(SESSION_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, redirectUri }),
  });
  if (!res.ok) throw new Error('TikTok sign-in failed. Try again, or upload your data instead.');
  const body = (await res.json()) as Partial<TikTokProfile>;
  if (!body.displayName) throw new Error('TikTok sign-in failed. Try again, or upload your data instead.');
  return { displayName: body.displayName, ...(body.avatarUrl ? { avatarUrl: body.avatarUrl } : {}) };
}

export function saveProfile(profile: TikTokProfile, store: Store = sessionStorage) {
  store.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export function loadProfile(store: Store = sessionStorage): TikTokProfile | null {
  try {
    const raw = store.getItem(PROFILE_KEY);
    const p = raw ? (JSON.parse(raw) as TikTokProfile) : null;
    return p?.displayName ? p : null;
  } catch {
    return null;
  }
}

export function clearProfile(store: Store = sessionStorage) {
  store.removeItem(PROFILE_KEY);
}
