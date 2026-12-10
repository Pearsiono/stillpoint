import { DRAFT_CURSE_IDS, DRAFT_CURSES, RELIC_IDS, RELICS } from './builds';
import {
  PactId,
  PassiveDef,
  PassiveId,
  PlayerState,
  UpgradeChoice,
  VesselId,
  WeaponDef,
  WeaponId
} from '../types';

export const MAX_WEAPON_SLOTS = 4;
export const MAX_PASSIVE_SLOTS = 4;

export const PACTS: Record<
  PactId,
  { id: PactId; name: string; trade: string; accent: string }
> = {
  bloodlust: {
    id: 'bloodlust',
    name: 'Bloodlust',
    trade: '+32% DMG, faster foes',
    accent: '#ff3b5c'
  },
  glass_cannon: {
    id: 'glass_cannon',
    name: 'Fracture',
    trade: '+40% slow-mo DMG, -20% HP',
    accent: '#ff7a1a'
  },
  bullet_magnet: {
    id: 'bullet_magnet',
    name: 'Overdrive',
    trade: '+75% graze, +22% enemy shot speed',
    accent: '#d96bff'
  },
  greed: {
    id: 'greed',
    name: 'Avarice',
    trade: '+60% shards, more elites',
    accent: '#f6c453'
  },
  chronos: {
    id: 'chronos',
    name: 'Chronos',
    trade: '+35% max focus & +25% charge, -10% speed',
    accent: '#4cb5ab'
  },
  berserker: {
    id: 'berserker',
    name: 'Fury',
    trade: '+28% fire rate, +20% damage taken',
    accent: '#e0632b'
  },
  colossus: {
    id: 'colossus',
    name: 'Colossus',
    trade: '+35% area, +25% foes',
    accent: '#7bf7ff'
  },
  execution: {
    id: 'execution',
    name: 'Reaper',
    trade: '+20% crit, no heal drops & -40% healing',
    accent: '#d94842'
  }
};

