const TOKEN_URL = 'https://open.tiktokapis.com/v2/oauth/token/';
const USER_URL = 'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url';

export interface SessionEnv {
  clientKey?: string;
  clientSecret?: string;
  allowedRedirects: string[];
}

export interface SessionResponse {
  status: number;
  body: { displayName?: string; avatarUrl?: string; error?: string };
}

export async function createTikTokSession(input: unknown, env: SessionEnv, fetchImpl: typeof fetch = fetch): Promise<SessionResponse> {
  if (!env.clientKey || !env.clientSecret) return { status: 501, body: { error: 'TikTok sign-in is not configured.' } };

  const { code, redirectUri } = (input ?? {}) as { code?: unknown; redirectUri?: unknown };
  if (typeof code !== 'string' || !code || code.length > 512) return { status: 400, body: { error: 'Missing code.' } };
  if (typeof redirectUri !== 'string' || !env.allowedRedirects.includes(redirectUri)) return { status: 400, body: { error: 'Unknown redirect.' } };

  const tokenRes = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: env.clientKey,
      client_secret: env.clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });
  const token = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
  if (!tokenRes.ok || !token.access_token) return { status: 502, body: { error: 'TikTok did not accept the sign-in.' } };

  const userRes = await fetchImpl(USER_URL, { headers: { authorization: `Bearer ${token.access_token}` } });
  const user = (await userRes.json().catch(() => ({}))) as { data?: { user?: { display_name?: string; avatar_url?: string } } };
  const profile = user.data?.user;
  if (!userRes.ok || !profile?.display_name) return { status: 502, body: { error: 'Could not read your TikTok profile.' } };

  return {
    status: 200,
    body: {
      displayName: profile.display_name,
      ...(profile.avatar_url?.startsWith('https://') ? { avatarUrl: profile.avatar_url } : {}),
    },
  };
}
