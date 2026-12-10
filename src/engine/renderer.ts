import {
  getAegisSpecs,
  getCombinedEcmSpecs,
  getEquipmentInstances
} from '../data/equipment';
import { SECTORS } from '../data/sectors';
import { resolveSkinColors, SKINS } from '../data/skins';
import { PACTS } from '../data/upgrades';
import {
  BlinkDecoy,
  BossEnclosure,
  CoatingItem,
  CoreId,
  EffectItem,
  Enemy,
  EnemyBullet,
  HazardZone,
  HoloDecoy,
  InputSnapshot,
  LaserBeam,
  MeteorStrike,
  PhaseEcho,
  Pickup,
  PlayerBullet,
  PlayerState,
  RailPylon,
  SectorEnvState,
  SectorId,
  SkinDef,
  SkinId,
  VesselId,
  WakeMine,
  WorldNode
} from '../types';
import {
  drawEffectStillpointAura,
  drawEffectThrusterPlume,
  drawEffectTrailWake
} from './effectRenderer';
import { ParticleSystem } from './particles';
import { RuinPropKey, sprites } from './sprites';
import {
  findNearestEnemy,
  getGravityFlailPositions,
  getHaloBladesPositions,
  getPrismDronePositions
} from './weapons';

export interface RenderState {
  player: PlayerState;
  vesselId: VesselId;
  coreId: CoreId;
  skinId: SkinId;
  coating: CoatingItem;
  trailItem: EffectItem;
  auraItem: EffectItem;
  trailColor: string;
  trailCoreColor: string;
  accentColor: string;
  auraOuter: string;
  auraInner: string;
  sectorId: SectorId;
  enemies: Enemy[];
  enemyBullets: EnemyBullet[];
  playerBullets: PlayerBullet[];
  pylons: RailPylon[];
  hazards: HazardZone[];
  nodes: WorldNode[];
  decoys: BlinkDecoy[];
  holoDecoys: HoloDecoy[];
  mines: WakeMine[];
  echoes: PhaseEcho[];
  meteors: MeteorStrike[];
  lasers: LaserBeam[];
  pickups: Pickup[];
  enclosure: BossEnclosure;
  sectorEnv: SectorEnvState;
  particles: ParticleSystem;
  input: InputSnapshot;
  cameraX: number;
  cameraY: number;
  shakeX: number;
  shakeY: number;
  realTime: number;
  worldTime: number;
  elapsed: number;
  showHint: boolean;
  reduceFlash: boolean;
  menuMode: boolean;
  menuSheetOpen: boolean;
}

const TILE_SIZE = 512;
const RUIN_CELL = 440;
const RUIN_KEYS: RuinPropKey[] = ['slab', 'girder', 'gear', 'pillar', 'hazard_plate'];

// Pre-allocated frame sequence keys for multi-stage hand-painted VFX sprites
const FX_ACID_POOL = ['fx_acid_pool_0', 'fx_acid_pool_1'] as const;
const FX_VOID_CRATER_PULSE = [
  'fx_void_crater_0',
  'fx_void_crater_1',
  'fx_void_crater_2',
  'fx_void_crater_3',
  'fx_void_crater_1'
] as const;
const FX_SINGULARITY = ['fx_singularity_0', 'fx_singularity_1', 'fx_singularity_2', 'fx_singularity_3'] as const;
const FX_CHRONO_RIFT_PULSE = [
  'fx_chrono_rift_0',
  'fx_chrono_rift_1',
  'fx_chrono_rift_2',
  'fx_chrono_rift_3',
  'fx_chrono_rift_1'
] as const;
const FX_STATUS_CORRODE = [
  'fx_status_corrode_0',
  'fx_status_corrode_1',
  'fx_status_corrode_2',
  'fx_status_corrode_3'
] as const;
const FX_STATUS_CHILL = [
  'fx_status_chill_0',
  'fx_status_chill_1',
  'fx_status_chill_2',
  'fx_status_chill_3'
] as const;
const FX_STATUS_STUN = [
  'fx_status_stun_0',
  'fx_status_stun_1',
  'fx_status_stun_2',
  'fx_status_stun_3'
] as const;
const FX_STATUS_VOLATILE = ['fx_status_volatile_0', 'fx_status_volatile_1'] as const;
const FX_STATUS_CATALYST = ['fx_status_catalyst_0', 'fx_status_catalyst_1'] as const;
const FX_SLAG_FLAME = ['fx_slag_flame_0', 'fx_slag_flame_1', 'fx_slag_flame_2', 'fx_slag_flame_3'] as const;
const FX_GRAVITY_WELL = ['fx_gravity_well_0', 'fx_gravity_well_1'] as const;
const FX_PACT_SEAL = ['fx_pact_seal_0', 'fx_pact_seal_1'] as const;

