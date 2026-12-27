import type { Save } from './types.ts';
// The browser keeps its own copy of each account's save, so nothing is lost if a write fails. Beside the save,
// under `sync`, it records which server revision the copy was built on. A copy that gives way to the server's
// while it still has unsent changes is set aside under its own key, to restore or export from the Hero screen.
import { parseSave } from './save.ts';

export const cacheKey = (id: string) => `js-ascension-v2:${id}`;

export type Sync = {
  // The server revision this copy was built on.
  base: number;
  // The revision at which the copy was last taken from the server: a tab built on an older one gives way.
  from: number;
  // Names this browser's writes until one is answered.
  id: string;
  // `savedAt` of the last save known to be in the database; anything else is still to be sent.
  synced: number;
};
export type Replica = Sync & { save: Save };
// `own` is false when the save was last written by code that does not keep `sync` up to date: a tab from
// before revisions, which either writes none or carries along one it read earlier.
export type Cached = { save: Save; sync: Sync | null; own: boolean };

// Throws like `parseSave`. A copy from before revisions were recorded has no `sync`.
export function parseCache(text: string): Cached {
  const { sync, ...save } = parseSave(text) as Save & { sync?: Partial<Sync> & { at?: number } };
  if (!sync || !Number.isSafeInteger(sync.base) || !Number.isSafeInteger(sync.from) || !Number.isSafeInteger(sync.synced) || typeof sync.id !== 'string') {
    return { save, sync: null, own: false };
  }
  const { base, from, id, synced, at } = sync as Sync & { at?: number };
  return { save, sync: { base, from, id, synced }, own: at === save.savedAt };
}

// An unreadable entry is moved aside, never overwritten.
export function readSave(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, key: string): Cached | null {
  const text = storage.getItem(key);
  if (!text) return null;
  try {
    return parseCache(text);
  } catch {
    storage.setItem(`${key}-broken-${Date.now()}`, text);
    storage.removeItem(key);
    return null;
  }
}

export function writeSave(storage: Pick<Storage, 'setItem'>, key: string, { save, base, from, id, synced }: Replica) {
  storage.setItem(key, JSON.stringify({ ...save, sync: { base, from, id, synced, at: save.savedAt } }));
}

// How many set-aside copies a browser holds for one account.
export const KEPT = 3;
type Shelf = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
export type Copy = { at: number; save: Save };

// Newest first.
export function keptCopies(storage: Shelf, key: string): Copy[] {
  const prefix = `${key}-kept-`;
  const found: Copy[] = [];
  for (let i = 0; i < storage.length; i++) {
    const name = storage.key(i);
    if (!name?.startsWith(prefix)) continue;
    try {
      found.push({ at: Number(name.slice(prefix.length)), save: parseCache(storage.getItem(name)!).save });
    } catch {
      // Unreadable: left where it is.
    }
  }
  return found.sort((a, b) => b.at - a.at);
}

// Whether `a` holds everything `b` has earned, so that having `a` in its place loses none of it.
export function covers(a: Save, b: Save) {
  const has = (x: object, y: object) => Object.keys(y).every((k) => Object.hasOwn(x, k));
  return (
    a.xp >= b.xp && a.rebirths >= b.rebirths && a.interviews.length >= b.interviews.length &&
    has(a.forge, b.forge) && has(a.bosses, b.bosses) && has(a.trophies, b.trophies) &&
    Object.entries(b.qstats).every(([id, q]) => (a.qstats[id]?.seen ?? 0) >= (q?.seen ?? 0))
  );
}

// Sets a save aside and says whether it is held. The last few are, and one that contains an older one takes its
// place. `instead` is a copy that is about to become the current save: it makes way before any other.
export function keepCopy(storage: Shelf, key: string, save: Save, now = Date.now(), instead?: number): boolean {
  const earned = [save.qstats, save.forge, save.bosses, save.trophies].some((o) => Object.keys(o).length);
  if (!earned && !save.xp && !save.rebirths && !save.interviews.length) return false;
  let held = keptCopies(storage, key);
  const name = (at: number) => `${key}-kept-${at}`;
  const dropped: [string, string][] = [];
  const drop = (copy: Copy) => {
    dropped.push([name(copy.at), storage.getItem(name(copy.at))!]);
    storage.removeItem(name(copy.at));
    held = held.filter((c) => c !== copy);
  };
  const at = Math.max(now, (held[0]?.at ?? 0) + 1);
  for (;;) {
    try {
      storage.setItem(name(at), JSON.stringify(save));
      break;
    } catch {
      // The browser is full: another copy makes room.
      const spare = held.find((c) => c.at === instead) ?? held.at(-1);
      if (!spare) {
        // It does not fit even alone, so what was given up for it goes back.
        for (const [k, text] of dropped) {
          try {
            storage.setItem(k, text);
          } catch {
            // Something else took the room meanwhile: the others still go back.
          }
        }
        return false;
      }
      drop(spare);
    }
  }
  held.filter((c) => c.at === instead || covers(save, c.save)).forEach(drop);
  held.slice(KEPT - 1).forEach(drop);
  return true;
}
