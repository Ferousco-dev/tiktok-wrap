import { describe, expect, it, vi } from 'vitest';
import { authorizeUrl, beginLogin, exchangeCode, loadProfile, readCallback, saveProfile } from '../src/app/tiktok-auth';
import { createTikTokSession } from '../server/tiktok-session';

const tiktok = { clientKey: 'client-123', redirectUri: 'http://localhost:5173/' };

function memoryStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

describe('sign in with TikTok (browser)', () => {
  it('builds the v2 authorize URL with only the basic scope', () => {
    const url = new URL(authorizeUrl(tiktok, 'abc'));
    expect(url.origin + url.pathname).toBe('https://www.tiktok.com/v2/auth/authorize/');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_key: 'client-123',
      scope: 'user.info.basic',
      response_type: 'code',
      redirect_uri: 'http://localhost:5173/',
      state: 'abc',
    });
  });

  it('accepts a callback only with the state it issued, once', () => {
    const store = memoryStore();
    let went = '';
    beginLogin(tiktok, store, (u) => (went = u));
    const state = new URL(went).searchParams.get('state')!;

    expect(readCallback(`http://localhost:5173/?code=xyz&state=${state}`, store)).toEqual({ kind: 'code', code: 'xyz' });
    expect(readCallback(`http://localhost:5173/?code=xyz&state=${state}`, store)).toMatchObject({ kind: 'error' });
  });

  it('rejects a forged state and handles cancel', () => {
    const store = memoryStore();
    store.setItem('scrollback:tiktok-state', 'real');
    expect(readCallback('http://localhost:5173/?code=xyz&state=forged', store)).toMatchObject({ kind: 'error' });
    expect(readCallback('http://localhost:5173/?error=access_denied', store)).toEqual({ kind: 'error', message: 'TikTok sign-in was cancelled.' });
    expect(readCallback('http://localhost:5173/', store)).toEqual({ kind: 'none' });
  });

  it('keeps the profile for this tab only', () => {
    const store = memoryStore();
    saveProfile({ displayName: 'Tolu' }, store);
    expect(loadProfile(store)).toEqual({ displayName: 'Tolu' });
  });

  it('reports a failed exchange in plain words', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}', { status: 502 }));
    await expect(exchangeCode('c', tiktok.redirectUri, fetchImpl)).rejects.toThrow(/upload your data instead/);
  });
});

describe('sign in with TikTok (server)', () => {
  const env = { clientKey: 'client-123', clientSecret: 'shh-secret', allowedRedirects: [tiktok.redirectUri] };

  it('is off without a secret', async () => {
    expect((await createTikTokSession({}, { allowedRedirects: [] })).status).toBe(501);
  });

  it('refuses unknown redirects and junk codes', async () => {
    const fetchImpl = vi.fn();
    expect((await createTikTokSession({ code: 'x', redirectUri: 'https://evil.example/' }, env, fetchImpl)).status).toBe(400);
    expect((await createTikTokSession({ code: '', redirectUri: tiktok.redirectUri }, env, fetchImpl)).status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('exchanges the code and returns only name and photo', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'tok', open_id: 'o' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { user: { display_name: 'Tolu', avatar_url: 'https://p.tiktokcdn.com/a.jpg', open_id: 'o' } } })));
    const out = await createTikTokSession({ code: 'xyz', redirectUri: tiktok.redirectUri }, env, fetchImpl);

    expect(out).toEqual({ status: 200, body: { displayName: 'Tolu', avatarUrl: 'https://p.tiktokcdn.com/a.jpg' } });
    expect(JSON.stringify(out)).not.toContain('"tok"');
    const [tokenUrl, init] = fetchImpl.mock.calls[0]!;
    expect(tokenUrl).toBe('https://open.tiktokapis.com/v2/oauth/token/');
    expect(String(init.body)).toContain('client_secret=shh-secret');
  });
});
