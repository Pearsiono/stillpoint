import { sound } from '../audio';
import {
  Enemy,
  EnemyBullet,
  HazardZone,
  LaserBeam,
  OwnedWeapon,
  PlayerBullet,
  PlayerState,
  RailPylon,
  VesselId,
  WeaponId,
  WorldNode
} from '../types';
import { ParticleSystem } from './particles';

export interface WeaponWorldContext {
  player: PlayerState;
  vesselId: VesselId;
  enemies: Enemy[];
  enemyBullets: EnemyBullet[];
  playerBullets: PlayerBullet[];
  pylons: RailPylon[];
  hazards: HazardZone[];
  nodes: WorldNode[];
  lasers: LaserBeam[];
  particles: ParticleSystem;
  accentColor: string;
  nextId: () => number;
  damageEnemy: (
    enemy: Enemy,
    dmg: number,
    color: string,
    isCrit?: boolean,
    sourceKey?: WeaponId | 'core'
  ) => void;
  damageShrinesInRadius: (x: number, y: number, radius: number, dmg: number) => void;
  damageShrinesAlongLine: (x1: number, y1: number, x2: number, y2: number, halfWidth: number, dmg: number) => void;
  spawnXp: (x: number, y: number, value: number) => void;
  isPlaying: () => boolean;
  time: number;
  justEnteredStillpoint: boolean;
  justExitedStillpoint: boolean;
}

export interface HaloBladeRender {
  x: number;
  y: number;
  radius: number;
  angle: number;
  isStillpoint: boolean;
  evolved: boolean;
}

export interface PrismDroneRender {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  muzzleFlash: number;
  hasTarget: boolean;
  evolved: boolean;
  trail: Array<{ x: number; y: number }>;
}

export interface FlailRender {
  x: number;
  y: number;
  radius: number;
  angle: number;
  evolved: boolean;
}

export const MAX_PRIMARY_PLAYER_BULLETS = 200;
export const MAX_TOTAL_PLAYER_BULLETS = 240;

let primaryBulletPushSeq = 0;
let collectingFramePrimaryBullets = false;
const frameSpawnedPrimaryBullets: PlayerBullet[] = [];

export function pushPrimaryBullet(playerBullets: PlayerBullet[], bullet: PlayerBullet): boolean {
  if (playerBullets.length >= MAX_PRIMARY_PLAYER_BULLETS) {
    // Reclaim the oldest transient direct-fire projectile first so late builds stay bounded
    // while leaving dedicated headroom up to MAX_TOTAL_PLAYER_BULLETS for secondary splits/shrapnel.
    const dropIdx = playerBullets.findIndex(
      (b) =>
        b.kind !== 'dagger_planted' &&
        b.kind !== 'seeker_mine' &&
        b.kind !== 'scythe' &&
        b.kind !== 'mortar_shell'
    );
    if (dropIdx >= 0) {
      playerBullets.splice(dropIdx, 1);
    } else if (playerBullets.length >= MAX_TOTAL_PLAYER_BULLETS) {
      return false;
    }
  }
  playerBullets.push(bullet);
  primaryBulletPushSeq++;
  if (collectingFramePrimaryBullets) {
    frameSpawnedPrimaryBullets.push(bullet);
  }
  return true;
}

/** Returns 1 for a direct hit on the enemy body/head, 0.65 for a Void Leviathan tail segment, or 0 for a miss. */
export function getEnemyCircleHitScale(e: Enemy, x: number, y: number, hitR: number): number {
  const dx = e.x - x;
  const dy = e.y - y;
  const headR = e.radius + hitR;
  if (dx * dx + dy * dy <= headR * headR) return 1;
  if (e.segments && e.segments.length > 0) {
    const segR = 18 + hitR;
    const segR2 = segR * segR;
    for (const seg of e.segments) {
      const sdx = seg.x - x;
      const sdy = seg.y - y;
      if (sdx * sdx + sdy * sdy <= segR2) return 0.65;
    }
  }
  return 0;
}

export function getEnemyLineHitScale(
  e: Enemy,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  halfWidth: number
): number {
  if (pointToSegmentDist(e.x, e.y, x1, y1, x2, y2) <= e.radius + halfWidth) return 1;
  if (e.segments && e.segments.length > 0) {
    for (const seg of e.segments) {
      if (pointToSegmentDist(seg.x, seg.y, x1, y1, x2, y2) <= 18 + halfWidth) return 0.65;
    }
  }
  return 0;
}

export function getBlastMult(player: PlayerState): number {
  const blastLv = player.passives.find((p) => p.id === 'blast_capacitor')?.level ?? 0;
  return 1 + blastLv * 0.15;
}

export function getGravityFlailPositions(player: PlayerState): FlailRender[] {
  const w = player.weapons.find((item) => item.id === 'grav_flail');
  if (!w) return [];
  const blend = player.stillpointBlend;
  const count = (w.evolved ? 2 : 1) + Math.min(2, player.bonusProjectiles);
  const armLen = (82 + w.level * 9 + blend * 22) * player.areaMult;
  const ballR = (15 + w.level * 1.6 + (w.evolved ? 4 : 0)) * Math.min(1.45, player.areaMult);
  const res: FlailRender[] = [];
  for (let i = 0; i < count; i++) {
    const a = player.flailAngle + (i * Math.PI * 2) / count;
    res.push({
      x: player.x + Math.cos(a) * armLen,
      y: player.y + Math.sin(a) * armLen,
      radius: ballR,
      angle: a,
      evolved: w.evolved
    });
  }
  return res;
}

