import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RewardedAdOffer } from '../types';

describe('NativeBridge pending rewarded-ad offer & late-reward handling', () => {
  const posted: Array<Record<string, unknown>> = [];
  const fakeWin: Record<string, unknown> = {};

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    posted.length = 0;
    for (const k of Object.keys(fakeWin)) delete fakeWin[k];
    Object.assign(fakeWin, {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      __STILLPOINT_ADS_NATIVE__: true,
      __STILLPOINT_AD_READY__: true,
      webkit: {
        messageHandlers: {
          ads: {
            postMessage: (msg: Record<string, unknown>) => posted.push(msg)
          }
        }
      }
    });
    (globalThis as unknown as { window: unknown }).window = fakeWin;
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('delivers the exact recorded Double Shards offer after a 240s safety timeout and clears it so it cannot fire twice', async () => {
    const { bridge } = await import('../bridge');
    const lateOffers: RewardedAdOffer[] = [];
    bridge.onLateReward((offer) => lateOffers.push(offer));

    const offer: RewardedAdOffer = { kind: 'double_shards', amount: 240, runId: 'run_42' };
    const req = bridge.requestRewardedAd(offer);
    expect(posted).toEqual([{ action: 'showRewarded' }]);
    expect(bridge.getPendingAdOffer()).toEqual(offer);

    // Concurrent second request must be rejected as busy without overwriting the recorded offer
    const busyRes = await bridge.requestRewardedAd({ kind: 'free_salvage_key' });
    expect(busyRes).toEqual({ ok: false, rewarded: false, reason: 'busy' });
    expect(bridge.getPendingAdOffer()).toEqual(offer);

    // Advance past the 240s safety timeout
    vi.advanceTimersByTime(240_000);
    const timeoutRes = await req;
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.rewarded).toBe(false);
    expect(timeoutRes.reason).toBe('Ad timed out');
    expect(bridge.getPendingAdOffer()).toEqual(offer);

    // Native ad finishes late after player returns from App Store
    const onAdResult = fakeWin.__stillpointOnAdResult as (r: { ok: boolean; rewarded: boolean }) => void;
    onAdResult({ ok: true, rewarded: true });
    expect(lateOffers).toEqual([offer]);
    expect(bridge.getPendingAdOffer()).toBeNull();

    // A duplicate callback must NOT fire a second late reward
    onAdResult({ ok: true, rewarded: true });
    expect(lateOffers).toHaveLength(1);
  });

  it('resolves normally with the recorded Free Salvage key offer and clears pending state on dismissal', async () => {
    const { bridge } = await import('../bridge');
    const lateOffers: RewardedAdOffer[] = [];
    bridge.onLateReward((offer) => lateOffers.push(offer));

    const offer: RewardedAdOffer = { kind: 'free_salvage_key' };
    const req = bridge.requestRewardedAd(offer);
    const onAdResult = fakeWin.__stillpointOnAdResult as (r: { ok: boolean; rewarded: boolean; reason?: string }) => void;
    onAdResult({ ok: true, rewarded: true });
    const res = await req;
    expect(res).toEqual({ ok: true, rewarded: true, offer });
    expect(bridge.getPendingAdOffer()).toBeNull();
    expect(lateOffers).toHaveLength(0);

    // Dismissed ad does not grant or trigger late reward
    const req2 = bridge.requestRewardedAd({ kind: 'scanner_boost' });
    onAdResult({ ok: false, rewarded: false, reason: 'dismissed' });
    const res2 = await req2;
    expect(res2.rewarded).toBe(false);
    expect(bridge.getPendingAdOffer()).toBeNull();
    expect(lateOffers).toHaveLength(0);
  });

  it('simulates a 900ms preview reward with busy locking when native ads are disabled', async () => {
    fakeWin.__STILLPOINT_ADS_NATIVE__ = false;
    const { bridge } = await import('../bridge');
    const offer: RewardedAdOffer = { kind: 'double_shards', amount: 180, runId: 'run_preview' };
    const p1 = bridge.requestRewardedAd(offer);
    const p2 = await bridge.requestRewardedAd({ kind: 'free_salvage_key' });
    expect(p2).toEqual({ ok: false, rewarded: false, reason: 'busy' });

    vi.advanceTimersByTime(900);
    const res = await p1;
    expect(res).toEqual({ ok: true, rewarded: true, preview: true, offer });
    expect(bridge.getPendingAdOffer()).toBeNull();
  });
});
