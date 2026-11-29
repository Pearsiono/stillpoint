import { CoreDef, CoreId, DraftCurseId, HeatId, RelicDef, RelicId } from '../types';

export const CORES: Record<CoreId, CoreDef> = {
  deflector: {
    id: 'deflector',
    name: 'Kinetic Nova',
    shortDesc: 'Blasts nearby foes (2× vs bosses) and clears point-blank shots on slow-mo',
    accent: '#4cb5ab',
    unlockCost: 0
  },
  blink: {
    id: 'blink',
    name: 'Phantom Blink',
    shortDesc: 'Warps forward with brief invuln and leaves a bullet-soaking decoy bomb',
    accent: '#a974e8',
    unlockCost: 110
  },
  aegis_dome: {
    id: 'aegis_dome',
    name: 'Stasis Dome',
    shortDesc: 'Erases nearby enemy shots on slow-mo, returning homing sparks and focus',
    accent: '#62a4f5',
    unlockCost: 150
  },
  siphon: {
    id: 'siphon',
    name: 'Gravity Siphon',
    shortDesc: 'Pulls enemies inward and shatters them outward with shrapnel on resume',
    accent: '#e08538',
    unlockCost: 180
  },
  chrono_echo: {
    id: 'chrono_echo',
    name: 'Phase Echo',
    shortDesc: 'Deploys a scaling holographic turret adapted to your primary weapon',
    accent: '#5cd68d',
    unlockCost: 220
  },
  overclock: {
    id: 'overclock',
    name: 'Overclock',
    shortDesc: '1.75× fire rate and guaranteed crits in slow-mo (+15% focus drain)',
    accent: '#e2a93b',
    unlockCost: 250
  },
  singularity_lance: {
    id: 'singularity_lance',
    name: 'Rail Collapse',
    shortDesc: 'Charges a boss-piercing super railbeam in slow-mo, fires on resume',
    accent: '#ff7b47',
    unlockCost: 290
  },
  berserk: {
    id: 'berserk',
    name: 'Razor Reflex',
    shortDesc: 'Executes foes under 35% HP (2.2× vs low bosses) for shield and haste',
    accent: '#d94842',
    unlockCost: 310
  },
  catalyst_surge: {
    id: 'catalyst_surge',
    name: 'Chain Catalyst',
    shortDesc: 'Marks nearby foes (+25% dmg taken) to chain-detonate on death',
    accent: '#e05fa8',
    unlockCost: 350
  }
};

export const CORE_ORDER: CoreId[] = [
  'deflector',
  'blink',
  'aegis_dome',
  'siphon',
  'chrono_echo',
  'overclock',
  'singularity_lance',
  'berserk',
  'catalyst_surge'
];

export const DRAFT_CURSES: Record<DraftCurseId, { id: DraftCurseId; label: string }> = {
  fragile_hull: { id: 'fragile_hull', label: '-14 max HP' },
  fast_hostiles: { id: 'fast_hostiles', label: '+14% enemy shot speed' },
  heavy_drain: { id: 'heavy_drain', label: '+18% focus drain' },
  slow_rig: { id: 'slow_rig', label: '-8% move speed' },
  blood_tax: { id: 'blood_tax', label: '-10 max HP, -20% current HP' }
};

export const DRAFT_CURSE_IDS = Object.keys(DRAFT_CURSES) as DraftCurseId[];

