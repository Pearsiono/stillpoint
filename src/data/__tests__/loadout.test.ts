import { describe, expect, it } from 'vitest';
import {
  BASE_LOADOUT_POINTS,
  canToggleModule,
  getLoadoutBudget,
  getModuleConflictReason
} from '../loadout';
import { ModuleId } from '../../types';

describe('Pick-10 Loadout budget & module conflicts (L11)', () => {
  it('computes capacity bonuses from negative-cost Risk Traits', () => {
    const base = getLoadoutBudget(['kinetic_shield', 'point_blank']);
    expect(base.capacity).toBe(BASE_LOADOUT_POINTS);
    expect(base.used).toBe(4);
    expect(base.remaining).toBe(6);

    const withRisk = getLoadoutBudget(['risk_glass', 'risk_drain', 'risk_strict']);
    expect(withRisk.bonus).toBe(6);
    expect(withRisk.capacity).toBe(BASE_LOADOUT_POINTS + 6);
    expect(withRisk.used).toBe(0);
    expect(withRisk.remaining).toBe(BASE_LOADOUT_POINTS + 6);
  });

  it('blocks mutually exclusive Siphon Chassis and shield modules in both directions', () => {
    const withBarrier: ModuleId[] = ['kinetic_shield'];
    expect(getModuleConflictReason(withBarrier, 'blood_pact')).toContain('shield');
    expect(canToggleModule(withBarrier, 'blood_pact').ok).toBe(false);

    const withEmp: ModuleId[] = ['emp_shell'];
    expect(getModuleConflictReason(withEmp, 'blood_pact')).toContain('shield');
    expect(canToggleModule(withEmp, 'blood_pact').ok).toBe(false);

    const withSiphon: ModuleId[] = ['blood_pact'];
    expect(getModuleConflictReason(withSiphon, 'kinetic_shield')).toContain('Siphon Chassis');
    expect(canToggleModule(withSiphon, 'kinetic_shield').ok).toBe(false);
    expect(canToggleModule(withSiphon, 'emp_shell').ok).toBe(false);

    // Unequipping Siphon Chassis itself is always permitted
    expect(canToggleModule(withSiphon, 'blood_pact').ok).toBe(true);
  });
});