export function findNearestEnemy(
  x: number,
  y: number,
  enemies: Enemy[],
  maxDist = 520,
  preferBoss = false,
  excludeId?: number
): Enemy | null {
  let best: Enemy | null = null;
  let bestScore = maxDist * maxDist;
  for (const e of enemies) {
    if (e.hp <= 0 || e.id === excludeId) continue;
    const dx = e.x - x;
    const dy = e.y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 > maxDist * maxDist) continue;
    let score = preferBoss && (e.isBoss || e.isElite) ? d2 * 0.25 : d2;
    // Target Painter laser designator commands auto-aim focus onto painted threats!
    if (e.paintedTimer && e.paintedTimer > 0) {
      score = Math.min(score, d2 * (e.isBoss || e.isElite ? 0.05 : 0.08));
    }
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

export function getHaloBladesPositions(player: PlayerState): HaloBladeRender[] {
  const w = player.weapons.find((item) => item.id === 'halo_blades');
  if (!w) return [];

  const result: HaloBladeRender[] = [];
  const blend = player.stillpointBlend;
  const baseCount = (w.evolved ? 5 : 2 + Math.floor((w.level + 1) / 2)) + Math.min(3, player.bonusProjectiles);
  const orbitRadius = (56 + blend * 30) * player.areaMult;
  const bladeRadius = (13 + w.level * 1.4 + blend * 5) * Math.min(1.5, player.areaMult);

  for (let i = 0; i < baseCount; i++) {
    const ang = player.haloOrbitAngle + (i * Math.PI * 2) / baseCount;
    result.push({
      x: player.x + Math.cos(ang) * orbitRadius,
      y: player.y + Math.sin(ang) * orbitRadius,
      radius: bladeRadius,
      angle: ang,
      isStillpoint: blend > 0.35,
      evolved: w.evolved
    });
  }

  if (w.evolved) {
    const outerRadius = (96 + blend * 22) * player.areaMult;
    for (let i = 0; i < 4; i++) {
      const ang = -player.haloOrbitAngle * 0.72 + (i * Math.PI * 2) / 4;
      result.push({
        x: player.x + Math.cos(ang) * outerRadius,
        y: player.y + Math.sin(ang) * outerRadius,
        radius: bladeRadius * 1.12,
        angle: ang,
        isStillpoint: blend > 0.35,
        evolved: true
      });
    }
  }

  return result;
}

export function getPrismDronePositions(player: PlayerState): PrismDroneRender[] {
  const w = player.weapons.find((item) => item.id === 'prism_drones');
  if (!w) return [];
  if (player.prismDrones.length > 0) {
    return player.prismDrones.map((d) => ({
      x: d.x,
      y: d.y,
      vx: d.vx,
      vy: d.vy,
      angle: d.aimAngle,
      muzzleFlash: d.muzzleFlash,
      hasTarget: d.targetId !== undefined,
      evolved: w.evolved,
      trail: d.trail
    }));
  }
  const count = (w.evolved ? 6 : 1 + Math.ceil(w.level / 2)) + Math.min(3, player.bonusProjectiles);
  const blend = player.stillpointBlend;
  const dist = (52 - blend * 10) * Math.min(1.3, player.areaMult);
  const result: PrismDroneRender[] = [];
  for (let i = 0; i < count; i++) {
    const ang = player.droneOrbitAngle + (i * Math.PI * 2) / count;
    result.push({
      x: player.x + Math.cos(ang) * dist,
      y: player.y + Math.sin(ang) * dist,
      vx: 0,
      vy: 0,
      angle: player.facingAngle,
      muzzleFlash: 0,
      hasTarget: false,
      evolved: w.evolved,
      trail: []
    });
  }
  return result;
}

function stepPrismDrones(ctx: WeaponWorldContext, w: OwnedWeapon, dtReal: number): void {
  const { player, enemies } = ctx;
  const count = (w.evolved ? 6 : 1 + Math.ceil(w.level / 2)) + Math.min(3, player.bonusProjectiles);
  const blend = player.stillpointBlend;
  const pool = player.prismDrones;

  while (pool.length < count) {
    const idx = pool.length;
    const spawnAng = player.facingAngle + ((idx % 2 === 0 ? 1 : -1) * (0.9 + idx * 0.45));
    pool.push({
      x: player.x + Math.cos(spawnAng) * 26,
      y: player.y + Math.sin(spawnAng) * 26,
      vx: Math.cos(spawnAng) * 140,
      vy: Math.sin(spawnAng) * 140,
      aimAngle: player.facingAngle,
      muzzleFlash: 0,
      phase: idx * 1.7 + Math.random() * 0.6,
      evolved: w.evolved,
      trail: []
    });
  }
  if (pool.length > count) {
    pool.length = count;
  }

  const baseDist = (54 - blend * 10) * Math.min(1.3, player.areaMult);
  const dtStep = Math.min(0.05, dtReal);
  const playerSpeed = Math.hypot(player.vx, player.vy);
  const moveDir = playerSpeed > 25 ? Math.atan2(player.vy, player.vx) : player.facingAngle;

  for (let i = 0; i < pool.length; i++) {
    const d = pool[i];
    d.evolved = w.evolved;
    d.muzzleFlash = Math.max(0, d.muzzleFlash - dtStep * 6.5);
    d.phase += dtStep * (2.6 + blend * 1.4);

    // Find a live target near the drone/player (spread slightly across enemies when multiple exist)
    const target = findNearestEnemy(d.x, d.y, enemies, 480, player.inStillpoint);
    d.targetId = target?.id;

    // Wingman formation anchor: gently orbits + weaves in a figure-8 escort swoop
    const slotAng = player.droneOrbitAngle + (i * Math.PI * 2) / Math.max(1, count);
    const weaveRadial = Math.sin(d.phase * 1.15) * 11;
    const weaveTang = Math.cos(d.phase * 0.78) * 14;
    const cosS = Math.cos(slotAng);
    const sinS = Math.sin(slotAng);
    let goalX = player.x + cosS * (baseDist + weaveRadial) - sinS * weaveTang;
    let goalY = player.y + sinS * (baseDist + weaveRadial) + cosS * weaveTang;

    // Subtle escort lag behind ship thrust when cruising
    if (playerSpeed > 30) {
      goalX -= Math.cos(moveDir) * 8;
      goalY -= Math.sin(moveDir) * 8;
    }

    // Stylistic attack lunge: dart out toward a firing flank on the target's side!
    if (target) {
      const tx = target.x - player.x;
      const ty = target.y - player.y;
      const tDist = Math.hypot(tx, ty) || 1;
      const toTargetX = tx / tDist;
      const toTargetY = ty / tDist;
      // Lateral flank offset unique per drone so multiple drones fan out like interceptors
      const side = (i % 2 === 0 ? 1 : -1) * (14 + Math.floor(i / 2) * 11);
      const lunge = blend > 0.35 ? 20 : 28;
      const desiredFlankX = player.x + toTargetX * (baseDist * 0.72 + lunge) - toTargetY * side;
      const desiredFlankY = player.y + toTargetY * (baseDist * 0.72 + lunge) + toTargetX * side;
      const flankMix = blend > 0.35 ? 0.62 : 0.48;
      goalX = goalX * (1 - flankMix) + desiredFlankX * flankMix;
      goalY = goalY * (1 - flankMix) + desiredFlankY * flankMix;
    }

    // Critically damped spring movement for fluid swooping, banking, and recoil recovery
    const stiffness = blend > 0.35 ? 46 : 36;
    const damping = blend > 0.35 ? 9.8 : 7.8;
    const ax = (goalX - d.x) * stiffness - d.vx * damping;
    const ay = (goalY - d.y) * stiffness - d.vy * damping;
    d.vx += ax * dtStep;
    d.vy += ay * dtStep;
    d.x += d.vx * dtStep;
    d.y += d.vy * dtStep;

    // Keep drones tethered within reasonable escort leash if player blinks/teleports
    const leash = 220;
    const ldx = d.x - player.x;
    const ldy = d.y - player.y;
    const ldist = Math.hypot(ldx, ldy);
    if (ldist > leash) {
      d.x = player.x + (ldx / ldist) * leash;
      d.y = player.y + (ldy / ldist) * leash;
    }

    // Smoothly turn nose toward active target (or bank along flight velocity when cruising)
    const speed = Math.hypot(d.vx, d.vy);
    const desiredAng = target
      ? Math.atan2(target.y - d.y, target.x - d.x)
      : speed > 28
        ? Math.atan2(d.vy, d.vx)
        : player.facingAngle;
    const diff = Math.atan2(Math.sin(desiredAng - d.aimAngle), Math.cos(desiredAng - d.aimAngle));
    d.aimAngle += diff * Math.min(1, dtStep * (target ? 18 : 10));

    // Record short smooth ribbon trail for fighter-craft feel
    const last = d.trail[d.trail.length - 1];
    if (!last || (d.x - last.x) ** 2 + (d.y - last.y) ** 2 >= 25) {
      d.trail.push({ x: d.x, y: d.y });
      if (d.trail.length > 6) d.trail.shift();
    }
  }
}

export function updateWeapons(ctx: WeaponWorldContext, dtWorld: number, dtReal: number): void {
  const { player, enemies, playerBullets, hazards, particles } = ctx;
  const inStillpoint = player.inStillpoint;
  const blastMult = getBlastMult(player);
  const tempRateBonus =
    (player.inOverclockRing ? 0.65 : 0) +
    (player.surgeTimer > 0 ? 0.28 : 0) +
    (player.frenzyTimer > 0 ? 0.32 : 0) +
    Math.min(0.48, player.berserkStacks * 0.06) +
    (player.scrapHasteTimer > 0 ? 0.08 : 0) +
    (player.modules.includes('momentum_drive') ? -0.12 + player.momentumMoveTime * 0.44 : 0) +
    (ctx.vesselId === 'bastion' && inStillpoint ? 0.2 : 0);
  const totalRateMult = Math.min(4.5, Math.max(0.5, player.fireRateMult * (1 + tempRateBonus)));

  // Integrate continuous orbital phases so Stillpoint transitions never snap blade/drone angles
  const orbSpin = (player.relics.includes('orbital_overdrive') ? 1.25 : 1.0) * Math.sqrt(totalRateMult);
  const haloW = player.weapons.find((item) => item.id === 'halo_blades');
  if (haloW) {
    const haloSpeed = (2.8 + haloW.level * 0.35 + player.stillpointBlend * 3.2) * orbSpin;
    player.haloOrbitAngle = (player.haloOrbitAngle + haloSpeed * dtReal) % (Math.PI * 200);
  }
  const droneW = player.weapons.find((item) => item.id === 'prism_drones');
  if (droneW) {
    const droneSpeed = (1.35 + player.stillpointBlend * 1.35) * orbSpin;
    player.droneOrbitAngle = (player.droneOrbitAngle + droneSpeed * dtReal) % (Math.PI * 200);
    stepPrismDrones(ctx, droneW, dtReal);
  } else if (player.prismDrones.length > 0) {
    player.prismDrones.length = 0;
  }
  const flailW = player.weapons.find((item) => item.id === 'grav_flail');
  if (flailW) {
    const flailSpeed = (2.4 + flailW.level * 0.25 + player.stillpointBlend * 3.4) * orbSpin;
    player.flailAngle = (player.flailAngle + flailSpeed * dtReal) % (Math.PI * 200);
  }

  // Keep weapons.ts secondary cap aligned with MAX_TOTAL_PLAYER_BULLETS
  if (ctx.justEnteredStillpoint) {
    // Seeker Mines: entering Stillpoint remotely detonates every active mine at ~2x blast radius
    let minesDetonated = 0;
    for (let i = playerBullets.length - 1; i >= 0; i--) {
      const b = playerBullets[i];
      if (b.kind !== 'seeker_mine') continue;
      playerBullets.splice(i, 1);
      minesDetonated++;
      const r = (b.blastRadius ?? 72) * 1.95;
      const dmg = b.damage * 1.45;
      particles.explode(b.x, b.y, 1.3, '#ff5c38');
      particles.ripple(b.x, b.y, r * 1.2, 13, '#ff5c38', 0.36);
      if (b.evolved && playerBullets.length < MAX_TOTAL_PLAYER_BULLETS) {
        for (let k = 0; k < 3; k++) {
          const ang = (k * Math.PI * 2) / 3 + Math.random() * 0.6;
          playerBullets.push({
            id: ctx.nextId(),
            kind: 'missile',
            x: b.x,
            y: b.y,
            vx: Math.cos(ang) * 380,
            vy: Math.sin(ang) * 380,
            radius: 5,
            damage: b.damage * 0.38,
            pierce: 1,
            age: 0,
            maxAge: 1.4,
            color: '#f6c453',
            homing: 9,
            hitSet: new Set(),
            blastRadius: 36 * player.areaMult * blastMult,
            sourceKey: 'shatter_mine'
          });
        }
      }
      for (const e of [...enemies]) {
        if (e.hp > 0 && Math.hypot(e.x - b.x, e.y - b.y) <= r + e.radius) {
          ctx.damageEnemy(e, dmg, '#ff5c38', true, 'shatter_mine');
          if (!ctx.isPlaying()) return;
        }
      }
      ctx.damageShrinesInRadius(b.x, b.y, r, dmg);
    }
    if (minesDetonated > 0) {
      sound.playCoreBurst(Math.min(6, 2 + minesDetonated), true);
      particles.callout(player.x, player.y - 38, `DETONATE ×${minesDetonated}`, '#ff5c38', 1.1, 0.75);
    }
    for (const h of hazards) {
      if (
        (h.kind === 'crater' || (h.kind === 'singularity' && h.evolved)) &&
        (!h.sourceKey || h.sourceKey === 'void_mortars')
      ) {
        h.kind = 'singularity';
        h.collapsed = true;
        h.pullStrength = 250;
        particles.ring(h.x, h.y, '#d96bff', h.radius * 0.4, 0.25);
      }
    }
    let launched = 0;
    for (const b of playerBullets) {
      if (b.kind === 'dagger_planted') {
        b.kind = 'dagger_homing';
        b.hitSet.clear();
        b.age = 0;
        b.maxAge = 2.2;
        b.homing = 11.5;
        const target = findNearestEnemy(b.x, b.y, enemies, 720, true);
        const ang = target
          ? Math.atan2(target.y - b.y, target.x - b.x)
          : Math.atan2(b.y - player.y, b.x - player.x);
        const spd = 490 * player.projectileSpeedMult;
        b.vx = Math.cos(ang) * spd;
        b.vy = Math.sin(ang) * spd;
        b.targetId = target?.id;
        launched++;
      }
    }
    if (launched > 0) {
      sound.playShoot('dagger');
      particles.callout(player.x, player.y - 34, `×${launched}`, '#ff66e5', 1.0, 0.65);
    }
  }

  if (ctx.justExitedStillpoint) {
    for (let i = hazards.length - 1; i >= 0; i--) {
      const h = hazards[i];
      if (
        h.kind === 'singularity' &&
        h.collapsed &&
        (!h.sourceKey || h.sourceKey === 'void_mortars')
      ) {
        if (h.evolved) {
          // Evolved singularities persist across Stillpoint holds: gate rapid tap-spam like Nova Pulse / Cryo Ring
          if (player.stillpointTimeHeld < 0.25 || (h.detonateCooldown && h.detonateCooldown > 0)) {
            h.collapsed = false;
            continue;
          }
          h.detonateCooldown = 1.2;
          h.collapsed = false;
        } else {
          hazards.splice(i, 1);
        }
        const blastR = h.radius * (h.evolved ? 1.55 : 1.35);
        // h.damagePerSec already derives from mortar shell damage (which includes blastMult)
        const burstDmg = h.damagePerSec * (h.evolved ? 2.5 : 2.0);
        particles.burst(h.x, h.y, '#d96bff', 18, 80, 260, 4, 0.45);
        particles.ripple(h.x, h.y, blastR * 1.4, 14, '#d96bff', 0.4);
        sound.playShoot('mortar');
        for (const e of [...enemies]) {
          if (e.hp <= 0) continue;
          const hitScale = getEnemyCircleHitScale(e, h.x, h.y, blastR);
          if (hitScale > 0) {
            ctx.damageEnemy(e, burstDmg * hitScale, '#e09eff', true, 'void_mortars');
            if (!ctx.isPlaying()) return;
          }
        }
      }
    }

    // Nova Pulse: Stillpoint implosion release mega-blast (requires >=0.35s hold, 1.2s CD)
    const nova = player.weapons.find((w) => w.id === 'nova_pulse');
    if (nova && player.stillpointTimeHeld >= 0.35 && player.novaExitCooldown <= 0) {
      player.novaExitCooldown = 1.2;
      const projArea = 1 + player.bonusProjectiles * 0.1;
      const projDmg = 1 + player.bonusProjectiles * 0.22;
      const radius = (146 + nova.level * 16 + (nova.evolved ? 38 : 0)) * player.areaMult * blastMult * projArea;
      const baseNova = nova.evolved ? 250 : 34 + nova.level * 30;
      const dmg = baseNova * 1.45 * player.damageMult * blastMult * projDmg;
      fireNovaWave(ctx, radius, dmg, nova.evolved, true);
      if (!ctx.isPlaying()) return;
    }

    // Swarm Missiles: launch lock-on barrage on touch-down
    const swarm = player.weapons.find((w) => w.id === 'swarm_missiles');
    if (swarm && player.missileLocks.length > 0) {
      launchLockedMissiles(ctx, swarm);
    }
  }

  // Reset per-frame primary bullet tracker BEFORE active pylons & weapons fire so Heavy Ordnance/Prism +1 pierce
  // and Echo Matrix firing detection work accurately even when playerBullets is pinned at MAX_PRIMARY_PLAYER_BULLETS (R6),
  // while bullets spawned outside updateWeapons (e.g. graze-planted daggers, S5) are never appended here.
  frameSpawnedPrimaryBullets.length = 0;
  collectingFramePrimaryBullets = true;
  try {
    // Update Rail Pylons continuously (now respects full fire-rate bonuses!)
    updateActivePylons(ctx, dtWorld, dtReal, totalRateMult);
    if (!ctx.isPlaying()) return;

    for (const w of player.weapons) {
      // Stillpoint slows weapon cadence moderately (Overclock core boosts weaponDtReal separately)
      const dtWeapon = inStillpoint ? dtReal * 0.54 : dtWorld;
      w.cooldown -= dtWeapon * totalRateMult;
      w.auxTimer += w.id === 'halo_blades' || w.id === 'grav_flail' ? dtWeapon * totalRateMult : dtReal;
      const readyBefore = w.cooldown <= 0;

      const runWeapon = () => {
        switch (w.id) {
          case 'pulse_lance':
            updatePulseLance(ctx, w);
            break;
          case 'halo_blades':
            updateHaloBlades(ctx, w);
            break;
          case 'arc_tether':
            updateArcTether(ctx, w);
            break;
          case 'prism_drones':
            updatePrismDrones(ctx, w);
            break;
          case 'void_mortars':
            updateVoidMortars(ctx, w);
            break;
          case 'phase_daggers':
            updatePhaseDaggers(ctx, w, totalRateMult);
            break;
          case 'chrono_scythe':
            updateChronoScythe(ctx, w);
            break;
          case 'ricochet_shard':
            updateRicochetShard(ctx, w);
            break;
          case 'nova_pulse':
            updateNovaPulse(ctx, w);
            break;
          case 'rail_turret':
            updateRailTurret(ctx, w);
            break;
          case 'frost_nova':
            updateFrostNova(ctx, w);
            break;
          case 'swarm_missiles':
            updateSwarmMissiles(ctx, w);
            break;
          case 'grav_flail':
            updateGravFlail(ctx, w);
            break;
          case 'acid_sprayer':
            updateAcidSprayer(ctx, w);
            break;
          case 'mirror_beam':
            updateMirrorBeam(ctx, w);
            break;
          case 'shatter_mine':
            updateShatterMine(ctx, w);
            break;
        }
      };

      const prevPushSeq = primaryBulletPushSeq;
      const prevLasers = ctx.lasers.length;
      const prevHazards = hazards.length;
      const prevPylons = ctx.pylons.length;
      const prevArcs = particles.arcs.length;
      const prevLocks = player.missileLocks.length;
      runWeapon();
      if (!ctx.isPlaying()) break;
      const actuallyFired =
        primaryBulletPushSeq !== prevPushSeq ||
        ctx.lasers.length !== prevLasers ||
        hazards.length !== prevHazards ||
        ctx.pylons.length !== prevPylons ||
        particles.arcs.length !== prevArcs ||
        player.missileLocks.length !== prevLocks;
      // Echo Matrix relic: every 4th fired weapon cycle triggers an instant bonus volley!
      if (readyBefore && w.cooldown > 0 && actuallyFired && player.relics.includes('echo_salvo')) {
        player.echoSalvoCounter++;
        if (player.echoSalvoCounter >= 4) {
          player.echoSalvoCounter = 0;
          const savedCd = w.cooldown;
          w.cooldown = 0;
          runWeapon();
          w.cooldown = savedCd;
          if (!ctx.isPlaying()) break;
        }
      }
    }

    // Heavy Ordnance module & Prism hull: newly fired shots gain +1 pierce (Heavy Ordnance also widens)
    const hasHeavyOrd = player.modules.includes('heavy_ordnance');
    const isPrismHull = ctx.vesselId === 'prism';
    if ((hasHeavyOrd || isPrismHull) && frameSpawnedPrimaryBullets.length > 0) {
      for (const b of frameSpawnedPrimaryBullets) {
        if (
          b.kind !== 'mortar_shell' &&
          b.kind !== 'scythe' &&
          b.kind !== 'missile' &&
          b.kind !== 'seeker_mine'
        ) {
          if (hasHeavyOrd) {
            b.pierce += 1;
            b.radius = Math.min(11, b.radius * 1.25);
          }
          if (isPrismHull) {
            b.pierce += 1;
          }
        }
      }
    }
  } finally {
    collectingFramePrimaryBullets = false;
    frameSpawnedPrimaryBullets.length = 0;
  }
}

function updatePulseLance(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, playerBullets, hazards, lasers, particles } = ctx;
  if (ctx.justEnteredStillpoint && w.cooldown < 0.25) w.cooldown = 0;
  if (w.cooldown > 0) return;

  const target = findNearestEnemy(player.x, player.y, enemies, 580, player.inStillpoint);
  const aimAngle = target
    ? Math.atan2(target.y - player.y, target.x - player.x)
    : player.facingAngle;

  if (player.inStillpoint) {
    w.cooldown = w.evolved ? 0.34 : Math.max(0.4, 0.56 - w.level * 0.032);
    const opticLv = player.passives.find((p) => p.id === 'optic_relay')?.level ?? 0;
    const beamLen = 560;
    const projBeamScale = 1 + player.bonusProjectiles * 0.14;
    const beamWidth = (w.evolved ? 18 : 11 + w.level * 1.4) * player.areaMult * (1 + opticLv * 0.14) * projBeamScale;
    const dmg = (w.evolved ? 86 : 34 + w.level * 10) * (1 + player.bonusProjectiles * 0.22) * player.damageMult;
    const offsets = w.evolved ? [-14, 14] : [0];
    const perpX = -Math.sin(aimAngle);
    const perpY = Math.cos(aimAngle);

    sound.playShoot('rail');
    for (const off of offsets) {
      const sx = player.x + perpX * off;
      const sy = player.y + perpY * off;
      const ex = sx + Math.cos(aimAngle) * beamLen;
      const ey = sy + Math.sin(aimAngle) * beamLen;

      lasers.push({
        x1: sx,
        y1: sy,
        x2: ex,
        y2: ey,
        width: beamWidth,
        color: w.evolved ? '#f6c453' : ctx.accentColor,
        alpha: 1,
        life: 0.2,
        maxLife: 0.2,
        isEnemy: false
      });

      for (const e of [...enemies]) {
        if (e.hp <= 0) continue;
        const hitScale = getEnemyLineHitScale(e, sx, sy, ex, ey, beamWidth * 0.65);
        if (hitScale > 0) {
          ctx.damageEnemy(e, dmg * hitScale, w.evolved ? '#f6c453' : ctx.accentColor, true, 'pulse_lance');
          particles.burst(e.x, e.y, ctx.accentColor, 4, 40, 120, 2.5, 0.25);
          if (!ctx.isPlaying()) return;
        }
      }
      ctx.damageShrinesAlongLine(sx, sy, ex, ey, beamWidth * 0.65, dmg);

      if (w.evolved && off === offsets[0]) {
        const corrLv = player.passives.find((p) => p.id === 'corrosive_vat')?.level ?? 0;
        hazards.push({
          id: ctx.nextId(),
          kind: 'rift',
          x: player.x + Math.cos(aimAngle) * 190,
          y: player.y + Math.sin(aimAngle) * 190,
          radius: 54 * player.areaMult,
          damagePerSec: 52 * player.damageMult,
          age: 0,
          maxAge: 2.0 * (1 + corrLv * 0.2),
          color: ctx.accentColor,
          collapsed: false,
          evolved: true,
          pullStrength: 135,
          sourceKey: 'pulse_lance'
        });
      }
    }
    return;
  }

  w.cooldown = w.evolved ? 0.23 : Math.max(0.24, 0.36 - w.level * 0.024);
  const shots =
    (w.evolved ? 4 : w.level >= 4 ? 3 : w.level >= 2 ? 2 : 1) + player.bonusProjectiles;
  const spread = shots === 1 ? 0 : 0.13;
  const baseDmg = (w.evolved ? 25 : 18 + w.level * 1.0) * player.damageMult;
  const speed = 530 * player.projectileSpeedMult;

  sound.playShoot('pulse');
  for (let i = 0; i < shots; i++) {
    const ang = aimAngle + (i - (shots - 1) / 2) * spread;
    pushPrimaryBullet(playerBullets, {
      id: ctx.nextId(),
      kind: 'pulse',
      x: player.x + Math.cos(ang) * 12,
      y: player.y + Math.sin(ang) * 12,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      radius: 5.5,
      damage: baseDmg,
      pierce: w.evolved ? 3 : w.level >= 5 ? 2 : 1,
      age: 0,
      maxAge: 1.15,
      color: w.evolved ? '#f6c453' : ctx.accentColor,
      homing: 0,
      hitSet: new Set(),
      evolved: w.evolved
    });
  }
}

