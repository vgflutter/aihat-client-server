const PROPOSAL_PAGE_CACHE_PREFIX = "unmatt:proposal-page:v4:";
const PROPOSAL_PAGE_CACHE_TTL_MS = 10 * 60 * 1000;

type CacheEntry<T> = {
  savedAt: number;
  payload: T;
};

const memoryCache = new Map<string, CacheEntry<unknown>>();

function isFresh(entry: CacheEntry<unknown> | null | undefined) {
  return (
    !!entry &&
    typeof entry.savedAt === "number" &&
    Date.now() - entry.savedAt <= PROPOSAL_PAGE_CACHE_TTL_MS
  );
}

function getSessionStorage() {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function buildProposalPageCacheKey(portfolioQuery: string) {
  return `${PROPOSAL_PAGE_CACHE_PREFIX}${portfolioQuery || "default"}`;
}

export function readProposalPageMemoryCache<T>(key: string): T | null {
  const entry = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (entry && isFresh(entry)) return entry.payload;
  if (entry) memoryCache.delete(key);
  return null;
}

export function readProposalPageCache<T>(key: string): T | null {
  const memoryEntry = readProposalPageMemoryCache<T>(key);
  if (memoryEntry) return memoryEntry;

  const storage = getSessionStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (!isFresh(parsed)) {
      storage.removeItem(key);
      return null;
    }

    memoryCache.set(key, parsed);
    return parsed.payload;
  } catch {
    storage.removeItem(key);
    return null;
  }
}

export function writeProposalPageCache<T>(key: string, payload: T) {
  const entry: CacheEntry<T> = { savedAt: Date.now(), payload };
  memoryCache.set(key, entry);

  const storage = getSessionStorage();
  if (!storage) return;

  try {
    storage.setItem(key, JSON.stringify(entry));
  } catch {
    // Memory cache is enough for the current navigation session.
  }
}

export function clearProposalPageCache(key?: string) {
  if (key) {
    memoryCache.delete(key);
  } else {
    for (const cacheKey of memoryCache.keys()) {
      if (cacheKey.startsWith(PROPOSAL_PAGE_CACHE_PREFIX)) {
        memoryCache.delete(cacheKey);
      }
    }
  }

  const storage = getSessionStorage();
  if (!storage) return;

  try {
    if (key) {
      storage.removeItem(key);
      return;
    }

    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const cacheKey = storage.key(index);
      if (cacheKey?.startsWith(PROPOSAL_PAGE_CACHE_PREFIX)) {
        storage.removeItem(cacheKey);
      }
    }
  } catch {
    // Best effort only.
  }
}
