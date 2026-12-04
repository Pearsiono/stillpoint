import { MetaSave } from '../types';

export interface NewsEntry {
  id: string;
  date: string;
  kind: 'announcement' | 'patch';
  version?: string;
  title: string;
  summary: string;
  bullets: string[];
}

const LIVE_NEWS_URL = 'https://pearsiono.github.io/stillpoint/news.json';

export const BUNDLED_NEWS: NewsEntry[] = [
  {
    id: 'welcome_1_0_0',
    date: '2026-12-04',
    kind: 'announcement',
    title: 'Welcome to STILLPOINT 1.0',
    summary:
      'STILLPOINT is live on iPhone — a free, offline-ready one-thumb bullet-hell roguelike with zero forced ads and zero in-app purchases.',
    bullets: [
      'Hold and drag to weave, graze enemy fire to recharge Focus, and lift your thumb to enter Stillpoint slow-motion without triggering Reactor Stall.',
      'Build freely in the Hangar with 12 Ships, 16 evolving dual-state Weapons, 9 Cores, and 24 Pick-10 Loadout modules.',
      'Intercept mid-run Supply Drop Pods to mount up to 2 Ship Equipment (AUX) utility systems — including twin-mounting the same system twice.',
      'Fight across 5 Sectors with unique movement-driven arena mechanics and original synth soundtracks, then chase rare 1-in-N Coatings, Trails, and Auras in the Armory.'
    ]
  },
  {
    id: 'patch_1_0_0',
    date: '2026-12-04',
    kind: 'patch',
    version: '1.0.0',
    title: 'v1.0.0 Launch Release',
    summary:
      'Full 1.0 launch featuring 5 unique wasteland sectors, twin-mountable Ship Equipment drop pods, painted industrial combat art, and exact 1-in-N Armory drop odds.',
    bullets: [
      '5 Sectors with Distinct Mechanics & Soundtracks: Iron Runway (open tarmac), Ash Flats (Dust Squalls), Sunken Metro (destructible Subway Pillars & Third-Rail surges), Slag Foundry (cycling Smelter Grates), and The Monolith (Gravity & Chrono Rifts).',
      'Ship Equipment (AUX) & Drop Pods: mount and upgrade CIWS Phalanx, Target Painter (focus-fire laser lock), ECM Jammer, Aegis Buckler, Holo-Decoy, or Welder Drone — or double down with Twin AUX hardpoints.',
      'Free Hangar Buildcraft: pair any of 12 Ships, 16 Weapons (with Lv5 Catalyst Evolutions), 9 Cores, and 24 Pick-10 Loadout modules across 3 presets.',
      'Armory Rarity & Odds: every Coating, Trail, and Aura shows its true 1-in-N rarity across wear floats, rare pattern seeds, and Striker rolls, alongside Salvage & Classified Keys and 5-to-1 Trade-Ups.',
      'Controls & Quality of Life: Direct 1:1 Drag and Floating Stick support, Pause Build Inspector with Evolution hints, Run-End Damage Breakdown, iCloud save sync, Game Center leaderboards, and optional Armory Scanner Boost.'
    ]
  }
];

let cachedEntries: NewsEntry[] = [...BUNDLED_NEWS];
let fetchStarted = false;

function isValidEntry(raw: unknown): raw is NewsEntry {
  if (!raw || typeof raw !== 'object') return false;
  const e = raw as Partial<NewsEntry>;
  return (
    typeof e.id === 'string' &&
    e.id.length > 0 &&
    typeof e.date === 'string' &&
    (e.version === undefined || typeof e.version === 'string') &&
    (e.kind === 'announcement' || e.kind === 'patch') &&
    typeof e.title === 'string' &&
    typeof e.summary === 'string' &&
    Array.isArray(e.bullets) &&
    e.bullets.every((b) => typeof b === 'string')
  );
}

export function getNewsEntries(): NewsEntry[] {
  return cachedEntries;
}

export function getLatestNewsId(): string {
  return cachedEntries[0]?.id ?? '';
}

export function hasUnreadNews(save: MetaSave): boolean {
  const latest = getLatestNewsId();
  return Boolean(latest && save.lastSeenNewsId !== latest);
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fetchLiveNews(onUpdated?: () => void): void {
  if (fetchStarted || typeof fetch !== 'function') return;
  fetchStarted = true;

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = window.setTimeout(() => ctrl?.abort(), 4500);

  fetch(`${LIVE_NEWS_URL}?t=${Math.floor(Date.now() / 600000)}`, {
    signal: ctrl?.signal,
    cache: 'no-store'
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data: unknown) => {
      const list = Array.isArray(data)
        ? data
        : data && typeof data === 'object' && Array.isArray((data as { entries?: unknown }).entries)
          ? (data as { entries: unknown[] }).entries
          : null;
      if (!list) return;
      const valid = list.filter(isValidEntry);
      if (valid.length === 0) return;

      const byId = new Map<string, NewsEntry>();
      for (const item of valid) byId.set(item.id, item);
      for (const fallback of BUNDLED_NEWS) {
        if (!byId.has(fallback.id)) byId.set(fallback.id, fallback);
      }
      cachedEntries = Array.from(byId.values());
      onUpdated?.();
    })
    .catch(() => {
      // Offline or GitHub Pages not yet enabled: silently use bundled notes
    })
    .finally(() => {
      window.clearTimeout(timer);
    });
}