// Wildcard Relics: build warpers with clean skill loops and real tradeoffs
export const RELICS: Record<RelicId, RelicDef> = {
  glass_prism: {
    id: 'glass_prism',
    name: 'Prism Split',
    line: 'Crits on any weapon split 2 homing shards, -15% max HP',
    accent: '#52b8c9',
    iconKey: 'ricochet_shard'
  },
  volatile_shrapnel: {
    id: 'volatile_shrapnel',
    name: 'Shrapnel Core',
    line: 'Slain enemies burst into 5 scaling piercing splinters',
    accent: '#e0632b',
    iconKey: 'nova_pulse'
  },
  time_bank: {
    id: 'time_bank',
    name: 'Chrono Overdrive',
    line: '+32% damage in slow-mo, +22% drain',
    accent: '#e2a93b',
    iconKey: 'chrono_capacitor'
  },
  blood_engine: {
    id: 'blood_engine',
    name: 'Blood Engine',
    line: 'Every 20 kills grants frenzy and +4 HP, -15% shield',
    accent: '#d94842',
    iconKey: 'chrono_scythe'
  },
  chain_parry: {
    id: 'chain_parry',
    name: 'Graze Surge',
    line: '8 grazes restore 25% focus and emit a scaling blast',
    accent: '#4cb5ab',
    iconKey: 'arc_tether'
  },
  ghost_step: {
    id: 'ghost_step',
    name: 'Ghost Step',
    line: 'Slow-mo arcs scaling lightning back along your trail (1.5s CD)',
    accent: '#a974e8',
    iconKey: 'phase_daggers'
  },
  executioner: {
    id: 'executioner',
    name: 'Executioner',
    line: 'Crits under 35% HP chain lightning to nearby foes',
    accent: '#e2b24a',
    iconKey: 'momentum_edge'
  },
  bullet_alchemy: {
    id: 'bullet_alchemy',
    name: 'Scrap Harvest',
    line: 'Every 10 grazes drops bonus shards and grants +8% fire rate',
    accent: '#d6689e',
    iconKey: 'shard'
  },
  orbital_overdrive: {
    id: 'orbital_overdrive',
    name: 'Orbital Drive',
    line: '+32% damage and +25% spin for orbitals, drones, pylons, and scythes',
    accent: '#68c97a',
    iconKey: 'halo_blades'
  },
  last_stand: {
    id: 'last_stand',
    name: 'Aegis Protocol',
    line: 'Survive lethal damage once with 45% HP',
    accent: '#82c4e8',
    iconKey: 'reactive_plating'
  },
  double_tap: {
    id: 'double_tap',
    name: 'Twin Trigger',
    line: '+1 shot on all weapons, -14% fire rate',
    accent: '#e08538',
    iconKey: 'swarm_missiles'
  },
  magnetic_storm: {
    id: 'magnetic_storm',
    name: 'Static Harvest',
    line: 'XP pickups zap up to 2 nearby foes with scaling arcs',
    accent: '#6a9be8',
    iconKey: 'prism_drones'
  },
  echo_salvo: {
    id: 'echo_salvo',
    name: 'Echo Matrix',
    line: 'Every 4th weapon cycle triggers a bonus strike, -10% move speed',
    accent: '#5ce1e6',
    iconKey: 'mirror_beam'
  },
  chrono_leech: {
    id: 'chrono_leech',
    name: 'Time Thief',
    line: '+18% elite/boss damage; slaying them refills focus and 15% HP',
    accent: '#4cb5ab',
    iconKey: 'chrono_capacitor'
  },
  overcharge_shield: {
    id: 'overcharge_shield',
    name: 'Capacitor Burst',
    line: 'Taking damage arcs scaling retaliation lightning to 8 nearby foes',
    accent: '#62a4f5',
    iconKey: 'arc_tether'
  },
  volatile_xp: {
    id: 'volatile_xp',
    name: 'Unstable Gems',
    line: 'Every 12 XP gems collected triggers a scaling radial blast',
    accent: '#e2a93b',
    iconKey: 'shatter_mine'
  },
  berserk_heart: {
    id: 'berserk_heart',
    name: 'Redline Core',
    line: 'Up to +50% bonus damage as hull integrity drops',
    accent: '#d94842',
    iconKey: 'grav_flail'
  },
  ricochet_aura: {
    id: 'ricochet_aura',
    name: 'Deflection Field',
    line: 'Slow-mo halves nearby bullet speed and grants +60% graze focus',
    accent: '#7bf7ff',
    iconKey: 'aether_lens'
  },
  frost_shatter_relic: {
    id: 'frost_shatter_relic',
    name: 'Glacial Core',
    line: 'Chilled enemies burst on death for 30% max HP frost AoE',
    accent: '#7ee8ff',
    iconKey: 'frost_nova'
  },
  golden_greed: {
    id: 'golden_greed',
    name: 'Gilded Salvage',
    line: '+1% damage for every 12 shards earned this run (up to +55%)',
    accent: '#f0bc42',
    iconKey: 'shard'
  }
};

export const RELIC_IDS = Object.keys(RELICS) as RelicId[];

export const HEAT_MODS: Record<
  HeatId,
  { id: HeatId; name: string; shortDesc: string; shardBonus: number; accent: string }
> = {
  swarm: {
    id: 'swarm',
    name: 'Swarm',
    shortDesc: '+40% enemy count, -15% XP per kill',
    shardBonus: 0.25,
    accent: '#e0632b'
  },
  hyper_fire: {
    id: 'hyper_fire',
    name: 'Hyper Fire',
    shortDesc: '+22% enemy shot speed',
    shardBonus: 0.3,
    accent: '#d94842'
  },
  ironclad: {
    id: 'ironclad',
    name: 'Ironclad',
    shortDesc: '+35% boss and elite HP',
    shardBonus: 0.3,
    accent: '#e2a93b'
  },
  fragile: {
    id: 'fragile',
    name: 'Glass Edge',
    shortDesc: '-30% max HP, +15% damage',
    shardBonus: 0.25,
    accent: '#a974e8'
  },
  cursed_void: {
    id: 'cursed_void',
    name: 'Pact Surge',
    shortDesc: 'More pact altars, +15% enemy HP',
    shardBonus: 0.25,
    accent: '#4cb5ab'
  }
};

export const HEAT_ORDER: HeatId[] = ['swarm', 'hyper_fire', 'ironclad', 'fragile', 'cursed_void'];
