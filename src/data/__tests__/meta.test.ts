import { describe, expect, it } from 'vitest';
import {
  exportSaveCode,
  getRemainingAdBoostsToday,
  importSaveCode,
  MAX_AD_BOOSTS_PER_DAY,
  mergeSaves,
  parseMetaSaveJson,
  persistMetaSave,
  resetMetaSave,
  scrapCoating,
  syncCurrencyLedger
} from '../meta';
import { createCoatingItem } from '../finishes';
import { MetaSave } from '../../types';

function makeBaseSave(overrides: Partial<MetaSave> = {}): MetaSave {
  const base = resetMetaSave();
  return { ...base, ...overrides };
}

describe('Save parsing & security (H3, H4, M17)', () => {
  it('drops prototype-pollution keys across unlocked tables and items', () => {
    const crafted = JSON.stringify({
      version: 1,
      shards: 500,
      selectedVessel: 'constructor',
      selectedWeapon: 'toString',
      selectedCore: 'valueOf',
      selectedSector: '__proto__',
      unlockedVessels: ['vesper', 'constructor', 'toString'],
      unlockedWeapons: ['pulse_lance', 'constructor'],
      unlockedCores: ['deflector', 'hasOwnProperty'],
      unlockedModules: ['kinetic_shield', 'constructor'],
      unlockedSectors: ['proving', 'constructor'],
      coatings: [
        { uid: 'c_valid_1', finishId: 'constructor', seed: 10, floatVal: 0.12, striker: false, kills: 0, acquiredAt: 1 },
        { uid: 'c_valid_2', finishId: 'case_hardened', seed: 661, floatVal: 0.004, striker: true, kills: 7, acquiredAt: 2 }
      ],
      effectItems: [
        { uid: 'fx_bad', slot: 'trail', effectId: 'constructor', seed: 1, floatVal: 0.2, striker: false, statCount: 0, acquiredAt: 1 }
      ]
    });

    const parsed = parseMetaSaveJson(crafted)!;
    expect(parsed).not.toBeNull();
    expect(parsed.selectedVessel).toBe('vesper');
    expect(parsed.selectedWeapon).toBe('pulse_lance');
    expect(parsed.selectedCore).toBe('deflector');
    expect(parsed.selectedSector).toBe('proving');
    expect(parsed.unlockedVessels).toEqual(['vesper']);
    expect(parsed.unlockedWeapons).toEqual(['pulse_lance']);
    expect(parsed.unlockedCores).toEqual(['deflector']);
    expect(parsed.unlockedModules).not.toContain('constructor');
    expect(parsed.unlockedSectors).toEqual(['proving', 'drift']);
    expect(parsed.coatings.some((c) => (c.finishId as string) === 'constructor')).toBe(false);
    expect(parsed.coatings.some((c) => c.uid === 'c_valid_2')).toBe(true);
    expect(parsed.effectItems.some((e) => (e.effectId as string) === 'constructor')).toBe(false);
  });

  it('rejects XSS uids, strips unknown properties, and recomputes specialTag', () => {
    const crafted = JSON.stringify({
      version: 1,
      shards: 0,
      unlockedVessels: ['vesper'],
      coatings: [
        {
          uid: '"><img src=x onerror=alert(1)>',
          finishId: 'case_hardened',
          seed: 661,
          floatVal: 0.05,
          striker: false,
          kills: 0,
          specialTag: '<script>alert(1)</script>',
          acquiredAt: 100
        },
        {
          uid: 'c_safe_123',
          finishId: 'case_hardened',
          seed: 661,
          floatVal: 0.005,
          striker: false,
          kills: 0,
          specialTag: '<script>evil()</script>',
          extraPayload: 'drop_me',
          acquiredAt: 200
        }
      ]
    });

    const parsed = parseMetaSaveJson(crafted)!;
    expect(parsed.coatings.some((c) => c.uid.includes('<'))).toBe(false);
    const safeItem = parsed.coatings.find((c) => c.uid === 'c_safe_123')!;
    expect(safeItem).toBeDefined();
    expect(safeItem.specialTag).toBe('0.00× low float · Cobalt Core 92%');
    expect('extraPayload' in safeItem).toBe(false);
  });

  it('sanitizes bestScoreBySector and marks imported backup saves to skip leaderboard catchup', () => {
    const dirty = makeBaseSave({
      bestScore: 999999,
      bestScoreBySector: {
        proving: 12345.9,
        overall: 99999999,
        drift: Number.NaN,
        bogus: 4444
      } as unknown as Record<string, number>
    });
    const code = exportSaveCode(dirty);
    const current = makeBaseSave({ resetEpoch: 2 });
    const imported = importSaveCode(code, current)!;

    expect(imported).not.toBeNull();
    expect(imported.bestScoreBySector).toEqual({ proving: 12345 });
    expect('overall' in imported.bestScoreBySector).toBe(false);
    expect('bogus' in imported.bestScoreBySector).toBe(false);
    expect(imported.skipLeaderboardCatchup).toBe(true);
    expect(imported.resetEpoch).toBe(3);
  });
});

