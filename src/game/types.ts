// The shapes of the data files in src/data and of a save.
export type Topic = { id: string; name: string };
export type Region = { id: string; name: string; tagline: string; boss: string; topics: Topic[] };
export type Question = {
  id: string;
  topic: string;
  difficulty: number;
  question: string;
  code?: string;
  check?: string;
  options: string[];
  answer: number;
  why: string[];
  explanation: string;
};
export type Method = {
  name: string;
  signature: string;
  category?: string;
  summary: string;
  returns: string;
  mutates: boolean;
  gotcha: string;
  example: string;
};
export type CodexType = { id: string; name: string; methods: Method[] };
export type Challenge = {
  id: string;
  title: string;
  difficulty: number;
  prompt: string;
  starter: string;
  solution: string;
  tests: string;
  hints?: string[];
  explanation?: string;
};
export type Persona = {
  username: string;
  name: string;
  game: string;
  gender: string;
  home: string;
  excels: string;
  character: string;
  story: string;
  hero: HeroClass;
  armory: { icon: string; name: string }[];
};

export type HeroClass = 'knight' | 'mage' | 'rogue' | 'paladin';
export type Power = 'fifty' | 'insight' | 'shield';
export type QStat = { seen: number; wrong: number; box: number; last?: number };
export type Interview = { date: string; score: number; total: number };
export type Save = {
  v: number;
  xp: number;
  bestCombo: number;
  days: { last: string | null; streak: number };
  daily: { date: string | null; count: number; claimed: boolean };
  qstats: Record<string, QStat>;
  threat: Record<string, number>;
  slain: number;
  powers: Record<Power, number>;
  trophies: Record<string, string>;
  bosses: Record<string, boolean>;
  forge: Record<string, boolean>;
  peeked: Record<string, boolean>;
  interviews: Interview[];
  sound: boolean;
  music: boolean;
  volume: number;
  avatar: { cls: HeroClass; name: string; chosen: boolean; persona?: string };
  rebirths: number;
  savedAt: number;
};
export type Trophy = { id: string; name: string; desc: string; tier: string; test: (s: Save) => boolean };
export type User = { id: string; username: string; owner: boolean };
export type Invite = { id: string; createdAt: number; expiresAt: number };

export type QuestKind = 'topic' | 'nemesis' | 'boss' | 'drill';
export type QuestParams = { kind: QuestKind; topic?: string; region?: string; questions?: Question[]; title?: string };
export type Screen = 'home' | 'quest' | 'interview' | 'codex' | 'forge' | 'hero';
export type Go = (screen: Screen, params?: QuestParams) => void;
