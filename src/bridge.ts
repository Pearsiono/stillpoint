import { RewardedAdOffer } from './types';

export type HapticKind = 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error';
export type AppLifecycleEvent = 'resign' | 'active' | 'audio_began' | 'audio_ended';

export interface RewardedAdResult {
  ok: boolean;
  rewarded: boolean;
  preview?: boolean;
  reason?: string;
  offer?: RewardedAdOffer;
}

declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        haptics?: { postMessage: (msg: string) => void };
        storage?: {
          postMessage: (msg: {
            action: string;
            key: string;
            value?: string;
            syncCloud?: boolean;
          }) => void;
        };
        gameCenter?: { postMessage: (msg: Record<string, unknown>) => void };
        ads?: { postMessage: (msg: Record<string, unknown>) => void };
      };
    };
    __STILLPOINT_NATIVE__?: boolean;
    __STILLPOINT_SAFE_INSETS__?: { top: number; bottom: number; left: number; right: number };
    __STILLPOINT_NATIVE_SAVE__?: string;
    __STILLPOINT_CLOUD_SAVE__?: string;
    __STILLPOINT_GC_READY__?: boolean;
    __STILLPOINT_ADS_NATIVE__?: boolean;
    __STILLPOINT_AD_READY__?: boolean;
    __STILLPOINT_PRIVACY_OPTIONS__?: boolean;
    __stillpointOnAppLifecycle?: (ev: AppLifecycleEvent) => void;
    __stillpointOnCloudSave?: (json: string) => void;
    __stillpointOnCloudQuotaExceeded?: () => void;
    __stillpointOnGameCenterReady?: (ready: boolean) => void;
    __stillpointOnAdReady?: (ready: boolean) => void;
    __stillpointOnAdResult?: (res: RewardedAdResult) => void;
    __stillpointOnPrivacyOptionsChange?: (required: boolean) => void;
  }
}

const LEADERBOARD_IDS: Record<string, string> = {
  overall: 'stillpoint_lb_overall',
  proving: 'stillpoint_lb_proving',
  drift: 'stillpoint_lb_drift',
  helix: 'stillpoint_lb_helix',
  furnace: 'stillpoint_lb_furnace',
  singularity: 'stillpoint_lb_singularity'
};

class NativeBridge {
  private hapticsEnabled = true;
  private lastLightAt = 0;
  private gcReady = false;
  private adReady = false;
  private privacyOptionsRequired = false;
  private pendingAdResolve: ((res: RewardedAdResult) => void) | null = null;
  private pendingAdOffer: RewardedAdOffer | null = null;
  private lifecycleListeners = new Set<(ev: AppLifecycleEvent) => void>();
  private cloudSaveListeners = new Set<(json: string) => void>();
  private cloudQuotaListeners = new Set<() => void>();
  private gcListeners = new Set<(ready: boolean) => void>();
  private adListeners = new Set<(ready: boolean) => void>();
  private lateRewardListeners = new Set<(offer: RewardedAdOffer) => void>();
  private privacyListeners = new Set<(required: boolean) => void>();

  constructor() {
    if (typeof window !== 'undefined') {
      this.gcReady = Boolean(window.__STILLPOINT_GC_READY__);
      this.adReady = Boolean(window.__STILLPOINT_AD_READY__);
      this.privacyOptionsRequired = Boolean(window.__STILLPOINT_PRIVACY_OPTIONS__);
      window.__stillpointOnAppLifecycle = (ev: AppLifecycleEvent) => {
        for (const fn of this.lifecycleListeners) fn(ev);
      };
      window.__stillpointOnCloudSave = (json: string) => {
        for (const fn of this.cloudSaveListeners) fn(json);
      };
      window.__stillpointOnCloudQuotaExceeded = () => {
        for (const fn of this.cloudQuotaListeners) fn();
      };
      window.__stillpointOnGameCenterReady = (ready: boolean) => {
        const next = Boolean(ready);
        if (next === this.gcReady) return;
        this.gcReady = next;
        for (const fn of this.gcListeners) fn(this.gcReady);
      };
      window.__stillpointOnAdReady = (ready: boolean) => {
        const next = Boolean(ready);
        if (next === this.adReady) return;
        this.adReady = next;
        for (const fn of this.adListeners) fn(this.adReady);
      };
      window.__stillpointOnAdResult = (res: RewardedAdResult) => {
        const resolve = this.pendingAdResolve;
        const offer = this.pendingAdOffer;
        this.pendingAdResolve = null;
        this.pendingAdOffer = null;
        if (resolve) {
          resolve(offer ? { ...res, offer } : res);
        } else if (res.ok && res.rewarded && offer) {
          // Honour a rewarded ad that completed after the 240s safety timeout (e.g. player returned from App Store)
          for (const fn of this.lateRewardListeners) fn(offer);
        }
      };
      window.__stillpointOnPrivacyOptionsChange = (required: boolean) => {
        const next = Boolean(required);
        if (next === this.privacyOptionsRequired) return;
        this.privacyOptionsRequired = next;
        for (const fn of this.privacyListeners) fn(this.privacyOptionsRequired);
      };
    }
  }

