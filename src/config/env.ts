import { DEFAULT_GEMINI_MODEL } from './wrapped';

export interface AppConfig {
  gemini: { apiKey: string; model: string } | null;
  tiktok: { clientKey: string; redirectUri: string } | null;
  lookupVideos: boolean;
  warnings: string[];
}

export type EnvSource = Record<string, string | boolean | undefined>;

const clean = (v: EnvSource[string]) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

export function readConfig(env: EnvSource): AppConfig {
  const warnings: string[] = [];

  const apiKey = clean(env.VITE_GEMINI_API_KEY);
  const model = clean(env.VITE_GEMINI_MODEL) ?? DEFAULT_GEMINI_MODEL;
  if (!apiKey) warnings.push('VITE_GEMINI_API_KEY is not set, so slides use plain fallback text and the AI slides are skipped.');

  const clientKey = clean(env.VITE_TIKTOK_CLIENT_KEY);
  const redirectUri = clean(env.VITE_TIKTOK_REDIRECT_URI);
  if (clientKey && !redirectUri) warnings.push('VITE_TIKTOK_CLIENT_KEY is set without VITE_TIKTOK_REDIRECT_URI, so TikTok login stays off.');
  if (redirectUri && !/^https?:\/\//.test(redirectUri)) warnings.push('VITE_TIKTOK_REDIRECT_URI must be a full http(s) URL.');

  return {
    gemini: apiKey ? { apiKey, model } : null,
    tiktok: clientKey && redirectUri && /^https?:\/\//.test(redirectUri) ? { clientKey, redirectUri } : null,
    lookupVideos: clean(env.VITE_LOOKUP_VIDEOS) === 'true',
    warnings,
  };
}

let cached: AppConfig | undefined;

export function appConfig(): AppConfig {
  cached ??= readConfig(import.meta.env as EnvSource);
  return cached;
}