/** iOS 15-safe rounded rectangle path (WebKit < 16 lacks CanvasRenderingContext2D.roundRect). */
function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export class WastelandRenderer {
  private ctx: CanvasRenderingContext2D;
  private width = 390;
  private height = 844;
  private dpr = 1;
  private worldScale = 1;
  private safeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  private safeProbeEl: HTMLDivElement | null = null;
  private vignetteCache: { key: string; grad: CanvasGradient } | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    sprites.init();
    this.refreshSafeInsets();
  }

  /**
   * Draws an animated multi-frame painted VFX sprite sequence centered at (0, 0).
   * Returns true if at least one frame was ready and drawn, false so callers can fall back cleanly.
   */
  private drawFxSequence(
    ctx: CanvasRenderingContext2D,
    keys: readonly string[],
    size: number,
    phase: number,
    angle = 0,
    alpha = 1,
    crossfade = true,
    continuous = false
  ): boolean {
    const n = keys.length;
    if (n === 0 || alpha <= 0.005) return false;
    const p = ((phase % n) + n) % n;
    const i0 = Math.floor(p);
    const im0 = sprites.getArt(keys[i0]);
    if (!im0) return false;

    const half = size * 0.5;
    ctx.save();
    if (angle !== 0) ctx.rotate(angle);

    if (!crossfade || n === 1) {
      ctx.globalAlpha *= alpha;
      ctx.drawImage(im0, -half, -half, size, size);
      ctx.restore();
      return true;
    }

    const i1 = (i0 + 1) % n;
    const frac = p - i0;
    const blend = continuous ? frac : Math.max(0, (frac - 0.55) / 0.45);
    const smooth = blend * blend * (3 - 2 * blend);
    const baseAlpha = ctx.globalAlpha;

    ctx.globalAlpha = baseAlpha * alpha * (1 - smooth * (continuous ? 0.85 : 0.65));
    ctx.drawImage(im0, -half, -half, size, size);

    if (smooth > 0.01) {
      const im1 = sprites.getArt(keys[i1]);
      if (im1) {
        ctx.globalAlpha = baseAlpha * alpha * smooth;
        ctx.drawImage(im1, -half, -half, size, size);
      }
    }
    ctx.restore();
    return true;
  }

  private refreshSafeInsets(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const nativeInsets = window.__STILLPOINT_SAFE_INSETS__;
    if (nativeInsets) {
      this.safeInsets = {
        top: Math.max(0, nativeInsets.top || 0),
        right: Math.max(0, nativeInsets.right || 0),
        bottom: Math.max(0, nativeInsets.bottom || 0),
        left: Math.max(0, nativeInsets.left || 0)
      };
      return;
    }
    if (!this.safeProbeEl && document.body) {
      const probe = document.createElement('div');
      probe.style.cssText =
        'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
        'padding-top:env(safe-area-inset-top,0px);padding-right:env(safe-area-inset-right,0px);' +
        'padding-bottom:env(safe-area-inset-bottom,0px);padding-left:env(safe-area-inset-left,0px);';
      document.body.appendChild(probe);
      this.safeProbeEl = probe;
    }
    if (this.safeProbeEl) {
      const cs = window.getComputedStyle(this.safeProbeEl);
      this.safeInsets = {
        top: parseFloat(cs.paddingTop) || 0,
        right: parseFloat(cs.paddingRight) || 0,
        bottom: parseFloat(cs.paddingBottom) || 0,
        left: parseFloat(cs.paddingLeft) || 0
      };
    }
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.width = cssWidth;
    this.height = cssHeight;
    this.dpr = Math.min(dpr, 2.5);
    const scaleW = cssWidth / 390;
    const scaleH = cssHeight / 760;
    this.worldScale = Math.max(0.86, Math.min(1.42, Math.min(scaleW, scaleH)));
    this.refreshSafeInsets();
  }

  getWorldScale(): number {
    return this.worldScale;
  }

  render(state: RenderState): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const blend = state.player.stillpointBlend;
    const sector = SECTORS[state.sectorId];
    const skin = resolveSkinColors(SKINS[state.skinId], state.realTime);

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Base biome slate fill
    ctx.fillStyle = sector.bgBase;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5 + state.shakeX, h * 0.5 + state.shakeY);
    ctx.scale(this.worldScale, this.worldScale);
    ctx.translate(-state.cameraX, -state.cameraY);

    const viewHalfW = w / (2 * this.worldScale) + 120;
    const viewHalfH = h / (2 * this.worldScale) + 120;

    // 2. Seamless Wasteland Biome Floor Tiles & Grounded Ruins
    this.drawBiomeTerrain(ctx, state, viewHalfW, viewHalfH);
    this.drawRuinProps(ctx, state, viewHalfW, viewHalfH);

    // 3. Shockwave distortion ripples
    if (state.particles.ripples.length > 0) {
      this.drawShockwaveRipples(ctx, state);
    }

    // 4. Stillpoint Ash-Silence Ground Dimmer
    if (!state.menuMode && blend > 0.02) {
      ctx.fillStyle = `rgba(9, 10, 14, ${blend * 0.52})`;
      ctx.fillRect(
        state.cameraX - viewHalfW,
        state.cameraY - viewHalfH,
        viewHalfW * 2,
        viewHalfH * 2
      );
    }

    if (!state.menuMode) {
      this.drawSectorEnvUnderlay(ctx, state, viewHalfW, viewHalfH);
      this.drawWorldNodes(ctx, state.nodes, state.realTime);
      if (state.enclosure.active || state.enclosure.warningTimer > 0) {
        this.drawBossEnclosure(ctx, state.enclosure, state.realTime);
      }
      this.drawHazards(ctx, state.hazards, state.realTime);
      this.drawShipEquipmentUnderlay(ctx, state);
      this.drawMeteorsAndDecoys(ctx, state);
      this.drawPylons(ctx, state.pylons, state.enemies, state.realTime);
      this.drawPickups(ctx, state.pickups, state.realTime);
      this.drawSectorEnvObstacles(ctx, state);

      this.drawPlayer(ctx, state, skin);
      this.drawOrbitalWeapons(ctx, state);
      this.drawEnemies(ctx, state.enemies, state.realTime);
      this.drawShipEquipmentOverlay(ctx, state);
      if (state.player.missileLocks.length > 0) {
        this.drawMissileLockReticles(ctx, state);
      }
      this.drawLasers(ctx, state.lasers, state.enemies, state.realTime);
      this.drawSectorEnvOverlay(ctx, state, viewHalfW, viewHalfH);
      this.drawArcs(ctx, state.particles);
      this.drawPlayerBullets(ctx, state.playerBullets, state.realTime);
      this.drawEnemyBullets(ctx, state.enemyBullets, state.realTime);
      this.drawParticles(ctx, state.particles);
      this.drawPlayerHealthBar(ctx, state);
      this.drawCallouts(ctx, state.particles);

      if (state.showHint) {
        this.drawMinimalHint(ctx, state);
      }
    }

    this.drawAtmosphericAsh(ctx, state, viewHalfW, viewHalfH);
    ctx.restore();

    this.drawScreenAtmosphere(ctx, w, h, state, skin);

    if (!state.menuMode) {
      this.drawWindScreenHud(ctx, w, h, state);
      this.drawOffscreenNodePips(ctx, w, h, state);
    }

    if (!state.menuMode && state.input.joystickActive) {
      this.drawFloatingJoystick(ctx, state.input, state.accentColor);
    }

    ctx.restore();
  }

  private drawBiomeTerrain(
    ctx: CanvasRenderingContext2D,
    state: RenderState,
    halfW: number,
    halfH: number
  ): void {
    const painted = sprites.getPaintedBiomeTile(state.sectorId);
    const tile = painted ?? sprites.getBiomeTile(state.sectorId);
    const step = painted ? TILE_SIZE : 256;
    const minX = Math.floor((state.cameraX - halfW) / step) * step;
    const maxX = Math.ceil((state.cameraX + halfW) / step) * step;
    const minY = Math.floor((state.cameraY - halfH) / step) * step;
    const maxY = Math.ceil((state.cameraY + halfH) / step) * step;

    for (let x = minX; x < maxX; x += step) {
      for (let y = minY; y < maxY; y += step) {
        ctx.drawImage(tile, x, y, step, step);
      }
    }
  }

  private drawRuinProps(
    ctx: CanvasRenderingContext2D,
    state: RenderState,
    halfW: number,
    halfH: number
  ): void {
    const minCx = Math.floor((state.cameraX - halfW) / RUIN_CELL);
    const maxCx = Math.ceil((state.cameraX + halfW) / RUIN_CELL);
    const minCy = Math.floor((state.cameraY - halfH) / RUIN_CELL);
    const maxCy = Math.ceil((state.cameraY + halfH) / RUIN_CELL);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const h1 = Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453;
        const f1 = h1 - Math.floor(h1);
        if (f1 < 0.42) continue;

        const h2 = Math.sin(cx * 269.5 + cy * 183.3) * 43758.5453;
        const f2 = h2 - Math.floor(h2);
        const h3 = Math.sin(cx * 419.2 + cy * 97.1) * 43758.5453;
        const f3 = h3 - Math.floor(h3);

        const px = (cx + 0.18 + f1 * 0.64) * RUIN_CELL;
        const py = (cy + 0.18 + f2 * 0.64) * RUIN_CELL;

        // Biome-matched painterly wreckage props!
        let paintedKey: 'slab' | 'gear' | 'grate' | 'monolith' = 'slab';
        if (state.sectorId === 'singularity') {
          paintedKey = f3 > 0.38 ? 'monolith' : 'gear';
        } else if (state.sectorId === 'furnace') {
          // Keep grates exclusive to real interactive Smelter Grates in Slag Foundry!
          paintedKey = f3 > 0.48 ? 'gear' : 'slab';
        } else if (state.sectorId === 'proving') {
          if (f3 < 0.35) continue;
          paintedKey = f3 > 0.65 ? 'slab' : 'gear';
        } else if (state.sectorId === 'helix') {
          paintedKey = f3 > 0.5 ? 'gear' : f3 > 0.25 ? 'slab' : 'grate';
        } else {
          paintedKey = f3 > 0.55 ? 'slab' : f3 > 0.28 ? 'grate' : 'gear';
        }

        const painted = sprites.getPaintedProp(paintedKey);
        const drawSz = 96 + f2 * 36;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate((f1 - 0.5) * Math.PI * 2);
        if (painted) {
          ctx.globalAlpha = 0.78;
          ctx.drawImage(painted, -drawSz / 2, -drawSz / 2, drawSz, drawSz);
        } else {
          const propKey: RuinPropKey = RUIN_KEYS[Math.floor(f3 * RUIN_KEYS.length)];
          const img = sprites.getRuinProp(propKey);
          ctx.globalAlpha = 0.65;
          ctx.drawImage(img, -img.width / 2, -img.height / 2);
        }
        ctx.restore();
      }
    }
  }

  private drawSectorEnvUnderlay(
    ctx: CanvasRenderingContext2D,
    state: RenderState,
    viewHalfW: number,
    viewHalfH: number
  ): void {
    const env = state.sectorEnv;
    const t = state.realTime;

    // 1. Slag Foundry — Cycling Industrial Smelter Grates
    if (env.grates.length > 0) {
      const grateArt = sprites.getArt('prop_foundry_grate');
      for (const g of env.grates) {
        ctx.save();
        ctx.translate(g.x, g.y);

        // Recessed furnace pit cavity behind the cast-iron bars
        const pitR = g.radius * 0.84;
        if (g.phase === 'dormant') {
          ctx.fillStyle = '#090707';
          ctx.beginPath();
          ctx.arc(0, 0, pitR, 0, Math.PI * 2);
          ctx.fill();
        } else if (g.phase === 'heating') {
          const prog = 1 - Math.max(0, g.timer / Math.max(0.01, g.maxTimer));
          const pulse = 0.68 + 0.32 * Math.sin(t * (10 + prog * 14));
          const heatG = ctx.createRadialGradient(0, 0, 2, 0, 0, g.radius * 1.12);
          heatG.addColorStop(0, `rgba(255, 224, 130, ${(0.36 + prog * 0.54) * pulse})`);
          heatG.addColorStop(0.55, `rgba(255, 108, 28, ${(0.28 + prog * 0.48) * pulse})`);
          heatG.addColorStop(0.88, `rgba(180, 42, 10, ${0.22 + prog * 0.28})`);
          heatG.addColorStop(1, 'rgba(65, 14, 8, 0)');
          ctx.fillStyle = heatG;
          ctx.beginPath();
          ctx.arc(0, 0, g.radius * 1.12, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Erupting blazing molten slag column visible through the bars
          const boil = 0.86 + 0.14 * Math.sin(t * 22 + g.id);
          const lavaG = ctx.createRadialGradient(0, 0, 2, 0, 0, g.radius * 1.18);
          lavaG.addColorStop(0, '#fffce0');
          lavaG.addColorStop(0.4, `rgba(255, 186, 56, ${boil})`);
          lavaG.addColorStop(0.75, 'rgba(232, 68, 22, 0.86)');
          lavaG.addColorStop(1, 'rgba(232, 68, 22, 0)');
          ctx.fillStyle = lavaG;
          ctx.beginPath();
          ctx.arc(0, 0, g.radius * 1.18, 0, Math.PI * 2);
          ctx.fill();
        }

        // Heavy Metal-Slug HD bolted iron grate sprite over the shaft
        if (grateArt) {
          ctx.rotate(g.angle);
          const sz = g.radius * 2.24;
          ctx.drawImage(grateArt, -sz * 0.5, -sz * 0.5, sz, sz);
          ctx.rotate(-g.angle);
        } else {
          ctx.strokeStyle = '#ff7a2b';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, g.radius, 0, Math.PI * 2);
          ctx.stroke();
        }

        if (g.phase === 'heating') {
          // Molten seepage glow + rising warning cinders through the bolted grate (zero dashed ring!)
          const prog = 1 - Math.max(0, g.timer / Math.max(0.01, g.maxTimer));
          const pulse = 0.72 + 0.28 * Math.sin(t * (12 + prog * 14) + g.id);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = prog * 0.52 * pulse;
          ctx.drawImage(sprites.get('glow_coral'), -g.radius * 0.95, -g.radius * 0.95, g.radius * 1.9, g.radius * 1.9);
          ctx.restore();

          for (let i = 0; i < 7; i++) {
            const p = (t * 1.35 + g.id * 0.31 + i * 0.21) % 1;
            const sx = Math.cos(i * 2.4 + g.id) * g.radius * 0.55;
            const sy = Math.sin(i * 1.9 + g.id) * g.radius * 0.42 - p * g.radius * 0.65;
            ctx.fillStyle = `rgba(255, 205, 96, ${(1 - p) * (0.3 + prog * 0.68)})`;
            ctx.fillRect(sx - 1.3, sy - 1.3, 2.6, 2.6);
          }
        } else if (g.phase === 'erupting') {
          // 4-stage painted Metal-Slug roaring fire & billowing smoke erupting out of the grate!
          const eruptProg = 1 - Math.max(0, g.timer / Math.max(0.01, g.maxTimer));
          let fPhase: number;
          if (eruptProg < 0.14) {
            fPhase = eruptProg / 0.14;
          } else if (eruptProg > 0.84) {
            fPhase = 2 + (eruptProg - 0.84) / 0.16;
          } else {
            fPhase = 1 + ((eruptProg - 0.14) * 5.2) % 2;
          }
          const fade = eruptProg > 0.88 ? Math.max(0, (1 - eruptProg) / 0.12) : 1;

          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.42 * fade;
          ctx.drawImage(sprites.get('glow_gold'), -g.radius * 1.15, -g.radius * 1.15, g.radius * 2.3, g.radius * 2.3);
          ctx.restore();

          const drew = this.drawFxSequence(
            ctx,
            FX_SLAG_FLAME,
            g.radius * 2.35,
            fPhase,
            g.id * 0.8,
            fade * 0.98,
            true
          );
          if (!drew) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = `rgba(255, 165, 52, ${0.45 * fade})`;
            ctx.beginPath();
            ctx.arc(0, 0, g.radius, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }

    // 2. Sunken Metro — Third-Rail Express Sweep Telegraph Corridors
    if (env.railSweeps.length > 0) {
      const minX = state.cameraX - viewHalfW - 40;
      const maxX = state.cameraX + viewHalfW + 40;
      const minY = state.cameraY - viewHalfH - 40;
      const maxY = state.cameraY + viewHalfH + 40;
      for (const rs of env.railSweeps) {
        if (rs.phase !== 'warn') continue;
        const prog = 1 - Math.max(0, rs.timer / Math.max(0.01, rs.maxTimer));
        const flash = 0.55 + 0.45 * Math.sin(t * (12 + prog * 18));
        ctx.save();
        const half = rs.width * 0.5;
        if (rs.axis === 'h') {
          // Track bed fill
          ctx.fillStyle = `rgba(42, 220, 138, ${(0.07 + prog * 0.14) * flash})`;
          ctx.fillRect(minX, rs.coord - half, maxX - minX, rs.width);
          // Parallel steel rail edges
          ctx.strokeStyle = `rgba(142, 240, 128, ${0.42 + prog * 0.48})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(minX, rs.coord - half);
          ctx.lineTo(maxX, rs.coord - half);
          ctx.moveTo(minX, rs.coord + half);
          ctx.lineTo(maxX, rs.coord + half);
          ctx.stroke();
          // Closing inner lock-in bars
          const inner = half * (1 - prog);
          ctx.strokeStyle = `rgba(255, 224, 112, ${0.35 + prog * 0.55})`;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([12, 10]);
          ctx.beginPath();
          ctx.moveTo(minX, rs.coord - inner);
          ctx.lineTo(maxX, rs.coord - inner);
          ctx.moveTo(minX, rs.coord + inner);
          ctx.lineTo(maxX, rs.coord + inner);
          ctx.stroke();
          ctx.setLineDash([]);
          // Scrolling directional hazard chevrons
          const shift = ((t * 160 * rs.dir) % 64 + 64) % 64;
          ctx.strokeStyle = `rgba(168, 255, 160, ${0.5 * flash})`;
          ctx.lineWidth = 2.2;
          for (let x = Math.floor(minX / 64) * 64 + shift; x < maxX; x += 64) {
            ctx.beginPath();
            ctx.moveTo(x - 10 * rs.dir, rs.coord - 13);
            ctx.lineTo(x + 8 * rs.dir, rs.coord);
            ctx.lineTo(x - 10 * rs.dir, rs.coord + 13);
            ctx.stroke();
          }
        } else {
          ctx.fillStyle = `rgba(42, 220, 138, ${(0.07 + prog * 0.14) * flash})`;
          ctx.fillRect(rs.coord - half, minY, rs.width, maxY - minY);
          ctx.strokeStyle = `rgba(142, 240, 128, ${0.42 + prog * 0.48})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(rs.coord - half, minY);
          ctx.lineTo(rs.coord - half, maxY);
          ctx.moveTo(rs.coord + half, minY);
          ctx.lineTo(rs.coord + half, maxY);
          ctx.stroke();
          const inner = half * (1 - prog);
          ctx.strokeStyle = `rgba(255, 224, 112, ${0.35 + prog * 0.55})`;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([12, 10]);
          ctx.beginPath();
          ctx.moveTo(rs.coord - inner, minY);
          ctx.lineTo(rs.coord - inner, maxY);
          ctx.moveTo(rs.coord + inner, minY);
          ctx.lineTo(rs.coord + inner, maxY);
          ctx.stroke();
          ctx.setLineDash([]);
          const shift = ((t * 160 * rs.dir) % 64 + 64) % 64;
          ctx.strokeStyle = `rgba(168, 255, 160, ${0.5 * flash})`;
          ctx.lineWidth = 2.2;
          for (let y = Math.floor(minY / 64) * 64 + shift; y < maxY; y += 64) {
            ctx.beginPath();
            ctx.moveTo(rs.coord - 13, y - 10 * rs.dir);
            ctx.lineTo(rs.coord, y + 8 * rs.dir);
            ctx.lineTo(rs.coord + 13, y - 10 * rs.dir);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    // 3. The Monolith — Gravity Wells & Golden Chrono Pockets
    if (env.anomalies.length > 0) {
      const chronoArt = sprites.getArt('prop_monolith_rift');
      for (const a of env.anomalies) {
        const fadeIn = Math.min(1, a.age / 0.75);
        const fadeOut = Math.min(1, Math.max(0, (a.maxAge - a.age) / 1.4));
        const alpha = fadeIn * fadeOut;
        if (alpha <= 0.01) continue;

        ctx.save();
        ctx.translate(a.x, a.y);
        ctx.globalAlpha = alpha;

        if (a.kind === 'chrono_pocket') {
          const activeInside =
            (state.player.x - a.x) ** 2 + (state.player.y - a.y) ** 2 <= a.radius * a.radius;
          const wash = ctx.createRadialGradient(0, 0, a.radius * 0.1, 0, 0, a.radius);
          wash.addColorStop(0, activeInside ? 'rgba(90, 245, 224, 0.22)' : 'rgba(69, 232, 216, 0.11)');
          wash.addColorStop(0.75, activeInside ? 'rgba(229, 179, 76, 0.18)' : 'rgba(229, 179, 76, 0.09)');
          wash.addColorStop(1, 'rgba(229, 179, 76, 0)');
          ctx.fillStyle = wash;
          ctx.beginPath();
          ctx.arc(0, 0, a.radius, 0, Math.PI * 2);
          ctx.fill();

          if (chronoArt) {
            ctx.save();
            ctx.rotate(a.spin);
            const sz = a.radius * 2.16;
            ctx.globalAlpha = alpha * (activeInside ? 0.96 : 0.8);
            ctx.drawImage(chronoArt, -sz * 0.5, -sz * 0.5, sz, sz);
            ctx.restore();
          } else {
            ctx.strokeStyle = '#e5b34c';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(0, 0, a.radius, 0, Math.PI * 2);
            ctx.stroke();
          }

          // Subtle inner pulsing chrono seal
          ctx.strokeStyle = activeInside ? 'rgba(130, 255, 238, 0.75)' : 'rgba(229, 179, 76, 0.45)';
          ctx.lineWidth = activeInside ? 2.2 : 1.4;
          ctx.beginPath();
          ctx.arc(0, 0, a.radius * (0.72 + 0.04 * Math.sin(t * 6 + a.id)), 0, Math.PI * 2);
          ctx.stroke();

          if (activeInside) {
            ctx.font = '800 10px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#a8fff2';
            ctx.fillText('2× CHARGE', 0, -a.radius + 20);
          }
        } else {
          // Deep royal-indigo painted space-dust Gravity Well vortex (distinct from magenta Void Mortars)
          const drewWell = this.drawFxSequence(
            ctx,
            FX_GRAVITY_WELL,
            a.radius * 2.34,
            t * 1.4 + a.id * 0.47,
            a.spin * 0.55,
            0.96,
            true
          );
          if (!drewWell) {
            const wellG = ctx.createRadialGradient(0, 0, 4, 0, 0, a.radius);
            wellG.addColorStop(0, 'rgba(12, 6, 26, 0.92)');
            wellG.addColorStop(0.35, 'rgba(72, 56, 175, 0.42)');
            wellG.addColorStop(1, 'rgba(110, 96, 220, 0)');
            ctx.fillStyle = wellG;
            ctx.beginPath();
            ctx.arc(0, 0, a.radius, 0, Math.PI * 2);
            ctx.fill();
          }

          // Subtle inward-drifting star-dust motes
          for (let i = 0; i < 6; i++) {
            const prog = (t * 0.55 + a.id * 0.17 + i * 0.19) % 1;
            const ang = i * 2.3 + a.id + prog * 3.1;
            const dist = (1 - prog) * a.radius * 0.92 + a.radius * 0.16;
            ctx.fillStyle = `rgba(195, 215, 255, ${Math.sin(prog * Math.PI) * 0.72})`;
            ctx.beginPath();
            ctx.arc(Math.cos(ang) * dist, Math.sin(ang) * dist, 1.3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }
  }

  private drawSectorEnvObstacles(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const pillars = state.sectorEnv.pillars;
    if (pillars.length === 0) return;
    const art = sprites.getArt('prop_metro_pillar');
    const shadow = sprites.getShadow('prop_metro_pillar');

    for (const pil of pillars) {
      ctx.save();
      ctx.translate(pil.x, pil.y);
      const sz = pil.radius * 2.22;

      // Ground shadow for crisp 3D elevation
      if (shadow) {
        ctx.save();
        ctx.translate(4, 6);
        ctx.rotate(pil.angle);
        ctx.globalAlpha = 0.55;
        ctx.drawImage(shadow, -sz * 0.5, -sz * 0.5, sz, sz);
        ctx.restore();
      }

      ctx.save();
      ctx.rotate(pil.angle);
      if (art) {
        ctx.drawImage(art, -sz * 0.5, -sz * 0.5, sz, sz);
      } else {
        ctx.fillStyle = '#686e6c';
        ctx.strokeStyle = '#181a1a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, pil.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // Progressive structural fractures as enemy fire chips the concrete column
      const dmgRatio = 1 - Math.max(0, pil.hp / Math.max(1, pil.maxHp));
      if (dmgRatio > 0.15) {
        ctx.strokeStyle = 'rgba(12, 14, 14, 0.85)';
        ctx.lineWidth = 1.8;
        const crackCount = Math.min(5, Math.ceil(dmgRatio * 5));
        for (let k = 0; k < crackCount; k++) {
          const a = pil.angle + k * 1.25;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * 3, Math.sin(a) * 3);
          ctx.lineTo(Math.cos(a + 0.18) * pil.radius * 0.55, Math.sin(a + 0.18) * pil.radius * 0.55);
          ctx.lineTo(Math.cos(a - 0.08) * pil.radius * 0.86, Math.sin(a - 0.08) * pil.radius * 0.86);
          ctx.stroke();
        }
        // Compact integrity arc beneath pillar so you know how many hits remain!
        const hpFrac = Math.max(0, pil.hp / Math.max(1, pil.maxHp));
        ctx.strokeStyle = 'rgba(12, 16, 16, 0.72)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, pil.radius + 5, Math.PI * 0.18, Math.PI * 0.82);
        ctx.stroke();
        ctx.strokeStyle = hpFrac > 0.4 ? '#8ee06c' : '#ff7b47';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, pil.radius + 5, Math.PI * 0.18, Math.PI * (0.18 + 0.64 * hpFrac));
        ctx.stroke();
      }

      if (pil.hitFlash > 0.02) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(180, 255, 224, ${pil.hitFlash * 0.45})`;
        ctx.beginPath();
        ctx.arc(0, 0, pil.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawSectorEnvOverlay(
    ctx: CanvasRenderingContext2D,
    state: RenderState,
    viewHalfW: number,
    viewHalfH: number
  ): void {
    const env = state.sectorEnv;
    const t = state.realTime;

    // 1. Sunken Metro — Blinding Active Third-Rail Express Surge
    if (env.railSweeps.length > 0) {
      const minX = state.cameraX - viewHalfW - 40;
      const maxX = state.cameraX + viewHalfW + 40;
      const minY = state.cameraY - viewHalfH - 40;
      const maxY = state.cameraY + viewHalfH + 40;
      for (const rs of env.railSweeps) {
        if (rs.phase !== 'active') continue;
        const life = Math.max(0, rs.timer / Math.max(0.01, rs.maxTimer));
        const half = rs.width * 0.5;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        if (rs.axis === 'h') {
          const g = ctx.createLinearGradient(0, rs.coord - half, 0, rs.coord + half);
          g.addColorStop(0, 'rgba(60, 235, 165, 0)');
          g.addColorStop(0.22, `rgba(92, 245, 168, ${0.58 * life})`);
          g.addColorStop(0.5, `rgba(232, 255, 245, ${0.95 * life})`);
          g.addColorStop(0.78, `rgba(92, 245, 168, ${0.58 * life})`);
          g.addColorStop(1, 'rgba(60, 235, 165, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(minX, rs.coord - half, maxX - minX, rs.width);

          // Crackling high-voltage rail arcs
          ctx.strokeStyle = `rgba(235, 255, 248, ${0.9 * life})`;
          ctx.lineWidth = 2.6;
          for (let strand = -1; strand <= 1; strand += 2) {
            ctx.beginPath();
            for (let x = minX; x <= maxX; x += 48) {
              const jitter = Math.sin(x * 0.04 + t * 48 + strand * 3) * (half * 0.42);
              const y = rs.coord + strand * half * 0.25 + jitter;
              if (x === minX) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }
        } else {
          const g = ctx.createLinearGradient(rs.coord - half, 0, rs.coord + half, 0);
          g.addColorStop(0, 'rgba(60, 235, 165, 0)');
          g.addColorStop(0.22, `rgba(92, 245, 168, ${0.58 * life})`);
          g.addColorStop(0.5, `rgba(232, 255, 245, ${0.95 * life})`);
          g.addColorStop(0.78, `rgba(92, 245, 168, ${0.58 * life})`);
          g.addColorStop(1, 'rgba(60, 235, 165, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(rs.coord - half, minY, rs.width, maxY - minY);

          ctx.strokeStyle = `rgba(235, 255, 248, ${0.9 * life})`;
          ctx.lineWidth = 2.6;
          for (let strand = -1; strand <= 1; strand += 2) {
            ctx.beginPath();
            for (let y = minY; y <= maxY; y += 48) {
              const jitter = Math.sin(y * 0.04 + t * 48 + strand * 3) * (half * 0.42);
              const x = rs.coord + strand * half * 0.25 + jitter;
              if (y === minY) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    // 2. Ash Flats — Sweeping Desert Dust Squall Sand Ribbons
    if (state.sectorId === 'drift' && (env.windStrength > 0.02 || env.windPhase === 'warn')) {
      const intensity = env.windPhase === 'warn' ? 0.28 : env.windStrength;
      const inStill = state.player.inStillpoint;
      const spanW = viewHalfW * 2;
      const spanH = viewHalfH * 2;
      const speed = (inStill ? 110 : 540) * (0.45 + intensity * 0.65);
      const count = env.windPhase === 'warn' ? 16 : 36;
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < count; i++) {
        const seedX = ((i * 197.3) % 1000) / 1000;
        const seedY = ((i * 431.7) % 1000) / 1000;
        const rawX = (seedX * spanW + t * speed * env.windDirX) % spanW;
        const rawY = (seedY * spanH + t * speed * env.windDirY) % spanH;
        const wx = state.cameraX - viewHalfW + ((rawX + spanW) % spanW);
        const wy = state.cameraY - viewHalfH + ((rawY + spanH) % spanH);
        const len = (36 + (i % 4) * 20) * (0.55 + intensity * 0.55);
        ctx.strokeStyle = inStill
          ? `rgba(125, 220, 214, ${0.14 * intensity})`
          : i % 3 === 0
            ? `rgba(232, 198, 134, ${0.34 * intensity})`
            : `rgba(196, 168, 126, ${0.22 * intensity})`;
        ctx.lineWidth = i % 4 === 0 ? 2.2 : 1.3;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + env.windDirX * len, wy + env.windDirY * len);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawWindScreenHud(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    state: RenderState
  ): void {
    const env = state.sectorEnv;
    if (state.sectorId !== 'drift' || (env.windPhase === 'calm' && env.windStrength < 0.08)) return;
    const isWarn = env.windPhase === 'warn';
    const alpha = isWarn
      ? 0.55 + 0.35 * Math.sin(state.realTime * 11)
      : Math.min(0.88, env.windStrength * 0.9);
    const dirRight = env.windDirX >= 0;
    const label = isWarn
      ? dirRight
        ? 'SQUALL INCOMING ››'
        : '‹‹ SQUALL INCOMING'
      : state.player.inStillpoint
        ? 'FOCUS · WIND CUT'
        : dirRight
          ? 'DUST SQUALL ›››'
          : '‹‹‹ DUST SQUALL';

    ctx.save();
    ctx.globalAlpha = alpha;
    // Sit cleanly below iPhone notch + top HUD loadout rack
    const py = Math.min(h - 148 - this.safeInsets.bottom, 134 + this.safeInsets.top);
    ctx.font = '800 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = ctx.measureText(label).width;
    const bw = tw + 20;
    const bx = w * 0.5 - bw * 0.5;
    ctx.fillStyle = 'rgba(18, 16, 14, 0.72)';
    ctx.strokeStyle = state.player.inStillpoint ? 'rgba(69, 232, 216, 0.7)' : 'rgba(226, 178, 96, 0.72)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    traceRoundedRect(ctx, bx, py, bw, 22, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = state.player.inStillpoint ? '#82f5ea' : '#f0cf8c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w * 0.5, py + 11.5);
    ctx.restore();
  }

  private drawShockwaveRipples(ctx: CanvasRenderingContext2D, state: RenderState): void {
    for (const r of state.particles.ripples) {
      const t = Math.min(1, r.age / Math.max(0.01, r.duration));
      const fade = (1 - t) * (1 - t);
      if (fade <= 0.01 || r.radius <= 1) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // Wide feathered outer shock bloom
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = fade * 0.22;
      ctx.lineWidth = Math.max(4, (14 - t * 6));
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();

      // Volumetric core shockwave band
      ctx.globalAlpha = fade * 0.46;
      ctx.lineWidth = Math.max(1.8, (5.5 - t * 2.5));
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();

      // Hot luminous leading wavefront crest
      ctx.strokeStyle = '#fff5e2';
      ctx.globalAlpha = fade * 0.62;
      ctx.lineWidth = Math.max(0.9, 1.8 * (1 - t));
      ctx.beginPath();
      ctx.arc(r.x, r.y, Math.max(1, r.radius + 1), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawWorldNodes(ctx: CanvasRenderingContext2D, nodes: WorldNode[], realTime: number): void {
    for (const n of nodes) {
      ctx.save();
      ctx.translate(n.x, n.y);

      if (n.kind === 'overclock_ring') {
        // Feathered translucent tactical energy field + smooth radar sweep cone + compass ticks
        ctx.globalAlpha = 0.26;
        ctx.drawImage(sprites.get('glow_cyan'), -n.radius * 1.08, -n.radius * 1.08, n.radius * 2.16, n.radius * 2.16);
        ctx.globalAlpha = 1;

        ctx.save();
        ctx.rotate(realTime * 1.8);
        const sweep = ctx.createRadialGradient(0, 0, 4, 0, 0, n.radius);
        sweep.addColorStop(0, 'rgba(125, 235, 255, 0.26)');
        sweep.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = sweep;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, n.radius, 0, 0.72);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // 8 crisp tactical compass ticks marking exact buff radius (no raw dashed ring)
        ctx.strokeStyle = 'rgba(125, 235, 255, 0.68)';
        ctx.lineWidth = 1.6;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (n.radius - 6), Math.sin(a) * (n.radius - 6));
          ctx.lineTo(Math.cos(a) * n.radius, Math.sin(a) * n.radius);
          ctx.stroke();
        }

        const padArt = sprites.getArt('deploy_overclock_pad');
        if (padArt) {
          ctx.save();
          ctx.rotate(realTime * 0.35);
          ctx.globalAlpha = 0.92;
          const sz = n.radius * 1.7;
          ctx.drawImage(padArt, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }

        ctx.fillStyle = 'rgba(222, 255, 236, 0.94)';
        ctx.font = '800 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('2× FOCUS', 0, 4);
      } else if (n.kind === 'shrine') {
        const art = sprites.getNodeArt('shrine');
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.ellipse(5, 10, 22, 16, 0, 0, Math.PI * 2);
        ctx.fill();

        if (art) {
          ctx.drawImage(art, -30, -30, 60, 60);
        } else {
          ctx.fillStyle = '#2d2820';
          ctx.strokeStyle = '#e5b34c';
          ctx.lineWidth = 2;
          ctx.fillRect(-16, -16, 32, 32);
          ctx.strokeRect(-16, -16, 32, 32);
        }

        const pct = Math.max(0, n.hp / n.maxHp);
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(-20, 32, 40, 4);
        ctx.fillStyle = '#e5b34c';
        ctx.fillRect(-20, 32, 40 * pct, 4);
      } else if (n.kind === 'pact_altar' && n.pactId) {
        const pact = PACTS[n.pactId];
        // Painted 2-stage swirling dark-crimson blood-smoke ritual aura (no flat crimson circle!)
        const drewSeal = this.drawFxSequence(
          ctx,
          FX_PACT_SEAL,
          n.radius * 2.45,
          realTime * 1.4 + n.id * 0.37,
          realTime * 0.22,
          0.95,
          true
        );
        if (!drewSeal) {
          ctx.globalAlpha = 0.28;
          ctx.drawImage(sprites.get('glow_coral'), -n.radius, -n.radius, n.radius * 2, n.radius * 2);
          ctx.globalAlpha = 1;
        }

        // 4 subtle ground-anchored ritual boundary ticks showing exact activation footprint
        ctx.strokeStyle = pact.accent;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.6;
        for (let i = 0; i < 4; i++) {
          const a = i * (Math.PI * 0.5) + Math.PI * 0.25;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * (n.radius - 5), Math.sin(a) * (n.radius - 5));
          ctx.lineTo(Math.cos(a) * (n.radius + 2), Math.sin(a) * (n.radius + 2));
          ctx.stroke();
        }
        ctx.globalAlpha = 1;

        if (n.progress > 0.01) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(0, 0, n.radius + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * n.progress);
          ctx.stroke();
        }

        const art = sprites.getNodeArt('pact_altar');
        if (art) {
          ctx.drawImage(art, -26, -26, 52, 52);
        } else {
          ctx.fillStyle = '#261417';
          ctx.strokeStyle = pact.accent;
          ctx.fillRect(-10, -14, 20, 28);
          ctx.strokeRect(-10, -14, 20, 28);
        }

        ctx.textAlign = 'center';
        ctx.font = '700 9px "Chakra Petch", sans-serif';
        ctx.fillStyle = pact.accent;
        ctx.fillText(pact.name, 0, -n.radius - 14);
        ctx.fillStyle = '#ebe2d2';
        ctx.font = '700 8.5px "JetBrains Mono", monospace';
        ctx.fillText(pact.trade, 0, -n.radius - 4);
      }
      ctx.restore();
    }
  }

  private drawBossEnclosure(
    ctx: CanvasRenderingContext2D,
    enc: BossEnclosure,
    realTime: number
  ): void {
    const x = enc.cx - enc.halfW;
    const y = enc.cy - enc.halfH;
    const w = enc.halfW * 2;
    const h = enc.halfH * 2;
    const pulse = 0.65 + 0.35 * Math.sin(realTime * 7);

    ctx.save();
    ctx.strokeStyle =
      enc.warningTimer > 0
        ? `rgba(229, 179, 76, ${0.45 + pulse * 0.45})`
        : `rgba(227, 75, 66, ${0.62 + pulse * 0.3})`;
    ctx.lineWidth = enc.warningTimer > 0 ? 2 : 3;
    if (enc.warningTimer > 0) ctx.setLineDash([12, 8]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);

    const cLen = 22;
    ctx.strokeStyle = '#ebe7dc';
    ctx.lineWidth = 2.5;
    for (const [cx, cy, sx, sy] of [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x, y + h, 1, -1],
      [x + w, y + h, -1, -1]
    ]) {
      ctx.beginPath();
      ctx.moveTo(cx + sx * cLen, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + sy * cLen);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawHazards(ctx: CanvasRenderingContext2D, hazards: HazardZone[], realTime: number): void {
    for (const h of hazards) {
      if (h.kind === 'nova_wave' || h.kind === 'frost_burst') {
        // Chunky multi-layered arcade shockwave blast (dark ink contrast edge + energy band + radial spikes!)
        const t = Math.min(1, h.age / h.maxAge);
        const eased = 1 - Math.pow(1 - t, 2.5);
        const rad = 18 + ((h.maxRadius ?? 110) - 18) * eased;
        const fadeOut = 1 - t;
        ctx.save();
        ctx.translate(h.x, h.y);

        // Soft interior shock wash
        const wash = ctx.createRadialGradient(0, 0, rad * 0.55, 0, 0, rad);
        wash.addColorStop(0, 'rgba(0,0,0,0)');
        wash.addColorStop(0.84, h.color + '44');
        wash.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = fadeOut * 0.9;
        ctx.fillStyle = wash;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();

        // Soft luminous plasma shockband (no cartoon black border!)
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = h.color;
        ctx.globalAlpha = fadeOut * 0.55;
        ctx.lineWidth = (h.kind === 'frost_burst' ? 7 : 10) * fadeOut + 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = h.color;
        ctx.globalAlpha = fadeOut * 0.92;
        ctx.lineWidth = (h.kind === 'frost_burst' ? 3.8 : 5.2) * fadeOut + 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();

        // White-hot leading energy edge
        ctx.strokeStyle = '#fff9e8';
        ctx.globalAlpha = fadeOut * 0.88;
        ctx.lineWidth = Math.max(1.2, 2.4 * fadeOut);
        ctx.beginPath();
        ctx.arc(0, 0, rad - 1.5, 0, Math.PI * 2);
        ctx.stroke();

        // Radial jagged shock-teeth trailing behind the wavefront
        const spikes = h.kind === 'frost_burst' ? 10 : 12;
        ctx.strokeStyle = h.kind === 'frost_burst' ? '#dffaff' : '#ffe8a8';
        ctx.lineWidth = Math.max(1.2, 2.2 * fadeOut);
        ctx.globalAlpha = fadeOut * 0.75;
        for (let k = 0; k < spikes; k++) {
          const a = (k * Math.PI * 2) / spikes + h.id * 0.7;
          const rIn = Math.max(8, rad - (14 + (k % 2) * 8) * fadeOut);
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
          ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }

      const fade = Math.min(1, (h.maxAge - h.age) * 2);
      ctx.save();
      ctx.translate(h.x, h.y);

      if (h.kind === 'acid_pool') {
        // Direct 90-degree top-down stylized chemical swirl (F1 <-> F4 smooth liquid churn, rotation-invariant!)
        const breathe = 1 + Math.sin(realTime * 2.4 + h.id * 1.1) * 0.025;
        const size = h.radius * 2.24 * breathe;
        const churnAngle = h.id * 1.37 + Math.sin(realTime * 0.9 + h.id) * 0.14;

        ctx.globalAlpha = fade * (h.evolved ? 0.52 : 0.38);
        ctx.drawImage(sprites.get('glow_emerald'), -h.radius * 1.18, -h.radius * 1.18, h.radius * 2.36, h.radius * 2.36);

        ctx.globalAlpha = 1;
        const drew = this.drawFxSequence(
          ctx,
          FX_ACID_POOL,
          size,
          realTime * 1.15 + h.id * 0.67,
          churnAngle,
          fade * 0.96,
          true,
          true
        );
        if (!drew) {
          ctx.globalAlpha = fade * 0.45;
          ctx.fillStyle = '#4c9c2a';
          ctx.beginPath();
          ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
          ctx.fill();
        } else if (h.evolved) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = fade * (0.18 + 0.08 * Math.sin(realTime * 5 + h.id));
          ctx.drawImage(sprites.get('glow_emerald'), -h.radius * 0.92, -h.radius * 0.92, h.radius * 1.84, h.radius * 1.84);
          ctx.restore();
        }

        // Subtle rising caustic vapor specks
        for (let b = 0; b < 3; b++) {
          const life = (realTime * (0.65 + b * 0.14) + h.id * 0.37 + b * 0.33) % 1;
          const ba = b * 2.1 + h.id;
          const br = h.radius * (0.22 + (b % 3) * 0.22);
          const bx = Math.cos(ba) * br + Math.sin(realTime * 2.2 + b) * 3;
          const by = Math.sin(ba) * br - life * 18;
          ctx.fillStyle = h.evolved
            ? `rgba(204, 255, 118, ${fade * (1 - life) * 0.52})`
            : `rgba(170, 255, 92, ${fade * (1 - life) * 0.4})`;
          ctx.beginPath();
          ctx.arc(bx, by, 1.3 + (1 - life) * 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }

      if (h.kind === 'crater') {
        // 4-stage painted cracked basalt impact basin with pulsing magenta magma fissures
        const glowPulse = 0.26 + 0.1 * Math.sin(realTime * 3.8 + h.id);
        ctx.globalAlpha = fade * glowPulse;
        ctx.drawImage(sprites.get('glow_magenta'), -h.radius * 1.25, -h.radius * 1.25, h.radius * 2.5, h.radius * 2.5);

        ctx.globalAlpha = 1;
        const drew = this.drawFxSequence(
          ctx,
          FX_VOID_CRATER_PULSE,
          h.radius * 2.4,
          realTime * 2.1 + h.id * 0.53,
          (h.id % 4) * (Math.PI * 0.5),
          fade * 0.98,
          true
        );
        if (!drew) {
          ctx.globalAlpha = fade * 0.5;
          ctx.fillStyle = '#3b154d';
          ctx.beginPath();
          ctx.arc(0, 0, h.radius, 0, Math.PI * 2);
          ctx.fill();
        }

        // Tiny rising magenta magma embers
        for (let i = 0; i < 4; i++) {
          const life = (realTime * 0.9 + h.id * 0.29 + i * 0.26) % 1;
          const ang = i * 1.65 + h.id;
          const dist = h.radius * (0.18 + (i % 3) * 0.22);
          const sx = Math.cos(ang) * dist;
          const sy = Math.sin(ang) * dist - life * 20;
          ctx.fillStyle = `rgba(248, 175, 255, ${fade * (1 - life) * 0.78})`;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.4 * (1 - life * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }

      if (h.kind === 'singularity') {
        // 4-stage rotating painted magenta-lavender plasma accretion vortex + pitch-black event horizon
        const pulse = 1 + Math.sin(realTime * 4.2 + h.id) * 0.035;
        ctx.globalAlpha = fade * (h.evolved ? 0.55 : 0.4);
        ctx.drawImage(sprites.get('glow_magenta'), -h.radius * 1.22, -h.radius * 1.22, h.radius * 2.44, h.radius * 2.44);

        ctx.globalAlpha = 1;
        const drew = this.drawFxSequence(
          ctx,
          FX_SINGULARITY,
          h.radius * 2.4 * pulse,
          realTime * 2.8 + h.id * 0.41,
          realTime * 1.15 + h.id,
          fade * 0.98,
          true
        );
        if (!drew) {
          ctx.globalAlpha = fade * 0.85;
          ctx.fillStyle = '#09030f';
          ctx.beginPath();
          ctx.arc(0, 0, h.radius * 0.35, 0, Math.PI * 2);
          ctx.fill();
        } else if (h.evolved) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = fade * 0.22;
          ctx.drawImage(sprites.get('glow_magenta'), -h.radius * 0.95, -h.radius * 0.95, h.radius * 1.9, h.radius * 1.9);
          ctx.restore();
        }

        // Inward-spiraling debris motes pulled into the event horizon
        for (let i = 0; i < 5; i++) {
          const prog = (realTime * 0.85 + h.id * 0.23 + i * 0.2) % 1;
          const ang = i * 2.1 + h.id + prog * 3.8;
          const dist = (1 - prog) * h.radius * 0.95 + h.radius * 0.16;
          ctx.fillStyle = `rgba(248, 210, 255, ${fade * Math.sin(prog * Math.PI) * 0.78})`;
          ctx.beginPath();
          ctx.arc(Math.cos(ang) * dist, Math.sin(ang) * dist, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }

      // Chrono / Blink / Pulse Rifts — 4-stage painted jagged spacetime fracture
      const riftPulse = 1 + Math.sin(realTime * 5.2 + h.id) * 0.03;
      ctx.globalAlpha = fade * 0.38;
      ctx.drawImage(sprites.get('glow_cyan'), -h.radius * 1.15, -h.radius * 1.15, h.radius * 2.3, h.radius * 2.3);

      ctx.globalAlpha = 1;
      const drewRift = this.drawFxSequence(
        ctx,
        FX_CHRONO_RIFT_PULSE,
        h.radius * 2.18 * riftPulse,
        realTime * 2.6 + h.id * 0.59,
        (h.id * 0.9) % Math.PI,
        fade * 0.99,
        true
      );
      if (!drewRift) {
        ctx.globalAlpha = fade * 0.8;
        ctx.fillStyle = '#07131d';
        ctx.beginPath();
        ctx.arc(0, 0, h.radius * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawMeteorsAndDecoys(ctx: CanvasRenderingContext2D, state: RenderState): void {
    // Meteor Barrage: red-amber ground telegraph + incoming flaming painted warhead!
    const warheadArt = sprites.getArt('ord_mortar');
    for (const m of state.meteors) {
      const progress = 1 - Math.max(0, m.timer / Math.max(0.01, m.maxTimer));
      ctx.save();
      ctx.translate(m.x, m.y);

      // Feathered scorched thermal ground glow (zero flat concentric circles!)
      ctx.globalAlpha = 0.22 + progress * 0.48;
      ctx.drawImage(sprites.get('glow_coral'), -m.radius * 1.15, -m.radius * 1.15, m.radius * 2.3, m.radius * 2.3);
      ctx.globalAlpha = progress * 0.35;
      ctx.drawImage(sprites.get('glow_gold'), -m.radius * 0.72, -m.radius * 0.72, m.radius * 1.44, m.radius * 1.44);
      ctx.globalAlpha = 1;

      // 4 inward-closing military rangefinder corner brackets locking onto exact blast radius
      const lockR = m.radius * (1.26 - progress * 0.26);
      const arm = Math.max(9, m.radius * 0.24);
      const bracketColor = `rgba(255, ${Math.round(188 - progress * 98)}, 72, ${0.58 + progress * 0.4})`;
      for (let i = 0; i < 4; i++) {
        const a = i * (Math.PI * 0.5) + Math.PI * 0.25;
        ctx.save();
        ctx.translate(Math.cos(a) * lockR, Math.sin(a) * lockR);
        ctx.rotate(a);
        // Dark crisp backing stroke for high contrast on bright sectors
        ctx.strokeStyle = 'rgba(18, 10, 8, 0.78)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, -arm);
        ctx.lineTo(0, 0);
        ctx.lineTo(-arm, 0);
        ctx.stroke();
        // Hot orange-amber rangefinder bracket
        ctx.strokeStyle = bracketColor;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // Crisp tactical crosshair reticle tightening at impact center
      ctx.strokeStyle = `rgba(255, 232, 178, ${0.52 + progress * 0.45})`;
      ctx.lineWidth = 1.3;
      const c = 8 + (1 - progress) * 7;
      ctx.beginPath();
      ctx.moveTo(-c, 0); ctx.lineTo(-3, 0);
      ctx.moveTo(3, 0); ctx.lineTo(c, 0);
      ctx.moveTo(0, -c); ctx.lineTo(0, -3);
      ctx.moveTo(0, 3); ctx.lineTo(0, c);
      ctx.stroke();

      // Growing drop shadow beneath descending artillery warhead
      ctx.fillStyle = `rgba(0, 0, 0, ${0.18 + progress * 0.42})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, 8 + progress * 14, 5 + progress * 9, 0, 0, Math.PI * 2);
      ctx.fill();

      // Descending flaming artillery shell streaking from sky onto target!
      if (progress > 0.12) {
        const dropFrac = Math.pow(1 - progress, 1.55);
        const sx = dropFrac * 150;
        const sy = -dropFrac * 290;
        const streakAng = Math.atan2(-sy, -sx);

        // Fiery re-entry plume behind falling shell
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(streakAng);
        const tailLen = 36 + progress * 24;
        const flameG = ctx.createLinearGradient(-tailLen, 0, 10, 0);
        flameG.addColorStop(0, 'rgba(255, 92, 34, 0)');
        flameG.addColorStop(0.55, 'rgba(255, 146, 46, 0.78)');
        flameG.addColorStop(1, '#fff6cc');
        ctx.fillStyle = flameG;
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(-tailLen, -10);
        ctx.lineTo(-tailLen * 0.75, 0);
        ctx.lineTo(-tailLen, 10);
        ctx.closePath();
        ctx.fill();

        if (warheadArt) {
          ctx.rotate(Math.PI / 2);
          const sz = 28 + progress * 10;
          ctx.drawImage(warheadArt, -sz / 2, -sz / 2, sz, sz);
        }
        ctx.restore();
      }
      ctx.restore();
    }

    // Phantom Blink exploding phase-beacon decoys (painted deploy_blink_beacon.png + fuse countdown!)
    const beaconArt = sprites.getArt('deploy_blink_beacon');
    const beaconShadow = sprites.getShadow('deploy_blink_beacon');
    for (const d of state.decoys) {
      const progress = Math.min(1, d.age / d.maxAge);
      const pulse = 0.65 + 0.35 * Math.sin(state.realTime * (12 + progress * 24));
      ctx.save();
      ctx.translate(d.x, d.y);

      ctx.globalAlpha = 0.44 + progress * 0.36;
      ctx.drawImage(sprites.get('glow_magenta'), -38, -38, 76, 76);

      // Fuse countdown ring filling toward detonation
      ctx.globalAlpha = 0.32;
      ctx.strokeStyle = '#cf7dff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 27, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = progress > 0.72 ? '#ffe0f8' : '#cf7dff';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(0, 0, 27, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.stroke();

      const rot = -state.realTime * (1.2 + progress * 2.4);
      const sz = 36 * (0.96 + pulse * 0.08);
      if (beaconShadow) {
        ctx.save();
        ctx.translate(4, 7);
        ctx.rotate(rot);
        ctx.globalAlpha = 0.72;
        ctx.drawImage(beaconShadow, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }
      if (beaconArt) {
        ctx.save();
        ctx.rotate(rot);
        ctx.globalAlpha = 1;
        ctx.drawImage(beaconArt, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }

      // Glitch-pulse unstable holographic ring flicker right before detonation
      if (progress > 0.55) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = '#ff98ff';
        ctx.globalAlpha = (progress - 0.55) * 1.6 * pulse;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 14 + pulse * 8, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Phase Echo bespoke rotary defense turrets (uses painted turret_echo.png + laser sightline + muzzle flash!)
    const turretArt = sprites.getTurretEchoArt();
    const turretShadow = sprites.getTurretEchoShadow();
    for (const ec of state.echoes) {
      const fade = Math.min(1, (ec.maxAge - ec.age) * 2.2);
      const remain = Math.max(0, 1 - ec.age / ec.maxAge);
      const recoil = (ec.muzzleFlash ?? 0) * 3.2;

      // Subtle emerald targeting laser sightline toward locked hostile
      if (ec.targetX !== undefined && ec.targetY !== undefined) {
        ctx.save();
        ctx.strokeStyle = 'rgba(92, 214, 141, 0.34)';
        ctx.globalAlpha = fade;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(ec.x + Math.cos(ec.angle) * 16, ec.y + Math.sin(ec.angle) * 16);
        ctx.lineTo(ec.targetX, ec.targetY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(ec.x, ec.y);
      ctx.globalAlpha = fade;

      // Grounded stabilizer field & remaining-life arc
      ctx.drawImage(sprites.get('glow_emerald'), -26, -26, 52, 52);
      ctx.strokeStyle = 'rgba(92, 214, 141, 0.24)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#5cd68d';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * remain);
      ctx.stroke();

      // Grounded turret hover shadow
      const rot = ec.angle + Math.PI / 2;
      if (turretShadow) {
        ctx.save();
        ctx.translate(4, 7);
        ctx.rotate(rot);
        ctx.globalAlpha = fade * 0.7;
        ctx.drawImage(turretShadow, -22, -22, 44, 44);
        ctx.restore();
      }

      // Bespoke painted rotary defense turret sprite (kicks back slightly on shot!)
      ctx.save();
      ctx.rotate(rot);
      ctx.translate(0, recoil);
      if (turretArt) {
        ctx.drawImage(turretArt, -22, -22, 44, 44);
      } else {
        ctx.fillStyle = '#2d3632';
        ctx.strokeStyle = '#5cd68d';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // Crisp twin-barrel muzzle flash glow!
      if ((ec.muzzleFlash ?? 0) > 0.08) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = ec.muzzleFlash * fade;
        for (const bx of [-4.5, 4.5]) {
          const mg = ctx.createRadialGradient(bx, -21, 0.5, bx, -21, 8.5);
          mg.addColorStop(0, '#ffffff');
          mg.addColorStop(0.45, '#5cd68d');
          mg.addColorStop(1, 'rgba(92,214,141,0)');
          ctx.fillStyle = mg;
          ctx.beginPath();
          ctx.arc(bx, -21, 8.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      ctx.restore();
    }

    // Wake Mines: painted 6-prong industrial proximity mines with sensor sweep pulse
    const mineArt = sprites.getArt('deploy_mine');
    const mineShadow = sprites.getShadow('deploy_mine');
    for (const m of state.mines) {
      const blink = 0.55 + 0.45 * Math.sin(state.realTime * 14 + m.id);
      const sweep = (state.realTime * 1.4 + m.id * 0.31) % 1;
      const rot = state.realTime * (m.armed ? 0.75 : 0.3) + m.id;
      ctx.save();
      ctx.translate(m.x, m.y);

      if (m.armed) {
        ctx.strokeStyle = `rgba(224, 99, 43, ${(1 - sweep) * 0.48})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 12 + sweep * (m.radius * 0.52), 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.strokeStyle = m.armed ? `rgba(224, 99, 43, ${0.24 + blink * 0.22})` : 'rgba(224, 178, 74, 0.22)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, m.radius * 0.54, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const sz = 28;
      if (mineShadow) {
        ctx.save();
        ctx.translate(3.5, 6);
        ctx.rotate(rot);
        ctx.globalAlpha = 0.7;
        ctx.drawImage(mineShadow, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }
      if (mineArt) {
        ctx.save();
        ctx.rotate(rot);
        ctx.drawImage(mineArt, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }

      // Armed glowing core pulse (friendly warm amber-gold, distinct from hostile red shots)
      if (m.armed) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.28 + blink * 0.3;
        ctx.drawImage(sprites.get('glow_gold'), -15, -15, 30, 30);
      }
      ctx.restore();
    }
  }

  private drawMissileLockReticles(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const counts = new Map<number, number>();
    for (const id of state.player.missileLocks) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    for (const [id, cnt] of counts) {
      const e = state.enemies.find((x) => x.id === id && x.hp > 0);
      if (!e) continue;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(state.realTime * 2.5);
      const r = e.radius + 10;
      ctx.strokeStyle = '#ff7b47';
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(r - 5, -r);
        ctx.lineTo(r, -r);
        ctx.lineTo(r, -r + 5);
        ctx.stroke();
      }
      if (cnt > 1) {
        ctx.rotate(-state.realTime * 2.5);
        ctx.fillStyle = '#f6c453';
        ctx.font = '800 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`×${cnt}`, 0, -r - 4);
      }
      ctx.restore();
    }
  }

  private drawPylons(
    ctx: CanvasRenderingContext2D,
    pylons: RailPylon[],
    enemies: Enemy[],
    realTime: number
  ): void {
    const pylonArt = sprites.getArt('deploy_rail_pylon');
    const pylonShadow = sprites.getShadow('deploy_rail_pylon');
    for (const py of pylons) {
      const pulse = 0.72 + 0.28 * Math.sin(realTime * 9 + py.id);
      const accent = py.evolved ? '#45e8d8' : '#e5b34c';
      const tgt = findNearestEnemy(py.x, py.y, enemies, 460, true);
      const rot = tgt ? Math.atan2(tgt.y - py.y, tgt.x - py.x) + Math.PI / 2 : 0;

      ctx.save();
      ctx.translate(py.x, py.y);

      // Soft energy base glow + rotating induction ring
      ctx.globalAlpha = 0.36 + pulse * 0.24;
      ctx.drawImage(sprites.get(py.evolved ? 'glow_cyan' : 'glow_gold'), -26, -26, 52, 52);
      ctx.globalAlpha = 1;

      ctx.save();
      ctx.rotate(realTime * 2.2 + py.id);
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1.6;
      for (let k = 0; k < 2; k++) {
        ctx.beginPath();
        ctx.arc(0, 0, 19, k * Math.PI, k * Math.PI + 1.15);
        ctx.stroke();
      }
      ctx.restore();

      const sz = 40;
      if (pylonShadow) {
        ctx.save();
        ctx.translate(4, 7);
        ctx.rotate(rot);
        ctx.globalAlpha = 0.72;
        ctx.drawImage(pylonShadow, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }
      if (pylonArt) {
        ctx.save();
        ctx.rotate(rot);
        ctx.drawImage(pylonArt, -sz / 2, -sz / 2, sz, sz);
        if (py.evolved) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.45 + pulse * 0.3;
          ctx.fillStyle = '#45e8d8';
          ctx.beginPath();
          ctx.arc(0, -3, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else {
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(0, 0, 9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawPickups(ctx: CanvasRenderingContext2D, pickups: Pickup[], realTime: number): void {
    const medArt = sprites.getArt('pickup_medkit');
    const medShadow = sprites.getShadow('pickup_medkit');
    const chestArt = sprites.getArt('pickup_relic_chest');
    const chestShadow = sprites.getShadow('pickup_relic_chest');
    const podArt = sprites.getArt('pickup_drop_pod');
    const podShadow = sprites.getShadow('pickup_drop_pod');
    const magArt = sprites.getArt('pickup_magnet');
    const magShadow = sprites.getShadow('pickup_magnet');
    const cellArt = sprites.getArt('pickup_xp_cell');
    const shardArt = sprites.getArt('icon_shard');

    for (const p of pickups) {
      const bob = Math.sin(realTime * 5.5 + p.id) * 1.8;
      if (p.kind === 'drop_pod') {
        const pulse = 0.5 + 0.5 * Math.sin(realTime * 6.5 + p.id);
        const dropSettle = p.age < 0.32 ? (1 - p.age / 0.32) * -18 : 0;
        const py = p.y + bob * 0.7 + dropSettle;
        ctx.save();
        // Grounded cyan/gold tactical drop-zone telemetry beacon ring
        ctx.strokeStyle = `rgba(82, 214, 232, ${0.38 + pulse * 0.32})`;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 26 + pulse * 3.5, realTime * 1.4, realTime * 1.4 + Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = 'rgba(240, 184, 78, 0.55)';
        ctx.lineWidth = 1.4;
        for (let k = 0; k < 4; k++) {
          const a = realTime * 0.9 + (k * Math.PI) / 2;
          const rIn = 21;
          const rOut = 27;
          ctx.beginPath();
          ctx.moveTo(p.x + Math.cos(a) * rIn, p.y + Math.sin(a) * rIn);
          ctx.lineTo(p.x + Math.cos(a) * rOut, p.y + Math.sin(a) * rOut);
          ctx.stroke();
        }

        ctx.globalAlpha = 0.42 + pulse * 0.22;
        ctx.drawImage(sprites.get('glow_cyan'), p.x - 30, py - 30, 60, 60);
        ctx.globalAlpha = 1;

        if (podShadow) {
          ctx.globalAlpha = 0.72;
          ctx.drawImage(podShadow, p.x - 19, p.y - 13, 42, 42);
          ctx.globalAlpha = 1;
        }
        if (podArt) {
          ctx.drawImage(podArt, p.x - 21, py - 21, 42, 42);
        } else {
          ctx.drawImage(sprites.get('pickup_chest'), p.x - 18, py - 18, 36, 36);
        }
        ctx.restore();
        continue;
      }
      if (p.kind === 'heal' && medArt) {
        if (medShadow) ctx.drawImage(medShadow, p.x - 14, p.y - 11 + bob, 32, 32);
        ctx.drawImage(medArt, p.x - 16, p.y - 16 + bob, 32, 32);
        continue;
      }
      if (p.kind === 'chest' && chestArt) {
        ctx.save();
        ctx.globalAlpha = 0.45 + 0.2 * Math.sin(realTime * 6 + p.id);
        ctx.drawImage(sprites.get('glow_gold'), p.x - 26, p.y - 26 + bob, 52, 52);
        ctx.restore();
        if (chestShadow) ctx.drawImage(chestShadow, p.x - 17, p.y - 13 + bob, 38, 38);
        ctx.drawImage(chestArt, p.x - 19, p.y - 19 + bob, 38, 38);
        continue;
      }
      if (p.kind === 'magnet' && magArt) {
        if (magShadow) ctx.drawImage(magShadow, p.x - 14, p.y - 11 + bob, 32, 32);
        ctx.drawImage(magArt, p.x - 16, p.y - 16 + bob, 32, 32);
        continue;
      }
      if (p.kind === 'shard' && shardArt) {
        ctx.drawImage(shardArt, p.x - 11, p.y - 11 + bob, 22, 22);
        continue;
      }
      if ((p.kind === 'xp_small' || p.kind === 'xp_mid' || p.kind === 'xp_large') && cellArt) {
        const sz = p.kind === 'xp_large' ? 25 : p.kind === 'xp_mid' ? 20 : 15;
        ctx.drawImage(cellArt, p.x - sz / 2, p.y - sz / 2 + bob, sz, sz);
        continue;
      }

      let key: Parameters<typeof sprites.get>[0] = 'xp_small';
      let size = 16;
      if (p.kind === 'xp_mid') {
        key = 'xp_mid';
        size = 21;
      } else if (p.kind === 'xp_large') {
        key = 'xp_large';
        size = 27;
      } else if (p.kind === 'heal') {
        key = 'pickup_heal';
        size = 28;
      } else if (p.kind === 'blood_cell') {
        key = 'pickup_blood';
        size = 26;
      } else if (p.kind === 'shard') {
        key = 'pickup_shard';
        size = 26;
      } else if (p.kind === 'magnet') {
        key = 'pickup_magnet';
        size = 28;
      } else if (p.kind === 'chest') {
        key = 'pickup_chest';
        size = 34;
      }
      ctx.drawImage(sprites.get(key), p.x - size / 2, p.y - size / 2 + bob, size, size);
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, state: RenderState, skin: SkinDef): void {
    const { player, vesselId, coating, realTime } = state;
    const blend = player.stillpointBlend;
    const chargeRatio = Math.max(0, Math.min(1, player.kineticCharge / player.maxKineticCharge));
    const coreReady = player.coreCooldown <= 0 && player.kineticCharge >= 16;
    const auraOuter = state.auraOuter;
    const auraInner = state.auraInner;

    // 1. Rolled Thruster Exhaust wake (8 distinct geometric trail styles + seed/wear)
    drawEffectTrailWake(ctx, player.trail, state.trailItem, realTime);

    ctx.save();
    ctx.translate(player.x, player.y);

    // 2. Rolled Stillpoint Aura (only visible while slowed!) + Surge glow
    if (player.surgeTimer > 0) {
      ctx.save();
      ctx.globalAlpha = 0.52;
      ctx.drawImage(sprites.get('glow_gold'), -46, -46, 92, 92);
      ctx.restore();
    }

    if (blend > 0.08) {
      const auraR = state.coreId === 'siphon' ? 68 : state.coreId === 'aegis_dome' ? 58 : 46;
      const coreTint =
        state.coreId === 'siphon'
          ? '#e08538'
          : state.coreId === 'berserk'
            ? '#d94842'
            : state.coreId === 'overclock'
              ? '#e2a93b'
              : state.coreId === 'singularity_lance'
                ? '#ff7b47'
                : undefined;
      drawEffectStillpointAura(ctx, state.auraItem, auraR, blend, realTime, coreTint);

      // Rail Collapse Core: show charging directional beam sightline aimed at nearest boss/elite!
      if (state.coreId === 'singularity_lance' && player.railChargeTime > 0.02) {
        const chargePct = Math.min(1, player.railChargeTime / 1.1);
        const tgt = findNearestEnemy(player.x, player.y, state.enemies, 680, true);
        const aimAng = tgt ? Math.atan2(tgt.y - player.y, tgt.x - player.x) : player.facingAngle;
        ctx.save();
        ctx.strokeStyle = chargePct >= 0.85 ? '#fff2cc' : '#ff7b47';
        ctx.globalAlpha = 0.35 + chargePct * 0.55;
        ctx.lineWidth = 1.5 + chargePct * 6;
        ctx.setLineDash([12, 8]);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(aimAng) * 680, Math.sin(aimAng) * 680);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // 3. Single Clean Diegetic Focus Ring (pulses hazard-red when Reactor Stalled!)
    const ringR = 28 + blend * 4;
    if (player.stallTimer > 0) {
      const stallRatio = Math.max(
        0,
        Math.min(1, player.stallTimer / Math.max(0.1, player.stallMaxTimer))
      );
      const flash = 0.55 + 0.45 * Math.sin(realTime * 24);
      ctx.strokeStyle = 'rgba(255, 86, 64, 0.22)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 86, 64, ${0.45 + flash * 0.5})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * stallRatio);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = 'rgba(235, 231, 220, 0.14)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.stroke();

      if (chargeRatio > 0.01) {
        ctx.strokeStyle =
          player.freeFocusTimer > 0
            ? '#7bf7ff'
            : blend > 0.25
              ? auraInner
              : coreReady
                ? auraOuter
                : 'rgba(235,231,220,0.45)';
        ctx.lineWidth = coreReady ? 2.8 : 2.1;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * chargeRatio);
        ctx.stroke();
      }
    }

    const shipArt = sprites.getCoatedShipArt(vesselId, coating);
    const shipShadow = sprites.getShipShadow(vesselId);
    const shipSize =
      vesselId === 'aegis' || vesselId === 'nova' || vesselId === 'pyre' || vesselId === 'bastion'
        ? 50
        : 48;
    const rot = player.facingAngle + Math.PI / 2; // PNGs point straight UP (-PI/2)

    // 5. Exact Silhouette Grounded Hover Shadow!
    if (shipShadow) {
      ctx.save();
      ctx.translate(7, 12);
      ctx.rotate(rot);
      ctx.drawImage(shipShadow, -shipSize / 2, -shipSize / 2, shipSize, shipSize);
      ctx.restore();
    }

    // 6. Rendered Hover-Rig Sprite (with baked hull pattern & float wear!) + Rolled Thruster Plume!
    ctx.save();
    ctx.rotate(rot);
    const invulnBlink = (player.invulnTimer > 0 || player.hitInvulnTimer > 0) && Math.floor(realTime * 22) % 2 === 0;
    ctx.globalAlpha = invulnBlink ? 0.35 : 1 - blend * 0.42;

    if (Math.hypot(player.vx, player.vy) > 20 && !player.inStillpoint) {
      drawEffectThrusterPlume(ctx, vesselId, state.trailItem, realTime, 1);
    }

    if (shipArt) {
      ctx.drawImage(shipArt, -shipSize / 2, -shipSize / 2, shipSize, shipSize);
      if (player.hitFlash > 0.15) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = player.hitFlash * 0.55;
        ctx.drawImage(shipArt, -shipSize / 2, -shipSize / 2, shipSize, shipSize);
      }
    } else {
      ctx.fillStyle = skin.hullFill;
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(13, 14);
      ctx.lineTo(0, 8);
      ctx.lineTo(-13, 14);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 7. Pinpoint Core Hitbox (illuminates crisply in Stillpoint!)
    if (blend > 0.12) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, blend * 1.2);
      const coreR = 4.6;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -coreR * 1.45);
      ctx.lineTo(coreR * 1.45, 0);
      ctx.lineTo(0, coreR * 1.45);
      ctx.lineTo(-coreR * 1.45, 0);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = auraOuter;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 8.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawPlayerHealthBar(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const { player, realTime } = state;
    const blend = player.stillpointBlend;
    const hpRatio = Math.max(0, Math.min(1, player.hp / Math.max(1, player.maxHp)));
    const totalShield = Math.max(0, player.shield + player.kineticOvershield);
    const maxShieldTotal = Math.max(
      1,
      player.maxShield + (player.modules.includes('kinetic_shield') ? 18 : 0)
    );
    const shieldRatio = totalShield > 0 ? Math.max(0, Math.min(1, totalShield / maxShieldTotal)) : 0;
    const hasShieldStrip = totalShield > 0.25;

    const barW = 46;
    const hpH = 4.5;
    const shH = hasShieldStrip ? 2.5 : 0;
    const gap = hasShieldStrip ? 1 : 0;
    const totalH = hpH + shH + gap;
    const bx = player.x - barW / 2;
    const by = player.y + 37 + blend * 4;

    ctx.save();
    // Dark gunmetal recessed housing + warm oxidized rim
    ctx.fillStyle = 'rgba(11, 10, 8, 0.88)';
    ctx.fillRect(bx - 1.5, by - 1.5, barW + 3, totalH + 3);
    ctx.strokeStyle =
      hpRatio <= 0.3
        ? `rgba(255, 92, 71, ${0.55 + 0.35 * Math.sin(realTime * 14)})`
        : 'rgba(236, 227, 211, 0.32)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx - 1.5, by - 1.5, barW + 3, totalH + 3);

    // Shield + overshield strip perched cleanly above Hull track when active
    let hpY = by;
    if (hasShieldStrip) {
      ctx.fillStyle = 'rgba(28, 36, 42, 0.9)';
      ctx.fillRect(bx, by, barW, shH);
      ctx.fillStyle = '#9be0f8';
      ctx.fillRect(bx, by, barW * shieldRatio, shH);
      hpY = by + shH + gap;
    }

    // Hull integrity bar
    ctx.fillStyle = 'rgba(32, 18, 16, 0.92)';
    ctx.fillRect(bx, hpY, barW, hpH);
    if (hpRatio > 0) {
      const lowPulse = hpRatio <= 0.3 ? 0.5 + 0.5 * Math.sin(realTime * 14) : 0;
      ctx.fillStyle =
        player.hitFlash > 0.28
          ? '#f5efe2'
          : hpRatio <= 0.3
            ? lowPulse > 0.5
              ? '#ff6148'
              : '#c73228'
            : '#df4b42';
      ctx.fillRect(bx, hpY, barW * hpRatio, hpH);
    }
    ctx.restore();
  }

  private drawOrbitalWeapons(ctx: CanvasRenderingContext2D, state: RenderState): void {
    // 1. Halo Sawblades: painted industrial rotary saw-discs with silhouette shadow
    const bladeArt = sprites.getArt('deploy_halo_blade');
    const bladeShadow = sprites.getShadow('deploy_halo_blade');
    const blades = getHaloBladesPositions(state.player);
    for (const b of blades) {
      const edgeCol = b.evolved ? '#f5c84c' : '#4effb4';
      const spin = b.angle * 6.5;
      const sz = b.radius * 2.55;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.globalAlpha = b.isStillpoint ? 0.58 : 0.36;
      ctx.drawImage(
        sprites.get(b.evolved ? 'glow_gold' : 'glow_emerald'),
        -b.radius * 1.9,
        -b.radius * 1.9,
        b.radius * 3.8,
        b.radius * 3.8
      );
      ctx.globalAlpha = 1;

      if (bladeShadow) {
        ctx.save();
        ctx.translate(3.5, 6);
        ctx.rotate(spin);
        ctx.globalAlpha = 0.65;
        ctx.drawImage(bladeShadow, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }

      if (bladeArt) {
        ctx.save();
        ctx.rotate(spin);
        ctx.drawImage(bladeArt, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }

      // Crisp spinning energy slash ring during Stillpoint or Evolution
      if (b.isStillpoint || b.evolved) {
        ctx.strokeStyle = edgeCol;
        ctx.globalAlpha = b.isStillpoint ? 0.72 : 0.45;
        ctx.lineWidth = b.isStillpoint ? 2.2 : 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, b.radius * 1.15, spin, spin + Math.PI * 0.85);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Prism Drones: agile autonomous wingman interceptors with swoop trails, target tracking & firing recoil
    const droneArt = sprites.getArt('deploy_prism_drone');
    const droneShadow = sprites.getShadow('deploy_prism_drone');
    const drones = getPrismDronePositions(state.player);
    for (const d of drones) {
      const rot = d.angle + Math.PI / 2;
      const sz = d.evolved ? 30 : 26;
      const flameCol = d.evolved ? '#f6c453' : '#45e8d8';
      const spd = Math.hypot(d.vx, d.vy);

      // Sleek tapered plasma contrail behind swooping wingmen
      if (d.trail.length >= 2) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let ti = 1; ti < d.trail.length; ti++) {
          const frac = ti / d.trail.length;
          ctx.strokeStyle = flameCol;
          ctx.globalAlpha = frac * 0.38;
          ctx.lineWidth = 1.2 + frac * 2.4;
          ctx.beginPath();
          ctx.moveTo(d.trail[ti - 1].x, d.trail[ti - 1].y);
          ctx.lineTo(d.trail[ti].x, d.trail[ti].y);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.save();
      ctx.translate(d.x, d.y);

      if (droneShadow) {
        ctx.save();
        ctx.translate(4, 7);
        ctx.rotate(rot);
        ctx.globalAlpha = 0.65;
        ctx.drawImage(droneShadow, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }

      ctx.rotate(rot);
      // Subtle aerodynamic banking roll when strafing perpendicular to aim nose
      const lateralSpeed = -Math.sin(d.angle) * d.vx + Math.cos(d.angle) * d.vy;
      const bankScaleX = 1 - Math.min(0.18, Math.abs(lateralSpeed) / 1400);
      ctx.scale(bankScaleX, 1);

      // Dynamic velocity-stretched thruster jet at rear
      const flameLen = Math.min(11, 4.6 + spd * 0.018);
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = flameCol;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      ctx.ellipse(0, sz * 0.42 + flameLen * 0.25, 2.4, flameLen, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;

      if (droneArt) {
        ctx.drawImage(droneArt, -sz / 2, -sz / 2, sz, sz);
      }

      // Crisp muzzle flash flare at drone nose on shot release
      if (d.muzzleFlash > 0.05) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = d.evolved ? '#fff1b8' : '#b8fbff';
        ctx.globalAlpha = d.muzzleFlash * 0.92;
        ctx.beginPath();
        ctx.arc(0, -sz * 0.44, 3.2 + d.muzzleFlash * 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = flameCol;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -sz * 0.44);
        ctx.lineTo(0, -sz * 0.44 - 7 * d.muzzleFlash);
        ctx.stroke();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }

    // 3. Gravity Flail: forged dark-inked heavy chain + painted spiked gravity mace head
    const flailArt = sprites.getArt('deploy_grav_flail');
    const flailShadow = sprites.getShadow('deploy_grav_flail');
    const flails = getGravityFlailPositions(state.player);
    for (const f of flails) {
      const accent = f.evolved ? '#f5d256' : '#f08a38';
      const dx = f.x - state.player.x;
      const dy = f.y - state.player.y;
      const dist = Math.hypot(dx, dy) || 1;
      const chainAng = Math.atan2(dy, dx);
      const perpX = -dy / dist;
      const perpY = dx / dist;

      ctx.save();
      // Kinetic swing arc blur behind the mace
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = f.radius * 0.72;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(state.player.x, state.player.y, dist, chainAng - 0.54, chainAng);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Interlocking dark-inked forged gunmetal & bronze chain links
      const linkCount = Math.max(5, Math.floor(dist / 13));
      for (let i = 1; i < linkCount; i++) {
        const t = i / linkCount;
        const bow = Math.sin(t * Math.PI) * -9;
        const lx = state.player.x + dx * t + perpX * bow;
        const ly = state.player.y + dy * t + perpY * bow;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(chainAng + Math.cos(t * Math.PI) * -0.16);
        const isBronze = i % 2 === 0;
        ctx.strokeStyle = '#121110';
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.ellipse(0, 0, 5.5, isBronze ? 3.1 : 2.3, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = isBronze ? '#b89452' : '#7d8286';
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.ellipse(0, 0, 5.5, isBronze ? 3.1 : 2.3, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const sz = f.radius * 2.55;
      const spin = f.angle * 3.6;
      if (flailShadow) {
        ctx.save();
        ctx.translate(f.x + 5, f.y + 8);
        ctx.rotate(spin);
        ctx.globalAlpha = 0.72;
        ctx.drawImage(flailShadow, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }

      ctx.translate(f.x, f.y);
      ctx.globalAlpha = 0.48;
      ctx.drawImage(sprites.get('glow_gold'), -f.radius * 1.9, -f.radius * 1.9, f.radius * 3.8, f.radius * 3.8);
      ctx.globalAlpha = 1;

      if (flailArt) {
        ctx.rotate(spin);
        ctx.drawImage(flailArt, -sz / 2, -sz / 2, sz, sz);
      }
      ctx.restore();
    }
  }

  private drawEnemies(ctx: CanvasRenderingContext2D, enemies: Enemy[], realTime: number): void {
    for (const e of enemies) {
      if (e.hp <= 0) continue;
      if (e.isBoss) {
        this.drawBoss(ctx, e, realTime);
        continue;
      }

      const art = e.isElite
        ? sprites.getEliteEnemyArt(e.kind, e.elitePattern ?? 0) ?? sprites.getEnemyArt(e.kind)
        : sprites.getEnemyArt(e.kind);
      const shadow = sprites.getEnemyShadow(e.kind);
      const scaleRecoil = 1 + e.hitFlash * 0.14;
      const drawSize = e.radius * 2.85 * scaleRecoil;
      const rot = e.angle + Math.PI / 2;

      // Exact Silhouette Grounded Shadow
      if (shadow) {
        ctx.save();
        ctx.translate(e.x + 5, e.y + 9);
        ctx.rotate(rot);
        ctx.drawImage(shadow, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(e.x, e.y);

      if (e.isElite) {
        const pulse = 0.3 + 0.09 * Math.sin(realTime * 5.2 + e.id);
        ctx.globalAlpha = pulse;
        ctx.drawImage(
          sprites.get('glow_gold'),
          -e.radius * 1.95,
          -e.radius * 1.95,
          e.radius * 3.9,
          e.radius * 3.9
        );
        ctx.globalAlpha = 1;
      } else if (e.kind === 'hauler') {
        // Warm golden reactor aura + trailing gold shard glitter motes (zero dashed ring!)
        ctx.globalAlpha = 0.34 + 0.08 * Math.sin(realTime * 6 + e.id);
        ctx.drawImage(
          sprites.get('glow_gold'),
          -e.radius * 1.9,
          -e.radius * 1.9,
          e.radius * 3.8,
          e.radius * 3.8
        );
        ctx.globalAlpha = 1;
        const backX = -Math.cos(e.angle);
        const backY = -Math.sin(e.angle);
        const perpX = -backY;
        const perpY = backX;
        for (let i = 0; i < 6; i++) {
          const prog = (realTime * 0.9 + e.id * 0.21 + i * 0.17) % 1;
          const drift = prog * e.radius * 2.2 + e.radius * 0.35;
          const spread = Math.sin(i * 4.1 + e.id) * e.radius * 0.65;
          const gx = backX * drift + perpX * spread;
          const gy = backY * drift + perpY * spread;
          const a = Math.sin(prog * Math.PI) * 0.88;
          ctx.fillStyle = i % 2 ? `rgba(255, 240, 175, ${a})` : `rgba(251, 191, 36, ${a})`;
          ctx.save();
          ctx.translate(gx, gy);
          ctx.rotate(realTime * 3.2 + i);
          ctx.fillRect(-1.8, -1.8, 3.6, 3.6);
          ctx.restore();
        }
      }

      if (e.corrodeTimer && e.corrodeTimer > 0) {
        ctx.globalAlpha = 0.24;
        ctx.drawImage(
          sprites.get('glow_emerald'),
          -e.radius * 1.7,
          -e.radius * 1.7,
          e.radius * 3.4,
          e.radius * 3.4
        );
        ctx.globalAlpha = 1;
      }
      if (e.chillTimer && e.chillTimer > 0) {
        ctx.globalAlpha = 0.24;
        ctx.drawImage(
          sprites.get('glow_cyan'),
          -e.radius * 1.7,
          -e.radius * 1.7,
          e.radius * 3.4,
          e.radius * 3.4
        );
        ctx.globalAlpha = 1;
      }

      const stunJitterX = e.stunTimer && e.stunTimer > 0 ? Math.sin(realTime * 48 + e.id) * 1.1 : 0;
      const stunJitterY = e.stunTimer && e.stunTimer > 0 ? Math.cos(realTime * 53 + e.id) * 0.9 : 0;

      if (art) {
        ctx.save();
        ctx.translate(stunJitterX, stunJitterY);
        ctx.rotate(rot);
        ctx.drawImage(art, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
        if (e.hitFlash > 0.15) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = e.hitFlash * 0.55;
          ctx.drawImage(art, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
        }
        ctx.restore();
      } else {
        ctx.fillStyle = e.accent;
        ctx.beginPath();
        ctx.arc(stunJitterX, stunJitterY, e.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Painted multi-frame AI status overlays hugging an open center (zero flat vector rings!)
      const overlaySize = drawSize * 2.08;

      if (e.chillTimer && e.chillTimer > 0) {
        const drew = this.drawFxSequence(
          ctx,
          FX_STATUS_CHILL,
          overlaySize,
          realTime * 2.8 + e.id * 0.71,
          0,
          0.95,
          true
        );
        if (!drew) {
          ctx.strokeStyle = '#7ee8ff';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, e.radius + 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (e.corrodeTimer && e.corrodeTimer > 0) {
        const drew = this.drawFxSequence(
          ctx,
          FX_STATUS_CORRODE,
          overlaySize,
          realTime * 4.2 + e.id * 0.59,
          0,
          0.95,
          false
        );
        if (!drew) {
          ctx.strokeStyle = '#78d65c';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, e.radius + 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (e.primedTimer && e.primedTimer > 0) {
        const pPulse = 1 + Math.sin(realTime * 8.5 + e.id) * 0.04;
        ctx.save();
        ctx.translate(0, -drawSize * 0.05);
        const drew = this.drawFxSequence(
          ctx,
          FX_STATUS_VOLATILE,
          overlaySize * 0.98 * pPulse,
          realTime * 3.8 + e.id * 0.43,
          0,
          0.97,
          true
        );
        ctx.restore();
        if (!drew) {
          ctx.strokeStyle = '#e05fa8';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(0, 0, e.radius + 6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      if (e.catalystMark && e.catalystMark > 0) {
        const drew = this.drawFxSequence(
          ctx,
          FX_STATUS_CATALYST,
          overlaySize * 1.04,
          realTime * 2.8 + e.id * 0.63,
          realTime * 1.45 + e.id,
          0.97,
          true
        );
        if (!drew) {
          ctx.strokeStyle = '#ff66cc';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, e.radius + 7, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (e.stunTimer && e.stunTimer > 0) {
        const drew = this.drawFxSequence(
          ctx,
          FX_STATUS_STUN,
          overlaySize * 1.04,
          realTime * 10.5 + e.id * 0.89,
          0,
          0.98,
          false
        );
        if (!drew) {
          ctx.strokeStyle = '#82c4e8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, e.radius + 4, realTime * 9, realTime * 9 + Math.PI * 1.1);
          ctx.stroke();
        }
      }

      if (e.isElite) {
        // Rotating 4-bracket commander target lock (distinct from flat status rings)
        const lockR = e.radius + 7.5;
        const spin = realTime * 0.85 + e.id * 0.7;
        ctx.save();
        ctx.rotate(spin);
        ctx.strokeStyle = e.elitePattern === 1 ? '#ff7b47' : '#f2be4a';
        ctx.lineWidth = 2.0;
        for (let k = 0; k < 4; k++) {
          const a0 = k * (Math.PI / 2) - 0.28;
          const a1 = k * (Math.PI / 2) + 0.28;
          ctx.beginPath();
          ctx.arc(0, 0, lockR, a0, a1);
          ctx.stroke();
          // Outward tactical chevron tick at each quadrant apex
          const ma = k * (Math.PI / 2);
          ctx.beginPath();
          ctx.moveTo(Math.cos(ma) * (lockR - 0.5), Math.sin(ma) * (lockR - 0.5));
          ctx.lineTo(Math.cos(ma) * (lockR + 4.2), Math.sin(ma) * (lockR + 4.2));
          ctx.stroke();
        }
        ctx.restore();

        // Tactical Elite Nameplate (Skull emblem + unit designation) & framed HP bar
        const bw = Math.max(44, e.radius * 2.35);
        const ratio = Math.max(0, Math.min(1, e.hp / Math.max(1, e.maxHp)));
        const barY = e.radius + 17;
        const barH = 4.5;

        const labelText = e.eliteLabel ?? 'ELITE';
        const skullSz = 12;
        ctx.font = '800 8px "JetBrains Mono", monospace';
        const textW = ctx.measureText(labelText).width;
        const headerW = skullSz + 3 + textW;
        const headerX = -headerW / 2;
        const headerY = e.radius + 11.5;

        ctx.drawImage(sprites.get('elite_skull'), headerX, headerY - skullSz * 0.56, skullSz, skullSz);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = 'rgba(10, 8, 6, 0.92)';
        ctx.strokeText(labelText, headerX + skullSz + 3, headerY);
        ctx.fillStyle = '#fae187';
        ctx.fillText(labelText, headerX + skullSz + 3, headerY);

        // Framed gold-crimson Elite HP bar
        ctx.fillStyle = 'rgba(12, 10, 8, 0.88)';
        ctx.fillRect(-bw / 2 - 1, barY - 1, bw + 2, barH + 2);
        ctx.fillStyle = ratio > 0.35 ? '#eab23e' : '#ff5638';
        ctx.fillRect(-bw / 2, barY, bw * ratio, barH);
        ctx.strokeStyle = 'rgba(242, 190, 74, 0.75)';
        ctx.lineWidth = 0.9;
        ctx.strokeRect(-bw / 2 - 0.5, barY - 0.5, bw + 1, barH + 1);
      } else if (e.kind === 'hauler') {
        // Framed gold Relic Hauler HP bar + crisp ◆ HAULER micro-badge (skulls stay Elite-only)
        const bw = Math.max(46, e.radius * 2.4);
        const barH = 4.5;
        const ratio = Math.max(0, Math.min(1, e.hp / Math.max(1, e.maxHp)));
        const labelY = e.radius + 11;
        const barY = e.radius + 16.5;

        ctx.font = '800 8px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(10, 8, 6, 0.92)';
        ctx.strokeText('◆ HAULER', 0, labelY);
        ctx.fillStyle = '#fde68a';
        ctx.fillText('◆ HAULER', 0, labelY);

        ctx.fillStyle = 'rgba(10, 12, 16, 0.88)';
        ctx.fillRect(-bw / 2 - 1, barY - 1, bw + 2, barH + 2);
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(-bw / 2, barY, bw * ratio, barH);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 0.9;
        ctx.strokeRect(-bw / 2 - 0.5, barY - 0.5, bw + 1, barH + 1);
      }
      ctx.restore();
    }
  }

  private drawBoss(ctx: CanvasRenderingContext2D, boss: Enemy, realTime: number): void {
    // Articulated painted Metal Slug armored carapace segments for Void Leviathan!
    if (boss.kind === 'boss_leviathan' && boss.segments) {
      const segArt = sprites.getArt('deploy_leviathan_seg');
      const segShadow = sprites.getShadow('deploy_leviathan_seg');
      for (let i = boss.segments.length - 1; i >= 0; i--) {
        const seg = boss.segments[i];
        const prev = i === 0 ? boss : boss.segments[i - 1];
        const segAng = Math.atan2(prev.y - seg.y, prev.x - seg.x);
        const segR = boss.radius * (0.86 - i * 0.055);
        const sz = segR * 2.5;
        const rot = segAng + Math.PI / 2;
        ctx.save();
        if (segShadow) {
          ctx.save();
          ctx.translate(seg.x + 7, seg.y + 11);
          ctx.rotate(rot);
          ctx.globalAlpha = 0.7;
          ctx.drawImage(segShadow, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.translate(seg.x, seg.y);
        ctx.rotate(rot);
        if (segArt) {
          ctx.drawImage(segArt, -sz / 2, -sz / 2, sz, sz);
        }
        ctx.restore();
      }
    }

    const art = sprites.getEnemyArt(boss.kind);
    const shadow = sprites.getEnemyShadow(boss.kind);
    const pulse = 1 + Math.sin(realTime * 4) * 0.02 + boss.hitFlash * 0.06;
    const size = boss.radius * 3.15 * pulse;
    const rot =
      boss.kind === 'boss_seraph'
        ? Math.sin(realTime * 1.4) * 0.1
        : boss.kind === 'boss_leviathan'
          ? boss.angle + Math.PI / 2
          : boss.angle;

    if (shadow) {
      ctx.save();
      ctx.translate(boss.x + 10, boss.y + 16);
      ctx.rotate(rot);
      ctx.drawImage(shadow, -size / 2, -size / 2, size, size);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(boss.x, boss.y);

    // Subtle glowing reactor aura beneath boss
    const glowKey =
      boss.kind === 'boss_archon'
        ? 'glow_gold'
        : boss.kind === 'boss_seraph'
          ? 'glow_magenta'
          : boss.kind === 'boss_leviathan'
            ? 'glow_emerald'
            : 'glow_coral';
    ctx.globalAlpha = 0.55;
    ctx.drawImage(sprites.get(glowKey), -size * 0.72, -size * 0.72, size * 1.44, size * 1.44);
    ctx.globalAlpha = 1;

    if (art) {
      ctx.save();
      ctx.rotate(rot);
      ctx.drawImage(art, -size / 2, -size / 2, size, size);
      if (boss.hitFlash > 0.15) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = boss.hitFlash * 0.45;
        ctx.drawImage(art, -size / 2, -size / 2, size, size);
      }
      ctx.restore();
    } else {
      ctx.fillStyle = boss.accent;
      ctx.beginPath();
      ctx.arc(0, 0, boss.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawLasers(
    ctx: CanvasRenderingContext2D,
    lasers: LaserBeam[],
    enemies: Enemy[],
    realTime: number
  ): void {
    for (const e of enemies) {
      if (e.telegraphTimer !== undefined && e.telegraphTimer > 0 && e.telegraphAngle !== undefined) {
        const ang = e.telegraphAngle;
        const urgency = 1 - e.telegraphTimer / 0.95;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 59, 92, ${0.4 + urgency * 0.55})`;
        ctx.lineWidth = 1.5 + urgency * 2.2;
        ctx.setLineDash([10, 7]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x + Math.cos(ang) * 520, e.y + Math.sin(ang) * 520);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    for (const l of lasers) {
      const ratio = Math.max(0, l.life / l.maxLife);
      ctx.save();
      if (l.isTelegraph) {
        const urgency = 1 - ratio;
        const flash = 0.5 + 0.5 * Math.sin(realTime * 34);
        ctx.strokeStyle = l.color;
        ctx.globalAlpha = 0.28 + urgency * 0.62 * flash;
        ctx.lineWidth = 2 + urgency * 3;
        ctx.setLineDash([14, 9]);
        ctx.beginPath();
        ctx.moveTo(l.x1, l.y1);
        ctx.lineTo(l.x2, l.y2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        // Roaring 5-layer Metal Slug arcade laser beam (dark ink edge + bloom + scrolling energy chevrons + muzzle/impact flares!)
        const dx = l.x2 - l.x1;
        const dy = l.y2 - l.y1;
        const len = Math.hypot(dx, dy) || 1;
        const ang = Math.atan2(dy, dx);
        const wNow = l.width * (0.72 + ratio * 0.52);

        ctx.save();
        ctx.translate(l.x1, l.y1);
        ctx.rotate(ang);
        ctx.lineCap = 'round';

        // 1. Soft heat-haze thermal bloom (no harsh cartoon outline)
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = ratio * 0.48;
        ctx.strokeStyle = l.color;
        ctx.lineWidth = wNow * 1.95;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len, 0);
        ctx.stroke();

        // 2. Dense saturated plasma beam shaft
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = Math.min(1, ratio * 1.05);
        ctx.strokeStyle = l.color;
        ctx.lineWidth = wNow * 0.88;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len, 0);
        ctx.stroke();

        // 3. Animated scrolling energy pulse chevrons rushing down the beam
        const step = Math.max(24, wNow * 1.9);
        const scroll = (realTime * 540) % step;
        const halfW = wNow * 0.46;
        ctx.strokeStyle = '#fff5cf';
        ctx.globalAlpha = ratio * 0.72;
        ctx.lineWidth = Math.max(1.4, wNow * 0.13);
        ctx.beginPath();
        for (let sx = scroll; sx < len - 10; sx += step) {
          ctx.moveTo(sx - halfW * 0.85, -halfW);
          ctx.lineTo(sx + halfW * 0.5, 0);
          ctx.lineTo(sx - halfW * 0.85, halfW);
        }
        ctx.stroke();

        // 4. Incandescent white-hot inner plasma core
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = Math.min(1, ratio * 1.1);
        ctx.lineWidth = Math.max(2.0, wNow * 0.34);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(len, 0);
        ctx.stroke();

        // 5. Realistic thermal muzzle bloom & impact flare (no cartoon starburst!)
        ctx.globalCompositeOperation = 'lighter';
        const drawBeamGlow = (fx: number, baseR: number) => {
          const g = ctx.createRadialGradient(fx, 0, 1, fx, 0, baseR * 1.75);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.32, '#fff0c4');
          g.addColorStop(0.65, l.color + '88');
          g.addColorStop(1, l.color + '00');
          ctx.globalAlpha = ratio * 0.92;
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(fx, 0, baseR * 1.75, 0, Math.PI * 2);
          ctx.fill();
        };

        drawBeamGlow(0, Math.max(7, wNow * 0.9));
        drawBeamGlow(len, Math.max(6, wNow * 0.75));
        ctx.restore();
      }
      ctx.restore();
    }
  }

  private drawArcs(ctx: CanvasRenderingContext2D, particles: ParticleSystem): void {
    for (const a of particles.arcs) {
      const alpha = Math.max(0, a.life / a.maxLife);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Crisp dark ink under-stroke so electric lightning snaps visibly on any surface
      ctx.globalAlpha = alpha * 0.72;
      ctx.strokeStyle = '#0d1118';
      ctx.lineWidth = a.width * 2.8 + 1.5;
      ctx.beginPath();
      a.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = a.color;
      ctx.lineWidth = a.width * 2.1;
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.2, a.width * 0.78);
      ctx.stroke();

      // Bright electric spark node at arc endpoint
      const end = a.points[a.points.length - 1];
      if (end) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(end.x, end.y, a.width * 1.45, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawPlayerBullets(
    ctx: CanvasRenderingContext2D,
    bullets: PlayerBullet[],
    realTime: number
  ): void {
    const missileArt = sprites.getArt('ord_missile');
    const missileShadow = sprites.getShadow('ord_missile');
    const mortarArt = sprites.getArt('ord_mortar');
    const mortarShadow = sprites.getShadow('ord_mortar');
    const daggerArt = sprites.getArt('ord_dagger');
    const scytheArt = sprites.getArt('ord_scythe');
    const scytheShadow = sprites.getShadow('ord_scythe');
    const mineArt = sprites.getArt('deploy_mine');
    const mineShadow = sprites.getShadow('deploy_mine');

    for (const b of bullets) {
      if (b.kind === 'scythe') {
        const spin = b.spinAngle ?? realTime * 15;
        const sz = b.radius * 2.5;
        ctx.save();
        if (scytheShadow) {
          ctx.save();
          ctx.translate(b.x + 4, b.y + 7);
          ctx.rotate(spin);
          ctx.globalAlpha = 0.6;
          ctx.drawImage(scytheShadow, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.translate(b.x, b.y);
        ctx.rotate(spin);
        // Trailing plasma slash crescent smear
        ctx.strokeStyle = b.evolved ? '#f6c453' : '#58f2ff';
        ctx.globalAlpha = 0.6;
        ctx.lineWidth = b.evolved ? 4.5 : 3.2;
        ctx.beginPath();
        ctx.arc(0, 0, b.radius * 0.98, -1.3, 1.35);
        ctx.stroke();
        ctx.globalAlpha = 1;
        if (scytheArt) {
          ctx.drawImage(scytheArt, -sz / 2, -sz / 2, sz, sz);
        } else {
          ctx.strokeStyle = b.color;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(0, 0, b.radius, -1, 1.4);
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }

      if (b.kind === 'ricochet') {
        // High-velocity incandescent kinetic ricochet dart (pre-baked sprite, zero per-frame gradient)
        const ang = Math.atan2(b.vy, b.vx);
        const spr = sprites.getRicochetSprite(b.color);
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(ang);
        ctx.drawImage(spr, -32, -8);
        ctx.restore();
        continue;
      }

      if (b.kind === 'acid_glob') {
        // Gritty sizzling caustic splash droplet (pre-baked radial sprite)
        const ang = Math.atan2(b.vy, b.vx);
        const spr = sprites.get('fx_acid_glob');
        const sz = b.radius * 3.8;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(ang);
        ctx.drawImage(spr, -sz * 0.5, -sz * 0.5, sz, sz);
        ctx.restore();
        continue;
      }

      if (b.kind === 'seeker_mine') {
        const pulse = 0.7 + 0.3 * Math.sin(realTime * 14 + b.id);
        const rot = realTime * 2.2 + b.id;
        const sz = b.radius * 2.85;
        ctx.save();
        if (mineShadow) {
          ctx.save();
          ctx.translate(b.x + 3.5, b.y + 6);
          ctx.rotate(rot);
          ctx.globalAlpha = 0.68;
          ctx.drawImage(mineShadow, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.translate(b.x, b.y);
        if (mineArt) {
          ctx.save();
          ctx.rotate(rot);
          ctx.drawImage(mineArt, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.24 + pulse * 0.3;
        ctx.drawImage(
          sprites.get(b.evolved ? 'glow_gold' : 'glow_cyan'),
          -sz * 0.55,
          -sz * 0.55,
          sz * 1.1,
          sz * 1.1
        );
        ctx.restore();
        continue;
      }

      if (b.kind === 'missile') {
        const ang = Math.atan2(b.vy, b.vx);
        const rot = ang + Math.PI / 2;
        const sz = 25;
        const flicker = 0.75 + 0.45 * Math.sin(realTime * 48 + b.id * 3);
        ctx.save();
        if (missileShadow) {
          ctx.save();
          ctx.translate(b.x + 4, b.y + 7);
          ctx.rotate(rot);
          ctx.globalAlpha = 0.6;
          ctx.drawImage(missileShadow, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.translate(b.x, b.y);
        ctx.rotate(rot);
        // Tight incandescent rocket nozzle spark (smoke puffs trail behind)
        ctx.fillStyle = '#ff9838';
        ctx.beginPath();
        ctx.arc(0, sz * 0.38, 2.6 * flicker, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff5bd';
        ctx.beginPath();
        ctx.arc(0, sz * 0.36, 1.4, 0, Math.PI * 2);
        ctx.fill();

        if (missileArt) {
          ctx.drawImage(missileArt, -sz / 2, -sz / 2, sz, sz);
        } else {
          ctx.fillStyle = b.color;
          ctx.beginPath();
          ctx.arc(0, 0, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }

      if (b.kind === 'mortar_shell') {
        const ang = Math.atan2(b.vy, b.vx);
        const rot = ang + Math.PI / 2;
        const sz = 28;
        ctx.save();
        if (mortarShadow) {
          ctx.save();
          ctx.translate(b.x + 5, b.y + 8);
          ctx.rotate(rot);
          ctx.globalAlpha = 0.62;
          ctx.drawImage(mortarShadow, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.translate(b.x, b.y);
        ctx.globalAlpha = 0.45;
        ctx.drawImage(sprites.get('glow_magenta'), -20, -20, 40, 40);
        ctx.globalAlpha = 1;
        ctx.rotate(rot);
        if (mortarArt) {
          ctx.drawImage(mortarArt, -sz / 2, -sz / 2, sz, sz);
        } else {
          ctx.drawImage(sprites.get('bullet_violet'), -14, -14, 28, 28);
        }
        ctx.restore();
        continue;
      }

      if (b.kind === 'frost_bolt' || b.kind === 'shrapnel') {
        // Sharp cool-spectrum friendly tracer splinter (pre-baked per color, zero per-frame gradient)
        const ang = Math.atan2(b.vy, b.vx);
        const spr = sprites.getFrostShrapnelSprite(b.color);
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(ang);
        ctx.drawImage(spr, -24, -8);
        ctx.restore();
        continue;
      }

      if (b.kind === 'dagger_planted' || b.kind === 'dagger_homing') {
        const isHoming = b.kind === 'dagger_homing';
        const ang = isHoming ? Math.atan2(b.vy, b.vx) : realTime * 2.5 + b.id;
        const rot = ang + Math.PI / 2;
        const sz = isHoming ? 26 : 23;
        ctx.save();
        ctx.translate(b.x, b.y);
        if (isHoming) {
          ctx.save();
          ctx.rotate(ang);
          ctx.drawImage(sprites.getDaggerTrailSprite(Boolean(b.evolved)), -26, -5);
          ctx.restore();
        }
        ctx.rotate(rot);
        if (daggerArt) {
          ctx.drawImage(daggerArt, -sz / 2, -sz / 2, sz, sz);
        } else {
          ctx.fillStyle = '#ff66e5';
          ctx.beginPath();
          ctx.arc(0, 0, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        continue;
      }

      // Oriented inked Pulse Lance, Prism Drone Bolt & Parry Shards!
      const key =
        b.kind === 'parry_shard'
          ? 'bullet_shard'
          : b.kind === 'prism_bolt'
            ? 'bullet_prism'
            : 'bullet_cyan';
      const img = sprites.get(key);
      const size = b.radius * (b.kind === 'parry_shard' ? 4.5 : 4.1);
      const ang = Math.atan2(b.vy, b.vx);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(ang);
      ctx.drawImage(img, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  }

  private drawEnemyBullets(
    ctx: CanvasRenderingContext2D,
    bullets: EnemyBullet[],
    realTime: number
  ): void {
    for (const b of bullets) {
      const key =
        b.kind === 'heavy_orb'
          ? 'bullet_heavy'
          : b.kind === 'diamond'
            ? 'bullet_amber'
            : b.kind === 'needle'
              ? 'bullet_crimson'
              : 'bullet_coral';
      const img = sprites.get(key);
      const pulse = b.kind === 'heavy_orb' ? 1 + Math.sin(realTime * 12 + b.id) * 0.08 : 1;
      const size = b.radius * (b.kind === 'heavy_orb' ? 4.8 : 4.5) * pulse;

      ctx.save();
      ctx.translate(b.x, b.y);
      if (b.kind === 'heavy_orb') {
        ctx.rotate(realTime * 2.6 + b.id);
      } else {
        // Orient ALL molten tracer slugs, brass flechettes & crimson AP spikes along their flight trajectory!
        ctx.rotate(Math.atan2(b.vy, b.vx));
      }
      ctx.drawImage(img, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, particles: ParticleSystem): void {
    // 1. Hand-painted 4-frame volumetric gritty military explosions!
    if (particles.explosions.length > 0) {
      const f0 = sprites.getArt('fx_exp_0');
      const f1 = sprites.getArt('fx_exp_1');
      const f2 = sprites.getArt('fx_exp_2');
      const f3 = sprites.getArt('fx_exp_3');
      for (const ex of particles.explosions) {
        if (ex.delay > 0) continue;
        const t = Math.max(0, Math.min(1, ex.age / Math.max(0.01, ex.duration)));
        const frame =
          t < 0.17 ? f0 : t < 0.44 ? f1 : t < 0.74 ? f2 : f3;
        if (!frame) continue;
        const scale =
          t < 0.17
            ? 0.66 + (t / 0.17) * 0.28
            : t < 0.44
              ? 0.94 + ((t - 0.17) / 0.27) * 0.16
              : 1.1 + ((t - 0.44) / 0.56) * 0.28;
        const alpha = t > 0.74 ? Math.max(0, (1 - t) / 0.26) : 1;
        const drawSz = ex.size * scale;
        ctx.save();
        ctx.translate(ex.x, ex.y);
        ctx.rotate(ex.rot + t * 0.35);
        ctx.globalAlpha = alpha;
        ctx.drawImage(frame, -drawSz / 2, -drawSz / 2, drawSz, drawSz);
        ctx.restore();
      }
    }

    // 2. Soft dark exhaust smoke wisps, jagged armor debris & hot incandescent sparks
    const smokeSpr = sprites.get('fx_smoke_puff');
    for (const p of particles.particles) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      if (p.shape === 'smoke') {
        const r = Math.max(2, p.size) * 1.3;
        ctx.drawImage(smokeSpr, p.x - r, p.y - r, r * 2, r * 2);
      } else if (p.shape === 'ring') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2.0 * p.alpha + 0.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.2, p.size * 0.78);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.042, p.y - p.vy * 0.042);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawCallouts(ctx: CanvasRenderingContext2D, particles: ParticleSystem): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of particles.texts) {
      const alpha = Math.min(1, (f.life / f.maxLife) * 1.6);
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(13 * f.scale)}px "Chakra Petch", -apple-system, sans-serif`;
      ctx.fillStyle = '#09090d';
      ctx.fillText(f.text, f.x + 1, f.y + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  private drawMinimalHint(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const pulse = 0.58 + 0.38 * Math.sin(state.realTime * 4);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.globalAlpha = pulse;
    ctx.font = '600 12px "Chakra Petch", -apple-system, sans-serif';
    ctx.fillStyle = '#ece3d3';
    const txt = state.input.hasInteracted ? 'Lift to slow time' : 'Drag to move';
    ctx.fillText(txt, state.player.x, state.player.y + 52);
    ctx.restore();
  }

  private drawAtmosphericAsh(
    ctx: CanvasRenderingContext2D,
    state: RenderState,
    halfW: number,
    halfH: number
  ): void {
    const cell = 135;
    const driftX = state.worldTime * 18;
    const driftY = state.worldTime * 11;
    const minX = Math.floor((state.cameraX - halfW - driftX) / cell);
    const maxX = Math.ceil((state.cameraX + halfW - driftX) / cell);
    const minY = Math.floor((state.cameraY - halfH - driftY) / cell);
    const maxY = Math.ceil((state.cameraY + halfH - driftY) / cell);

    const color =
      state.sectorId === 'proving'
        ? 'rgba(176, 208, 232, 0.22)'
        : state.sectorId === 'furnace'
          ? 'rgba(255, 134, 66, 0.34)'
          : state.sectorId === 'helix'
            ? 'rgba(176, 232, 160, 0.25)'
            : state.sectorId === 'singularity'
              ? 'rgba(235, 198, 108, 0.26)'
              : 'rgba(225, 218, 205, 0.24)';

    ctx.fillStyle = color;
    for (let cx = minX; cx <= maxX; cx++) {
      for (let cy = minY; cy <= maxY; cy++) {
        const h1 = Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453;
        const h2 = Math.sin(cx * 269.5 + cy * 183.3) * 43758.5453;
        const fx = h1 - Math.floor(h1);
        const fy = h2 - Math.floor(h2);
        const mx = (cx + fx) * cell + driftX + Math.sin(state.worldTime + cy) * 6;
        const my = (cy + fy) * cell + driftY;
        const sz = fx > 0.72 ? 2.4 : 1.5;
        ctx.fillRect(mx, my, sz, sz);
      }
    }
  }

  private drawScreenAtmosphere(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    state: RenderState,
    skin: SkinDef
  ): void {
    const blend = state.player.stillpointBlend;
    const edgeAlpha = state.menuMode ? 0.62 : Math.round((0.42 + blend * 0.28) * 50) / 50;
    const vigKey = `${w}x${h}:${edgeAlpha}`;
    let grad = this.vignetteCache?.key === vigKey ? this.vignetteCache.grad : null;
    if (!grad) {
      grad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.48,
        Math.min(w, h) * 0.28,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.74
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(7, 7, 10, ${edgeAlpha})`);
      this.vignetteCache = { key: vigKey, grad };
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (!state.menuMode && blend > 0.04 && !state.reduceFlash) {
      // Subtle military corner rangefinder ticks inset inside safe area / rounded screen corners!
      const ml = 12 + this.safeInsets.left;
      const mr = w - 12 - this.safeInsets.right;
      const mt = 12 + this.safeInsets.top;
      const mb = h - 12 - this.safeInsets.bottom;
      const len = 18;
      ctx.strokeStyle = state.auraOuter;
      ctx.globalAlpha = blend * 0.6;
      ctx.lineWidth = 2;
      for (const [cx, cy, sx, sy] of [
        [ml, mt, 1, 1],
        [mr, mt, -1, 1],
        [ml, mb, 1, -1],
        [mr, mb, -1, -1]
      ]) {
        ctx.beginPath();
        ctx.moveTo(cx + sx * len, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy + sy * len);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    void skin;
  }

  private drawShipEquipmentUnderlay(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const p = state.player;
    const es = p.equipState;

    // 1. ECM Jammer radar interference zone & sweep pulse (supports twin dishes!)
    const ecmSpecs = getCombinedEcmSpecs(p);
    if (ecmSpecs) {
      const r = ecmSpecs.radius * (p.inStillpoint ? 1.22 : 1);
      ctx.save();
      ctx.translate(p.x, p.y);

      const fillG = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
      fillG.addColorStop(0, 'rgba(92, 168, 255, 0.02)');
      fillG.addColorStop(0.72, ecmSpecs.count >= 2 ? 'rgba(86, 152, 255, 0.09)' : 'rgba(86, 152, 255, 0.06)');
      fillG.addColorStop(1, 'rgba(92, 168, 255, 0)');
      ctx.fillStyle = fillG;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // Soft translucent radar sweep cone(s) instead of raw wireframe line
      const drawSweepCone = (ang: number, alphaScale: number) => {
        ctx.save();
        ctx.rotate(ang - 0.58);
        const cone = ctx.createRadialGradient(0, 0, 6, 0, 0, r);
        cone.addColorStop(0, `rgba(130, 215, 255, ${0.2 * alphaScale})`);
        cone.addColorStop(0.75, `rgba(92, 168, 255, ${0.09 * alphaScale})`);
        cone.addColorStop(1, 'rgba(92, 168, 255, 0)');
        ctx.fillStyle = cone;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, r, 0, 0.58);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };
      drawSweepCone(es.jammerAngle, 1);
      if (ecmSpecs.count >= 2) {
        drawSweepCone(es.jammerAngle2, 0.85);
      }

      // 12 crisp tactical perimeter range ticks marking exact ECM bubble (no raw dashed ring!)
      ctx.strokeStyle = ecmSpecs.count >= 2 ? 'rgba(142, 205, 255, 0.52)' : 'rgba(125, 188, 255, 0.42)';
      ctx.lineWidth = ecmSpecs.count >= 2 ? 1.7 : 1.4;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const tickLen = i % 3 === 0 ? 7 : 4.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (r - tickLen), Math.sin(a) * (r - tickLen));
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        ctx.stroke();
      }

      // Soft volumetric expanding sonar sweep pulse (dual offset pulses when twin-mounted!)
      const drawSonarPulse = (phase: number, alphaScale: number) => {
        const pulseR = 22 + phase * (r - 22);
        const fade = (1 - phase) * (1 - phase) * alphaScale;
        if (fade <= 0.01) return;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = `rgba(128, 196, 255, ${fade * 0.24})`;
        ctx.lineWidth = 6 * (1 - phase * 0.5);
        ctx.beginPath();
        ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = `rgba(185, 230, 255, ${fade * 0.44})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      };
      drawSonarPulse(es.jammerPulsePhase, 1);
      if (ecmSpecs.count >= 2) {
        drawSonarPulse((es.jammerPulsePhase + 0.5) % 1, 0.85);
      }
      ctx.restore();
    }

    // 2. Holo-Decoy shimmering ship projections (draw aggro & soak enemy shots)
    if (state.holoDecoys.length > 0) {
      const shipArt = sprites.getArt(`ship_${state.vesselId}`);
      for (const hd of state.holoDecoys) {
        const remainTime = Math.max(0, 1 - hd.age / Math.max(0.01, hd.maxAge));
        const remainSoak = hd.soakLeft / Math.max(1, hd.soakMax);
        const flicker = 0.78 + 0.22 * Math.sin(state.realTime * 28 + hd.id * 3);
        const fade = Math.min(1, remainTime * 3.5);
        ctx.save();
        ctx.translate(hd.x, hd.y);

        // Outer decoy soak ring
        ctx.strokeStyle = 'rgba(169, 133, 245, 0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 27, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = hd.hitFlash > 0.2 ? '#ffffff' : '#8bf0ff';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, 27, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(remainTime, remainSoak));
        ctx.stroke();

        // Holographic base glow
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = (0.36 + hd.hitFlash * 0.4) * fade;
        ctx.drawImage(sprites.get('glow_magenta'), -30, -30, 60, 60);
        ctx.drawImage(sprites.get('glow_cyan'), -22, -22, 44, 44);

        // Shimmering hologram copy of the player's vessel
        if (shipArt) {
          ctx.save();
          ctx.rotate(p.facingAngle + Math.PI / 2);
          ctx.globalAlpha = (0.58 * flicker + hd.hitFlash * 0.35) * fade;
          ctx.drawImage(shipArt, -20, -20, 40, 40);
          ctx.restore();
        }

        // Crisp holographic scanlines across the decoy silhouette
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.strokeStyle = `rgba(148, 242, 255, ${(0.45 + hd.hitFlash * 0.4) * fade})`;
        ctx.lineWidth = 1.2;
        const scanOff = (state.realTime * 24) % 6;
        for (let sy = -15 + scanOff; sy <= 15; sy += 6) {
          ctx.beginPath();
          ctx.moveTo(-14, sy);
          ctx.lineTo(14, sy);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }

  private drawShipEquipmentOverlay(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const p = state.player;
    const es = p.equipState;
    const f = p.facingAngle;
    const cosF = Math.cos(f);
    const sinF = Math.sin(f);

    // 1. Target Painter laser beam(s) + target lock reticles + wingtip gimbal turret(s)
    const painterInsts = getEquipmentInstances(p, 'target_painter');
    if (painterInsts.length > 0) {
      const getPainterMount = (idx: number) => {
        const side = idx === 0 ? -1 : 1; // mount 0 = starboard, mount 1 = port
        return {
          x: p.x - cosF * 7 + sinF * 14 * side,
          y: p.y - sinF * 7 - cosF * 14 * side
        };
      };

      // Count how many painters lock each target (for double-lock visual emphasis!)
      const lockCounts = new Map<number, number>();
      for (const link of es.paintedLinks) {
        lockCounts.set(link.enemyId, (lockCounts.get(link.enemyId) ?? 0) + 1);
      }

      // Dashed amber-gold designator laser beams
      for (const link of es.paintedLinks) {
        const t = state.enemies.find((e) => e.id === link.enemyId && e.hp > 0);
        if (!t) continue;
        const mPos = getPainterMount(link.mountIdx);
        const pAng = es.painterAngles[link.mountIdx] ?? es.painterAngles[0];
        ctx.save();
        ctx.strokeStyle = (lockCounts.get(t.id) ?? 1) >= 2 ? 'rgba(255, 198, 72, 0.72)' : 'rgba(240, 184, 78, 0.52)';
        ctx.lineWidth = (lockCounts.get(t.id) ?? 1) >= 2 ? 2.0 : 1.5;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(mPos.x + Math.cos(pAng) * 10, mPos.y + Math.sin(pAng) * 10);
        ctx.lineTo(t.x, t.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Rotating tactical diamond lock reticle on each uniquely painted enemy
      for (const [eid, locks] of lockCounts.entries()) {
        const t = state.enemies.find((e) => e.id === eid && e.hp > 0);
        if (!t) continue;
        ctx.save();
        const r = t.radius + 9 + Math.sin(state.realTime * 11) * 1.5;
        ctx.translate(t.x, t.y);
        ctx.rotate(state.realTime * 1.9);
        ctx.strokeStyle = locks >= 2 ? '#ffdf78' : '#f6c453';
        ctx.lineWidth = locks >= 2 ? 2.5 : 2.1;
        for (let k = 0; k < 4; k++) {
          ctx.rotate(Math.PI / 2);
          ctx.beginPath();
          ctx.moveTo(r - 6, -r);
          ctx.lineTo(r, -r);
          ctx.lineTo(r, -r + 6);
          ctx.stroke();
        }
        // Extra inner counter-rotating diamond when twin-locked!
        if (locks >= 2) {
          ctx.rotate(-state.realTime * 3.8);
          ctx.strokeStyle = 'rgba(255, 130, 62, 0.88)';
          ctx.lineWidth = 1.6;
          const r2 = r + 5;
          ctx.beginPath();
          ctx.moveTo(0, -r2);
          ctx.lineTo(r2, 0);
          ctx.lineTo(0, r2);
          ctx.lineTo(-r2, 0);
          ctx.closePath();
          ctx.stroke();
        }
        ctx.fillStyle = '#fff1b8';
        ctx.beginPath();
        ctx.arc(0, 0, locks >= 2 ? 3.2 : 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Painted Metal-Slug Target Painter gimbal sprite(s) on starboard (and port if twin!)
      const painterArt = sprites.getArt('deploy_aux_painter');
      const painterShadow = sprites.getShadow('deploy_aux_painter');
      const sz = 21;
      for (let idx = 0; idx < painterInsts.length; idx++) {
        const mPos = getPainterMount(idx);
        const rot = es.painterAngles[idx] + Math.PI / 2;
        ctx.save();
        ctx.translate(mPos.x, mPos.y);
        if (painterShadow) {
          ctx.save();
          ctx.translate(2.5, 4);
          ctx.rotate(rot);
          ctx.globalAlpha = 0.55;
          ctx.drawImage(painterShadow, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.rotate(rot);
        if (painterArt) {
          ctx.drawImage(painterArt, -sz / 2, -sz / 2, sz, sz);
        }
        ctx.restore();
      }
    }

    // 2. CIWS Phalanx rotary point-defense turret(s) on port (and starboard if twin!) + tracers
    const ciwsInsts = getEquipmentInstances(p, 'ciws_turret');
    if (ciwsInsts.length > 0) {
      const ciwsArt = sprites.getArt('deploy_aux_ciws');
      const ciwsShadow = sprites.getShadow('deploy_aux_ciws');
      const sz = 23;
      for (let idx = 0; idx < ciwsInsts.length; idx++) {
        const m = es.ciwsMounts[idx];
        if (m.tracer && m.tracer.timer > 0) {
          const a = Math.min(1, m.tracer.timer / 0.11);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `rgba(82, 214, 232, ${a * 0.85})`;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(m.tracer.x1, m.tracer.y1);
          ctx.lineTo(m.tracer.x2, m.tracer.y2);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 250, 224, ${a})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(m.tracer.x1, m.tracer.y1);
          ctx.lineTo(m.tracer.x2, m.tracer.y2);
          ctx.stroke();
          ctx.restore();
        }

        const side = idx === 0 ? 1 : -1; // mount 0 = port, mount 1 = starboard
        const mountX = p.x - cosF * 7 + sinF * 14 * side;
        const mountY = p.y - sinF * 7 - cosF * 14 * side;
        const rot = m.angle + Math.PI / 2;
        const kick = m.recoil * 2.5;
        ctx.save();
        ctx.translate(mountX, mountY);
        if (ciwsShadow) {
          ctx.save();
          ctx.translate(2.5, 4);
          ctx.rotate(rot);
          ctx.globalAlpha = 0.55;
          ctx.drawImage(ciwsShadow, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.rotate(rot);
        ctx.translate(0, kick);
        if (ciwsArt) {
          ctx.drawImage(ciwsArt, -sz / 2, -sz / 2, sz, sz);
        }
        if (m.muzzleFlash > 0.08) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = m.muzzleFlash * 0.95;
          ctx.fillStyle = '#fff3b8';
          ctx.beginPath();
          ctx.arc(0, -sz * 0.48, 3.2 + m.muzzleFlash * 3.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 3. ECM Jammer Pod(s) mounted aft of ship (single center, or twin counter-rotating aft pods!)
    const jammerInsts = getEquipmentInstances(p, 'ecm_jammer');
    if (jammerInsts.length > 0) {
      const jamArt = sprites.getArt('deploy_aux_jammer');
      const jamShadow = sprites.getShadow('deploy_aux_jammer');
      const sz = jammerInsts.length >= 2 ? 20 : 22;
      for (let idx = 0; idx < jammerInsts.length; idx++) {
        const lat = jammerInsts.length >= 2 ? (idx === 0 ? 10 : -10) : 0;
        const mountX = p.x - cosF * 20 + sinF * lat;
        const mountY = p.y - sinF * 20 - cosF * lat;
        const rot = (idx === 0 ? es.jammerAngle : es.jammerAngle2) + Math.PI / 2;
        ctx.save();
        ctx.translate(mountX, mountY);
        if (jamShadow) {
          ctx.save();
          ctx.translate(2.5, 4);
          ctx.rotate(rot);
          ctx.globalAlpha = 0.55;
          ctx.drawImage(jamShadow, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.rotate(rot);
        if (jamArt) {
          ctx.drawImage(jamArt, -sz / 2, -sz / 2, sz, sz);
        }
        ctx.restore();
      }
    }

    // 4. Aegis Buckler directional energy shield arc(s) (front + rear flank when twin-mounted!)
    const aegisInsts = getEquipmentInstances(p, 'aegis_projector');
    if (aegisInsts.length > 0) {
      const arcR = 30;
      for (let idx = 0; idx < aegisInsts.length; idx++) {
        const specs = getAegisSpecs(aegisInsts[idx].level);
        const m = es.aegisMounts[idx];
        const halfArc = specs.halfArcRad + (p.inStillpoint ? 0.22 : 0);
        const hasCharge = m.charges > 0;

        ctx.save();
        ctx.translate(p.x, p.y);
        if (hasCharge) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle =
            m.hitFlash > 0.15
              ? `rgba(255, 255, 255, ${0.75 + m.hitFlash * 0.25})`
              : idx === 0
                ? 'rgba(98, 196, 255, 0.48)'
                : 'rgba(116, 224, 245, 0.44)';
          ctx.lineWidth = 7.5 + m.hitFlash * 4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(0, 0, arcR, m.angle - halfArc, m.angle + halfArc);
          ctx.stroke();

          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle = m.hitFlash > 0.15 ? '#ffffff' : '#9be8ff';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(0, 0, arcR, m.angle - halfArc, m.angle + halfArc);
          ctx.stroke();
        } else {
          const frac = Math.min(1, m.rechargeTimer / Math.max(0.1, m.rechargeDuration));
          ctx.strokeStyle = 'rgba(98, 196, 255, 0.24)';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(0, 0, arcR, m.angle - halfArc, m.angle + halfArc);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.strokeStyle = 'rgba(130, 224, 255, 0.72)';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(0, 0, arcR, m.angle - halfArc * frac, m.angle + halfArc * frac);
          ctx.stroke();
        }

        // Charge pips along outer edge of each buckler arc
        for (let c = 0; c < m.maxCharges; c++) {
          const frac = m.maxCharges === 1 ? 0 : (c / (m.maxCharges - 1) - 0.5) * 1.3;
          const pa = m.angle + frac * halfArc;
          const px = Math.cos(pa) * (arcR + 5.5);
          const py = Math.sin(pa) * (arcR + 5.5);
          ctx.fillStyle = c < m.charges ? '#b8f4ff' : 'rgba(98, 196, 255, 0.22)';
          ctx.beginPath();
          ctx.arc(px, py, c < m.charges ? 2.1 : 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 5. Welder Drone escort bot(s) + live welding spark beam(s) onto player hull
    const welderInsts = getEquipmentInstances(p, 'repair_drone');
    if (welderInsts.length > 0) {
      const welderArt = sprites.getArt('deploy_aux_welder');
      const welderShadow = sprites.getShadow('deploy_aux_welder');
      const sz = 25;
      for (let idx = 0; idx < welderInsts.length; idx++) {
        const w = es.welders[idx];
        if (!w.initialized) continue;
        const rot = w.angle + Math.PI / 2;

        if (w.beamTimer > 0) {
          const flicker = 0.65 + 0.35 * Math.sin(state.realTime * 52 + idx * 2.1);
          const tipX = w.x + Math.cos(w.angle) * 11;
          const tipY = w.y + Math.sin(w.angle) * 11;
          const midX = (tipX + p.x) * 0.5 + (Math.random() - 0.5) * 5;
          const midY = (tipY + p.y) * 0.5 + (Math.random() - 0.5) * 5;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `rgba(104, 214, 138, ${0.75 * flicker})`;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(midX, midY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 250, 200, ${0.95 * flicker})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(tipX, tipY);
          ctx.lineTo(midX, midY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();

          ctx.fillStyle = '#fff9d6';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4.5 * flicker, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.save();
        ctx.translate(w.x, w.y);
        if (welderShadow) {
          ctx.save();
          ctx.translate(3, 5.5);
          ctx.rotate(rot);
          ctx.globalAlpha = 0.6;
          ctx.drawImage(welderShadow, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();
        }
        ctx.rotate(rot);
        if (welderArt) {
          ctx.drawImage(welderArt, -sz / 2, -sz / 2, sz, sz);
        }
        ctx.restore();
      }
    }
  }

  private drawOffscreenNodePips(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    state: RenderState
  ): void {
    const pad = 20;
    const minX = pad + this.safeInsets.left;
    const maxX = w - pad - this.safeInsets.right;
    const minY = pad + this.safeInsets.top + 96;
    const maxY = h - pad - this.safeInsets.bottom - 16;
    const targets: Array<{ x: number; y: number; color: string; big?: boolean }> = [];
    for (const n of state.nodes) {
      targets.push({ x: n.x, y: n.y, color: n.accent });
    }
    let elitePips = 0;
    for (const e of state.enemies) {
      if (e.hp <= 0) continue;
      if (e.kind === 'hauler') {
        targets.push({ x: e.x, y: e.y, color: '#f6c453', big: true });
      } else if (e.isElite && !e.isBoss && elitePips < 3) {
        targets.push({ x: e.x, y: e.y, color: '#ff7b3b', big: true });
        elitePips++;
      }
    }
    for (const pk of state.pickups) {
      if (pk.kind === 'chest') {
        targets.push({ x: pk.x, y: pk.y, color: '#e5b34c', big: true });
      } else if (pk.kind === 'drop_pod') {
        targets.push({ x: pk.x, y: pk.y, color: '#52d6e8', big: true });
      }
    }
    if (targets.length === 0) return;

    for (const t of targets) {
      const sx = w * 0.5 + (t.x - state.cameraX) * this.worldScale;
      const sy = h * 0.5 + (t.y - state.cameraY) * this.worldScale;
      if (sx > minX && sx < maxX && sy > minY && sy < maxY) continue;

      const ang = Math.atan2(sy - h * 0.5, sx - w * 0.5);
      const ex = Math.max(minX, Math.min(maxX, sx));
      const ey = Math.max(minY, Math.min(maxY, sy));
      const sz = t.big ? 9 : 7;

      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(ang);
      ctx.fillStyle = t.color;
      ctx.beginPath();
      ctx.moveTo(sz, 0);
      ctx.lineTo(-sz * 0.72, -sz * 0.72);
      ctx.lineTo(-sz * 0.72, sz * 0.72);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFloatingJoystick(
    ctx: CanvasRenderingContext2D,
    input: InputSnapshot,
    accent: string
  ): void {
    const ox = input.joyOriginX;
    const oy = input.joyOriginY;
    const dx = input.joyCurrentX - ox;
    const dy = input.joyCurrentY - oy;
    const dist = Math.hypot(dx, dy);
    const maxR = 50;
    const clamped = Math.min(maxR, dist);
    const kx = dist > 0.1 ? ox + (dx / dist) * clamped : ox;
    const ky = dist > 0.1 ? oy + (dy / dist) * clamped : oy;

    ctx.save();
    ctx.strokeStyle = 'rgba(235, 231, 220, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ox, oy, maxR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(kx, ky);
    ctx.stroke();

    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#ebe7dc';
    ctx.beginPath();
    ctx.arc(kx, ky, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}