function updateHaloBlades(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, playerBullets } = ctx;
  const blades = getHaloBladesPositions(player);
  const tickInterval = player.inStillpoint ? 0.115 : 0.18;

  // Evolved ECLIPSE GYRO periodically launches homing solar razor flares!
  if (w.evolved && w.cooldown <= 0) {
    w.cooldown = player.inStillpoint ? 0.65 : 0.95;
    const target = findNearestEnemy(player.x, player.y, enemies, 540, true);
    const baseAng = target
      ? Math.atan2(target.y - player.y, target.x - player.x)
      : player.facingAngle;
    for (let i = -1; i <= 1; i++) {
      const ang = baseAng + i * 0.24;
      pushPrimaryBullet(playerBullets, {
        id: ctx.nextId(),
        kind: 'parry_shard',
        x: player.x + Math.cos(ang) * 24,
        y: player.y + Math.sin(ang) * 24,
        vx: Math.cos(ang) * 480,
        vy: Math.sin(ang) * 480,
        radius: 6,
        damage: 36 * player.damageMult,
        pierce: 2,
        age: 0,
        maxAge: 1.4,
        color: '#8ee06c',
        homing: 7,
        hitSet: new Set(),
        evolved: true,
        sourceKey: 'halo_blades'
      });
    }
  }

  if (w.auxTimer < tickInterval) return;
  w.auxTimer -= tickInterval;

  // Echo Matrix relic support for orbitals: every 4th orbital tick deals a bonus double strike!
  let echoBonus = 1;
  if (player.relics.includes('echo_salvo')) {
    player.echoSalvoCounter++;
    if (player.echoSalvoCounter >= 4) {
      player.echoSalvoCounter = 0;
      echoBonus = 1.65;
    }
  }

  const orbDmg = player.relics.includes('orbital_overdrive') ? 1.32 : 1.0;
  const dmg =
    (w.evolved ? 46 : 16 + w.level * 5.5) *
    (player.inStillpoint ? 1.35 : 1) *
    player.damageMult *
    orbDmg *
    echoBonus;
  const snap = [...enemies];
  for (const blade of blades) {
    for (const e of snap) {
      if (e.hp <= 0) continue;
      const hitScale = getEnemyCircleHitScale(e, blade.x, blade.y, blade.radius);
      if (hitScale > 0) {
        ctx.damageEnemy(e, dmg * hitScale, '#4effb4', false, 'halo_blades');
        if (!ctx.isPlaying()) return;
      }
    }
    ctx.damageShrinesInRadius(blade.x, blade.y, blade.radius, dmg);
  }
}

