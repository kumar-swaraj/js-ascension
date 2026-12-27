import data from '../data/personas.json' with { type: 'json' };
import type { Persona, Save } from './types.ts';

export const PERSONAS = data as Persona[];
export const personaFor = (username?: string) => PERSONAS.find((p) => p.username === username?.toLowerCase());

// The persona being played: the one picked, else the one the account is named after.
// A save can be imported from a file, so the stored value may be anything.
export const personaOf = (avatar: Save['avatar'], username: string) =>
  (typeof avatar.persona === 'string' ? personaFor(avatar.persona) : undefined) ?? personaFor(username);

// A hero not named yet, or still called by a default (the account's or a persona's name), takes the new one's name.
export function withPersona(avatar: Save['avatar'], username: string, next: Persona): Save['avatar'] {
  const renamed = !avatar.name || avatar.name === username || PERSONAS.some((p) => p.name === avatar.name);
  return { ...avatar, persona: next.username, name: renamed ? next.name : avatar.name };
}
