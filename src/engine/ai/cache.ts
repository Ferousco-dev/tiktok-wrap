import type { GenerateRequest, LlmClient } from './gemini';

export interface CacheStore {
  get(key: string): Promise<string | undefined> | string | undefined;
  set(key: string, value: string): Promise<void> | void;
}

export interface CallCounter {
  network: number;
  cached: number;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function withCache(client: LlmClient, store: CacheStore, namespace: string, counter?: CallCounter): LlmClient {
  return {
    async generateJson<T>(req: GenerateRequest): Promise<T> {
      const key = `scrollback:${await sha256(JSON.stringify([namespace, req.system, req.prompt, req.schema, req.temperature]))}`;
      const hit = await store.get(key);
      if (hit !== undefined) {
        if (counter) counter.cached++;
        return JSON.parse(hit) as T;
      }
      const value = await client.generateJson<T>(req);
      if (counter) counter.network++;
      await store.set(key, JSON.stringify(value));
      return value;
    },
  };
}

export function memoryStore(): CacheStore & { size(): number } {
  const map = new Map<string, string>();
  return { get: (k) => map.get(k), set: (k, v) => void map.set(k, v), size: () => map.size };
}

export function localStorageStore(storage: Storage = globalThis.localStorage): CacheStore {
  return {
    get: (k) => storage.getItem(k) ?? undefined,
    set: (k, v) => {
      try {
        storage.setItem(k, v);
      } catch {}
    },
  };
}

export function clearLocalCache(storage: Storage = globalThis.localStorage): void {
  for (const key of Object.keys(storage)) if (key.startsWith('scrollback:')) storage.removeItem(key);
}