function updateArcTether(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, particles, nodes } = ctx;
  if (w.cooldown > 0) return;

  const inFocus = player.inStillpoint;
  w.cooldown = inFocus
    ? w.evolved ? 0.16 : Math.max(0.2, 0.24 - w.level * 0.008)
    : w.evolved ? 0.34 : Math.max(0.4, 0.68 - w.level * 0.056);

  const range = (265 + w.level * 20) * player.areaMult;
  const maxChains = (w.evolved ? 11 : 3 + w.level) + (inFocus ? 3 : 0) + player.bonusProjectiles * 2;
  const projDmgMult = 1 + player.bonusProjectiles * 0.14;
  const dmg = (w.evolved ? 62 : 24 + w.level * 6) * (inFocus ? 1.1 : 1.15) * projDmgMult * player.damageMult;

  const first = findNearestEnemy(player.x, player.y, enemies, range, false);
  let lastX = player.x;
  let lastY = player.y;
  if (first) {
    sound.playShoot('zap');
    const visited = new Set<number>([first.id]);
    let curr: Enemy = first;
    let hops = 0;
    particles.arc(
      player.x,
      player.y,
      curr.x,
      curr.y,
      w.evolved ? '#9cf6ff' : '#6fa8ff',
      inFocus ? 3.2 : 2.2,
      inFocus ? 0.22 : 0.16
    );
    ctx.damageEnemy(curr, dmg, '#6fa8ff', false, 'arc_tether');
    if (!ctx.isPlaying()) return;

    for (let c = 1; c < maxChains; c++) {
      let next: Enemy | null = null;
      let bestD2 = (185 * player.areaMult) ** 2;
      for (const e of enemies) {
        if (e.hp <= 0 || visited.has(e.id)) continue;
        const d2 = (e.x - curr.x) ** 2 + (e.y - curr.y) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          next = e;
        }
      }
      if (!next) break;
      hops++;
      visited.add(next.id);
      particles.arc(
        curr.x,
        curr.y,
        next.x,
        next.y,
        w.evolved ? '#b8f7ff' : '#6fa8ff',
        inFocus ? 2.6 : 1.8,
        inFocus ? 0.22 : 0.15
      );
      ctx.damageEnemy(next, dmg * Math.pow(0.92, c), '#6fa8ff', false, 'arc_tether');
      if (!ctx.isPlaying()) return;
      curr = next;
    }

    // Solo-target overload rebound so Arc Tether stays competitive in 1v1 boss enclosures!
    if (hops === 0 && maxChains > 1 && first.hp > 0) {
      particles.arc(first.x + 14, first.y - 14, first.x - 14, first.y + 14, '#b8f7ff', 2.4, 0.16);
      ctx.damageEnemy(first, dmg * 0.3, '#b8f7ff', false, 'arc_tether');
      if (!ctx.isPlaying()) return;
    }
    lastX = curr.x;
    lastY = curr.y;
  }

  // Also arc to nearby Resonance Shrines so Volt / Arc Tether builds can shatter them!
  const nearbyShrine = nodes.find(
    (n) => n.kind === 'shrine' && Math.hypot(n.x - player.x, n.y - player.y) <= range + n.radius
  );
  if (nearbyShrine) {
    if (!first) sound.playShoot('zap');
    const sx = Math.hypot(nearbyShrine.x - lastX, nearbyShrine.y - lastY) <= range ? lastX : player.x;
    const sy = sx === lastX ? lastY : player.y;
    particles.arc(sx, sy, nearbyShrine.x, nearbyShrine.y, '#6fa8ff', inFocus ? 2.8 : 2.0, 0.18);
    ctx.damageShrinesInRadius(nearbyShrine.x, nearbyShrine.y, 4, dmg);
  }
}

