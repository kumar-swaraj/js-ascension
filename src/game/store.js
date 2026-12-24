import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { awardTrophies, initialState, trophyList } from './engine.js';
import { parseSave } from './save.js';
import { FORGE, REGIONS } from './data.js';
import { play } from './sound.js';

const KEY = 'js-ascension-v1';
export const TROPHIES = trophyList(REGIONS, FORGE.length);

function load() {
  const text = localStorage.getItem(KEY);
  if (!text) return initialState();
  try {
    return parseSave(text);
  } catch {
    // Keep the unreadable save so it can be recovered by hand.
    localStorage.setItem(`${KEY}-broken-${Date.now()}`, text);
    return initialState();
  }
}

export const Game = createContext(null);
export const useGame = () => useContext(Game);

export function useGameStore() {
  const [state, setState] = useState(load);
  const [toasts, setToasts] = useState([]);
  const ref = useRef(state);

  const update = useCallback((fn) => {
    const { state: next, earned } = awardTrophies(fn(ref.current), TROPHIES);
    ref.current = next;
    setState(next);
    if (earned.length) {
      if (next.sound) play('trophy');
      setToasts((t) => [...t, ...earned]);
      setTimeout(() => setToasts((t) => t.slice(earned.length)), 4000);
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);

  const sfx = useCallback((name) => ref.current.sound && play(name), []);

  return { state, update, toasts, sfx };
}
