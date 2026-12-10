import { sound } from '../audio';
import { bridge } from '../bridge';
import { HEAT_MODS, RELICS } from '../data/builds';
import {
  canRerollDropPodChoices,
  createInitialEquipmentState,
  EQUIPMENT,
  generateDropPodChoices,
  getAegisSpecs,
  getCiwsSpecs,
  getCombinedEcmSpecs,
  getEquipmentInstances,
  getHoloDecoySpecs,
  getTargetPainterSpecs,
  getWelderSpecs,
  MAX_EQUIPMENT_SLOTS
} from '../data/equipment';
import { FINISHES, getEffectVisualParams } from '../data/finishes';
import { getActiveLoadout } from '../data/loadout';
import {
  AD_BOOST_CRATE_MULT,
  consumeCrateBoostRun,
  evaluateMilestones,
  getEquippedAuraItem,
  getEquippedCoating,
  getEquippedTrailItem,
  persistMetaSave
} from '../data/meta';
import { SECTORS } from '../data/sectors';
import {
  canRerollUpgradeChoices,
  generateUpgradeChoices,
  MAX_PASSIVE_SLOTS,
  MAX_WEAPON_SLOTS,
  PACTS,
  PASSIVES,
  WEAPONS
} from '../data/upgrades';
import { VESSELS } from '../data/vessels';
import {
  BlinkDecoy,
  BossEnclosure,
  CoreId,
  DraftKind,
  Enemy,
  EnemyBullet,
  GamePhase,
  HazardZone,
  HeatId,
  HoloDecoy,
  LaserBeam,
  MetaSave,
  MeteorStrike,
  PactId,
  PassiveId,
  PhaseEcho,
  Pickup,
  PlayerBullet,
  PlayerBulletKind,
  PlayerState,
  RailPylon,
  RelicId,
  RunStats,
  SectorEnvState,
  SectorId,
  SkinId,
  UpgradeChoice,
  VesselId,
  WakeMine,
  WeaponId,
  WorldNode
} from '../types';
import {
  BOSS_SCHEDULE,
  EnemyWorldContext,
  onEnemyDeathSplit,
  spawnEnemy,
  updateEnemies,
  updateWaveDirector
} from './enemies';
import { InputController } from './input';
import { ParticleSystem } from './particles';
import { WastelandRenderer } from './renderer';
import {
  findNearestEnemy,
  getBlastMult,
  getEnemyCircleHitScale,
  getEnemyLineHitScale,
  MAX_TOTAL_PLAYER_BULLETS,
  pointToSegmentDist,
  spawnPlantedDagger,
  updateWeapons,
  WeaponWorldContext
} from './weapons';

export interface HudSnapshot {
  phase: GamePhase;
  elapsed: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  charge: number;
  maxCharge: number;
  inStillpoint: boolean;
  level: number;
  xp: number;
  xpToNext: number;
  score: number;
  grazeCombo: number;
  surgeTier: number;
  surgeActive: boolean;
  stalled: boolean;
  weapons: PlayerState['weapons'];
  passives: PlayerState['passives'];
  equipment: PlayerState['equipment'];
  relics: RelicId[];
  maxWeaponSlots: number;
  maxPassiveSlots: number;
  maxEquipmentSlots: number;
  boss: { name: string; hp: number; maxHp: number } | null;
  bossWarning: string | null;
  eventBanner: string | null;
  endlessMode: boolean;
  rerolls: number;
}

export interface GameCallbacks {
  onPhaseChange: (phase: GamePhase, choices?: UpgradeChoice[], stats?: RunStats) => void;
  onHudTick: (hud: HudSnapshot) => void;
  onUnlockNotice: (text: string) => void;
}

export class StillpointGame {
  private canvas: HTMLCanvasElement;
  private renderer: WastelandRenderer;
  private input: InputController;
  private particles = new ParticleSystem();
  private callbacks: GameCallbacks;
  private save: MetaSave;

  phase: GamePhase = 'menu';
  player!: PlayerState;
  vesselId: VesselId = 'vesper';
  weaponId: WeaponId = 'pulse_lance';
  coreId: CoreId = 'deflector';
  skinId: SkinId = 'cyanide';
  sectorId: SectorId = 'proving';
  menuSheetOpen = false;

  enemies: Enemy[] = [];
  enemyBullets: EnemyBullet[] = [];
  playerBullets: PlayerBullet[] = [];
  pylons: RailPylon[] = [];
  hazards: HazardZone[] = [];
  nodes: WorldNode[] = [];
  decoys: BlinkDecoy[] = [];
  holoDecoys: HoloDecoy[] = [];
  mines: WakeMine[] = [];
  echoes: PhaseEcho[] = [];
  meteors: MeteorStrike[] = [];
  lasers: LaserBeam[] = [];
  pickups: Pickup[] = [];
  enclosure!: BossEnclosure;
  sectorEnv!: SectorEnvState;
  stats!: RunStats;

  private nextEntityId = 1;
  private runSeq = 0;
  private realTime = 0;
  private worldTime = 0;
  private cameraX = 0;
  private cameraY = 0;
  private shakeMag = 0;
  private hitStopTimer = 0;
  private spawnAccum = { value: 0 };
  private eliteTimer = { value: 0 };
  private nodeTimer = { value: 12 };
  private nextBossIdx = 0;
  private endlessBossTimer = 85;
  private nextEventIdx = 0;
  private endlessEventTimer = 75;
  private nextPodIdx = 0;
  private endlessPodTimer = 65;
  private eventBanner: string | null = null;
  private eventBannerTimer = 0;
  private meteorWavesLeft = 0;
  private meteorSpawnTimer = 0;
  private pendingDraftKind: DraftKind = 'level';
  private currentChoices: UpgradeChoice[] = [];
  private hasUsedStillpoint = false;
  private tutorialTimer = 0;
  private hudThrottle = 0;
  private lastFrameTs = 0;
  private lastCssW = 0;
  private lastCssH = 0;
  private lastDpr = 0;
  private scrapHarvestCounter = 0;
  private bonusHealDmg = 0;
  private crateBoostActive = false;
  private crateBoostConsumed = false;
  private inExecChain = false;
  private inPrismSplit = false;
  private pendingStillpointExit: {
    held: number;
    coreActive: boolean;
    railCharge: number;
    missileLocks: number[];
    ventBoost: boolean;
    hadSnapFocus: boolean;
  } | null = null;
  private metaCommitted = {
    shards: 0,
    kills: 0,
    grazes: 0,
    runCounted: false,
    heatClearCounted: false
  };
  private runStartBestScore = 0;
  private runStartBestTime = 0;
  private runStartBestGraze = 0;
  private loopErrorCount = 0;
  private lastLoopErrorLogAt = 0;

  get isBossDraft(): boolean {
    return this.pendingDraftKind === 'chest';
  }

  get draftKind(): DraftKind {
    return this.pendingDraftKind;
  }

  get maxWeaponSlots(): number {
    return this.player?.modules.includes('specialist_lock') ? 2 : MAX_WEAPON_SLOTS;
  }

  get maxPassiveSlots(): number {
    return MAX_PASSIVE_SLOTS;
  }

  get maxEquipmentSlots(): number {
    return MAX_EQUIPMENT_SLOTS;
  }

  get canRerollCurrentDraft(): boolean {
    if (!this.player || this.player.rerolls <= 0) return false;
    const draftCount = this.player.modules.includes('risk_strict') ? 2 : 3;
    return this.pendingDraftKind === 'pod'
      ? canRerollDropPodChoices(this.player, draftCount)
      : canRerollUpgradeChoices(
          this.player,
          draftCount,
          this.pendingDraftKind === 'chest',
          this.vesselId
        );
  }

