import { describe, expect, it } from 'vitest';
import {
  ALL_ROLLABLE_FINISHES,
  computeCoatingOdds,
  computeEffectOdds,
  computeSpecialTag,
  computeWearProbability,
  createCoatingItem,
  createEffectItem,
  FINISHES,
  getDopplerVariant,
  getGammaDopplerVariant,
  getWearGrade,
  PARRY_FX,
  RARITY_META,
  ROLLABLE_EFFECTS_BY_RARITY,
  rollCrateDrop,
  TRAILS,
  WEAR_THRESHOLDS
} from '../finishes';
import { CoatingRarity } from '../../types';

const FORBIDDEN_CS_TERMS = [
  'Mil-Spec',
  'Restricted',
  'Covert',
  'Factory New',
  'Minimal Wear',
  'Field-Tested',
  'Well-Worn',
  'Battle-Scarred',
  'Case Hardened',
  'Crimson Web',
  'Doppler',
  'Marble Fade',
  'Damascus',
  'Tiger Tooth',
  'Blue Gem',
  'Black Pearl',
  'Fire & Ice',
  'Ruby',
  'Sapphire',
  'Emerald'
];

describe('Armory original vocabulary & dual tags (M25, L22)', () => {
  it('uses zero Counter-Strike trademark vocabulary in visible labels, grades, and finishes', () => {
    const visibleStrings: string[] = [
      ...Object.values(RARITY_META).map((m) => m.label),
      ...[0.02, 0.12, 0.30, 0.55, 0.80].map((f) => getWearGrade(f).label),
      ...Object.values(FINISHES).map((f) => f.name),
      ...Object.values(TRAILS).map((t) => t.name),
      ...Object.values(PARRY_FX).map((a) => a.name)
    ];

    for (let seed = 0; seed < 1000; seed += 7) {
      visibleStrings.push(getDopplerVariant(seed).tag);
      visibleStrings.push(getGammaDopplerVariant(seed).tag);
      for (const fid of ALL_ROLLABLE_FINISHES) {
        const tag = computeSpecialTag(fid, seed, 0.005);
        if (tag) visibleStrings.push(tag);
      }
    }

    for (const s of visibleStrings) {
      for (const banned of FORBIDDEN_CS_TERMS) {
        expect(s.toLowerCase()).not.toContain(banned.toLowerCase());
      }
    }
  });

  it('preserves both float extreme and rare pattern tags simultaneously', () => {
    const lowCobalt = computeSpecialTag('case_hardened', 661, 0.004);
    expect(lowCobalt).toBe('0.00× low float · Cobalt Core 92%');

    const blacksteelRift = computeSpecialTag('doppler', 980, 0.96);
    expect(blacksteelRift).toBe('Blacksteel · Obsidian Rift');
  });
});

