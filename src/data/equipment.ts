import {
  EquipmentDef,
  EquipmentId,
  EquipmentRuntimeState,
  OwnedEquipment,
  PlayerState,
  UpgradeChoice
} from '../types';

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
    shortDesc: 'Laser designator directs all weapon fire onto priority threats (+damage & crit)',
    stillpointShort: 'Locks up to 2 threats at once',
    levelNotes: [
      'Directs weapon lock +22% damage & +10% crit (2 targets in slow-mo)',
      'Directs weapon lock +32% damage & +15% crit',
      'Directs weapon lock +42% damage & +20% crit'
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
      'Draws aim & soaks up to 8 shots for 3.8s (11.5s recharge after expiry)',
      'Draws aim & soaks up to 12 shots for 4.6s (9.5s recharge after expiry)',
      'Soaks 16 shots for 5.4s & stuns nearby foes on expire (7.8s recharge)'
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

export const TWIN_MOUNT_LINES: Record<EquipmentId, string> = {
  ciws_turret: 'Twin wingtip CIWS — fires independently at separate incoming rounds',
  target_painter: 'Twin wingtip lasers — paints 2 threats (or double-locks bosses for +50% bonus)',
  ecm_jammer: 'Dual counter-rotating dishes — wider field & stronger bullet/fire slow',
  aegis_projector: 'Second rear-flank buckler — independent shield arc covering your back',
  holo_decoy: 'Twin decoy launchers — up to 2 holograms active simultaneously on both flanks',
  repair_drone: 'Second escort repair bot — orbits opposite side with independent welding'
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
    ciwsMounts: [
      { angle: -Math.PI / 2, cooldown: 0.25, recoil: 0, muzzleFlash: 0 },
      { angle: -Math.PI / 2, cooldown: 0.45, recoil: 0, muzzleFlash: 0 }
    ],
    painterAngles: [-Math.PI / 2, -Math.PI / 2],
    paintedLinks: [],
    jammerAngle: 0,
    jammerAngle2: Math.PI,
    jammerPulsePhase: 0,
    aegisMounts: [
      {
        angle: -Math.PI / 2,
        charges: 2,
        maxCharges: 2,
        rechargeTimer: 0,
        rechargeDuration: 3.2,
        hitFlash: 0
      },
      {
        angle: Math.PI / 2,
        charges: 2,
        maxCharges: 2,
        rechargeTimer: 0,
        rechargeDuration: 3.2,
        hitFlash: 0
      }
    ],
    decoyCooldowns: [2.5, 4.5],
    welderOrbitAngle: 0.7,
    welders: [
      {
        x: 0,
        y: 0,
        angle: -Math.PI / 2,
        orbitAngle: 0.7,
        shieldDelay: 0,
        hullTimer: 0,
        beamTimer: 0,
        sparkTimer: 0,
        initialized: false
      },
      {
        x: 0,
        y: 0,
        angle: -Math.PI / 2,
        orbitAngle: 0.7 + Math.PI,
        shieldDelay: 0,
        hullTimer: 0,
        beamTimer: 0,
        sparkTimer: 0,
        initialized: false
      }
    ]
  };
}

export function getEquipmentInstances(player: PlayerState, id: EquipmentId): OwnedEquipment[] {
  return player.equipment.filter((e) => e.id === id);
}

export function getEquipmentLevel(player: PlayerState, id: EquipmentId): number {
  let maxLv = 0;
  for (const e of player.equipment) {
    if (e.id === id && e.level > maxLv) maxLv = e.level;
  }
  return maxLv;
}

export function getCiwsSpecs(level: number): { range: number; cooldown: number; burst: number } {
  if (level >= 3) return { range: 176, cooldown: 0.26, burst: 2 };
  if (level === 2) return { range: 154, cooldown: 0.38, burst: 1 };
  return { range: 132, cooldown: 0.52, burst: 1 };
}

export function getTargetPainterSpecs(level: number): { dmgBonus: number; critBonus: number; range: number } {
  if (level >= 3) return { dmgBonus: 0.42, critBonus: 0.2, range: 400 };
  if (level === 2) return { dmgBonus: 0.32, critBonus: 0.15, range: 370 };
  return { dmgBonus: 0.22, critBonus: 0.1, range: 340 };
}

export function getEcmJammerSpecs(level: number): { radius: number; bulletSlow: number; fireSlow: number } {
  if (level >= 3) return { radius: 206, bulletSlow: 0.34, fireSlow: 0.32 };
  if (level === 2) return { radius: 178, bulletSlow: 0.26, fireSlow: 0.24 };
  return { radius: 150, bulletSlow: 0.18, fireSlow: 0.16 };
}

