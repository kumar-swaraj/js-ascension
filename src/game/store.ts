import type { Save, Trophy } from './types.ts';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { awardTrophies, trophyList } from './engine.ts';
import { putSave } from './api.ts';
import { cacheKey } from './cache.ts';
import { parseSave } from './save.ts';
import { FORGE, REGIONS } from './data.ts';
import { play } from './sound.ts';

export const TROPHIES = trophyList(REGIONS, FORGE.length);

export type GameStore = ReturnType<typeof useGameStore>;
export const Game = createContext<GameStore | null>(null);
// Every caller is rendered inside <Game.Provider>.
export const useGame = () => useContext(Game)!;

// Every change is cached in the browser at once and written to the database shortly after.
export function useGameStore(userId: string, initial: Save) {
  const [state, setState] = useState(initial);
  const [toasts, setToasts] = useState<Trophy[]>([]);
  const [unsynced, setUnsynced] = useState<boolean | number>(false);
  const ref = useRef(state);
  const sent = useRef<{ save: Save; done?: Promise<void> } | null>(null);

  const update = useCallback((fn: (s: Save) => Save) => {
    const { state: changed, earned } = awardTrophies(fn(ref.current), TROPHIES);
    // Always later than the last one, even if the clock moved back.
    const next = { ...changed, savedAt: Math.max(Date.now(), ref.current.savedAt + 1) };
    ref.current = next;
    setState(next);
    if (earned.length) {
      if (next.sound) play('trophy');
      setToasts((t) => [...t, ...earned]);
      setTimeout(() => setToasts((t) => t.slice(earned.length)), 4000);
    }
  }, []);

  // Resolves once the newest save is in the database, or the write has failed.
  const push = useCallback((options?: RequestInit): Promise<void> => {
    const save = ref.current;
    if (!save.savedAt) return Promise.resolve();
    if (sent.current?.save === save) return sent.current.done!;
    const attempt: { save: Save; done?: Promise<void> } = { save };
    const failed = (status?: number) => {
      if (sent.current !== attempt) return; // a newer write has taken over
      sent.current = null;
      setUnsynced(status ?? true);
    };
    sent.current = attempt;
    attempt.done = putSave(userId, save, options).then(
      ({ stored }) => (stored ? setUnsynced(false) : failed()),
      (e) => failed(e.status),
    );
    return attempt.done;
  }, [userId]);

  // Another tab of this account saved something newer: carry on from that.
  useEffect(() => {
    const adopt = (e: StorageEvent) => {
      if (e.key !== cacheKey(userId) || !e.newValue) return;
      const other = parseSave(e.newValue);
      if (other.savedAt <= ref.current.savedAt) return;
      ref.current = other;
      sent.current = { save: other, done: Promise.resolve() };
      setState(other);
    };
    window.addEventListener('storage', adopt);
    return () => window.removeEventListener('storage', adopt);
  }, [userId]);

  useEffect(() => {
    localStorage.setItem(cacheKey(userId), JSON.stringify(state));
    const t = setTimeout(push, 400);
    return () => clearTimeout(t);
  }, [state, userId, push]);

  // Send what is still waiting when the tab closes.
  useEffect(() => {
    const flush = () => push({ keepalive: true });
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [push]);

  const sfx = useCallback((name: string) => { if (ref.current.sound) play(name); }, []);

  return { state, update, toasts, sfx, userId, unsynced, flush: push };
}