describe('iCloud merge, reset epochs & ad-boost rollover (M15, M16, L29)', () => {
  it('prefers a wiped save with a higher resetEpoch over an older high-progress iCloud save', () => {
    const oldRich = makeBaseSave({
      shards: 50000,
      totalKills: 9000,
      totalRuns: 80,
      resetEpoch: 0,
      saveRevision: 200
    });
    const wiped = resetMetaSave(oldRich);
    expect(wiped.resetEpoch).toBe(1);

    const mergedA = mergeSaves(wiped, oldRich);
    const mergedB = mergeSaves(oldRich, wiped);
    expect(mergedA.shards).toBe(0);
    expect(mergedA.resetEpoch).toBe(1);
    expect(mergedB.shards).toBe(0);
    expect(mergedB.resetEpoch).toBe(1);
  });

  it('merges unlocks, stats, and inventories across devices without losing items or resurrecting scrapped ones', () => {
    const itemShared = createCoatingItem('case_hardened', 661, 0.04, false);
    const itemDeviceA = createCoatingItem('doppler', 980, 0.02, true);
    const itemDeviceB = createCoatingItem('fade', 42, 0.05, false);

    const devA = makeBaseSave({
      shards: 1200,
      totalKills: 400,
      bestScoreBySector: { proving: 18000 },
      unlockedVessels: ['vesper', 'aegis'],
      coatings: [makeBaseSave().coatings[0], itemShared, itemDeviceA],
      saveRevision: 12,
      savedAt: 1000
    });
    const devB = makeBaseSave({
      shards: 900,
      totalKills: 650,
      bestScoreBySector: { drift: 25000 },
      unlockedVessels: ['vesper', 'reaper'],
      coatings: [makeBaseSave().coatings[0], itemShared, itemDeviceB],
      saveRevision: 10,
      // Future device clock should NOT let lower-revision devB override devA's revision-owned fields!
      savedAt: Date.now() + 86_400_000 * 365
    });

    // Scrap itemShared on devA (records tombstone in deletedUids)
    const gained = scrapCoating(devA, itemShared.uid);
    expect(gained).toBeGreaterThan(0);

    const merged = mergeSaves(devA, devB);
    expect(merged.unlockedVessels).toContain('aegis');
    expect(merged.unlockedVessels).toContain('reaper');
    expect(merged.totalKills).toBe(650);
    expect(merged.bestScoreBySector).toEqual({ proving: 18000, drift: 25000 });
    expect(merged.coatings.some((c) => c.uid === itemDeviceA.uid)).toBe(true);
    expect(merged.coatings.some((c) => c.uid === itemDeviceB.uid)).toBe(true);
    expect(merged.coatings.some((c) => c.uid === itemShared.uid)).toBe(false);
    // devA has higher saveRevision so its active preferences win despite devB's future clock
    expect(merged.saveRevision).toBe(devA.saveRevision);
  });

  it('reconciles offline purchases and earnings across two devices without free ships or lost shards (R2)', () => {
    // Both devices start synced at 5,000 shards, 1 salvage key, 1 salvage crate
    const synced = makeBaseSave({ shards: 5000, keys: 1, standardCrates: 1 });
    synced.currencyLedger = undefined;
    syncCurrencyLedger(synced, 'base');

    const devA: MetaSave = JSON.parse(JSON.stringify(synced));
    const devB: MetaSave = JSON.parse(JSON.stringify(synced));

    // Device A saves 5 times (higher revision), earning +500 shards and +2 salvage crates
    for (let i = 0; i < 5; i++) {
      devA.shards += 100;
      if (i < 2) devA.standardCrates += 1;
      persistMetaSave(devA, { syncCloud: false, deviceId: 'dev_A' });
    }

    // Device B saves only twice (lower revision), buying a 4,000-shard ship and earning +9,000 shards + 1 key
    devB.shards -= 4000;
    devB.unlockedVessels.push('aegis');
    persistMetaSave(devB, { syncCloud: false, deviceId: 'dev_B' });

    devB.shards += 9000;
    devB.keys += 1;
    persistMetaSave(devB, { syncCloud: false, deviceId: 'dev_B' });

    const mergedAB = mergeSaves(devA, devB);
    const mergedBA = mergeSaves(devB, devA);

    // Expected: 5000 + 500 (A) - 4000 (B ship) + 9000 (B runs) = 10,500 shards
    expect(mergedAB.unlockedVessels).toContain('aegis');
    expect(mergedAB.shards).toBe(10500);
    expect(mergedAB.keys).toBe(2);
    expect(mergedAB.standardCrates).toBe(3);

    // Merge must be commutative!
    expect(mergedBA.shards).toBe(mergedAB.shards);
    expect(mergedBA.keys).toBe(mergedAB.keys);
    expect(mergedBA.standardCrates).toBe(mergedAB.standardCrates);
  });

  it('preserves balances across more than 30 device installs in the currency ledger (S4)', () => {
    const save = makeBaseSave({ shards: 0 });
    save.currencyLedger = undefined;
    syncCurrencyLedger(save, 'base');

    for (let i = 0; i < 35; i++) {
      save.shards += 100;
      persistMetaSave(save, { syncCloud: false, deviceId: `dev_${i}` });
    }

    const reparsed = parseMetaSaveJson(JSON.stringify(save))!;
    const merged = mergeSaves(reparsed, reparsed);
    expect(merged.shards).toBe(3500);
  });

  it('remembers more than 260 scrapped item tombstones so old items never resurrect on sync (R4)', () => {
    const synced = makeBaseSave();
    const extraItems = Array.from({ length: 270 }, (_, i) => {
      const c = createCoatingItem('case_hardened', i % 1000, 0.25, false);
      c.uid = `c_bulk_${i}`;
      return c;
    });
    synced.coatings.push(...extraItems);

    const devA: MetaSave = JSON.parse(JSON.stringify(synced));
    const devB: MetaSave = JSON.parse(JSON.stringify(synced));

    // Scrap all 270 items on devA while devB is offline
    for (const item of extraItems) {
      expect(scrapCoating(devA, item.uid)).toBeGreaterThan(0);
    }

    const merged = mergeSaves(devA, devB);
    expect(merged.coatings.length).toBe(1); // Only starter coating remains
    expect(merged.deletedUids?.length).toBe(270);
  });

  it('blocks 1-day clock rollback while self-healing far-future dates by the next day (L29, R8)', () => {
    const today = new Date(2026, 11, 9, 12, 0, 0);
    const tomorrow = new Date(2026, 11, 10, 12, 0, 0);

    // 1 day ahead (rolling clock back 1 day): stays blocked today
    const rollback = makeBaseSave({
      adBoostDayKey: '2026-12-10',
      adBoostsUsedToday: MAX_AD_BOOSTS_PER_DAY
    });
    expect(getRemainingAdBoostsToday(rollback, today)).toBe(0);
    expect(rollback.adBoostDayKey).toBe('2026-12-10');

    // Far-future date (e.g., clock was set to 2099): STILL blocked today (no free cheat),
    // but adBoostDayKey self-heals to today so tomorrow unlocks cleanly instead of locking until 2099!
    const farFuture = makeBaseSave({
      adBoostDayKey: '2099-12-31',
      adBoostsUsedToday: MAX_AD_BOOSTS_PER_DAY
    });
    expect(getRemainingAdBoostsToday(farFuture, today)).toBe(0);
    expect(farFuture.adBoostDayKey).toBe('2026-12-09');
    expect(getRemainingAdBoostsToday(farFuture, tomorrow)).toBe(MAX_AD_BOOSTS_PER_DAY);

    const pastSave = makeBaseSave({
      adBoostDayKey: '2020-01-01',
      adBoostsUsedToday: MAX_AD_BOOSTS_PER_DAY
    });
    expect(getRemainingAdBoostsToday(pastSave, today)).toBe(MAX_AD_BOOSTS_PER_DAY);
  });
});