function updatePrismDrones(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, playerBullets, particles } = ctx;
  if (w.evolved && w.auxTimer >= 4.0) {
    w.auxTimer = 0;
    if (player.shield < player.maxShield && !player.modules.includes('blood_pact')) {
      player.shield = Math.min(player.maxShield, player.shield + 7);
      particles.ring(player.x, player.y, '#7bf7ff', 14, 0.28);
    }
  }

  if (w.cooldown > 0) return;
  const drones = getPrismDronePositions(player);
  const inFocus = player.inStillpoint;
  w.cooldown = inFocus
    ? w.evolved ? 0.26 : 0.36
    : w.evolved ? 0.36 : Math.max(0.39, 0.62 - w.level * 0.045);

  const dmg = (w.evolved ? 25 : 13 + w.level * 2.2) * player.damageMult;
  for (let di = 0; di < drones.length; di++) {
    const d = drones[di];
    const target = findNearestEnemy(d.x, d.y, enemies, 480, inFocus);
    if (!target) continue;
    const baseAng = Math.atan2(target.y - d.y, target.x - d.x);
    // Snap live drone nose onto target, flash muzzle, and kick back with crisp recoil!
    const liveDrone = player.prismDrones[di];
    if (liveDrone) {
      liveDrone.aimAngle = baseAng;
      liveDrone.muzzleFlash = 1.0;
      liveDrone.vx -= Math.cos(baseAng) * 115;
      liveDrone.vy -= Math.sin(baseAng) * 115;
    }
    const muzzleX = d.x + Math.cos(baseAng) * 11;
    const muzzleY = d.y + Math.sin(baseAng) * 11;
    const rays = inFocus ? (w.evolved ? [-0.14, 0, 0.14] : [-0.11, 0.11]) : [0];
    for (const off of rays) {
      const ang = baseAng + off;
      const spd = (inFocus ? 560 : 450) * player.projectileSpeedMult;
      pushPrimaryBullet(playerBullets, {
        id: ctx.nextId(),
        kind: 'prism_bolt',
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        radius: 4.5,
        damage: dmg * (inFocus ? 0.75 : 1),
        pierce: inFocus || w.evolved ? 2 : 1,
        age: 0,
        maxAge: 1.05,
        color: '#7bf7ff',
        homing: w.evolved ? 3.5 : 1.5,
        hitSet: new Set(),
        evolved: w.evolved
      });
    }
  }
}

function updateVoidMortars(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, playerBullets } = ctx;
  if (w.cooldown > 0) return;

  const blastMult = getBlastMult(player);
  w.cooldown = w.evolved ? 1.0 : Math.max(1.15, 1.75 - w.level * 0.12);
  const extraShells = Math.min(2, player.bonusProjectiles);
  const overflowBonus = 1 + Math.max(0, player.bonusProjectiles - 2) * 0.18;
  const count = (w.evolved ? 2 : w.level >= 4 ? 2 : 1) + extraShells;
  const dmg = (w.evolved ? 64 : 26 + w.level * 6) * blastMult * overflowBonus * player.damageMult;
  const blastR = (68 + w.level * 7 + (w.evolved ? 18 : 0)) * player.areaMult * blastMult;

  const nearby = enemies.filter(
    (e) => e.hp > 0 && (e.x - player.x) ** 2 + (e.y - player.y) ** 2 <= 460 * 460
  );
  nearby.sort(
    (a, b) =>
      (a.x - player.x) ** 2 +
      (a.y - player.y) ** 2 -
      ((b.x - player.x) ** 2 + (b.y - player.y) ** 2)
  );
  const pool = nearby.slice(0, 8);
  const fallbackTarget = pool.length === 0 ? findNearestEnemy(player.x, player.y, enemies, 680, true) : null;

  sound.playShoot('mortar');
  for (let i = 0; i < count; i++) {
    const target =
      pool.length > 0
        ? pool[Math.floor(Math.random() * pool.length)]
        : fallbackTarget;
    const tx = target ? target.x + (Math.random() - 0.5) * 22 : player.x + (Math.random() - 0.5) * 180;
    const ty = target ? target.y + (Math.random() - 0.5) * 22 : player.y + (Math.random() - 0.5) * 180;
    const flightTime = 0.42;

    pushPrimaryBullet(playerBullets, {
      id: ctx.nextId(),
      kind: 'mortar_shell',
      x: player.x,
      y: player.y,
      vx: (tx - player.x) / flightTime,
      vy: (ty - player.y) / flightTime,
      radius: 7,
      damage: dmg,
      pierce: 99,
      age: 0,
      maxAge: flightTime,
      color: '#d96bff',
      homing: 0,
      hitSet: new Set(),
      evolved: w.evolved,
      blastRadius: blastR
    });
  }
}

function updatePhaseDaggers(ctx: WeaponWorldContext, w: OwnedWeapon, totalRateMult: number): void {
  const { player, enemies, playerBullets } = ctx;
  if (player.inStillpoint) return;

  const baseSpacing = w.evolved ? 34 : Math.max(39.5, 62 - w.level * 4.5);
  const rateScale = 1 + (totalRateMult - 1) * 0.65;
  const projScale = 1 + player.bonusProjectiles * 0.35;
  const spacing = Math.max(16, baseSpacing / (Math.max(0.55, rateScale) * projScale));
  if (player.distanceMovedSinceDagger < spacing) return;
  player.distanceMovedSinceDagger -= spacing;
  if (player.distanceMovedSinceDagger > spacing) player.distanceMovedSinceDagger = 0;

  const maxPlanted = (w.evolved ? 22 : 6 + w.level * 2) + player.bonusProjectiles * 3;
  const releaseOldestIfFull = () => {
    let currentPlanted = 0;
    let oldest: PlayerBullet | null = null;
    for (const b of playerBullets) {
      if (b.kind === 'dagger_planted') {
        currentPlanted++;
        if (!oldest) oldest = b;
      }
    }
    // When at planted cap, automatically release the oldest dagger as a homing blade so solo play never stalls
    if (currentPlanted >= maxPlanted && oldest) {
      oldest.kind = 'dagger_homing';
      oldest.hitSet.clear();
      oldest.age = 0;
      oldest.maxAge = 2.0;
      oldest.homing = 10.5;
      const target = findNearestEnemy(oldest.x, oldest.y, enemies, 640, true);
      const ang = target
        ? Math.atan2(target.y - oldest.y, target.x - oldest.x)
        : player.facingAngle;
      const spd = 470 * player.projectileSpeedMult;
      oldest.vx = Math.cos(ang) * spd;
      oldest.vy = Math.sin(ang) * spd;
      oldest.targetId = target?.id;
      sound.playShoot('dagger');
    }
  };

  releaseOldestIfFull();
  spawnPlantedDagger(ctx, w, player.x, player.y);

  // Echo Matrix relic support for Phase Daggers: every 4th drop plants a twin dagger!
  if (player.relics.includes('echo_salvo')) {
    player.echoSalvoCounter++;
    if (player.echoSalvoCounter >= 4) {
      player.echoSalvoCounter = 0;
      releaseOldestIfFull();
      spawnPlantedDagger(ctx, w, player.x + (Math.random() - 0.5) * 14, player.y + (Math.random() - 0.5) * 14);
    }
  }
}

