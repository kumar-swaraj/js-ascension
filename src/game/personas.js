import PERSONAS from '../data/personas.json';

export { PERSONAS };
export const personaFor = (username) => PERSONAS.find((p) => p.username === username?.toLowerCase());
