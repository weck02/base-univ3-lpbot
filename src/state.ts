import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { State } from './types';

const DIR = 'data';
const FILE = `${DIR}/state.json`;

export function loadState(): State {
  if (!existsSync(FILE)) return { positions: [], closed: [] };
  return JSON.parse(readFileSync(FILE, 'utf8')) as State;
}

export function saveState(s: State) {
  if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true });
  writeFileSync(FILE, JSON.stringify(s, null, 2));
}
