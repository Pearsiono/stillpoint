import './styles.css';
import { sound } from './audio';
import { bridge } from './bridge';
import { loadMetaSave, parseMetaSaveJson, persistMetaSave, pickBetterSave } from './data/meta';
import { fetchLiveNews } from './data/news';
import { StillpointGame } from './engine/game';
import { HudView } from './ui/hud';
import { OverlayController } from './ui/menus';

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

  const save = loadMetaSave();
  sound.setSettings(save.settings.music, save.settings.sfx);
  sound.setSector(save.selectedSector);
  bridge.setHapticsEnabled(save.settings.haptics);

  let game!: StillpointGame;

  const hud = new HudView(uiRoot, () => {
    game.pauseGame();
  });

  const overlays = new OverlayController(uiRoot, save, {
    onStartRun: () => game.startNewRun(),
    onSelectVessel: (vessel) => game.setVessel(vessel),
    onSelectWeapon: (weapon) => game.setWeapon(weapon),
    onSelectCore: (core) => game.setCore(core),
    onSelectSkin: (skin) => game.setSkin(skin),
    onSelectSector: (sector) => game.setSector(sector),
    onToggleHeat: (heat) => game.toggleHeat(heat),
    onRandomizeBuild: () => game.randomizeBuild(),
    onVisualPrefsChanged: () => game.refreshVisualPrefs(),
    onReplaceSave: (next) => game.replaceSave(next),
    onSheetToggle: (open) => game.setMenuSheetOpen(open),
    onSelectUpgrade: (choiceId) => game.selectUpgrade(choiceId),
    onReroll: () => game.rerollChoices(),
    onResume: () => game.resumeGame(),
    onQuitToMenu: () => game.returnToMenu(),
    onContinueEndless: () => game.continueEndless()
  });

  let pendingCloudJson: string | null = null;
  const applyCloudSaveJson = (cloudJson: string): void => {
    const incoming = parseMetaSaveJson(cloudJson);
    if (!incoming) return;
    const best = pickBetterSave(save, incoming);
    if (best === incoming) {
      game.replaceSave(best);
      // Persist locally without bumping savedAt or echoing back to iCloud (prevents 2-device sync loops)
      persistMetaSave(save, { syncCloud: false, touchTimestamp: false });
      overlays.handleExternalSaveReplaced();
      overlays.showToast('iCloud save synced');
    }
  };

  game = new StillpointGame(canvas, save, {
    onPhaseChange: (phase, choices, stats) => {
      hud.setVisible(phase === 'playing' || phase === 'levelup' || phase === 'paused');
      if (phase === 'menu' && pendingCloudJson) {
        const queued = pendingCloudJson;
        pendingCloudJson = null;
        applyCloudSaveJson(queued);
      }
      const pauseBuild =
        phase === 'paused'
          ? {
              sectorId: game.sectorId,
              vesselId: game.vesselId,
              coreId: game.coreId,
              heatCount: save.activeHeat.length,
              elapsed: game.stats.elapsed,
              grazes: game.stats.grazes,
              weapons: game.player.weapons,
              passives: game.player.passives,
              equipment: game.player.equipment,
              relics: game.player.relics,
              maxWeaponSlots: game.maxWeaponSlots,
              maxPassiveSlots: game.maxPassiveSlots,
              maxEquipmentSlots: game.maxEquipmentSlots,
              damageMult: game.player.damageMult,
              fireRateMult: game.player.fireRateMult,
              critChance: game.player.critChance,
              moveSpeed: game.player.moveSpeed,
              armor: game.player.armor
            }
          : undefined;
      const draftSlots =
        phase === 'levelup'
          ? {
              weapons: game.player.weapons,
              passives: game.player.passives,
              equipment: game.player.equipment,
              relics: game.player.relics,
              maxWeaponSlots: game.maxWeaponSlots,
              maxPassiveSlots: game.maxPassiveSlots,
              maxEquipmentSlots: game.maxEquipmentSlots
            }
          : undefined;
      overlays.renderPhase(phase, {
        choices,
        level: game.player.level,
        rerolls: game.player.rerolls,
        draftKind: game.draftKind,
        draftSlots,
        stats,
        pauseBuild
      });
    },
    onHudTick: (snap) => {
      hud.update(snap);
    },
    onUnlockNotice: (text) => {
      overlays.showToast(text);
    }
  });

  bridge.onCloudSave((cloudJson) => {
    if (game.phase !== 'menu') {
      pendingCloudJson = cloudJson;
      return;
    }
    applyCloudSaveJson(cloudJson);
  });

  bridge.onGameCenterChange((ready) => {
    if (ready) {
      // Retroactively report any milestones & high scores earned offline or before Game Center auth completed
      for (const mid of save.claimedMilestones) {
        bridge.reportAchievement(mid, 100);
      }
      if (save.bestScore > 0) {
        bridge.submitLeaderboardScore(save.selectedSector, save.bestScore, save.bestScore);
      }
      for (const [sec, sc] of Object.entries(save.bestScoreBySector)) {
        if (typeof sc === 'number' && sc > 0) {
          bridge.submitLeaderboardScore(sec, sc, save.bestScore);
        }
      }
    }
    overlays.refreshExternalState();
  });

  bridge.onAdReadyChange(() => {
    overlays.refreshExternalState();
  });

  bridge.onPrivacyOptionsChange(() => {
    overlays.refreshExternalState();
  });

  fetchLiveNews(() => {
    overlays.refreshExternalState();
  });

  // Unlock WebAudio cleanly on iOS WKWebView (pointerdown + touchend/click fallback)
  const unlockAudio = () => sound.unlock();
  document.addEventListener('pointerdown', unlockAudio, { passive: true });
  document.addEventListener('touchend', unlockAudio, { passive: true });
  document.addEventListener('click', unlockAudio, { passive: true });

  overlays.renderPhase('menu');
  game.startLoop();

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      if (game.phase === 'playing') game.pauseGame();
      else if (game.phase === 'paused') game.resumeGame();
    }
  });
}

bootstrap();
