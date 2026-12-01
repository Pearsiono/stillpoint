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
    date: '2026-11-29',
    kind: 'announcement',
    title: 'Welcome to STILLPOINT 1.0',
    summary:
      'STILLPOINT is live on iPhone — a free, offline-ready one-thumb bullet-hell roguelike with zero forced ads.',
    bullets: [
      'Lift your thumb to trigger Stillpoint slow-motion, graze enemy fire to recharge Focus, and watch your gauge so you do not trigger Reactor Stall.',
      'Combine any of 12 Ships, 16 Weapons (with Lv5 Evolutions), 9 Cores, and Pick-10 Loadout modules freely in the Hangar.',
      'Battle across 4 Sectors, stack Modifiers for bonus Shards, and customize your fleet with rolled Coatings, Trails, and Auras in the Armory.',
      'Compete on Game Center leaderboards, sync progress privately via iCloud, and check Dispatch anytime for live patch notes.'
    ]
  },
  {
    id: 'patch_1_0_0',
    date: '2026-11-23',
    kind: 'patch',
    version: '1.0.0',
    title: 'v1.0.0 Launch Release',
    summary:
      'Full 1.0 release featuring tightened Stillpoint Focus economy with Reactor Stall risk, painted gritty industrial combat hardware and explosions, Direct Drag controls, and per-sector synth soundtracks.',
    bullets: [
      'Free Hangar Buildcraft: pick any Ship, Starting Weapon (all 16 weapons), and Core independently in the Hangar.',
      'Stillpoint & Reactor Stall: slower Focus recharge rewards smart slow-mo budgeting and aggressive bullet grazing, while draining Focus to 0% triggers a 2.4s Reactor Stall lockout.',
      'Expanded Pick-10 Loadout with Emergency Vent, Thermal Siphon, and four 1-point modules (Cold-Start Chamber, Salvage Coil, Field Welder, Spare Requisition).',
      'Full Combat Visual Overhaul: painted industrial sprites for every deployed turret, drone, sawblade, flail, mine, missile, mortar, kunai, scythe, and pickup, plus gritty tracer ordnance, multi-layered lasers, and 4-frame volumetric explosions.',
      'Added Direct 1:1 Drag alongside Floating Stick, Pause Build Inspector with Evolution hints, and Run-End Damage Breakdown bars.',
      'Composed 4 distinct synth soundtracks for Ash Flats, Sunken Metro, Slag Foundry, and The Monolith.',
      'Added optional Armory Scanner Boost (+50% crate odds for 3 runs, max 2/day), iCloud save sync, and Game Center leaderboards.'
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
