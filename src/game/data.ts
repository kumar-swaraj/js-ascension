/// <reference types="next/types/global" />
import type { Challenge, CodexType, Question, Region } from './types.ts';
import regions from '../data/topics.json';

const load = <T,>(modules: Record<string, { default: T }>): T[] => Object.values(modules).map((m) => m.default);

export const REGIONS: Region[] = regions;
export const QUESTIONS = load(import.meta.glob<{ default: Question[] }>('../data/questions/*.json', { eager: true })).flat();
export const CODEX = load(import.meta.glob<{ default: CodexType }>('../data/codex/*.json', { eager: true }));
export const FORGE = load(import.meta.glob<{ default: Challenge[] }>('../data/forge/*.json', { eager: true })).flat().sort((a, b) => a.difficulty - b.difficulty);

export const TOPIC_NAMES = Object.fromEntries(REGIONS.flatMap((r) => r.topics.map((t) => [t.id, t.name])));
export const BY_TOPIC = Object.fromEntries(Object.keys(TOPIC_NAMES).map((id) => [id, QUESTIONS.filter((q) => q.topic === id)]));
// What a rank is counted over.
export const COUNTED = { questions: QUESTIONS.map((q) => q.id), regions: REGIONS.map((r) => r.id) };