describe('Save ids: saves from different origins are blended, never replaced', () => {
  const skin = (uid: string, finish: 'case_hardened' | 'doppler' | 'fade' = 'doppler') => {
    const c = createCoatingItem(finish, 123, 0.2, false);
    c.uid = uid;
    return c;
  };
  const uids = (s: MetaSave) => s.coatings.map((c) => c.uid).sort();

  it('gives every new save its own id, and keeps it through a Reset', () => {
    const a = makeBaseSave();
    const b = makeBaseSave();
    expect(a.saveLineageId).toBeTruthy();
    expect(a.saveLineageId).not.toBe(b.saveLineageId);
    const wiped = resetMetaSave(a);
    expect(wiped.saveLineageId).toBe(a.saveLineageId);
    expect(wiped.resetEpoch).toBe((a.resetEpoch ?? 0) + 1);
  });

  it('a leftover save that was reset more often cannot replace the skins of the account that signs in', () => {
    // Leftover save on the device: someone else's, reset twice more, with one skin
    const leftover = makeBaseSave({ resetEpoch: 3 });
    leftover.coatings.push(skin('c_leftover_1', 'fade'));
    // The account that signs in: never reset, three skins in iCloud
    const newcomer = makeBaseSave({ resetEpoch: 1, unlockedVessels: ['vesper', 'aegis'] });
    newcomer.coatings.push(skin('c_new_1'), skin('c_new_2'), skin('c_new_3'));

    const onDevice = mergeSaves(leftover, newcomer);
    const reversed = mergeSaves(newcomer, leftover);
    for (const merged of [onDevice, reversed]) {
      expect(uids(merged)).toEqual(expect.arrayContaining(['c_new_1', 'c_new_2', 'c_new_3', 'c_leftover_1']));
      expect(merged.unlockedVessels).toContain('aegis');
      expect(merged.resetEpoch).toBe(3);
      expect(merged.saveLineageId).toBe(leftover.saveLineageId);
    }

    // The newcomer's second device was offline with a skin that never reached iCloud.
    // It now receives the blended save and must keep that skin too.
    const secondDevice: MetaSave = JSON.parse(JSON.stringify(newcomer));
    secondDevice.coatings.push(skin('c_new_offline'));
    const onSecond = mergeSaves(secondDevice, onDevice);
    expect(uids(onSecond)).toEqual(
      expect.arrayContaining(['c_new_1', 'c_new_2', 'c_new_3', 'c_new_offline', 'c_leftover_1'])
    );
  });

  it('a higher-reset iCloud save from another account does not wipe what is on the device either', () => {
    const onDevice = makeBaseSave({ resetEpoch: 1 });
    onDevice.coatings.push(skin('c_device_1'));
    const otherCloud = makeBaseSave({ resetEpoch: 4 });
    otherCloud.coatings.push(skin('c_cloud_1'));

    const merged = mergeSaves(onDevice, otherCloud);
    expect(uids(merged)).toEqual(expect.arrayContaining(['c_device_1', 'c_cloud_1']));
    expect(merged.saveLineageId).toBe(otherCloud.saveLineageId);
  });

  it('a Reset still wipes the same save on the other device, and a Restore still wins', () => {
    const phone = makeBaseSave({ shards: 4000 });
    phone.coatings.push(skin('c_mine_1'));
    const tablet: MetaSave = JSON.parse(JSON.stringify(phone));

    const wiped = resetMetaSave(phone);
    expect(uids(mergeSaves(tablet, wiped))).toEqual(uids(wiped));
    expect(uids(mergeSaves(wiped, tablet))).toEqual(uids(wiped));

    // Restore a backup made on a different save: it takes over this save's id and replaces the tablet's copy
    const backupSource = makeBaseSave();
    backupSource.coatings.push(skin('c_backup_1', 'case_hardened'));
    const restored = importSaveCode(exportSaveCode(backupSource), phone)!;
    expect(restored.saveLineageId).toBe(phone.saveLineageId);
    const tabletAfter = mergeSaves(tablet, restored);
    expect(uids(tabletAfter)).toContain('c_backup_1');
    expect(uids(tabletAfter)).not.toContain('c_mine_1');
  });

  it('settles on the same id and reset count whatever order the saves arrive in', () => {
    const a = makeBaseSave({ resetEpoch: 1 });
    const b = makeBaseSave({ resetEpoch: 1 });
    const c = makeBaseSave({ resetEpoch: 2 });
    a.coatings.push(skin('c_a'));
    b.coatings.push(skin('c_b'));
    c.coatings.push(skin('c_c'));

    const orders = [
      mergeSaves(mergeSaves(a, b), c),
      mergeSaves(mergeSaves(c, a), b),
      mergeSaves(b, mergeSaves(c, a)),
      mergeSaves(mergeSaves(b, c), a)
    ];
    for (const m of orders) {
      expect(m.saveLineageId).toBe(c.saveLineageId);
      expect(m.resetEpoch).toBe(2);
      expect(uids(m)).toEqual(expect.arrayContaining(['c_a', 'c_b', 'c_c']));
    }
    const ab = mergeSaves(a, b);
    expect(ab.saveLineageId).toBe(mergeSaves(b, a).saveLineageId);
    // Merging the same pair again changes nothing
    expect(JSON.stringify(mergeSaves(ab, b))).toBe(JSON.stringify(ab));
  });

  it('a save written before ids existed is blended, and a crafted id is dropped', () => {
    const old = makeBaseSave({ resetEpoch: 0 });
    old.coatings.push(skin('c_old_1'));
    const rawOld = JSON.parse(JSON.stringify(old));
    delete rawOld.saveLineageId;
    const parsedOld = parseMetaSaveJson(JSON.stringify(rawOld))!;
    expect(parsedOld.saveLineageId).toBeUndefined();

    const current = makeBaseSave({ resetEpoch: 2 });
    current.coatings.push(skin('c_cur_1'));
    const merged = mergeSaves(current, parsedOld);
    expect(uids(merged)).toEqual(expect.arrayContaining(['c_old_1', 'c_cur_1']));
    expect(merged.saveLineageId).toBe(current.saveLineageId);

    const crafted = { ...rawOld, saveLineageId: '"><img src=x onerror=alert(1)>' };
    expect(parseMetaSaveJson(JSON.stringify(crafted))!.saveLineageId).toBeUndefined();
  });
});
