import './styles.css';
import { sound } from './audio';
import { bridge } from './bridge';
import {
  grantCrateBoost,
  loadMetaSave,
  mergeSaves,
  parseMetaSaveJson,
  persistMetaSave
} from './data/meta';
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
    const before = JSON.stringify(save);
    const merged = mergeSaves(save, incoming);
    if (JSON.stringify(merged) !== before) {
      game.replaceSave(merged);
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
        canReroll: game.canRerollCurrentDraft,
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
      // Retroactively report any milestones earned offline or before Game Center auth completed (silently to avoid banner stacks)
      for (const mid of save.claimedMilestones) {
        bridge.reportAchievement(mid, 100, true);
      }
      if (!save.skipLeaderboardCatchup) {
        if (save.bestScore > 0) {
          // bestScore is the best across every sector, so it only ever goes to the overall board.
          // Sector boards get their own bests from the loop below.
          bridge.submitLeaderboardScore('overall', save.bestScore);
        }
        for (const [sec, sc] of Object.entries(save.bestScoreBySector)) {
          if (typeof sc === 'number' && sc > 0) {
            bridge.submitLeaderboardScore(sec, sc, save.bestScore);
          }
        }
      }
    }
    overlays.refreshExternalState();
  });

  bridge.onAdReadyChange(() => {
    overlays.refreshExternalState();
  });

  bridge.onLateReward(() => {
    if (grantCrateBoost(save)) {
      sound.playLevelUp();
      bridge.haptic('success');
      overlays.showToast('Scanner boost granted');
      overlays.refreshExternalState();
    }
  });

  bridge.onPrivacyOptionsChange(() => {
    overlays.refreshExternalState();
  });

  bridge.onCloudQuotaExceeded(() => {
    overlays.showToast('Save too large for iCloud sync — scrap excess items');
  });

  fetchLiveNews(() => {
    overlays.refreshExternalState();
  });

  // Unlock WebAudio cleanly on iOS WKWebView (pointerdown + touchend/click fallback)
  const unlockAudio = () => sound.unlock();
  document.addEventListener('pointerdown', unlockAudio, { passive: true });
  document.addEventListener('touchend', unlockAudio, { passive: true });
  document.addEventListener('click', unlockAudio, { passive: true });

  try {
    overlays.renderPhase('menu');
  } catch (err) {
    // R1: Never reset/wipe the save or bump resetEpoch to iCloud on a transient UI render failure.
    // Sanitize only the active UI selection pointers in memory and retry safely.
    console.error('Menu boot render failed; repairing active selection in memory:', err);
    save.selectedVessel = 'vesper';
    save.selectedWeapon = 'pulse_lance';
    save.selectedCore = 'deflector';
    save.selectedSkin = 'cyanide';
    save.selectedSector = 'proving';
    save.equippedCoatingUid = save.coatings[0]?.uid ?? 'starter_factory_issue';
    save.equippedTrailUid = save.effectItems.find((e) => e.slot === 'trail')?.uid ?? 'starter_trail_ion_ash';
    save.equippedAuraUid = save.effectItems.find((e) => e.slot === 'aura')?.uid ?? 'starter_aura_steel_ring';
    try {
      overlays.renderPhase('menu');
    } catch (retryErr) {
      console.error('Menu fallback render also failed:', retryErr);
      uiRoot.innerHTML =
        '<div style="padding:24px;color:#ece3d3;font-family:monospace;text-align:center">Menu failed to render. Your save was kept intact — restart the app to retry.</div>';
    }
  }
  game.startLoop();

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && !e.repeat) {
      if (game.phase === 'playing') game.pauseGame();
      else if (game.phase === 'paused') game.resumeGame();
    }
  });
}

bootstrap();
