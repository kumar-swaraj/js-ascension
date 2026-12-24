// The browser keeps its own copy of each account's save, so nothing is lost if a write fails.
import { initialState } from './engine.js';
import { parseSave } from './save.js';

export const cacheKey = (id) => `js-ascension-v2:${id}`;

// An unreadable entry is moved aside, never overwritten.
export function readSave(storage, key) {
  const text = storage.getItem(key);
  if (!text) return null;
  try {
    return parseSave(text);
  } catch {
    storage.setItem(`${key}-broken-${Date.now()}`, text);
    storage.removeItem(key);
    return null;
  }
}

// Whichever copy was written last wins. A new account starts fresh, with its character's name and class.
export function newest(server, cached, hero = {}) {
  const stored = server && parseSave(JSON.stringify(server));
  if (stored && cached) return cached.savedAt > stored.savedAt ? cached : stored;
  if (stored || cached) return stored ?? cached;
  const fresh = initialState();
  return { ...fresh, avatar: { ...fresh.avatar, ...hero } };
}
