import { SKINS } from '../data/skins';
import { CoatingItem, EnemyKind, SectorId, SkinId, VesselId } from '../types';
import { bakeCoatedShipCanvas } from './patternBaker';

export type SpriteKey =
  | 'bullet_coral'
  | 'bullet_amber'
  | 'bullet_crimson'
  | 'bullet_heavy'
  | 'bullet_cyan'
  | 'bullet_shard'
  | 'bullet_prism'
  | 'bullet_violet'
  | 'xp_small'
  | 'xp_mid'
  | 'xp_large'
  | 'pickup_heal'
  | 'pickup_blood'
  | 'pickup_shard'
  | 'pickup_magnet'
  | 'pickup_chest'
  | 'glow_cyan'
  | 'glow_magenta'
  | 'glow_coral'
  | 'glow_gold'
  | 'glow_emerald'
  | 'fx_smoke_puff'
  | 'fx_acid_glob'
  | 'elite_skull';

export type RuinPropKey = 'slab' | 'girder' | 'gear' | 'pillar' | 'hazard_plate';

const SHIP_ART_KEYS: VesselId[] = [
  'vesper',
  'aegis',
  'reaper',
  'prism',
  'phantom',
  'volt',
  'pyre',
  'bastion',
  'nova',
  'glacier',
  'seraph',
  'valkyrie'
];

const ENEMY_ART_MAP: Partial<Record<EnemyKind, string>> = {
  swarmer: 'enemy_swarmer',
  dart: 'enemy_dart',
  turret: 'enemy_turret',
  splitter: 'enemy_splitter',
  ring_caster: 'enemy_ring_caster',
  sniper: 'enemy_sniper',
  bulwark: 'enemy_bulwark',
  spinner: 'enemy_spinner',
  reflector: 'enemy_reflector',
  mine: 'enemy_mine',
  leech: 'enemy_leech',
  bomber: 'enemy_bomber',
  aegis_bot: 'enemy_aegis_bot',
  carrier: 'enemy_carrier',
  hauler: 'enemy_hauler',
  boss_weaver: 'boss_weaver',
  boss_seraph: 'boss_seraph',
  boss_archon: 'boss_archon',
  boss_leviathan: 'boss_leviathan'
};

class SpriteBank {
  private bank = new Map<SpriteKey, HTMLCanvasElement>();
  private biomeTiles = new Map<SectorId, HTMLCanvasElement>();
  private ruinProps = new Map<RuinPropKey, HTMLCanvasElement>();

  // High-detail rendered PNG art assets loaded from ./art/
  private artImages = new Map<string, HTMLImageElement>();
  private artReady = new Set<string>();
  private shadowCache = new Map<string, HTMLCanvasElement>();
  private skinShipCache = new Map<string, HTMLCanvasElement>();
  private coatingShipCache = new Map<string, HTMLCanvasElement>();
  private coatingThumbCache = new Map<string, HTMLCanvasElement>();
  private eliteEnemyCache = new Map<string, HTMLCanvasElement>();
  private dynamicFxSprites = new Map<string, HTMLCanvasElement>();
  private onArtLoadedCallbacks: Array<() => void> = [];
  private initialized = false;