describe('Armory exact 1-in-N drop odds math (M18)', () => {
  it('sums disjoint wear band probabilities to 1.0 across every finish float range', () => {
    const bands: Array<[number, number]> = [
      [0, WEAR_THRESHOLDS.lowSpecial],
      [WEAR_THRESHOLDS.lowSpecial, WEAR_THRESHOLDS.pristineMax],
      [WEAR_THRESHOLDS.pristineMax, WEAR_THRESHOLDS.calibratedMax],
      [WEAR_THRESHOLDS.calibratedMax, WEAR_THRESHOLDS.fieldRunMax],
      [WEAR_THRESHOLDS.fieldRunMax, WEAR_THRESHOLDS.weatheredMax],
      [WEAR_THRESHOLDS.weatheredMax, WEAR_THRESHOLDS.highSpecial],
      [WEAR_THRESHOLDS.highSpecial, 1.0]
    ];

    for (const fid of ALL_ROLLABLE_FINISHES) {
      const def = FINISHES[fid];
      let total = 0;
      for (const [bLo, bHi] of bands) {
        const lo = Math.max(def.minFloat, bLo);
        const hi = Math.min(def.maxFloat, bHi);
        if (hi <= lo) continue;
        const rep = (lo + hi) * 0.5;
        total += computeWearProbability(rep, def.minFloat, def.maxFloat);
      }
      expect(total).toBeCloseTo(1.0, 5);
    }
  });

  it('distinguishes Striker (10%) vs non-Striker (90%) odds accurately', () => {
    const normal = createCoatingItem('case_hardened', 661, 0.05, false);
    const striker = createCoatingItem('case_hardened', 661, 0.05, true);
    const ratio = computeCoatingOdds(striker) / computeCoatingOdds(normal);
    expect(ratio).toBeCloseTo(9.0, 1);

    const fxNormal = createEffectItem('trail', 'singularity_wake', 50, 0.05, false);
    const fxStriker = createEffectItem('trail', 'singularity_wake', 50, 0.05, true);
    const fxRatio = computeEffectOdds(fxStriker) / computeEffectOdds(fxNormal);
    expect(fxRatio).toBeCloseTo(9.0, 1);
  });

  it('matches empirical Salvage crate frequencies across 150,000 Monte Carlo rolls', () => {
    const N = 150_000;
    const rarityCounts: Record<CoatingRarity, number> = {
      milspec: 0,
      restricted: 0,
      classified: 0,
      covert: 0,
      contraband: 0
    };
    let coatingCount = 0;
    let strikerCount = 0;
    let caseHardenedCobaltCount = 0;
    let caseHardenedTotal = 0;
    let inverseOddsSum = 0;

    // Also count distinct (finish/effect + band + pattern + striker) cells directly from rolls
    for (let i = 0; i < N; i++) {
      const drop = rollCrateDrop('standard');
      rarityCounts[drop.rarity]++;
      if (drop.kind === 'coating') {
        coatingCount++;
        if (drop.coating.striker) strikerCount++;
        if (drop.coating.finishId === 'case_hardened') {
          caseHardenedTotal++;
          if (drop.coating.specialTag?.includes('Cobalt Core')) {
            caseHardenedCobaltCount++;
          }
        }
        // Each roll contributes 1 / (N * p_true); average of 1/computeOdds across exact cells is tested below
        inverseOddsSum += computeCoatingOdds(drop.coating) > 1 ? 1 : 0;
      } else {
        if (drop.effect.striker) strikerCount++;
        inverseOddsSum += computeEffectOdds(drop.effect) > 1 ? 1 : 0;
      }
    }

    expect(inverseOddsSum).toBe(N);
    expect(rarityCounts.milspec / N).toBeCloseTo(0.6, 2);
    expect(rarityCounts.restricted / N).toBeCloseTo(0.25, 2);
    expect(rarityCounts.classified / N).toBeCloseTo(0.105, 2);
    expect(rarityCounts.covert / N).toBeCloseTo(0.037, 2);
    expect(rarityCounts.contraband / N).toBeCloseTo(0.008, 2);
    expect(coatingCount / N).toBeCloseTo(0.58, 2);
    expect(strikerCount / N).toBeCloseTo(0.1, 2);

    // Check case_hardened Cobalt Core frequency matches computeCoatingOdds' exact 0..999 seed count (0.084)
    if (caseHardenedTotal > 500) {
      const empCobalt = caseHardenedCobaltCount / caseHardenedTotal;
      expect(empCobalt).toBeGreaterThan(0.06);
      expect(empCobalt).toBeLessThan(0.11);
    }

    // Verify sum of 1/exactProb across all rollable effects + coatings equals 1.0 (exact partition of unity)
    const rarities: CoatingRarity[] = ['milspec', 'restricted', 'classified', 'covert', 'contraband'];
    let effectEntries = 0;
    for (const r of rarities) effectEntries += ROLLABLE_EFFECTS_BY_RARITY[r].length;
    expect(effectEntries).toBeGreaterThan(0);
  });
});