// Weapon 7: Chrono Scythe (boomerang blades that hover and shred in Stillpoint)
function updateChronoScythe(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, playerBullets } = ctx;
  if (w.cooldown > 0) return;

  w.cooldown = w.evolved ? 0.9 : Math.max(1.02, 1.55 - w.level * 0.105);
  const count = (w.evolved ? 3 : w.level >= 4 ? 2 : 1) + player.bonusProjectiles;
  const target = findNearestEnemy(player.x, player.y, enemies, 500);
  const baseAng = target
    ? Math.atan2(target.y - player.y, target.x - player.x)
    : player.facingAngle;
  const dmg = (w.evolved ? 52 : 21 + w.level * 5.2) * player.damageMult;
  const speed = 380 * player.projectileSpeedMult;

  sound.playShoot('dagger');
  for (let i = 0; i < count; i++) {
    const ang = baseAng + (i - (count - 1) / 2) * 0.42;
    pushPrimaryBullet(playerBullets, {
      id: ctx.nextId(),
      kind: 'scythe',
      x: player.x,
      y: player.y,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      radius: (w.evolved ? 20 : 14 + w.level * 1.2) * Math.min(1.4, player.areaMult),
      damage: dmg,
      pierce: 99,
      age: 0,
      maxAge: 2.1,
      color: w.evolved ? '#f6c453' : '#ff5c8a',
      homing: 0,
      hitSet: new Set(),
      evolved: w.evolved,
      spinAngle: 0,
      stillpointLaunchTimer: player.inStillpoint ? 0.16 : 0,
      returnPhase: false
    });
  }
}

// Weapon 8: Ricochet Shard (bouncing needles that split on hit in Stillpoint)
function updateRicochetShard(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, playerBullets } = ctx;
  if (w.cooldown > 0) return;

  w.cooldown = w.evolved ? 0.3 : Math.max(0.36, 0.59 - w.level * 0.046);
  const count = (w.evolved ? 3 : w.level >= 3 ? 2 : 1) + player.bonusProjectiles;
  const target = findNearestEnemy(player.x, player.y, enemies, 540);
  const baseAng = target
    ? Math.atan2(target.y - player.y, target.x - player.x)
    : player.facingAngle;
  const dmg = (w.evolved ? 42 : 25 + w.level * 2.6) * player.damageMult;
  const speed = 560 * player.projectileSpeedMult;

  sound.playShoot('pulse');
  for (let i = 0; i < count; i++) {
    const ang = baseAng + (i - (count - 1) / 2) * 0.22;
    pushPrimaryBullet(playerBullets, {
      id: ctx.nextId(),
      kind: 'ricochet',
      x: player.x,
      y: player.y,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      radius: 5.5,
      damage: dmg,
      pierce: 1,
      bounces: w.evolved ? 9 : 2 + w.level,
      age: 0,
      maxAge: 1.9,
      color: w.evolved ? '#f6c453' : '#5ce1e6',
      homing: 0,
      hitSet: new Set(),
      evolved: w.evolved
    });
  }
}

// Weapon 9: Nova Pulse (thermal shockwave aura; charges burst during Stillpoint)
function updateNovaPulse(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player } = ctx;
  if (player.inStillpoint) return; // Charges silently for release burst!
  if (w.cooldown > 0) return;

  const blastMult = getBlastMult(player);
  const projArea = 1 + player.bonusProjectiles * 0.1;
  const projDmg = 1 + player.bonusProjectiles * 0.22;
  w.cooldown = w.evolved ? 0.88 : Math.max(1.0, 1.48 - w.level * 0.095);
  const radius = (114 + w.level * 12 + (w.evolved ? 32 : 0)) * player.areaMult * blastMult * projArea;
  const dmg = (w.evolved ? 250 : 34 + w.level * 30) * player.damageMult * blastMult * projDmg;
  fireNovaWave(ctx, radius, dmg, w.evolved, false);
}

function fireNovaWave(
  ctx: WeaponWorldContext,
  radius: number,
  dmg: number,
  evolved: boolean,
  isStillpointBurst: boolean
): void {
  const { player, enemies, hazards, particles } = ctx;
  const color = isStillpointBurst || evolved ? '#e2a93b' : '#e08538';
  sound.playShoot('mortar');
  particles.ripple(player.x, player.y, radius * 1.15, isStillpointBurst ? 16 : 9, color, 0.42);
  hazards.push({
    id: ctx.nextId(),
    kind: 'nova_wave',
    x: player.x,
    y: player.y,
    radius: 18,
    maxRadius: radius,
    damagePerSec: 0,
    age: 0,
    maxAge: 0.28,
    color,
    collapsed: false,
    evolved,
    pullStrength: 0
  });

  for (const e of [...enemies]) {
    if (e.hp <= 0) continue;
    const dx = e.x - player.x;
    const dy = e.y - player.y;
    const d = Math.hypot(dx, dy) || 1;
    const hitScale = getEnemyCircleHitScale(e, player.x, player.y, radius);
    if (hitScale > 0) {
      ctx.damageEnemy(e, dmg * hitScale, color, isStillpointBurst, 'nova_pulse');
      if (!ctx.isPlaying()) return;
      if (!e.isBoss && e.hp > 0) {
        const push = isStillpointBurst ? 56 : 32;
        e.x += (dx / d) * push;
        e.y += (dy / d) * push;
      }
    }
  }
  ctx.damageShrinesInRadius(player.x, player.y, radius, dmg);
}

// Weapon 10: Rail Pylons (autonomous beacons linking with laser tripwires in Stillpoint)
function updateRailTurret(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, pylons } = ctx;
  if (w.cooldown > 0) return;

  const projSpeed = 1 + player.bonusProjectiles * 0.25;
  w.cooldown = (w.evolved ? 1.9 : Math.max(2.1, 3.2 - w.level * 0.22)) / projSpeed;
  const maxPylons = (w.evolved ? 5 : 2 + Math.floor(w.level / 2)) + Math.min(3, player.bonusProjectiles);
  if (pylons.length >= maxPylons) {
    pylons.shift();
  }
  const ang = Math.random() * Math.PI * 2;
  const orbDmg = player.relics.includes('orbital_overdrive') ? 1.32 : 1.0;
  pylons.push({
    id: ctx.nextId(),
    x: player.x + Math.cos(ang) * 42,
    y: player.y + Math.sin(ang) * 42,
    age: 0,
    maxAge: w.evolved ? 15 : 12,
    fireTimer: 0.2,
    evolved: w.evolved,
    damage: (w.evolved ? 40 : 15 + w.level * 4.4) * player.damageMult * orbDmg
  });
  ctx.particles.ring(player.x + Math.cos(ang) * 42, player.y + Math.sin(ang) * 42, '#f6c453', 14, 0.26);
}

function updateActivePylons(
  ctx: WeaponWorldContext,
  dtWorld: number,
  dtReal: number,
  totalRateMult: number
): void {
  const { player, enemies, pylons, playerBullets, lasers } = ctx;
  const opticLv = player.passives.find((p) => p.id === 'optic_relay')?.level ?? 0;

  for (let i = pylons.length - 1; i >= 0; i--) {
    const py = pylons[i];
    py.age += dtWorld;
    if (py.age >= py.maxAge) {
      pylons.splice(i, 1);
      continue;
    }

    py.fireTimer -= (player.inStillpoint ? dtReal * 0.54 : dtWorld) * totalRateMult;
    if (py.fireTimer <= 0) {
      if (player.inStillpoint && pylons.length >= 2) {
        // Tripwire beam between pylons (avoid firing a duplicate reverse segment when only 2 pylons exist)
        py.fireTimer = 0.28;
        if (pylons.length === 2 && i === 1) continue;
        const next = pylons[(i + 1) % pylons.length];
        const beamW = (py.evolved ? 11 : 7) * (1 + opticLv * 0.14);
        lasers.push({
          x1: py.x,
          y1: py.y,
          x2: next.x,
          y2: next.y,
          width: beamW,
          color: '#f6c453',
          alpha: 1,
          life: 0.22,
          maxLife: 0.22,
          isEnemy: false
        });
        for (const e of [...enemies]) {
          if (e.hp <= 0) continue;
          const hitScale = getEnemyLineHitScale(e, py.x, py.y, next.x, next.y, beamW * 0.8 + 4);
          if (hitScale > 0) {
            ctx.damageEnemy(e, py.damage * 1.35 * hitScale, '#f6c453', true, 'rail_turret');
            if (!ctx.isPlaying()) return;
          }
        }
        ctx.damageShrinesAlongLine(py.x, py.y, next.x, next.y, beamW * 0.8 + 4, py.damage * 1.35);
      } else {
        py.fireTimer = py.evolved ? 0.48 : 0.62;
        const target = findNearestEnemy(py.x, py.y, enemies, 470);
        if (target) {
          const ang = Math.atan2(target.y - py.y, target.x - py.x);
          const spd = 480 * player.projectileSpeedMult;
          pushPrimaryBullet(playerBullets, {
            id: ctx.nextId(),
            kind: 'pulse',
            x: py.x,
            y: py.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            radius: 4.5,
            damage: py.damage,
            pierce: py.evolved ? 2 : 1,
            age: 0,
            maxAge: 0.95,
            color: '#f6c453',
            homing: 0,
            hitSet: new Set(),
            evolved: py.evolved,
            sourceKey: 'rail_turret'
          });
        }
      }
    }
  }
}

export function spawnPlantedDagger(
  ctx: WeaponWorldContext,
  w: OwnedWeapon,
  x: number,
  y: number
): void {
  const dmg = (w.evolved ? 54 : 13 + w.level * 6) * ctx.player.damageMult;
  pushPrimaryBullet(ctx.playerBullets, {
    id: ctx.nextId(),
    kind: 'dagger_planted',
    x,
    y,
    vx: 0,
    vy: 0,
    radius: 7,
    damage: dmg,
    pierce: w.evolved ? 3 : 2,
    age: 0,
    maxAge: 9.0,
    color: '#ff66e5',
    homing: 0,
    hitSet: new Set(),
    evolved: w.evolved
  });
}

