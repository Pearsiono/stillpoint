import { EquipmentDef, EquipmentId, EquipmentRuntimeState, PlayerState, UpgradeChoice } from '../types';

export const MAX_EQUIPMENT_SLOTS = 2;

export const EQUIPMENT: Record<EquipmentId, EquipmentDef> = {
  ciws_turret: {
    id: 'ciws_turret',
    name: 'CIWS Phalanx',
    accent: '#52d6e8',
    shortDesc: 'Rotary point-defense turret that shoots down incoming enemy bullets',
    stillpointShort: '30% faster intercepts + Focus refund',
    levelNotes: [
      '132px intercept range, fires every 0.52s (+Focus in slow-mo)',
      '154px range, fires every 0.38s (30% faster in slow-mo)',
      '176px range, fires every 0.26s with rapid double-tap bursts'
    ],
    maxLevel: 3
  },
  target_painter: {
    id: 'target_painter',
    name: 'Target Painter',
    accent: '#f0b84e',
    shortDesc: 'Laser designator locks onto bosses & heavies (+damage & crit)',
    stillpointShort: 'Locks up to 2 threats at once',
    levelNotes: [
      'Painted threat takes +22% damage & +10% crit chance (2 targets in slow-mo)',
      'Painted threat takes +32% damage & +15% crit chance',
      'Painted threat takes +42% damage & +20% crit chance'
    ],
    maxLevel: 3
  },
  ecm_jammer: {
    id: 'ecm_jammer',
    name: 'ECM Jammer',
    accent: '#7b9cf5',
    shortDesc: 'Radar jammer field slows nearby enemy bullets & fire cadence',
    stillpointShort: '+22% jammer field radius',
    levelNotes: [
      '150px field: -18% enemy bullet speed, -16% enemy fire rate',
      '178px field: -26% enemy bullet speed, -24% enemy fire rate',
      '206px field: -34% enemy bullet speed, -32% fire rate & disrupts snipers'
    ],
    maxLevel: 3
  },
  aegis_projector: {
    id: 'aegis_projector',
    name: 'Aegis Buckler',
    accent: '#62c4ff',
    shortDesc: 'Directional front energy buckler absorbs shots ahead of your ship',
    stillpointShort: 'Wider arc + Focus refund per block',
    levelNotes: [
      '2-charge front shield arc (recharges 1 every 3.2s)',
      '3-charge wider front shield arc (recharges 1 every 2.5s)',
      '4-charge broad front shield arc (recharges 1 every 1.9s)'
    ],
    maxLevel: 3
  },
  holo_decoy: {
    id: 'holo_decoy',
    name: 'Holo-Decoy Pod',
    accent: '#a985f5',
    shortDesc: 'Periodically deploys a ship hologram that draws enemy fire & soaks shots',
    stillpointShort: 'Persists longer in slow-mo',
    levelNotes: [
      'Deploys every 11.5s for 3.8s, draws aim & soaks up to 8 shots',
      'Deploys every 9.5s for 4.6s, draws aim & soaks up to 12 shots',
      'Deploys every 7.8s for 5.4s, soaks 16 shots & stuns nearby foes on expire'
    ],
    maxLevel: 3
  },
  repair_drone: {
    id: 'repair_drone',
    name: 'Welder Drone',
    accent: '#68d68a',
    shortDesc: 'Escort repair bot continuously welds shield & patches hull when unhit',
    stillpointShort: '1.5× faster hull weld in slow-mo',
    levelNotes: [
      '+2.0 shield/s & welds +4 HP every 7.0s without hull damage',
      '+3.2 shield/s & welds +6 HP every 5.8s without hull damage',
      '+4.5 shield/s & welds +8 HP every 4.8s without hull damage'
    ],
    maxLevel: 3
  }
};

export const EQUIPMENT_ORDER: EquipmentId[] = [
  'ciws_turret',
  'target_painter',
  'ecm_jammer',
  'aegis_projector',
  'holo_decoy',
  'repair_drone'
];

export function createInitialEquipmentState(): EquipmentRuntimeState {
  return {
    ciwsAngle: -Math.PI / 2,
    ciwsCooldown: 0.25,
    ciwsRecoil: 0,
    ciwsMuzzleFlash: 0,
    painterAngle: -Math.PI / 2,
    paintedEnemyIds: [],
    jammerAngle: 0,
    jammerPulsePhase: 0,
    aegisAngle: -Math.PI / 2,
    aegisCharges: 2,
    aegisMaxCharges: 2,
    aegisRechargeTimer: 0,
    aegisRechargeDuration: 3.2,
    aegisHitFlash: 0,
    decoyCooldown: 2.5,
    welderX: 0,
    welderY: 0,
    welderAngle: -Math.PI / 2,
    welderOrbitAngle: 0.7,
    welderShieldDelay: 0,
    welderHullTimer: 0,
    welderBeamTimer: 0,
    welderSparkTimer: 0,
    welderInitialized: false
  };
}