export function getCombinedEcmSpecs(
  player: PlayerState
): { radius: number; bulletSlow: number; fireSlow: number; count: number; maxLevel: number } | null {
  const inst = getEquipmentInstances(player, 'ecm_jammer');
  if (inst.length === 0) return null;
  if (inst.length === 1) {
    const s = getEcmJammerSpecs(inst[0].level);
    return { ...s, count: 1, maxLevel: inst[0].level };
  }
  const s1 = getEcmJammerSpecs(inst[0].level);
  const s2 = getEcmJammerSpecs(inst[1].level);
  const hiBullet = Math.max(s1.bulletSlow, s2.bulletSlow);
  const loBullet = Math.min(s1.bulletSlow, s2.bulletSlow);
  const hiFire = Math.max(s1.fireSlow, s2.fireSlow);
  const loFire = Math.min(s1.fireSlow, s2.fireSlow);
  return {
    radius: Math.max(s1.radius, s2.radius) + 34,
    bulletSlow: Math.min(0.46, hiBullet + loBullet * 0.55),
    fireSlow: Math.min(0.46, hiFire + loFire * 0.55),
    count: 2,
    maxLevel: Math.max(inst[0].level, inst[1].level)
  };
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
  const hasTwinPair =
    player.equipment.length === 2 && player.equipment[0].id === player.equipment[1].id;

  // 1. Upgrades for currently mounted Ship Equipment slots (Lv 1 -> 2 -> 3)
  // Deduplicate identical (id, level) pairs so two identical Lv1 mounts don't repeat the same card
  const seenUpgradeKeys = new Set<string>();
  for (let slotIdx = 0; slotIdx < player.equipment.length; slotIdx++) {
    const owned = player.equipment[slotIdx];
    const def = EQUIPMENT[owned.id];
    if (owned.level >= def.maxLevel) continue;
    const dedupeKey = `${owned.id}:${owned.level}`;
    if (seenUpgradeKeys.has(dedupeKey)) continue;
    seenUpgradeKeys.add(dedupeKey);

    const nextLv = owned.level + 1;
    const labelSuffix = hasTwinPair ? ` #${slotIdx + 1}` : '';
    pool.push({
      weight: player.equipment.length >= MAX_EQUIPMENT_SLOTS ? 22 : 14,
      choice: {
        kind: 'equipment',
        id: `eq_up:${slotIdx}:${owned.id}`,
        title: `${def.name}${labelSuffix}`,
        line: def.levelNotes[nextLv - 1] ?? def.shortDesc,
        accent: def.accent,
        iconKey: `aux_${owned.id}`,
        level: nextLv,
        maxLevel: def.maxLevel,
        equipmentId: owned.id,
        equipmentSlotIndex: slotIdx
      }
    });
  }

  // 2. New Ship Equipment options (including Twin Mounts!) while an AUX slot is still open
  if (player.equipment.length < MAX_EQUIPMENT_SLOTS) {
    for (const eid of EQUIPMENT_ORDER) {
      const def = EQUIPMENT[eid];
      const alreadyOwned = player.equipment.some((e) => e.id === eid);
      pool.push({
        weight: alreadyOwned ? 12 : 10,
        choice: {
          kind: 'equipment',
          id: alreadyOwned ? `eq_twin:${eid}` : `eq_new:${eid}`,
          title: def.name,
          line: alreadyOwned ? TWIN_MOUNT_LINES[eid] : def.levelNotes[0],
          accent: def.accent,
          iconKey: `aux_${eid}`,
          level: 1,
          maxLevel: def.maxLevel,
          isNew: !alreadyOwned,
          isTwinMount: alreadyOwned,
          equipmentId: eid
        }
      });
    }
  }

  const selected: UpgradeChoice[] = [];
  const remaining = [...pool];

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

export function canRerollDropPodChoices(player: PlayerState, count = 3): boolean {
  let distinctOptions = 0;
  const seenUpgradeKeys = new Set<string>();
  for (const owned of player.equipment) {
    const def = EQUIPMENT[owned.id];
    if (owned.level >= def.maxLevel) continue;
    const key = `${owned.id}:${owned.level}`;
    if (seenUpgradeKeys.has(key)) continue;
    seenUpgradeKeys.add(key);
    distinctOptions++;
  }
  if (player.equipment.length < MAX_EQUIPMENT_SLOTS) {
    distinctOptions += EQUIPMENT_ORDER.length;
  }
  return distinctOptions > count;
}
