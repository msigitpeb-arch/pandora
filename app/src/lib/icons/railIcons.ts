import type { PageId } from '$lib/stores/coreLogic';

export type RailId = Exclude<PageId, 'worker' | 'shell' | 'pending'>;

export interface IconDef {
  paths: string[];
  circle?: { cx: number; cy: number; r: number };
}

export const RAIL_ICONS: Record<RailId, IconDef> = {
  home: {
    paths: ['M3 11l9-8 9 8v10H3z', 'M9 21v-6h6v6']
  },
  chat: {
    paths: ['M4 5h16v11H9l-5 4z']
  },
  flow: {
    paths: ['M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z']
  },
  notif: {
    paths: ['M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z', 'M10 21h4']
  },
  skills: {
    paths: ['M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z', 'M5 18a2 2 0 0 1 2-2h12']
  },
  agents: {
    paths: ['M5 8h14v11H5z', 'M12 4v4M9 13h.01M15 13h.01M9 16h6']
  },
  settings: {
    circle: { cx: 12, cy: 12, r: 3 },
    paths: ['M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1']
  }
};