  setHapticsEnabled(enabled: boolean): void {
    this.hapticsEnabled = enabled;
  }

  isNativeIOS(): boolean {
    return Boolean(window.__STILLPOINT_NATIVE__ || window.webkit?.messageHandlers?.haptics);
  }

  isGameCenterReady(): boolean {
    return this.gcReady || Boolean(window.__STILLPOINT_GC_READY__);
  }

  onAppLifecycle(fn: (ev: AppLifecycleEvent) => void): () => void {
    this.lifecycleListeners.add(fn);
    return () => this.lifecycleListeners.delete(fn);
  }

  onCloudSave(fn: (json: string) => void): () => void {
    this.cloudSaveListeners.add(fn);
    return () => this.cloudSaveListeners.delete(fn);
  }

  onCloudQuotaExceeded(fn: () => void): () => void {
    this.cloudQuotaListeners.add(fn);
    return () => this.cloudQuotaListeners.delete(fn);
  }

  onGameCenterChange(fn: (ready: boolean) => void): () => void {
    this.gcListeners.add(fn);
    return () => this.gcListeners.delete(fn);
  }

  haptic(kind: HapticKind): void {
    if (!this.hapticsEnabled) return;
    const now = performance.now();
    if (kind === 'light') {
      // Rate-limit light ticks so dense bullet grazing feels crisp, never muddy
      if (now - this.lastLightAt < 45) return;
      this.lastLightAt = now;
    }

    try {
      const handler = window.webkit?.messageHandlers?.haptics;
      if (handler) {
        handler.postMessage(kind);
        return;
      }
      if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
        const ms =
          kind === 'light'
            ? 8
            : kind === 'medium'
              ? 18
              : kind === 'heavy'
                ? 32
                : kind === 'success'
                  ? 24
                  : 40;
        navigator.vibrate(ms);
      }
    } catch {
      // Ignore in unsupported environments
    }
  }

  syncSaveToNative(key: string, value: string, syncCloud = true): void {
    try {
      window.webkit?.messageHandlers?.storage?.postMessage({
        action: 'set',
        key,
        value,
        syncCloud
      });
    } catch {
      // Ignore when running outside native iOS wrapper
    }
  }

  getInitialNativeSave(): string | null {
    return typeof window.__STILLPOINT_NATIVE_SAVE__ === 'string' &&
      window.__STILLPOINT_NATIVE_SAVE__.length > 0
      ? window.__STILLPOINT_NATIVE_SAVE__
      : null;
  }

  getInitialCloudSave(): string | null {
    return typeof window.__STILLPOINT_CLOUD_SAVE__ === 'string' &&
      window.__STILLPOINT_CLOUD_SAVE__.length > 0
      ? window.__STILLPOINT_CLOUD_SAVE__
      : null;
  }

  submitLeaderboardScore(sectorId: string, score: number, overallBest?: number): void {
    if (!this.isGameCenterReady() || score <= 0) return;
    try {
      const lb = LEADERBOARD_IDS[sectorId];
      if (lb) {
        window.webkit?.messageHandlers?.gameCenter?.postMessage({
          action: 'submitScore',
          leaderboardId: lb,
          score: Math.floor(score)
        });
      }
      const best = Math.max(score, overallBest ?? 0);
      if (best > 0 && lb !== LEADERBOARD_IDS.overall) {
        window.webkit?.messageHandlers?.gameCenter?.postMessage({
          action: 'submitScore',
          leaderboardId: LEADERBOARD_IDS.overall,
          score: Math.floor(best)
        });
      }
    } catch {
      // Ignore outside native Game Center builds
    }
  }

  reportAchievement(milestoneId: string, percent = 100, silent = false): void {
    if (!this.isGameCenterReady()) return;
    try {
      window.webkit?.messageHandlers?.gameCenter?.postMessage({
        action: 'reportAchievement',
        achievementId: `stillpoint_ach_${milestoneId}`,
        percent: Math.max(0, Math.min(100, percent)),
        silent
      });
    } catch {
      // Ignore outside native Game Center builds
    }
  }

  openGameCenter(): void {
    if (!this.isGameCenterReady()) return;
    try {
      window.webkit?.messageHandlers?.gameCenter?.postMessage({
        action: 'showLeaderboards'
      });
    } catch {
      // Ignore outside native Game Center builds
    }
  }

  isNativeAdsEnabled(): boolean {
    return Boolean(window.__STILLPOINT_ADS_NATIVE__ && window.webkit?.messageHandlers?.ads);
  }

  isRewardedAdReady(): boolean {
    return !this.isNativeAdsEnabled() || this.adReady || Boolean(window.__STILLPOINT_AD_READY__);
  }

  onAdReadyChange(fn: (ready: boolean) => void): () => void {
    this.adListeners.add(fn);
    return () => this.adListeners.delete(fn);
  }

  onLateReward(fn: (offer: RewardedAdOffer) => void): () => void {
    this.lateRewardListeners.add(fn);
    return () => this.lateRewardListeners.delete(fn);
  }

  getPendingAdOffer(): RewardedAdOffer | null {
    return this.pendingAdOffer ? { ...this.pendingAdOffer } : null;
  }

  isPrivacyOptionsRequired(): boolean {
    return (
      this.isNativeAdsEnabled() &&
      (this.privacyOptionsRequired || Boolean(window.__STILLPOINT_PRIVACY_OPTIONS__))
    );
  }

  onPrivacyOptionsChange(fn: (required: boolean) => void): () => void {
    this.privacyListeners.add(fn);
    return () => this.privacyListeners.delete(fn);
  }

  openPrivacyOptions(): void {
    if (!this.isNativeAdsEnabled()) return;
    try {
      window.webkit?.messageHandlers?.ads?.postMessage({ action: 'showPrivacyOptions' });
    } catch {
      // Ignore outside native iOS App Store builds
    }
  }

  requestRewardedAd(offer: RewardedAdOffer = { kind: 'scanner_boost' }): Promise<RewardedAdResult> {
    if (this.pendingAdResolve) {
      return Promise.resolve({ ok: false, rewarded: false, reason: 'busy' });
    }
    const recordedOffer: RewardedAdOffer = { ...offer };
    this.pendingAdOffer = recordedOffer;

    if (!this.isNativeAdsEnabled()) {
      // Sideloadly / web preview mode: simulate a short calibration pass so every offer flow can be tested cleanly
      return new Promise((resolve) => {
        const wrappedResolve = (res: RewardedAdResult) => {
          this.pendingAdResolve = null;
          this.pendingAdOffer = null;
          resolve(res);
        };
        this.pendingAdResolve = wrappedResolve;
        window.setTimeout(() => {
          if (this.pendingAdResolve === wrappedResolve) {
            wrappedResolve({ ok: true, rewarded: true, preview: true, offer: recordedOffer });
          }
        }, 900);
      });
    }
    return new Promise((resolve) => {
      let safetyTimer = 0;
      const wrappedResolve = (res: RewardedAdResult) => {
        window.clearTimeout(safetyTimer);
        resolve(res);
      };
      this.pendingAdResolve = wrappedResolve;
      safetyTimer = window.setTimeout(() => {
        if (this.pendingAdResolve === wrappedResolve) {
          // Keep pendingAdOffer intact so a late reward arriving after 240s still pays the recorded offer.
          this.pendingAdResolve = null;
          resolve({ ok: false, rewarded: false, reason: 'Ad timed out', offer: recordedOffer });
        }
      }, 240000);
      try {
        window.webkit?.messageHandlers?.ads?.postMessage({ action: 'showRewarded' });
      } catch {
        window.clearTimeout(safetyTimer);
        this.pendingAdResolve = null;
        this.pendingAdOffer = null;
        resolve({ ok: false, rewarded: false, reason: 'Unavailable' });
      }
    });
  }
}

export const bridge = new NativeBridge();
