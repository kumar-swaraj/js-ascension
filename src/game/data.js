import regions from '../data/topics.json';

const load = (modules) => Object.values(modules).map((m) => m.default);

export const REGIONS = regions;
export const QUESTIONS = load(import.meta.glob('../data/questions/*.json', { eager: true })).flat();
export const CODEX = load(import.meta.glob('../data/codex/*.json', { eager: true }));
export const FORGE = load(import.meta.glob('../data/forge/*.json', { eager: true })).flat().sort((a, b) => a.difficulty - b.difficulty);

export const TOPIC_NAMES = Object.fromEntries(REGIONS.flatMap((r) => r.topics.map((t) => [t.id, t.name])));
export const BY_TOPIC = Object.fromEntries(Object.keys(TOPIC_NAMES).map((id) => [id, QUESTIONS.filter((q) => q.topic === id)]));