  onArtLoaded(cb: () => void): void {
    this.onArtLoadedCallbacks.push(cb);
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    // Preload all high-detail rendered PNG sprites
    for (const v of SHIP_ART_KEYS) {
      this.loadArt(`ship_${v}`, `./art/ship_${v}.png`);
    }
    for (const fileKey of Object.values(ENEMY_ART_MAP)) {
      if (fileKey) this.loadArt(fileKey, `./art/${fileKey}.png`);
    }
    this.loadArt('node_shrine', './art/node_shrine.png');
    this.loadArt('node_pact', './art/node_pact.png');
    this.loadArt('turret_echo', './art/turret_echo.png');

    // Deployed hardware, orbitals, ordnance & pickups (hand-painted Metal Slug set)
    this.loadArt('deploy_rail_pylon', './art/deploy_rail_pylon.png');
    this.loadArt('deploy_prism_drone', './art/deploy_prism_drone.png');
    this.loadArt('deploy_halo_blade', './art/deploy_halo_blade.png');
    this.loadArt('deploy_grav_flail', './art/deploy_grav_flail.png');
    this.loadArt('deploy_mine', './art/deploy_mine.png');
    this.loadArt('deploy_blink_beacon', './art/deploy_blink_beacon.png');
    this.loadArt('deploy_leviathan_seg', './art/deploy_leviathan_seg.png');
    this.loadArt('deploy_overclock_pad', './art/deploy_overclock_pad.png', false);
    this.loadArt('ord_missile', './art/ord_missile.png');
    this.loadArt('ord_mortar', './art/ord_mortar.png');
    this.loadArt('ord_dagger', './art/ord_dagger.png', false);
    this.loadArt('ord_scythe', './art/ord_scythe.png');
    this.loadArt('pickup_medkit', './art/pickup_medkit.png');
    this.loadArt('pickup_relic_chest', './art/pickup_relic_chest.png');
    this.loadArt('pickup_drop_pod', './art/pickup_drop_pod.png');
    this.loadArt('pickup_magnet', './art/pickup_magnet.png');
    this.loadArt('pickup_xp_cell', './art/pickup_xp_cell.png', false);
    this.loadArt('icon_shard', './art/icon_shard.png', false);

    // Ship Equipment (AUX) physical hardware sprites
    this.loadArt('deploy_aux_ciws', './art/deploy_aux_ciws.png');
    this.loadArt('deploy_aux_painter', './art/deploy_aux_painter.png');
    this.loadArt('deploy_aux_jammer', './art/deploy_aux_jammer.png');
    this.loadArt('deploy_aux_welder', './art/deploy_aux_welder.png');

    // 4-frame hand-painted volumetric military explosion sequence
    this.loadArt('fx_exp_0', './art/fx_exp_0.png', false);
    this.loadArt('fx_exp_1', './art/fx_exp_1.png', false);
    this.loadArt('fx_exp_2', './art/fx_exp_2.png', false);
    this.loadArt('fx_exp_3', './art/fx_exp_3.png', false);

    // Multi-frame hand-painted floor hazard, enemy status & sector zone VFX sequences
    for (const [prefix, count] of [
      ['fx_acid_pool', 4],
      ['fx_void_crater', 4],
      ['fx_singularity', 4],
      ['fx_chrono_rift', 4],
      ['fx_status_corrode', 4],
      ['fx_status_chill', 4],
      ['fx_status_stun', 4],
      ['fx_status_volatile', 2],
      ['fx_status_catalyst', 2],
      ['fx_slag_flame', 4],
      ['fx_gravity_well', 2],
      ['fx_pact_seal', 2]
    ] as const) {
      for (let i = 0; i < count; i++) {
        this.loadArt(`${prefix}_${i}`, `./art/${prefix}_${i}.png`, false);
      }
    }

    // Preload painterly seamless terrain floor tiles & rendered wreckage props!
    for (const sec of ['proving', 'drift', 'helix', 'furnace', 'singularity']) {
      this.loadArt(`tile_${sec}`, `./art/tile_${sec}.jpg`, false);
    }
    for (const prop of ['slab', 'gear', 'grate', 'monolith']) {
      this.loadArt(`prop_${prop}`, `./art/prop_${prop}.png`, false);
    }
    // Interactive Sector Mechanic HD sprites
    this.loadArt('prop_metro_pillar', './art/prop_metro_pillar.png');
    this.loadArt('prop_foundry_grate', './art/prop_foundry_grate.png', false);
    this.loadArt('prop_monolith_rift', './art/prop_monolith_rift.png', false);

    // Warm browser image cache for menu banners, crates, core emblems & painted weapon icons
    for (const src of [
      './art/sector_proving.jpg',
      './art/sector_drift.jpg',
      './art/sector_helix.jpg',
      './art/sector_furnace.jpg',
      './art/sector_singularity.jpg',
      './art/crate_salvage.png',
      './art/crate_classified.png',
      './art/icon_pulse_lance.png',
      './art/icon_halo_blades.png',
      './art/icon_arc_tether.png',
      './art/icon_prism_drones.png',
      './art/icon_void_mortars.png',
      './art/icon_phase_daggers.png',
      './art/icon_chrono_scythe.png',
      './art/icon_ricochet_shard.png',
      './art/icon_nova_pulse.png',
      './art/icon_rail_turret.png',
      './art/icon_frost_nova.png',
      './art/icon_swarm_missiles.png',
      './art/icon_grav_flail.png',
      './art/icon_acid_sprayer.png',
      './art/icon_mirror_beam.png',
      './art/icon_shatter_mine.png',
      './art/icon_core.png',
      './art/icon_core_blink.png',
      './art/icon_core_aegis_dome.png',
      './art/icon_core_siphon.png',
      './art/icon_core_chrono_echo.png',
      './art/icon_core_overclock.png',
      './art/icon_core_singularity_lance.png',
      './art/icon_core_berserk.png',
      './art/icon_core_catalyst_surge.png',
      './art/icon_aux_ciws.png',
      './art/icon_aux_painter.png',
      './art/icon_aux_jammer.png',
      './art/icon_aux_aegis.png',
      './art/icon_aux_decoy.png',
      './art/icon_aux_welder.png',
      './art/icon_shield.png',
      './art/icon_shard.png'
    ]) {
      const preload = new Image();
      preload.decoding = 'async';
      preload.src = src;
    }

    // High-contrast inked arcade projectiles & faceted pickups
    this.bank.set('bullet_coral', this.makeEnemyShellOrb(48, '#ff4d42', '#9e171e', '#fff6dc'));
    this.bank.set('bullet_amber', this.makeDirectionalDiamond(48, '#ffaa2b', '#9e4706', '#fff9de'));
    this.bank.set('bullet_crimson', this.makeDirectionalNeedle(52, '#ff2e5b', '#7a0a24', '#ffffff'));
    this.bank.set('bullet_heavy', this.makeHeavyOrb(64));

    this.bank.set('bullet_cyan', this.makePlayerBolt(48, '#4beee0', '#0c6b66', '#effffe'));
    this.bank.set('bullet_shard', this.makeDirectionalDiamond(46, '#7bf7ff', '#1b6d96', '#ffffff'));
    this.bank.set('bullet_prism', this.makeDirectionalNeedle(44, '#92e2ff', '#3a4bd6', '#ffffff'));
    this.bank.set('bullet_violet', this.makeEnemyShellOrb(48, '#d387ff', '#5b1e96', '#fdf4ff'));

    this.bank.set('xp_small', this.makeDiamond(26, '#45e8d8', '#115e59', '#eafffd'));
    this.bank.set('xp_mid', this.makeDiamond(32, '#72d2ff', '#1d4ed8', '#ffffff'));
    this.bank.set('xp_large', this.makeDiamond(40, '#e5b34c', '#b45309', '#fffbe6'));
    this.bank.set('pickup_heal', this.makeMedCell(40));
    this.bank.set('pickup_blood', this.makeDiamond(36, '#e03e4a', '#78141c', '#ffe6ea'));
    this.bank.set('pickup_shard', this.makeDiamond(40, '#f472b6', '#9d174d', '#fff0f7'));
    this.bank.set('pickup_magnet', this.makeRingOrb(38, '#45e8d8', '#0f766e'));
    this.bank.set('pickup_chest', this.makeRelicChest(44));

    this.bank.set('glow_cyan', this.makeGlow(128, 'rgba(69,232,216,0.58)', 'rgba(15,118,110,0)'));
    this.bank.set('glow_magenta', this.makeGlow(128, 'rgba(232,96,255,0.62)', 'rgba(130,30,190,0)'));
    this.bank.set('glow_coral', this.makeGlow(128, 'rgba(255,82,66,0.58)', 'rgba(180,20,20,0)'));
    this.bank.set('glow_gold', this.makeGlow(128, 'rgba(229,179,76,0.62)', 'rgba(180,100,20,0)'));
    this.bank.set('glow_emerald', this.makeGlow(128, 'rgba(142,224,108,0.56)', 'rgba(40,140,60,0)'));
    this.bank.set('fx_smoke_puff', this.makeSmokePuff(64));
    this.bank.set('fx_acid_glob', this.makeAcidGlob(48));
    this.bank.set('elite_skull', this.makeEliteSkull(32));

    // Biome tiles & grounded ruin props
    this.biomeTiles.set('proving', this.makeBiomeTile('proving'));
    this.biomeTiles.set('drift', this.makeBiomeTile('drift'));
    this.biomeTiles.set('helix', this.makeBiomeTile('helix'));
    this.biomeTiles.set('furnace', this.makeBiomeTile('furnace'));
    this.biomeTiles.set('singularity', this.makeBiomeTile('singularity'));

    this.ruinProps.set('slab', this.makeRuinSlab());
    this.ruinProps.set('girder', this.makeRuinGirder());
    this.ruinProps.set('gear', this.makeRuinGear());
    this.ruinProps.set('pillar', this.makeRuinPillar());
    this.ruinProps.set('hazard_plate', this.makeHazardPlate());
  }