// Weapon 11: Cryo Ring (chills enemies; Stillpoint shatters chilled foes)
export function updateFrostNova(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, playerBullets, hazards, particles } = ctx;
  const blastMult = getBlastMult(player);
  if (ctx.justEnteredStillpoint && player.frostShatterCooldown <= 0) {
    // Snapshot chilled targets FIRST so shatter AoE chilling neighbors never chains unpredictably with spawn order
    const range = (310 + w.level * 24) * player.areaMult;
    const chilledTargets = enemies.filter(
      (e) =>
        e.hp > 0 &&
        e.chillTimer &&
        e.chillTimer > 0 &&
        Math.hypot(e.x - player.x, e.y - player.y) <= range
    );
    let shattered = 0;
    const projShatter = 1 + player.bonusProjectiles * 0.18;
    const shatterDmg = (w.evolved ? 145 : 40 + w.level * 15) * player.damageMult * blastMult * projShatter;
    for (const e of chilledTargets) {
      if (e.hp <= 0) continue;
      shattered++;
      const burstR = (w.evolved ? 86 : 58) * player.areaMult * blastMult;
      ctx.damageEnemy(e, shatterDmg, '#9be8ff', true, 'frost_nova');
      if (!ctx.isPlaying()) return;
      particles.burst(e.x, e.y, '#9be8ff', 9, 85, 220, 2.1, 0.3);
      hazards.push({
        id: ctx.nextId(),
        kind: 'frost_burst',
        x: e.x,
        y: e.y,
        radius: 14,
        maxRadius: burstR,
        damagePerSec: 0,
        age: 0,
        maxAge: 0.25,
        color: '#7ee8ff',
        collapsed: false,
        evolved: w.evolved,
        pullStrength: 0,
        sourceKey: 'frost_nova'
      });
      for (const other of [...enemies]) {
        if (
          other.id !== e.id &&
          other.hp > 0 &&
          Math.hypot(other.x - e.x, other.y - e.y) <= burstR + other.radius
        ) {
          other.chillTimer = Math.max(other.chillTimer ?? 0, 2.0);
          ctx.damageEnemy(other, shatterDmg * 0.45, '#9be8ff', false, 'frost_nova');
          if (!ctx.isPlaying()) return;
        }
      }
    }
    if (shattered > 0) {
      player.frostShatterCooldown = 1.1;
      sound.playCoreBurst(shattered + 2, false);
      particles.callout(player.x, player.y - 42, `SHATTER ×${shattered}`, '#9be8ff', 1.15, 0.85);
    }
  }

  if (w.cooldown > 0) return;
  w.cooldown = w.evolved ? 0.52 : Math.max(0.6, 1.0 - w.level * 0.08);

  const ringCount = (w.evolved ? 7 : 4 + Math.floor(w.level / 2)) + player.bonusProjectiles * 2;
  const dmg = (w.evolved ? 44 : 18 + w.level * 4) * player.damageMult;
  const spd = 385 * player.projectileSpeedMult;
  const tgt = findNearestEnemy(player.x, player.y, enemies, 480, true);
  const base = tgt ? Math.atan2(tgt.y - player.y, tgt.x - player.x) : ctx.time * 1.3;

  // Tight forward frost salvo (2 bolts, 3 evolved) for reliable single-target DPS + radial chill ring
  const frontOffsets = w.evolved ? [-0.09, 0, 0.09] : [-0.06, 0.06];
  const angles: number[] = frontOffsets.map((off) => base + off);
  for (let i = 1; i < ringCount; i++) {
    angles.push(base + (i * Math.PI * 2) / ringCount);
  }

  sound.playShoot('pulse');
  for (const ang of angles) {
    pushPrimaryBullet(playerBullets, {
      id: ctx.nextId(),
      kind: 'frost_bolt',
      x: player.x + Math.cos(ang) * 14,
      y: player.y + Math.sin(ang) * 14,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      radius: 6,
      damage: dmg,
      pierce: w.evolved ? 4 : 2,
      age: 0,
      maxAge: 0.95,
      color: '#7ee8ff',
      homing: 0,
      hitSet: new Set(),
      evolved: w.evolved
    });
  }
}

// Weapon 12: Swarm Missiles (homing rockets + Stillpoint lock-on salvo)
function updateSwarmMissiles(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, playerBullets } = ctx;
  const blastMult = getBlastMult(player);
  if (player.inStillpoint) {
    // Clamp leftover normal-fire cooldown on Stillpoint entry so short holds paint locks right away
    if (ctx.justEnteredStillpoint) {
      w.cooldown = Math.min(w.cooldown, 0.04);
    }
    // Paint lock-on reticles while in Stillpoint!
    if (w.cooldown > 0) return;
    const maxLocks = (w.evolved ? 18 : 5 + w.level * 2) + player.bonusProjectiles * 2;
    if (player.missileLocks.length < maxLocks) {
      const candidates = enemies.filter((e) => e.hp > 0 && Math.hypot(e.x - player.x, e.y - player.y) < 520);
      if (candidates.length > 0) {
        w.cooldown = w.evolved ? 0.095 : 0.14;
        const pick = candidates[player.missileLocks.length % candidates.length];
        player.missileLocks.push(pick.id);
        sound.playGraze(player.missileLocks.length);
      }
    }
    return;
  }

  if (w.cooldown > 0) return;
  w.cooldown = w.evolved ? 0.52 : Math.max(0.66, 1.04 - w.level * 0.075);
  const count = (w.evolved ? 4 : w.level >= 4 ? 3 : 2) + player.bonusProjectiles;
  const dmg = (w.evolved ? 46 : 21 + w.level * 4.2) * player.damageMult;
  const spd = 420 * player.projectileSpeedMult;

  sound.playShoot('mortar');
  for (let i = 0; i < count; i++) {
    const launchAng = player.facingAngle + (i % 2 === 0 ? 1 : -1) * (0.75 + Math.random() * 0.5);
    const target = findNearestEnemy(player.x, player.y, enemies, 580, true);
    pushPrimaryBullet(playerBullets, {
      id: ctx.nextId(),
      kind: 'missile',
      x: player.x,
      y: player.y,
      vx: Math.cos(launchAng) * spd,
      vy: Math.sin(launchAng) * spd,
      radius: 6,
      damage: dmg,
      pierce: 1,
      age: 0,
      maxAge: 2.3,
      color: w.evolved ? '#f6c453' : '#ff7b47',
      homing: 8.5,
      targetId: target?.id,
      hitSet: new Set(),
      evolved: w.evolved,
      blastRadius: (w.evolved ? 56 : 38) * player.areaMult * blastMult
    });
  }
}

function launchLockedMissiles(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, playerBullets } = ctx;
  const blastMult = getBlastMult(player);
  const dmg = (w.evolved ? 66 : 24 + w.level * 7) * player.damageMult;
  const spd = 460 * player.projectileSpeedMult;
  sound.playShoot('mortar');
  player.missileLocks.forEach((tid, idx) => {
    const spread = (idx / Math.max(1, player.missileLocks.length)) * Math.PI * 2;
    pushPrimaryBullet(playerBullets, {
      id: ctx.nextId(),
      kind: 'missile',
      x: player.x,
      y: player.y,
      vx: Math.cos(spread) * spd,
      vy: Math.sin(spread) * spd,
      radius: 6.5,
      damage: dmg,
      pierce: 1,
      age: 0,
      maxAge: 2.5,
      color: '#f6c453',
      homing: 11.5,
      targetId: tid,
      hitSet: new Set(),
      evolved: w.evolved,
      blastRadius: (w.evolved ? 64 : 44) * player.areaMult * blastMult
    });
  });
  ctx.particles.callout(player.x, player.y - 38, `SALVO ×${player.missileLocks.length}`, '#ff7b47', 1.15, 0.85);
  player.missileLocks.length = 0;
}