export function getEquipmentLevel(player: PlayerState, id: EquipmentId): number {
  return player.equipment.find((e) => e.id === id)?.level ?? 0;
}

export function getCiwsSpecs(level: number): { range: number; cooldown: number; burst: number } {
  if (level >= 3) return { range: 176, cooldown: 0.26, burst: 2 };
  if (level === 2) return { range: 154, cooldown: 0.38, burst: 1 };
  return { range: 132, cooldown: 0.52, burst: 1 };
}

export function getTargetPainterSpecs(level: number): { dmgBonus: number; critBonus: number; range: number } {
  if (level >= 3) return { dmgBonus: 0.42, critBonus: 0.2, range: 460 };
  if (level === 2) return { dmgBonus: 0.32, critBonus: 0.15, range: 430 };
  return { dmgBonus: 0.22, critBonus: 0.1, range: 400 };
}

export function getEcmJammerSpecs(level: number): { radius: number; bulletSlow: number; fireSlow: number } {
  if (level >= 3) return { radius: 206, bulletSlow: 0.34, fireSlow: 0.32 };
  if (level === 2) return { radius: 178, bulletSlow: 0.26, fireSlow: 0.24 };
  return { radius: 150, bulletSlow: 0.18, fireSlow: 0.16 };
}

export function getAegisSpecs(level: number): { maxCharges: number; rechargeSec: number; halfArcRad: number } {
  if (level >= 3) return { maxCharges: 4, rechargeSec: 1.9, halfArcRad: (49 * Math.PI) / 180 };
  if (level === 2) return { maxCharges: 3, rechargeSec: 2.5, halfArcRad: (43 * Math.PI) / 180 };
  return { maxCharges: 2, rechargeSec: 3.2, halfArcRad: (37 * Math.PI) / 180 };
}

export function getHoloDecoySpecs(level: number): { cooldown: number; duration: number; soak: number } {
  if (level >= 3) return { cooldown: 7.8, duration: 5.4, soak: 16 };
  if (level === 2) return { cooldown: 9.5, duration: 4.6, soak: 12 };
  return { cooldown: 11.5, duration: 3.8, soak: 8 };
}

export function getWelderSpecs(level: number): { shieldPerSec: number; weldInterval: number; hpHeal: number } {
  if (level >= 3) return { shieldPerSec: 4.5, weldInterval: 4.8, hpHeal: 8 };
  if (level === 2) return { shieldPerSec: 3.2, weldInterval: 5.8, hpHeal: 6 };
  return { shieldPerSec: 2.0, weldInterval: 7.0, hpHeal: 4 };
}

export function generateDropPodChoices(player: PlayerState, count = 3): UpgradeChoice[] {
  const pool: Array<{ choice: UpgradeChoice; weight: number }> = [];

  // Upgrades for currently mounted Ship Equipment (Lv 1 -> 2 -> 3)
  for (const owned of player.equipment) {
    const def = EQUIPMENT[owned.id];
    if (owned.level < def.maxLevel) {
      const nextLv = owned.level + 1;
      pool.push({
        weight: player.equipment.length >= MAX_EQUIPMENT_SLOTS ? 22 : 14,
        choice: {
          kind: 'equipment',
          id: `eq:${owned.id}`,
          title: def.name,
          line: def.levelNotes[nextLv - 1] ?? def.shortDesc,
          accent: def.accent,
          iconKey: `aux_${owned.id}`,
          level: nextLv,
          maxLevel: def.maxLevel,
          equipmentId: owned.id
        }
      });
    }
  }

  // New Ship Equipment options while an AUX slot is still open
  if (player.equipment.length < MAX_EQUIPMENT_SLOTS) {
    for (const eid of EQUIPMENT_ORDER) {
      if (player.equipment.some((e) => e.id === eid)) continue;
      const def = EQUIPMENT[eid];
      pool.push({
        weight: 10,
        choice: {
          kind: 'equipment',
          id: `eq:${eid}`,
          title: def.name,
          line: def.levelNotes[0],
          accent: def.accent,
          iconKey: `aux_${eid}`,
          level: 1,
          maxLevel: def.maxLevel,
          isNew: true,
          equipmentId: eid
        }
      });
    }
  }

  const selected: UpgradeChoice[] = [];
  const remaining = [...pool];

  // If the player has 1 system that can be upgraded AND an open slot, try to offer both an upgrade and new gear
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

  // Fallback when all 2 AUX slots are maxed (Lv 3): Tactical Overhaul supply kit!
  while (selected.length < count) {
    selected.push({
      kind: 'heal',
      id: `pod_overhaul:${selected.length}`,
      title: 'Tactical Overhaul',
      line: 'Restores 35% HP, refills shield & focus, +8% damage',
      accent: '#52d6e8',
      iconKey: 'heal'
    });
  }

  return selected;
}
