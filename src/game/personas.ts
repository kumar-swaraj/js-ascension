import data from '../data/personas.json';
import type { Persona } from './types.ts';

export const PERSONAS = data as Persona[];
export const personaFor = (username?: string) => PERSONAS.find((p) => p.username === username?.toLowerCase());
