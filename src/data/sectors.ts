import { SectorDef, SectorId } from '../types';

export const SECTORS: Record<SectorId, SectorDef> = {
  proving: {
    id: 'proving',
    code: '01',
    name: 'Iron Runway',
    accent: '#68b8e8',
    bgBase: '#161a20',
    bgGlow: 'rgba(104, 152, 198, 0.14)',
    gridColor: 'rgba(176, 206, 232, 0.08)',
    gridStyle: 'square',
    shardMult: 1.0,
    difficultyMult: 1.0,
    bossIntervalScale: 1.0,
    unlockCost: 0,
    mechanicName: 'Open Tarmac',
    mechanicDesc: 'Pure bullet-hell arena with no environmental hazards.'
  },
  drift: {
    id: 'drift',
    code: '02',
    name: 'Ash Flats',
    accent: '#45e8d8',
    bgBase: '#19191d',
    bgGlow: 'rgba(138, 122, 102, 0.14)',
    gridColor: 'rgba(218, 210, 194, 0.08)',
    gridStyle: 'square',
    shardMult: 1.15,
    difficultyMult: 1.1,
    bossIntervalScale: 0.98,
    unlockCost: 0,
    mechanicName: 'Dust Squalls',
    mechanicDesc: 'Crosswinds curve enemy fire and boost tailwinds. Stillpoint cuts through wind.'
  },
  helix: {
    id: 'helix',
    code: '03',
    name: 'Sunken Metro',
    accent: '#8ee06c',
    bgBase: '#131b19',
    bgGlow: 'rgba(72, 134, 108, 0.16)',
    gridColor: 'rgba(164, 214, 182, 0.085)',
    gridStyle: 'hex',
    shardMult: 1.35,
    difficultyMult: 1.25,
    bossIntervalScale: 0.94,
    unlockCost: 140,
    unlockBossRequired: 1,
    mechanicName: 'Subway Pillars & Third Rail',
    mechanicDesc: 'Columns block enemy shots (not yours) until shattered. Rail surges fry foes.'
  },
  furnace: {
    id: 'furnace',
    code: '04',
    name: 'Slag Foundry',
    accent: '#ff6a26',
    bgBase: '#1d1412',
    bgGlow: 'rgba(180, 74, 34, 0.18)',
    gridColor: 'rgba(240, 132, 82, 0.09)',
    gridStyle: 'diamond',
    shardMult: 1.65,
    difficultyMult: 1.48,
    bossIntervalScale: 0.88,
    unlockCost: 280,
    unlockBossRequired: 2,
    mechanicName: 'Smelter Grates',
    mechanicDesc: 'Cycling floor vents burn enemies you kite across them and vaporize enemy fire.'
  },
  singularity: {
    id: 'singularity',
    code: '05',
    name: 'The Monolith',
    accent: '#e5b34c',
    bgBase: '#151418',
    bgGlow: 'rgba(182, 148, 76, 0.16)',
    gridColor: 'rgba(229, 179, 76, 0.095)',
    gridStyle: 'radial',
    shardMult: 2.15,
    difficultyMult: 1.65,
    bossIntervalScale: 0.82,
    unlockCost: 480,
    unlockBossRequired: 3,
    mechanicName: 'Gravity & Chrono Rifts',
    mechanicDesc: 'Gravity wells bend bullet arcs; golden Chrono Rings slow shots and double charge.'
  }
};

export const SECTOR_ORDER: SectorId[] = ['proving', 'drift', 'helix', 'furnace', 'singularity'];
