import { bridge } from '../bridge';
import { CORE_ORDER, HEAT_ORDER } from './builds';
import {
  CLASSIFIED_KEY_COST,
  computeEffectSpecialTag,
  computeSpecialTag,
  createEffectItem,
  createStarterAuraItem,
  createStarterCoating,
  createStarterTrailItem,
  FINISHES,
  forgeTradeUpCoating,
  forgeTradeUpEffect,
  getCoatingScrapValue,
  getEffectScrapValue,
  isStarterEffect,
  PARRY_FX,
  SALVAGE_KEY_COST,
  TRAILS
} from './finishes';
import {
  canToggleModule,
  DEFAULT_PRESETS,
  LEGACY_MODULE_COSTS,
  MODULES,
  STARTER_UNLOCKED_MODULES
} from './loadout';
import { SECTOR_ORDER } from './sectors';
import { SKINS } from './skins';
import { WEAPON_ORDER } from './upgrades';
import { VESSEL_ORDER, VESSELS } from './vessels';
import {
  CoatingItem,
  CoreId,
  CrateDrop,
  CurrencyLedgerEntry,
  EffectItem,
  HeatId,
  LoadoutPresetIndex,
  MetaSave,
  MetaUpgradeDef,
  MilestoneDef,
  ModuleId,
  ParryFxId,
  RewardedAdOffer,
  SectorId,
  SkinId,
  TrailId,
  VesselId,
  WeaponId
} from '../types';

export const SAVE_STORAGE_KEY = 'stillpoint_save_v1';
const DEVICE_ID_STORAGE_KEY = 'stillpoint_device_id';
export const MAX_DELETED_UIDS = 4000;
const MAX_LEDGER_DEVICES = 128;
const ICLOUD_SOFT_BYTE_LIMIT = 900_000;
export const MAX_AD_BOOSTS_PER_DAY = 3;
export const AD_BOOST_RUN_COUNT = 3;
export const AD_BOOST_CRATE_MULT = 1.5;
export const MAX_AD_DOUBLES_PER_DAY = 3;
export const MAX_AD_DOUBLE_SHARDS = 400;
export const MIN_AD_DOUBLE_SHARDS = 50;
export const MAX_AD_FREE_KEYS_PER_DAY = 1;

let cachedDeviceId: string | null = null;