export const PACT_IDS = Object.keys(PACTS) as PactId[];

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pulse_lance: {
    id: 'pulse_lance',
    name: 'Pulse Lance',
    evolvedName: 'Singularity Rail',
    catalystPassive: 'chrono_capacitor',
    accent: '#22e6ff',
    shortDesc: 'Auto-bolts that become a piercing railbeam in slow-mo',
    stillpointShort: 'Piercing Chrono Railbeam',
    evolvedShort: 'Twin rails tear pulling gravity rifts',
    maxLevel: 5,
    unlockCost: 0
  },
  halo_blades: {
    id: 'halo_blades',
    name: 'Halo Sawblades',
    evolvedName: 'Eclipse Gyro',
    catalystPassive: 'kinetic_thrusters',
    accent: '#4effb4',
    shortDesc: 'Orbiting saws that widen and accelerate in slow-mo',
    stillpointShort: 'Wide high-RPM shredder ring',
    evolvedShort: 'Dual solar rings launch homing razor flares',
    maxLevel: 5,
    unlockCost: 80
  },
  arc_tether: {
    id: 'arc_tether',
    name: 'Arc Tether',
    evolvedName: 'Tesla Lattice',
    catalystPassive: 'flux_coil',
    accent: '#6fa8ff',
    shortDesc: 'Chain lightning that jumps to 3 extra foes in slow-mo',
    stillpointShort: 'Rapid +3 chain high-voltage arcs',
    evolvedShort: 'Kills discharge secondary chain lightning',
    maxLevel: 5,
    unlockCost: 95
  },
  prism_drones: {
    id: 'prism_drones',
    name: 'Prism Drones',
    evolvedName: 'Seraphim Array',
    catalystPassive: 'aether_lens',
    accent: '#7bf7ff',
    shortDesc: 'Orbiting drones that fire split beams in slow-mo',
    stillpointShort: 'Twin-split refraction beams',
    evolvedShort: 'Six drones with periodic shield recharge',
    maxLevel: 5,
    unlockCost: 210
  },
  void_mortars: {
    id: 'void_mortars',
    name: 'Void Mortars',
    evolvedName: 'Event Horizon',
    catalystPassive: 'singularity_core',
    accent: '#b97aff',
    shortDesc: 'Plasma craters that pull enemies inward in slow-mo',
    stillpointShort: 'Pulls foes, detonates on resume',
    evolvedShort: 'Black holes convert enemy shots into XP',
    maxLevel: 5,
    unlockCost: 255
  },
  phase_daggers: {
    id: 'phase_daggers',
    name: 'Phase Daggers',
    evolvedName: 'Phantom Barrage',
    catalystPassive: 'graze_conduit',
    accent: '#ff66e5',
    shortDesc: 'Trail blades that recall toward elites in slow-mo',
    stillpointShort: 'Recalls all knives at elites',
    evolvedShort: 'Grazes spawn daggers and execute under 20% HP',
    maxLevel: 5,
    unlockCost: 145
  },
  chrono_scythe: {
    id: 'chrono_scythe',
    name: 'Chrono Scythe',
    evolvedName: 'Reaper Eclipse',
    catalystPassive: 'momentum_edge',
    accent: '#ff5c8a',
    shortDesc: 'Boomerang arcs that lock in place shredding waves in slow-mo',
    stillpointShort: 'Hovers mid-air shredding hostiles',
    evolvedShort: 'Three crimson saws carve dense waves',
    maxLevel: 5,
    unlockCost: 120
  },
  ricochet_shard: {
    id: 'ricochet_shard',
    name: 'Ricochet Shard',
    evolvedName: 'Kaleidoscope',
    catalystPassive: 'echo_chamber',
    accent: '#5ce1e6',
    shortDesc: 'Bouncing needles that split on hit in slow-mo',
    stillpointShort: 'Fractures into 2 shards per bounce',
    evolvedShort: 'Multi-bounce shards flood the arena',
    maxLevel: 5,
    unlockCost: 110
  },
  nova_pulse: {
    id: 'nova_pulse',
    name: 'Nova Pulse',
    evolvedName: 'Supernova Heart',
    catalystPassive: 'reactive_plating',
    accent: '#ff9f43',
    shortDesc: 'Shockwave aura that detonates outward on resume',
    stillpointShort: 'Wide knockback blast on touch-down',
    evolvedShort: 'Wide thermal waves crush nearby swarms',
    maxLevel: 5,
    unlockCost: 130
  },
  rail_turret: {
    id: 'rail_turret',
    name: 'Rail Pylons',
    evolvedName: 'Obelisk Network',
    catalystPassive: 'overclock_core',
    accent: '#f6c453',
    shortDesc: 'Deploys pylons that link with laser tripwires in slow-mo',
    stillpointShort: 'Links pylons with lethal beams',
    evolvedShort: 'High-voltage laser web links up to 5 pylons',
    maxLevel: 5,
    unlockCost: 225
  },
  frost_nova: {
    id: 'frost_nova',
    name: 'Cryo Ring',
    evolvedName: 'Absolute Zero',
    catalystPassive: 'cryo_core',
    accent: '#7ee8ff',
    shortDesc: 'Chills enemies and shatters frozen foes in slow-mo',
    stillpointShort: 'Shatters chilled foes into ice spikes',
    evolvedShort: 'Deep-freeze shockwaves shatter waves on contact',
    maxLevel: 5,
    unlockCost: 160
  },
  swarm_missiles: {
    id: 'swarm_missiles',
    name: 'Swarm Missiles',
    evolvedName: 'Valkyrie Salvo',
    catalystPassive: 'targeting_array',
    accent: '#ff7b47',
    shortDesc: 'Paints lock-ons in slow-mo and launches salvo on resume',
    stillpointShort: 'Launches painted missile swarm on resume',
    evolvedShort: 'Continuous warhead barrage shreds bosses',
    maxLevel: 5,
    unlockCost: 275
  },
  grav_flail: {
    id: 'grav_flail',
    name: 'Gravity Flail',
    evolvedName: 'Astral Wrecking Ball',
    catalystPassive: 'heavy_frame',
    accent: '#e08538',
    shortDesc: 'Tethered heavy wrecking orb that crushes waves in wide arcs',
    stillpointShort: 'High-speed crushing orbit slam',
    evolvedShort: 'Twin golden flails leave shock craters on impact',
    maxLevel: 5,
    unlockCost: 240
  },
  acid_sprayer: {
    id: 'acid_sprayer',
    name: 'Caustic Jet',
    evolvedName: 'Blight Torrent',
    catalystPassive: 'corrosive_vat',
    accent: '#78d65c',
    shortDesc: 'Sprays corrosive acid globs that leave melt puddles (+25% dmg taken)',
    stillpointShort: 'Long-range pressurized corrosive spray',
    evolvedShort: 'Corroded foes burst into acid clouds on death',
    maxLevel: 5,
    unlockCost: 175
  },
  mirror_beam: {
    id: 'mirror_beam',
    name: 'Helios Prism',
    evolvedName: 'Solar Cathedral',
    catalystPassive: 'optic_relay',
    accent: '#f0bc42',
    shortDesc: 'Bouncing laser beam that refracts into 3 beams in slow-mo',
    stillpointShort: 'Tri-way refraction laser fan',
    evolvedShort: 'Five-way golden prism rays scorch the arena',
    maxLevel: 5,
    unlockCost: 290
  },
  shatter_mine: {
    id: 'shatter_mine',
    name: 'Seeker Mines',
    evolvedName: 'Cluster Swarm',
    catalystPassive: 'blast_capacitor',
    accent: '#e0533c',
    shortDesc: 'Drifting proximity mines that detonate at double radius in slow-mo',
    stillpointShort: 'Detonates all mines at 2× blast radius',
    evolvedShort: 'Mines burst into 3 homing cluster sub-munitions',
    maxLevel: 5,
    unlockCost: 190
  }
};

