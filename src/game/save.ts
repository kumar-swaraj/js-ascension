import type { Save } from './types.ts';
import { HEROES, initialState } from './engine.ts';

// Throws on anything that is not a usable save; fills in fields an older or partial one lacks.
export const parseSave = (text: string): Save => {
  const data = JSON.parse(text);
  if (!data || data.v !== 1 || typeof data.xp !== 'number') throw new Error('Not a JS Ascension save file');
  const base = initialState();
  for (const [key, value] of Object.entries(base)) {
    if (!(key in data) || value === null) continue;
    const shape = (x: unknown) => (Array.isArray(x) ? 'array' : x === null ? 'null' : typeof x);
    if (shape(data[key]) !== shape(value)) throw new Error(`Save file has a damaged "${key}" field`);
  }
  const save = { ...base, ...data };
  save.avatar = { ...base.avatar, ...save.avatar };
  if (!Object.hasOwn(HEROES, save.avatar.cls)) save.avatar.cls = base.avatar.cls;
  if (typeof save.avatar.name !== 'string') save.avatar.name = base.avatar.name;
  if (typeof save.avatar.persona !== 'string') delete save.avatar.persona;
  save.volume = Math.min(1, Math.max(0, save.volume));
  return save;
};
