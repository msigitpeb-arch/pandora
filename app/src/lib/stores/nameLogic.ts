import type { AgentInfo } from './coreLogic';

export const ADJECTIVES = [
  'amber',
  'brisk',
  'calm',
  'crisp',
  'daring',
  'eager',
  'fair',
  'gentle',
  'golden',
  'grand',
  'happy',
  'hardy',
  'keen',
  'kind',
  'lively',
  'lucky',
  'mellow',
  'merry',
  'mild',
  'neat',
  'noble',
  'perky',
  'plain',
  'proud',
  'quick',
  'quiet',
  'rapid',
  'ready',
  'sharp',
  'shiny',
  'silent',
  'sleek',
  'smart',
  'smooth',
  'solid',
  'steady',
  'stout',
  'sunny',
  'swift',
  'warm'
] as const;

export const ANIMALS = [
  'albatross',
  'badger',
  'beaver',
  'bison',
  'bobcat',
  'condor',
  'cougar',
  'crane',
  'crow',
  'dolphin',
  'eagle',
  'elk',
  'falcon',
  'ferret',
  'finch',
  'fox',
  'gazelle',
  'gecko',
  'gopher',
  'hawk',
  'heron',
  'ibis',
  'jackal',
  'jaguar',
  'jay',
  'kestrel',
  'koala',
  'lemur',
  'lynx',
  'marten',
  'mink',
  'moose',
  'newt',
  'ocelot',
  'osprey',
  'otter',
  'owl',
  'panda',
  'pelican',
  'puma'
] as const;

function nextUint32(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

export function generateWorkspaceName(seed?: number): string {
  const s1 = seed !== undefined ? nextUint32(seed) : Math.floor(Math.random() * 0x100000000);
  const s2 = nextUint32(s1);
  const adj = ADJECTIVES[s1 % ADJECTIVES.length];
  const animal = ANIMALS[s2 % ANIMALS.length];
  return `${adj} ${animal}`;
}

export function canUseChat(agent: AgentInfo | undefined): { allowed: boolean; reason?: string } {
  if (!agent?.chat) {
    return { allowed: false, reason: 'Agent ini hanya mendukung mode terminal.' };
  }
  if (agent.chat.ack_required && !agent.chat.ack) {
    return { allowed: false, reason: 'Aktifkan chat Claude di halaman Agent' };
  }
  return { allowed: true };
}

export function resolveDefaultOpenIn(
  agent: AgentInfo | undefined,
  savedSetting: string | null | undefined
): 'chat' | 'terminal' {
  if (savedSetting === 'chat' && canUseChat(agent).allowed) {
    return 'chat';
  }
  return 'terminal';
}