export const WEAPON_ORDER: WeaponId[] = [
  'pulse_lance',
  'halo_blades',
  'arc_tether',
  'ricochet_shard',
  'chrono_scythe',
  'nova_pulse',
  'phase_daggers',
  'frost_nova',
  'acid_sprayer',
  'shatter_mine',
  'prism_drones',
  'rail_turret',
  'grav_flail',
  'void_mortars',
  'swarm_missiles',
  'mirror_beam'
];

export const PASSIVES: Record<PassiveId, PassiveDef> = {
  chrono_capacitor: {
    id: 'chrono_capacitor',
    name: 'Chrono Capacitor',
    pairsWith: 'pulse_lance',
    accent: '#22e6ff',
    shortStat: '+18 max focus, -10% drain',
    maxLevel: 5
  },
  kinetic_thrusters: {
    id: 'kinetic_thrusters',
    name: 'Kinetic Thrusters',
    pairsWith: 'halo_blades',
    accent: '#4effb4',
    shortStat: '+9% speed, +16% charge rate',
    maxLevel: 5
  },
  flux_coil: {
    id: 'flux_coil',
    name: 'Flux Coil',
    pairsWith: 'arc_tether',
    accent: '#6fa8ff',
    shortStat: '+11% fire rate, -10% core cooldown',
    maxLevel: 5
  },
  aether_lens: {
    id: 'aether_lens',
    name: 'Aether Lens',
    pairsWith: 'prism_drones',
    accent: '#7bf7ff',
    shortStat: '+16% weapon and core area',
    maxLevel: 5
  },
  singularity_core: {
    id: 'singularity_core',
    name: 'Singularity Core',
    pairsWith: 'void_mortars',
    accent: '#b97aff',
    shortStat: '+13% damage, +18% core damage',
    maxLevel: 5
  },
  graze_conduit: {
    id: 'graze_conduit',
    name: 'Graze Conduit',
    pairsWith: 'phase_daggers',
    accent: '#ff66e5',
    shortStat: '+14 graze radius, 12 grazes restore HP',
    maxLevel: 5
  },
  momentum_edge: {
    id: 'momentum_edge',
    name: 'Momentum Edge',
    pairsWith: 'chrono_scythe',
    accent: '#ff5c8a',
    shortStat: '+10% crit chance, +12% shot speed',
    maxLevel: 5
  },
  echo_chamber: {
    id: 'echo_chamber',
    name: 'Echo Chamber',
    pairsWith: 'ricochet_shard',
    accent: '#5ce1e6',
    shortStat: '+1 projectile every 2 levels',
    maxLevel: 5
  },
  reactive_plating: {
    id: 'reactive_plating',
    name: 'Reactive Plating',
    pairsWith: 'nova_pulse',
    accent: '#ff9f43',
    shortStat: '+1 armor, +14 max shield, faster shield regen',
    maxLevel: 5
  },
  overclock_core: {
    id: 'overclock_core',
    name: 'Overclock Core',
    pairsWith: 'rail_turret',
    accent: '#f6c453',
    shortStat: '+15% XP, +16% shard gain',
    maxLevel: 5
  },
  cryo_core: {
    id: 'cryo_core',
    name: 'Cryo Core',
    pairsWith: 'frost_nova',
    accent: '#7ee8ff',
    shortStat: '+18% damage to chilled foes',
    maxLevel: 5
  },
  targeting_array: {
    id: 'targeting_array',
    name: 'Targeting Array',
    pairsWith: 'swarm_missiles',
    accent: '#ff7b47',
    shortStat: '+15% boss & elite damage and tighter homing',
    maxLevel: 5
  },
  heavy_frame: {
    id: 'heavy_frame',
    name: 'Ballast Core',
    pairsWith: 'grav_flail',
    accent: '#e08538',
    shortStat: '+18 max HP, +1 armor',
    maxLevel: 5
  },
  corrosive_vat: {
    id: 'corrosive_vat',
    name: 'Acid Catalyst',
    pairsWith: 'acid_sprayer',
    accent: '#78d65c',
    shortStat: '+20% hazard damage and duration',
    maxLevel: 5
  },
  optic_relay: {
    id: 'optic_relay',
    name: 'Optic Relay',
    pairsWith: 'mirror_beam',
    accent: '#f0bc42',
    shortStat: '+14% beam width, +20% crit dmg, +4% crit',
    maxLevel: 5
  },
  blast_capacitor: {
    id: 'blast_capacitor',
    name: 'Detonator Coil',
    pairsWith: 'shatter_mine',
    accent: '#e0533c',
    shortStat: '+15% blast radius and AoE damage',
    maxLevel: 5
  }
};

