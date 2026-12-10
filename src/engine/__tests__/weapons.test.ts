import { describe, expect, it } from 'vitest';
import { createInitialEquipmentState } from '../../data/equipment';
import { MAX_PRIMARY_PLAYER_BULLETS, updateWeapons, WeaponWorldContext } from '../weapons';
import { ParticleSystem } from '../particles';
import { PlayerBullet, PlayerState } from '../../types';

function makeMinimalPlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    facingAngle: 0,
    hp: 100,
    maxHp: 100,
    shield: 0,
    maxShield: 0,
    shieldRegenTimer: 0,
    shieldHitDelay: 0,
    invulnTimer: 0,
    hitInvulnTimer: 0,
    contactInvulnTimer: 0,
    hitSfxCooldown: 0,
    hitFlash: 0,
    kineticCharge: 100,
    maxKineticCharge: 100,
    inStillpoint: false,
    stillpointBlend: 0,
    stillpointTimeHeld: 0,
    coreCooldown: 0,
    coreCooldownMax: 4,
    level: 1,
    xp: 0,
    xpToNext: 10,
    rerolls: 1,
    grazeCombo: 0,
    grazeComboTimer: 0,
    grazeHealCounter: 0,
    grazeBurstCounter: 0,
    momentum: 0,
    surgeTier: 1,
    surgeTimer: 0,
    frenzyTimer: 0,
    berserkStacks: 0,
    berserkTimer: 0,
    lastStandUsed: false,
    missileLocks: [],
    inOverclockRing: false,
    moveSpeed: 220,
    damageMult: 1,
    bossDmgMult: 1,
    critChance: 0,
    critMult: 1.75,
    fireRateMult: 1,
    areaMult: 1,
    corePowerMult: 1,
    chargeRateMult: 1,
    stillpointDrainMult: 1,
    grazeRadius: 36,
    magnetRadius: 85,
    xpMult: 1,
    shardMult: 1,
    bonusProjectiles: 0,
    projectileSpeedMult: 1,
    slowPower: 0.35,
    slowDmgMult: 1,
    armor: 0,
    modules: ['heavy_ordnance'],
    weapons: [{ id: 'pulse_lance', level: 1, evolved: false, cooldown: 0, auxTimer: 0 }],
    passives: [],
    equipment: [],
    relics: ['echo_salvo'],
    pacts: [],
    curses: [],
    equipState: createInitialEquipmentState(),
    trail: [],
    trailSampleTimer: 0,
    distanceMovedSinceDagger: 0,
    distanceMovedSinceMine: 0,
    momentumMoveTime: 0,
    kineticOvershield: 0,
    kineticShieldDelay: 0,
    empCooldown: 0,
    exitVortexCooldown: 0,
    reflexCooldown: 0,
    freeFocusTimer: 0,
    shotCounter: 0,
    bloodKillCounter: 0,
    bloodSpeedTimer: 0,
    grazeSparkCounter: 0,
    valkyrieGrazeCounter: 0,
    railChargeTime: 0,
    flailAngle: 0,
    xpNovaCounter: 0,
    echoSalvoCounter: 0,
    haloOrbitAngle: 0,
    droneOrbitAngle: 0,
    prismDrones: [],
    stallTimer: 0,
    stallMaxTimer: 2.4,
    coldStartReady: false,
    coldStartCooldown: 0,
    snapFocusReady: false,
    snapFocusCooldown: 0,
    frostShatterCooldown: 0,
    novaExitCooldown: 0,
    pyreExitCooldown: 0,
    ghostStepCooldown: 0,
    reaperBossFocusCooldown: 0,
    bloodBossHitCounter: 0,
    scrapHasteTimer: 0,
    capacitorCooldown: 0,
    coreActiveThisHold: false,
    ...overrides
  };
}

describe('Weapon primary bullet cap invariants (R6)', () => {
  it('still counts Echo Matrix volleys and grants Heavy Ordnance + Prism pierce when pinned at 200 bullets', () => {
    const player = makeMinimalPlayer();
    let seq = 1;
    const playerBullets: PlayerBullet[] = Array.from({ length: MAX_PRIMARY_PLAYER_BULLETS }, () => ({
      id: seq++,
      kind: 'pulse',
      x: 0,
      y: 0,
      vx: 10,
      vy: 0,
      radius: 4,
      damage: 10,
      pierce: 1,
      age: 0,
      maxAge: 2,
      color: '#4beee0',
      homing: 0,
      hitSet: new Set()
    }));

    const ctx: WeaponWorldContext = {
      player,
      vesselId: 'prism',
      enemies: [
        {
          id: 9999,
          kind: 'turret',
          x: 120,
          y: 0,
          vx: 0,
          vy: 0,
          angle: 0,
          radius: 15,
          hp: 500,
          maxHp: 500,
          speed: 50,
          xpValue: 10,
          scoreValue: 50,
          isElite: false,
          isBoss: false,
          fireTimer: 2,
          stateTimer: 0,
          phase: 1,
          patternIndex: 0,
          hitFlash: 0,
          accent: '#ff3864'
        }
      ],
      playerBullets,
      enemyBullets: [],
      pylons: [],
      hazards: [],
      nodes: [],
      lasers: [],
      particles: new ParticleSystem(),
      accentColor: '#4cb5ab',
      time: 10,
      justEnteredStillpoint: false,
      justExitedStillpoint: false,
      damageEnemy: () => {},
      damageShrinesInRadius: () => {},
      damageShrinesAlongLine: () => {},
      spawnXp: () => {},
      isPlaying: () => true,
      nextId: () => seq++
    };

    const idBefore = seq;
    updateWeapons(ctx, 0.016, 0.016);

    // Array length remained capped at 200, yet Echo Matrix incremented AND newly fired shots got Heavy Ordnance + Prism pierce (+2)
    expect(playerBullets.length).toBe(MAX_PRIMARY_PLAYER_BULLETS);
    expect(player.echoSalvoCounter).toBe(1);
    const newlySpawned = playerBullets.filter((b) => b.id >= idBefore);
    expect(newlySpawned.length).toBeGreaterThan(0);
    for (const b of newlySpawned) {
      // Base pulse lance Lv1 pierce is 1; Heavy Ordnance (+1) + Prism hull (+1) = 3
      expect(b.pierce).toBe(3);
    }
  });
});