  private loadArt(key: string, src: string, withShadow = true): void {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      this.artReady.add(key);
      if (withShadow) {
        this.buildShadow(key, img);
      }
      if (key.startsWith('ship_')) {
        for (const cb of this.onArtLoadedCallbacks) cb();
      }
    };
    img.src = src;
    this.artImages.set(key, img);
  }

  private buildShadow(key: string, img: HTMLImageElement): void {
    const size = Math.min(160, Math.max(64, img.naturalWidth || 128));
    const [c, ctx] = this.createCanvas(size);
    ctx.drawImage(img, 0, 0, size, size);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.fillRect(0, 0, size, size);
    this.shadowCache.set(key, c);
  }

  get(key: SpriteKey): HTMLCanvasElement {
    if (!this.initialized) this.init();
    return this.bank.get(key)!;
  }

  getCoatedShipArt(
    vesselId: VesselId,
    coating: CoatingItem,
    size = 192
  ): HTMLCanvasElement | HTMLImageElement | null {
    if (!this.initialized) this.init();
    const baseKey = `ship_${vesselId}`;
    if (!this.artReady.has(baseKey)) return null;
    const baseImg = this.artImages.get(baseKey)!;
    if (coating.finishId === 'factory_issue') return baseImg;

    const cacheKey = `${vesselId}:${coating.finishId}:${coating.seed}:${coating.floatVal.toFixed(4)}:${size}`;
    const isThumb = size <= 112;
    const cache = isThumb ? this.coatingThumbCache : this.coatingShipCache;
    const maxEntries = isThumb ? 420 : 90;
    const existing = cache.get(cacheKey);
    if (existing) {
      // Refresh LRU position so active locker thumbnails never evict on repeated taps
      cache.delete(cacheKey);
      cache.set(cacheKey, existing);
      return existing;
    }

    const baked = bakeCoatedShipCanvas(baseImg, coating, size);
    if (cache.size >= maxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    cache.set(cacheKey, baked);
    return baked;
  }

  /** Pre-baked directional bullet & trail sprites cached by color so dense combat never allocates per-frame gradients. */
  getRicochetSprite(color: string): HTMLCanvasElement {
    const key = `ric:${color}`;
    const hit = this.dynamicFxSprites.get(key);
    if (hit) return hit;
    const c = document.createElement('canvas');
    c.width = 48;
    c.height = 16;
    const ctx = c.getContext('2d')!;
    const cx = 32;
    const cy = 8;
    const wake = ctx.createLinearGradient(cx - 26, cy, cx + 10, cy);
    wake.addColorStop(0, 'rgba(92, 232, 224, 0)');
    wake.addColorStop(0.55, color);
    wake.addColorStop(1, '#ffffff');
    ctx.strokeStyle = wake;
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx + 11, cy);
    ctx.lineTo(cx + 1, cy - 2.2);
    ctx.lineTo(cx - 7, cy);
    ctx.lineTo(cx + 1, cy + 2.2);
    ctx.closePath();
    ctx.fill();
    this.dynamicFxSprites.set(key, c);
    return c;
  }

  getFrostShrapnelSprite(color: string): HTMLCanvasElement {
    const key = `frs:${color}`;
    const hit = this.dynamicFxSprites.get(key);
    if (hit) return hit;
    const c = document.createElement('canvas');
    c.width = 40;
    c.height = 16;
    const ctx = c.getContext('2d')!;
    const cx = 24;
    const cy = 8;
    const streak = ctx.createLinearGradient(cx - 19, cy, cx + 8, cy);
    streak.addColorStop(0, 'rgba(92, 232, 255, 0)');
    streak.addColorStop(0.65, color);
    streak.addColorStop(1, '#ffffff');
    ctx.strokeStyle = streak;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - 19, cy);
    ctx.lineTo(cx + 7, cy);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.strokeStyle = '#07222c';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(cx + 11, cy);
    ctx.lineTo(cx + 1, cy - 3.2);
    ctx.lineTo(cx - 9, cy);
    ctx.lineTo(cx + 1, cy + 3.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx + 8.5, cy);
    ctx.lineTo(cx + 1.5, cy - 1.2);
    ctx.lineTo(cx - 4, cy);
    ctx.lineTo(cx + 1.5, cy + 1.2);
    ctx.closePath();
    ctx.fill();
    this.dynamicFxSprites.set(key, c);
    return c;
  }

  getDaggerTrailSprite(evolved: boolean): HTMLCanvasElement {
    const key = evolved ? 'dag:evo' : 'dag:std';
    const hit = this.dynamicFxSprites.get(key);
    if (hit) return hit;
    const c = document.createElement('canvas');
    c.width = 28;
    c.height = 10;
    const ctx = c.getContext('2d')!;
    const streak = ctx.createLinearGradient(2, 5, 26, 5);
    streak.addColorStop(0, 'rgba(255, 102, 229, 0)');
    streak.addColorStop(1, evolved ? '#f6c453' : '#ff66e5');
    ctx.strokeStyle = streak;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(2, 5);
    ctx.lineTo(22, 5);
    ctx.stroke();
    this.dynamicFxSprites.set(key, c);
    return c;
  }

  private makeSmokePuff(size: number): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;
    const g = ctx.createRadialGradient(half, half, 0.5, half, half, half);
    g.addColorStop(0, 'rgba(42, 39, 36, 0.68)');
    g.addColorStop(0.6, 'rgba(30, 28, 26, 0.36)');
    g.addColorStop(1, 'rgba(20, 18, 18, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return c;
  }

  private makeAcidGlob(size: number): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;
    const r = size * 0.36;
    const g = ctx.createRadialGradient(half + r * 0.15, half, 0.5, half, half, r * 1.25);
    g.addColorStop(0, '#ecffe0');
    g.addColorStop(0.45, '#76d94c');
    g.addColorStop(0.85, 'rgba(42, 108, 24, 0.65)');
    g.addColorStop(1, 'rgba(20, 60, 12, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(half, half, r * 1.3, r * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }

  private makeEliteSkull(size: number): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(size);
    const s = size / 32;
    ctx.save();
    ctx.scale(s, s);

    // Dark obsidian backing badge for contrast over any terrain or projectile
    ctx.fillStyle = 'rgba(12, 10, 8, 0.94)';
    ctx.strokeStyle = '#f2be4a';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(16, 16, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cranium dome + cheekbones + jaw silhouette
    const craniumGrad = ctx.createLinearGradient(16, 5, 16, 26);
    craniumGrad.addColorStop(0, '#fff4cf');
    craniumGrad.addColorStop(0.65, '#f0be4a');
    craniumGrad.addColorStop(1, '#c98824');
    ctx.fillStyle = craniumGrad;
    ctx.strokeStyle = '#1b1208';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(8.2, 17.5);
    ctx.bezierCurveTo(6.6, 10.4, 10.6, 6.2, 16, 6.2);
    ctx.bezierCurveTo(21.4, 6.2, 25.4, 10.4, 23.8, 17.5);
    ctx.lineTo(21.6, 20.4);
    ctx.lineTo(20.6, 25.2);
    ctx.lineTo(11.4, 25.2);
    ctx.lineTo(10.4, 20.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Angry slanted eye sockets
    ctx.fillStyle = '#18100a';
    ctx.beginPath();
    ctx.moveTo(10.0, 14.2);
    ctx.lineTo(14.5, 15.6);
    ctx.lineTo(13.4, 18.4);
    ctx.lineTo(10.2, 17.6);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(22.0, 14.2);
    ctx.lineTo(17.5, 15.6);
    ctx.lineTo(18.6, 18.4);
    ctx.lineTo(21.8, 17.6);
    ctx.closePath();
    ctx.fill();

    // Glowing crimson eye pinpoints
    ctx.fillStyle = '#ff4b3a';
    ctx.beginPath();
    ctx.arc(12.2, 16.3, 1.05, 0, Math.PI * 2);
    ctx.arc(19.8, 16.3, 1.05, 0, Math.PI * 2);
    ctx.fill();

    // Nasal cavity triangle
    ctx.fillStyle = '#18100a';
    ctx.beginPath();
    ctx.moveTo(16, 18.2);
    ctx.lineTo(14.7, 20.8);
    ctx.lineTo(17.3, 20.8);
    ctx.closePath();
    ctx.fill();

    // Jaw teeth slots
    ctx.strokeStyle = '#18100a';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(13.6, 22.4);
    ctx.lineTo(13.6, 25.2);
    ctx.moveTo(16, 22.4);
    ctx.lineTo(16, 25.2);
    ctx.moveTo(18.4, 22.4);
    ctx.lineTo(18.4, 25.2);
    ctx.stroke();

    ctx.restore();
    return c;
  }

  getPaintedBiomeTile(sector: SectorId): HTMLImageElement | null {
    if (!this.initialized) this.init();
    const key = `tile_${sector}`;
    return this.artReady.has(key) ? this.artImages.get(key) ?? null : null;
  }

  getPaintedProp(key: 'slab' | 'gear' | 'grate' | 'monolith'): HTMLImageElement | null {
    if (!this.initialized) this.init();
    const full = `prop_${key}`;
    return this.artReady.has(full) ? this.artImages.get(full) ?? null : null;
  }

  getShipArt(vesselId: VesselId, skinId: SkinId): HTMLCanvasElement | HTMLImageElement | null {
    if (!this.initialized) this.init();
    const baseKey = `ship_${vesselId}`;
    if (!this.artReady.has(baseKey)) return null;
    const baseImg = this.artImages.get(baseKey)!;
    if (skinId === 'cyanide') return baseImg;

    const cacheKey = `${vesselId}:${skinId}`;
    const existing = this.skinShipCache.get(cacheKey);
    if (existing) return existing;

    const skin = SKINS[skinId];
    const S = 192;
    const [c, ctx] = this.createCanvas(S);
    ctx.drawImage(baseImg, 0, 0, S, S);

    // Luminance-preserving chassis finish tinting (keeps rivets, metal scratches & highlights!)
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';

    if (skinId === 'ink') {
      // Stark monochrome weathered bone & ink look
      ctx.fillStyle = 'rgba(20, 20, 24, 0.45)';
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillRect(0, 0, S, S);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(240, 236, 224, 0.22)';
      ctx.fillRect(0, 0, S, S);
    } else if (skinId === 'ronin') {
      // Cream & crimson oxide armor glaze
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = 'rgba(208, 62, 54, 0.58)';
      ctx.fillRect(0, 0, S, S);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(236, 224, 204, 0.16)';
      ctx.fillRect(0, 0, S, S);
    } else {
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = skin.accent;
      ctx.globalAlpha = skinId === 'gilded' || skinId === 'sakura' ? 0.58 : 0.48;
      ctx.fillRect(0, 0, S, S);

      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = skin.hullTrim;
      ctx.globalAlpha = 0.22;
      ctx.fillRect(0, 0, S, S);
    }
    ctx.restore();

    // Restore original crisp alpha channel so zero edge bleed happens
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(baseImg, 0, 0, S, S);

    this.skinShipCache.set(cacheKey, c);
    return c;
  }

  getShipShadow(vesselId: VesselId): HTMLCanvasElement | null {
    return this.shadowCache.get(`ship_${vesselId}`) ?? null;
  }

  getEnemyArt(kind: EnemyKind): HTMLImageElement | null {
    if (!this.initialized) this.init();
    const key = ENEMY_ART_MAP[kind];
    if (!key || !this.artReady.has(key)) return null;
    return this.artImages.get(key) ?? null;
  }

  /**
   * Returns a cached Elite Commander skin variant of an enemy's sprite:
   * forged-gold silhouette rim + luminance-preserving obsidian/crimson/gold war-paint pattern.
   * Variants: 0 = Gilded Hazard Stripes, 1 = Crimson Ace Chevrons, 2 = Apex Splinter Camo.
   */
  getEliteEnemyArt(kind: EnemyKind, variant: 0 | 1 | 2 = 0): HTMLCanvasElement | HTMLImageElement | null {
    if (!this.initialized) this.init();
    const baseKey = ENEMY_ART_MAP[kind];
    if (!baseKey || !this.artReady.has(baseKey)) return null;
    const baseImg = this.artImages.get(baseKey);
    if (!baseImg) return null;

    const v = ((variant % 3) + 3) % 3;
    const cacheKey = `${kind}:${v}`;
    const existing = this.eliteEnemyCache.get(cacheKey);
    if (existing) return existing;

    const S = 144;
    const pad = 4;
    const drawS = S - pad * 2;
    const [out, outCtx] = this.createCanvas(S);

    // 1. Solid gold silhouette mask for crisp forged-gold hull rim
    const [rim, rimCtx] = this.createCanvas(S);
    rimCtx.drawImage(baseImg, pad, pad, drawS, drawS);
    rimCtx.globalCompositeOperation = 'source-in';
    rimCtx.fillStyle = v === 1 ? '#ff7b3b' : '#f5c542';
    rimCtx.fillRect(0, 0, S, S);

    const rimDirs: Array<[number, number]> = [
      [-2.5, 0], [2.5, 0], [0, -2.5], [0, 2.5],
      [-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]
    ];
    for (const [ox, oy] of rimDirs) {
      outCtx.drawImage(rim, ox, oy);
    }

    // Thin dark metallic recess between gold rim and painted armor
    const [darkRim, darkRimCtx] = this.createCanvas(S);
    darkRimCtx.drawImage(baseImg, pad, pad, drawS, drawS);
    darkRimCtx.globalCompositeOperation = 'source-in';
    darkRimCtx.fillStyle = 'rgba(14, 10, 8, 0.85)';
    darkRimCtx.fillRect(0, 0, S, S);
    for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      outCtx.drawImage(darkRim, ox, oy);
    }

    // 2. Bake Commander War-Paint directly onto the enemy's painted chassis
    const [hull, hCtx] = this.createCanvas(S);
    hCtx.drawImage(baseImg, pad, pad, drawS, drawS);

    hCtx.save();
    hCtx.globalCompositeOperation = 'source-atop';

    // Dark anodized gunmetal/crimson-obsidian armor base grade
    hCtx.globalCompositeOperation = 'multiply';
    hCtx.fillStyle = v === 1 ? 'rgba(175, 118, 118, 0.82)' : 'rgba(155, 148, 142, 0.84)';
    hCtx.fillRect(0, 0, S, S);

    // Distinct identifiable war-paint pattern masked strictly inside hull silhouette
    hCtx.globalCompositeOperation = 'source-atop';
    if (v === 0) {
      // Pattern 0: Industrial Gilded Hazard Stripes + Crimson Pin-Lines
      hCtx.save();
      hCtx.translate(S / 2, S / 2);
      hCtx.rotate(-0.62);
      for (let x = -S; x < S; x += 24) {
        hCtx.fillStyle = 'rgba(248, 198, 66, 0.52)';
        hCtx.fillRect(x, -S, 10, S * 2);
        hCtx.fillStyle = 'rgba(16, 12, 10, 0.44)';
        hCtx.fillRect(x + 10, -S, 11, S * 2);
        hCtx.fillStyle = 'rgba(235, 58, 52, 0.58)';
        hCtx.fillRect(x + 21, -S, 3, S * 2);
      }
      hCtx.restore();
    } else if (v === 1) {
      // Pattern 1: Crimson Ace Wing Plates + Bold Forward Gold V-Chevrons
      hCtx.fillStyle = 'rgba(218, 38, 50, 0.42)';
      hCtx.fillRect(0, 0, S * 0.34, S);
      hCtx.fillRect(S * 0.66, 0, S * 0.34, S);

      // Center obsidian racing band
      hCtx.fillStyle = 'rgba(16, 12, 12, 0.45)';
      hCtx.fillRect(S * 0.38, 0, S * 0.24, S);

      // Twin crisp golden tactical V-chevrons pointing toward nose (top of sprite)
      hCtx.strokeStyle = 'rgba(255, 214, 96, 0.82)';
      hCtx.lineWidth = 7;
      hCtx.lineJoin = 'miter';
      for (const yOff of [42, 74, 106]) {
        hCtx.beginPath();
        hCtx.moveTo(S * 0.16, yOff + 22);
        hCtx.lineTo(S * 0.5, yOff - 6);
        hCtx.lineTo(S * 0.84, yOff + 22);
        hCtx.stroke();
      }
    } else {
      // Pattern 2: Apex Tactical Splinter / Dazzle Camo (Gold, Crimson & Obsidian shards)
      const poly = (pts: Array<[number, number]>, color: string) => {
        hCtx.fillStyle = color;
        hCtx.beginPath();
        pts.forEach(([px, py], i) => {
          if (i === 0) hCtx.moveTo(px * S, py * S);
          else hCtx.lineTo(px * S, py * S);
        });
        hCtx.closePath();
        hCtx.fill();
      };
      poly([[0, 0.12], [0.58, 0.0], [0.42, 0.42], [0.0, 0.46]], 'rgba(246, 192, 64, 0.48)');
      poly([[0.54, 0.08], [1.0, 0.22], [0.88, 0.58], [0.44, 0.44]], 'rgba(18, 14, 16, 0.48)');
      poly([[0.06, 0.48], [0.52, 0.38], [0.64, 0.78], [0.18, 0.92]], 'rgba(222, 42, 62, 0.48)');
      poly([[0.56, 0.52], [1.0, 0.46], [1.0, 0.86], [0.48, 0.94]], 'rgba(246, 196, 68, 0.48)');
      // Crisp bright gold fracture seam lines
      hCtx.strokeStyle = 'rgba(255, 232, 145, 0.72)';
      hCtx.lineWidth = 2.4;
      hCtx.beginPath();
      hCtx.moveTo(0, 0.46 * S);
      hCtx.lineTo(0.52 * S, 0.38 * S);
      hCtx.lineTo(1.0 * S, 0.46 * S);
      hCtx.moveTo(0.42 * S, 0.42 * S);
      hCtx.lineTo(0.58 * S, 0.0);
      hCtx.stroke();
    }

    // Subtle anodized metallic sheen over center armor
    hCtx.globalCompositeOperation = 'lighter';
    const sheen = hCtx.createRadialGradient(S * 0.48, S * 0.4, 4, S * 0.5, S * 0.5, S * 0.45);
    sheen.addColorStop(0, 'rgba(255, 226, 140, 0.26)');
    sheen.addColorStop(0.55, 'rgba(240, 160, 48, 0.08)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');
    hCtx.fillStyle = sheen;
    hCtx.fillRect(0, 0, S, S);

    // Preserve exact hull alpha boundary
    hCtx.globalCompositeOperation = 'destination-in';
    hCtx.drawImage(baseImg, pad, pad, drawS, drawS);
    hCtx.restore();

    outCtx.drawImage(hull, 0, 0);
    this.eliteEnemyCache.set(cacheKey, out);
    return out;
  }

  getEnemyShadow(kind: EnemyKind): HTMLCanvasElement | null {
    const key = ENEMY_ART_MAP[kind];
    if (!key) return null;
    return this.shadowCache.get(key) ?? null;
  }

  getNodeArt(kind: 'shrine' | 'pact_altar'): HTMLImageElement | null {
    if (!this.initialized) this.init();
    const key = kind === 'shrine' ? 'node_shrine' : 'node_pact';
    if (!this.artReady.has(key)) return null;
    return this.artImages.get(key) ?? null;
  }

  getTurretEchoArt(): HTMLImageElement | null {
    if (!this.initialized) this.init();
    if (!this.artReady.has('turret_echo')) return null;
    return this.artImages.get('turret_echo') ?? null;
  }

  getTurretEchoShadow(): HTMLCanvasElement | null {
    return this.shadowCache.get('turret_echo') ?? null;
  }

  getArt(key: string): HTMLImageElement | null {
    if (!this.initialized) this.init();
    if (!this.artReady.has(key)) return null;
    return this.artImages.get(key) ?? null;
  }

  getShadow(key: string): HTMLCanvasElement | null {
    return this.shadowCache.get(key) ?? null;
  }

  getBiomeTile(sector: SectorId): HTMLCanvasElement {
    if (!this.initialized) this.init();
    return this.biomeTiles.get(sector)!;
  }

  getRuinProp(key: RuinPropKey): HTMLCanvasElement {
    if (!this.initialized) this.init();
    return this.ruinProps.get(key)!;
  }

  private createCanvas(size: number, h = size): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = h;
    const ctx = c.getContext('2d')!;
    return [c, ctx];
  }

  private seededRand(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  private makeBiomeTile(sector: SectorId): HTMLCanvasElement {
    const S = 256;
    const [c, ctx] = this.createCanvas(S);
    const rand = this.seededRand(
      sector === 'proving'
        ? 55
        : sector === 'drift'
          ? 101
          : sector === 'helix'
            ? 202
            : sector === 'furnace'
              ? 303
              : 404
    );

    const baseColor =
      sector === 'proving'
        ? '#181c22'
        : sector === 'drift'
          ? '#1b1b20'
          : sector === 'helix'
            ? '#151e1c'
            : sector === 'furnace'
              ? '#201514'
              : '#17161c';
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, S, S);

    for (let i = 0; i < 24; i++) {
      const x = rand() * S;
      const y = rand() * S;
      const r = 18 + rand() * 44;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      if (sector === 'proving') {
        g.addColorStop(0, i % 3 === 0 ? 'rgba(90, 114, 142, 0.12)' : 'rgba(8, 10, 14, 0.22)');
      } else if (sector === 'drift') {
        g.addColorStop(0, i % 3 === 0 ? 'rgba(98, 90, 78, 0.14)' : 'rgba(8, 8, 12, 0.22)');
      } else if (sector === 'helix') {
        g.addColorStop(0, i % 2 === 0 ? 'rgba(64, 114, 78, 0.16)' : 'rgba(10, 16, 15, 0.24)');
      } else if (sector === 'furnace') {
        g.addColorStop(0, i % 3 === 0 ? 'rgba(145, 58, 28, 0.16)' : 'rgba(10, 6, 6, 0.26)');
      } else {
        g.addColorStop(0, i % 3 === 0 ? 'rgba(154, 126, 70, 0.12)' : 'rgba(9, 8, 14, 0.22)');
      }
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    }

    ctx.strokeStyle =
      sector === 'furnace'
        ? 'rgba(0, 0, 0, 0.44)'
        : sector === 'singularity'
          ? 'rgba(229, 179, 76, 0.09)'
          : 'rgba(0, 0, 0, 0.34)';
    ctx.lineWidth = 2;

    if (sector === 'proving' || sector === 'drift') {
      ctx.strokeRect(1, 1, 126, 126);
      ctx.strokeRect(129, 1, 126, 126);
      ctx.strokeRect(1, 129, 126, 126);
      ctx.strokeRect(129, 129, 126, 126);
      ctx.fillStyle =
        sector === 'proving' ? 'rgba(164, 198, 228, 0.075)' : 'rgba(218, 200, 158, 0.065)';
      ctx.fillRect(124, 18, 6, 54);
      ctx.fillRect(124, 148, 6, 54);
    } else if (sector === 'helix') {
      for (let gx = 0; gx < S; gx += 64) {
        for (let gy = 0; gy < S; gy += 64) {
          ctx.strokeRect(gx + 1, gy + 1, 62, 62);
        }
      }
      ctx.strokeStyle = 'rgba(130, 110, 92, 0.24)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(86, 0);
      ctx.lineTo(86, S);
      ctx.moveTo(170, 0);
      ctx.lineTo(170, S);
      ctx.stroke();
      ctx.fillStyle = 'rgba(16, 14, 13, 0.35)';
      for (let ry = 8; ry < S; ry += 32) {
        ctx.fillRect(74, ry, 108, 6);
      }
    } else if (sector === 'furnace') {
      for (let gx = 0; gx < S; gx += 128) {
        for (let gy = 0; gy < S; gy += 128) {
          ctx.strokeRect(gx + 2, gy + 2, 124, 124);
          ctx.fillStyle = 'rgba(255, 195, 165, 0.11)';
          for (const [rx, ry] of [
            [10, 10],
            [118, 10],
            [10, 118],
            [118, 118]
          ]) {
            ctx.beginPath();
            ctx.arc(gx + rx, gy + ry, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.strokeStyle = 'rgba(255, 106, 38, 0.24)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(18, 92);
      ctx.lineTo(66, 118);
      ctx.lineTo(110, 108);
      ctx.lineTo(154, 142);
      ctx.stroke();
    } else {
      ctx.strokeRect(2, 2, 124, 124);
      ctx.strokeRect(130, 2, 124, 124);
      ctx.strokeRect(2, 130, 124, 124);
      ctx.strokeRect(130, 130, 124, 124);
      ctx.strokeStyle = 'rgba(229, 179, 76, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(128, 128, 56, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.44)';
    ctx.lineWidth = 1;
    for (let k = 0; k < 5; k++) {
      let cx = rand() * S;
      let cy = rand() * S;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let seg = 0; seg < 4; seg++) {
        cx += (rand() - 0.5) * 34;
        cy += (rand() - 0.5) * 34;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }

    for (let p = 0; p < 520; p++) {
      const px = Math.floor(rand() * S);
      const py = Math.floor(rand() * S);
      ctx.fillStyle = rand() > 0.52 ? 'rgba(235, 228, 212, 0.055)' : 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(px, py, 2, 2);
    }
    return c;
  }

  private makeRuinSlab(): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(110, 74);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.fillRect(18, 22, 74, 42);
    ctx.fillStyle = '#2d2d33';
    ctx.beginPath();
    ctx.moveTo(14, 16);
    ctx.lineTo(84, 14);
    ctx.lineTo(90, 52);
    ctx.lineTo(54, 58);
    ctx.lineTo(16, 52);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#47464e';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.strokeStyle = '#7c432c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(82, 24);
    ctx.lineTo(104, 21);
    ctx.moveTo(84, 38);
    ctx.lineTo(101, 41);
    ctx.moveTo(15, 32);
    ctx.lineTo(4, 34);
    ctx.stroke();
    return c;
  }

  private makeRuinGirder(): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(130, 44);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.fillRect(10, 18, 114, 18);
    ctx.fillStyle = '#4a3128';
    ctx.fillRect(6, 12, 116, 18);
    ctx.fillStyle = '#694334';
    ctx.fillRect(6, 12, 116, 4);
    ctx.fillStyle = '#2e1d18';
    ctx.fillRect(6, 26, 116, 4);
    ctx.fillStyle = '#18181c';
    for (let x = 18; x < 108; x += 22) {
      ctx.fillRect(x, 18, 12, 6);
    }
    return c;
  }

  private makeRuinGear(): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(96, 96);
    ctx.save();
    ctx.translate(48, 48);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.arc(4, 5, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#383229';
    ctx.strokeStyle = '#695c46';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 20; i++) {
      const a = (i * Math.PI) / 10;
      const r = i % 2 === 0 ? 35 : 27;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1a191d';
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return c;
  }

  private makeRuinPillar(): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(72, 72);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.arc(40, 42, 22, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(30, 30, 4, 36, 36, 22);
    g.addColorStop(0, '#44444c');
    g.addColorStop(1, '#232329');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(36, 36, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5c5a63';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    return c;
  }

  private makeHazardPlate(): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(90, 90);
    ctx.fillStyle = '#25262b';
    ctx.fillRect(10, 10, 70, 70);
    ctx.strokeStyle = '#3e4047';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, 70, 70);
    ctx.save();
    ctx.beginPath();
    ctx.rect(12, 66, 66, 12);
    ctx.clip();
    ctx.fillStyle = 'rgba(218, 165, 42, 0.36)';
    for (let x = 0; x < 96; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x, 66);
      ctx.lineTo(x + 7, 66);
      ctx.lineTo(x + 1, 78);
      ctx.lineTo(x - 6, 78);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return c;
  }

  private makeGlow(size: number, inner: string, outer: string): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;
    const g = ctx.createRadialGradient(half, half, 0, half, half, half);
    g.addColorStop(0, inner);
    g.addColorStop(0.45, inner.replace(/0\.\d+\)/, '0.2)'));
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return c;
  }

  private makeEnemyShellOrb(size: number, mid: string, outer: string, core: string): HTMLCanvasElement {
    // Gritty directional molten incendiary tracer slug pointing RIGHT (+X)
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;

    // Soft scorching thermal bloom (no sharp sticker edge)
    const aura = ctx.createRadialGradient(half + 2, half, 1, half, half, half * 0.96);
    aura.addColorStop(0, mid + 'aa');
    aura.addColorStop(0.45, outer + '66');
    aura.addColorStop(1, outer + '00');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(half, half);

    // Short fiery cinder wake streaming behind the round
    const wake = ctx.createLinearGradient(-half * 0.9, 0, half * 0.2, 0);
    wake.addColorStop(0, outer + '00');
    wake.addColorStop(0.55, outer + '99');
    wake.addColorStop(1, mid);
    ctx.fillStyle = wake;
    ctx.beginPath();
    ctx.moveTo(half * 0.2, -half * 0.24);
    ctx.lineTo(-half * 0.92, -half * 0.06);
    ctx.lineTo(-half * 0.92, half * 0.06);
    ctx.lineTo(half * 0.2, half * 0.24);
    ctx.closePath();
    ctx.fill();

    // Stubby scorched gunmetal rear sabot collar
    ctx.fillStyle = '#2c2220';
    ctx.fillRect(-half * 0.34, -half * 0.22, half * 0.24, half * 0.44);

    // Glowing molten incendiary warhead body (emissive center-hot, matte heat gradient)
    const warG = ctx.createRadialGradient(half * 0.16, 0, 1, half * 0.08, 0, half * 0.46);
    warG.addColorStop(0, core);
    warG.addColorStop(0.42, '#ff9838');
    warG.addColorStop(0.78, mid);
    warG.addColorStop(1, outer);
    ctx.fillStyle = warG;
    ctx.beginPath();
    ctx.moveTo(half * 0.62, 0);
    ctx.quadraticCurveTo(half * 0.34, -half * 0.34, -half * 0.24, -half * 0.26);
    ctx.lineTo(-half * 0.36, 0);
    ctx.lineTo(-half * 0.24, half * 0.26);
    ctx.quadraticCurveTo(half * 0.34, half * 0.34, half * 0.62, 0);
    ctx.closePath();
    ctx.fill();

    // Blazing incandescent center core (centered, NOT a plastic marble dot!)
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.ellipse(half * 0.18, 0, half * 0.24, half * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return c;
  }

  private makeDirectionalDiamond(size: number, mid: string, outer: string, core: string): HTMLCanvasElement {
    // Gritty forged incendiary brass-steel flechette bolt pointing RIGHT (+X)
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;

    const aura = ctx.createRadialGradient(half + 2, half, 1, half, half, half * 0.92);
    aura.addColorStop(0, mid + '88');
    aura.addColorStop(0.55, outer + '38');
    aura.addColorStop(1, outer + '00');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(half, half);

    // Tapered exhaust streak
    const wake = ctx.createLinearGradient(-half * 0.94, 0, 0, 0);
    wake.addColorStop(0, outer + '00');
    wake.addColorStop(1, mid + 'aa');
    ctx.fillStyle = wake;
    ctx.beginPath();
    ctx.moveTo(0, -half * 0.18);
    ctx.lineTo(-half * 0.94, 0);
    ctx.lineTo(0, half * 0.18);
    ctx.closePath();
    ctx.fill();

    // Matte forged metallic warhead
    const rx = half * 0.78;
    const ry = half * 0.32;
    ctx.beginPath();
    ctx.moveTo(rx, 0);
    ctx.lineTo(0, -ry);
    ctx.lineTo(-half * 0.45, -ry * 0.45);
    ctx.lineTo(-half * 0.28, 0);
    ctx.lineTo(-half * 0.45, ry * 0.45);
    ctx.lineTo(0, ry);
    ctx.closePath();

    const g = ctx.createLinearGradient(-half * 0.45, 0, rx, 0);
    g.addColorStop(0, '#3a2c24');
    g.addColorStop(0.35, outer);
    g.addColorStop(0.75, mid);
    g.addColorStop(1, core);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(20, 14, 12, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Hot white-gold center energy spine
    ctx.strokeStyle = core;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(-half * 0.18, 0);
    ctx.lineTo(rx * 0.78, 0);
    ctx.stroke();
    ctx.restore();
    return c;
  }

  private makeDirectionalNeedle(size: number, mid: string, outer: string, core: string): HTMLCanvasElement {
    // Razor-sharp AP railgun tracer spike pointing RIGHT (+X)
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;

    const aura = ctx.createRadialGradient(half + 4, half, 1, half, half, half * 0.92);
    aura.addColorStop(0, mid + '85');
    aura.addColorStop(0.55, outer + '2c');
    aura.addColorStop(1, outer + '00');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(half, half);
    const tip = half * 0.9;
    const tail = -half * 0.9;
    const fin = half * 0.2;

    const g = ctx.createLinearGradient(tail, 0, tip, 0);
    g.addColorStop(0, outer + '00');
    g.addColorStop(0.32, outer + 'cc');
    g.addColorStop(0.72, mid);
    g.addColorStop(1, core);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(tip, 0);
    ctx.lineTo(half * 0.15, -fin);
    ctx.lineTo(tail, -fin * 0.25);
    ctx.lineTo(tail, fin * 0.25);
    ctx.lineTo(half * 0.15, fin);
    ctx.closePath();
    ctx.fill();

    // Blazing kinetic core wire
    ctx.strokeStyle = core;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-half * 0.35, 0);
    ctx.lineTo(tip * 0.92, 0);
    ctx.stroke();
    ctx.restore();
    return c;
  }

  private makePlayerBolt(size: number, mid: string, outer: string, core: string): HTMLCanvasElement {
    // High-velocity kinetic railgun tracer streak pointing RIGHT (+X)
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;

    const aura = ctx.createRadialGradient(half + 4, half, 1, half, half, half * 0.9);
    aura.addColorStop(0, mid + '7a');
    aura.addColorStop(0.52, outer + '2a');
    aura.addColorStop(1, outer + '00');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(half, half);
    const tip = half * 0.88;
    const rear = -half * 0.86;
    const w = half * 0.17;

    // Tapered ionized tracer wake
    const wake = ctx.createLinearGradient(rear, 0, tip, 0);
    wake.addColorStop(0, mid + '00');
    wake.addColorStop(0.35, outer + 'cc');
    wake.addColorStop(0.78, mid);
    wake.addColorStop(1, core);
    ctx.fillStyle = wake;
    ctx.beginPath();
    ctx.moveTo(tip, 0);
    ctx.lineTo(half * 0.12, -w * 1.15);
    ctx.lineTo(rear, -w * 0.28);
    ctx.lineTo(rear, w * 0.28);
    ctx.lineTo(half * 0.12, w * 1.15);
    ctx.closePath();
    ctx.fill();

    // Subtle machined tungsten/brass sabot band near base of round
    ctx.fillStyle = '#a88749';
    ctx.fillRect(-half * 0.16, -w * 0.72, half * 0.18, w * 1.44);

    // Searing incandescent core needle
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.moveTo(tip * 0.95, 0);
    ctx.lineTo(half * 0.1, -w * 0.52);
    ctx.lineTo(-half * 0.42, 0);
    ctx.lineTo(half * 0.1, w * 0.52);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return c;
  }

  private makeHeavyOrb(size: number): HTMLCanvasElement {
    // Scorched dark-iron slag-core artillery shell cracking open with molten volcanic plasma!
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;

    const aura = ctx.createRadialGradient(half, half, half * 0.18, half, half, half);
    aura.addColorStop(0, 'rgba(255, 178, 66, 0.9)');
    aura.addColorStop(0.5, 'rgba(224, 58, 32, 0.52)');
    aura.addColorStop(1, 'rgba(110, 14, 12, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.fill();

    const r = half * 0.58;
    // Blazing molten magma interior
    const coreG = ctx.createRadialGradient(half, half, 1, half, half, r * 0.96);
    coreG.addColorStop(0, '#fffce0');
    coreG.addColorStop(0.4, '#ffae38');
    coreG.addColorStop(0.8, '#d9321c');
    coreG.addColorStop(1, '#4a120e');
    ctx.fillStyle = coreG;
    ctx.beginPath();
    ctx.arc(half, half, r, 0, Math.PI * 2);
    ctx.fill();

    // 4 weathered dark charcoal-iron armor containment shell plates framing glowing magma fissures
    ctx.fillStyle = '#2d2725';
    ctx.strokeStyle = '#141110';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const a0 = (i * Math.PI) / 2 + 0.22;
      const a1 = a0 + Math.PI / 2 - 0.44;
      ctx.beginPath();
      ctx.arc(half, half, r * 1.04, a0, a1);
      ctx.arc(half, half, r * 0.58, a1, a0, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Center glowing molten core eye
    ctx.fillStyle = '#fff9d6';
    ctx.beginPath();
    ctx.arc(half, half, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
    return c;
  }

  private makeDiamond(size: number, mid: string, outer: string, core: string): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;
    const g = ctx.createRadialGradient(half, half, 1, half, half, half);
    g.addColorStop(0, mid + 'aa');
    g.addColorStop(0.55, outer + '44');
    g.addColorStop(1, outer + '00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.translate(half, half);
    ctx.fillStyle = mid;
    ctx.strokeStyle = '#121318';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -half * 0.62);
    ctx.lineTo(half * 0.44, 0);
    ctx.lineTo(0, half * 0.62);
    ctx.lineTo(-half * 0.44, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.moveTo(0, -half * 0.32);
    ctx.lineTo(half * 0.2, 0);
    ctx.lineTo(0, half * 0.32);
    ctx.lineTo(-half * 0.2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return c;
  }

  private makeMedCell(size: number): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;
    ctx.fillStyle = '#1f2924';
    ctx.strokeStyle = '#8ee06c';
    ctx.lineWidth = 2;
    ctx.fillRect(half - 10, half - 10, 20, 20);
    ctx.strokeRect(half - 10, half - 10, 20, 20);
    ctx.fillStyle = '#eaffea';
    ctx.fillRect(half - 2, half - 6, 4, 12);
    ctx.fillRect(half - 6, half - 2, 12, 4);
    return c;
  }

  private makeRelicChest(size: number): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;
    ctx.fillStyle = '#332818';
    ctx.strokeStyle = '#e5b34c';
    ctx.lineWidth = 2.2;
    ctx.fillRect(half - 12, half - 9, 24, 18);
    ctx.strokeRect(half - 12, half - 9, 24, 18);
    ctx.fillStyle = '#e5b34c';
    ctx.fillRect(half - 12, half - 2, 24, 4);
    ctx.fillStyle = '#45e8d8';
    ctx.fillRect(half - 3, half - 4, 6, 8);
    return c;
  }

  private makeRingOrb(size: number, color: string, outer: string): HTMLCanvasElement {
    const [c, ctx] = this.createCanvas(size);
    const half = size / 2;
    const g = ctx.createRadialGradient(half, half, 2, half, half, half);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, color + 'aa');
    g.addColorStop(1, outer + '00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.56, 0, Math.PI * 2);
    ctx.stroke();
    return c;
  }
}

export const sprites = new SpriteBank();