// Weapon 13: Gravity Flail (tethered wrecking orb knocking waves back)
function updateGravFlail(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, hazards, particles } = ctx;
  const tickInterval = player.inStillpoint ? 0.115 : 0.18;
  if (w.auxTimer < tickInterval) return;
  w.auxTimer -= tickInterval;

  // Echo Matrix relic support for orbitals: every 4th flail tick deals a crushing bonus strike!
  let echoBonus = 1;
  if (player.relics.includes('echo_salvo')) {
    player.echoSalvoCounter++;
    if (player.echoSalvoCounter >= 4) {
      player.echoSalvoCounter = 0;
      echoBonus = 1.65;
    }
  }

  const flails = getGravityFlailPositions(player);
  const orbDmg = player.relics.includes('orbital_overdrive') ? 1.32 : 1.0;
  const dmg =
    (w.evolved ? 64 : 26 + w.level * 6.5) *
    (player.inStillpoint ? 1.35 : 1) *
    player.damageMult *
    orbDmg *
    echoBonus;
  const heavyLv = player.passives.find((p) => p.id === 'heavy_frame')?.level ?? 0;
  const push = (26 + heavyLv * 6) * (player.inStillpoint ? 1.35 : 1);

  for (const fl of flails) {
    let slammed = false;
    for (const e of [...enemies]) {
      if (e.hp <= 0) continue;
      const dx = e.x - fl.x;
      const dy = e.y - fl.y;
      const dist = Math.hypot(dx, dy) || 1;
      const hitScale = getEnemyCircleHitScale(e, fl.x, fl.y, fl.radius);
      if (hitScale > 0) {
        slammed = true;
        ctx.damageEnemy(e, dmg * hitScale, fl.evolved ? '#f5d256' : '#e08538', player.inStillpoint, 'grav_flail');
        if (!ctx.isPlaying()) return;
        if (!e.isBoss && e.hp > 0) {
          e.x += (dx / dist) * push;
          e.y += (dy / dist) * push;
        }
      }
    }
    ctx.damageShrinesInRadius(fl.x, fl.y, fl.radius, dmg);
    if (slammed && fl.evolved && hazards.length < 18 && Math.random() < 0.28) {
      particles.ripple(fl.x, fl.y, 75 * player.areaMult, 9, '#f5d256', 0.3);
      const corrLv = player.passives.find((p) => p.id === 'corrosive_vat')?.level ?? 0;
      hazards.push({
        id: ctx.nextId(),
        kind: 'crater',
        x: fl.x,
        y: fl.y,
        radius: 52 * player.areaMult,
        damagePerSec: dmg * 0.9,
        age: 0,
        maxAge: 2.2 * (1 + corrLv * 0.2),
        color: '#e08538',
        collapsed: false,
        evolved: false,
        pullStrength: 0,
        sourceKey: 'grav_flail'
      });
    }
  }
}

// Weapon 14: Caustic Jet (corrosive acid spray leaving melt puddles)
function updateAcidSprayer(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, playerBullets } = ctx;
  if (w.cooldown > 0) return;

  const inFocus = player.inStillpoint;
  w.cooldown = inFocus
    ? w.evolved ? 0.16 : 0.22
    : w.evolved ? 0.26 : Math.max(0.31, 0.54 - w.level * 0.045);

  const tgt = findNearestEnemy(player.x, player.y, enemies, inFocus ? 520 : 320, inFocus);
  const baseAng = tgt ? Math.atan2(tgt.y - player.y, tgt.x - player.x) : player.facingAngle;
  const count = (w.evolved ? 4 : w.level >= 3 ? 3 : 2) + Math.min(3, player.bonusProjectiles);
  const corrLv = player.passives.find((p) => p.id === 'corrosive_vat')?.level ?? 0;
  const dmg = (w.evolved ? 26 : 10 + w.level * 2.6) * (1 + corrLv * 0.2) * player.damageMult;
  const spd = (inFocus ? 480 : 300) * player.projectileSpeedMult;

  sound.playShoot('pulse');
  for (let i = 0; i < count; i++) {
    const spread = inFocus ? 0.12 : 0.34;
    const ang = baseAng + (i - (count - 1) / 2) * spread + (Math.random() - 0.5) * 0.08;
    pushPrimaryBullet(playerBullets, {
      id: ctx.nextId(),
      kind: 'acid_glob',
      x: player.x + Math.cos(ang) * 14,
      y: player.y + Math.sin(ang) * 14,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      radius: 6,
      damage: dmg,
      pierce: inFocus || w.evolved ? 2 : 1,
      age: 0,
      maxAge: inFocus ? 0.95 : 0.65,
      color: '#78d65c',
      homing: 0,
      hitSet: new Set(),
      evolved: w.evolved,
      blastRadius: (44 + w.level * 5) * player.areaMult
    });
  }
}

// Weapon 15: Helios Prism (refracting laser beams splitting into multi-way rays in Stillpoint)
function updateMirrorBeam(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, lasers, particles } = ctx;
  if (w.cooldown > 0) return;

  const inFocus = player.inStillpoint;
  w.cooldown = inFocus
    ? w.evolved ? 0.26 : 0.34
    : w.evolved ? 0.36 : Math.max(0.44, 0.72 - w.level * 0.055);

  const opticLv = player.passives.find((p) => p.id === 'optic_relay')?.level ?? 0;
  const beamW = (w.evolved ? 13 : 7 + w.level * 1.1) * player.areaMult * (1 + opticLv * 0.14);
  const beamLen = (inFocus ? 520 : 410) * (1 + opticLv * 0.1);
  const projDmgMult = 1 + player.bonusProjectiles * 0.14;
  const dmg = (w.evolved ? 102 : 28 + w.level * 11.5) * (inFocus ? 1.2 : 1) * projDmgMult * player.damageMult;
  const tgt = findNearestEnemy(player.x, player.y, enemies, beamLen, true);
  const baseAng = tgt ? Math.atan2(tgt.y - player.y, tgt.x - player.x) : player.facingAngle;

  // Symmetric non-overlapping refraction fan (never duplicates existing ray angles!)
  const baseRays = w.evolved ? 5 : inFocus ? 3 : 1;
  const extraPairs = Math.min(2, player.bonusProjectiles);
  const totalRays = baseRays + extraPairs * 2;
  const stepAng = w.evolved ? 0.16 : inFocus ? 0.18 : 0.16;
  const rayOffsets: number[] = [];
  for (let i = 0; i < totalRays; i++) {
    rayOffsets.push((i - (totalRays - 1) / 2) * stepAng);
  }

  sound.playShoot('rail');
  for (const off of rayOffsets) {
    const ang = baseAng + off;
    const ex = player.x + Math.cos(ang) * beamLen;
    const ey = player.y + Math.sin(ang) * beamLen;
    lasers.push({
      x1: player.x,
      y1: player.y,
      x2: ex,
      y2: ey,
      width: beamW,
      color: w.evolved ? '#ffe27a' : '#f0bc42',
      alpha: 1,
      life: 0.2,
      maxLife: 0.2,
      isEnemy: false
    });

    let firstHit: Enemy | null = null;
    for (const e of [...enemies]) {
      if (e.hp <= 0) continue;
      const hitScale = getEnemyLineHitScale(e, player.x, player.y, ex, ey, beamW * 0.6);
      if (hitScale > 0) {
        if (!firstHit) firstHit = e;
        ctx.damageEnemy(e, dmg * hitScale, '#f0bc42', inFocus, 'mirror_beam');
        if (!ctx.isPlaying()) return;
        particles.burst(e.x, e.y, '#f0bc42', 3, 40, 110, 2.2, 0.2);
      }
    }
    ctx.damageShrinesAlongLine(player.x, player.y, ex, ey, beamW * 0.6, dmg);

    // Bounce off first struck target into a refracted secondary beam!
    if (firstHit && Math.abs(off) < 0.001) {
      const next = findNearestEnemy(firstHit.x, firstHit.y, enemies, 260, false, firstHit.id);
      if (next) {
        lasers.push({
          x1: firstHit.x,
          y1: firstHit.y,
          x2: next.x,
          y2: next.y,
          width: beamW * 0.8,
          color: '#fff2b8',
          alpha: 1,
          life: 0.2,
          maxLife: 0.2,
          isEnemy: false
        });
        ctx.damageEnemy(next, dmg * 0.85, '#fff2b8', true, 'mirror_beam');
        if (!ctx.isPlaying()) return;
      }
    }
  }
}

// Weapon 16: Seeker Mines (hovering proximity mines that remotely double-blast on Stillpoint)
function updateShatterMine(ctx: WeaponWorldContext, w: OwnedWeapon): void {
  const { player, enemies, playerBullets } = ctx;
  if (player.inStillpoint || w.cooldown > 0) return;

  const maxMines = (w.evolved ? 12 : 7) + player.bonusProjectiles * 2;
  let activeMines = 0;
  for (const b of playerBullets) {
    if (b.kind === 'seeker_mine') activeMines++;
  }
  if (activeMines >= maxMines) return;

  w.cooldown = w.evolved ? 0.68 : Math.max(0.79, 1.24 - w.level * 0.09);
  const blastMult = getBlastMult(player);
  const count = (w.evolved ? 2 : w.level >= 4 ? 2 : 1) + Math.min(2, player.bonusProjectiles);
  const dmg = (w.evolved ? 72 : 44 + w.level * 5.2) * blastMult * player.damageMult;
  const blastR = (64 + w.level * 6) * player.areaMult * blastMult;
  const tgt = findNearestEnemy(player.x, player.y, enemies, 480);

  sound.playShoot('mortar');
  for (let i = 0; i < count; i++) {
    const ang = tgt
      ? Math.atan2(tgt.y - player.y, tgt.x - player.x) + (i - (count - 1) / 2) * 0.45
      : Math.random() * Math.PI * 2;
    pushPrimaryBullet(playerBullets, {
      id: ctx.nextId(),
      kind: 'seeker_mine',
      x: player.x + Math.cos(ang) * 18,
      y: player.y + Math.sin(ang) * 18,
      vx: Math.cos(ang) * 185,
      vy: Math.sin(ang) * 185,
      radius: 8,
      damage: dmg,
      pierce: 1,
      age: 0,
      maxAge: 6.5,
      color: w.evolved ? '#f0bc42' : '#e0533c',
      homing: 3.4,
      targetId: tgt?.id,
      hitSet: new Set(),
      evolved: w.evolved,
      blastRadius: blastR
    });
  }
}

export function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