export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];
export const PASSIVE_IDS = Object.keys(PASSIVES) as PassiveId[];

export function getEligibleEvolutions(player: PlayerState): WeaponId[] {
  const result: WeaponId[] = [];
  for (const w of player.weapons) {
    if (w.evolved || w.level < WEAPONS[w.id].maxLevel) continue;
    const cat = WEAPONS[w.id].catalystPassive;
    if (player.passives.some((p) => p.id === cat)) {
      result.push(w.id);
    }
  }
  return result;
}

export function generateUpgradeChoices(
  player: PlayerState,
  count = 3,
  preferEvolution = false,
  vesselId?: VesselId
): UpgradeChoice[] {
  const pool: Array<{ choice: UpgradeChoice; weight: number }> = [];

  const hasChillSource =
    vesselId === 'glacier' ||
    player.weapons.some((w) => w.id === 'frost_nova') ||
    player.modules.includes('cryo_shatter');
  const hasHazardSource =
    vesselId === 'nova' ||
    player.weapons.some(
      (w) =>
        w.id === 'acid_sprayer' ||
        w.id === 'void_mortars' ||
        w.id === 'pulse_lance' ||
        w.id === 'grav_flail'
    ) ||
    player.modules.includes('exit_vortex');
  const hasOrbitalSource = player.weapons.some(
    (w) =>
      w.id === 'halo_blades' ||
      w.id === 'prism_drones' ||
      w.id === 'rail_turret' ||
      w.id === 'chrono_scythe' ||
      w.id === 'grav_flail'
  );

  const evoIds = getEligibleEvolutions(player);
  for (const wid of evoIds) {
    const def = WEAPONS[wid];
    pool.push({
      weight: preferEvolution ? 120 : 28,
      choice: {
        kind: 'evolution',
        id: `evo:${wid}`,
        title: def.evolvedName,
        line: def.evolvedShort,
        accent: '#f6c453',
        iconKey: wid,
        weaponId: wid
      }
    });
  }

  for (const owned of player.weapons) {
    const def = WEAPONS[owned.id];
    if (owned.level < def.maxLevel) {
      const nextLv = owned.level + 1;
      const hasCatalyst = player.passives.some((p) => p.id === def.catalystPassive);
      pool.push({
        weight: nextLv === def.maxLevel && hasCatalyst ? 14.5 : 10.5,
        choice: {
          kind: 'weapon',
          id: `w:${owned.id}`,
          title: def.name,
          line: def.shortDesc,
          accent: def.accent,
          iconKey: owned.id,
          level: nextLv,
          maxLevel: def.maxLevel,
          weaponId: owned.id
        }
      });
    }
  }

  const maxWeaponSlots = player.modules.includes('specialist_lock') ? 2 : MAX_WEAPON_SLOTS;
  if (player.weapons.length < maxWeaponSlots) {
    for (const wid of WEAPON_IDS) {
      if (player.weapons.some((w) => w.id === wid)) continue;
      const def = WEAPONS[wid];
      const matchesPassive = player.passives.some((p) => p.id === def.catalystPassive);
      pool.push({
        weight: matchesPassive ? 9.5 : 4.2,
        choice: {
          kind: 'weapon',
          id: `w:${wid}`,
          title: def.name,
          line: def.shortDesc,
          accent: def.accent,
          iconKey: wid,
          level: 1,
          maxLevel: def.maxLevel,
          isNew: true,
          isSynergy: matchesPassive,
          pairIconKey: matchesPassive ? def.catalystPassive : undefined,
          weaponId: wid
        }
      });
    }
  }

  for (const owned of player.passives) {
    const def = PASSIVES[owned.id];
    if (owned.level < def.maxLevel) {
      pool.push({
        weight: 7.5,
        choice: {
          kind: 'passive',
          id: `p:${owned.id}`,
          title: def.name,
          line: def.shortStat,
          accent: def.accent,
          iconKey: owned.id,
          level: owned.level + 1,
          maxLevel: def.maxLevel,
          passiveId: owned.id
        }
      });
    }
  }

  if (player.passives.length < MAX_PASSIVE_SLOTS) {
    for (const pid of PASSIVE_IDS) {
      if (player.passives.some((p) => p.id === pid)) continue;
      const def = PASSIVES[pid];
      const matchesWeapon = player.weapons.some((w) => w.id === def.pairsWith);
      // Avoid polluting random drafts with build-gated passives when the player has zero activators
      if (!matchesWeapon) {
        if (pid === 'cryo_core' && !hasChillSource) continue;
        if (pid === 'corrosive_vat' && !hasHazardSource) continue;
      }
      pool.push({
        weight: matchesWeapon ? 12.5 : 3.5,
        choice: {
          kind: 'passive',
          id: `p:${pid}`,
          title: def.name,
          line: def.shortStat,
          accent: def.accent,
          iconKey: pid,
          level: 1,
          maxLevel: def.maxLevel,
          isNew: true,
          isSynergy: matchesWeapon,
          pairIconKey: matchesWeapon ? def.pairsWith : undefined,
          passiveId: pid
        }
      });
    }
  }

  // Wildcard Run Relics! Offered inside Relic Caches & milestone levels (4, 8, 12, 16)
  const unownedRelics = RELIC_IDS.filter((rid) => {
    if (player.relics.includes(rid)) return false;
    if (rid === 'frost_shatter_relic' && !hasChillSource) return false;
    if (rid === 'orbital_overdrive' && !hasOrbitalSource) return false;
    return true;
  });
  if (
    unownedRelics.length > 0 &&
    (preferEvolution || player.level === 4 || player.level === 8 || player.level === 12 || player.level === 16)
  ) {
    for (const rid of unownedRelics) {
      const rdef = RELICS[rid];
      pool.push({
        weight: preferEvolution ? 35 : 16,
        choice: {
          kind: 'relic',
          id: `rel:${rid}`,
          title: rdef.name,
          line: rdef.line,
          accent: rdef.accent,
          iconKey: rdef.iconKey,
          relicId: rid
        }
      });
    }
  }

  // Weighted sample without replacement
  const selected: UpgradeChoice[] = [];
  const remaining = [...pool];

  if (preferEvolution && evoIds.length > 0) {
    const evoIndices: number[] = [];
    remaining.forEach((item, idx) => {
      if (item.choice.kind === 'evolution') evoIndices.push(idx);
    });
    if (evoIndices.length > 0) {
      const pick = evoIndices[Math.floor(Math.random() * evoIndices.length)];
      selected.push(remaining.splice(pick, 1)[0].choice);
    }
  } else if (preferEvolution && unownedRelics.length > 0) {
    const relIndices: number[] = [];
    remaining.forEach((item, idx) => {
      if (item.choice.kind === 'relic') relIndices.push(idx);
    });
    if (relIndices.length > 0) {
      const pick = relIndices[Math.floor(Math.random() * relIndices.length)];
      selected.push(remaining.splice(pick, 1)[0].choice);
    }
  }

  while (selected.length < count && remaining.length > 0) {
    const totalW = remaining.reduce((sum, item) => sum + item.weight, 0);
    let roll = Math.random() * totalW;
    let pickIdx = remaining.length - 1;
    for (let i = 0; i < remaining.length; i++) {
      roll -= remaining[i].weight;
      if (roll <= 0) {
        pickIdx = i;
        break;
      }
    }
    selected.push(remaining.splice(pickIdx, 1)[0].choice);
  }

  while (selected.length < count) {
    selected.push({
      kind: 'heal',
      id: `overdrive:${selected.length}`,
      title: 'Field Repair',
      line: 'Restores 30% HP, refills focus, +6% damage',
      accent: '#68c97a',
      iconKey: 'heal'
    });
  }

  // Starting at Lv.3+, ~38% chance one non-evolution card rolls OVERCLOCKED (+2 LV, real permanent curse!)
  // Forces genuine risk/reward judgment instead of blind button-mashing!
  if (!preferEvolution && player.level >= 3 && Math.random() < 0.42) {
    const candidates = selected.filter(
      (c) => (c.kind === 'weapon' || c.kind === 'passive') && (c.level ?? 1) < (c.maxLevel ?? 5)
    );
    if (candidates.length > 0) {
      const target = candidates[Math.floor(Math.random() * candidates.length)];
      const curseId = DRAFT_CURSE_IDS[Math.floor(Math.random() * DRAFT_CURSE_IDS.length)];
      target.isOverclocked = true;
      target.bonusLevels = 2;
      target.curseId = curseId;
      target.curseLine = DRAFT_CURSES[curseId].label;
      target.level = Math.min(target.maxLevel ?? 5, (target.level ?? 1) + 1);
    }
  }

  return selected;
}

