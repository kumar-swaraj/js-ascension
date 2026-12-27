import type { Save, Trophy } from './types.ts';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { awardTrophies, trophyList } from './engine.ts';
import { me, putSave } from './api.ts';
import { cacheKey, keepCopy, keptCopies, parseCache, writeSave, type Replica } from './cache.ts';
import { createSync } from './sync.ts';
import { FORGE, REGIONS } from './data.ts';
import { play } from './sound.ts';

export const TROPHIES = trophyList(REGIONS, FORGE.length);

export type GameStore = ReturnType<typeof useGameStore>;
export const Game = createContext<GameStore | null>(null);
// Every caller is rendered inside <Game.Provider>.
export const useGame = () => useContext(Game)!;

// Every change is cached in the browser at once and written to the database shortly after.
// `arrived`: signing in set this browser's copy aside in favour of the account's.
export function useGameStore(userId: string, initial: Replica, arrived = false) {
  const [state, setState] = useState(initial.save);
  const [toasts, setToasts] = useState<Trophy[]>([]);
  const [unsynced, setUnsynced] = useState<boolean | number>(false);
  // How often newer progress from elsewhere has replaced what was here, and how many of those the notice has
  // been and gone for.
  const [replaced, setReplaced] = useState(arrived ? 1 : 0);
  const [noticed, setNoticed] = useState(0);
  // What the latest of them was: whether a copy was set aside, and whether an old tab caused it.
  const [news, setNews] = useState({ kept: arrived, oldTab: false, arrival: arrived });
  // Those copies, newest first.
  const [kept, setKept] = useState(() => keptCopies(localStorage, cacheKey(userId)));
  const keep = useCallback((save: Save, instead?: number) => {
    const held = keepCopy(localStorage, cacheKey(userId), save, Date.now(), instead);
    setKept(keptCopies(localStorage, cacheKey(userId)));
    return held;
  }, [userId]);
  const [sync] = useState(() =>
    createSync(initial, {
      send: (save, base, id, options) => putSave(userId, save, base, id, options),
      persist: (replica) => writeSave(localStorage, cacheKey(userId), replica),
      show: setState,
      keep,
      replaced: (kept, oldTab = false) => {
        setNews({ kept, oldTab, arrival: false });
        setReplaced((n) => n + 1);
      },
      failed: setUnsynced,
      newId: () => crypto.randomUUID(),
    }),
  );

  const update = useCallback((fn: (s: Save) => Save) => {
    const last = sync.current().save;
    const { state: changed, earned } = awardTrophies(fn(last), TROPHIES);
    // Always later than the last one, even if the clock moved back.
    const next = { ...changed, savedAt: Math.max(Date.now(), last.savedAt + 1) };
    sync.edit(next);
    if (earned.length) {
      if (next.sound) play('trophy');
      // Earned again after the server's copy took over, one may still be on screen.
      setToasts((t) => [...t.filter((shown) => !earned.includes(shown)), ...earned]);
      setTimeout(() => setToasts((t) => t.filter((shown) => !earned.includes(shown))), 4000);
    }
  }, [sync]);

  const push = sync.push;

  // Another tab of this account saved something newer: carry on from that.
  useEffect(() => {
    const adopt = (e: StorageEvent) => {
      if (e.key !== cacheKey(userId) || !e.newValue) return;
      let other;
      try {
        other = parseCache(e.newValue);
      } catch {
        return; // not a save
      }
      sync.heard(other);
    };
    window.addEventListener('storage', adopt);
    return () => window.removeEventListener('storage', adopt);
  }, [userId, sync]);

  // Coming back to a tab: send what is waiting and take what was played elsewhere, before the next answer
  // is built on an old copy.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      push().then(me).then(({ user, save, revision }) => {
        if (user.id === userId) sync.receive({ save, revision });
      }, () => {});
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', back);
    };
  }, [userId, sync, push]);

  // Also run once on arrival, so the copy in the browser is written and anything unsent goes out.
  useEffect(() => {
    sync.persist();
    const t = setTimeout(push, 400);
    return () => clearTimeout(t);
  }, [state, sync, push]);

  // Send what is still waiting when the tab closes.
  useEffect(() => {
    const flush = () => push({ keepalive: true });
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [push]);

  const sfx = useCallback((name: string) => { if (sync.current().save.sound) play(name); }, [sync]);

  return { state, update, toasts, sfx, userId, unsynced, replaced, notice: replaced > noticed, dismiss: setNoticed, news, kept, keep, commit: sync.commit, flush: push };
}