export function getLocalDeviceId(): string {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{3,32}$/.test(existing)) {
      cachedDeviceId = existing;
      return existing;
    }
  } catch {
    // Ignore storage access failures
  }
  const fresh = `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  cachedDeviceId = fresh;
  try {
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, fresh);
  } catch {
    // Ignore storage access failures
  }
  return fresh;
}

// Every save gets a random id when it is first created. A Reset or a backup Restore keeps the id of the save it
// replaces, so "higher resetEpoch wins outright" only ever applies between copies of the SAME save. Saves with
// different ids (another Apple ID's iCloud save, or two devices that played before their first sync) are always
// blended, so nobody's inventory can be replaced by a save that did not come from their own.
const SAVE_LINEAGE_PATTERN = /^[A-Za-z0-9_-]{3,40}$/;

function isValidSaveLineageId(id: unknown): id is string {
  return typeof id === 'string' && SAVE_LINEAGE_PATTERN.test(id);
}

function makeSaveLineageId(): string {
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * The merged save keeps the identity of whichever side has the higher resetEpoch (ties: the smaller id, which is
 * the older save because ids start with their creation time, so a fresh install adopts the existing id), and a
 * known id always beats a missing one. That is a fixed ordering, so every device settles on the same id no matter
 * which order the saves arrive in.
 */
function pickMergedLineageId(local: MetaSave, incoming: MetaSave): string | undefined {
  const a = local.saveLineageId;
  const b = incoming.saveLineageId;
  if (!a) return b;
  if (!b) return a;
  const ea = local.resetEpoch ?? 0;
  const eb = incoming.resetEpoch ?? 0;
  if (ea !== eb) return ea > eb ? a : b;
  return a < b ? a : b;
}

function makeEmptyLedgerEntry(): CurrencyLedgerEntry {
  return { se: 0, ss: 0, ke: 0, ks: 0, ce: 0, cs: 0, sce: 0, scs: 0, rce: 0, rcs: 0 };
}

function makeSeedLedger(
  s: Pick<MetaSave, 'shards' | 'keys' | 'classifiedKeys' | 'standardCrates' | 'relicCrates'>,
  bucket = 'base'
): Record<string, CurrencyLedgerEntry> {
  return {
    [bucket]: {
      se: Math.max(0, Math.floor(s.shards)),
      ss: 0,
      ke: Math.max(0, Math.floor(s.keys)),
      ks: 0,
      ce: Math.max(0, Math.floor(s.classifiedKeys)),
      cs: 0,
      sce: Math.max(0, Math.floor(s.standardCrates)),
      scs: 0,
      rce: Math.max(0, Math.floor(s.relicCrates)),
      rcs: 0
    }
  };
}

function sumCurrencyLedger(ledger: Record<string, CurrencyLedgerEntry>): {
  shards: number;
  keys: number;
  classifiedKeys: number;
  standardCrates: number;
  relicCrates: number;
} {
  let shards = 0;
  let keys = 0;
  let classifiedKeys = 0;
  let standardCrates = 0;
  let relicCrates = 0;
  for (const key of Object.keys(ledger)) {
    const e = ledger[key];
    if (!e) continue;
    shards += e.se - e.ss;
    keys += e.ke - e.ks;
    classifiedKeys += e.ce - e.cs;
    standardCrates += e.sce - e.scs;
    relicCrates += e.rce - e.rcs;
  }
  return { shards, keys, classifiedKeys, standardCrates, relicCrates };
}

/**
 * Reconciles any local currency changes on `save` into the per-device PN-Counter CRDT ledger
 * so multi-device iCloud merges add/subtract earned and spent currencies accurately.
 */
export function syncCurrencyLedger(save: MetaSave, deviceId = getLocalDeviceId()): void {
  if (!save.currencyLedger || Object.keys(save.currencyLedger).length === 0) {
    save.currencyLedger = makeSeedLedger(save, 'base');
    return;
  }
  const prev = sumCurrencyLedger(save.currencyLedger);
  const entry = save.currencyLedger[deviceId]
    ? { ...save.currencyLedger[deviceId] }
    : makeEmptyLedgerEntry();

  const applyDelta = (
    cur: number,
    prevVal: number,
    earnKey: 'se' | 'ke' | 'ce' | 'sce' | 'rce',
    spendKey: 'ss' | 'ks' | 'cs' | 'scs' | 'rcs'
  ): boolean => {
    const delta = Math.max(0, Math.floor(cur)) - Math.max(0, prevVal);
    if (delta > 0) {
      entry[earnKey] += delta;
      return true;
    }
    if (delta < 0) {
      entry[spendKey] += -delta;
      return true;
    }
    return false;
  };

  let changed = false;
  if (applyDelta(save.shards, prev.shards, 'se', 'ss')) changed = true;
  if (applyDelta(save.keys, prev.keys, 'ke', 'ks')) changed = true;
  if (applyDelta(save.classifiedKeys, prev.classifiedKeys, 'ce', 'cs')) changed = true;
  if (applyDelta(save.standardCrates, prev.standardCrates, 'sce', 'scs')) changed = true;
  if (applyDelta(save.relicCrates, prev.relicCrates, 'rce', 'rcs')) changed = true;

  if (changed) {
    save.currencyLedger[deviceId] = entry;
  }
}

export function getLocalDayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDayKeyUtcMs(key: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Self-heals an obviously future-dated adBoostDayKey (> 2 days ahead of local today) by clamping it
 * to `today` WITHOUT clearing today's used counters. That prevents clock-rollback farming today while
 * ensuring players whose clock was temporarily set ahead are not permanently locked out for years.
 */
function normalizeFutureAdBoostDay(save: MetaSave, today: string): void {
  if (save.adBoostDayKey <= today) return;
  const storedMs = parseDayKeyUtcMs(save.adBoostDayKey);
  const todayMs = parseDayKeyUtcMs(today);
  if (storedMs === null || todayMs === null) {
    save.adBoostDayKey = today;
    return;
  }
  const daysAhead = (storedMs - todayMs) / 86_400_000;
  if (daysAhead > 2) {
    save.adBoostDayKey = today;
  }
}

function rolloverAdDayIfNeeded(save: MetaSave, now = new Date()): void {
  const today = getLocalDayKey(now);
  normalizeFutureAdBoostDay(save, today);
  if (today > save.adBoostDayKey) {
    save.adBoostDayKey = today;
    save.adBoostsUsedToday = 0;
    save.adDoublesUsedToday = 0;
    save.adFreeKeysUsedToday = 0;
  }
}

export function getRemainingAdBoostsToday(save: MetaSave, now = new Date()): number {
  const today = getLocalDayKey(now);
  normalizeFutureAdBoostDay(save, today);
  // Forward-only rollover: moving the device clock backward cannot reset the daily boost limit
  const used = today > save.adBoostDayKey ? 0 : save.adBoostsUsedToday;
  return Math.max(0, MAX_AD_BOOSTS_PER_DAY - used);
}

export function getRemainingAdDoublesToday(save: MetaSave, now = new Date()): number {
  const today = getLocalDayKey(now);
  normalizeFutureAdBoostDay(save, today);
  const used = today > save.adBoostDayKey ? 0 : save.adDoublesUsedToday;
  return Math.max(0, MAX_AD_DOUBLES_PER_DAY - used);
}

export function getRemainingAdFreeKeysToday(save: MetaSave, now = new Date()): number {
  const today = getLocalDayKey(now);
  normalizeFutureAdBoostDay(save, today);
  const used = today > save.adBoostDayKey ? 0 : save.adFreeKeysUsedToday;
  return Math.max(0, MAX_AD_FREE_KEYS_PER_DAY - used);
}

export function getDoubleShardsReward(shardsEarned: number): number {
  if (!Number.isFinite(shardsEarned)) return 0;
  const whole = Math.floor(shardsEarned);
  if (whole < MIN_AD_DOUBLE_SHARDS) return 0;
  return Math.min(MAX_AD_DOUBLE_SHARDS, whole);
}

export function canOfferFreeSalvageKey(save: MetaSave, now = new Date()): boolean {
  return save.standardCrates > 0 && save.keys === 0 && getRemainingAdFreeKeysToday(save, now) > 0;
}

export function grantCrateBoost(save: MetaSave, now = new Date()): boolean {
  rolloverAdDayIfNeeded(save, now);
  if (save.adBoostsUsedToday >= MAX_AD_BOOSTS_PER_DAY) return false;
  save.adBoostsUsedToday += 1;
  save.crateBoostRunsLeft = Math.min(AD_BOOST_RUN_COUNT, save.crateBoostRunsLeft + AD_BOOST_RUN_COUNT);
  persistMetaSave(save);
  return true;
}

export function grantDoubleShardsReward(
  save: MetaSave,
  rawAmount: number,
  now = new Date(),
  deviceId?: string
): number {
  rolloverAdDayIfNeeded(save, now);
  if (save.adDoublesUsedToday >= MAX_AD_DOUBLES_PER_DAY) return 0;
  const granted = Number.isFinite(rawAmount)
    ? Math.min(MAX_AD_DOUBLE_SHARDS, Math.max(0, Math.floor(rawAmount)))
    : 0;
  if (granted <= 0) return 0;
  save.adDoublesUsedToday += 1;
  save.shards += granted;
  persistMetaSave(save, deviceId ? { deviceId } : undefined);
  return granted;
}

export function grantFreeSalvageKey(
  save: MetaSave,
  now = new Date(),
  deviceId?: string
): boolean {
  rolloverAdDayIfNeeded(save, now);
  if (save.adFreeKeysUsedToday >= MAX_AD_FREE_KEYS_PER_DAY) return false;
  save.adFreeKeysUsedToday += 1;
  save.keys += 1;
  persistMetaSave(save, deviceId ? { deviceId } : undefined);
  return true;
}

export function applyRewardedAdOffer(
  save: MetaSave,
  offer: RewardedAdOffer,
  doubledRunIds: Set<string>,
  now = new Date(),
  deviceId?: string
): { granted: boolean; amount?: number } {
  if (offer.kind === 'scanner_boost') {
    if (save.crateBoostRunsLeft > 0) return { granted: false };
    return { granted: grantCrateBoost(save, now) };
  }
  if (offer.kind === 'double_shards') {
    if (!offer.runId || doubledRunIds.has(offer.runId)) return { granted: false, amount: 0 };
    const amount = grantDoubleShardsReward(save, offer.amount, now, deviceId);
    if (amount <= 0) return { granted: false, amount: 0 };
    doubledRunIds.add(offer.runId);
    return { granted: true, amount };
  }
  return { granted: grantFreeSalvageKey(save, now, deviceId) };
}

export function consumeCrateBoostRun(save: MetaSave): void {
  if (save.crateBoostRunsLeft <= 0) return;
  save.crateBoostRunsLeft = Math.max(0, save.crateBoostRunsLeft - 1);
  persistMetaSave(save);
}

export const META_UPGRADES: MetaUpgradeDef[] = [
  { id: 'hull_integrity', name: 'Hull Frame', maxLevel: 5, baseCost: 35, costStep: 35, perLevelShort: '+14 max HP' },
  { id: 'kinetic_core', name: 'Kinetic Core', maxLevel: 5, baseCost: 40, costStep: 40, perLevelShort: '+10% focus charge' },
  { id: 'parry_resonance', name: 'Core Amplifier', maxLevel: 5, baseCost: 45, costStep: 45, perLevelShort: '+8% core area, +12% damage' },
  { id: 'time_lattice', name: 'Time Lattice', maxLevel: 5, baseCost: 45, costStep: 45, perLevelShort: '-7% slow-mo drain' },
  { id: 'crit_calibration', name: 'Crit Optics', maxLevel: 5, baseCost: 50, costStep: 45, perLevelShort: '+5% crit chance' },
  { id: 'magnet_field', name: 'Magnet Field', maxLevel: 5, baseCost: 30, costStep: 30, perLevelShort: '+20 pickup pull' },
  { id: 'shard_harvester', name: 'Shard Matrix', maxLevel: 5, baseCost: 55, costStep: 50, perLevelShort: '+12% shards earned' },
  { id: 'reroll_module', name: 'Draft Rerolls', maxLevel: 4, baseCost: 70, costStep: 70, perLevelShort: '+1 reroll per run' }
];

// Rare, skill-gated trials: ships and effects stay genuine crate chases
export const MILESTONES: MilestoneDef[] = [
  {
    id: 'first_blood',
    name: 'Initiate',
    goalText: '50 kills',
    rewardShards: 40,
    check: (s) => ({ current: s.totalKills, target: 50, done: s.totalKills >= 50 })
  },
  {
    id: 'slayer_500',
    name: 'Reaper',
    goalText: '500 kills',
    rewardShards: 120,
    check: (s) => ({ current: s.totalKills, target: 500, done: s.totalKills >= 500 })
  },
  {
    id: 'parry_25',
    name: 'Close Call',
    goalText: '60 grazes',
    rewardShards: 50,
    check: (s) => ({ current: s.totalGrazes, target: 60, done: s.totalGrazes >= 60 })
  },
  {
    id: 'parry_150',
    name: 'Tempest',
    goalText: '350 grazes',
    rewardShards: 140,
    check: (s) => ({ current: s.totalGrazes, target: 350, done: s.totalGrazes >= 350 })
  },
  {
    id: 'parry_burst_8',
    name: 'Graze Streak',
    goalText: '12× graze combo',
    rewardShards: 110,
    check: (s) => ({ current: s.bestSingleParry, target: 12, done: s.bestSingleParry >= 12 })
  },
  {
    id: 'graze_200',
    name: 'Razor Edge',
    goalText: '200 grazes',
    rewardShards: 90,
    check: (s) => ({ current: s.totalGrazes, target: 200, done: s.totalGrazes >= 200 })
  },
  {
    id: 'evo_1',
    name: 'Catalyst',
    goalText: '1 evolution',
    rewardShards: 80,
    check: (s) => ({ current: s.evolutionsCrafted, target: 1, done: s.evolutionsCrafted >= 1 })
  },
  {
    id: 'evo_5',
    name: 'Alchemist',
    goalText: '5 evolutions',
    rewardShards: 180,
    check: (s) => ({ current: s.evolutionsCrafted, target: 5, done: s.evolutionsCrafted >= 5 })
  },
  {
    id: 'boss_1',
    name: 'Weaver Fall',
    goalText: '1 boss cleared',
    rewardShards: 90,
    check: (s) => ({ current: s.bossesCleared, target: 1, done: s.bossesCleared >= 1 })
  },
  {
    id: 'boss_2',
    name: 'Seraph Fall',
    goalText: '2 bosses cleared',
    rewardShards: 130,
    check: (s) => ({ current: s.bossesCleared, target: 2, done: s.bossesCleared >= 2 })
  },
  {
    id: 'boss_3',
    name: 'Archon Fall',
    goalText: '3 bosses cleared',
    rewardShards: 220,
    check: (s) => ({ current: s.bossesCleared, target: 3, done: s.bossesCleared >= 3 })
  },
  {
    id: 'no_hit_boss',
    name: 'Untouched',
    goalText: 'No-hit boss clear',
    rewardShards: 220,
    rewardLabel: '+1 crate',
    check: (s) => ({ current: s.noHitBossClears, target: 1, done: s.noHitBossClears >= 1 })
  },
  {
    id: 'sector_proving',
    name: 'Runway Clear',
    goalText: 'Clear Iron Runway',
    rewardShards: 120,
    check: (s) => ({
      current: s.sectorsCleared.includes('proving') ? 1 : 0,
      target: 1,
      done: s.sectorsCleared.includes('proving')
    })
  },
  {
    id: 'sector_drift',
    name: 'Ash Clear',
    goalText: 'Clear Ash Flats',
    rewardShards: 150,
    check: (s) => ({
      current: s.sectorsCleared.includes('drift') ? 1 : 0,
      target: 1,
      done: s.sectorsCleared.includes('drift')
    })
  },
  {
    id: 'sector_helix',
    name: 'Metro Clear',
    goalText: 'Clear Sunken Metro',
    rewardShards: 200,
    rewardLabel: '+1 classified',
    check: (s) => ({
      current: s.sectorsCleared.includes('helix') ? 1 : 0,
      target: 1,
      done: s.sectorsCleared.includes('helix')
    })
  },
  {
    id: 'sector_furnace',
    name: 'Foundry Clear',
    goalText: 'Clear Slag Foundry',
    rewardShards: 260,
    rewardLabel: '+1 classified',
    check: (s) => ({
      current: s.sectorsCleared.includes('furnace') ? 1 : 0,
      target: 1,
      done: s.sectorsCleared.includes('furnace')
    })
  },
  {
    id: 'sector_singularity',
    name: 'Monolith Clear',
    goalText: 'Clear The Monolith',
    rewardShards: 400,
    rewardLabel: '+1 classified',
    check: (s) => ({
      current: s.sectorsCleared.includes('singularity') ? 1 : 0,
      target: 1,
      done: s.sectorsCleared.includes('singularity')
    })
  },
  {
    id: 'graze_20',
    name: 'Untouchable',
    goalText: '20× graze combo',
    rewardShards: 140,
    check: (s) => ({ current: s.bestSingleParry, target: 20, done: s.bestSingleParry >= 20 })
  },
  {
    id: 'slayer_2000',
    name: 'Wasteland Scourge',
    goalText: '2,000 kills',
    rewardShards: 180,
    rewardLabel: '+1 crate',
    check: (s) => ({ current: s.totalKills, target: 2000, done: s.totalKills >= 2000 })
  },
  {
    id: 'heat_clear_2',
    name: 'Pressure Test',
    goalText: 'Clear with 2+ Modifiers',
    rewardShards: 250,
    rewardLabel: '+1 classified',
    check: (s) => ({ current: s.heatClears, target: 1, done: s.heatClears >= 1 })
  },
  {
    id: 'score_50k',
    name: 'High Signal',
    goalText: '50,000 score',
    rewardShards: 160,
    check: (s) => ({ current: s.bestScore, target: 50000, done: s.bestScore >= 50000 })
  },
  {
    id: 'trophies_8',
    name: 'Ascendant',
    goalText: '12 trials complete',
    rewardShards: 320,
    rewardLabel: '+1 classified',
    check: (s) => ({
      current: s.claimedMilestones.length,
      target: 12,
      done: s.claimedMilestones.length >= 12
    })
  }
];

export function createDefaultSave(): MetaSave {
  const starter = createStarterCoating();
  const starterTrail = createStarterTrailItem();
  const starterAura = createStarterAuraItem();
  return {
    shards: 0,
    keys: 1,
    classifiedKeys: 0,
    standardCrates: 0,
    relicCrates: 0,
    bestTimeSec: 0,
    bestScore: 0,
    bestSingleParry: 0,
    totalRuns: 0,
    totalKills: 0,
    totalParries: 0,
    totalGrazes: 0,
    heatClears: 0,
    bossesCleared: 0,
    evolutionsCrafted: 0,
    noHitBossClears: 0,
    sectorsCleared: [],
    bestScoreBySector: {},
    bestTimeBySector: {},
    unlockedVessels: ['vesper'],
    selectedVessel: 'vesper',
    unlockedWeapons: ['pulse_lance'],
    selectedWeapon: 'pulse_lance',
    unlockedCores: ['deflector'],
    selectedCore: 'deflector',
    unlockedSkins: ['cyanide'],
    selectedSkin: 'cyanide',
    coatings: [starter],
    equippedCoatingUid: starter.uid,
    effectItems: [starterTrail, starterAura],
    equippedTrailUid: starterTrail.uid,
    equippedAuraUid: starterAura.uid,
    unlockedTrails: ['ion_ash'],
    selectedTrail: 'ion_ash',
    unlockedParryFx: ['steel_ring'],
    selectedParryFx: 'steel_ring',
    unlockedSectors: ['proving', 'drift'],
    selectedSector: 'proving',
    activeHeat: [],
    claimedMilestones: [],
    upgrades: {
      hull_integrity: 0,
      kinetic_core: 0,
      parry_resonance: 0,
      time_lattice: 0,
      magnet_field: 0,
      reroll_module: 0,
      crit_calibration: 0,
      shard_harvester: 0
    },
    unlockedModules: [...STARTER_UNLOCKED_MODULES],
    loadoutPresets: [
      [...DEFAULT_PRESETS[0]],
      [...DEFAULT_PRESETS[1]],
      [...DEFAULT_PRESETS[2]]
    ],
    activePreset: 0,
    migratedToLoadout: true,
    migratedToTheoryLoadout: true,
    tutorialSeen: false,
    lastSeenNewsId: '',
    crateBoostRunsLeft: 0,
    adBoostsUsedToday: 0,
    adDoublesUsedToday: 0,
    adFreeKeysUsedToday: 0,
    adBoostDayKey: getLocalDayKey(),
    savedAt: Date.now(),
    resetEpoch: 0,
    saveLineageId: makeSaveLineageId(),
    saveRevision: 0,
    deletedUids: [],
    currencyLedger: makeSeedLedger(
      { shards: 0, keys: 1, classifiedKeys: 0, standardCrates: 0, relicCrates: 0 },
      'base'
    ),
    skipLeaderboardCatchup: false,
    settings: {
      music: true,
      sfx: true,
      haptics: true,
      reduceFlash: false,
      controlMode: 'joystick'
    }
  };
}

export function getMetaUpgradeCost(def: MetaUpgradeDef, currentLevel: number): number {
  return def.baseCost + currentLevel * def.costStep;
}

// Save data can come from a pasted backup code or another device, so ids are checked against the
// table's OWN keys: `id in TABLE` also matches inherited names such as "constructor" or "toString".
function hasOwnKey(table: object, key: unknown): key is string {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);
}

// Item uids are written into HTML attributes by the menus; every uid the game generates fits this shape.
const ITEM_UID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function isValidItemUid(uid: unknown): uid is string {
  return typeof uid === 'string' && ITEM_UID_PATTERN.test(uid);
}

function isValidEffectItem(x: unknown): x is EffectItem {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const e = x as Partial<EffectItem>;
  const okNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (!okNum(e.seed) || !okNum(e.floatVal) || !okNum(e.statCount)) return false;
  if (!isValidItemUid(e.uid)) return false;
  if (e.slot === 'trail') return hasOwnKey(TRAILS, e.effectId);
  if (e.slot === 'aura') return hasOwnKey(PARRY_FX, e.effectId);
  return false;
}

// Rebuilt field by field (no spread) so unknown keys are dropped, and the special tag is always
// re-derived from the roll instead of trusting whatever text the save carried.
function sanitizeEffectItem(e: EffectItem): EffectItem {
  const seed = Math.max(0, Math.min(999, Math.floor(Math.abs(e.seed))));
  const floatVal = Math.max(0, Math.min(0.9999, e.floatVal));
  const clean: EffectItem = {
    uid: e.uid,
    slot: e.slot,
    effectId: e.effectId,
    seed,
    floatVal,
    striker: Boolean(e.striker),
    statCount: Math.max(0, Math.floor(e.statCount)),
    acquiredAt: typeof e.acquiredAt === 'number' && Number.isFinite(e.acquiredAt) ? e.acquiredAt : 0
  };
  const tag = isStarterEffect(clean) ? undefined : computeEffectSpecialTag(clean.slot, clean.effectId, seed, floatVal);
  if (tag) clean.specialTag = tag;
  return clean;
}

function isValidCoatingItem(x: unknown): x is CoatingItem {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const c = x as Partial<CoatingItem>;
  const okNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  return (
    isValidItemUid(c.uid) &&
    hasOwnKey(FINISHES, c.finishId) &&
    okNum(c.seed) &&
    okNum(c.floatVal) &&
    okNum(c.kills)
  );
}

function sanitizeCoatingItem(c: CoatingItem): CoatingItem {
  const seed = Math.max(0, Math.min(999, Math.floor(Math.abs(c.seed))));
  const floatVal = Math.max(0, Math.min(0.9999, c.floatVal));
  const clean: CoatingItem = {
    uid: c.uid,
    finishId: c.finishId,
    seed,
    floatVal,
    striker: Boolean(c.striker),
    kills: Math.max(0, Math.floor(c.kills)),
    acquiredAt: typeof c.acquiredAt === 'number' && Number.isFinite(c.acquiredAt) ? c.acquiredAt : 0
  };
  const tag = c.finishId === 'factory_issue' ? undefined : computeSpecialTag(c.finishId, seed, floatVal);
  if (tag) clean.specialTag = tag;
  return clean;
}

function nonNegInt(v: unknown, def = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : def;
}

function nonNegNum(v: unknown, def = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : def;
}

export function parseMetaSaveJson(raw: string): MetaSave | null {
  const fallback = createDefaultSave();
  try {
    const parsed = JSON.parse(raw) as Partial<MetaSave>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      typeof parsed.shards !== 'number' ||
      !Array.isArray(parsed.unlockedVessels)
    ) {
      return null;
    }
    const validMod = (id: unknown): id is ModuleId => hasOwnKey(MODULES, id);

    // Refund any old pre-v1.0.13 stat-stick loadout modules once so players can buy new theory-craft modules freely
    let legacyModRefund = 0;
    const needsTheoryMigration = !parsed.migratedToTheoryLoadout && Array.isArray(parsed.unlockedModules);
    if (needsTheoryMigration && Array.isArray(parsed.unlockedModules)) {
      for (const oldId of parsed.unlockedModules as unknown[]) {
        if (!hasOwnKey(MODULES, oldId) && hasOwnKey(LEGACY_MODULE_COSTS, oldId)) {
          legacyModRefund += LEGACY_MODULE_COSTS[oldId];
        }
      }
    }

    const remapMod = (id: unknown): unknown =>
      id === 'deadeye_sync' || id === 'brink_capacitor'
        ? 'emergency_vent'
        : id === 'shock_sync' || id === 'pressure_vent'
          ? 'surge_capacitor'
          : id;

    const unlockedModules = Array.isArray(parsed.unlockedModules)
      ? Array.from(
          new Set([...STARTER_UNLOCKED_MODULES, ...parsed.unlockedModules.map(remapMod).filter(validMod)])
        )
      : [...STARTER_UNLOCKED_MODULES];

    const rawPresets = Array.isArray(parsed.loadoutPresets) ? parsed.loadoutPresets : null;
    const sanitizePreset = (arr: unknown, idx: number): ModuleId[] => {
      if (!Array.isArray(arr)) return [...DEFAULT_PRESETS[idx]];
      const kept = Array.from(
        new Set(arr.map(remapMod).filter((m): m is ModuleId => validMod(m) && unlockedModules.includes(m)))
      );
      if (needsTheoryMigration && kept.length === 0) return [...DEFAULT_PRESETS[idx]];
      // Enforce Pick-10 point capacity on imported saves so crafted backup codes cannot bypass budget
      const risks = kept.filter((m) => MODULES[m].points < 0);
      const positives = kept.filter((m) => MODULES[m].points > 0);
      const budgeted: ModuleId[] = [...risks];
      for (const m of positives) {
        if (canToggleModule(budgeted, m).ok) budgeted.push(m);
      }
      return budgeted;
    };
    const loadoutPresets: [ModuleId[], ModuleId[], ModuleId[]] = [
      sanitizePreset(rawPresets?.[0], 0),
      sanitizePreset(rawPresets?.[1], 1),
      sanitizePreset(rawPresets?.[2], 2)
    ];

    const activePreset: LoadoutPresetIndex =
      parsed.activePreset === 1 || parsed.activePreset === 2 ? parsed.activePreset : 0;

    // Migrate legacy unlockedTrails/unlockedParryFx arrays into rolled EffectItems!
    const starterTrail = createStarterTrailItem();
    const starterAura = createStarterAuraItem();
    let effectItems: EffectItem[] = Array.isArray(parsed.effectItems)
      ? parsed.effectItems.filter(isValidEffectItem)
      : [];

    if (!effectItems.some((e) => e.uid === starterTrail.uid)) {
      effectItems.push(starterTrail);
    }
    if (!effectItems.some((e) => e.uid === starterAura.uid)) {
      effectItems.push(starterAura);
    }
    if (!Array.isArray(parsed.effectItems)) {
      if (Array.isArray(parsed.unlockedTrails)) {
        for (const tid of parsed.unlockedTrails) {
          if (tid !== 'ion_ash' && hasOwnKey(TRAILS, tid) && !effectItems.some((e) => e.slot === 'trail' && e.effectId === tid)) {
            effectItems.push(createEffectItem('trail', tid));
          }
        }
      }
      if (Array.isArray(parsed.unlockedParryFx)) {
        for (const pid of parsed.unlockedParryFx) {
          if (pid !== 'steel_ring' && hasOwnKey(PARRY_FX, pid) && !effectItems.some((e) => e.slot === 'aura' && e.effectId === pid)) {
            effectItems.push(createEffectItem('aura', pid));
          }
        }
      }
    }

    const equippedTrailUid =
      typeof parsed.equippedTrailUid === 'string' && effectItems.some((e) => e.uid === parsed.equippedTrailUid && e.slot === 'trail')
        ? parsed.equippedTrailUid
        : effectItems.find((e) => e.slot === 'trail' && e.effectId === parsed.selectedTrail)?.uid ?? starterTrail.uid;

    const equippedAuraUid =
      typeof parsed.equippedAuraUid === 'string' && effectItems.some((e) => e.uid === parsed.equippedAuraUid && e.slot === 'aura')
        ? parsed.equippedAuraUid
        : effectItems.find((e) => e.slot === 'aura' && e.effectId === parsed.selectedParryFx)?.uid ?? starterAura.uid;

    const rawCtrl = parsed.settings?.controlMode;
    const controlMode = rawCtrl === 'direct' ? 'direct' : 'joystick';

    const unlockedVessels: VesselId[] = Array.isArray(parsed.unlockedVessels)
      ? (Array.from(
          new Set([
            'vesper',
            ...parsed.unlockedVessels.filter((v) => VESSEL_ORDER.includes(v as VesselId))
          ])
        ) as VesselId[])
      : ['vesper'];

    const selectedVessel: VesselId =
      typeof parsed.selectedVessel === 'string' && unlockedVessels.includes(parsed.selectedVessel as VesselId)
        ? (parsed.selectedVessel as VesselId)
        : 'vesper';

    // Backward-compatible migration: legacy saves inherit starting weapons from every already-unlocked ship
    const hasWeaponField = Array.isArray(parsed.unlockedWeapons);
    const unlockedWeapons: WeaponId[] = hasWeaponField
      ? (Array.from(
          new Set([
            'pulse_lance',
            ...parsed.unlockedWeapons!.filter((w) => WEAPON_ORDER.includes(w as WeaponId))
          ])
        ) as WeaponId[])
      : (Array.from(
          new Set(['pulse_lance', ...unlockedVessels.map((v) => VESSELS[v].starterWeapon)])
        ) as WeaponId[]);

    const selectedWeapon: WeaponId =
      typeof parsed.selectedWeapon === 'string' && unlockedWeapons.includes(parsed.selectedWeapon as WeaponId)
        ? (parsed.selectedWeapon as WeaponId)
        : !hasWeaponField
          ? VESSELS[selectedVessel].starterWeapon
          : 'pulse_lance';

    const sanitizeSectorMap = (rawMap: unknown, maxCap: number): Partial<Record<SectorId, number>> => {
      const out: Partial<Record<SectorId, number>> = {};
      if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
      for (const sec of SECTOR_ORDER) {
        if (!hasOwnKey(rawMap, sec)) continue;
        const val = (rawMap as Record<string, unknown>)[sec];
        if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
          out[sec] = Math.min(maxCap, Math.floor(val));
        }
      }
      return out;
    };

    const sanitizedDeletedUids = Array.isArray(parsed.deletedUids)
      ? Array.from(new Set(parsed.deletedUids.filter(isValidItemUid))).slice(-MAX_DELETED_UIDS)
      : [];

    const sanitizeCurrencyLedger = (rawLedger: unknown): Record<string, CurrencyLedgerEntry> | undefined => {
      if (!rawLedger || typeof rawLedger !== 'object' || Array.isArray(rawLedger)) return undefined;
      const out: Record<string, CurrencyLedgerEntry> = {};
      let count = 0;
      for (const devKey of Object.keys(rawLedger as Record<string, unknown>)) {
        if (!/^[A-Za-z0-9_-]{1,32}$/.test(devKey)) continue;
        if (count >= MAX_LEDGER_DEVICES) break;
        const rawEntry = (rawLedger as Record<string, unknown>)[devKey];
        if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) continue;
        const e = rawEntry as Partial<CurrencyLedgerEntry>;
        out[devKey] = {
          se: nonNegInt(e.se, 0),
          ss: nonNegInt(e.ss, 0),
          ke: nonNegInt(e.ke, 0),
          ks: nonNegInt(e.ks, 0),
          ce: nonNegInt(e.ce, 0),
          cs: nonNegInt(e.cs, 0),
          sce: nonNegInt(e.sce, 0),
          scs: nonNegInt(e.scs, 0),
          rce: nonNegInt(e.rce, 0),
          rcs: nonNegInt(e.rcs, 0)
        };
        count++;
      }
      return count > 0 ? out : undefined;
    };
    const parsedLedger = sanitizeCurrencyLedger(parsed.currencyLedger);

    const bestScoreBySector = sanitizeSectorMap(parsed.bestScoreBySector, 100_000_000);
    const bestTimeBySector = sanitizeSectorMap(parsed.bestTimeBySector, 86_400);
    const rawBestScore = Math.min(100_000_000, nonNegInt(parsed.bestScore, 0));
    const maxSectorScore = Object.values(bestScoreBySector).reduce<number>(
      (acc, v) => (typeof v === 'number' && v > acc ? v : acc),
      0
    );

    const validMilestoneIds = new Set(MILESTONES.map((m) => m.id));
    const merged: MetaSave = {
      ...fallback,
      ...parsed,
      shards: nonNegInt(parsed.shards, fallback.shards),
      bestTimeSec: Math.min(86_400, nonNegNum(parsed.bestTimeSec, 0)),
      bestScore: Math.max(rawBestScore, maxSectorScore),
      bestSingleParry: nonNegInt(parsed.bestSingleParry, 0),
      totalRuns: nonNegInt(parsed.totalRuns, 0),
      totalKills: nonNegInt(parsed.totalKills, 0),
      totalParries: nonNegInt(parsed.totalParries, 0),
      totalGrazes: nonNegInt(parsed.totalGrazes, 0),
      bossesCleared: nonNegInt(parsed.bossesCleared, 0),
      evolutionsCrafted: nonNegInt(parsed.evolutionsCrafted, 0),
      noHitBossClears: nonNegInt(parsed.noHitBossClears, 0),
      upgrades: {
        ...fallback.upgrades,
        ...(parsed.upgrades ?? {})
      },
      unlockedModules,
      loadoutPresets,
      activePreset,
      migratedToTheoryLoadout: true,
      tutorialSeen:
        typeof parsed.tutorialSeen === 'boolean'
          ? parsed.tutorialSeen
          : Boolean(parsed.totalRuns && parsed.totalRuns > 0),
      lastSeenNewsId: typeof parsed.lastSeenNewsId === 'string' ? parsed.lastSeenNewsId : '',
      crateBoostRunsLeft:
        typeof parsed.crateBoostRunsLeft === 'number' && Number.isFinite(parsed.crateBoostRunsLeft)
          ? Math.max(0, Math.min(AD_BOOST_RUN_COUNT, Math.floor(parsed.crateBoostRunsLeft)))
          : 0,
      adBoostsUsedToday:
        typeof parsed.adBoostsUsedToday === 'number' && Number.isFinite(parsed.adBoostsUsedToday)
          ? Math.max(0, Math.min(MAX_AD_BOOSTS_PER_DAY, Math.floor(parsed.adBoostsUsedToday)))
          : 0,
      adDoublesUsedToday:
        typeof parsed.adDoublesUsedToday === 'number' && Number.isFinite(parsed.adDoublesUsedToday)
          ? Math.max(0, Math.min(MAX_AD_DOUBLES_PER_DAY, Math.floor(parsed.adDoublesUsedToday)))
          : 0,
      adFreeKeysUsedToday:
        typeof parsed.adFreeKeysUsedToday === 'number' && Number.isFinite(parsed.adFreeKeysUsedToday)
          ? Math.max(0, Math.min(MAX_AD_FREE_KEYS_PER_DAY, Math.floor(parsed.adFreeKeysUsedToday)))
          : 0,
      adBoostDayKey:
        typeof parsed.adBoostDayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.adBoostDayKey)
          ? parsed.adBoostDayKey
          : getLocalDayKey(),
      savedAt:
        typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt)
          ? Math.min(Date.now() + 86_400_000, Math.max(0, parsed.savedAt))
          : Date.now(),
      resetEpoch: nonNegInt(parsed.resetEpoch, 0),
      // Never inherit the fallback's freshly generated id: a save without one stays "unknown" until it is loaded
      saveLineageId: isValidSaveLineageId(parsed.saveLineageId) ? parsed.saveLineageId : undefined,
      saveRevision: nonNegInt(parsed.saveRevision, 0),
      deletedUids: sanitizedDeletedUids,
      skipLeaderboardCatchup: Boolean(parsed.skipLeaderboardCatchup),
      heatClears:
        typeof parsed.heatClears === 'number' && Number.isFinite(parsed.heatClears)
          ? Math.max(0, Math.floor(parsed.heatClears))
          : 0,
      bestScoreBySector,
      bestTimeBySector,
      settings: {
        ...fallback.settings,
        ...(parsed.settings ?? {}),
        controlMode
      },
      unlockedVessels,
      selectedVessel,
      unlockedWeapons,
      selectedWeapon,
      unlockedCores: Array.isArray(parsed.unlockedCores)
        ? (Array.from(
            new Set([
              'deflector',
              ...parsed.unlockedCores.filter((c) => CORE_ORDER.includes(c as CoreId))
            ])
          ) as CoreId[])
        : ['deflector'],
      unlockedSkins: Array.isArray(parsed.unlockedSkins)
        ? (Array.from(
            new Set([
              'cyanide',
              ...parsed.unlockedSkins.filter((s) => hasOwnKey(SKINS, s))
            ])
          ) as SkinId[])
        : ['cyanide'],
      coatings:
        Array.isArray(parsed.coatings) && parsed.coatings.length > 0
          ? parsed.coatings.filter(isValidCoatingItem).map(sanitizeCoatingItem)
          : fallback.coatings,
      equippedCoatingUid:
        typeof parsed.equippedCoatingUid === 'string'
          ? parsed.equippedCoatingUid
          : fallback.equippedCoatingUid,
      effectItems: effectItems.map(sanitizeEffectItem),
      equippedTrailUid,
      equippedAuraUid,
      unlockedTrails: Array.from(
        new Set(effectItems.filter((e) => e.slot === 'trail').map((e) => e.effectId as TrailId))
      ),
      selectedTrail: (effectItems.find((e) => e.uid === equippedTrailUid)?.effectId as TrailId) ?? 'ion_ash',
      unlockedParryFx: Array.from(
        new Set(effectItems.filter((e) => e.slot === 'aura').map((e) => e.effectId as ParryFxId))
      ),
      selectedParryFx: (effectItems.find((e) => e.uid === equippedAuraUid)?.effectId as ParryFxId) ?? 'steel_ring',
      keys:
        typeof parsed.keys === 'number' && Number.isFinite(parsed.keys)
          ? Math.max(0, Math.floor(parsed.keys))
          : 1,
      classifiedKeys:
        typeof parsed.classifiedKeys === 'number' && Number.isFinite(parsed.classifiedKeys)
          ? Math.max(0, Math.floor(parsed.classifiedKeys))
          : 0,
      standardCrates:
        typeof parsed.standardCrates === 'number' && Number.isFinite(parsed.standardCrates)
          ? Math.max(0, Math.floor(parsed.standardCrates))
          : 0,
      relicCrates:
        typeof parsed.relicCrates === 'number' && Number.isFinite(parsed.relicCrates)
          ? Math.max(0, Math.floor(parsed.relicCrates))
          : 0,
      unlockedSectors: Array.isArray(parsed.unlockedSectors)
        ? (Array.from(
            new Set([
              'proving',
              'drift',
              ...parsed.unlockedSectors.filter((s) => SECTOR_ORDER.includes(s as SectorId))
            ])
          ) as SectorId[])
        : ['proving', 'drift'],
      activeHeat: Array.isArray(parsed.activeHeat)
        ? (Array.from(new Set(parsed.activeHeat)).filter((h) =>
            HEAT_ORDER.includes(h as HeatId)
          ) as HeatId[])
        : [],
      sectorsCleared: Array.isArray(parsed.sectorsCleared)
        ? (Array.from(
            new Set(parsed.sectorsCleared.filter((s) => SECTOR_ORDER.includes(s as SectorId)))
          ) as SectorId[])
        : [],
      claimedMilestones: Array.isArray(parsed.claimedMilestones)
        ? Array.from(
            new Set(
              parsed.claimedMilestones.filter((id): id is string => typeof id === 'string' && validMilestoneIds.has(id))
            )
          )
        : []
    };

    if (!parsed.migratedToLoadout) {
      let refund = 0;
      for (const def of META_UPGRADES) {
        const lv = Math.max(0, Math.min(def.maxLevel, merged.upgrades[def.id] ?? 0));
        for (let i = 0; i < lv; i++) refund += getMetaUpgradeCost(def, i);
        merged.upgrades[def.id] = 0;
      }
      if (refund > 0) merged.shards += refund;
      merged.migratedToLoadout = true;
    }

    if (legacyModRefund > 0) {
      merged.shards += legacyModRefund;
    }

    if (merged.coatings.length === 0) merged.coatings = [createStarterCoating()];
    if (!merged.coatings.some((c) => c.uid === merged.equippedCoatingUid)) {
      merged.equippedCoatingUid = merged.coatings[0].uid;
    }
    if (!Number.isFinite(merged.shards) || merged.shards < 0) merged.shards = 0;
    if (!merged.unlockedVessels.includes(merged.selectedVessel)) merged.selectedVessel = 'vesper';
    if (!merged.unlockedWeapons.includes(merged.selectedWeapon)) merged.selectedWeapon = 'pulse_lance';
    if (!merged.unlockedCores.includes(merged.selectedCore)) merged.selectedCore = 'deflector';
    if (!merged.unlockedSkins.includes(merged.selectedSkin)) merged.selectedSkin = 'cyanide';
    if (!merged.unlockedSectors.includes(merged.selectedSector)) merged.selectedSector = 'proving';
    merged.currencyLedger = parsedLedger ?? makeSeedLedger(merged, 'base');
    return merged;
  } catch {
    return null;
  }
}

function saveProgressWeight(s: MetaSave): number {
  // Use strictly monotonic lifetime progression metrics as a tie-breaker for saves without revisions.
  return (
    s.totalRuns * 120 +
    s.totalKills +
    Math.floor(s.totalGrazes * 0.5) +
    s.bossesCleared * 160 +
    s.sectorsCleared.length * 400 +
    s.claimedMilestones.length * 220 +
    s.unlockedVessels.length * 260 +
    s.unlockedWeapons.length * 160 +
    s.unlockedCores.length * 260 +
    s.unlockedModules.length * 140 +
    s.unlockedSectors.length * 300
  );
}

/**
 * Field-by-field iCloud save merger:
 * - Between copies of the SAME save (same saveLineageId), the higher resetEpoch wins outright, so wiping or
 *   restoring a backup is never undone by the player's other device.
 * - Saves with different ids are never replaced, whatever their resetEpoch: they are blended like any other
 *   merge, so signing a different Apple ID into a device cannot wipe that account's inventory.
 * - In a blend, unlocks, inventories (respecting deletedUids tombstones), milestones and lifetime records are
 *   combined, and currencies are reconciled through the per-device ledger.
 * - Active selections and settings come from the higher logical saveRevision (not raw device clocks).
 */
export function mergeSaves(local: MetaSave, incoming: MetaSave): MetaSave {
  const localEpoch = local.resetEpoch ?? 0;
  const incEpoch = incoming.resetEpoch ?? 0;
  if (local.saveLineageId === incoming.saveLineageId) {
    if (incEpoch > localEpoch) return incoming;
    if (localEpoch > incEpoch) return local;
  }

  const localRev = local.saveRevision ?? 0;
  const incRev = incoming.saveRevision ?? 0;
  const wLocal = saveProgressWeight(local);
  const wInc = saveProgressWeight(incoming);
  const incomingIsPrimary =
    incRev !== localRev
      ? incRev > localRev
      : wInc !== wLocal
        ? wInc > wLocal
        : incoming.savedAt > local.savedAt;
  const primary = incomingIsPrimary ? incoming : local;
  const secondary = incomingIsPrimary ? local : incoming;

  const deletedSet = new Set<string>([
    ...(secondary.deletedUids ?? []),
    ...(primary.deletedUids ?? [])
  ]);
  const deletedUids = Array.from(deletedSet).slice(-MAX_DELETED_UIDS);

  // Merge per-device PN-Counter currency ledgers (R2) so purchases and earnings on BOTH devices reconcile accurately
  const localLedger =
    local.currencyLedger && Object.keys(local.currencyLedger).length > 0
      ? local.currencyLedger
      : makeSeedLedger(local, 'base');
  const incomingLedger =
    incoming.currencyLedger && Object.keys(incoming.currencyLedger).length > 0
      ? incoming.currencyLedger
      : makeSeedLedger(incoming, 'base');
  const mergedLedger: Record<string, CurrencyLedgerEntry> = {};
  const ledgerKeys = Array.from(new Set([...Object.keys(localLedger), ...Object.keys(incomingLedger)])).slice(
    0,
    MAX_LEDGER_DEVICES
  );
  for (const dk of ledgerKeys) {
    const a = localLedger[dk] ?? makeEmptyLedgerEntry();
    const b = incomingLedger[dk] ?? makeEmptyLedgerEntry();
    mergedLedger[dk] = {
      se: Math.max(a.se, b.se),
      ss: Math.max(a.ss, b.ss),
      ke: Math.max(a.ke, b.ke),
      ks: Math.max(a.ks, b.ks),
      ce: Math.max(a.ce, b.ce),
      cs: Math.max(a.cs, b.cs),
      sce: Math.max(a.sce, b.sce),
      scs: Math.max(a.scs, b.scs),
      rce: Math.max(a.rce, b.rce),
      rcs: Math.max(a.rcs, b.rcs)
    };
  }
  const rawTotals = sumCurrencyLedger(mergedLedger);
  // If simultaneous offline spending pushed any currency below 0, record a deterministic clamp so future earnings start from 0
  if (
    rawTotals.shards < 0 ||
    rawTotals.keys < 0 ||
    rawTotals.classifiedKeys < 0 ||
    rawTotals.standardCrates < 0 ||
    rawTotals.relicCrates < 0
  ) {
    const clamp = mergedLedger._clamp ? { ...mergedLedger._clamp } : makeEmptyLedgerEntry();
    if (rawTotals.shards < 0) clamp.se += -rawTotals.shards;
    if (rawTotals.keys < 0) clamp.ke += -rawTotals.keys;
    if (rawTotals.classifiedKeys < 0) clamp.ce += -rawTotals.classifiedKeys;
    if (rawTotals.standardCrates < 0) clamp.sce += -rawTotals.standardCrates;
    if (rawTotals.relicCrates < 0) clamp.rce += -rawTotals.relicCrates;
    mergedLedger._clamp = clamp;
  }
  const mergedTotals = sumCurrencyLedger(mergedLedger);

  // Merge coatings by uid, preserving higher kill counters while honoring tombstones for scrapped/traded items
  const coatingMap = new Map<string, CoatingItem>();
  for (const c of [...primary.coatings, ...secondary.coatings]) {
    if (c.finishId !== 'factory_issue' && deletedSet.has(c.uid)) continue;
    const prev = coatingMap.get(c.uid);
    if (!prev) {
      coatingMap.set(c.uid, { ...c });
    } else if (c.kills > prev.kills) {
      coatingMap.set(c.uid, { ...prev, kills: c.kills });
    }
  }
  const coatings = Array.from(coatingMap.values());
  if (coatings.length === 0) coatings.push(createStarterCoating());

  // Merge effectItems by uid similarly
  const effectMap = new Map<string, EffectItem>();
  for (const e of [...primary.effectItems, ...secondary.effectItems]) {
    if (!isStarterEffect(e) && deletedSet.has(e.uid)) continue;
    const prev = effectMap.get(e.uid);
    if (!prev) {
      effectMap.set(e.uid, { ...e });
    } else if (e.statCount > prev.statCount) {
      effectMap.set(e.uid, { ...prev, statCount: e.statCount });
    }
  }
  const effectItems = Array.from(effectMap.values());
  const starterTrail = createStarterTrailItem();
  const starterAura = createStarterAuraItem();
  if (!effectItems.some((e) => e.uid === starterTrail.uid)) effectItems.push(starterTrail);
  if (!effectItems.some((e) => e.uid === starterAura.uid)) effectItems.push(starterAura);

  const union = <T>(a: T[], b: T[]): T[] => Array.from(new Set([...a, ...b]));
  const bestScoreBySector: Partial<Record<SectorId, number>> = {};
  const bestTimeBySector: Partial<Record<SectorId, number>> = {};
  for (const sec of SECTOR_ORDER) {
    const s = Math.max(local.bestScoreBySector[sec] ?? 0, incoming.bestScoreBySector[sec] ?? 0);
    if (s > 0) bestScoreBySector[sec] = s;
    const t = Math.max(local.bestTimeBySector[sec] ?? 0, incoming.bestTimeBySector[sec] ?? 0);
    if (t > 0) bestTimeBySector[sec] = t;
  }

  const equippedCoatingUid = coatings.some((c) => c.uid === primary.equippedCoatingUid)
    ? primary.equippedCoatingUid
    : coatings[0].uid;
  const equippedTrailUid = effectItems.some((e) => e.uid === primary.equippedTrailUid && e.slot === 'trail')
    ? primary.equippedTrailUid
    : effectItems.find((e) => e.slot === 'trail')?.uid ?? starterTrail.uid;
  const equippedAuraUid = effectItems.some((e) => e.uid === primary.equippedAuraUid && e.slot === 'aura')
    ? primary.equippedAuraUid
    : effectItems.find((e) => e.slot === 'aura')?.uid ?? starterAura.uid;

  // Merge daily rewarded-ad counters: same day takes the max per offer; different days take the later day's counters
  const localAdDay = local.adBoostDayKey || '';
  const incAdDay = incoming.adBoostDayKey || '';
  let mergedAdDayKey: string;
  let mergedAdBoostsUsedToday: number;
  let mergedAdDoublesUsedToday: number;
  let mergedAdFreeKeysUsedToday: number;
  if (localAdDay === incAdDay) {
    mergedAdDayKey = localAdDay;
    mergedAdBoostsUsedToday = Math.max(local.adBoostsUsedToday ?? 0, incoming.adBoostsUsedToday ?? 0);
    mergedAdDoublesUsedToday = Math.max(local.adDoublesUsedToday ?? 0, incoming.adDoublesUsedToday ?? 0);
    mergedAdFreeKeysUsedToday = Math.max(local.adFreeKeysUsedToday ?? 0, incoming.adFreeKeysUsedToday ?? 0);
  } else {
    const later = localAdDay > incAdDay ? local : incoming;
    mergedAdDayKey = later.adBoostDayKey;
    mergedAdBoostsUsedToday = later.adBoostsUsedToday ?? 0;
    mergedAdDoublesUsedToday = later.adDoublesUsedToday ?? 0;
    mergedAdFreeKeysUsedToday = later.adFreeKeysUsedToday ?? 0;
  }

  return {
    ...primary,
    adBoostDayKey: mergedAdDayKey,
    adBoostsUsedToday: Math.max(0, Math.min(MAX_AD_BOOSTS_PER_DAY, mergedAdBoostsUsedToday)),
    adDoublesUsedToday: Math.max(0, Math.min(MAX_AD_DOUBLES_PER_DAY, mergedAdDoublesUsedToday)),
    adFreeKeysUsedToday: Math.max(0, Math.min(MAX_AD_FREE_KEYS_PER_DAY, mergedAdFreeKeysUsedToday)),
    shards: Math.max(0, mergedTotals.shards),
    keys: Math.max(0, mergedTotals.keys),
    classifiedKeys: Math.max(0, mergedTotals.classifiedKeys),
    standardCrates: Math.max(0, mergedTotals.standardCrates),
    relicCrates: Math.max(0, mergedTotals.relicCrates),
    bestTimeSec: Math.max(local.bestTimeSec, incoming.bestTimeSec),
    bestScore: Math.max(local.bestScore, incoming.bestScore),
    bestSingleParry: Math.max(local.bestSingleParry, incoming.bestSingleParry),
    totalRuns: Math.max(local.totalRuns, incoming.totalRuns),
    totalKills: Math.max(local.totalKills, incoming.totalKills),
    totalParries: Math.max(local.totalParries, incoming.totalParries),
    totalGrazes: Math.max(local.totalGrazes, incoming.totalGrazes),
    heatClears: Math.max(local.heatClears, incoming.heatClears),
    bossesCleared: Math.max(local.bossesCleared, incoming.bossesCleared),
    evolutionsCrafted: Math.max(local.evolutionsCrafted, incoming.evolutionsCrafted),
    noHitBossClears: Math.max(local.noHitBossClears, incoming.noHitBossClears),
    sectorsCleared: union(local.sectorsCleared, incoming.sectorsCleared),
    bestScoreBySector,
    bestTimeBySector,
    unlockedVessels: union(local.unlockedVessels, incoming.unlockedVessels),
    unlockedWeapons: union(local.unlockedWeapons, incoming.unlockedWeapons),
    unlockedCores: union(local.unlockedCores, incoming.unlockedCores),
    unlockedSkins: union(local.unlockedSkins, incoming.unlockedSkins),
    unlockedModules: union(local.unlockedModules, incoming.unlockedModules),
    unlockedSectors: union(local.unlockedSectors, incoming.unlockedSectors),
    claimedMilestones: union(local.claimedMilestones, incoming.claimedMilestones),
    coatings,
    equippedCoatingUid,
    effectItems,
    equippedTrailUid,
    equippedAuraUid,
    unlockedTrails: Array.from(
      new Set(effectItems.filter((e) => e.slot === 'trail').map((e) => e.effectId as TrailId))
    ),
    selectedTrail: (effectItems.find((e) => e.uid === equippedTrailUid)?.effectId as TrailId) ?? 'ion_ash',
    unlockedParryFx: Array.from(
      new Set(effectItems.filter((e) => e.slot === 'aura').map((e) => e.effectId as ParryFxId))
    ),
    selectedParryFx: (effectItems.find((e) => e.uid === equippedAuraUid)?.effectId as ParryFxId) ?? 'steel_ring',
    resetEpoch: Math.max(localEpoch, incEpoch),
    saveLineageId: pickMergedLineageId(local, incoming),
    saveRevision: Math.max(localRev, incRev),
    deletedUids,
    currencyLedger: mergedLedger,
    skipLeaderboardCatchup: Boolean(local.skipLeaderboardCatchup || incoming.skipLeaderboardCatchup)
  };
}

export function pickBetterSave(local: MetaSave, incoming: MetaSave): MetaSave {
  return mergeSaves(local, incoming);
}

export function loadMetaSave(): MetaSave {
  const fallback = createDefaultSave();
  let best: MetaSave | null = null;
  let migratedLegacyEffects = false;
  const candidates = [
    (() => {
      try {
        return localStorage.getItem(SAVE_STORAGE_KEY);
      } catch {
        return null;
      }
    })(),
    bridge.getInitialNativeSave(),
    bridge.getInitialCloudSave()
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    if (!raw.includes('"effectItems"')) {
      migratedLegacyEffects = true;
    }
    const parsed = parseMetaSaveJson(raw);
    if (!parsed) continue;
    best = best ? mergeSaves(best, parsed) : parsed;
  }
  const result = best ?? fallback;
  // Saves written before ids existed get one on first load; it is stored with the next save
  if (!result.saveLineageId) result.saveLineageId = makeSaveLineageId();
  // Persist once after migrating pre-v1.0.13 effect arrays so converted trails/auras don't re-roll every launch
  if (best && migratedLegacyEffects) {
    persistMetaSave(result, { syncCloud: false, touchTimestamp: false });
  }
  return result;
}

export function persistMetaSave(
  save: MetaSave,
  options?: { syncCloud?: boolean; touchTimestamp?: boolean; deviceId?: string }
): void {
  const syncCloud = options?.syncCloud ?? true;
  const touchTimestamp = options?.touchTimestamp ?? true;
  if (touchTimestamp) {
    syncCurrencyLedger(save, options?.deviceId);
    save.savedAt = Date.now();
    save.saveRevision = (save.saveRevision ?? 0) + 1;
  }
  let raw = '';
  try {
    raw = JSON.stringify(save);
    // Keep serialized payloads comfortably under iCloud KVS's 1 MB hard limit by trimming oldest tombstones only if needed
    if (raw.length > ICLOUD_SOFT_BYTE_LIMIT && save.deletedUids && save.deletedUids.length > 500) {
      save.deletedUids = save.deletedUids.slice(-500);
      raw = JSON.stringify(save);
    }
  } catch {
    return;
  }
  try {
    localStorage.setItem(SAVE_STORAGE_KEY, raw);
  } catch {
    // Ignore localStorage quota/privacy-mode errors and still persist native + iCloud copy
  }
  try {
    bridge.syncSaveToNative(SAVE_STORAGE_KEY, raw, syncCloud);
  } catch {
    // Ignore native bridge errors in web mode
  }
}

export function exportSaveCode(save: MetaSave): string {
  const json = JSON.stringify(save);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return `SP1:${btoa(bin)}`;
}

export function importSaveCode(code: string, currentSave?: MetaSave): MetaSave | null {
  const trimmed = code.trim();
  if (!trimmed) return null;
  try {
    let rawJson = trimmed;
    if (trimmed.startsWith('SP1:')) {
      const bin = atob(trimmed.slice(4).replace(/\s+/g, ''));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      rawJson = new TextDecoder().decode(bytes);
    }
    const parsed = parseMetaSaveJson(rawJson);
    if (!parsed) return null;
    // Bump resetEpoch so restoring an older backup is never immediately overwritten by another iCloud device,
    // and flag skipLeaderboardCatchup so imported scores are never retroactively pushed to Game Center.
    parsed.resetEpoch = Math.max(parsed.resetEpoch ?? 0, (currentSave?.resetEpoch ?? 0) + 1);
    parsed.saveRevision = (parsed.saveRevision ?? 0) + 1;
    // A restore replaces the save on this device, so it takes over that save's id and wins on the player's other devices
    parsed.saveLineageId = currentSave?.saveLineageId ?? parsed.saveLineageId ?? makeSaveLineageId();
    parsed.currencyLedger = makeSeedLedger(parsed, 'base');
    parsed.skipLeaderboardCatchup = true;
    persistMetaSave(parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function resetMetaSave(currentSave?: MetaSave): MetaSave {
  const fresh = createDefaultSave();
  fresh.resetEpoch = (currentSave?.resetEpoch ?? 0) + 1;
  // A Reset is still the same save, so it keeps its id and the wipe reaches the player's other devices
  fresh.saveLineageId = currentSave?.saveLineageId ?? fresh.saveLineageId;
  fresh.saveRevision = 1;
  fresh.currencyLedger = makeSeedLedger(fresh, 'base');
  persistMetaSave(fresh);
  return fresh;
}

export function getEquippedCoating(save: MetaSave): CoatingItem {
  return (
    save.coatings.find((c) => c.uid === save.equippedCoatingUid) ??
    save.coatings[0] ??
    createStarterCoating()
  );
}

export function getEquippedTrailItem(save: MetaSave): EffectItem {
  return (
    save.effectItems.find((e) => e.uid === save.equippedTrailUid && e.slot === 'trail') ??
    save.effectItems.find((e) => e.slot === 'trail') ??
    createStarterTrailItem()
  );
}

export function getEquippedAuraItem(save: MetaSave): EffectItem {
  return (
    save.effectItems.find((e) => e.uid === save.equippedAuraUid && e.slot === 'aura') ??
    save.effectItems.find((e) => e.slot === 'aura') ??
    createStarterAuraItem()
  );
}

export function equipCoating(save: MetaSave, uid: string): boolean {
  if (!save.coatings.some((c) => c.uid === uid)) return false;
  save.equippedCoatingUid = uid;
  persistMetaSave(save);
  return true;
}

export function equipEffectItem(save: MetaSave, uid: string): boolean {
  const item = save.effectItems.find((e) => e.uid === uid);
  if (!item) return false;
  if (item.slot === 'trail') {
    save.equippedTrailUid = item.uid;
    save.selectedTrail = item.effectId as TrailId;
  } else {
    save.equippedAuraUid = item.uid;
    save.selectedParryFx = item.effectId as ParryFxId;
  }
  persistMetaSave(save);
  return true;
}

function recordDeletedUids(save: MetaSave, uids: string[]): void {
  const next = Array.from(new Set([...(save.deletedUids ?? []), ...uids])).slice(-MAX_DELETED_UIDS);
  save.deletedUids = next;
}

export function scrapCoating(save: MetaSave, uid: string): number {
  const idx = save.coatings.findIndex((c) => c.uid === uid);
  if (idx < 0 || save.coatings[idx].finishId === 'factory_issue') return 0;
  const item = save.coatings[idx];
  const payout = getCoatingScrapValue(item);
  save.coatings.splice(idx, 1);
  recordDeletedUids(save, [uid]);
  if (save.coatings.length === 0) {
    save.coatings.push(createStarterCoating());
  }
  if (save.equippedCoatingUid === uid) {
    save.equippedCoatingUid = save.coatings[0].uid;
  }
  save.shards += payout;
  persistMetaSave(save);
  return payout;
}

export function scrapEffectItem(save: MetaSave, uid: string): number {
  const idx = save.effectItems.findIndex((e) => e.uid === uid);
  if (idx < 0 || isStarterEffect(save.effectItems[idx])) return 0;
  const item = save.effectItems[idx];
  const payout = getEffectScrapValue(item);
  save.effectItems.splice(idx, 1);
  recordDeletedUids(save, [uid]);
  if (item.slot === 'trail' && save.equippedTrailUid === uid) {
    const fallback = save.effectItems.find((e) => e.slot === 'trail') ?? createStarterTrailItem();
    save.equippedTrailUid = fallback.uid;
    save.selectedTrail = fallback.effectId as TrailId;
  } else if (item.slot === 'aura' && save.equippedAuraUid === uid) {
    const fallback = save.effectItems.find((e) => e.slot === 'aura') ?? createStarterAuraItem();
    save.equippedAuraUid = fallback.uid;
    save.selectedParryFx = fallback.effectId as ParryFxId;
  }
  save.shards += payout;
  persistMetaSave(save);
  return payout;
}

export function buyCrateKey(save: MetaSave, kind: 'standard' | 'relic' = 'standard'): boolean {
  const cost = kind === 'relic' ? CLASSIFIED_KEY_COST : SALVAGE_KEY_COST;
  if (save.shards < cost) return false;
  save.shards -= cost;
  if (kind === 'relic') save.classifiedKeys += 1;
  else save.keys += 1;
  persistMetaSave(save);
  return true;
}

export function applyCrateDrop(
  save: MetaSave,
  drop: CrateDrop
): { isDuplicate: boolean; shardRefund: number } {
  if (drop.kind === 'coating') {
    save.coatings.unshift(drop.coating);
    persistMetaSave(save);
    return { isDuplicate: false, shardRefund: 0 };
  }
  save.effectItems.unshift(drop.effect);
  if (drop.effect.slot === 'trail' && !save.unlockedTrails.includes(drop.effect.effectId as TrailId)) {
    save.unlockedTrails.push(drop.effect.effectId as TrailId);
  } else if (drop.effect.slot === 'aura' && !save.unlockedParryFx.includes(drop.effect.effectId as ParryFxId)) {
    save.unlockedParryFx.push(drop.effect.effectId as ParryFxId);
  }
  persistMetaSave(save);
  return { isDuplicate: false, shardRefund: 0 };
}

export function executeTradeUp(save: MetaSave, uids: string[]): CoatingItem | null {
  if (uids.length !== 5) return null;
  const unique = Array.from(new Set(uids));
  if (unique.length !== 5) return null;
  const items = unique
    .map((id) => save.coatings.find((c) => c.uid === id))
    .filter((x): x is CoatingItem => Boolean(x && x.finishId !== 'factory_issue'));
  if (items.length !== 5) return null;
  const forged = forgeTradeUpCoating(items);
  if (!forged) return null;

  save.coatings = save.coatings.filter((c) => !unique.includes(c.uid));
  recordDeletedUids(save, unique);
  save.coatings.unshift(forged);
  if (unique.includes(save.equippedCoatingUid)) {
    save.equippedCoatingUid = forged.uid;
  }
  persistMetaSave(save);
  return forged;
}

export function executeEffectTradeUp(save: MetaSave, uids: string[]): EffectItem | null {
  if (uids.length !== 5) return null;
  const unique = Array.from(new Set(uids));
  if (unique.length !== 5) return null;
  const items = unique
    .map((id) => save.effectItems.find((e) => e.uid === id))
    .filter((x): x is EffectItem => Boolean(x && !isStarterEffect(x)));
  if (items.length !== 5) return null;
  const forged = forgeTradeUpEffect(items);
  if (!forged) return null;

  save.effectItems = save.effectItems.filter((e) => !unique.includes(e.uid));
  recordDeletedUids(save, unique);
  save.effectItems.unshift(forged);
  if (forged.slot === 'trail' && !save.unlockedTrails.includes(forged.effectId as TrailId)) {
    save.unlockedTrails.push(forged.effectId as TrailId);
  } else if (forged.slot === 'aura' && !save.unlockedParryFx.includes(forged.effectId as ParryFxId)) {
    save.unlockedParryFx.push(forged.effectId as ParryFxId);
  }
  if (unique.includes(save.equippedTrailUid)) {
    const fb = save.effectItems.find((e) => e.slot === 'trail') ?? createStarterTrailItem();
    save.equippedTrailUid = fb.uid;
    save.selectedTrail = fb.effectId as TrailId;
  }
  if (unique.includes(save.equippedAuraUid)) {
    const fb = save.effectItems.find((e) => e.slot === 'aura') ?? createStarterAuraItem();
    save.equippedAuraUid = fb.uid;
    save.selectedParryFx = fb.effectId as ParryFxId;
  }
  persistMetaSave(save);
  return forged;
}

export function unlockLoadoutModule(save: MetaSave, id: ModuleId): boolean {
  const def = MODULES[id];
  if (!def || save.unlockedModules.includes(id)) return false;
  if (save.shards < def.unlockCost) return false;
  save.shards -= def.unlockCost;
  save.unlockedModules.push(id);
  persistMetaSave(save);
  return true;
}

export function toggleLoadoutModule(
  save: MetaSave,
  id: ModuleId
): { ok: boolean; reason?: string } {
  if (!save.unlockedModules.includes(id)) return { ok: false, reason: 'Locked' };
  const cur = save.loadoutPresets[save.activePreset];
  const check = canToggleModule(cur, id);
  if (!check.ok) return check;
  const idx = cur.indexOf(id);
  if (idx >= 0) cur.splice(idx, 1);
  else cur.push(id);
  persistMetaSave(save);
  return { ok: true };
}

export function selectLoadoutPreset(save: MetaSave, idx: LoadoutPresetIndex): void {
  save.activePreset = idx;
  persistMetaSave(save);
}

export function clearActivePreset(save: MetaSave): void {
  save.loadoutPresets[save.activePreset] = [];
  persistMetaSave(save);
}

export function evaluateMilestones(save: MetaSave): string[] {
  const notices: string[] = [];
  for (let pass = 0; pass < 2; pass++) {
    for (const m of MILESTONES) {
      if (save.claimedMilestones.includes(m.id)) continue;
      if (!m.check(save).done) continue;
      save.claimedMilestones.push(m.id);
      save.shards += m.rewardShards;
      notices.push(`${m.name} (+${m.rewardShards})`);

      if (m.id === 'no_hit_boss' || m.id === 'slayer_2000') {
        save.standardCrates += 1;
      }
      if (
        m.id === 'sector_helix' ||
        m.id === 'sector_furnace' ||
        m.id === 'sector_singularity' ||
        m.id === 'heat_clear_2' ||
        m.id === 'trophies_8'
      ) {
        save.relicCrates += 1;
      }
      bridge.reportAchievement(m.id, 100);
    }
  }
  if (notices.length > 0) persistMetaSave(save);
  return notices;
}