export function canRerollUpgradeChoices(
  player: PlayerState,
  count = 3,
  preferEvolution = false,
  vesselId?: VesselId
): boolean {
  let poolCount = getEligibleEvolutions(player).length;
  const hasChillSource =
    vesselId === 'glacier' ||
    player.weapons.some((w) => w.id === 'frost_nova') ||
    player.modules.includes('cryo_shatter');
  const hasHazardSource =
    vesselId === 'nova' ||
    player.weapons.some(
      (w) =>
        w.id === 'acid_sprayer' ||
        w.id === 'void_mortars' ||
        w.id === 'pulse_lance' ||
        w.id === 'grav_flail'
    ) ||
    player.modules.includes('exit_vortex');
  const hasOrbitalSource = player.weapons.some(
    (w) =>
      w.id === 'halo_blades' ||
      w.id === 'prism_drones' ||
      w.id === 'rail_turret' ||
      w.id === 'chrono_scythe' ||
      w.id === 'grav_flail'
  );

  for (const owned of player.weapons) {
    if (owned.level < WEAPONS[owned.id].maxLevel) poolCount++;
  }
  const maxWeaponSlots = player.modules.includes('specialist_lock') ? 2 : MAX_WEAPON_SLOTS;
  if (player.weapons.length < maxWeaponSlots) {
    poolCount += WEAPON_IDS.length - player.weapons.length;
  }
  for (const owned of player.passives) {
    if (owned.level < PASSIVES[owned.id].maxLevel) poolCount++;
  }
  if (player.passives.length < MAX_PASSIVE_SLOTS) {
    for (const pid of PASSIVE_IDS) {
      if (player.passives.some((p) => p.id === pid)) continue;
      const matchesWeapon = player.weapons.some((w) => w.id === PASSIVES[pid].pairsWith);
      if (!matchesWeapon) {
        if (pid === 'cryo_core' && !hasChillSource) continue;
        if (pid === 'corrosive_vat' && !hasHazardSource) continue;
      }
      poolCount++;
    }
  }
  if (
    preferEvolution ||
    player.level === 4 ||
    player.level === 8 ||
    player.level === 12 ||
    player.level === 16
  ) {
    for (const rid of RELIC_IDS) {
      if (player.relics.includes(rid)) continue;
      if (rid === 'frost_shatter_relic' && !hasChillSource) continue;
      if (rid === 'orbital_overdrive' && !hasOrbitalSource) continue;
      poolCount++;
    }
  }
  return poolCount > count;
}