  constructor(canvas: HTMLCanvasElement, save: MetaSave, callbacks: GameCallbacks) {
    this.canvas = canvas;
    this.save = save;
    this.callbacks = callbacks;
    this.vesselId = save.selectedVessel;
    this.weaponId = save.selectedWeapon;
    this.coreId = save.selectedCore;
    this.skinId = save.selectedSkin;
    this.sectorId = save.selectedSector;
    this.renderer = new WastelandRenderer(canvas);
    this.input = new InputController(canvas, () => sound.unlock());
    this.input.setControlMode(save.settings.controlMode);
    sound.setSector(this.sectorId);

    this.applyAccentCss();
    // Snapshot pre-run records so mid-run background flushes (M13) never suppress "New best" badges at run end (R10)
    this.runStartBestScore = this.save.bestScore;
    this.runStartBestTime = this.save.bestTimeSec;
    this.runStartBestGraze = this.save.bestSingleParry;
    this.resetWorldState(this.vesselId);
    this.handleResize();
    window.addEventListener('resize', () => this.handleResize());
    window.addEventListener('orientationchange', () => this.handleResize());
    window.addEventListener('load', () => this.handleResize());
    window.visualViewport?.addEventListener('resize', () => this.handleResize());
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.handleResize());
      ro.observe(this.canvas);
    }
    document.addEventListener('visibilitychange', () => {
      sound.setSuspended(document.hidden);
      if (document.hidden) {
        if (this.phase === 'playing') this.pauseGame();
        this.flushRunProgressForBackground();
      }
    });
    window.addEventListener('blur', () => {
      if (this.phase === 'playing') this.pauseGame();
    });
    bridge.onAppLifecycle((ev) => {
      if (ev === 'resign' || ev === 'audio_began') {
        sound.setSuspended(true);
        if (ev === 'resign') {
          if (this.phase === 'playing') this.pauseGame();
          this.flushRunProgressForBackground();
        }
      } else if (ev === 'active' || ev === 'audio_ended') {
        sound.setSuspended(false);
      }
    });
  }

  startLoop(): void {
    this.lastFrameTs = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastFrameTs) / 1000;
      this.lastFrameTs = now;
      const dtReal = Math.min(0.05, Math.max(0.001, rawDt));
      try {
        this.update(dtReal);
        this.renderFrame();
      } catch (err) {
        // Keep the frame loop alive if a transient draw/update error occurs, while logging diagnostics cleanly
        this.loopErrorCount++;
        if (this.loopErrorCount <= 3 || now - this.lastLoopErrorLogAt >= 5000) {
          this.lastLoopErrorLogAt = now;
          console.error(`[STILLPOINT] Frame loop error (#${this.loopErrorCount}):`, err);
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  handleResize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width > 100 ? rect.width : window.innerWidth || 390));
    const h = Math.max(1, Math.round(rect.height > 100 ? rect.height : window.innerHeight || 844));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (w === this.lastCssW && h === this.lastCssH && dpr === this.lastDpr) return;
    this.lastCssW = w;
    this.lastCssH = h;
    this.lastDpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.renderer.resize(w, h, dpr);
  }

  setMenuSheetOpen(open: boolean): void {
    this.menuSheetOpen = open;
  }

  setVessel(id: VesselId): void {
    this.vesselId = id;
    this.save.selectedVessel = id;
    persistMetaSave(this.save);
  }

  setWeapon(id: WeaponId): void {
    this.weaponId = id;
    this.save.selectedWeapon = id;
    persistMetaSave(this.save);
  }

  setCore(id: CoreId): void {
    this.coreId = id;
    this.save.selectedCore = id;
    persistMetaSave(this.save);
  }

  setSkin(id: SkinId): void {
    this.skinId = id;
    this.save.selectedSkin = id;
    this.applyAccentCss();
    persistMetaSave(this.save);
  }

  setSector(id: SectorId): void {
    this.sectorId = id;
    this.save.selectedSector = id;
    if (this.phase === 'menu') {
      this.sectorEnv = this.createEmptySectorEnv();
    }
    sound.setSector(id);
    persistMetaSave(this.save);
  }

  toggleHeat(id: HeatId): void {
    const idx = this.save.activeHeat.indexOf(id);
    if (idx >= 0) this.save.activeHeat.splice(idx, 1);
    else this.save.activeHeat.push(id);
    persistMetaSave(this.save);
  }

  randomizeBuild(): void {
    const vPool = this.save.unlockedVessels;
    const wPool = this.save.unlockedWeapons;
    const cPool = this.save.unlockedCores;
    const coatPool = this.save.coatings;
    const tPool = this.save.effectItems.filter((e) => e.slot === 'trail');
    const aPool = this.save.effectItems.filter((e) => e.slot === 'aura');
    const pick = <T,>(arr: T[], cur: T): T => {
      if (arr.length <= 1) return arr[0] ?? cur;
      const others = arr.filter((x) => x !== cur);
      return others[Math.floor(Math.random() * others.length)];
    };
    let nextV = vPool[Math.floor(Math.random() * vPool.length)];
    let nextW = wPool[Math.floor(Math.random() * wPool.length)];
    let nextC = cPool[Math.floor(Math.random() * cPool.length)];
    let nextCoat = coatPool[Math.floor(Math.random() * coatPool.length)].uid;
    const nextT = tPool[Math.floor(Math.random() * tPool.length)];
    const nextA = aPool[Math.floor(Math.random() * aPool.length)];
    if (
      nextV === this.vesselId &&
      nextW === this.weaponId &&
      nextC === this.coreId &&
      nextCoat === this.save.equippedCoatingUid
    ) {
      if (coatPool.length > 1) {
        nextCoat = pick(
          coatPool.map((x) => x.uid),
          this.save.equippedCoatingUid
        );
      } else if (vPool.length > 1) {
        nextV = pick(vPool, this.vesselId);
      } else if (wPool.length > 1) {
        nextW = pick(wPool, this.weaponId);
      } else if (cPool.length > 1) {
        nextC = pick(cPool, this.coreId);
      }
    }
    this.setVessel(nextV);
    this.setWeapon(nextW);
    this.setCore(nextC);
    this.save.equippedCoatingUid = nextCoat;
    if (nextT) {
      this.save.equippedTrailUid = nextT.uid;
      this.save.selectedTrail = nextT.effectId as MetaSave['selectedTrail'];
    }
    if (nextA) {
      this.save.equippedAuraUid = nextA.uid;
      this.save.selectedParryFx = nextA.effectId as MetaSave['selectedParryFx'];
    }
    this.applyAccentCss();
    persistMetaSave(this.save);
  }

  private applyAccentCss(): void {
    const coating = getEquippedCoating(this.save);
    const accent = FINISHES[coating.finishId]?.accent ?? '#4cb5ab';
    document.documentElement.style.setProperty('--accent', accent);
  }

  refreshVisualPrefs(): void {
    this.applyAccentCss();
    this.input.setControlMode(this.save.settings.controlMode);
  }

  replaceSave(next: MetaSave): void {
    Object.assign(this.save, next);
    this.vesselId = this.save.selectedVessel;
    this.weaponId = this.save.selectedWeapon;
    this.coreId = this.save.selectedCore;
    this.skinId = this.save.selectedSkin;
    this.sectorId = this.save.selectedSector;
    this.input.setControlMode(this.save.settings.controlMode);
    sound.setSettings(this.save.settings.music, this.save.settings.sfx);
    sound.setSector(this.sectorId);
    bridge.setHapticsEnabled(this.save.settings.haptics);
    this.applyAccentCss();
    if (this.phase === 'menu') {
      this.resetWorldState(this.vesselId);
    }
  }

  startNewRun(): void {
    sound.unlock();
    this.vesselId = this.save.selectedVessel;
    this.weaponId = this.save.selectedWeapon;
    this.coreId = this.save.selectedCore;
    this.skinId = this.save.selectedSkin;
    this.sectorId = this.save.selectedSector;
    this.input.setControlMode(this.save.settings.controlMode);
    sound.setSector(this.sectorId);
    this.applyAccentCss();
    // Snapshot pre-run records so mid-run background flushes (M13) never suppress "New best" badges at run end (R10)
    this.runStartBestScore = this.save.bestScore;
    this.runStartBestTime = this.save.bestTimeSec;
    this.runStartBestGraze = this.save.bestSingleParry;
    this.resetWorldState(this.vesselId);
    this.seedOpeningWave();
    this.input.resetForNewRun();
    this.input.setEnabled(true);
    this.phase = 'playing';
    this.menuSheetOpen = false;
    sound.setGameState(true, false);
    bridge.haptic('medium');
    this.callbacks.onPhaseChange('playing');
    this.emitHud();
  }

  private captureStillpointInterrupt(): void {
    const p = this.player;
    if (p.inStillpoint) {
      const ventBoost =
        p.modules.includes('emergency_vent') &&
        p.kineticCharge / Math.max(1, p.maxKineticCharge) <= 0.25 &&
        p.stillpointTimeHeld > 0.15;
      this.pendingStillpointExit = {
        held: p.stillpointTimeHeld,
        coreActive: p.coreActiveThisHold,
        railCharge: p.railChargeTime,
        missileLocks: [...p.missileLocks],
        ventBoost,
        hadSnapFocus: p.snapFocusReady
      };
    }
    p.inStillpoint = false;
    p.stillpointBlend = 0;
    p.coreActiveThisHold = false;
    p.railChargeTime = 0;
    p.snapFocusReady = false;
    p.missileLocks.length = 0;
    sound.setStillpointBlend(0);
  }

  pauseGame(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.captureStillpointInterrupt();
    this.input.setEnabled(false);
    this.callbacks.onPhaseChange('paused');
  }

  resumeGame(): void {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.35);
    this.input.setEnabled(true);
    this.callbacks.onPhaseChange('playing');
  }

  returnToMenu(): void {
    if (this.phase === 'paused' || this.phase === 'levelup') {
      this.finalizeMetaProgress(false);
    } else if (this.phase === 'victory') {
      this.finalizeMetaProgress(true);
    }
    this.pendingStillpointExit = null;
    this.phase = 'menu';
    this.input.setEnabled(false);
    sound.setGameState(false, false);
    sound.setStillpointBlend(0);
    this.resetWorldState(this.vesselId);
    this.callbacks.onPhaseChange('menu');
  }

  continueEndless(): void {
    if (this.phase !== 'victory') return;
    this.stats.endlessMode = true;
    this.stats.cratesEarned = 0;
    this.stats.relicCratesEarned = 0;
    this.endlessBossTimer = 80;
    this.phase = 'playing';
    this.input.setEnabled(true);
    this.player.hp = this.player.maxHp;
    if (!this.player.modules.includes('blood_pact')) {
      this.player.shield = this.player.maxShield;
    }
    this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.5);
    this.player.kineticCharge = this.player.maxKineticCharge;
    sound.setGameState(true, false);
    this.particles.callout(this.player.x, this.player.y - 38, 'ENDLESS', '#e5b34c', 1.3, 1.1);
    this.callbacks.onPhaseChange('playing');
  }

  selectUpgrade(choiceId: string): void {
    if (this.phase !== 'levelup') return;
    const picked = this.currentChoices.find((c) => c.id === choiceId);
    if (!picked) return;

    if (picked.kind === 'evolution' && picked.weaponId) {
      const w = this.player.weapons.find((item) => item.id === picked.weaponId);
      if (w) {
        w.evolved = true;
        this.save.evolutionsCrafted++;
        this.checkAndToastMilestones();
        this.particles.ripple(this.player.x, this.player.y, 230, 18, '#e5b34c', 0.55);
        this.particles.callout(this.player.x, this.player.y - 42, WEAPONS[w.id].evolvedName, '#e5b34c', 1.2, 1.2);
      }
    } else if (picked.kind === 'relic' && picked.relicId) {
      if (!this.player.relics.includes(picked.relicId)) {
        this.player.relics.push(picked.relicId);
        const r = RELICS[picked.relicId];
        this.particles.ripple(this.player.x, this.player.y, 210, 15, r.accent, 0.5);
        this.particles.callout(this.player.x, this.player.y - 42, r.name, r.accent, 1.15, 1.1);
      }
    } else if (picked.kind === 'weapon' && picked.weaponId) {
      const addLv = picked.bonusLevels ?? 1;
      const existing = this.player.weapons.find((w) => w.id === picked.weaponId);
      if (existing) existing.level = Math.min(WEAPONS[existing.id].maxLevel, existing.level + addLv);
      else {
        this.player.weapons.push({
          id: picked.weaponId,
          level: Math.min(WEAPONS[picked.weaponId].maxLevel, addLv),
          evolved: false,
          cooldown: 0.1,
          auxTimer: 0
        });
      }
    } else if (picked.kind === 'passive' && picked.passiveId) {
      const addLv = picked.bonusLevels ?? 1;
      const existing = this.player.passives.find((p) => p.id === picked.passiveId);
      if (existing) existing.level = Math.min(PASSIVES[existing.id].maxLevel, existing.level + addLv);
      else {
        this.player.passives.push({
          id: picked.passiveId,
          level: Math.min(PASSIVES[picked.passiveId].maxLevel, addLv)
        });
      }
    } else if (picked.kind === 'equipment' && picked.equipmentId) {
      const def = EQUIPMENT[picked.equipmentId];
      let targetSlotIdx = -1;
      if (
        picked.equipmentSlotIndex !== undefined &&
        this.player.equipment[picked.equipmentSlotIndex]?.id === picked.equipmentId
      ) {
        const slot = this.player.equipment[picked.equipmentSlotIndex];
        slot.level = Math.min(def.maxLevel, slot.level + 1);
        targetSlotIdx = picked.equipmentSlotIndex;
      } else if (this.player.equipment.length < this.maxEquipmentSlots) {
        this.player.equipment.push({ id: picked.equipmentId, level: 1 });
        targetSlotIdx = this.player.equipment.length - 1;
      }

      const insts = getEquipmentInstances(this.player, picked.equipmentId);
      const mountIdx = Math.max(
        0,
        this.player.equipment
          .slice(0, targetSlotIdx + 1)
          .filter((e) => e.id === picked.equipmentId).length - 1
      );
      const newLv = this.player.equipment[targetSlotIdx]?.level ?? 1;
      const es = this.player.equipState;
      if (picked.equipmentId === 'aegis_projector') {
        const specs = getAegisSpecs(newLv);
        const m = es.aegisMounts[mountIdx] ?? es.aegisMounts[0];
        m.maxCharges = specs.maxCharges;
        m.charges = specs.maxCharges;
        m.rechargeDuration = specs.rechargeSec;
        m.rechargeTimer = 0;
      } else if (picked.equipmentId === 'holo_decoy') {
        es.decoyCooldowns[mountIdx] = Math.min(es.decoyCooldowns[mountIdx] ?? 0.8, 0.8);
      } else if (picked.equipmentId === 'repair_drone') {
        const w = es.welders[mountIdx] ?? es.welders[0];
        w.initialized = false;
        w.orbitAngle = es.welderOrbitAngle + mountIdx * Math.PI;
      }
      this.particles.ripple(this.player.x, this.player.y, 195, 13, def.accent, 0.48);
      this.particles.callout(
        this.player.x,
        this.player.y - 42,
        picked.isTwinMount
          ? `TWIN ${def.name}`
          : insts.length >= 2
            ? `${def.name} #${mountIdx + 1} LV ${newLv}`
            : `${def.name} LV ${newLv}`,
        def.accent,
        1.1,
        1.0
      );
    } else if (picked.kind === 'heal') {
      if (picked.id.startsWith('pod_overhaul:')) {
        this.healPlayer(this.player.maxHp * 0.35);
        if (!this.player.modules.includes('blood_pact')) {
          this.player.shield = this.player.maxShield;
        }
        this.player.kineticCharge = this.player.maxKineticCharge;
        this.bonusHealDmg += 0.08;
      } else {
        this.healPlayer(this.player.maxHp * 0.3);
        this.player.kineticCharge = this.player.maxKineticCharge;
        this.bonusHealDmg += 0.06;
      }
    }

    // Apply OVERCLOCKED draft curse tradeoff when accepted!
    if (picked.curseId) {
      this.player.curses.push(picked.curseId);
      if (picked.curseId === 'blood_tax') {
        this.player.hp = Math.min(this.player.hp, Math.max(1, Math.round(this.player.hp * 0.8)));
      }
      this.particles.callout(this.player.x, this.player.y - 36, picked.curseLine ?? '', '#d94842', 0.95, 1.0);
    }

    this.recomputePlayerStats();
    bridge.haptic('success');
    sound.playLevelUp();

    this.currentChoices = [];
    this.pendingDraftKind = 'level';

    // Cascade any overflow multi-level XP cleanly instead of stalling until next gem
    if (this.player.xp >= this.player.xpToNext) {
      this.player.xp -= this.player.xpToNext;
      this.player.level++;
      this.player.xpToNext = this.nextLevelXp(this.player.level);
      if (this.player.modules.includes('field_patch')) {
        const healed = this.healPlayer(6);
        if (!this.player.modules.includes('blood_pact')) {
          this.player.shield = Math.min(this.player.maxShield, this.player.shield + 8);
        }
        if (healed > 0) {
          this.particles.callout(this.player.x, this.player.y - 30, `+${healed} HP`, '#8ee06c', 0.9, 0.65);
        }
      }
      this.openUpgradeDraft('level');
      return;
    }

    this.phase = 'playing';
    this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.3);
    this.input.setEnabled(true);
    this.callbacks.onPhaseChange('playing');
    this.emitHud();
  }

  rerollChoices(): UpgradeChoice[] {
    if (this.phase !== 'levelup' || this.player.rerolls <= 0 || !this.canRerollCurrentDraft) {
      return this.currentChoices;
    }
    this.player.rerolls--;
    bridge.haptic('light');
    const draftCount = this.player.modules.includes('risk_strict') ? 2 : 3;
    this.currentChoices =
      this.pendingDraftKind === 'pod'
        ? generateDropPodChoices(this.player, draftCount)
        : generateUpgradeChoices(
            this.player,
            draftCount,
            this.pendingDraftKind === 'chest',
            this.vesselId
          );
    this.callbacks.onPhaseChange('levelup', this.currentChoices);
    return this.currentChoices;
  }

  private getLevelScale(): number {
    return 1 + Math.max(0, this.player.level - 1) * 0.09;
  }

  private healPlayer(rawAmount: number): number {
    const p = this.player;
    const eff = p.pacts.includes('execution') ? rawAmount * 0.6 : rawAmount;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + Math.round(eff));
    return Math.max(0, Math.round(p.hp - before));
  }

  private nextLevelXp(level: number): number {
    return Math.round(46 + level * 30 + Math.pow(level, 1.68) * 12.5);
  }

  private resetWorldState(vesselId: VesselId): void {
    const vessel = VESSELS[vesselId];
    const activeModules = [...getActiveLoadout(this.save)];
    const hasMod = (id: (typeof activeModules)[number]) => activeModules.includes(id);

    this.enemies = [];
    this.enemyBullets = [];
    this.playerBullets = [];
    this.pylons = [];
    this.hazards = [];
    this.nodes = [];
    this.decoys = [];
    this.holoDecoys = [];
    this.mines = [];
    this.echoes = [];
    this.meteors = [];
    this.lasers = [];
    this.pickups = [];
    this.particles.clear();

    const baseMaxHp = vessel.stats.maxHp;
    const bloodPact = hasMod('blood_pact');
    const startShield = bloodPact ? 0 : vessel.stats.shield + (hasMod('emp_shell') ? 20 : 0);
    const starterLevel = hasMod('specialist_lock') ? 2 : 1;
    this.player = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      facingAngle: -Math.PI / 2,
      hp: baseMaxHp,
      maxHp: baseMaxHp,
      shield: startShield,
      maxShield: startShield,
      shieldRegenTimer: 0,
      shieldHitDelay: 0,
      invulnTimer: 0,
      hitInvulnTimer: 0,
      contactInvulnTimer: 0,
      hitSfxCooldown: 0,
      hitFlash: 0,
      kineticCharge: vessel.stats.maxCharge,
      maxKineticCharge: vessel.stats.maxCharge,
      inStillpoint: false,
      stillpointBlend: 0,
      stillpointTimeHeld: 0,
      coreCooldown: 0,
      coreCooldownMax: vesselId === 'phantom' ? 0.55 : 0.75,
      level: 1,
      xp: 0,
      xpToNext: 84,
      rerolls: hasMod('risk_strict') ? 0 : 1 + (hasMod('overclock_draft') ? 2 : 0),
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
      moveSpeed: vessel.stats.moveSpeed,
      damageMult: 1,
      bossDmgMult: 1,
      critChance: 0.05,
      critMult: 1.75,
      fireRateMult: 1,
      areaMult: 1,
      corePowerMult: 1,
      chargeRateMult: vessel.stats.chargeRateMult,
      stillpointDrainMult: 1,
      grazeRadius: vessel.stats.grazeRadius,
      magnetRadius: 74,
      xpMult: 1,
      shardMult: 1,
      bonusProjectiles: 0,
      projectileSpeedMult: 1,
      slowPower: 0.42,
      slowDmgMult: 1,
      armor: vessel.stats.armor,
      modules: activeModules,
      weapons: [{ id: this.weaponId, level: starterLevel, evolved: false, cooldown: 0.18, auxTimer: 0 }],
      passives: [],
      equipment: [],
      relics: [],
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
      coreActiveThisHold: false
    };

    // Reset per-run heal/overhaul bonus BEFORE recomputing stats so Retry never carries bonus damage
    this.bonusHealDmg = 0;
    this.pendingStillpointExit = null;
    this.recomputePlayerStats();
    this.player.hp = this.player.maxHp;
    this.player.shield = this.player.maxShield;
    this.player.kineticCharge = this.player.maxKineticCharge;

    this.enclosure = {
      active: false,
      warningTimer: 0,
      cx: 0,
      cy: 0,
      halfW: 215,
      halfH: 315,
      bossIndex: 0,
      bossId: null,
      playerHitDuringBoss: false
    };

    this.sectorEnv = this.createEmptySectorEnv();
    this.seedInitialSectorEnv();

    this.stats = {
      runId: `r_${Date.now().toString(36)}_${++this.runSeq}`,
      elapsed: 0,
      score: 0,
      kills: 0,
      grazes: 0,
      bestGrazeCombo: 0,
      bossesDefeated: 0,
      shardsEarned: 0,
      cratesEarned: 0,
      relicCratesEarned: 0,
      sectorId: this.sectorId,
      vesselId: this.vesselId,
      coreId: this.coreId,
      skinId: this.skinId,
      heatCount: this.save.activeHeat.length,
      weapons: [],
      relics: [],
      weaponDamage: {},
      endlessMode: false,
      victory: false
    };

    this.cameraX = 0;
    this.cameraY = 0;
    this.shakeMag = 0;
    this.hitStopTimer = 0;
    this.spawnAccum = { value: 0 };
    this.eliteTimer = { value: 0 };
    this.nodeTimer = { value: 14 };
    this.nextBossIdx = 0;
    this.endlessBossTimer = 85;
    this.nextEventIdx = 0;
    this.endlessEventTimer = 75;
    this.nextPodIdx = 0;
    this.endlessPodTimer = 65;
    this.pendingDraftKind = 'level';
    this.currentChoices = [];
    this.inExecChain = false;
    this.inPrismSplit = false;
    this.eventBanner = null;
    this.eventBannerTimer = 0;
    this.meteorWavesLeft = 0;
    this.meteorSpawnTimer = 0;
    this.scrapHarvestCounter = 0;
    this.bonusHealDmg = 0;
    this.crateBoostActive = this.save.crateBoostRunsLeft > 0;
    this.crateBoostConsumed = false;
    this.metaCommitted = {
      shards: 0,
      kills: 0,
      grazes: 0,
      runCounted: false,
      heatClearCounted: false
    };
    this.hasUsedStillpoint = false;
    this.tutorialTimer = 9;
  }

  private seedOpeningWave(): void {
    const ctx = this.makeEnemyCtx();
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + 0.45;
      spawnEnemy(ctx, 'swarmer', Math.cos(ang) * 215, Math.sin(ang) * 215, false, 1);
    }
    const turret = spawnEnemy(ctx, 'turret', 0, -235, false, 1);
    turret.fireTimer = 0.85;
  }

  private recomputePlayerStats(): void {
    const v = VESSELS[this.vesselId];
    const hasMod = (id: PlayerState['modules'][number]) => this.player.modules.includes(id);
    const pLv = (id: PassiveId) => this.player.passives.find((p) => p.id === id)?.level ?? 0;

    const capLv = pLv('chrono_capacitor');
    const thrLv = pLv('kinetic_thrusters');
    const coilLv = pLv('flux_coil');
    const lensLv = pLv('aether_lens');
    const coreLv = pLv('singularity_core');
    const grazeLv = pLv('graze_conduit');
    const edgeLv = pLv('momentum_edge');
    const echoLv = pLv('echo_chamber');
    const plateLv = pLv('reactive_plating');
    const overLv = pLv('overclock_core');
    const cryoLv = pLv('cryo_core');
    const tgtLv = pLv('targeting_array');
    const heavyLv = pLv('heavy_frame');
    const opticLv = pLv('optic_relay');

    const glassHpMult =
      (this.player.pacts.includes('glass_cannon') ? 0.8 : 1.0) *
      (this.save.activeHeat.includes('fragile') ? 0.7 : 1.0) *
      (this.player.relics.includes('glass_prism') ? 0.85 : 1.0) *
      (hasMod('risk_glass') ? 0.75 : 1.0);
    const curseHpLoss =
      this.player.curses.filter((c) => c === 'fragile_hull').length * 14 +
      this.player.curses.filter((c) => c === 'blood_tax').length * 10;
    const curseDrainMult = Math.pow(1.18, this.player.curses.filter((c) => c === 'heavy_drain').length);
    const curseSlowMult = Math.pow(0.92, this.player.curses.filter((c) => c === 'slow_rig').length);
    const dmgBonus =
      (this.player.pacts.includes('bloodlust') ? 1.32 : 1.0) *
      (this.save.activeHeat.includes('fragile') ? 1.15 : 1.0) *
      (hasMod('heavy_ordnance') ? 1.15 : 1.0) *
      (hasMod('ricochet_rig') ? 0.94 : 1.0);
    const greedShardMult = this.player.pacts.includes('greed') ? 1.6 : 1.0;
    const heatShardBonus =
      1 + this.save.activeHeat.reduce((acc, h) => acc + (HEAT_MODS[h]?.shardBonus ?? 0), 0);

    const prevMaxHp = this.player.maxHp;
    this.player.maxHp = Math.max(36, Math.round((v.stats.maxHp + heavyLv * 18) * glassHpMult) - curseHpLoss);
    if (this.player.maxHp > prevMaxHp) this.player.hp += this.player.maxHp - prevMaxHp;
    this.player.hp = Math.min(this.player.hp, this.player.maxHp);

    const bloodShieldMult = this.player.relics.includes('blood_engine') ? 0.85 : 1.0;
    const empShield = hasMod('emp_shell') ? 20 : 0;
    if (hasMod('blood_pact')) {
      this.player.maxShield = 0;
      this.player.shield = 0;
    } else {
      const prevMaxShield = this.player.maxShield;
      this.player.maxShield = Math.round((v.stats.shield + empShield + plateLv * 14) * bloodShieldMult);
      if (this.player.maxShield > prevMaxShield) {
        this.player.shield += this.player.maxShield - prevMaxShield;
      }
      this.player.shield = Math.min(this.player.shield, this.player.maxShield);
    }
    this.player.armor = v.stats.armor + plateLv + heavyLv;
    const chronosFocusMult = this.player.pacts.includes('chronos') ? 1.35 : 1.0;
    const chronosChargeMult = this.player.pacts.includes('chronos') ? 1.25 : 1.0;
    this.player.maxKineticCharge = Math.round((v.stats.maxCharge + capLv * 18) * chronosFocusMult);
    const overclockDrainMult = this.coreId === 'overclock' ? 1.15 : 1.0;
    const timeBankDrainMult = this.player.relics.includes('time_bank') ? 1.22 : 1.0;
    this.player.stillpointDrainMult =
      Math.pow(0.9, capLv) *
      (hasMod('risk_drain') ? 1.45 : 1.0) *
      overclockDrainMult *
      timeBankDrainMult *
      curseDrainMult;
    const chronosSlow = this.player.pacts.includes('chronos') ? 0.9 : 1.0;
    const echoSlow = this.player.relics.includes('echo_salvo') ? 0.9 : 1.0;
    this.player.moveSpeed = v.stats.moveSpeed * (1 + thrLv * 0.09) * curseSlowMult * chronosSlow * echoSlow;
    this.player.chargeRateMult = v.stats.chargeRateMult * (1 + thrLv * 0.16) * chronosChargeMult;
    const vesperRofMult = this.vesselId === 'vesper' ? 1.08 : 1.0;
    const doubleTapRofMult = this.player.relics.includes('double_tap') ? 0.86 : 1.0;
    const specialistRofMult = hasMod('specialist_lock') ? 1.22 : 1.0;
    const heavyRofMult = hasMod('heavy_ordnance') ? 0.9 : 1.0;
    const furyRofMult = this.player.pacts.includes('berserker') ? 1.28 : 1.0;
    this.player.fireRateMult =
      (1 + coilLv * 0.11) * vesperRofMult * doubleTapRofMult * specialistRofMult * heavyRofMult * furyRofMult;
    this.player.coreCooldownMax =
      (this.vesselId === 'phantom' ? 0.58 : 0.75) *
      Math.pow(0.9, coilLv) *
      (hasMod('risk_drain') ? 1.2 : 1.0);
    const colossusArea = this.player.pacts.includes('colossus') ? 1.35 : 1.0;
    const prismArea = this.vesselId === 'prism' ? 1.12 : 1.0;
    this.player.areaMult = (1 + lensLv * 0.16) * colossusArea * prismArea;
    this.player.damageMult = Math.max(0.75, (1 + coreLv * 0.13 + this.bonusHealDmg) * dmgBonus);
    this.player.bossDmgMult =
      (1 + tgtLv * 0.15) *
      (this.vesselId === 'valkyrie' ? 1.14 : 1.0) *
      (this.player.relics.includes('chrono_leech') ? 1.18 : 1.0);
    this.player.corePowerMult = 1 + coreLv * 0.18;
    this.player.grazeRadius = v.stats.grazeRadius + grazeLv * 14;
    this.player.magnetRadius =
      (74 + grazeLv * 18) * (hasMod('salvage_magnet') ? 1.45 : 1.0);
    const execCrit = this.player.pacts.includes('execution') ? 0.2 : 0;
    this.player.critChance =
      0.05 + (this.vesselId === 'vesper' ? 0.08 : 0) + edgeLv * 0.1 + opticLv * 0.04 + execCrit;
    this.player.critMult = 1.75 + opticLv * 0.2 + (this.vesselId === 'prism' ? 0.2 : 0);
    this.player.projectileSpeedMult =
      (hasMod('heavy_ordnance') ? 0.8 : 1.0) *
      (1 + edgeLv * 0.12);
    this.player.bonusProjectiles =
      Math.floor((echoLv + 1) / 2) +
      (this.player.relics.includes('double_tap') ? 1 : 0) +
      (this.vesselId === 'seraph' ? 1 : 0);
    this.player.xpMult = 1 + overLv * 0.15;
    this.player.slowPower = 0.42 + cryoLv * 0.06;
    this.player.slowDmgMult = 1 + cryoLv * 0.18;
    this.player.shardMult =
      SECTORS[this.sectorId].shardMult * heatShardBonus * (1 + overLv * 0.16) * greedShardMult;
  }

  private addMomentum(amount: number): void {
    const p = this.player;
    if (p.surgeTimer > 0) return;
    p.momentum = Math.min(100, p.momentum + amount);
    p.surgeTier = p.momentum >= 75 ? 3 : p.momentum >= 40 ? 2 : 1;
    if (p.momentum >= 100) {
      p.surgeTier = 4;
      p.surgeTimer = 6.0;
      sound.playLevelUp();
      bridge.haptic('heavy');
      this.particles.ripple(p.x, p.y, 240, 14, '#e5b34c', 0.45);
      this.particles.callout(p.x, p.y - 44, 'SURGE ×4', '#e5b34c', 1.3, 1.0);
    }
  }

  private update(dtReal: number): void {
    this.realTime += dtReal;

    if (this.phase === 'menu') {
      this.worldTime += dtReal;
      this.cameraY -= dtReal * 24;
      this.cameraX += Math.sin(this.realTime * 0.25) * dtReal * 10;
      this.particles.update(dtReal, dtReal);
      return;
    }

    if (this.phase !== 'playing') return;

    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= dtReal;
      this.shakeMag *= Math.pow(0.82, dtReal * 60);
      this.particles.update(dtReal * 0.1, dtReal);
      return;
    }

    const input = this.input.sample();
    const player = this.player;

    // Timers for Momentum Surge, Frenzy, Berserk, Event Banner
    if (player.surgeTimer > 0) {
      player.surgeTimer = Math.max(0, player.surgeTimer - dtReal);
      if (player.surgeTimer <= 0) {
        player.momentum = 25;
        player.surgeTier = 1;
      }
    } else {
      player.momentum = Math.max(0, player.momentum - dtReal * 5.2);
      player.surgeTier = player.momentum >= 75 ? 3 : player.momentum >= 40 ? 2 : 1;
    }
    if (player.frenzyTimer > 0) player.frenzyTimer = Math.max(0, player.frenzyTimer - dtReal);
    if (player.bloodSpeedTimer > 0) player.bloodSpeedTimer = Math.max(0, player.bloodSpeedTimer - dtReal);
    if (player.empCooldown > 0) player.empCooldown = Math.max(0, player.empCooldown - dtReal);
    if (player.exitVortexCooldown > 0) player.exitVortexCooldown = Math.max(0, player.exitVortexCooldown - dtReal);
    if (player.reflexCooldown > 0) player.reflexCooldown = Math.max(0, player.reflexCooldown - dtReal);
    if (player.freeFocusTimer > 0) player.freeFocusTimer = Math.max(0, player.freeFocusTimer - dtReal);
    if (player.coldStartCooldown > 0) player.coldStartCooldown = Math.max(0, player.coldStartCooldown - dtReal);
    if (player.snapFocusCooldown > 0) player.snapFocusCooldown = Math.max(0, player.snapFocusCooldown - dtReal);
    if (player.frostShatterCooldown > 0) player.frostShatterCooldown = Math.max(0, player.frostShatterCooldown - dtReal);
    if (player.novaExitCooldown > 0) player.novaExitCooldown = Math.max(0, player.novaExitCooldown - dtReal);
    if (player.pyreExitCooldown > 0) player.pyreExitCooldown = Math.max(0, player.pyreExitCooldown - dtReal);
    if (player.ghostStepCooldown > 0) player.ghostStepCooldown = Math.max(0, player.ghostStepCooldown - dtReal);
    if (player.reaperBossFocusCooldown > 0) {
      player.reaperBossFocusCooldown = Math.max(0, player.reaperBossFocusCooldown - dtReal);
    }
    if (player.scrapHasteTimer > 0) player.scrapHasteTimer = Math.max(0, player.scrapHasteTimer - dtReal);
    if (player.capacitorCooldown > 0) player.capacitorCooldown = Math.max(0, player.capacitorCooldown - dtReal);
    if (player.shieldHitDelay > 0) player.shieldHitDelay = Math.max(0, player.shieldHitDelay - dtReal);
    if (player.berserkTimer > 0) {
      player.berserkTimer -= dtReal;
      if (player.berserkTimer <= 0) player.berserkStacks = 0;
    }
    if (this.eventBannerTimer > 0) {
      this.eventBannerTimer -= dtReal;
      if (this.eventBannerTimer <= 0) this.eventBanner = null;
    }

    // 1. Lift-to-Focus Stillpoint + Reactor Stall Risk
    if (player.coreCooldown > 0) {
      player.coreCooldown = Math.max(0, player.coreCooldown - dtReal);
    }
    if (player.stallTimer > 0) {
      player.stallTimer = Math.max(0, player.stallTimer - dtReal);
      // Sputtering soot/spark vent while reactor is stalled
      if (Math.random() < dtReal * 12) {
        this.particles.smokePuff(
          player.x + (Math.random() - 0.5) * 14,
          player.y + (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 35,
          -18 - Math.random() * 25,
          4.5,
          0.36
        );
        this.particles.burst(player.x, player.y, '#ff7043', 1, 20, 65, 2.1, 0.2);
      }
    }

    const wasStillpoint = player.inStillpoint;
    const minToEnter = wasStillpoint ? 0 : 5;
    player.inStillpoint =
      player.stallTimer <= 0 && input.wantsStillpoint && player.kineticCharge > minToEnter;
    const justEntered = !wasStillpoint && player.inStillpoint;
    let justExited = wasStillpoint && !player.inStillpoint;
    let stalledOut = false;

    // Flush any Stillpoint exit payloads captured when a draft or pause interrupted a hold
    let forcedExitVent = false;
    let restoredForcedExit = false;
    if (this.pendingStillpointExit) {
      const snap = this.pendingStillpointExit;
      this.pendingStillpointExit = null;
      if (!player.inStillpoint) {
        player.stillpointTimeHeld = snap.held;
        player.coreActiveThisHold = snap.coreActive;
        player.railChargeTime = snap.railCharge;
        player.missileLocks = snap.missileLocks;
        player.snapFocusReady = snap.hadSnapFocus;
        forcedExitVent = snap.ventBoost;
        justExited = true;
        restoredForcedExit = true;
      }
    }

    if (justEntered) {
      this.hasUsedStillpoint = true;
      player.stillpointTimeHeld = 0;
      player.railChargeTime = 0;
      player.coreActiveThisHold = false;
      sound.playStillpointEnter();
      bridge.haptic('light');

      // Reflex Tap Pick-10 module: entering Stillpoint at 5+ graze combo gives 1.2s zero drain & resets core (6.5s CD)!
      if (player.modules.includes('focus_surge') && player.grazeCombo >= 5 && player.reflexCooldown <= 0) {
        player.reflexCooldown = 6.5;
        player.freeFocusTimer = 1.2;
        player.coreCooldown = 0;
        this.particles.callout(player.x, player.y - 44, 'REFLEX TAP', '#7bf7ff', 1.05, 0.75);
      }

      // Snap Capacitor Pick-10 module: gate the +38% opening window with a 1.6s exit cooldown
      player.snapFocusReady = player.modules.includes('snap_focus') && player.snapFocusCooldown <= 0;

      // Ghost Step relic: arc scaling lightning back through your movement trail (1.5s CD)!
      if (
        player.relics.includes('ghost_step') &&
        player.ghostStepCooldown <= 0 &&
        player.trail.length >= 2
      ) {
        player.ghostStepCooldown = 1.5;
        const origin = player.trail[0];
        const ghostDmg = 72 * this.getLevelScale() * player.damageMult * player.corePowerMult;
        this.particles.arc(origin.x, origin.y, player.x, player.y, '#cf7dff', 3, 0.28);
        for (const e of [...this.enemies]) {
          if (e.hp > 0 && pointToSegmentDist(e.x, e.y, origin.x, origin.y, player.x, player.y) <= e.radius + 18) {
            this.damageEnemy(e, ghostDmg, '#cf7dff', true);
            if (this.phase !== 'playing') return;
          }
        }
      }

      if (player.coreCooldown <= 0 && player.kineticCharge >= 16) {
        this.activateStillpointCoreEntry();
        if (this.phase !== 'playing') return;
      }
    }

    // 3. Kinetic Charge: Earned Focus Economy (-20% recharge) + Reactor Stall Risk
    if (player.inStillpoint) {
      player.stillpointTimeHeld += dtReal;
      if (this.coreId === 'singularity_lance' && player.coreActiveThisHold) {
        player.railChargeTime = Math.min(1.1, player.railChargeTime + dtReal);
      }
      if (player.freeFocusTimer <= 0) {
        player.kineticCharge = Math.max(0, player.kineticCharge - 27 * player.stillpointDrainMult * dtReal);
      }
      if (player.kineticCharge <= 0.5) {
        player.kineticCharge = 0;
        player.inStillpoint = false;
        justExited = true;
        stalledOut = true;
      }
    } else {
      const ocBonus = player.inOverclockRing ? 2.1 : 1.0;
      const chronoBonus = this.sectorEnv.inChronoPocket ? 2.0 : 1.0;
      const stallPenalty = player.stallTimer > 0 ? 0.55 : 1.0;
      const siphonMovePenalty = player.modules.includes('surge_capacitor') ? 0.8 : 1.0;
      const moveBonus = input.isMoving ? 9.2 : this.sectorEnv.inChronoPocket ? 6.5 : 0;
      player.kineticCharge = Math.min(
        player.maxKineticCharge,
        player.kineticCharge +
          moveBonus * player.chargeRateMult * ocBonus * chronoBonus * stallPenalty * siphonMovePenalty * dtReal
      );
    }

    if (justExited) {
      let ventBoost = forcedExitVent;
      if (stalledOut) {
        // Greedy Focus depletion -> Reactor Stall lockout!
        const stallDur = player.modules.includes('emergency_vent') ? 1.2 : 2.4;
        player.stallTimer = stallDur;
        player.stallMaxTimer = stallDur;
        sound.playReactorStall();
        bridge.haptic('warning');
        this.addShake(4.5);
        this.particles.burst(player.x, player.y, '#ff7043', 10, 45, 145, 2.6, 0.34);
        this.particles.callout(player.x, player.y - 42, 'REACTOR STALL', '#ff5c47', 1.12, 0.85);
      } else if (
        ventBoost ||
        (player.modules.includes('emergency_vent') &&
          player.kineticCharge / Math.max(1, player.maxKineticCharge) <= 0.25 &&
          player.stillpointTimeHeld > 0.15)
      ) {
        ventBoost = true;
        this.particles.callout(player.x, player.y - 38, 'EMERGENCY VENT', '#e08538', 1.02, 0.65);
      }
      if (player.snapFocusReady) {
        player.snapFocusReady = false;
        player.snapFocusCooldown = 1.6;
      }
      if (
        player.modules.includes('quick_draw') &&
        player.stillpointTimeHeld >= 0.2 &&
        player.coldStartCooldown <= 0
      ) {
        player.coldStartReady = true;
        player.coldStartCooldown = 1.8;
      }
      if (!restoredForcedExit) {
        sound.playStillpointExit();
      }
      this.activateStillpointCoreExit(ventBoost);
      player.coreActiveThisHold = false;
      player.railChargeTime = 0;
      if (this.phase !== 'playing') return;
    }

    const targetBlend = player.inStillpoint ? 1 : 0;
    player.stillpointBlend +=
      (targetBlend - player.stillpointBlend) * Math.min(1, dtReal * (player.inStillpoint ? 22 : 16));
    sound.setStillpointBlend(player.stillpointBlend);

    // Overclock Core slows time to 35% instead of 17%, trading deep slow-mo for 2x turret DPS!
    const slowDepth = this.coreId === 'overclock' && player.coreActiveThisHold ? 0.65 : 0.83;
    const timeScale = 1 - player.stillpointBlend * slowDepth;
    const dtWorld = dtReal * timeScale;
    this.worldTime += dtWorld;
    this.stats.elapsed += dtWorld;
    if (this.tutorialTimer > 0) this.tutorialTimer -= dtReal;

    // Glacier ship passive: continuously chill close enemies within 170px!
    if (this.vesselId === 'glacier') {
      const chillR2 = 170 * 170;
      for (const e of this.enemies) {
        if (e.hp > 0 && (e.x - player.x) ** 2 + (e.y - player.y) ** 2 <= chillR2) {
          e.chillTimer = Math.max(e.chillTimer ?? 0, 1.4);
        }
      }
    }

    // 2. Gravity Siphon continuous enemy pull while in Stillpoint!
    if (player.inStillpoint && this.coreId === 'siphon' && player.coreActiveThisHold) {
      const pullR = 240 * player.areaMult;
      for (const e of this.enemies) {
        if (e.hp <= 0 || e.isBoss) continue;
        const dx = player.x - e.x;
        const dy = player.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < pullR && d > 44) {
          e.x += (dx / d) * 155 * dtReal;
          e.y += (dy / d) * 155 * dtReal;
        }
      }
    }

    // Universal shield regeneration after avoiding hits (faster with Reactive Plating & Seraph)
    const plateLv = player.passives.find((p) => p.id === 'reactive_plating')?.level ?? 0;
    const hasBloodPact = player.modules.includes('blood_pact');
    const hasSeraphRegen = this.vesselId === 'seraph';
    if (!hasBloodPact && player.maxShield > 0 && player.shield < player.maxShield && player.shieldHitDelay <= 0) {
      const regenPerSec = 3.0 + plateLv * 2.0 + (hasSeraphRegen ? 3.5 : 0);
      player.shield = Math.min(player.maxShield, player.shield + regenPerSec * dtWorld);
    }

    // 4. Player Movement + Slipstream Drive / Kinetic Barrier / Wake Mines loops
    const speedBoost =
      (player.surgeTimer > 0 ? 1.18 : 1) *
      (player.frenzyTimer > 0 ? 1.32 : 1) *
      (player.bloodSpeedTimer > 0 ? 1.2 : 1);
    const isDirectTouch = input.mode === 'touch' && input.controlMode === 'direct';
    const directDelta =
      isDirectTouch && !player.inStillpoint
        ? this.input.consumeDirectDelta()
        : { dx: 0, dy: 0 };
    const directMoved = isDirectTouch && Math.hypot(directDelta.dx, directDelta.dy) > 0.05;
    const isActivelyMoving = !player.inStillpoint && (input.isMoving || directMoved);
    if (isActivelyMoving) {
      let step = 0;
      if (isDirectTouch) {
        const wScale = Math.max(0.5, this.renderer.getWorldScale());
        const worldDx = directDelta.dx / wScale;
        const worldDy = directDelta.dy / wScale;
        const rawDist = Math.hypot(worldDx, worldDy);
        const maxStep = player.moveSpeed * speedBoost * 1.18 * dtReal;
        if (rawDist > 0.05) {
          const scale = rawDist > maxStep ? maxStep / rawDist : 1;
          const stepX = worldDx * scale;
          const stepY = worldDy * scale;
          if (scale < 1) {
            // Carry over a small capped remainder (<=32px screen) so snappy micro-flicks finish accurately without rubber-band lag
            this.input.restoreDirectDelta((worldDx - stepX) * wScale, (worldDy - stepY) * wScale, 32);
          }
          player.x += stepX;
          player.y += stepY;
          player.vx = stepX / dtReal;
          player.vy = stepY / dtReal;
          step = Math.hypot(stepX, stepY);
          player.facingAngle = Math.atan2(stepY, stepX);
        } else {
          player.vx *= Math.pow(0.72, dtReal * 60);
          player.vy *= Math.pow(0.72, dtReal * 60);
        }
      } else {
        player.vx = input.moveX * player.moveSpeed * speedBoost;
        player.vy = input.moveY * player.moveSpeed * speedBoost;
        step = Math.hypot(player.vx * dtReal, player.vy * dtReal);
        player.x += player.vx * dtReal;
        player.y += player.vy * dtReal;
        player.facingAngle = Math.atan2(player.vy, player.vx);
      }
      player.distanceMovedSinceDagger += step;

      if (player.modules.includes('momentum_drive')) {
        player.momentumMoveTime = Math.min(1, player.momentumMoveTime + dtReal / 1.6);
      }
      if (player.modules.includes('kinetic_shield') && !hasBloodPact && player.kineticShieldDelay <= 0) {
        player.kineticOvershield = Math.min(18, player.kineticOvershield + dtReal * 4.5);
      }
      if (player.modules.includes('afterburner_mines')) {
        player.distanceMovedSinceMine += step;
        if (player.distanceMovedSinceMine >= 140) {
          player.distanceMovedSinceMine = 0;
          if (this.mines.length >= 8) this.mines.shift();
          const blastMult = getBlastMult(player);
          this.mines.push({
            id: this.nextEntityId++,
            x: player.x,
            y: player.y,
            radius: 74 * player.areaMult * blastMult,
            damage: 26 * this.getLevelScale() * player.damageMult * blastMult,
            age: 0,
            maxAge: 8.5,
            armed: false
          });
        }
      }

      player.trailSampleTimer += dtReal;
      if (player.trailSampleTimer >= 0.028) {
        player.trailSampleTimer %= 0.028;
        player.trail.push({ x: player.x, y: player.y, alpha: 0.9 });
        if (player.trail.length > 14) player.trail.shift();
      }
    } else {
      player.vx *= Math.pow(0.76, dtReal * 60);
      player.vy *= Math.pow(0.76, dtReal * 60);
      if (player.modules.includes('momentum_drive')) {
        player.momentumMoveTime = Math.max(0, player.momentumMoveTime - dtReal / 0.65);
      }
      if (player.modules.includes('kinetic_shield')) {
        player.kineticOvershield = Math.max(0, player.kineticOvershield - dtReal * 14);
      }
    }

    for (let i = player.trail.length - 1; i >= 0; i--) {
      player.trail[i].alpha -= dtReal * 3.8;
      if (player.trail[i].alpha <= 0) player.trail.splice(i, 1);
    }

    // Ash Flats Dust Squall: gentle wind drift (Stillpoint slices cleanly through with zero drag!)
    if (this.sectorId === 'drift' && !player.inStillpoint && this.sectorEnv.windStrength > 0.02) {
      const push = 52 * this.sectorEnv.windStrength * dtReal;
      player.x += this.sectorEnv.windDirX * push;
      player.y += this.sectorEnv.windDirY * push;
    }

    // Sunken Metro Subway Pillars: smooth circular slide-off collision (never snags on corners!)
    if (this.sectorEnv.pillars.length > 0) {
      const pRad = 13;
      for (const pil of this.sectorEnv.pillars) {
        const dx = player.x - pil.x;
        const dy = player.y - pil.y;
        const dist = Math.hypot(dx, dy);
        const minD = pil.radius + pRad;
        if (dist < minD) {
          const nx = dist > 0.001 ? dx / dist : 1;
          const ny = dist > 0.001 ? dy / dist : 0;
          player.x = pil.x + nx * minD;
          player.y = pil.y + ny * minD;
        }
      }
    }

    if (this.enclosure.active) {
      const m = 14;
      player.x = Math.max(this.enclosure.cx - this.enclosure.halfW + m, Math.min(this.enclosure.cx + this.enclosure.halfW - m, player.x));
      player.y = Math.max(this.enclosure.cy - this.enclosure.halfH + m, Math.min(this.enclosure.cy + this.enclosure.halfH - m, player.y));
    }

    if (player.invulnTimer > 0) {
      player.invulnTimer = Math.max(0, player.invulnTimer - dtReal);
    }
    if (player.hitInvulnTimer > 0) {
      // Scale brief post-hit grace gently during Stillpoint so one dense spread never multi-hits in slow-mo,
      // while keeping Blink / Aegis Protocol / EMP invulnTimer strictly in real time.
      const hitDt = Math.max(dtWorld, dtReal * 0.35);
      player.hitInvulnTimer = Math.max(0, player.hitInvulnTimer - hitDt);
    }
    if (player.contactInvulnTimer > 0) {
      // Scale contact-overlap cooldown gently during Stillpoint so overlapping enemies never tick 5x/sec
      const contactDt = Math.max(dtWorld, dtReal * 0.35);
      player.contactInvulnTimer = Math.max(0, player.contactInvulnTimer - contactDt);
    }
    if (player.hitSfxCooldown > 0) {
      player.hitSfxCooldown = Math.max(0, player.hitSfxCooldown - dtReal);
    }
    if (player.kineticShieldDelay > 0) {
      player.kineticShieldDelay = Math.max(0, player.kineticShieldDelay - dtReal);
    }
    if (player.hitFlash > 0) player.hitFlash = Math.max(0, player.hitFlash - dtReal * 5);
    if (player.grazeComboTimer > 0) {
      player.grazeComboTimer -= dtReal;
      if (player.grazeComboTimer <= 0) player.grazeCombo = 0;
    }
    for (const e of this.enemies) {
      if (e.shardSpillCooldown && e.shardSpillCooldown > 0) {
        e.shardSpillCooldown = Math.max(0, e.shardSpillCooldown - dtReal);
      }
    }

    const camTX = this.enclosure.active ? this.enclosure.cx * 0.42 + player.x * 0.58 : player.x;
    const camTY = this.enclosure.active ? this.enclosure.cy * 0.42 + player.y * 0.58 : player.y;
    this.cameraX += (camTX - this.cameraX) * Math.min(1, dtReal * 8.5);
    this.cameraY += (camTY - this.cameraY) * Math.min(1, dtReal * 8.5);
    this.shakeMag *= Math.pow(0.84, dtReal * 60);

    // 5. Mid-Run Tactical Events, Drop Pods, World Nodes, Decoys, Mines, Echoes, Meteors, Bosses & Waves
    this.updateTacticalEvents(dtWorld);
    this.updateDropPodDirector(dtWorld);
    this.updateWorldNodes(dtWorld, dtReal);
    this.updateDecoysAndMeteors(dtWorld, dtReal);
    if (this.phase !== 'playing') return;
    this.updateMinesAndEchoes(dtWorld, dtReal);
    if (this.phase !== 'playing') return;
    this.updateBossDirector(dtWorld, dtReal);
    if (this.phase !== 'playing') return;

    const enemyCtx = this.makeEnemyCtx();
    updateWaveDirector(enemyCtx, dtWorld, this.spawnAccum, this.eliteTimer, this.nodeTimer);
    updateEnemies(enemyCtx, dtWorld);
    if (this.phase !== 'playing') return;
    this.updateSectorEnvironment(dtWorld, dtReal);
    if (this.phase !== 'playing') return;

    // Overclock Core: boost weapon tick rate 1.75x during Stillpoint when Core activated
    const weaponDtReal =
      player.inStillpoint && this.coreId === 'overclock' && player.coreActiveThisHold ? dtReal * 1.75 : dtReal;
    updateWeapons(this.makeWeaponCtx(justEntered, justExited), dtWorld, weaponDtReal);
    if (this.phase !== 'playing') return;
    this.updateShipEquipment(dtWorld, dtReal);
    if (this.phase !== 'playing') return;
    this.updateHazards(dtWorld, dtReal);
    if (this.phase !== 'playing') return;
    this.updateLasers(dtWorld, dtReal);
    if (this.phase !== 'playing') return;
    this.updatePlayerBullets(dtWorld, dtReal);
    if (this.phase !== 'playing') return;
    this.updateEnemyBulletsAndGrazing(dtWorld);
    if (this.phase !== 'playing') return;
    this.updateEnemyContactCollisions();
    if (this.phase !== 'playing') return;
    this.updatePickups(dtWorld, dtReal);
    if (this.phase !== 'playing') return;
    this.particles.update(dtWorld, dtReal);

    this.hudThrottle += dtReal;
    if (this.hudThrottle >= 0.05) {
      this.hudThrottle = 0;
      this.emitHud();
    }
  }

  private activateStillpointCoreEntry(): void {
    const p = this.player;
    const v = VESSELS[this.vesselId];
    const aura = getEffectVisualParams(getEquippedAuraItem(this.save));
    const coreRadiusMult = p.areaMult * v.stats.coreAreaMult;
    const levelScale = this.getLevelScale();
    const blastMult = getBlastMult(p);
    p.coreActiveThisHold = true;

    // Aegis vessel passive: every Core trigger restores +6 Shield (works with all 9 Cores)
    if (this.vesselId === 'aegis' && !p.modules.includes('blood_pact')) {
      p.shield = Math.min(p.maxShield, p.shield + 6);
    }

    // Volt vessel passive: every Core trigger arcs scaling lightning to 4 nearby foes (strikes bosses twice!)
    if (this.vesselId === 'volt') {
      const sorted = [...this.enemies]
        .filter((e) => e.hp > 0)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))
        .slice(0, 4);
      const voltDmg = 48 * levelScale * p.damageMult;
      for (const t of sorted) {
        if (Math.hypot(t.x - p.x, t.y - p.y) <= 305) {
          this.particles.arc(p.x, p.y, t.x, t.y, '#6fa8ff', 2.8, 0.22);
          this.damageEnemy(t, t.isBoss ? voltDmg * 2 : voltDmg, '#6fa8ff', true);
          if (this.phase !== 'playing') return;
        }
      }
    }

    // Nova vessel passive: drop a scaling pulling gravity rift whenever a Core triggers!
    if (this.vesselId === 'nova') {
      const corrLv = p.passives.find((x) => x.id === 'corrosive_vat')?.level ?? 0;
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'rift',
        x: p.x,
        y: p.y,
        radius: 68 * p.areaMult,
        damagePerSec: 48 * levelScale * p.damageMult,
        age: 0,
        maxAge: 2.5 * (1 + corrLv * 0.2),
        color: aura.primary,
        collapsed: false,
        evolved: false,
        pullStrength: 170
      });
    }

    // Evolved Halo Sawblades (Eclipse Gyro): release 6 homing solar flares on Stillpoint entry!
    const halo = p.weapons.find((w) => w.id === 'halo_blades' && w.evolved);
    if (halo) {
      for (let i = 0; i < 6; i++) {
        const ang = (i * Math.PI * 2) / 6;
        this.playerBullets.push({
          id: this.nextEntityId++,
          kind: 'parry_shard',
          x: p.x + Math.cos(ang) * 28,
          y: p.y + Math.sin(ang) * 28,
          vx: Math.cos(ang) * 460,
          vy: Math.sin(ang) * 460,
          radius: 6,
          damage: 36 * p.damageMult,
          pierce: 2,
          age: 0,
          maxAge: 1.5,
          color: '#8ee06c',
          homing: 7,
          hitSet: new Set(),
          evolved: true,
          sourceKey: 'halo_blades'
        });
      }
    }

    if (this.coreId === 'aegis_dome') {
      // STASIS DOME: Erase nearby enemy bullets, refunding Focus (capped below entry cost) and firing homing sparks!
      p.kineticCharge = Math.max(0, p.kineticCharge - 14);
      p.coreCooldown = Math.max(1.35, p.coreCooldownMax * 1.8);
      const domeR = 155 * coreRadiusMult;
      let erased = 0;
      for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
        const b = this.enemyBullets[i];
        if ((b.x - p.x) ** 2 + (b.y - p.y) ** 2 <= domeR * domeR) {
          this.enemyBullets.splice(i, 1);
          erased++;
          if (erased <= 8 && this.playerBullets.length < MAX_TOTAL_PLAYER_BULLETS) {
            const tgt = findNearestEnemy(b.x, b.y, this.enemies, 520, true);
            const ang = tgt ? Math.atan2(tgt.y - b.y, tgt.x - b.x) : Math.atan2(b.y - p.y, b.x - p.x);
            this.playerBullets.push({
              id: this.nextEntityId++,
              kind: 'parry_shard',
              x: b.x,
              y: b.y,
              vx: Math.cos(ang) * 520,
              vy: Math.sin(ang) * 520,
              radius: 5,
              damage: 36 * levelScale * p.damageMult * p.corePowerMult,
              pierce: 1,
              age: 0,
              maxAge: 1.5,
              color: '#62a4f5',
              homing: 9,
              targetId: tgt?.id,
              hitSet: new Set()
            });
          }
        }
      }
      if (erased > 0) {
        p.kineticCharge = Math.min(p.maxKineticCharge, p.kineticCharge + Math.min(12, erased * 1.5));
        this.addMomentum(Math.min(16, erased * 2.5));
        this.particles.callout(p.x, p.y - 38, `STASIS ×${erased}`, '#62a4f5', 1.15, 0.8);
      }
      this.particles.ripple(p.x, p.y, domeR, 14, '#62a4f5', 0.4);
      sound.playCoreBurst(Math.min(6, 2 + erased), false);
      bridge.haptic('medium');
      return;
    }

    if (this.coreId === 'chrono_echo') {
      // PHASE ECHO: Deploy an autonomous rotary defense turret adapted to your primary weapon!
      p.kineticCharge = Math.max(0, p.kineticCharge - 16);
      p.coreCooldown = p.coreCooldownMax;
      if (this.echoes.length >= 2) this.echoes.shift();
      this.echoes.push({
        id: this.nextEntityId++,
        x: p.x,
        y: p.y,
        angle: p.facingAngle,
        age: 0,
        maxAge: 5.5,
        fireTimer: 0.14,
        muzzleFlash: 0,
        weaponId: p.weapons[0]?.id ?? 'pulse_lance'
      });
      this.particles.ripple(p.x, p.y, 110 * coreRadiusMult, 12, '#5cd68d', 0.36);
      this.particles.callout(p.x, p.y - 36, 'PHASE ECHO', '#5cd68d', 1.05, 0.7);
      sound.playCoreBurst(3, false);
      bridge.haptic('medium');
      return;
    }

    if (this.coreId === 'singularity_lance') {
      // RAIL COLLAPSE: Begin charging colossal railbeam (fires on touch-down!)
      p.kineticCharge = Math.max(0, p.kineticCharge - 8);
      p.coreCooldown = p.coreCooldownMax;
      this.particles.ripple(p.x, p.y, 95 * coreRadiusMult, 10, '#ff7b47', 0.32);
      sound.playCoreBurst(2, false);
      return;
    }

    if (this.coreId === 'catalyst_surge') {
      // CHAIN CATALYST: Mark all nearby foes (+25% dmg taken) so killing any one triggers a chain detonation!
      p.kineticCharge = Math.max(0, p.kineticCharge - 14);
      p.coreCooldown = p.coreCooldownMax;
      const markR = 235 * coreRadiusMult;
      let marked = 0;
      for (const e of this.enemies) {
        if (e.hp > 0 && Math.hypot(e.x - p.x, e.y - p.y) <= markR + e.radius) {
          e.catalystMark = 7.0;
          marked++;
        }
      }
      this.particles.ripple(p.x, p.y, markR, 14, '#e05fa8', 0.42);
      if (marked > 0) {
        this.particles.callout(p.x, p.y - 38, `MARKED ×${marked}`, '#e05fa8', 1.1, 0.8);
      }
      sound.playCoreBurst(3, false);
      bridge.haptic('medium');
      return;
    }

    if (this.coreId === 'blink') {
      // PHANTOM BLINK: Leave an exploding bullet-soaking decoy hologram & teleport forward!
      p.kineticCharge = Math.max(0, p.kineticCharge - 12);
      p.coreCooldown = p.coreCooldownMax;
      const oldX = p.x;
      const oldY = p.y;
      this.decoys.push({ x: oldX, y: oldY, age: 0, maxAge: 2.2, radius: 56 * p.areaMult });
      let nx = p.x + Math.cos(p.facingAngle) * 108;
      let ny = p.y + Math.sin(p.facingAngle) * 108;
      if (this.enclosure.active) {
        nx = Math.max(this.enclosure.cx - this.enclosure.halfW + 18, Math.min(this.enclosure.cx + this.enclosure.halfW - 18, nx));
        ny = Math.max(this.enclosure.cy - this.enclosure.halfH + 18, Math.min(this.enclosure.cy + this.enclosure.halfH - 18, ny));
      }
      this.particles.arc(oldX, oldY, nx, ny, '#cf7dff', 3.5, 0.24);
      this.particles.ripple(nx, ny, 120 * coreRadiusMult, 12, aura.primary, 0.34);
      p.x = nx;
      p.y = ny;
      p.invulnTimer = Math.max(p.invulnTimer, 0.38);
      sound.playCoreBurst(3, false);
      bridge.haptic('medium');
      return;
    }

    if (this.coreId === 'siphon') {
      // GRAVITY SIPHON: Pull foes inward during Stillpoint; main blast fires on touch-down!
      p.kineticCharge = Math.max(0, p.kineticCharge - 10);
      p.coreCooldown = p.coreCooldownMax;
      this.particles.ripple(p.x, p.y, 215 * coreRadiusMult, 12, '#ff9f43', 0.45);
      sound.playCoreBurst(2, false);
      return;
    }

    if (this.coreId === 'overclock') {
      // OVERCLOCK: Hyper-DPS turret mode + auto-crit during Stillpoint (+15% drain)
      p.kineticCharge = Math.max(0, p.kineticCharge - 14);
      p.coreCooldown = p.coreCooldownMax;
      this.particles.ripple(p.x, p.y, 130 * coreRadiusMult, 12, '#e5b34c', 0.36);
      this.particles.callout(p.x, p.y - 36, 'OVERCLOCK', '#e5b34c', 1.05, 0.7);
      sound.playCoreBurst(2, false);
      return;
    }

    if (this.coreId === 'berserk') {
      // RAZOR REFLEX: Wide crimson slash executing <35% HP & granting Shield + Haste (bosses count as 3 hits)!
      p.kineticCharge = Math.max(0, p.kineticCharge - 14);
      p.coreCooldown = p.coreCooldownMax;
      const slashR = 166 * coreRadiusMult;
      const dmg = 78 * levelScale * p.damageMult * p.corePowerMult;
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'nova_wave',
        x: p.x,
        y: p.y,
        radius: 22,
        maxRadius: slashR,
        damagePerSec: 0,
        age: 0,
        maxAge: 0.26,
        color: '#ff4858',
        collapsed: false,
        evolved: true,
        pullStrength: 0
      });
      this.particles.ripple(p.x, p.y, slashR * 1.25, 16, '#ff4858', 0.38);
      this.addShake(6);
      sound.playCoreBurst(4, true);
      bridge.haptic('medium');

      let execs = 0;
      let hitCount = 0;
      for (const e of [...this.enemies]) {
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - p.x, e.y - p.y) <= slashR + e.radius) {
          hitCount += e.isBoss ? 3 : 1;
          const hpRatio = e.hp / e.maxHp;
          const isExec = !e.isBoss && hpRatio <= 0.35;
          const lowBoss = e.isBoss && hpRatio <= 0.4;
          if (isExec) execs++;
          this.damageEnemy(
            e,
            isExec ? Math.ceil(e.hp / 0.35) + 50 : lowBoss ? dmg * 2.2 : dmg,
            '#ff4858',
            true
          );
          if (this.phase !== 'playing') return;
        }
      }
      if (hitCount > 0) {
        if (!p.modules.includes('blood_pact')) {
          p.shield = Math.min(p.maxShield, p.shield + hitCount * 4);
        }
        p.berserkStacks = Math.min(8, p.berserkStacks + Math.min(4, hitCount));
        p.berserkTimer = 5.5;
        this.addMomentum(hitCount * 4);
      }
      if (execs > 0) {
        this.particles.callout(p.x, p.y - 42, `EXECUTE ×${execs}`, '#ff4858', 1.25, 0.85);
      }
      return;
    }

    // Default KINETIC NOVA Core: scaling shockwave blasting foes (2x vs bosses/elites) + point-blank bullet clear!
    p.kineticCharge = Math.max(0, p.kineticCharge - 12);
    p.coreCooldown = p.coreCooldownMax;
    const blastR = 165 * coreRadiusMult * blastMult;
    const clearR = 72 * coreRadiusMult;
    const dmg = 85 * levelScale * p.damageMult * p.corePowerMult * blastMult;
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const b = this.enemyBullets[i];
      if ((b.x - p.x) ** 2 + (b.y - p.y) ** 2 <= clearR * clearR) {
        this.enemyBullets.splice(i, 1);
      }
    }
    this.hazards.push({
      id: this.nextEntityId++,
      kind: 'nova_wave',
      x: p.x,
      y: p.y,
      radius: 22,
      maxRadius: blastR,
      damagePerSec: 0,
      age: 0,
      maxAge: 0.28,
      color: aura.primary,
      collapsed: false,
      evolved: true,
      pullStrength: 0
    });
    this.particles.ripple(p.x, p.y, blastR * 1.3, 18, aura.primary, 0.42);
    this.addShake(6);
    sound.playCoreBurst(4, false);
    bridge.haptic('medium');

    let hitCount = 0;
    for (const e of [...this.enemies]) {
      if (e.hp <= 0) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist <= blastR + e.radius) {
        hitCount++;
        const finalCoreDmg = e.isBoss || e.isElite ? dmg * 2 : dmg;
        this.damageEnemy(e, finalCoreDmg, aura.primary, true);
        if (this.phase !== 'playing') return;
        if (!e.isBoss && e.hp > 0) {
          e.x += (dx / dist) * 64;
          e.y += (dy / dist) * 64;
        }
      }
    }
    if (hitCount > 0) {
      this.addMomentum(Math.min(18, hitCount * 4));
    }
  }

  private activateStillpointCoreExit(ventBoost = false): void {
    const p = this.player;
    const v = VESSELS[this.vesselId];
    const boostMult = ventBoost ? 1.25 : 1;
    const levelScale = this.getLevelScale();
    const blastMult = getBlastMult(p);

    // Pyre ship passive: exiting Stillpoint after a brief hold ignites a scorching thermal ring (1.5s CD)!
    if (this.vesselId === 'pyre' && p.stillpointTimeHeld >= 0.25 && p.pyreExitCooldown <= 0) {
      p.pyreExitCooldown = 1.5;
      this.triggerPyreThermalRing();
      if (this.phase !== 'playing') return;
    }

    // Collapse Wake Pick-10 module: leaving Stillpoint drops a 2.5s scaling pulling rift behind you (5s CD)!
    if (p.modules.includes('exit_vortex') && p.exitVortexCooldown <= 0 && p.stillpointTimeHeld > 0.1) {
      p.exitVortexCooldown = 5.0;
      const corrLv = p.passives.find((x) => x.id === 'corrosive_vat')?.level ?? 0;
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'rift',
        x: p.x,
        y: p.y,
        radius: 80 * p.areaMult,
        damagePerSec: 44 * levelScale * p.damageMult,
        age: 0,
        maxAge: 2.5 * (1 + corrLv * 0.2),
        color: '#a974e8',
        collapsed: false,
        evolved: false,
        pullStrength: 220
      });
      this.particles.ripple(p.x, p.y, 92 * p.areaMult, 12, '#a974e8', 0.35);
    }

    // Rail Collapse Core: fire heavy charged directional super-beam on touch-down!
    let firedExitCore = false;
    if (this.coreId === 'singularity_lance' && p.coreActiveThisHold && p.railChargeTime > 0.12) {
      firedExitCore = true;
      const chargePct = Math.min(1, p.railChargeTime / 1.1);
      const opticLv = p.passives.find((x) => x.id === 'optic_relay')?.level ?? 0;
      const tgt = findNearestEnemy(p.x, p.y, this.enemies, 680, true);
      const aimAng = tgt ? Math.atan2(tgt.y - p.y, tgt.x - p.x) : p.facingAngle;
      const beamLen = 680;
      const beamW =
        (18 + chargePct * 20) * p.areaMult * v.stats.coreAreaMult * (1 + opticLv * 0.14) * (ventBoost ? 1.15 : 1);
      const dmg = (110 + chargePct * 340) * levelScale * p.damageMult * p.corePowerMult * boostMult;
      const ex = p.x + Math.cos(aimAng) * beamLen;
      const ey = p.y + Math.sin(aimAng) * beamLen;

      this.lasers.push({
        x1: p.x,
        y1: p.y,
        x2: ex,
        y2: ey,
        width: beamW,
        color: chargePct >= 0.85 ? '#ffe89c' : '#ff7b47',
        alpha: 1,
        life: 0.34,
        maxLife: 0.34,
        isEnemy: false
      });
      sound.playShoot('rail');
      sound.playCoreBurst(5, chargePct >= 0.85);
      bridge.haptic('heavy');
      this.addShake(6 + chargePct * 7);

      let hits = 0;
      for (const e of [...this.enemies]) {
        if (e.hp <= 0) continue;
        const hitScale = getEnemyLineHitScale(e, p.x, p.y, ex, ey, beamW * 0.65);
        if (hitScale > 0) {
          hits++;
          this.damageEnemy(e, dmg * hitScale, '#ff7b47', true);
          this.particles.burst(e.x, e.y, '#ff7b47', 6, 60, 180, 2.5, 0.3);
          if (this.phase !== 'playing') return;
        }
      }
      this.damageShrinesAlongLine(p.x, p.y, ex, ey, beamW * 0.65, dmg);
      if (hits > 0) {
        this.addMomentum(Math.min(20, hits * 4));
      }
    }

    // Detonate Blink Decoys on touch-down!
    if (this.coreId === 'blink' && this.decoys.length > 0) {
      firedExitCore = true;
      const toDetonate = this.decoys.splice(0, this.decoys.length);
      for (const d of toDetonate) {
        this.detonateDecoy(d, ventBoost);
        if (this.phase !== 'playing') return;
      }
    }

    // Gravity Siphon: shatter all sucked-in enemies outward + fire shrapnel ring + pull XP on touch-down!
    if (this.coreId === 'siphon' && p.coreActiveThisHold && p.stillpointTimeHeld > 0.14) {
      firedExitCore = true;
      const blastR = 185 * p.areaMult * v.stats.coreAreaMult * blastMult * (ventBoost ? 1.15 : 1);
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'nova_wave',
        x: p.x,
        y: p.y,
        radius: 24,
        maxRadius: blastR,
        damagePerSec: 0,
        age: 0,
        maxAge: 0.3,
        color: '#ff9f43',
        collapsed: false,
        evolved: true,
        pullStrength: 0
      });
      this.particles.ripple(p.x, p.y, blastR * 1.35, 18, '#ff9f43', 0.45);
      sound.playCoreBurst(5, true);
      bridge.haptic('heavy');
      this.addShake(8);

      for (const pk of this.pickups) {
        if (pk.kind.startsWith('xp') && (pk.x - p.x) ** 2 + (pk.y - p.y) ** 2 <= blastR * blastR) {
          pk.magnetized = true;
        }
      }

      let hitCount = 0;
      for (const e of [...this.enemies]) {
        if (e.hp <= 0) continue;
        if (Math.hypot(e.x - p.x, e.y - p.y) <= blastR + e.radius) hitCount++;
      }

      const dmg = (82 + hitCount * 14) * levelScale * p.damageMult * p.corePowerMult * blastMult * boostMult;
      for (const e of [...this.enemies]) {
        if (e.hp <= 0) continue;
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const dist = Math.hypot(dx, dy) || 1;
        if (dist <= blastR + e.radius) {
          this.damageEnemy(e, e.isBoss ? dmg * 1.6 : dmg, '#ff9f43', true);
          if (this.phase !== 'playing') return;
          if (!e.isBoss && e.hp > 0) {
            e.x += (dx / dist) * 64;
            e.y += (dy / dist) * 64;
          }
        }
      }

      const shrapCount = 10;
      for (let i = 0; i < shrapCount; i++) {
        if (this.playerBullets.length >= MAX_TOTAL_PLAYER_BULLETS) break;
        const ang = (i * Math.PI * 2) / shrapCount;
        this.playerBullets.push({
          id: this.nextEntityId++,
          kind: 'shrapnel',
          x: p.x,
          y: p.y,
          vx: Math.cos(ang) * 480,
          vy: Math.sin(ang) * 480,
          radius: 5.5,
          damage: 32 * levelScale * p.damageMult * p.corePowerMult * boostMult,
          pierce: 2,
          age: 0,
          maxAge: 0.85,
          color: '#62e8ff',
          homing: 0,
          hitSet: new Set()
        });
      }
      if (hitCount > 0) {
        this.addMomentum(Math.min(22, hitCount * 5));
        this.particles.callout(p.x, p.y - 38, `SIPHON ×${hitCount}`, '#ff9f43', 1.2, 0.85);
      }
    }

    // Emergency Vent universal surge for Cores without a dedicated touch-down burst
    if (ventBoost && !firedExitCore) {
      p.kineticCharge = Math.min(p.maxKineticCharge, p.kineticCharge + 18);
      const ventR = 132 * p.areaMult * blastMult;
      const ventDmg = 62 * levelScale * p.damageMult * p.corePowerMult * blastMult;
      this.particles.ripple(p.x, p.y, ventR, 12, '#e08538', 0.34);
      sound.playCoreBurst(3, false);
      for (const e of [...this.enemies]) {
        if (e.hp > 0 && Math.hypot(e.x - p.x, e.y - p.y) <= ventR + e.radius) {
          this.damageEnemy(e, ventDmg, '#e08538', true, 'core');
          if (this.phase !== 'playing') return;
        }
      }
    }
  }

  private detonateDecoy(d: BlinkDecoy, amplified = false): void {
    const p = this.player;
    const v = VESSELS[this.vesselId];
    const levelScale = this.getLevelScale();
    const blastMult = getBlastMult(p);
    const blastR = 142 * p.areaMult * v.stats.coreAreaMult * blastMult * (amplified ? 1.2 : 1);
    const dmg = 85 * levelScale * p.damageMult * p.corePowerMult * blastMult * (amplified ? 1.4 : 1);
    sound.playShoot('mortar');
    this.particles.explode(d.x, d.y, amplified ? 1.45 : 1.15, amplified ? '#f6c453' : '#cf7dff');
    this.particles.ripple(d.x, d.y, blastR * 1.2, 14, amplified ? '#f6c453' : '#cf7dff', 0.4);
    for (const e of [...this.enemies]) {
      if (e.hp > 0 && Math.hypot(e.x - d.x, e.y - d.y) <= blastR + e.radius) {
        this.damageEnemy(e, dmg, '#cf7dff', true);
        if (this.phase !== 'playing') return;
      }
    }
    const shards = amplified ? 12 : 8;
    for (let i = 0; i < shards; i++) {
      if (this.playerBullets.length >= MAX_TOTAL_PLAYER_BULLETS) break;
      const ang = (i * Math.PI * 2) / shards;
      this.playerBullets.push({
        id: this.nextEntityId++,
        kind: 'shrapnel',
        x: d.x,
        y: d.y,
        vx: Math.cos(ang) * 440,
        vy: Math.sin(ang) * 440,
        radius: 5,
        damage: 32 * levelScale * p.damageMult * (amplified ? 1.25 : 1),
        pierce: 2,
        age: 0,
        maxAge: 0.9,
        color: amplified ? '#f6c453' : '#cf7dff',
        homing: 3,
        hitSet: new Set()
      });
    }
  }

  private triggerPyreThermalRing(): void {
    const p = this.player;
    const blastMult = getBlastMult(p);
    const rad = 124 * p.areaMult * blastMult;
    const dmg = 58 * this.getLevelScale() * p.damageMult * blastMult;
    this.hazards.push({
      id: this.nextEntityId++,
      kind: 'nova_wave',
      x: p.x,
      y: p.y,
      radius: 18,
      maxRadius: rad,
      damagePerSec: 0,
      age: 0,
      maxAge: 0.26,
      color: '#ff7b24',
      collapsed: false,
      evolved: false,
      pullStrength: 0
    });
    this.particles.ripple(p.x, p.y, rad * 1.1, 12, '#ff7b24', 0.34);
    sound.playShoot('mortar');
    for (const e of [...this.enemies]) {
      if (e.hp <= 0) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist <= rad + e.radius) {
        e.burnTimer = Math.max(e.burnTimer ?? 0, 3.0);
        this.damageEnemy(e, dmg, '#ff7b24', true);
        if (this.phase !== 'playing') return;
        if (!e.isBoss && e.hp > 0) {
          e.x += (dx / dist) * 32;
          e.y += (dy / dist) * 32;
        }
      }
    }
    this.damageShrinesInRadius(p.x, p.y, rad, dmg);
  }

  private updateMinesAndEchoes(dtWorld: number, dtReal: number): void {
    const p = this.player;

    // Wake Mines proximity mines
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      m.age += dtWorld;
      if (m.age >= 0.35) m.armed = true;
      let triggered = m.age >= m.maxAge;
      if (!triggered && m.armed) {
        for (const e of this.enemies) {
          if (e.hp > 0 && Math.hypot(e.x - m.x, e.y - m.y) <= 36 + e.radius) {
            triggered = true;
            break;
          }
        }
      }
      if (triggered) {
        this.mines.splice(i, 1);
        this.particles.explode(m.x, m.y, 1.15, '#ff7b47');
        this.particles.ripple(m.x, m.y, m.radius * 1.15, 11, '#ff7b47', 0.32);
        sound.playShoot('mortar');
        for (const e of [...this.enemies]) {
          if (e.hp > 0 && Math.hypot(e.x - m.x, e.y - m.y) <= m.radius + e.radius) {
            this.damageEnemy(e, m.damage, '#ff7b47', true);
            if (this.phase !== 'playing') return;
          }
        }
        this.damageShrinesInRadius(m.x, m.y, m.radius, m.damage);
        if (this.phase !== 'playing') return;
      }
    }

    // Phase Echo autonomous rotary turrets (track live targets & fire primary-weapon-adapted rounds!)
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      const ec = this.echoes[i];
      ec.age += dtReal;
      ec.muzzleFlash = Math.max(0, ec.muzzleFlash - dtReal * 5.2);
      if (ec.age >= ec.maxAge) {
        this.particles.ring(ec.x, ec.y, '#5cd68d', 18, 0.28);
        this.echoes.splice(i, 1);
        continue;
      }

      const tgt = findNearestEnemy(ec.x, ec.y, this.enemies, 540, true);
      if (tgt) {
        // Smooth rotary turret tracking toward live hostile
        const desired = Math.atan2(tgt.y - ec.y, tgt.x - ec.x);
        const diff = Math.atan2(Math.sin(desired - ec.angle), Math.cos(desired - ec.angle));
        ec.angle += diff * Math.min(1, dtReal * 16);
        ec.targetX = tgt.x;
        ec.targetY = tgt.y;
      } else {
        ec.targetX = undefined;
        ec.targetY = undefined;
      }

      ec.fireTimer -= dtReal * p.fireRateMult;
      if (ec.fireTimer <= 0 && tgt) {
        const wid = p.weapons[0]?.id ?? ec.weaponId;
        ec.weaponId = wid;
        ec.angle = Math.atan2(tgt.y - ec.y, tgt.x - ec.x);
        ec.muzzleFlash = 1;
        const dmg = (11 + p.level * 1.8) * p.damageMult * p.corePowerMult;
        const spd = 560 * p.projectileSpeedMult;
        const cosA = Math.cos(ec.angle);
        const sinA = Math.sin(ec.angle);
        const perpX = -sinA * 6;
        const perpY = cosA * 6;
        const tipX = ec.x + cosA * 18;
        const tipY = ec.y + sinA * 18;
        const fastMult = p.inStillpoint ? 0.72 : 1.0;

        if (wid === 'arc_tether') {
          ec.fireTimer = 0.44 * fastMult;
          this.particles.arc(tipX, tipY, tgt.x, tgt.y, '#5ce8b8', 2.8, 0.18);
          this.damageEnemy(tgt, dmg * 1.18, '#5ce8b8', true);
          if (this.phase !== 'playing') return;
          const hop = this.enemies.find(
            (e) => e.hp > 0 && e.id !== tgt.id && Math.hypot(e.x - tgt.x, e.y - tgt.y) <= 170
          );
          if (hop) {
            this.particles.arc(tgt.x, tgt.y, hop.x, hop.y, '#6fa8ff', 2.1, 0.16);
            this.damageEnemy(hop, dmg * 0.85, '#6fa8ff', false);
            if (this.phase !== 'playing') return;
          }
          sound.playShoot('zap');
        } else if (wid === 'mirror_beam' || wid === 'rail_turret') {
          ec.fireTimer = 0.52 * fastMult;
          const ex = tipX + cosA * 460;
          const ey = tipY + sinA * 460;
          const col = wid === 'mirror_beam' ? '#f0c44e' : '#5cd68d';
          this.lasers.push({
            x1: tipX,
            y1: tipY,
            x2: ex,
            y2: ey,
            width: wid === 'mirror_beam' ? 7 : 9,
            color: col,
            alpha: 0.95,
            life: 0.18,
            maxLife: 0.18,
            isEnemy: false
          });
          for (const e of [...this.enemies]) {
            if (e.hp > 0 && pointToSegmentDist(e.x, e.y, tipX, tipY, ex, ey) <= e.radius + 9) {
              this.damageEnemy(e, dmg * 1.25, col, true);
              if (this.phase !== 'playing') return;
            }
          }
          this.damageShrinesAlongLine(tipX, tipY, ex, ey, 9, dmg);
          sound.playShoot('rail');
        } else if (wid === 'acid_sprayer') {
          ec.fireTimer = 0.44 * fastMult;
          for (const side of [-1, 1]) {
            const a = ec.angle + side * 0.1;
            this.playerBullets.push({
              id: this.nextEntityId++,
              kind: 'acid_glob',
              x: tipX + perpX * side,
              y: tipY + perpY * side,
              vx: Math.cos(a) * 380 * p.projectileSpeedMult,
              vy: Math.sin(a) * 380 * p.projectileSpeedMult,
              radius: 6,
              damage: dmg * 0.65,
              pierce: 1,
              age: 0,
              maxAge: 0.95,
              color: '#7ae352',
              homing: 0,
              hitSet: new Set(),
              sourceKey: 'core'
            });
          }
          sound.playShoot('mortar');
        } else if (wid === 'frost_nova') {
          ec.fireTimer = 0.42 * fastMult;
          for (const side of [-1, 1]) {
            const a = ec.angle + side * 0.09;
            this.playerBullets.push({
              id: this.nextEntityId++,
              kind: 'frost_bolt',
              x: tipX + perpX * side,
              y: tipY + perpY * side,
              vx: Math.cos(a) * spd * 0.92,
              vy: Math.sin(a) * spd * 0.92,
              radius: 5,
              damage: dmg * 0.72,
              pierce: 2,
              age: 0,
              maxAge: 1.0,
              color: '#7ee8ff',
              homing: 0,
              hitSet: new Set(),
              sourceKey: 'core'
            });
          }
          sound.playShoot('pulse');
        } else if (wid === 'ricochet_shard') {
          ec.fireTimer = 0.42 * fastMult;
          this.playerBullets.push({
            id: this.nextEntityId++,
            kind: 'ricochet',
            x: tipX,
            y: tipY,
            vx: cosA * spd * 1.05,
            vy: sinA * spd * 1.05,
            radius: 5.5,
            damage: dmg * 1.05,
            pierce: 1,
            bounces: 3,
            age: 0,
            maxAge: 1.35,
            color: '#62f0d4',
            homing: 0,
            hitSet: new Set(),
            sourceKey: 'core'
          });
          sound.playShoot('pulse');
        } else if (wid === 'swarm_missiles') {
          ec.fireTimer = 0.50 * fastMult;
          for (const side of [-1, 1]) {
            const a = ec.angle + side * 0.32;
            this.playerBullets.push({
              id: this.nextEntityId++,
              kind: 'missile',
              x: tipX + perpX * side,
              y: tipY + perpY * side,
              vx: Math.cos(a) * 420 * p.projectileSpeedMult,
              vy: Math.sin(a) * 420 * p.projectileSpeedMult,
              radius: 5,
              damage: dmg * 0.76,
              pierce: 1,
              age: 0,
              maxAge: 1.4,
              color: '#f0b84e',
              homing: 9,
              targetId: tgt.id,
              hitSet: new Set(),
              sourceKey: 'core'
            });
          }
          sound.playShoot('pulse');
        } else if (wid === 'void_mortars') {
          ec.fireTimer = 0.58 * fastMult;
          const distToTgt = Math.hypot(tgt.x - tipX, tgt.y - tipY);
          const flightTime = Math.max(0.28, Math.min(0.65, distToTgt / 420));
          this.playerBullets.push({
            id: this.nextEntityId++,
            kind: 'mortar_shell',
            x: tipX,
            y: tipY,
            vx: (tgt.x - tipX) / flightTime,
            vy: (tgt.y - tipY) / flightTime,
            radius: 6.5,
            damage: dmg * 1.25,
            pierce: 99,
            blastRadius: 68 * p.areaMult,
            age: 0,
            maxAge: flightTime,
            color: '#c978ff',
            homing: 0,
            hitSet: new Set(),
            sourceKey: 'core'
          });
          sound.playShoot('mortar');
        } else if (wid === 'phase_daggers') {
          ec.fireTimer = 0.40 * fastMult;
          for (const side of [-1, 1]) {
            const a = ec.angle + side * 0.14;
            this.playerBullets.push({
              id: this.nextEntityId++,
              kind: 'dagger_homing',
              x: tipX + perpX * side,
              y: tipY + perpY * side,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd,
              radius: 5,
              damage: dmg * 0.74,
              pierce: 2,
              age: 0,
              maxAge: 1.1,
              color: '#ff66e5',
              homing: 7,
              targetId: tgt.id,
              hitSet: new Set(),
              sourceKey: 'core'
            });
          }
          sound.playShoot('pulse');
        } else if (wid === 'chrono_scythe') {
          ec.fireTimer = 0.56 * fastMult;
          this.playerBullets.push({
            id: this.nextEntityId++,
            kind: 'scythe',
            x: tipX,
            y: tipY,
            vx: cosA * 320 * p.projectileSpeedMult,
            vy: sinA * 320 * p.projectileSpeedMult,
            radius: 13,
            damage: dmg * 0.65,
            pierce: 99,
            age: 0,
            maxAge: 1.35,
            color: '#ff5280',
            homing: 0,
            spinAngle: 0,
            hitResetTimer: 0,
            hitSet: new Set(),
            sourceKey: 'core'
          });
          sound.playShoot('pulse');
        } else if (wid === 'shatter_mine') {
          ec.fireTimer = 0.48 * fastMult;
          for (let k = -1; k <= 1; k++) {
            const a = ec.angle + k * 0.18;
            this.playerBullets.push({
              id: this.nextEntityId++,
              kind: 'shrapnel',
              x: tipX,
              y: tipY,
              vx: Math.cos(a) * 480 * p.projectileSpeedMult,
              vy: Math.sin(a) * 480 * p.projectileSpeedMult,
              radius: 5,
              damage: dmg * 0.66,
              pierce: 2,
              age: 0,
              maxAge: 0.75,
              color: '#5cd68d',
              homing: 0,
              hitSet: new Set(),
              sourceKey: 'core'
            });
          }
          sound.playShoot('mortar');
        } else {
          // Twin precision barrels firing staggered emerald plasma bolts
          ec.fireTimer = 0.36 * fastMult;
          for (const side of [-1, 1]) {
            this.playerBullets.push({
              id: this.nextEntityId++,
              kind: 'pulse',
              x: tipX + perpX * side,
              y: tipY + perpY * side,
              vx: cosA * spd,
              vy: sinA * spd,
              radius: 4.6,
              damage: dmg * 0.68,
              pierce: 2,
              age: 0,
              maxAge: 1.0,
              color: '#5cd68d',
              homing: 0,
              hitSet: new Set(),
              sourceKey: 'core'
            });
          }
          sound.playShoot('pulse');
        }
        this.particles.burst(tipX, tipY, '#7ef5b4', 3, 45, 110, 2, 0.16);
      }
    }
  }

  private updateTacticalEvents(dtWorld: number): void {
    if (this.enclosure.active || this.enclosure.warningTimer > 0) return;

    const eventTimes = [48, 162, 282];
    if (this.nextEventIdx < eventTimes.length && this.stats.elapsed >= eventTimes[this.nextEventIdx]) {
      const idx = this.nextEventIdx++;
      this.triggerTacticalEvent(idx % 3);
    } else if (this.nextEventIdx >= eventTimes.length) {
      this.endlessEventTimer -= dtWorld;
      if (this.endlessEventTimer <= 0) {
        this.endlessEventTimer = 75;
        this.triggerTacticalEvent(Math.floor(Math.random() * 3));
      }
    }

    if (this.meteorWavesLeft > 0) {
      this.meteorSpawnTimer -= dtWorld;
      if (this.meteorSpawnTimer <= 0) {
        this.meteorSpawnTimer = 0.65;
        this.meteorWavesLeft--;
        for (let k = 0; k < 2; k++) {
          const ang = Math.random() * Math.PI * 2;
          const dist = 35 + Math.random() * 145;
          this.meteors.push({
            x: this.player.x + Math.cos(ang) * dist,
            y: this.player.y + Math.sin(ang) * dist,
            radius: 44,
            timer: 1.05,
            maxTimer: 1.05
          });
        }
      }
    }
  }

  private triggerTacticalEvent(kind: number): void {
    const p = this.player;
    const ctx = this.makeEnemyCtx();
    if (kind === 0) {
      // TREASURE HAULER!
      this.eventBanner = 'Relic Hauler';
      this.eventBannerTimer = 3.2;
      sound.playLevelUp();
      const side = Math.random() < 0.5 ? -1 : 1;
      spawnEnemy(ctx, 'hauler', p.x + side * 290, p.y - 90 + Math.random() * 180, false, 1 + this.stats.elapsed / 120);
    } else if (kind === 1) {
      // SWARM RING!
      this.eventBanner = 'Swarm Ring';
      this.eventBannerTimer = 2.8;
      sound.playBossWarn();
      const count = 16;
      for (let i = 0; i < count; i++) {
        const ang = (i * Math.PI * 2) / count;
        spawnEnemy(ctx, 'swarmer', p.x + Math.cos(ang) * 235, p.y + Math.sin(ang) * 235, false, 1 + this.stats.elapsed / 140);
      }
    } else {
      // METEOR BARRAGE!
      this.eventBanner = 'Slag Barrage';
      this.eventBannerTimer = 3.0;
      sound.playBossWarn();
      this.meteorWavesLeft = 6;
      this.meteorSpawnTimer = 0.2;
    }
  }

  private updateDropPodDirector(dtWorld: number): void {
    if (this.enclosure.active || this.enclosure.warningTimer > 0) return;

    const podTimes = [32, 88, 145, 205, 268, 330];
    let shouldDrop = false;
    if (this.nextPodIdx < podTimes.length) {
      if (this.stats.elapsed >= podTimes[this.nextPodIdx]) {
        this.nextPodIdx++;
        shouldDrop = true;
      }
    } else {
      this.endlessPodTimer -= dtWorld;
      if (this.endlessPodTimer <= 0) {
        this.endlessPodTimer = 65;
        shouldDrop = true;
      }
    }
    if (!shouldDrop) return;

    let activePods = 0;
    for (const pk of this.pickups) {
      if (pk.kind === 'drop_pod') activePods++;
    }
    if (activePods >= 2) return;

    const p = this.player;
    const baseAng =
      Math.hypot(p.vx, p.vy) > 30
        ? p.facingAngle + (Math.random() - 0.5) * 1.4
        : Math.random() * Math.PI * 2;
    const dist = 148 + Math.random() * 58;
    const px = p.x + Math.cos(baseAng) * dist;
    const py = p.y + Math.sin(baseAng) * dist;

    this.pickups.push({
      id: this.nextEntityId++,
      kind: 'drop_pod',
      x: px,
      y: py,
      vx: 0,
      vy: 0,
      value: 1,
      age: 0,
      magnetized: false
    });
    this.eventBanner = 'Tactical Drop Pod';
    this.eventBannerTimer = 3.0;
    this.particles.ripple(px, py, 138, 12, '#52d6e8', 0.48);
    this.particles.burst(px, py, '#52d6e8', 12, 55, 165, 2.5, 0.36);
    this.particles.burst(px, py, '#f0b84e', 6, 40, 120, 2.2, 0.3);
    this.particles.callout(px, py - 28, 'DROP POD', '#52d6e8', 1.05, 1.0);
    sound.playLevelUp();
    bridge.haptic('light');
  }

  private normalizeAngleDiff(a: number): number {
    let d = a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  private updateShipEquipment(dtWorld: number, dtReal: number): void {
    const p = this.player;
    const es = p.equipState;

    // 1. CIWS Phalanx — 1 or 2 independent wingtip rotary point-defense turrets!
    for (const m of es.ciwsMounts) {
      m.recoil = Math.max(0, m.recoil - dtReal * 7.5);
      m.muzzleFlash = Math.max(0, m.muzzleFlash - dtReal * 10);
      if (m.tracer) {
        m.tracer.timer -= dtReal;
        if (m.tracer.timer <= 0) m.tracer = undefined;
      }
    }
    const ciwsInsts = getEquipmentInstances(p, 'ciws_turret');
    if (ciwsInsts.length > 0) {
      const ciwsDt = p.inStillpoint ? dtReal * 1.3 : dtReal;
      const cosF = Math.cos(p.facingAngle);
      const sinF = Math.sin(p.facingAngle);
      const reservedBulletIds = new Set<number>();

      for (let idx = 0; idx < ciwsInsts.length; idx++) {
        const m = es.ciwsMounts[idx];
        const specs = getCiwsSpecs(ciwsInsts[idx].level);
        m.cooldown = Math.max(0, m.cooldown - ciwsDt);
        const r2 = specs.range * specs.range;

        const pickCiwsTarget = (): number => {
          let bestIdx = -1;
          let bestScore = Infinity;
          for (let i = 0; i < this.enemyBullets.length; i++) {
            const b = this.enemyBullets[i];
            if (reservedBulletIds.has(b.id)) continue;
            const dx = b.x - p.x;
            const dy = b.y - p.y;
            const d2 = dx * dx + dy * dy;
            if (d2 > r2) continue;
            const dist = Math.sqrt(d2) || 1;
            const spd = Math.hypot(b.vx, b.vy) || 1;
            const closing = ((-dx) * b.vx + (-dy) * b.vy) / (dist * spd);
            if (closing < -0.18 && dist > specs.range * 0.65) continue;
            const score = dist * (closing > 0.25 ? 0.72 : 1.0);
            if (score < bestScore) {
              bestScore = score;
              bestIdx = i;
            }
          }
          return bestIdx;
        };

        const previewIdx = pickCiwsTarget();
        if (previewIdx >= 0) {
          const tb = this.enemyBullets[previewIdx];
          const desired = Math.atan2(tb.y - p.y, tb.x - p.x);
          m.angle += this.normalizeAngleDiff(desired - m.angle) * Math.min(1, dtReal * 22);
        } else {
          m.angle += this.normalizeAngleDiff(p.facingAngle - m.angle) * Math.min(1, dtReal * 6);
        }

        if (m.cooldown <= 0 && previewIdx >= 0) {
          const side = idx === 0 ? 1 : -1;
          const mountX = p.x - cosF * 7 + sinF * 14 * side;
          const mountY = p.y - sinF * 7 - cosF * 14 * side;
          let fired = false;
          for (let shot = 0; shot < specs.burst; shot++) {
            const targetIdx = pickCiwsTarget();
            if (targetIdx < 0) break;
            const b = this.enemyBullets[targetIdx];
            const ang = Math.atan2(b.y - mountY, b.x - mountX);
            m.angle = ang;
            const muzzleX = mountX + Math.cos(ang) * 13;
            const muzzleY = mountY + Math.sin(ang) * 13;

            m.tracer = { x1: muzzleX, y1: muzzleY, x2: b.x, y2: b.y, timer: 0.11 };
            m.recoil = 1;
            m.muzzleFlash = 1;
            fired = true;

            if (b.kind === 'heavy_orb' && (b.ciwsHits ?? 0) < 1) {
              b.ciwsHits = 1;
              reservedBulletIds.add(b.id);
              this.particles.burst(b.x, b.y, '#9ef7ff', 4, 35, 115, 2.0, 0.2);
            } else {
              this.enemyBullets.splice(targetIdx, 1);
              this.particles.burst(b.x, b.y, '#52d6e8', 5, 45, 130, 2.0, 0.22);
              this.particles.ripple(b.x, b.y, 18, 4, '#b8fbff', 0.16);
            }
            if (p.inStillpoint) {
              p.kineticCharge = Math.min(p.maxKineticCharge, p.kineticCharge + 2.5);
            }
          }
          if (fired) {
            m.cooldown = specs.cooldown;
            sound.playCiws();
          }
        }
      }
    }

    // 2. Target Painter — distance-weighted on-screen laser designator that directs weapon auto-aim!
    const painterInsts = getEquipmentInstances(p, 'target_painter');
    es.paintedLinks = [];
    if (painterInsts.length > 0) {
      const bonusMap = new Map<number, { enemy: Enemy; dmg: number; crit: number; maxLv: number }>();
      const claimedIds = new Set<number>();

      for (let idx = 0; idx < painterInsts.length; idx++) {
        const lv = painterInsts[idx].level;
        const specs = getTargetPainterSpecs(lv);
        const r2 = specs.range * specs.range;
        const maxPerMount = p.inStillpoint ? 2 : 1;

        // Distance-weighted threat score keeps laser locks on active combat threats you're engaging
        const scored = this.enemies
          .filter((e) => e.hp > 0 && (e.x - p.x) ** 2 + (e.y - p.y) ** 2 <= r2)
          .map((e) => {
            const dist = Math.hypot(e.x - p.x, e.y - p.y);
            const threatW = e.isBoss ? 3.2 : e.isElite ? 2.0 : 1 + Math.min(1.4, e.hp / 220);
            return { e, score: dist / threatW };
          })
          .sort((a, b) => a.score - b.score);

        // Prefer distinct unclaimed threats first; if none left (e.g. solo boss), allow twin double-lock!
        const picked: Enemy[] = [];
        for (const item of scored) {
          if (picked.length >= maxPerMount) break;
          if (!claimedIds.has(item.e.id)) {
            picked.push(item.e);
            claimedIds.add(item.e.id);
          }
        }
        if (picked.length === 0 && scored.length > 0) {
          picked.push(scored[0].e);
        }

        for (const t of picked) {
          es.paintedLinks.push({ mountIdx: idx, enemyId: t.id });
          const prev = bonusMap.get(t.id);
          if (!prev) {
            bonusMap.set(t.id, {
              enemy: t,
              dmg: specs.dmgBonus,
              crit: specs.critBonus,
              maxLv: lv
            });
          } else {
            // Twin double-lock onto a single Boss/Elite stacks +50% of the second designator's bonus!
            prev.dmg += specs.dmgBonus * 0.5;
            prev.crit += specs.critBonus * 0.5;
            prev.maxLv = Math.max(prev.maxLv, lv);
          }
        }

        if (picked.length > 0) {
          const primary = picked[0];
          const desired = Math.atan2(primary.y - p.y, primary.x - p.x);
          es.painterAngles[idx] +=
            this.normalizeAngleDiff(desired - es.painterAngles[idx]) * Math.min(1, dtReal * 18);
        } else {
          es.painterAngles[idx] +=
            this.normalizeAngleDiff(p.facingAngle - es.painterAngles[idx]) * Math.min(1, dtReal * 6);
        }
      }

      for (const entry of bonusMap.values()) {
        entry.enemy.paintedTimer = 0.28;
        entry.enemy.paintedLevel = entry.maxLv;
        entry.enemy.paintedDmgBonus = entry.dmg;
        entry.enemy.paintedCritBonus = entry.crit;
      }
    }

    // 3. ECM Jammer — rotating electronic warfare radar dish(es) & sweep pulse
    const ecmSpecs = getCombinedEcmSpecs(p);
    if (ecmSpecs) {
      const spinSpd = 2.6 + ecmSpecs.maxLevel * 0.55;
      es.jammerAngle += dtReal * spinSpd;
      es.jammerAngle2 -= dtReal * spinSpd * 0.92;
      es.jammerPulsePhase = (es.jammerPulsePhase + dtReal * (p.inStillpoint ? 0.9 : 0.62)) % 1;
    }

    // 4. Aegis Buckler — front (and rear-flank when twin-mounted!) directional energy shields
    for (const m of es.aegisMounts) {
      m.hitFlash = Math.max(0, m.hitFlash - dtReal * 6);
    }
    const aegisInsts = getEquipmentInstances(p, 'aegis_projector');
    if (aegisInsts.length > 0) {
      let desiredFront = p.facingAngle;
      if (p.inStillpoint || Math.hypot(p.vx, p.vy) < 35) {
        let nearD2 = 195 * 195;
        let nearB: EnemyBullet | null = null;
        for (const b of this.enemyBullets) {
          const d2 = (b.x - p.x) ** 2 + (b.y - p.y) ** 2;
          if (d2 < nearD2) {
            nearD2 = d2;
            nearB = b;
          }
        }
        if (nearB) {
          desiredFront = Math.atan2(nearB.y - p.y, nearB.x - p.x);
        }
      }

      for (let idx = 0; idx < aegisInsts.length; idx++) {
        const specs = getAegisSpecs(aegisInsts[idx].level);
        const m = es.aegisMounts[idx];
        m.maxCharges = specs.maxCharges;
        m.rechargeDuration = specs.rechargeSec;
        if (m.charges < specs.maxCharges) {
          m.rechargeTimer += dtReal;
          if (m.rechargeTimer >= specs.rechargeSec) {
            m.rechargeTimer -= specs.rechargeSec;
            m.charges = Math.min(specs.maxCharges, m.charges + 1);
          }
        } else {
          m.rechargeTimer = 0;
        }
        const goalAng = idx === 0 ? desiredFront : desiredFront + Math.PI;
        m.angle += this.normalizeAngleDiff(goalAng - m.angle) * Math.min(1, dtReal * 13);
      }
    }

    // 5. Holo-Decoy Pod — 1 or 2 independent launchers (up to 2 active holograms when twin-mounted!)
    for (let i = this.holoDecoys.length - 1; i >= 0; i--) {
      const hd = this.holoDecoys[i];
      hd.age += dtWorld;
      hd.x += hd.vx * dtWorld;
      hd.y += hd.vy * dtWorld;
      hd.vx *= Math.pow(0.92, dtWorld * 60);
      hd.vy *= Math.pow(0.92, dtWorld * 60);
      if (this.enclosure.active) {
        const pad = 22;
        hd.x = Math.max(this.enclosure.cx - this.enclosure.halfW + pad, Math.min(this.enclosure.cx + this.enclosure.halfW - pad, hd.x));
        hd.y = Math.max(this.enclosure.cy - this.enclosure.halfH + pad, Math.min(this.enclosure.cy + this.enclosure.halfH - pad, hd.y));
      }
      hd.hitFlash = Math.max(0, hd.hitFlash - dtReal * 7);
      if (hd.age >= hd.maxAge || hd.soakLeft <= 0) {
        this.particles.burst(hd.x, hd.y, '#a985f5', 10, 45, 145, 2.3, 0.34);
        this.particles.ripple(hd.x, hd.y, hd.level >= 3 ? 98 : 48, 8, '#72e8ff', 0.3);
        if (hd.level >= 3) {
          for (const e of this.enemies) {
            if (e.hp > 0 && !e.isBoss && Math.hypot(e.x - hd.x, e.y - hd.y) <= 95 + e.radius) {
              e.stunTimer = Math.max(e.stunTimer ?? 0, 0.85);
            }
          }
        }
        this.holoDecoys.splice(i, 1);
      }
    }
    const decoyInsts = getEquipmentInstances(p, 'holo_decoy');
    if (decoyInsts.length > 0) {
      for (let idx = 0; idx < decoyInsts.length; idx++) {
        const lv = decoyInsts[idx].level;
        const specs = getHoloDecoySpecs(lv);
        // Each mount tracks its own active hologram so cooldown recharges after that mount's decoy expires
        const slotHasActiveDecoy = this.holoDecoys.some((hd) => hd.mountIdx === idx);
        if (!slotHasActiveDecoy) {
          es.decoyCooldowns[idx] = Math.max(0, es.decoyCooldowns[idx] - dtWorld);
          if (es.decoyCooldowns[idx] <= 0) {
            const threat = findNearestEnemy(p.x, p.y, this.enemies, 460, false);
            if (threat) {
              const toThreat = Math.atan2(threat.y - p.y, threat.x - p.x);
              const side = decoyInsts.length >= 2 ? (idx === 0 ? 1 : -1) : Math.random() < 0.5 ? 1 : -1;
              const spawnAng = toThreat + side * 1.15;
              let hx = p.x + Math.cos(spawnAng) * 74;
              let hy = p.y + Math.sin(spawnAng) * 74;
              if (this.enclosure.active) {
                const pad = 26;
                hx = Math.max(this.enclosure.cx - this.enclosure.halfW + pad, Math.min(this.enclosure.cx + this.enclosure.halfW - pad, hx));
                hy = Math.max(this.enclosure.cy - this.enclosure.halfH + pad, Math.min(this.enclosure.cy + this.enclosure.halfH - pad, hy));
              }
              this.holoDecoys.push({
                id: this.nextEntityId++,
                mountIdx: idx,
                x: hx,
                y: hy,
                vx: Math.cos(spawnAng) * 32,
                vy: Math.sin(spawnAng) * 32,
                age: 0,
                maxAge: specs.duration,
                soakLeft: specs.soak,
                soakMax: specs.soak,
                hitFlash: 0,
                level: lv
              });
              es.decoyCooldowns[idx] = specs.cooldown;
              this.particles.ripple(hx, hy, 56, 7, '#a985f5', 0.32);
              this.particles.callout(hx, hy - 22, 'HOLO DECOY', '#b89cff', 0.85, 0.7);
              sound.playShieldBlock();
            }
          }
        }
      }
    }

    // 6. Welder Drone — 1 or 2 opposite-orbiting escort repair bots welding shield & hull!
    const welderInsts = getEquipmentInstances(p, 'repair_drone');
    if (welderInsts.length > 0) {
      const bloodPact = p.modules.includes('blood_pact');
      const weldSpeedMult = (p.inStillpoint ? 1.5 : 1) * (bloodPact ? 1.3 : 1);
      const anyWelderBeaming = welderInsts.some((_, idx) => es.welders[idx].beamTimer > 0);
      // Drive both twin welders from one shared orbit phase so opposite drones never drift into overlap
      es.welderOrbitAngle =
        (es.welderOrbitAngle + dtReal * (anyWelderBeaming ? 1.3 : 2.1)) % (Math.PI * 200);
      for (let idx = 0; idx < welderInsts.length; idx++) {
        const specs = getWelderSpecs(welderInsts[idx].level);
        const w = es.welders[idx];
        w.orbitAngle = es.welderOrbitAngle + idx * Math.PI;
        const orbitDist = w.beamTimer > 0 ? 31 : 39;
        const goalX = p.x + Math.cos(w.orbitAngle) * orbitDist;
        const goalY = p.y + Math.sin(w.orbitAngle) * orbitDist;
        if (!w.initialized) {
          w.x = goalX;
          w.y = goalY;
          w.initialized = true;
        } else {
          const k = Math.min(1, dtReal * 10);
          w.x += (goalX - w.x) * k;
          w.y += (goalY - w.y) * k;
        }

        w.beamTimer = Math.max(0, w.beamTimer - dtReal);
        w.sparkTimer = Math.max(0, w.sparkTimer - dtReal);
        w.shieldDelay = Math.max(0, w.shieldDelay - dtReal);
        w.hullTimer += dtReal * weldSpeedMult;

        let activelyWelding = false;
        if (!bloodPact && p.maxShield > 0 && p.shield < p.maxShield && w.shieldDelay <= 0) {
          p.shield = Math.min(p.maxShield, p.shield + specs.shieldPerSec * dtReal);
          w.beamTimer = Math.max(w.beamTimer, 0.16);
          activelyWelding = true;
        }
        if (p.hp < p.maxHp && w.hullTimer >= specs.weldInterval) {
          w.hullTimer = 0;
          const healed = this.healPlayer(specs.hpHeal);
          if (healed > 0) {
            w.beamTimer = 0.65;
            activelyWelding = true;
            this.particles.burst(p.x, p.y, '#68d68a', 7, 35, 115, 2.0, 0.28);
            this.particles.burst(p.x, p.y, '#fff2b0', 4, 45, 130, 1.8, 0.22);
            this.particles.callout(p.x, p.y - 32, `+${healed} WELD`, '#68d68a', 0.9, 0.72);
          }
        }
        if (activelyWelding && w.sparkTimer <= 0) {
          w.sparkTimer = 0.18;
          this.particles.burst(
            p.x + (w.x - p.x) * 0.35,
            p.y + (w.y - p.y) * 0.35,
            '#9ef7d4',
            2,
            25,
            80,
            1.6,
            0.18
          );
        }

        const desiredAng =
          w.beamTimer > 0
            ? Math.atan2(p.y - w.y, p.x - w.x)
            : w.orbitAngle + Math.PI / 2;
        w.angle += this.normalizeAngleDiff(desiredAng - w.angle) * Math.min(1, dtReal * 14);
      }
    }
  }

  private updateDecoysAndMeteors(dtWorld: number, dtReal: number): void {
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const d = this.decoys[i];
      d.age += dtWorld;
      if (d.age >= d.maxAge) {
        this.decoys.splice(i, 1);
        this.detonateDecoy(d);
        if (this.phase !== 'playing') return;
      }
    }

    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.timer -= dtWorld;
      if (m.timer <= 0) {
        this.meteors.splice(i, 1);
        this.particles.explode(m.x, m.y, 1.3, '#ff6a26');
        this.particles.ripple(m.x, m.y, m.radius * 1.5, 10, '#ff6a26', 0.35);
        sound.playShoot('mortar');
        const dp = Math.hypot(this.player.x - m.x, this.player.y - m.y);
        if (dp <= m.radius) {
          this.damagePlayer(16, 'meteor');
          if (this.phase !== 'playing') return;
        } else if (dp <= m.radius + this.player.grazeRadius) {
          this.registerGraze(m.x, m.y);
          if (this.phase !== 'playing') return;
          this.pickups.push({
            id: this.nextEntityId++,
            kind: 'shard',
            x: m.x,
            y: m.y,
            vx: 0,
            vy: 0,
            value: Math.round(5 * this.player.shardMult),
            age: 0,
            magnetized: false
          });
        }
        // Meteor also blasts enemies inside!
        for (const e of [...this.enemies]) {
          if (e.hp > 0 && Math.hypot(e.x - m.x, e.y - m.y) <= m.radius + e.radius) {
            this.damageEnemy(e, 45, '#ff6a26', false, 'env', true);
            if (this.phase !== 'playing') return;
          }
        }
      }
    }
    void dtReal;
  }

  private updateWorldNodes(dtWorld: number, dtReal: number): void {
    const p = this.player;
    p.inOverclockRing = false;

    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      n.age += dtWorld;
      if (n.age >= n.maxAge) {
        this.nodes.splice(i, 1);
        continue;
      }

      const d = Math.hypot(p.x - n.x, p.y - n.y);
      if (n.kind === 'overclock_ring') {
        if (d <= n.radius) p.inOverclockRing = true;
      } else if (n.kind === 'pact_altar' && n.pactId) {
        if (d <= n.radius) {
          n.progress += dtReal * 0.9;
          if (n.progress >= 1) {
            this.acceptPact(n.pactId, n.x, n.y);
            this.nodes.splice(i, 1);
          }
        } else {
          n.progress = Math.max(0, n.progress - dtReal * 0.8);
        }
      }
    }
  }

  private acceptPact(pactId: PactId, x: number, y: number): void {
    if (!this.player.pacts.includes(pactId)) {
      this.player.pacts.push(pactId);
      this.recomputePlayerStats();
    }
    const def = PACTS[pactId];
    sound.playBossWarn();
    bridge.haptic('heavy');
    this.particles.ripple(x, y, 220, 16, def.accent, 0.5);
    this.particles.callout(x, y - 24, `PACT: ${def.name}`, def.accent, 1.2, 1.2);
  }

  private updateBossDirector(dtWorld: number, dtReal: number): void {
    const enc = this.enclosure;
    const sector = SECTORS[this.sectorId];
    const maxMainBosses = this.sectorId === 'singularity' ? 4 : 3;

    if (!enc.active && enc.warningTimer <= 0) {
      if (!this.stats.endlessMode && this.nextBossIdx < maxMainBosses) {
        const nextBoss = BOSS_SCHEDULE[this.nextBossIdx];
        if (this.stats.elapsed >= nextBoss.time * sector.bossIntervalScale) {
          this.beginBossWarning(this.nextBossIdx);
        }
      } else if (this.stats.endlessMode) {
        this.endlessBossTimer -= dtWorld;
        if (this.endlessBossTimer <= 0) {
          this.endlessBossTimer = 85;
          this.beginBossWarning(this.nextBossIdx % BOSS_SCHEDULE.length);
        }
      }
    }

    if (enc.warningTimer > 0) {
      enc.warningTimer -= dtReal;
      enc.cx += (this.player.x - enc.cx) * Math.min(1, dtReal * 3);
      enc.cy += (this.player.y - enc.cy) * Math.min(1, dtReal * 3);
      if (enc.warningTimer <= 0) {
        enc.active = true;
        enc.playerHitDuringBoss = false;
        sound.setGameState(true, true);
        bridge.haptic('heavy');
        this.addShake(9);

        this.spawnAccum.value = 0;
        const pad = 24;
        const minX = enc.cx - enc.halfW + pad;
        const maxX = enc.cx + enc.halfW - pad;
        const minY = enc.cy - enc.halfH + pad;
        const maxY = enc.cy + enc.halfH - pad;

        for (let i = this.enemies.length - 1; i >= 0; i--) {
          const e = this.enemies[i];
          if (e.isBoss) continue;
          if (e.kind === 'hauler') {
            e.x = Math.max(minX, Math.min(maxX, e.x));
            e.y = Math.max(minY, Math.min(maxY, e.y));
            continue;
          }
          this.spawnXp(e.x, e.y, e.xpValue);
          this.particles.explode(e.x, e.y, 0.72, '#ff8a34');
          this.enemies.splice(i, 1);
        }
        for (const pk of this.pickups) {
          pk.x = Math.max(minX, Math.min(maxX, pk.x));
          pk.y = Math.max(minY, Math.min(maxY, pk.y));
        }
        this.enemyBullets.length = 0;
        this.prepareSectorEnvForBossEnclosure();

        const sched = BOSS_SCHEDULE[enc.bossIndex % BOSS_SCHEDULE.length];
        const endlessScale = this.stats.endlessMode
          ? Math.max(1.25, 1 + Math.max(0, this.stats.elapsed - 260) / 130)
          : 1;
        const boss = spawnEnemy(
          this.makeEnemyCtx(),
          sched.kind,
          enc.cx,
          enc.cy - enc.halfH * 0.55,
          false,
          endlessScale
        );
        enc.bossId = boss.id;
        this.particles.ripple(boss.x, boss.y, 290, 22, boss.accent, 0.65);
        this.emitHud();
      }
    }
  }

  private beginBossWarning(bossIndex: number): void {
    const enc = this.enclosure;
    enc.bossIndex = bossIndex;
    enc.warningTimer = 2.6;
    enc.cx = this.player.x;
    enc.cy = this.player.y;
    enc.halfW = 215;
    enc.halfH = 315;
    // Cancel any lingering meteor barrage waves so they don't resume silently right after the boss dies
    this.meteorWavesLeft = 0;
    this.meteorSpawnTimer = 0;
    sound.playBossWarn();
    bridge.haptic('warning');
    this.emitHud();
  }

  private createEmptySectorEnv(): SectorEnvState {
    return {
      windPhase: 'calm',
      windTimer: 10,
      windMaxTimer: 10,
      windDirX: 1,
      windDirY: 0.16,
      windStrength: 0,
      pillars: [],
      railSweeps: [],
      railCooldown: 14,
      grates: [],
      anomalies: [],
      anomalySpawnTimer: 4.5,
      inChronoPocket: false
    };
  }

  private seedInitialSectorEnv(): void {
    const env = this.sectorEnv;
    const px = this.player.x;
    const py = this.player.y;
    if (this.sectorId === 'helix') {
      const offsets: Array<[number, number]> = [
        [-145, -135],
        [155, -110],
        [-160, 150],
        [148, 165],
        [10, -295]
      ];
      for (const [ox, oy] of offsets) {
        env.pillars.push({
          id: this.nextEntityId++,
          x: px + ox,
          y: py + oy,
          radius: 27,
          hp: 14,
          maxHp: 14,
          hitFlash: 0,
          angle: Math.random() * Math.PI * 2
        });
      }
    } else if (this.sectorId === 'furnace') {
      const specs: Array<[number, number, 'dormant' | 'heating', number]> = [
        [-135, -140, 'heating', 2.2],
        [145, -125, 'dormant', 4.5],
        [-140, 155, 'dormant', 2.8],
        [140, 160, 'dormant', 5.6],
        [0, -285, 'dormant', 3.6]
      ];
      for (const [ox, oy, ph, tm] of specs) {
        env.grates.push({
          id: this.nextEntityId++,
          x: px + ox,
          y: py + oy,
          radius: 42,
          phase: ph,
          timer: tm,
          maxTimer: ph === 'heating' ? 2.4 : 6.0,
          burnCooldown: 0,
          angle: Math.floor(Math.random() * 4) * (Math.PI / 2)
        });
      }
    } else if (this.sectorId === 'singularity') {
      env.anomalies.push(
        {
          id: this.nextEntityId++,
          kind: 'chrono_pocket',
          x: px + 110,
          y: py - 125,
          radius: 96,
          age: 0,
          maxAge: 14,
          spin: 0
        },
        {
          id: this.nextEntityId++,
          kind: 'gravity_well',
          x: px - 145,
          y: py + 115,
          radius: 126,
          age: 0,
          maxAge: 15,
          spin: 0
        }
      );
    }
  }

  private prepareSectorEnvForBossEnclosure(): void {
    const enc = this.enclosure;
    const env = this.sectorEnv;
    env.railSweeps.length = 0;

    if (this.sectorId === 'helix') {
      env.pillars = [
        {
          id: this.nextEntityId++,
          x: enc.cx - 108,
          y: enc.cy + 46,
          radius: 27,
          hp: 14,
          maxHp: 14,
          hitFlash: 0,
          angle: 0.4
        },
        {
          id: this.nextEntityId++,
          x: enc.cx + 108,
          y: enc.cy + 46,
          radius: 27,
          hp: 14,
          maxHp: 14,
          hitFlash: 0,
          angle: 2.1
        }
      ];
      env.railCooldown = 14;
    } else if (this.sectorId === 'furnace') {
      env.grates = [
        {
          id: this.nextEntityId++,
          x: enc.cx - 104,
          y: enc.cy + 24,
          radius: 42,
          phase: 'dormant',
          timer: 3.4,
          maxTimer: 6.0,
          burnCooldown: 0,
          angle: 0
        },
        {
          id: this.nextEntityId++,
          x: enc.cx + 104,
          y: enc.cy + 24,
          radius: 42,
          phase: 'dormant',
          timer: 6.0,
          maxTimer: 6.0,
          burnCooldown: 0,
          angle: Math.PI / 2
        }
      ];
    } else if (this.sectorId === 'singularity') {
      env.anomalies = env.anomalies.filter(
        (a) =>
          Math.abs(a.x - enc.cx) <= enc.halfW - 45 && Math.abs(a.y - enc.cy) <= enc.halfH - 45
      );
    }
  }

  private updateSectorEnvironment(dtWorld: number, dtReal: number): void {
    const env = this.sectorEnv;
    const p = this.player;
    env.inChronoPocket = false;

    if (this.sectorId === 'proving') return;

    // 1. Ash Flats — Wasteland Dust Squalls
    if (this.sectorId === 'drift') {
      env.windTimer -= dtWorld;
      if (env.windPhase === 'calm') {
        env.windStrength = Math.max(0, env.windStrength - dtReal * 1.4);
        if (env.windTimer <= 0) {
          env.windPhase = 'warn';
          env.windMaxTimer = 2.2;
          env.windTimer = 2.2;
          const sign = Math.random() < 0.5 ? 1 : -1;
          const vy = (Math.random() - 0.5) * 0.44;
          const len = Math.hypot(sign, vy) || 1;
          env.windDirX = sign / len;
          env.windDirY = vy / len;
        }
      } else if (env.windPhase === 'warn') {
        env.windStrength = Math.min(0.25, env.windStrength + dtReal * 0.4);
        if (env.windTimer <= 0) {
          env.windPhase = 'squall';
          env.windMaxTimer = 6.5;
          env.windTimer = 6.5;
          bridge.haptic('light');
        }
      } else {
        env.windStrength = Math.min(1, env.windStrength + dtReal * 1.8);
        if (env.windTimer <= 0) {
          env.windPhase = 'calm';
          env.windMaxTimer = 14 + Math.random() * 4;
          env.windTimer = env.windMaxTimer;
        }
      }
      return;
    }

    // 2. Sunken Metro — Destructible Subway Pillars & Express Third-Rail Sweeps
    if (this.sectorId === 'helix') {
      for (let i = env.pillars.length - 1; i >= 0; i--) {
        const pil = env.pillars[i];
        if (pil.hitFlash > 0) pil.hitFlash = Math.max(0, pil.hitFlash - dtReal * 5);
        if (!this.enclosure.active && Math.hypot(pil.x - p.x, pil.y - p.y) > 680) {
          env.pillars.splice(i, 1);
        }
      }

      // Smooth circular slide-off for non-boss enemies around pillars
      if (env.pillars.length > 0) {
        for (const e of this.enemies) {
          if (e.hp <= 0 || e.isBoss) continue;
          for (const pil of env.pillars) {
            const dx = e.x - pil.x;
            const dy = e.y - pil.y;
            const d = Math.hypot(dx, dy);
            const minD = pil.radius + e.radius;
            if (d < minD) {
              const nx = d > 0.001 ? dx / d : 1;
              const ny = d > 0.001 ? dy / d : 0;
              e.x = pil.x + nx * minD;
              e.y = pil.y + ny * minD;
            }
          }
        }
      }

      // Maintain 5 columns in open play so cover is always tactically available ahead
      if (!this.enclosure.active && this.enclosure.warningTimer <= 0 && env.pillars.length < 5) {
        for (let attempt = 0; attempt < 8 && env.pillars.length < 5; attempt++) {
          const ang = Math.random() * Math.PI * 2;
          const dist = 250 + Math.random() * 260;
          const cx = p.x + Math.cos(ang) * dist;
          const cy = p.y + Math.sin(ang) * dist;
          const clear = env.pillars.every((o) => Math.hypot(o.x - cx, o.y - cy) >= 195);
          if (clear) {
            env.pillars.push({
              id: this.nextEntityId++,
              x: cx,
              y: cy,
              radius: 27,
              hp: 14,
              maxHp: 14,
              hitFlash: 0,
              angle: Math.random() * Math.PI * 2
            });
          }
        }
      }

      // Periodic Express Third-Rail Sweeps
      if (this.enclosure.warningTimer <= 0) {
        env.railCooldown -= dtWorld;
        if (env.railCooldown <= 0 && env.railSweeps.length < 1) {
          env.railCooldown = 16 + Math.random() * 4;
          const axis: 'h' | 'v' = Math.random() < 0.56 ? 'h' : 'v';
          const offset = (Math.random() < 0.5 ? -1 : 1) * (24 + Math.random() * 68);
          let coord = (axis === 'h' ? p.y : p.x) + offset;
          if (this.enclosure.active) {
            const minC = axis === 'h' ? this.enclosure.cy - this.enclosure.halfH + 62 : this.enclosure.cx - this.enclosure.halfW + 62;
            const maxC = axis === 'h' ? this.enclosure.cy + this.enclosure.halfH - 62 : this.enclosure.cx + this.enclosure.halfW - 62;
            coord = Math.max(minC, Math.min(maxC, coord));
          }
          env.railSweeps.push({
            id: this.nextEntityId++,
            axis,
            coord,
            width: 76,
            phase: 'warn',
            timer: 2.3,
            maxTimer: 2.3,
            dir: Math.random() < 0.5 ? 1 : -1,
            hitPlayer: false
          });
          sound.playBossWarn();
        }
      }

      for (let i = env.railSweeps.length - 1; i >= 0; i--) {
        const rs = env.railSweeps[i];
        rs.timer -= dtWorld;
        if (rs.phase === 'warn') {
          if (rs.timer <= 0) {
            rs.phase = 'active';
            rs.timer = 0.52;
            rs.maxTimer = 0.52;
            sound.playShoot('rail');
            bridge.haptic('medium');
            this.addShake(5.5);
          }
          continue;
        }

        // Active Third-Rail Surge: danger to player, huge fry damage to enemies, erases enemy bullets!
        const half = rs.width * 0.5;
        const pDist = rs.axis === 'h' ? Math.abs(p.y - rs.coord) : Math.abs(p.x - rs.coord);
        if (!rs.hitPlayer && pDist <= half * 0.88 + 6) {
          rs.hitPlayer = true;
          this.damagePlayer(14, 'laser');
          if (this.phase !== 'playing') return;
        } else if (!rs.hitPlayer && !rs.grazed && pDist <= half + p.grazeRadius + 16) {
          rs.grazed = true;
          this.registerGraze(p.x, p.y);
          if (this.phase !== 'playing') return;
        }

        // Fry enemies caught on the electrified rail!
        const railDps = 260 * this.getLevelScale();
        for (const e of [...this.enemies]) {
          if (e.hp <= 0) continue;
          const eDist = rs.axis === 'h' ? Math.abs(e.y - rs.coord) : Math.abs(e.x - rs.coord);
          if (eDist <= half + e.radius) {
            if (!e.isBoss) e.stunTimer = Math.max(e.stunTimer ?? 0, 0.9);
            this.damageEnemy(e, railDps * dtWorld, '#8ee06c', false, 'env', true, true);
            if (this.phase !== 'playing') return;
          }
        }

        // Erase enemy bullets inside the surge
        for (let bi = this.enemyBullets.length - 1; bi >= 0; bi--) {
          const b = this.enemyBullets[bi];
          const bDist = rs.axis === 'h' ? Math.abs(b.y - rs.coord) : Math.abs(b.x - rs.coord);
          if (bDist <= half) {
            this.particles.burst(b.x, b.y, '#8ee06c', 2, 25, 80, 1.5, 0.16);
            this.enemyBullets.splice(bi, 1);
          }
        }

        if (rs.timer <= 0) {
          env.railSweeps.splice(i, 1);
        }
      }
      return;
    }

    // 3. Slag Foundry — Cycling Industrial Smelter Grates
    if (this.sectorId === 'furnace') {
      for (let i = env.grates.length - 1; i >= 0; i--) {
        const g = env.grates[i];
        if (!this.enclosure.active && Math.hypot(g.x - p.x, g.y - p.y) > 680) {
          env.grates.splice(i, 1);
          continue;
        }
        if (g.burnCooldown > 0) {
          // Scale grate burn cooldown gently in Stillpoint (matching contact damage) so grates still punish without 6x melting
          g.burnCooldown = Math.max(0, g.burnCooldown - Math.max(dtWorld, dtReal * 0.35));
        }
        g.timer -= dtWorld;

        if (g.phase === 'dormant') {
          if (g.timer <= 0) {
            g.phase = 'heating';
            g.maxTimer = 2.4;
            g.timer = 2.4;
          }
        } else if (g.phase === 'heating') {
          if (Math.random() < dtReal * 10) {
            const ang = Math.random() * Math.PI * 2;
            const r = Math.random() * g.radius * 0.72;
            this.particles.burst(
              g.x + Math.cos(ang) * r,
              g.y + Math.sin(ang) * r,
              '#ff9638',
              1,
              15,
              55,
              1.8,
              0.24
            );
          }
          if (g.timer <= 0) {
            g.phase = 'erupting';
            g.maxTimer = 4.2;
            g.timer = 4.2;
            this.particles.ripple(g.x, g.y, g.radius * 1.45, 7, '#ff7828', 0.28);
          }
        } else {
          // Erupting molten slag vent!
          if (Math.random() < dtReal * 18) {
            const ang = Math.random() * Math.PI * 2;
            const r = Math.random() * g.radius * 0.8;
            this.particles.burst(
              g.x + Math.cos(ang) * r,
              g.y + Math.sin(ang) * r,
              Math.random() < 0.45 ? '#fff0a8' : '#ff6a26',
              1,
              25,
              95,
              2.2,
              0.28
            );
          }

          const dp = Math.hypot(p.x - g.x, p.y - g.y);
          if (dp <= g.radius - 4 && g.burnCooldown <= 0) {
            g.burnCooldown = 0.65;
            this.damagePlayer(14, 'meteor');
            if (this.phase !== 'playing') return;
          } else if (dp > g.radius - 4 && dp <= g.radius + 32 && !p.inStillpoint && Math.random() < dtReal * 3.5) {
            // Skimming the scorching rim feeds a tiny trickle of Stillpoint charge
            p.kineticCharge = Math.min(p.maxKineticCharge, p.kineticCharge + 1.5);
          }

          // Cook enemies kited across the active smelter grate!
          const grateDps = 88 * this.getLevelScale();
          for (const e of [...this.enemies]) {
            if (e.hp <= 0) continue;
            if (Math.hypot(e.x - g.x, e.y - g.y) <= g.radius + e.radius) {
              this.damageEnemy(e, grateDps * dtWorld, '#ff7b2b', false, 'env', true, true);
              if (this.phase !== 'playing') return;
            }
          }

          if (g.timer <= 0) {
            g.phase = 'dormant';
            g.maxTimer = 6.0;
            g.timer = 5.5 + Math.random() * 1.5;
          }
        }
      }

      if (!this.enclosure.active && this.enclosure.warningTimer <= 0 && env.grates.length < 5) {
        for (let attempt = 0; attempt < 8 && env.grates.length < 5; attempt++) {
          const ang = Math.random() * Math.PI * 2;
          const dist = 250 + Math.random() * 250;
          const cx = p.x + Math.cos(ang) * dist;
          const cy = p.y + Math.sin(ang) * dist;
          const clear = env.grates.every((o) => Math.hypot(o.x - cx, o.y - cy) >= 210);
          if (clear) {
            env.grates.push({
              id: this.nextEntityId++,
              x: cx,
              y: cy,
              radius: 42,
              phase: 'dormant',
              timer: 1.8 + Math.random() * 4.2,
              maxTimer: 6.0,
              burnCooldown: 0,
              angle: Math.floor(Math.random() * 4) * (Math.PI / 2)
            });
          }
        }
      }
      return;
    }

    // 4. The Monolith — Gravity Wells & Golden Chrono Pockets
    if (this.sectorId === 'singularity') {
      for (let i = env.anomalies.length - 1; i >= 0; i--) {
        const a = env.anomalies[i];
        a.age += dtWorld;
        a.spin += dtReal * (a.kind === 'chrono_pocket' ? 0.35 : -1.15);
        if (a.age >= a.maxAge || (!this.enclosure.active && Math.hypot(a.x - p.x, a.y - p.y) > 720)) {
          env.anomalies.splice(i, 1);
          continue;
        }
        if (a.kind === 'chrono_pocket') {
          if ((p.x - a.x) ** 2 + (p.y - a.y) ** 2 <= a.radius * a.radius) {
            env.inChronoPocket = true;
          }
        } else {
          // Subtle orbital swirl on non-boss enemies inside the Gravity Well
          const gravR = a.radius * 1.25;
          for (const e of this.enemies) {
            if (e.hp <= 0 || e.isBoss) continue;
            const dx = a.x - e.x;
            const dy = a.y - e.y;
            const d = Math.hypot(dx, dy);
            if (d > 24 && d <= gravR) {
              const falloff = 1 - d / gravR;
              const pull = 28 * falloff * dtWorld;
              const swirl = 34 * falloff * dtWorld;
              e.x += (dx / d) * pull + (-dy / d) * swirl;
              e.y += (dy / d) * pull + (dx / d) * swirl;
            }
          }
        }
      }

      env.anomalySpawnTimer -= dtWorld;
      if (env.anomalySpawnTimer <= 0 && env.anomalies.length < 3) {
        env.anomalySpawnTimer = 5.8 + Math.random() * 2.4;
        const chronoCount = env.anomalies.filter((a) => a.kind === 'chrono_pocket').length;
        const gravCount = env.anomalies.filter((a) => a.kind === 'gravity_well').length;
        const kind: 'gravity_well' | 'chrono_pocket' =
          chronoCount <= gravCount ? 'chrono_pocket' : 'gravity_well';

        for (let attempt = 0; attempt < 8; attempt++) {
          let cx = p.x;
          let cy = p.y;
          if (this.enclosure.active) {
            cx = this.enclosure.cx + (Math.random() - 0.5) * (this.enclosure.halfW * 1.45);
            cy = this.enclosure.cy + (Math.random() - 0.5) * (this.enclosure.halfH * 1.45);
          } else {
            const ang = Math.random() * Math.PI * 2;
            const dist = 140 + Math.random() * 220;
            cx = p.x + Math.cos(ang) * dist;
            cy = p.y + Math.sin(ang) * dist;
          }
          const clear = env.anomalies.every((o) => Math.hypot(o.x - cx, o.y - cy) >= 175);
          if (clear) {
            env.anomalies.push({
              id: this.nextEntityId++,
              kind,
              x: cx,
              y: cy,
              radius: kind === 'chrono_pocket' ? 96 : 126,
              age: 0,
              maxAge: kind === 'chrono_pocket' ? 13.5 : 15,
              spin: Math.random() * Math.PI * 2
            });
            break;
          }
        }
      }
    }
  }

  private updateHazards(dtWorld: number, dtReal: number): void {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      if (h.detonateCooldown && h.detonateCooldown > 0) {
        h.detonateCooldown = Math.max(0, h.detonateCooldown - dtReal);
      }
      h.age += h.kind === 'nova_wave' || h.kind === 'frost_burst' ? dtReal : dtWorld;
      if (h.age >= h.maxAge) {
        this.hazards.splice(i, 1);
        continue;
      }
      if (h.kind === 'nova_wave' || h.kind === 'frost_burst') continue;

      const corrLv = this.player.passives.find((p) => p.id === 'corrosive_vat')?.level ?? 0;
      const hazDmgMult = 1 + corrLv * 0.2;
      const overclockCrit =
        this.coreId === 'overclock' && this.player.inStillpoint && this.player.coreActiveThisHold;
      for (const e of [...this.enemies]) {
        if (e.hp <= 0) continue;
        const dx = h.x - e.x;
        const dy = h.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d <= h.radius + e.radius) {
          if (h.kind === 'acid_pool') {
            e.corrodeTimer = Math.max(e.corrodeTimer ?? 0, 3.5);
          }
          const paintedCrit =
            e.paintedTimer && e.paintedTimer > 0
              ? (e.paintedCritBonus ?? (e.paintedLevel ? getTargetPainterSpecs(e.paintedLevel).critBonus : 0))
              : 0;
          const effCritChance = overclockCrit ? 1 : Math.min(1, this.player.critChance + paintedCrit);
          const smoothCritMult = 1 + effCritChance * (this.player.critMult - 1);
          const hazSource: WeaponId | 'core' | 'env' =
            h.sourceKey ??
            (h.kind === 'crater' || h.kind === 'singularity'
              ? 'void_mortars'
              : h.kind === 'acid_pool'
                ? 'acid_sprayer'
                : 'core');
          this.damageEnemy(
            e,
            h.damagePerSec * hazDmgMult * smoothCritMult * dtWorld,
            h.color,
            false,
            hazSource,
            true,
            true
          );
          if (this.phase !== 'playing') return;
        }
        if (h.pullStrength > 0 && d <= h.radius * 1.9 && !e.isBoss && e.hp > 0) {
          const pull = h.pullStrength * dtReal * (1 - d / (h.radius * 2));
          e.x += (dx / d) * pull;
          e.y += (dy / d) * pull;
        }
      }
      if (h.damagePerSec > 0) {
        this.damageShrinesInRadius(h.x, h.y, h.radius, h.damagePerSec * dtWorld);
      }

      if (h.evolved && (h.kind === 'singularity' || h.kind === 'crater')) {
        for (let bi = this.enemyBullets.length - 1; bi >= 0; bi--) {
          const b = this.enemyBullets[bi];
          const dx = h.x - b.x;
          const dy = h.y - b.y;
          const d = Math.hypot(dx, dy) || 1;
          if (d < h.radius * 0.85) {
            this.enemyBullets.splice(bi, 1);
            if (Math.random() < 0.35) this.spawnXp(b.x, b.y, 4);
          } else if (d < h.radius * 1.6) {
            b.x += (dx / d) * 140 * dtReal;
            b.y += (dy / d) * 140 * dtReal;
          }
        }
      }
    }
  }

  private updateLasers(dtWorld: number, dtReal: number): void {
    const p = this.player;
    const hurtR = p.inStillpoint ? 4.5 : 8.2;

    for (let i = this.lasers.length - 1; i >= 0; i--) {
      if (i >= this.lasers.length) i = this.lasers.length - 1;
      if (i < 0) break;
      const l = this.lasers[i];
      l.life -= l.isEnemy ? dtWorld : dtReal;
      if (l.life <= 0) {
        if (l.isTelegraph) {
          l.isTelegraph = false;
          l.life = 0.24;
          l.maxLife = 0.24;
          sound.playShoot('rail');
          this.addShake(4);
        } else {
          this.lasers.splice(i, 1);
        }
        continue;
      }

      if (l.isEnemy && !l.isTelegraph && l.damage) {
        const dist = pointToSegmentDist(p.x, p.y, l.x1, l.y1, l.x2, l.y2);
        if (!l.hitPlayer && dist <= hurtR + l.width * 0.42) {
          l.hitPlayer = true;
          this.damagePlayer(l.damage, 'laser');
          if (this.phase !== 'playing') return;
        } else if (!l.hitPlayer && !l.grazed && dist <= p.grazeRadius + l.width * 0.5) {
          l.grazed = true;
          this.registerGraze(p.x, p.y);
          if (this.phase !== 'playing') return;
        }
      }
    }
  }

  private updatePlayerBullets(dtWorld: number, dtReal: number): void {
    const phantomEvolved = this.player.weapons.some((w) => w.id === 'phase_daggers' && w.evolved);
    const orbitalBonus = this.player.relics.includes('orbital_overdrive') ? 1.32 : 1.0;
    const homingMult =
      1 + (this.player.passives.find((p) => p.id === 'targeting_array')?.level ?? 0) * 0.25;
    const enemySnap = [...this.enemies];

    for (let i = this.playerBullets.length - 1; i >= 0; i--) {
      if (i >= this.playerBullets.length) i = this.playerBullets.length - 1;
      if (i < 0) break;
      const b = this.playerBullets[i];
      if (!b) continue;

      if (b.kind === 'scythe') {
        b.spinAngle = (b.spinAngle ?? 0) + dtReal * (this.player.inStillpoint ? 22 : 16);
        const dtS = this.player.inStillpoint ? dtReal * 0.22 : dtWorld;
        b.age += dtS;
        if (b.age >= b.maxAge) {
          this.playerBullets.splice(i, 1);
          continue;
        }
        if (this.player.inStillpoint) {
          // Scythes newly thrown during Stillpoint travel out briefly before hovering in place
          if (b.stillpointLaunchTimer && b.stillpointLaunchTimer > 0) {
            const stepDt = Math.min(b.stillpointLaunchTimer, dtReal);
            b.stillpointLaunchTimer -= stepDt;
            b.x += b.vx * stepDt;
            b.y += b.vy * stepDt;
          }
        } else {
          b.stillpointLaunchTimer = 0;
          if (b.age > 0.65) {
            const dx = this.player.x - b.x;
            const dy = this.player.y - b.y;
            const d = Math.hypot(dx, dy) || 1;
            b.vx += (dx / d) * 950 * dtWorld;
            b.vy += (dy / d) * 950 * dtWorld;
            if (b.age > 0.9 && d < 26) {
              this.playerBullets.splice(i, 1);
              continue;
            }
          }
          b.x += b.vx * dtWorld;
          b.y += b.vy * dtWorld;
        }
        // Reset Scythe hitSet in real time (4 hits/sec) so hovering blades shred cleanly during Stillpoint
        b.hitResetTimer = (b.hitResetTimer ?? 0) + dtReal;
        if (b.hitResetTimer >= 0.25) {
          b.hitResetTimer -= 0.25;
          b.hitSet.clear();
        }
      } else {
        const dt =
          b.kind === 'parry_shard' || b.kind === 'dagger_homing' || b.kind === 'missile'
            ? dtReal * 0.92
            : this.player.inStillpoint
              ? dtReal * 0.45
              : dtWorld;
        b.age += dt;

        if (b.kind === 'mortar_shell') {
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (Math.random() < dt * 24) {
            this.particles.smokePuff(
              b.x - b.vx * 0.018,
              b.y - b.vy * 0.018,
              -b.vx * 0.08 + (Math.random() - 0.5) * 18,
              -b.vy * 0.08 + (Math.random() - 0.5) * 18,
              4.6,
              0.28,
              '#58446b'
            );
          }
          if (b.age >= b.maxAge) {
            const r = b.blastRadius ?? 68;
            const mortarSrc = b.sourceKey ?? 'void_mortars';
            this.playerBullets.splice(i, 1);
            this.particles.explode(b.x, b.y, 1.25, '#c678ff');
            this.particles.ring(b.x, b.y, '#d387ff', 18, 0.28);
            const corrLv = this.player.passives.find((p) => p.id === 'corrosive_vat')?.level ?? 0;
            this.hazards.push({
              id: this.nextEntityId++,
              kind: b.evolved || this.player.inStillpoint ? 'singularity' : 'crater',
              x: b.x,
              y: b.y,
              radius: r,
              damagePerSec: b.damage * 0.72,
              age: 0,
              maxAge: (b.evolved ? 4.4 : 3.2) * (1 + corrLv * 0.2),
              color: '#b97aff',
              collapsed: this.player.inStillpoint,
              evolved: Boolean(b.evolved),
              pullStrength: b.evolved ? 220 : this.player.inStillpoint ? 240 : 0,
              sourceKey: mortarSrc
            });
            this.damageShrinesInRadius(b.x, b.y, r, b.damage);
            for (const e of enemySnap) {
              if (e.hp > 0 && Math.hypot(e.x - b.x, e.y - b.y) <= r + e.radius) {
                this.damageEnemy(e, b.damage, '#d387ff', false, mortarSrc);
                if (this.phase !== 'playing') return;
              }
            }
          }
          continue;
        }

        if (b.age >= b.maxAge) {
          this.playerBullets.splice(i, 1);
          continue;
        }

        if (b.homing > 0) {
          const target =
            (b.targetId ? this.enemies.find((e) => e.id === b.targetId && e.hp > 0) : null) ??
            findNearestEnemy(b.x, b.y, this.enemies, 540, true);
          if (target) {
            b.targetId = target.id;
            const desired = Math.atan2(target.y - b.y, target.x - b.x);
            const speed = Math.hypot(b.vx, b.vy) || 460;
            const cur = Math.atan2(b.vy, b.vx);
            let diff = desired - cur;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            const nextAng = cur + diff * Math.min(1, b.homing * homingMult * dt);
            b.vx = Math.cos(nextAng) * speed;
            b.vy = Math.sin(nextAng) * speed;
          }
        }

        b.x += b.vx * dt;
        b.y += b.vy * dt;

        // Chunky Metal-Slug exhaust smoke puffs behind homing rockets!
        if (b.kind === 'missile' && Math.random() < dt * 28) {
          this.particles.smokePuff(
            b.x - b.vx * 0.018,
            b.y - b.vy * 0.018,
            -b.vx * 0.08 + (Math.random() - 0.5) * 18,
            -b.vy * 0.08 + (Math.random() - 0.5) * 18,
            3.6,
            0.28,
            '#57524c'
          );
        }

        if (b.kind === 'ricochet' && this.enclosure.active && (b.bounces ?? 0) > 0) {
          const enc = this.enclosure;
          if (b.x < enc.cx - enc.halfW || b.x > enc.cx + enc.halfW) {
            b.vx *= -1;
            b.bounces = (b.bounces ?? 1) - 1;
            b.hitSet.clear();
          }
          if (b.y < enc.cy - enc.halfH || b.y > enc.cy + enc.halfH) {
            b.vy *= -1;
            b.bounces = (b.bounces ?? 1) - 1;
            b.hitSet.clear();
          }
        }
      }

      // Breakable Resonance Shrines
      for (let ni = this.nodes.length - 1; ni >= 0; ni--) {
        const n = this.nodes[ni];
        if (n.kind !== 'shrine') continue;
        if (b.hitSet.has(-n.id)) continue;
        if ((n.x - b.x) ** 2 + (n.y - b.y) ** 2 <= (n.radius + b.radius) ** 2) {
          b.hitSet.add(-n.id);
          n.hp -= b.damage;
          this.particles.burst(b.x, b.y, '#e5b34c', 4, 40, 120, 2, 0.2);
          if (n.hp <= 0) {
            this.shatterShrine(n);
            this.nodes.splice(ni, 1);
          }
          if (b.kind !== 'scythe') {
            b.pierce--;
            if (b.pierce <= 0) break;
          }
        }
      }
      if (b.pierce <= 0 && b.kind !== 'scythe') {
        this.playerBullets.splice(i, 1);
        continue;
      }

      // Enemy collision (includes Void Leviathan tail segments at 65% damage; head stays 100% weakpoint)
      for (const e of enemySnap) {
        if (this.phase !== 'playing') return;
        if (e.hp <= 0 || b.hitSet.has(e.id)) continue;
        const hitScale = getEnemyCircleHitScale(e, b.x, b.y, b.radius);
        if (hitScale > 0) {
          b.hitSet.add(e.id);
          let finalDmg =
            b.damage *
            hitScale *
            (b.kind === 'scythe' || b.kind === 'prism_bolt' ? orbitalBonus : 1);

          // Phalanx directional frontal shield check! (Stillpoint & Prism Shards pierce cleanly!)
          if (e.kind === 'aegis_bot' && b.kind !== 'parry_shard' && !this.player.inStillpoint) {
            const hitAngle = Math.atan2(b.y - e.y, b.x - e.x);
            let diff = hitAngle - e.angle;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            if (Math.abs(diff) < 1.15) {
              finalDmg *= 0.28;
              this.particles.burst(b.x, b.y, '#9be8ff', 4, 50, 150, 2, 0.18);
            }
          }

          // Chill / Corrode effects on hit
          if (b.kind === 'acid_glob') {
            e.corrodeTimer = Math.max(e.corrodeTimer ?? 0, 4.0);
            const corrLv = this.player.passives.find((p) => p.id === 'corrosive_vat')?.level ?? 0;
            const basePoolDps = (b.damage / (1 + corrLv * 0.2)) * 0.85;
            const existingPool = this.hazards.find(
              (h) => h.kind === 'acid_pool' && (h.x - b.x) ** 2 + (h.y - b.y) ** 2 <= 26 * 26
            );
            if (existingPool) {
              existingPool.age = 0;
              existingPool.damagePerSec = Math.max(existingPool.damagePerSec, basePoolDps);
            } else if (this.hazards.length < 22) {
              this.hazards.push({
                id: this.nextEntityId++,
                kind: 'acid_pool',
                x: b.x,
                y: b.y,
                radius: b.blastRadius ?? 46 * this.player.areaMult,
                damagePerSec: basePoolDps,
                age: 0,
                maxAge: (b.evolved ? 4.2 : 3.0) * (1 + corrLv * 0.2),
                color: '#78d65c',
                collapsed: false,
                evolved: Boolean(b.evolved),
                pullStrength: 0,
                sourceKey: b.sourceKey ?? 'acid_sprayer'
              });
            }
          }
          if (b.kind === 'frost_bolt') {
            e.chillTimer = 3.2;
          } else if (this.player.modules.includes('cryo_shatter')) {
            this.player.shotCounter++;
            if (this.player.shotCounter >= 4) {
              this.player.shotCounter = 0;
              e.chillTimer = Math.max(e.chillTimer ?? 0, 2.6);
            }
          }

          // Heavy Ordnance Pick-10 module: knock non-boss foes back along bullet vector
          if (this.player.modules.includes('heavy_ordnance') && !e.isBoss) {
            const bSpd = Math.hypot(b.vx, b.vy) || 1;
            e.x += (b.vx / bSpd) * 18;
            e.y += (b.vy / bSpd) * 18;
          }

          // Auto-crit in Overclock Core Stillpoint when Core activated (+ Target Painter painted crit bonus)
          const paintedCrit =
            e.paintedTimer && e.paintedTimer > 0
              ? (e.paintedCritBonus ?? (e.paintedLevel ? getTargetPainterSpecs(e.paintedLevel).critBonus : 0))
              : 0;
          const isCrit =
            (this.coreId === 'overclock' && this.player.inStillpoint && this.player.coreActiveThisHold) ||
            Math.random() < this.player.critChance + paintedCrit;
          if (isCrit) {
            finalDmg *= this.player.critMult;
            // Volatile Marks Pick-10 module: crits prime enemies for 3s to explode on death
            if (this.player.modules.includes('chain_detonate')) {
              e.primedTimer = 3.0;
            }
          }

          if (phantomEvolved && b.kind === 'dagger_homing' && !e.isBoss && e.hp / e.maxHp <= 0.2) {
            finalDmg = Math.ceil(e.hp / 0.35) + 50;
          }

          const srcKey = b.sourceKey ?? this.bulletSourceKey(b.kind);
          const consumeSpentOnEarlyExit = () => {
            if (b.kind !== 'scythe' && !(b.kind === 'ricochet' && (b.bounces ?? 0) > 0)) {
              b.pierce--;
              if (b.pierce <= 0) {
                const idx = this.playerBullets.indexOf(b);
                if (idx >= 0) this.playerBullets.splice(idx, 1);
              }
            }
          };

          // Missile & Seeker Mine AoE splash!
          if ((b.kind === 'missile' || b.kind === 'seeker_mine') && b.blastRadius) {
            const splashCol = b.kind === 'seeker_mine' ? '#ff5c38' : '#ff8636';
            this.particles.explode(b.x, b.y, b.kind === 'seeker_mine' ? 1.15 : 0.85, splashCol);
            if (b.kind === 'seeker_mine') {
              this.particles.ripple(b.x, b.y, b.blastRadius * 1.1, 10, splashCol, 0.3);
              sound.playShoot('mortar');
            }
            for (const other of [...this.enemies]) {
              if (other.id !== e.id && other.hp > 0 && Math.hypot(other.x - b.x, other.y - b.y) <= b.blastRadius + other.radius) {
                this.damageEnemy(
                  other,
                  finalDmg * (b.kind === 'seeker_mine' ? 0.85 : 0.55),
                  splashCol,
                  false,
                  srcKey,
                  true
                );
                if (this.phase !== 'playing') {
                  consumeSpentOnEarlyExit();
                  return;
                }
              }
            }
            if (b.kind === 'seeker_mine' && b.evolved && this.playerBullets.length < MAX_TOTAL_PLAYER_BULLETS) {
              const blastMult = getBlastMult(this.player);
              for (let k = 0; k < 3; k++) {
                const ang = (k * Math.PI * 2) / 3 + Math.random() * 0.6;
                this.playerBullets.push({
                  id: this.nextEntityId++,
                  kind: 'missile',
                  x: b.x,
                  y: b.y,
                  vx: Math.cos(ang) * 380,
                  vy: Math.sin(ang) * 380,
                  radius: 5,
                  damage: b.damage * 0.35,
                  pierce: 1,
                  age: 0,
                  maxAge: 1.3,
                  color: '#f6c453',
                  homing: 9,
                  hitSet: new Set([e.id]),
                  blastRadius: 34 * this.player.areaMult * blastMult,
                  sourceKey: 'shatter_mine'
                });
              }
            }
          }

          this.damageEnemy(
            e,
            finalDmg,
            isCrit ? '#e5b34c' : b.color,
            isCrit,
            srcKey,
            true
          );
          if (this.phase !== 'playing') {
            consumeSpentOnEarlyExit();
            return;
          }
          this.particles.burst(b.x, b.y, b.color, 3, 40, 120, 2, 0.2);

          if (b.kind === 'ricochet' && (b.bounces ?? 0) > 0) {
            b.bounces!--;
            b.hitSet.clear();
            b.hitSet.add(e.id);
            const next = findNearestEnemy(b.x, b.y, this.enemies, 320, false, e.id);
            const spd = Math.hypot(b.vx, b.vy) || 540;
            const ang = next ? Math.atan2(next.y - b.y, next.x - b.x) : Math.random() * Math.PI * 2;
            b.vx = Math.cos(ang) * spd;
            b.vy = Math.sin(ang) * spd;

            if ((this.player.inStillpoint || b.evolved) && this.playerBullets.length < MAX_TOTAL_PLAYER_BULLETS) {
              this.playerBullets.push({
                id: this.nextEntityId++,
                kind: 'ricochet',
                x: b.x,
                y: b.y,
                vx: Math.cos(ang + 0.45) * spd,
                vy: Math.sin(ang + 0.45) * spd,
                radius: 4.5,
                damage: b.damage * 0.72,
                pierce: 1,
                bounces: Math.max(0, (b.bounces ?? 1) - 1),
                age: 0,
                maxAge: 1.1,
                color: b.color,
                homing: 0,
                hitSet: new Set([e.id]),
                evolved: b.evolved,
                sourceKey: b.sourceKey
              });
            }
            break;
          }

          // Bank-Shot Rig Pick-10 module: direct shots ricochet a 65% damage bolt to a nearby foe on first hit (works with pierce!)
          if (
            this.player.modules.includes('ricochet_rig') &&
            !b.banked &&
            this.playerBullets.length < MAX_TOTAL_PLAYER_BULLETS &&
            b.kind !== 'scythe' &&
            b.kind !== 'ricochet' &&
            b.kind !== 'missile' &&
            b.kind !== 'seeker_mine' &&
            b.kind !== 'dagger_planted'
          ) {
            const next = findNearestEnemy(b.x, b.y, this.enemies, 280, false, e.id);
            if (next) {
              b.banked = true;
              const spd = Math.hypot(b.vx, b.vy) || 480;
              const ang = Math.atan2(next.y - b.y, next.x - b.x);
              this.playerBullets.push({
                id: this.nextEntityId++,
                kind: b.kind,
                x: b.x,
                y: b.y,
                vx: Math.cos(ang) * spd,
                vy: Math.sin(ang) * spd,
                radius: Math.max(4, b.radius * 0.9),
                damage: b.damage * 0.65,
                pierce: 1,
                age: 0,
                maxAge: 0.75,
                color: b.color,
                homing: Math.max(b.homing, 3),
                targetId: next.id,
                hitSet: new Set([e.id]),
                banked: true,
                sourceKey: srcKey
              });
            }
          }

          if (b.kind !== 'scythe') {
            b.pierce--;
            if (b.pierce <= 0) {
              this.playerBullets.splice(i, 1);
              break;
            }
          }
        }
      }
    }
  }

  private shatterShrine(shrine: WorldNode): void {
    sound.playBossDefeat();
    bridge.haptic('success');
    this.particles.explode(shrine.x, shrine.y, 1.3, '#f0b842');
    this.particles.ripple(shrine.x, shrine.y, 200, 14, '#e5b34c', 0.45);
    this.spawnXp(shrine.x - 10, shrine.y - 6, 30);
    this.spawnXp(shrine.x + 10, shrine.y + 6, 30);
    this.pickups.push(
      { id: this.nextEntityId++, kind: 'shard', x: shrine.x + 18, y: shrine.y - 10, vx: 0, vy: 0, value: Math.round(24 * this.player.shardMult), age: 0, magnetized: false },
      { id: this.nextEntityId++, kind: 'magnet', x: shrine.x - 18, y: shrine.y + 8, vx: 0, vy: 0, value: 1, age: 0, magnetized: false }
    );
  }

  private updateEnemyBulletsAndGrazing(dtWorld: number): void {
    const p = this.player;
    const hurtR = p.inStillpoint ? 4.5 : 8.0;
    const grazeR = p.grazeRadius;
    const hasDeflectAura = p.inStillpoint && p.relics.includes('ricochet_aura');
    const jammerSpecs = getCombinedEcmSpecs(p);
    const jammerR = jammerSpecs ? jammerSpecs.radius * (p.inStillpoint ? 1.22 : 1) : 0;
    const jammerR2 = jammerR * jammerR;
    const aegisInsts = getEquipmentInstances(p, 'aegis_projector');
    const aegisHalfArcs = aegisInsts.map(
      (inst) => getAegisSpecs(inst.level).halfArcRad + (p.inStillpoint ? 0.22 : 0)
    );

    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      if (this.phase !== 'playing') break;
      if (i >= this.enemyBullets.length) i = this.enemyBullets.length - 1;
      if (i < 0) break;
      const b = this.enemyBullets[i];
      if (!b) continue;

      const preDx = b.x - p.x;
      const preDy = b.y - p.y;
      const preD2 = preDx * preDx + preDy * preDy;
      let speedScale = 1;
      if (hasDeflectAura && preD2 <= 96 * 96) speedScale *= 0.5;
      if (jammerSpecs && preD2 <= jammerR2) speedScale *= 1 - jammerSpecs.bulletSlow;

      // Sector mechanics: Ash Flats Dust Squall wind curve + Monolith Gravity Wells & Chrono Pockets!
      const env = this.sectorEnv;
      if (this.sectorId === 'drift' && env.windStrength > 0.02) {
        const wPush = 48 * env.windStrength * dtWorld;
        b.vx += env.windDirX * wPush;
        b.vy += env.windDirY * wPush;
      } else if (this.sectorId === 'singularity' && env.anomalies.length > 0) {
        for (const a of env.anomalies) {
          const adx = a.x - b.x;
          const ady = a.y - b.y;
          const ad2 = adx * adx + ady * ady;
          if (a.kind === 'chrono_pocket') {
            if (ad2 <= a.radius * a.radius) {
              speedScale *= 0.42;
            }
          } else {
            const gravR = a.radius * 1.45;
            if (ad2 > 144 && ad2 <= gravR * gravR) {
              const ad = Math.sqrt(ad2);
              const falloff = 1 - ad / gravR;
              const spd = Math.hypot(b.vx, b.vy) || 1;
              // Gently bend trajectory with inward + orbital swirl while preserving bullet speed
              const bend = 165 * falloff * dtWorld;
              const nx = adx / ad;
              const ny = ady / ad;
              const nvx = b.vx + (nx * 0.52 - ny * 0.85) * bend;
              const nvy = b.vy + (ny * 0.52 + nx * 0.85) * bend;
              const nSpd = Math.hypot(nvx, nvy) || 1;
              b.vx = (nvx / nSpd) * spd;
              b.vy = (nvy / nSpd) * spd;
            }
          }
        }
      }

      const bulletDt = dtWorld * Math.max(0.32, speedScale);
      b.age += dtWorld;
      b.x += b.vx * bulletDt;
      b.y += b.vy * bulletDt;

      if (b.age >= b.maxAge) {
        this.enemyBullets.splice(i, 1);
        continue;
      }

      // Sunken Metro: Destructible Concrete Pillars absorb enemy bullets (and crumble after 14 hits)!
      let envBlocked = false;
      if (env.pillars.length > 0) {
        for (let pi = env.pillars.length - 1; pi >= 0; pi--) {
          const pil = env.pillars[pi];
          const rSum = pil.radius + b.radius;
          if ((b.x - pil.x) ** 2 + (b.y - pil.y) ** 2 <= rSum * rSum) {
            pil.hp--;
            pil.hitFlash = 1;
            this.particles.burst(b.x, b.y, '#c4c8be', 3, 25, 95, 1.8, 0.2);
            if (pil.hp <= 0) {
              this.particles.explode(pil.x, pil.y, 0.95, '#b6baa8');
              this.particles.burst(pil.x, pil.y, '#888c82', 14, 45, 165, 3.0, 0.44);
              this.particles.ripple(pil.x, pil.y, 58, 7, '#a8b59e', 0.28);
              sound.playShoot('mortar');
              env.pillars.splice(pi, 1);
            }
            this.enemyBullets.splice(i, 1);
            envBlocked = true;
            break;
          }
        }
      }
      if (envBlocked) continue;

      // Slag Foundry: Erupting Smelter Grates vaporize enemy bullets crossing the flame!
      if (env.grates.length > 0) {
        for (const g of env.grates) {
          if (g.phase === 'erupting' && (b.x - g.x) ** 2 + (b.y - g.y) ** 2 <= g.radius * g.radius) {
            this.particles.burst(b.x, b.y, '#ffbe55', 3, 25, 85, 1.7, 0.18);
            this.enemyBullets.splice(i, 1);
            envBlocked = true;
            break;
          }
        }
      }
      if (envBlocked) continue;

      // Blink decoys soak enemy bullets!
      let soaked = false;
      for (const d of this.decoys) {
        if ((b.x - d.x) ** 2 + (b.y - d.y) ** 2 <= 32 * 32) {
          this.enemyBullets.splice(i, 1);
          soaked = true;
          break;
        }
      }
      if (soaked) continue;

      // Holo-Decoys draw enemy fire & soak bullets up to capacity!
      for (const hd of this.holoDecoys) {
        if (hd.soakLeft > 0 && (b.x - hd.x) ** 2 + (b.y - hd.y) ** 2 <= 30 * 30) {
          hd.soakLeft--;
          hd.hitFlash = 1;
          this.particles.burst(b.x, b.y, '#a985f5', 4, 35, 110, 1.9, 0.2);
          this.enemyBullets.splice(i, 1);
          soaked = true;
          break;
        }
      }
      if (soaked) continue;

      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 760 * 760) {
        this.enemyBullets.splice(i, 1);
        continue;
      }

      // Aegis Buckler directional shield arc(s) absorb bullets ahead (and behind if twin-mounted!)
      if (aegisInsts.length > 0 && d2 >= 14 * 14 && d2 <= 42 * 42) {
        const bAng = Math.atan2(dy, dx);
        let blockedByAegis = false;
        for (let ai = 0; ai < aegisInsts.length; ai++) {
          const m = p.equipState.aegisMounts[ai];
          if (m.charges <= 0) continue;
          const diff = Math.abs(this.normalizeAngleDiff(bAng - m.angle));
          if (diff <= aegisHalfArcs[ai]) {
            m.charges--;
            m.hitFlash = 1;
            this.enemyBullets.splice(i, 1);
            this.particles.burst(b.x, b.y, '#62c4ff', 6, 45, 140, 2.2, 0.24);
            this.particles.ripple(b.x, b.y, 24, 5, '#b8e8ff', 0.18);
            if (p.inStillpoint) {
              p.kineticCharge = Math.min(p.maxKineticCharge, p.kineticCharge + 3);
            }
            sound.playShieldBlock();
            bridge.haptic('light');
            blockedByAegis = true;
            break;
          }
        }
        if (blockedByAegis) continue;
      }

      const hitDist = hurtR + b.radius * 0.72;
      if (d2 <= hitDist * hitDist) {
        if (p.invulnTimer > 0 || p.hitInvulnTimer > 0) continue;
        this.enemyBullets.splice(i, 1);
        this.damagePlayer(b.damage, 'bullet');
        if (this.phase !== 'playing') return;
        i = Math.min(i, this.enemyBullets.length);
        continue;
      }

      if (!b.grazed && d2 <= (grazeR + b.radius) ** 2) {
        b.grazed = true;
        this.registerGraze(b.x, b.y);
      }
    }
  }

  private registerGraze(bx: number, by: number): void {
    const p = this.player;
    const auraItem = getEquippedAuraItem(this.save);
    if (auraItem.striker) auraItem.statCount++;
    const aura = getEffectVisualParams(auraItem);
    const pactGrazeMult = p.pacts.includes('bullet_magnet') ? 1.75 : 1.0;

    this.stats.grazes++;
    this.addMomentum(6);
    p.grazeCombo++;
    p.grazeComboTimer = 2.4;
    if (p.grazeCombo > this.stats.bestGrazeCombo) {
      this.stats.bestGrazeCombo = p.grazeCombo;
    }
    this.stats.score += (14 + Math.min(44, p.grazeCombo * 3)) * p.surgeTier;

    const deflectBonus = p.inStillpoint && p.relics.includes('ricochet_aura') ? 1.6 : 1.0;
    const siphonGrazeBonus = p.modules.includes('surge_capacitor') ? 1.4 : 1.0;
    const levelScale = this.getLevelScale();
    const blastMult = getBlastMult(p);
    p.kineticCharge = Math.min(
      p.maxKineticCharge,
      p.kineticCharge + 8.8 * p.chargeRateMult * pactGrazeMult * deflectBonus * siphonGrazeBonus
    );

    // Aegis vessel: every 8 consecutive grazes restores Shield!
    if (this.vesselId === 'aegis' && p.grazeCombo % 8 === 0 && !p.modules.includes('blood_pact')) {
      p.shield = Math.min(p.maxShield, p.shield + 6);
    }

    // Arc Graze Pick-10 module: every 3 grazes fires a scaling homing lightning lance & pulls nearby XP!
    if (p.modules.includes('graze_spark')) {
      p.grazeSparkCounter++;
      if (p.grazeSparkCounter >= 3) {
        p.grazeSparkCounter = 0;
        for (const pk of this.pickups) {
          if (pk.kind.startsWith('xp') && (pk.x - p.x) ** 2 + (pk.y - p.y) ** 2 <= 240 * 240) {
            pk.magnetized = true;
          }
        }
        const tgt = findNearestEnemy(p.x, p.y, this.enemies, 540, true);
        const ang = tgt ? Math.atan2(tgt.y - p.y, tgt.x - p.x) : p.facingAngle;
        if (this.playerBullets.length < MAX_TOTAL_PLAYER_BULLETS) {
          this.playerBullets.push({
            id: this.nextEntityId++,
            kind: 'parry_shard',
            x: p.x,
            y: p.y,
            vx: Math.cos(ang) * 560,
            vy: Math.sin(ang) * 560,
            radius: 5.5,
            damage: 42 * levelScale * p.damageMult,
            pierce: 2,
            age: 0,
            maxAge: 1.5,
            color: '#6fa8ff',
            homing: 10,
            targetId: tgt?.id,
            hitSet: new Set()
          });
        }
      }
    }

    // Valkyrie ship passive: every 5 grazes launches 2 scaling homing micro-missiles!
    if (this.vesselId === 'valkyrie') {
      p.valkyrieGrazeCounter++;
      if (p.valkyrieGrazeCounter >= 5) {
        p.valkyrieGrazeCounter = 0;
        const tgt = findNearestEnemy(p.x, p.y, this.enemies, 560, true);
        for (const side of [-1, 1]) {
          if (this.playerBullets.length >= MAX_TOTAL_PLAYER_BULLETS) break;
          const ang = p.facingAngle + side * 0.9;
          this.playerBullets.push({
            id: this.nextEntityId++,
            kind: 'missile',
            x: p.x,
            y: p.y,
            vx: Math.cos(ang) * 440,
            vy: Math.sin(ang) * 440,
            radius: 5.5,
            damage: 32 * levelScale * p.damageMult,
            pierce: 1,
            age: 0,
            maxAge: 2.0,
            color: '#ff9f43',
            homing: 10,
            targetId: tgt?.id,
            hitSet: new Set(),
            blastRadius: 34 * p.areaMult * blastMult,
            sourceKey: 'core'
          });
        }
      }
    }

    // Graze Conduit passive: grazing restores HP
    const grazeLv = p.passives.find((x) => x.id === 'graze_conduit')?.level ?? 0;
    if (grazeLv > 0) {
      p.grazeHealCounter++;
      if (p.grazeHealCounter >= 12) {
        p.grazeHealCounter = 0;
        const healed = this.healPlayer(4 + grazeLv * 1.5);
        if (healed > 0) {
          this.particles.callout(p.x, p.y - 30, `+${healed} HP`, '#8ee06c', 0.9, 0.6);
        }
      }
    }

    // Graze Surge relic: every 8 grazes refunds +25% Focus & emits scaling shock blast!
    if (p.relics.includes('chain_parry')) {
      p.grazeBurstCounter++;
      if (p.grazeBurstCounter >= 8) {
        p.grazeBurstCounter = 0;
        p.kineticCharge = Math.min(p.maxKineticCharge, p.kineticCharge + p.maxKineticCharge * 0.25);
        const blastR = 148 * p.areaMult * blastMult;
        this.particles.ripple(p.x, p.y, blastR * 1.25, 14, aura.primary, 0.36);
        this.particles.callout(p.x, p.y - 38, 'GRAZE SURGE', aura.primary, 1.05, 0.75);
        sound.playCoreBurst(3, false);
        for (const e of [...this.enemies]) {
          if (e.hp <= 0) continue;
          const dx = e.x - p.x;
          const dy = e.y - p.y;
          const dist = Math.hypot(dx, dy) || 1;
          if (dist <= blastR + e.radius) {
            this.damageEnemy(e, 60 * levelScale * p.damageMult * p.corePowerMult * blastMult, aura.primary, true);
            if (this.phase !== 'playing') return;
            if (!e.isBoss && e.hp > 0) {
              e.x += (dx / dist) * 44;
              e.y += (dy / dist) * 44;
            }
          }
        }
      }
    }

    // Scrap Harvest relic: every 10 grazes drops magnetized bonus Shards and grants +8% fire rate!
    if (p.relics.includes('bullet_alchemy')) {
      this.scrapHarvestCounter++;
      if (this.scrapHarvestCounter >= 10) {
        this.scrapHarvestCounter = 0;
        p.scrapHasteTimer = 3.0;
        this.pickups.push({
          id: this.nextEntityId++,
          kind: 'shard',
          x: bx,
          y: by,
          vx: 0,
          vy: 0,
          value: Math.round(8 * p.shardMult),
          age: 0,
          magnetized: true
        });
      }
    }

    this.particles.arc(p.x, p.y, bx, by, aura.primary, 1.4, 0.12);
    this.particles.burst((p.x + bx) * 0.5, (p.y + by) * 0.5, aura.primary, 3, 30, 100, 1.8, 0.22);
    sound.playGraze(p.grazeCombo);
    bridge.haptic('light');

    const daggers = p.weapons.find((w) => w.id === 'phase_daggers' && w.evolved);
    if (daggers && this.playerBullets.length < MAX_TOTAL_PLAYER_BULLETS) {
      let planted = 0;
      for (const pb of this.playerBullets) {
        if (pb.kind === 'dagger_planted') planted++;
      }
      if (planted < 26) {
        spawnPlantedDagger(this.makeWeaponCtx(false, false), daggers, p.x, p.y);
      }
    }
  }

  private updateEnemyContactCollisions(): void {
    const p = this.player;
    if (p.invulnTimer > 0 || p.contactInvulnTimer > 0) return;
    const hurtR = p.inStillpoint ? 5 : 9.5;
    for (const e of this.enemies) {
      if (e.hp <= 0 || e.kind === 'hauler') continue;
      if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 <= (hurtR + e.radius * 0.8) ** 2) {
        this.damagePlayer(e.isBoss ? 22 : e.isElite ? 17 : 14, 'contact');
        break;
      }
      if (e.segments && e.segments.length > 0) {
        const segR2 = (hurtR + 13) ** 2;
        let hitSeg = false;
        for (const seg of e.segments) {
          if ((seg.x - p.x) ** 2 + (seg.y - p.y) ** 2 <= segR2) {
            this.damagePlayer(18, 'contact');
            hitSeg = true;
            break;
          }
        }
        if (hitSeg) break;
      }
    }
  }

  private updatePickups(dtWorld: number, dtReal: number): void {
    const p = this.player;
    const pullR = p.magnetRadius * (p.inStillpoint ? 1.55 : 1.0);
    const pullR2 = pullR * pullR;

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      if (this.phase !== 'playing') break;
      if (i >= this.pickups.length) i = this.pickups.length - 1;
      if (i < 0) break;
      const pk = this.pickups[i];
      if (!pk) continue;

      pk.age += dtWorld;
      const maxPickupAge = pk.kind === 'drop_pod' ? 75 : 34;
      if (pk.age > maxPickupAge) {
        this.pickups.splice(i, 1);
        continue;
      }

      const dx = p.x - pk.x;
      const dy = p.y - pk.y;
      const d2 = dx * dx + dy * dy;

      if (d2 <= pullR2 && pk.kind !== 'chest' && pk.kind !== 'drop_pod') pk.magnetized = true;

      if (pk.magnetized) {
        const d = Math.sqrt(d2) || 1;
        const spd =
          (400 + (p.inStillpoint ? 90 : 0)) * (p.modules.includes('salvage_magnet') ? 1.35 : 1.0);
        const dtMove = p.inStillpoint ? dtReal * 0.75 : dtReal;
        pk.x += (dx / d) * spd * dtMove;
        pk.y += (dy / d) * spd * dtMove;
      }

      const collectR = pk.kind === 'drop_pod' ? 28 : 24;
      if (d2 <= collectR * collectR) {
        this.pickups.splice(i, 1);
        this.collectPickup(pk);
      }
    }
  }

  private collectPickup(pk: Pickup): void {
    const p = this.player;
    if (pk.kind === 'drop_pod') {
      this.particles.ripple(pk.x, pk.y, 140, 12, '#52d6e8', 0.42);
      this.openUpgradeDraft('pod');
      return;
    }
    if (pk.kind === 'chest') {
      this.openUpgradeDraft('chest');
      return;
    }
    if (pk.kind === 'heal') {
      const healed = this.healPlayer(p.maxHp * 0.25);
      this.particles.callout(p.x, p.y - 24, healed > 0 ? `+${healed} HP` : '+HP', '#8ee06c', 0.95, 0.7);
      sound.playLevelUp();
      bridge.haptic('light');
      return;
    }
    if (pk.kind === 'blood_cell') {
      const healed = this.healPlayer(10);
      p.bloodSpeedTimer = 3.0;
      this.particles.callout(p.x, p.y - 24, healed > 0 ? `+${healed} HP` : '+SPD', '#e03e4a', 0.95, 0.7);
      sound.playXp();
      bridge.haptic('light');
      return;
    }
    if (pk.kind === 'shard') {
      this.stats.shardsEarned += pk.value;
      this.particles.callout(p.x, p.y - 24, `+${pk.value}`, '#f472b6', 0.95, 0.7);
      sound.playXp();
      return;
    }
    if (pk.kind === 'magnet') {
      for (const other of this.pickups) {
        if (other.kind.startsWith('xp')) other.magnetized = true;
      }
      this.particles.ripple(p.x, p.y, 260, 10, '#45e8d8', 0.45);
      sound.playLevelUp();
      return;
    }

    // Bank XP & score BEFORE relic zaps so killing a boss with a pickup zap never drops a merged XP gem!
    const surgeXpMult = p.surgeTimer > 0 ? 1.2 : 1;
    p.xp += pk.value * p.xpMult * surgeXpMult;
    this.stats.score += pk.value * p.surgeTier;
    sound.playXp();

    // Static Harvest relic: XP crystals zap up to 2 nearby enemies with scaling arcs!
    if (p.relics.includes('magnetic_storm')) {
      const arcDmg = 28 * this.getLevelScale() * p.damageMult;
      const targets = [...this.enemies]
        .filter((e) => e.hp > 0 && (e.x - p.x) ** 2 + (e.y - p.y) ** 2 <= 240 * 240)
        .sort((a, b) => (a.x - p.x) ** 2 + (a.y - p.y) ** 2 - ((b.x - p.x) ** 2 + (b.y - p.y) ** 2))
        .slice(0, 2);
      for (const target of targets) {
        this.particles.arc(p.x, p.y, target.x, target.y, '#6fa8ff', 1.8, 0.14);
        this.damageEnemy(target, arcDmg, '#6fa8ff');
        if (this.phase !== 'playing') return;
      }
    }

    // Unstable Gems relic: every 12 XP gems collected triggers a scaling radial blast wave!
    if (p.relics.includes('volatile_xp')) {
      p.xpNovaCounter++;
      if (p.xpNovaCounter >= 12) {
        p.xpNovaCounter = 0;
        const blastMult = getBlastMult(p);
        const r = 152 * p.areaMult * blastMult;
        const blastDmg = 75 * this.getLevelScale() * p.damageMult * blastMult;
        this.particles.ripple(p.x, p.y, r * 1.15, 13, '#e2a93b', 0.36);
        sound.playCoreBurst(3, false);
        for (const e of [...this.enemies]) {
          if (e.hp > 0 && Math.hypot(e.x - p.x, e.y - p.y) <= r + e.radius) {
            this.damageEnemy(e, blastDmg, '#e2a93b', true);
            if (this.phase !== 'playing') return;
          }
        }
      }
    }

    if (p.xp >= p.xpToNext) {
      p.xp -= p.xpToNext;
      p.level++;
      p.xpToNext = this.nextLevelXp(p.level);
      if (p.modules.includes('field_patch')) {
        const healed = this.healPlayer(6);
        if (!p.modules.includes('blood_pact')) {
          p.shield = Math.min(p.maxShield, p.shield + 8);
        }
        if (healed > 0) {
          this.particles.callout(p.x, p.y - 30, `+${healed} HP`, '#8ee06c', 0.9, 0.65);
        }
      }
      this.openUpgradeDraft('level');
    }
  }

  private openUpgradeDraft(kind: DraftKind): void {
    this.pendingDraftKind = kind;
    this.phase = 'levelup';
    this.input.setEnabled(false);
    this.captureStillpointInterrupt();
    sound.playLevelUp();
    bridge.haptic('medium');
    const choiceCount = this.player.modules.includes('risk_strict') ? 2 : 3;
    this.currentChoices =
      kind === 'pod'
        ? generateDropPodChoices(this.player, choiceCount)
        : generateUpgradeChoices(this.player, choiceCount, kind === 'chest', this.vesselId);
    this.callbacks.onPhaseChange('levelup', this.currentChoices);
    this.emitHud();
  }

  private bulletSourceKey(kind: PlayerBulletKind): WeaponId | 'core' {
    switch (kind) {
      case 'pulse':
        return 'pulse_lance';
      case 'prism_bolt':
        return 'prism_drones';
      case 'dagger_planted':
      case 'dagger_homing':
        return 'phase_daggers';
      case 'mortar_shell':
        return 'void_mortars';
      case 'scythe':
        return 'chrono_scythe';
      case 'ricochet':
        return 'ricochet_shard';
      case 'frost_bolt':
        return 'frost_nova';
      case 'missile':
        return 'swarm_missiles';
      case 'acid_glob':
        return 'acid_sprayer';
      case 'seeker_mine':
        return 'shatter_mine';
      default:
        return 'core';
    }
  }

  private damageEnemy = (
    enemy: Enemy,
    rawDmg: number,
    color: string,
    isCrit = false,
    sourceKey: WeaponId | 'core' | 'env' = 'core',
    alreadyCrit = false,
    isDot = false
  ): void => {
    if (enemy.hp <= 0) return;
    const prevHp = enemy.hp;
    const p = this.player;
    const bossScale = enemy.isBoss || enemy.isElite ? p.bossDmgMult : 1;

    // Additive conditional damage bucket (prevents runaway exponential stacking while keeping synergies strong)
    let rangeDelta = 0;
    if (p.modules.includes('point_blank')) {
      const dist = Math.hypot(enemy.x - p.x, enemy.y - p.y);
      if (dist <= 150) rangeDelta = 0.35;
      else if (dist >= 240) rangeDelta = -0.2;
    }
    const redlineDelta = p.relics.includes('berserk_heart')
      ? Math.max(0, 1 - p.hp / Math.max(1, p.maxHp)) * 0.5
      : 0;
    const gildedDelta = p.relics.includes('golden_greed')
      ? Math.min(0.55, Math.floor(this.stats.shardsEarned / 12) * 0.01)
      : 0;
    const paintedActive = Boolean(enemy.paintedTimer && enemy.paintedTimer > 0);
    const paintedDmgBonus = paintedActive
      ? (enemy.paintedDmgBonus ?? (enemy.paintedLevel ? getTargetPainterSpecs(enemy.paintedLevel).dmgBonus : 0))
      : 0;
    const paintedCritBonus = paintedActive
      ? (enemy.paintedCritBonus ?? (enemy.paintedLevel ? getTargetPainterSpecs(enemy.paintedLevel).critBonus : 0))
      : 0;
    const condScale = Math.max(
      0.65,
      1 +
        (enemy.corrodeTimer && enemy.corrodeTimer > 0 ? 0.25 : 0) +
        (enemy.burnTimer && enemy.burnTimer > 0 ? 0.15 : 0) +
        (enemy.chillTimer && enemy.chillTimer > 0 ? p.slowDmgMult - 1 : 0) +
        (enemy.catalystMark && enemy.catalystMark > 0 ? 0.25 : 0) +
        paintedDmgBonus +
        rangeDelta +
        redlineDelta +
        gildedDelta
    );

    // Additive Stillpoint damage bucket (Snap Capacitor gated by snapFocusReady + 1.6s exit CD)
    const snapDelta =
      p.inStillpoint && p.modules.includes('snap_focus')
        ? p.snapFocusReady && p.stillpointTimeHeld <= 0.8
          ? 0.38
          : p.stillpointTimeHeld > 0.8
            ? -0.2
            : 0
        : 0;
    const stillpointScale = p.inStillpoint
      ? Math.max(
          0.6,
          1 +
            (p.relics.includes('time_bank') ? 0.32 : 0) +
            (p.pacts.includes('glass_cannon') ? 0.4 : 0) +
            snapDelta
        ) * (enemy.isBoss ? 0.8 : 1)
      : 1;

    // Unified crit resolution for all non-bullet weapons AND Core bursts (DoTs smooth-scale crit in updateHazards)
    let didCrit = alreadyCrit ? isCrit : false;
    let critScale = 1;
    const isWeaponSource = sourceKey !== 'core' && sourceKey !== 'env';
    if (!alreadyCrit && !isDot) {
      const effCrit = Math.min(1, p.critChance + paintedCritBonus);
      const rolledCrit =
        (isWeaponSource && this.coreId === 'overclock' && p.inStillpoint && p.coreActiveThisHold) ||
        Math.random() < effCrit;
      if (rolledCrit) {
        didCrit = true;
        critScale = p.critMult;
        if (p.modules.includes('chain_detonate')) {
          enemy.primedTimer = 3.0;
        }
      }
    }

    // Cold-Start Chamber (1pt Loadout module): first non-DoT weapon hit after leaving slow-mo is a +45% guaranteed crit
    let coldStartHit = false;
    let coldStartMult = 1;
    if (p.coldStartReady && !isDot && isWeaponSource) {
      p.coldStartReady = false;
      coldStartHit = true;
      coldStartMult = 1.45 * (didCrit ? 1 : p.critMult);
      didCrit = true;
      if (p.modules.includes('chain_detonate')) {
        enemy.primedTimer = 3.0;
      }
    }

    const dmg =
      rawDmg *
      bossScale *
      condScale *
      stillpointScale *
      critScale *
      coldStartMult;
    enemy.hp -= dmg;
    enemy.hitFlash = 1;
    const dealt = Math.max(0, Math.min(prevHp, dmg));
    this.stats.weaponDamage[sourceKey] = (this.stats.weaponDamage[sourceKey] ?? 0) + dealt;

    // Reaper vessel boss/elite sustain: hitting bosses or elites in slow-mo refunds +2.5 focus (0.4s CD)
    if (
      this.vesselId === 'reaper' &&
      p.inStillpoint &&
      (enemy.isBoss || enemy.isElite) &&
      p.reaperBossFocusCooldown <= 0
    ) {
      p.reaperBossFocusCooldown = 0.4;
      p.kineticCharge = Math.min(p.maxKineticCharge, p.kineticCharge + 2.5);
    }

    // Siphon Chassis boss sustain: every 25 non-DoT hits on a boss drops a healing blood cell!
    if (enemy.isBoss && !isDot && p.modules.includes('blood_pact')) {
      p.bloodBossHitCounter++;
      if (p.bloodBossHitCounter >= 25) {
        p.bloodBossHitCounter = 0;
        this.pickups.push({
          id: this.nextEntityId++,
          kind: 'blood_cell',
          x: enemy.x + (Math.random() - 0.5) * 28,
          y: enemy.y + (Math.random() - 0.5) * 28,
          vx: 0,
          vy: 0,
          value: 10,
          age: 0,
          magnetized: true
        });
      }
    }

    // Prism Split relic: crits from ANY weapon (bullets, beams, orbitals, lightning, novas) split 2 homing shards!
    if (
      didCrit &&
      !isDot &&
      !this.inPrismSplit &&
      isWeaponSource &&
      p.relics.includes('glass_prism') &&
      this.playerBullets.length < MAX_TOTAL_PLAYER_BULLETS
    ) {
      this.inPrismSplit = true;
      for (let s = 0; s < 2; s++) {
        const target = findNearestEnemy(enemy.x, enemy.y, this.enemies, 480, true, enemy.id);
        const ang = target
          ? Math.atan2(target.y - enemy.y, target.x - enemy.x) + (s === 0 ? -0.25 : 0.25)
          : Math.random() * Math.PI * 2;
        this.playerBullets.push({
          id: this.nextEntityId++,
          kind: 'parry_shard',
          x: enemy.x,
          y: enemy.y,
          vx: Math.cos(ang) * 520,
          vy: Math.sin(ang) * 520,
          radius: 5,
          damage: dmg * 0.28,
          pierce: 1,
          age: 0,
          maxAge: 1.4,
          color: '#72d2ff',
          homing: 8.5,
          targetId: target?.id,
          hitSet: new Set([enemy.id]),
          sourceKey: 'core'
        });
      }
      this.inPrismSplit = false;
    }

    // Executioner relic: crits on targets below 35% HP chain lightning (works on killing crits & all weapons)
    if (
      didCrit &&
      !isDot &&
      !this.inExecChain &&
      p.relics.includes('executioner') &&
      prevHp / Math.max(1, enemy.maxHp) < 0.35
    ) {
      const chain = findNearestEnemy(enemy.x, enemy.y, this.enemies, 165, false, enemy.id);
      if (chain) {
        this.inExecChain = true;
        this.particles.arc(enemy.x, enemy.y, chain.x, chain.y, '#e5b34c', 2.4, 0.16);
        this.damageEnemy(chain, dmg * 0.7, '#e5b34c', false, 'core', true);
        this.inExecChain = false;
      }
    }

    // Treasure Hauler spills Shards on a real-time cooldown so DoTs/120Hz cannot farm it
    if (enemy.kind === 'hauler' && !(enemy.shardSpillCooldown && enemy.shardSpillCooldown > 0)) {
      enemy.shardSpillCooldown = 0.28;
      this.pickups.push({
        id: this.nextEntityId++,
        kind: 'shard',
        x: enemy.x + (Math.random() - 0.5) * 20,
        y: enemy.y + (Math.random() - 0.5) * 20,
        vx: 0,
        vy: 0,
        value: Math.round(4 * this.player.shardMult),
        age: 0,
        magnetized: false
      });
    }

    if (enemy.hp <= 0) {
      this.handleEnemyKilled(enemy);
    } else if (coldStartHit) {
      this.particles.callout(enemy.x, enemy.y - enemy.radius - 8, `${Math.round(dmg)}!`, '#f6c453', 1.0, 0.5);
    } else if ((didCrit || isCrit) && Math.random() < 0.25) {
      this.particles.callout(enemy.x, enemy.y - enemy.radius - 6, `${Math.round(dmg)}`, didCrit ? '#e5b34c' : color, 0.85, 0.42);
    }
  };

  private handleEnemyKilled(enemy: Enemy): void {
    this.stats.kills++;
    const eqCoating = getEquippedCoating(this.save);
    if (eqCoating.striker) eqCoating.kills++;
    const eqTrail = getEquippedTrailItem(this.save);
    if (eqTrail.striker) eqTrail.statCount++;

    const levelScale = this.getLevelScale();
    const blastMult = getBlastMult(this.player);

    // Reaper ship passive: kills during Stillpoint refund +4.5 focus!
    if (this.vesselId === 'reaper' && this.player.inStillpoint) {
      this.player.kineticCharge = Math.min(this.player.maxKineticCharge, this.player.kineticCharge + 4.5);
    }

    // Time Thief relic: killing elites or bosses refills Focus and restores 15% HP!
    if ((enemy.isElite || enemy.isBoss) && this.player.relics.includes('chrono_leech')) {
      this.player.kineticCharge = this.player.maxKineticCharge;
      this.healPlayer(this.player.maxHp * 0.15);
      this.particles.callout(this.player.x, this.player.y - 36, 'TIME THIEF', '#4cb5ab', 1.0, 0.7);
    }

    this.addMomentum(enemy.isElite ? 12 : 3.2);
    this.stats.score += enemy.scoreValue * this.player.surgeTier;

    // Evolved Caustic Jet (Blight Torrent): corroded kills burst into acid melt clouds!
    if (
      enemy.corrodeTimer &&
      enemy.corrodeTimer > 0 &&
      this.player.weapons.some((w) => w.id === 'acid_sprayer' && w.evolved) &&
      this.hazards.length < 22
    ) {
      const corrLv = this.player.passives.find((p) => p.id === 'corrosive_vat')?.level ?? 0;
      this.hazards.push({
        id: this.nextEntityId++,
        kind: 'acid_pool',
        x: enemy.x,
        y: enemy.y,
        radius: 62 * this.player.areaMult,
        damagePerSec: 36 * this.player.damageMult,
        age: 0,
        maxAge: 3.4 * (1 + corrLv * 0.2),
        color: '#78d65c',
        collapsed: false,
        evolved: true,
        pullStrength: 0,
        sourceKey: 'acid_sprayer'
      });
    }

    // Evolved Arc Tether (Tesla Lattice): slain enemies discharge chain arcs to nearby foes!
    if (this.player.weapons.some((w) => w.id === 'arc_tether' && w.evolved)) {
      const chain = findNearestEnemy(enemy.x, enemy.y, this.enemies, 165, false, enemy.id);
      if (chain) {
        this.particles.arc(enemy.x, enemy.y, chain.x, chain.y, '#9cf6ff', 2.4, 0.16);
        this.damageEnemy(chain, 46 * this.player.damageMult, '#9cf6ff', false, 'arc_tether');
        if (this.phase !== 'playing') return;
      }
    }

    // Frostbite Trigger Pick-10 module & Glacier ship passive: chilled kills shatter into scaling ice splinters!
    if (enemy.chillTimer && enemy.chillTimer > 0) {
      const iceNeedles =
        (this.player.modules.includes('cryo_shatter') ? 4 : 0) +
        (this.vesselId === 'glacier' ? 3 : 0);
      if (iceNeedles > 0 && this.playerBullets.length < MAX_TOTAL_PLAYER_BULLETS) {
        const count = Math.min(5, iceNeedles);
        for (let k = 0; k < count; k++) {
          const ang = (k * Math.PI * 2) / count + Math.random() * 0.4;
          this.playerBullets.push({
            id: this.nextEntityId++,
            kind: 'frost_bolt',
            x: enemy.x,
            y: enemy.y,
            vx: Math.cos(ang) * 390,
            vy: Math.sin(ang) * 390,
            radius: 5,
            damage: 24 * levelScale * this.player.damageMult,
            pierce: 2,
            age: 0,
            maxAge: 0.7,
            color: '#7ee8ff',
            homing: 0,
            hitSet: new Set([enemy.id]),
            sourceKey: 'core'
          });
        }
      }
      // Glacial Core relic: chilled kills shatter in 30% max HP frost AoE (alreadyCrit=true so death AoE cannot double-crit or self-prime)
      if (this.player.relics.includes('frost_shatter_relic')) {
        const r = 92 * this.player.areaMult * blastMult;
        const burstDmg = Math.min(280, enemy.maxHp * 0.3) * blastMult;
        this.particles.ripple(enemy.x, enemy.y, r, 10, '#7ee8ff', 0.3);
        for (const other of [...this.enemies]) {
          if (other.id !== enemy.id && other.hp > 0 && Math.hypot(other.x - enemy.x, other.y - enemy.y) <= r + other.radius) {
            other.chillTimer = Math.max(other.chillTimer ?? 0, 2.0);
            this.damageEnemy(other, burstDmg, '#7ee8ff', false, 'core', true);
            if (this.phase !== 'playing') return;
          }
        }
      }
    }

    // Volatile Marks Pick-10 module: killing a crit-primed target blasts nearby foes for 18% max HP.
    // Clear primedTimer first, use true 18% max HP (no inflated early-wave floor), and pass alreadyCrit=true
    // so the blast cannot roll crits on itself or re-prime neighbors into an infinite chain reaction!
    if (enemy.primedTimer && enemy.primedTimer > 0 && this.player.modules.includes('chain_detonate')) {
      enemy.primedTimer = 0;
      const r = 104 * this.player.areaMult * blastMult;
      const blastDmg = Math.min(220, Math.max(4, enemy.maxHp * 0.18)) * blastMult;
      this.particles.ripple(enemy.x, enemy.y, r, 12, '#e05fa8', 0.32);
      this.particles.explode(enemy.x, enemy.y, 1.0, '#e05fa8');
      for (const other of [...this.enemies]) {
        if (other.id !== enemy.id && other.hp > 0 && Math.hypot(other.x - enemy.x, other.y - enemy.y) <= r + other.radius) {
          this.damageEnemy(other, blastDmg, '#e05fa8', false, 'core', true);
          if (this.phase !== 'playing') return;
        }
      }
    }

    // Chain Catalyst Core: marked kills chain-detonate & spread marks to survivors (alreadyCrit=true prevents double-crit/Volatile-Mark cascade)
    if (enemy.catalystMark && enemy.catalystMark > 0) {
      enemy.catalystMark = 0;
      const r = 118 * this.player.areaMult * blastMult;
      const dmg =
        (68 * levelScale * this.player.damageMult * this.player.corePowerMult +
          Math.min(320, enemy.maxHp * 0.12)) *
        blastMult;
      this.particles.ripple(enemy.x, enemy.y, r, 13, '#ff66cc', 0.34);
      sound.playCoreBurst(3, false);
      for (const other of [...this.enemies]) {
        if (other.id !== enemy.id && other.hp > 0 && Math.hypot(other.x - enemy.x, other.y - enemy.y) <= r + other.radius) {
          other.catalystMark = Math.max(other.catalystMark ?? 0, 4.5);
          this.damageEnemy(other, dmg, '#ff66cc', false, 'core', true);
          if (this.phase !== 'playing') return;
        }
      }
    }

    // Siphon Chassis Pick-10 module: every 12 kills drops a magnetized healing blood cell!
    if (this.player.modules.includes('blood_pact')) {
      this.player.bloodKillCounter++;
      if (this.player.bloodKillCounter >= 12) {
        this.player.bloodKillCounter = 0;
        this.pickups.push({
          id: this.nextEntityId++,
          kind: 'blood_cell',
          x: enemy.x,
          y: enemy.y,
          vx: 0,
          vy: 0,
          value: 10,
          age: 0,
          magnetized: true
        });
      }
    }

    // Blood Engine relic: every 20 kills triggers 4s Frenzy & +4 HP!
    if (this.player.relics.includes('blood_engine') && this.stats.kills % 20 === 0) {
      this.player.frenzyTimer = 4.0;
      this.healPlayer(4);
      this.particles.callout(this.player.x, this.player.y - 34, 'FRENZY', '#ff4858', 1.0, 0.7);
    }

    // Volatile Shrapnel relic: slain enemies burst into scaling piercing splinters
    const splinterCount = this.player.relics.includes('volatile_shrapnel') ? 5 : 0;
    if (splinterCount > 0 && this.playerBullets.length < MAX_TOTAL_PLAYER_BULLETS) {
      for (let k = 0; k < splinterCount; k++) {
        const ang = (k * Math.PI * 2) / splinterCount + Math.random() * 0.4;
        this.playerBullets.push({
          id: this.nextEntityId++,
          kind: 'shrapnel',
          x: enemy.x,
          y: enemy.y,
          vx: Math.cos(ang) * 380,
          vy: Math.sin(ang) * 380,
          radius: 4.5,
          damage: 24 * levelScale * this.player.damageMult,
          pierce: 2,
          age: 0,
          maxAge: 0.65,
          color: '#5ce8ff',
          homing: 0,
          hitSet: new Set([enemy.id])
        });
      }
    }

    this.particles.explode(
      enemy.x,
      enemy.y,
      enemy.isBoss ? 2.1 : enemy.isElite || enemy.kind === 'hauler' ? 1.35 : 0.84,
      enemy.isBoss ? '#ff9638' : '#ff9842'
    );

    if (enemy.kind === 'splitter') {
      onEnemyDeathSplit(this.makeEnemyCtx(), enemy);
    }

    const noHeals = this.player.pacts.includes('execution');
    if (enemy.kind === 'hauler') {
      // Treasure Hauler: Relic Cache Chest + Shards + rare 6% Salvage Crate jackpot
      sound.playBossDefeat();
      const haulerChance = 0.06 * (this.crateBoostActive ? AD_BOOST_CRATE_MULT : 1);
      if (Math.random() < haulerChance) {
        this.save.standardCrates++;
        this.stats.cratesEarned++;
        persistMetaSave(this.save);
        this.particles.callout(enemy.x, enemy.y - 34, '+1 Salvage crate', '#e2a93b', 1.2, 1.3);
        this.callbacks.onUnlockNotice('Salvage crate dropped');
      }
      this.pickups.push(
        { id: this.nextEntityId++, kind: 'chest', x: enemy.x, y: enemy.y, vx: 0, vy: 0, value: 1, age: 0, magnetized: false },
        { id: this.nextEntityId++, kind: 'shard', x: enemy.x + 18, y: enemy.y, vx: 0, vy: 0, value: Math.round(28 * this.player.shardMult), age: 0, magnetized: false }
      );
    } else if (enemy.isBoss) {
      this.handleBossDefeated(enemy);
    } else {
      this.spawnXp(enemy.x, enemy.y, enemy.xpValue);
      if (enemy.isElite || enemy.kind === 'carrier') {
        this.pickups.push({
          id: this.nextEntityId++,
          kind: 'shard',
          x: enemy.x + 10,
          y: enemy.y,
          vx: 0,
          vy: 0,
          value: Math.round(14 * this.player.shardMult),
          age: 0,
          magnetized: false
        });
        if (!noHeals && Math.random() < 0.3) {
          this.pickups.push({
            id: this.nextEntityId++,
            kind: 'heal',
            x: enemy.x - 10,
            y: enemy.y,
            vx: 0,
            vy: 0,
            value: 1,
            age: 0,
            magnetized: false
          });
        }
      } else if (Math.random() < 0.009) {
        const dropHeal = !noHeals && Math.random() < 0.65;
        this.pickups.push({
          id: this.nextEntityId++,
          kind: dropHeal ? 'heal' : 'magnet',
          x: enemy.x,
          y: enemy.y,
          vx: 0,
          vy: 0,
          value: 1,
          age: 0,
          magnetized: false
        });
      }
    }

    const idx = this.enemies.indexOf(enemy);
    if (idx >= 0) this.enemies.splice(idx, 1);
  }

  private handleBossDefeated(boss: Enemy): void {
    this.stats.bossesDefeated++;
    const bossIndexCleared = this.enclosure.bossIndex;
    this.nextBossIdx++;

    if (!this.enclosure.playerHitDuringBoss) this.save.noHitBossClears++;
    this.save.bossesCleared++;

    if (bossIndexCleared === 0 && !this.save.unlockedSectors.includes('helix')) {
      this.save.unlockedSectors.push('helix');
      this.callbacks.onUnlockNotice('Sunken Metro unlocked');
    } else if (bossIndexCleared === 1 && !this.save.unlockedSectors.includes('furnace')) {
      this.save.unlockedSectors.push('furnace');
      this.callbacks.onUnlockNotice('Slag Foundry unlocked');
    } else if (bossIndexCleared === 2 && !this.save.unlockedSectors.includes('singularity')) {
      this.save.unlockedSectors.push('singularity');
      this.callbacks.onUnlockNotice('The Monolith unlocked');
    }

    this.enclosure.active = false;
    this.enclosure.bossId = null;
    this.spawnAccum.value = 0;
    this.enemyBullets.length = 0;
    this.lasers = this.lasers.filter((l) => !l.isEnemy);

    sound.setGameState(true, false);
    sound.playBossDefeat();
    bridge.haptic('success');
    this.hitStopTimer = 0.08;
    this.addShake(15);
    this.particles.ripple(boss.x, boss.y, 380, 26, '#e5b34c', 0.8);

    const shardBonus = Math.round((45 + bossIndexCleared * 35) * this.player.shardMult);
    this.stats.shardsEarned += shardBonus;

    // Scarce crate economy: Boss 1 = 0%, Boss 2 = 12% Salvage (6% Classified on 2+ Heat),
    // Final Boss / Sector Clear = 35% Salvage (scales up with Heat modifiers & No-Hit boss clear)
    const finalBossThreshold = this.sectorId === 'singularity' ? 3 : 2;
    const isFinalBoss =
      bossIndexCleared >= finalBossThreshold ||
      boss.kind === (this.sectorId === 'singularity' ? 'boss_leviathan' : 'boss_archon');
    const heat = this.save.activeHeat.length;
    const noHit = !this.enclosure.playerHitDuringBoss;
    const boostMult = this.crateBoostActive ? AD_BOOST_CRATE_MULT : 1;
    if (isFinalBoss) {
      const rawClassified =
        heat >= 3 ? (noHit ? 0.75 : 0.45) : heat >= 1 ? (noHit ? 0.4 : 0.2) : noHit ? 0.15 : 0;
      const rawSalvage =
        heat >= 3 ? (noHit ? 0.25 : 0.4) : heat >= 1 ? 0.35 : noHit ? 0.5 : 0.35;
      const classifiedChance = Math.min(0.92, rawClassified * boostMult);
      const salvageChance = Math.min(0.95 - classifiedChance, rawSalvage * boostMult);
      const roll = Math.random();
      if (roll < classifiedChance) {
        this.save.relicCrates++;
        this.stats.relicCratesEarned++;
        this.callbacks.onUnlockNotice('Classified crate dropped');
      } else if (roll < classifiedChance + salvageChance) {
        this.save.standardCrates++;
        this.stats.cratesEarned++;
        this.callbacks.onUnlockNotice('Salvage crate dropped');
      }
    } else if (bossIndexCleared === 1) {
      if (heat >= 2 && Math.random() < Math.min(0.25, 0.06 * boostMult)) {
        this.save.relicCrates++;
        this.stats.relicCratesEarned++;
        this.callbacks.onUnlockNotice('Classified crate dropped');
      } else if (Math.random() < Math.min(0.4, 0.12 * boostMult)) {
        this.save.standardCrates++;
        this.stats.cratesEarned++;
        this.callbacks.onUnlockNotice('Salvage crate dropped');
      }
    }
    this.healPlayer(this.player.maxHp * 0.25);
    this.player.kineticCharge = this.player.maxKineticCharge;

    const finalBossKind = this.sectorId === 'singularity' ? 'boss_leviathan' : 'boss_archon';
    if (boss.kind === finalBossKind && !this.stats.endlessMode && !this.stats.victory) {
      this.stats.victory = true;
      if (!this.save.sectorsCleared.includes(this.sectorId)) {
        this.save.sectorsCleared.push(this.sectorId);
      }
      const finalStats = this.finalizeMetaProgress(true);
      this.pendingStillpointExit = null;
      this.player.inStillpoint = false;
      this.player.stillpointBlend = 0;
      this.player.coreActiveThisHold = false;
      this.player.missileLocks.length = 0;
      this.phase = 'victory';
      this.input.setEnabled(false);
      sound.setStillpointBlend(0);
      this.callbacks.onPhaseChange('victory', undefined, finalStats);
      this.emitHud();
      return;
    }

    persistMetaSave(this.save);
    this.checkAndToastMilestones();
    this.openUpgradeDraft('chest');
  }

  private damagePlayer(
    rawDmg: number,
    source: 'bullet' | 'contact' | 'laser' | 'meteor' = 'bullet'
  ): void {
    const p = this.player;
    if (p.invulnTimer > 0 || p.hitInvulnTimer > 0) return;
    if (source === 'contact') {
      if (p.contactInvulnTimer > 0) return;
      p.contactInvulnTimer = 0.42;
    } else {
      // Brief post-hit grace window (scaled in Stillpoint like contactInvulnTimer) blocks follow-up bullets & contact hits
      p.hitInvulnTimer = Math.max(p.hitInvulnTimer, 0.22);
    }

    if (this.enclosure.active) this.enclosure.playerHitDuringBoss = true;

    const plateLv = p.passives.find((x) => x.id === 'reactive_plating')?.level ?? 0;
    p.shieldHitDelay =
      this.vesselId === 'seraph'
        ? Math.max(1.5, 2.8 - plateLv * 0.25)
        : Math.max(2.0, 5.2 - plateLv * 0.45);

    const furyTaken = p.pacts.includes('berserker') ? 1.2 : 1.0;
    const bastionDR = this.vesselId === 'bastion' && p.inStillpoint ? 0.8 : 1.0;
    let dmg = Math.max(4, Math.round(rawDmg * furyTaken * bastionDR - p.armor * 1.5));
    p.hitFlash = 1;
    p.grazeCombo = 0;
    p.kineticShieldDelay = 4.0;
    for (const w of p.equipState.welders) w.shieldDelay = 1.5;

    // Kinetic Barrier overshield absorbs hits first!
    if (p.kineticOvershield > 0) {
      const absorbed = Math.min(p.kineticOvershield, dmg);
      p.kineticOvershield -= absorbed;
      dmg -= absorbed;
    }

    const hadShield = p.shield > 0;
    if (p.shield > 0 && dmg > 0) {
      const absorbed = Math.min(p.shield, dmg);
      p.shield -= absorbed;
      dmg -= absorbed;
    }

    // EMP Bulkhead Pick-10 module: breaking shield erases bullets & stuns enemies within 200px (10s CD)!
    if (hadShield && p.shield <= 0 && p.modules.includes('emp_shell') && p.empCooldown <= 0) {
      p.empCooldown = 10.0;
      const empR = 200 * p.areaMult;
      for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
        const b = this.enemyBullets[i];
        if ((b.x - p.x) ** 2 + (b.y - p.y) ** 2 <= empR * empR) {
          this.enemyBullets.splice(i, 1);
        }
      }
      for (const e of this.enemies) {
        if (e.hp > 0 && Math.hypot(e.x - p.x, e.y - p.y) <= empR + e.radius) {
          e.stunTimer = Math.max(e.stunTimer ?? 0, 1.8);
        }
      }
      p.invulnTimer = Math.max(p.invulnTimer, 0.65);
      this.particles.ripple(p.x, p.y, empR, 16, '#82c4e8', 0.44);
      this.particles.callout(p.x, p.y - 38, 'EMP BURST', '#82c4e8', 1.15, 0.85);
      sound.playCoreBurst(5, true);
    }

    if (dmg > 0) {
      for (const w of p.equipState.welders) w.hullTimer = 0;
    }
    p.hp = Math.max(0, p.hp - dmg);

    // Check Aegis Protocol (Last Stand) and lethal death BEFORE retaliation triggers
    // so dying can never accidentally self-resurrect or overwrite Victory with Game Over.
    if (p.hp <= 0 && p.relics.includes('last_stand') && !p.lastStandUsed) {
      p.lastStandUsed = true;
      p.hp = Math.round(p.maxHp * 0.45);
      p.invulnTimer = 2.0;
      this.enemyBullets.length = 0;
      sound.playBossDefeat();
      bridge.haptic('heavy');
      this.addShake(14);
      this.particles.ripple(p.x, p.y, 340, 22, '#9be2ff', 0.65);
      this.particles.callout(p.x, p.y - 40, 'AEGIS PROTOCOL', '#9be2ff', 1.35, 1.2);
      this.emitHud();
      return;
    }

    const canTriggerFeedback = p.hitSfxCooldown <= 0;
    if (canTriggerFeedback) {
      p.hitSfxCooldown = 0.1;
      sound.playPlayerHit();
      bridge.haptic('error');
      this.addShake(11);
      this.particles.burst(p.x, p.y, '#ff6a42', 10, 75, 205, 2.2, 0.28);
      this.particles.smokePuff(p.x, p.y, 0, -14, 6.5, 0.38);
      this.particles.ripple(p.x, p.y, 140, 12, '#e34b42', 0.32);
    }

    if (p.hp <= 0) {
      this.handleGameOver();
      this.emitHud();
      return;
    }

    if (canTriggerFeedback) {
      // Capacitor Burst relic: taking non-lethal damage retaliates with scaling lightning to 8 nearby foes (2x vs bosses)
      if (p.relics.includes('overcharge_shield') && p.capacitorCooldown <= 0) {
        p.capacitorCooldown = 0.5;
        const capDmg = 75 * this.getLevelScale() * p.damageMult;
        const nearby = [...this.enemies]
          .filter((e) => e.hp > 0 && Math.hypot(e.x - p.x, e.y - p.y) <= 295)
          .slice(0, 8);
        for (const t of nearby) {
          this.particles.arc(p.x, p.y, t.x, t.y, '#62a4f5', 2.4, 0.22);
          this.damageEnemy(t, t.isBoss ? capDmg * 2 : capDmg, '#62a4f5', true);
          if (this.phase !== 'playing') return;
        }
      }

      // Pyre ship passive: taking non-lethal damage ignites a thermal fire ring
      if (this.vesselId === 'pyre') {
        this.triggerPyreThermalRing();
      }
    }

    this.emitHud();
  }

  private handleGameOver(): void {
    const finalStats = this.finalizeMetaProgress(false);
    this.pendingStillpointExit = null;
    this.phase = 'gameover';
    this.input.setEnabled(false);
    this.player.inStillpoint = false;
    sound.setGameState(false, false);
    sound.setStillpointBlend(0);
    this.callbacks.onPhaseChange('gameover', undefined, finalStats);
  }

  private flushRunProgressForBackground(): void {
    if (this.phase !== 'playing' && this.phase !== 'paused' && this.phase !== 'levelup') return;
    if (!this.stats || !this.player) return;
    // Commit uncommitted mid-run deltas (shards, kills, grazes, run count) so if iOS terminates the
    // backgrounded WebView, the player never loses progress earned so far. Delta tracking guarantees zero double-count.
    const deltaShards = Math.max(0, this.stats.shardsEarned - this.metaCommitted.shards);
    const deltaKills = Math.max(0, this.stats.kills - this.metaCommitted.kills);
    const deltaGrazes = Math.max(0, this.stats.grazes - this.metaCommitted.grazes);
    const shouldCountRun = !this.metaCommitted.runCounted && (this.stats.elapsed >= 10 || this.stats.kills > 0);
    if (deltaShards <= 0 && deltaKills <= 0 && deltaGrazes <= 0 && !shouldCountRun) return;

    this.metaCommitted.shards += deltaShards;
    this.metaCommitted.kills += deltaKills;
    this.metaCommitted.grazes += deltaGrazes;
    this.save.shards += deltaShards;
    this.save.totalKills += deltaKills;
    this.save.totalGrazes += deltaGrazes;
    if (shouldCountRun) {
      this.save.totalRuns += 1;
      this.metaCommitted.runCounted = true;
    }
    if (this.stats.bestGrazeCombo > this.save.bestSingleParry) {
      this.save.bestSingleParry = this.stats.bestGrazeCombo;
    }
    if (this.stats.elapsed > this.save.bestTimeSec) {
      this.save.bestTimeSec = Math.floor(this.stats.elapsed);
    }
    if (this.stats.score > this.save.bestScore) {
      this.save.bestScore = this.stats.score;
    }
    const prevSecScore = this.save.bestScoreBySector[this.sectorId] ?? 0;
    if (this.stats.score > prevSecScore) {
      this.save.bestScoreBySector[this.sectorId] = this.stats.score;
    }
    const prevSecTime = this.save.bestTimeBySector[this.sectorId] ?? 0;
    if (Math.floor(this.stats.elapsed) > prevSecTime) {
      this.save.bestTimeBySector[this.sectorId] = Math.floor(this.stats.elapsed);
    }
    persistMetaSave(this.save);
  }

  private finalizeMetaProgress(isVictory: boolean): RunStats {
    const hasVictory = isVictory || this.stats.victory;
    const runBonus = Math.round(
      (this.stats.elapsed * 0.24 + this.stats.grazes * 0.35 + (hasVictory ? 150 : 0)) *
        this.player.shardMult
    );
    const totalPayout = Math.max(0, this.stats.shardsEarned + runBonus);
    const deltaShards = Math.max(0, totalPayout - this.metaCommitted.shards);
    const deltaKills = Math.max(0, this.stats.kills - this.metaCommitted.kills);
    const deltaGrazes = Math.max(0, this.stats.grazes - this.metaCommitted.grazes);

    this.metaCommitted.shards += deltaShards;
    this.metaCommitted.kills += deltaKills;
    this.metaCommitted.grazes += deltaGrazes;

    this.stats.weapons = this.player.weapons.map((w) => ({
      id: w.id,
      level: w.level,
      evolved: w.evolved
    }));
    this.stats.relics = [...this.player.relics];
    this.stats.vesselId = this.vesselId;
    this.stats.coreId = this.coreId;
    this.stats.skinId = this.skinId;
    this.stats.heatCount = this.save.activeHeat.length;

    const prevBestScore = Math.min(this.save.bestScore, this.runStartBestScore);
    const prevBestTime = Math.min(this.save.bestTimeSec, this.runStartBestTime);
    const prevBestGraze = Math.min(this.save.bestSingleParry, this.runStartBestGraze);

    this.save.shards += deltaShards;
    if (!this.metaCommitted.runCounted) {
      this.save.totalRuns += 1;
      this.metaCommitted.runCounted = true;
    }
    if (hasVictory && this.save.activeHeat.length >= 2 && !this.metaCommitted.heatClearCounted) {
      this.save.heatClears += 1;
      this.metaCommitted.heatClearCounted = true;
    }
    this.save.totalKills += deltaKills;
    this.save.totalGrazes += deltaGrazes;

    const isNewBestGraze = this.stats.bestGrazeCombo > prevBestGraze && this.stats.bestGrazeCombo >= 3;
    const isNewBestTime = Math.floor(this.stats.elapsed) > prevBestTime && this.stats.elapsed >= 15;
    const isNewBestScore = this.stats.score > prevBestScore && this.stats.score > 0;

    if (this.stats.bestGrazeCombo > this.save.bestSingleParry) {
      this.save.bestSingleParry = this.stats.bestGrazeCombo;
    }
    if (this.stats.elapsed > this.save.bestTimeSec) {
      this.save.bestTimeSec = Math.floor(this.stats.elapsed);
    }
    if (this.stats.score > this.save.bestScore) {
      this.save.bestScore = this.stats.score;
    }
    const prevSecScore = this.save.bestScoreBySector[this.sectorId] ?? 0;
    if (this.stats.score > prevSecScore) {
      this.save.bestScoreBySector[this.sectorId] = this.stats.score;
    }
    const prevSecTime = this.save.bestTimeBySector[this.sectorId] ?? 0;
    if (Math.floor(this.stats.elapsed) > prevSecTime) {
      this.save.bestTimeBySector[this.sectorId] = Math.floor(this.stats.elapsed);
    }

    if (
      this.crateBoostActive &&
      !this.crateBoostConsumed &&
      (this.stats.elapsed >= 15 || this.stats.cratesEarned > 0 || this.stats.relicCratesEarned > 0)
    ) {
      this.crateBoostConsumed = true;
      consumeCrateBoostRun(this.save);
    }

    persistMetaSave(this.save);
    // R3: If this save was imported from a backup code, never submit the imported bestScore to the overall board;
    // submit only the score genuinely earned during this on-device run.
    const overallToSubmit = this.save.skipLeaderboardCatchup ? this.stats.score : this.save.bestScore;
    bridge.submitLeaderboardScore(this.sectorId, this.stats.score, overallToSubmit);
    this.checkAndToastMilestones();
    return {
      ...this.stats,
      weaponDamage: { ...this.stats.weaponDamage },
      isNewBestScore,
      isNewBestTime,
      isNewBestGraze,
      shardsEarned: this.stats.endlessMode && !isVictory ? deltaShards : totalPayout
    };
  }

  private checkAndToastMilestones(): void {
    const notices = evaluateMilestones(this.save);
    for (const notice of notices) {
      this.callbacks.onUnlockNotice(notice);
    }
  }

  private damageShrinesInRadius = (x: number, y: number, radius: number, dmg: number): void => {
    for (let ni = this.nodes.length - 1; ni >= 0; ni--) {
      const n = this.nodes[ni];
      if (n.kind !== 'shrine') continue;
      if ((n.x - x) ** 2 + (n.y - y) ** 2 <= (n.radius + radius) ** 2) {
        n.hp -= dmg;
        if (Math.random() < 0.4) this.particles.burst(n.x, n.y, '#e5b34c', 3, 30, 100, 1.8, 0.18);
        if (n.hp <= 0) {
          this.shatterShrine(n);
          this.nodes.splice(ni, 1);
        }
      }
    }
  };

  private damageShrinesAlongLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    halfWidth: number,
    dmg: number
  ): void => {
    for (let ni = this.nodes.length - 1; ni >= 0; ni--) {
      const n = this.nodes[ni];
      if (n.kind !== 'shrine') continue;
      if (pointToSegmentDist(n.x, n.y, x1, y1, x2, y2) <= n.radius + halfWidth) {
        n.hp -= dmg;
        this.particles.burst(n.x, n.y, '#e5b34c', 4, 40, 120, 2, 0.2);
        if (n.hp <= 0) {
          this.shatterShrine(n);
          this.nodes.splice(ni, 1);
        }
      }
    }
  };

  private spawnXp = (x: number, y: number, value: number): void => {
    if (this.pickups.length > 160) {
      // Merge overflow into the newest XP gem and refresh its age so merged XP is never lost
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const newest = this.pickups[i];
        if (newest.kind.startsWith('xp')) {
          newest.value += value;
          newest.age = 0;
          newest.kind = newest.value >= 35 ? 'xp_large' : newest.value >= 16 ? 'xp_mid' : 'xp_small';
          return;
        }
      }
    }
    const kind = value >= 35 ? 'xp_large' : value >= 16 ? 'xp_mid' : 'xp_small';
    this.pickups.push({
      id: this.nextEntityId++,
      kind,
      x: x + (Math.random() - 0.5) * 14,
      y: y + (Math.random() - 0.5) * 14,
      vx: 0,
      vy: 0,
      value,
      age: 0,
      magnetized: false
    });
  };

  private addShake(amount: number): void {
    this.shakeMag = Math.min(18, Math.max(this.shakeMag, amount));
  }

  private makeEnemyCtx(): EnemyWorldContext {
    return {
      player: this.player,
      sectorId: this.sectorId,
      activeHeat: this.save.activeHeat,
      enemies: this.enemies,
      enemyBullets: this.enemyBullets,
      lasers: this.lasers,
      nodes: this.nodes,
      holoDecoys: this.holoDecoys,
      enclosure: this.enclosure,
      particles: this.particles,
      elapsed: this.stats.elapsed,
      endlessMode: this.stats.endlessMode,
      nextId: () => this.nextEntityId++
    };
  }

  private makeWeaponCtx(justEntered: boolean, justExited: boolean): WeaponWorldContext {
    const coating = getEquippedCoating(this.save);
    const accent = FINISHES[coating.finishId]?.accent ?? '#4cb5ab';
    return {
      player: this.player,
      vesselId: this.vesselId,
      enemies: this.enemies,
      enemyBullets: this.enemyBullets,
      playerBullets: this.playerBullets,
      pylons: this.pylons,
      hazards: this.hazards,
      nodes: this.nodes,
      lasers: this.lasers,
      particles: this.particles,
      accentColor: accent,
      nextId: () => this.nextEntityId++,
      damageEnemy: this.damageEnemy,
      damageShrinesInRadius: this.damageShrinesInRadius,
      damageShrinesAlongLine: this.damageShrinesAlongLine,
      spawnXp: this.spawnXp,
      isPlaying: () => this.phase === 'playing',
      time: this.realTime,
      justEnteredStillpoint: justEntered,
      justExitedStillpoint: justExited
    };
  }

  private emitHud(): void {
    const boss = this.enclosure.bossId
      ? this.enemies.find((e) => e.id === this.enclosure.bossId) ?? null
      : null;
    const bossWarning =
      this.enclosure.warningTimer > 0
        ? BOSS_SCHEDULE[this.enclosure.bossIndex % BOSS_SCHEDULE.length].name
        : null;

    this.callbacks.onHudTick({
      phase: this.phase,
      elapsed: this.stats.elapsed,
      hp: Math.ceil(this.player.hp),
      maxHp: Math.ceil(this.player.maxHp),
      shield: Math.ceil(this.player.shield + this.player.kineticOvershield),
      maxShield: Math.ceil(
        this.player.maxShield +
          (this.player.modules.includes('kinetic_shield') && !this.player.modules.includes('blood_pact')
            ? 18
            : 0)
      ),
      charge: this.player.kineticCharge,
      maxCharge: this.player.maxKineticCharge,
      inStillpoint: this.player.inStillpoint,
      level: this.player.level,
      xp: this.player.xp,
      xpToNext: this.player.xpToNext,
      score: this.stats.score,
      grazeCombo: this.player.grazeCombo,
      surgeTier: this.player.surgeTier,
      surgeActive: this.player.surgeTimer > 0,
      stalled: this.player.stallTimer > 0,
      weapons: this.player.weapons,
      passives: this.player.passives,
      equipment: this.player.equipment,
      relics: this.player.relics,
      maxWeaponSlots: this.maxWeaponSlots,
      maxPassiveSlots: this.maxPassiveSlots,
      maxEquipmentSlots: this.maxEquipmentSlots,
      boss: boss
        ? {
            name: boss.bossName ?? 'ANOMALY',
            hp: Math.max(0, Math.ceil(boss.hp)),
            maxHp: Math.ceil(boss.maxHp)
          }
        : null,
      bossWarning,
      eventBanner: this.eventBanner,
      endlessMode: this.stats.endlessMode,
      rerolls: this.player.rerolls
    });
  }

  private renderFrame(): void {
    const cw = Math.round(this.canvas.clientWidth || window.innerWidth);
    const ch = Math.round(this.canvas.clientHeight || window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (cw > 0 && ch > 0 && (cw !== this.lastCssW || ch !== this.lastCssH || dpr !== this.lastDpr)) {
      this.handleResize();
    }
    const shakeX = (Math.random() - 0.5) * 2 * this.shakeMag;
    const shakeY = (Math.random() - 0.5) * 2 * this.shakeMag;
    const coating = getEquippedCoating(this.save);
    const trailItem = getEquippedTrailItem(this.save);
    const auraItem = getEquippedAuraItem(this.save);
    const trailVis = getEffectVisualParams(trailItem);
    const auraVis = getEffectVisualParams(auraItem);

    this.renderer.render({
      player: this.player,
      vesselId: this.vesselId,
      coreId: this.coreId,
      skinId: this.skinId,
      coating,
      trailItem,
      auraItem,
      trailColor: trailVis.primary,
      trailCoreColor: trailVis.core,
      accentColor: FINISHES[coating.finishId]?.accent ?? auraVis.primary,
      auraOuter: auraVis.primary,
      auraInner: auraVis.secondary,
      sectorId: this.sectorId,
      enemies: this.enemies,
      enemyBullets: this.enemyBullets,
      playerBullets: this.playerBullets,
      pylons: this.pylons,
      hazards: this.hazards,
      nodes: this.nodes,
      decoys: this.decoys,
      holoDecoys: this.holoDecoys,
      mines: this.mines,
      echoes: this.echoes,
      meteors: this.meteors,
      lasers: this.lasers,
      pickups: this.pickups,
      enclosure: this.enclosure,
      sectorEnv: this.sectorEnv,
      particles: this.particles,
      input: this.input.sample(),
      cameraX: this.cameraX,
      cameraY: this.cameraY,
      shakeX,
      shakeY,
      realTime: this.realTime,
      worldTime: this.worldTime,
      elapsed: this.stats.elapsed,
      showHint: !this.hasUsedStillpoint && this.tutorialTimer > 0,
      reduceFlash: this.save.settings.reduceFlash,
      menuMode: this.phase === 'menu',
      menuSheetOpen: this.menuSheetOpen
    });
  }
}
