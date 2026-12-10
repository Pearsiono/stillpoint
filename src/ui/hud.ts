import { HudSnapshot } from '../engine/game';
import { DraftKind, OwnedEquipment, OwnedPassive, OwnedWeapon, RelicId, UpgradeChoice } from '../types';
import {
  artIconImg,
  equipmentIconImg,
  rarityForEquipmentLevel,
  rarityForLevel,
  relicBadgeSvg,
  relicGenericSvg
} from './artIcons';
import { svgIcon } from './icons';

export interface DraftSlotContext {
  weapons: OwnedWeapon[];
  passives: OwnedPassive[];
  equipment: OwnedEquipment[];
  relics: RelicId[];
  maxWeaponSlots: number;
  maxPassiveSlots: number;
  maxEquipmentSlots: number;
}

export function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export class HudView {
  private root: HTMLDivElement;
  private xpFill: HTMLDivElement;
  private focusFill: HTMLDivElement;
  private lvTag: HTMLSpanElement;
  private weaponSlotsWrap: HTMLDivElement;
  private passiveSlotsWrap: HTMLDivElement;
  private auxSlotsWrap: HTMLDivElement;
  private timerEl: HTMLDivElement;
  private scoreEl: HTMLDivElement;
  private bossArea: HTMLDivElement;
  private bossFillEl: HTMLDivElement | null = null;
  private comboEl: HTMLDivElement;
  private lastLoadoutKey = '';
  private lastBossKey = '';

  constructor(container: HTMLElement, onPause: () => void) {
    this.root = document.createElement('div');
    this.root.className = 'hud-layer';
    this.root.style.display = 'none';

    this.root.innerHTML = `
      <div class="xp-rail"><div class="xp-fill" id="hud-xp"></div></div>
      <div>
        <div class="hud-top">
          <div class="hud-left">
            <div class="hud-lv-focus-row">
              <span class="lv-tag" id="hud-lv">LV 1</span>
              <div class="focus-bar">
                <div class="focus-fill" id="hud-focus" style="width:100%"></div>
              </div>
            </div>
            <div class="hud-loadout-rack">
              <div class="hud-meta-line">
                <span class="hud-rack-tag wpn">WPN</span>
                <div class="hud-slot-row" id="hud-weapon-slots"></div>
              </div>
              <div class="hud-meta-line">
                <span class="hud-rack-tag stat">STAT</span>
                <div class="hud-slot-row" id="hud-passive-slots"></div>
              </div>
              <div class="hud-meta-line">
                <span class="hud-rack-tag aux">AUX</span>
                <div class="hud-slot-row" id="hud-aux-slots"></div>
              </div>
            </div>
          </div>

          <div class="hud-timer" id="hud-timer">00:00</div>

          <div class="hud-right">
            <div class="hud-score" id="hud-score">0</div>
            <button class="icon-square" id="hud-pause" aria-label="Pause">
              ${svgIcon('pause', 14)}
            </button>
          </div>
        </div>

        <div class="boss-area" id="hud-boss"></div>
      </div>

      <div class="hud-bottom">
        <div class="combo-chip" id="hud-combo" style="display:none"></div>
        <div></div>
      </div>
    `;

    container.appendChild(this.root);

    this.xpFill = this.root.querySelector('#hud-xp')!;
    this.focusFill = this.root.querySelector('#hud-focus')!;
    this.lvTag = this.root.querySelector('#hud-lv')!;
    this.weaponSlotsWrap = this.root.querySelector('#hud-weapon-slots')!;
    this.passiveSlotsWrap = this.root.querySelector('#hud-passive-slots')!;
    this.auxSlotsWrap = this.root.querySelector('#hud-aux-slots')!;
    this.timerEl = this.root.querySelector('#hud-timer')!;
    this.scoreEl = this.root.querySelector('#hud-score')!;
    this.bossArea = this.root.querySelector('#hud-boss')!;
    this.comboEl = this.root.querySelector('#hud-combo')!;

    this.root.querySelector('#hud-pause')!.addEventListener('click', (e) => {
      e.stopPropagation();
      onPause();
    });
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? 'flex' : 'none';
  }

  update(h: HudSnapshot): void {
    const xpPct = Math.min(100, (h.xp / Math.max(1, h.xpToNext)) * 100);
    this.xpFill.style.width = `${xpPct.toFixed(1)}%`;

    const focusPct = Math.max(0, Math.min(100, (h.charge / Math.max(1, h.maxCharge)) * 100));
    this.focusFill.style.width = `${h.stalled ? Math.max(18, focusPct) : focusPct}%`;
    this.focusFill.classList.toggle('active', h.inStillpoint && !h.stalled);
    this.focusFill.classList.toggle('stalled', h.stalled);

    this.lvTag.textContent = `LV ${h.level}`;
    this.timerEl.textContent = h.endlessMode ? `∞ ${formatTime(h.elapsed)}` : formatTime(h.elapsed);
    this.scoreEl.textContent = h.score.toLocaleString();

    if (h.stalled) {
      this.comboEl.style.display = 'block';
      this.comboEl.style.color = '#ff6a55';
      this.comboEl.textContent = 'Reactor Stalled';
    } else if (h.surgeActive) {
      this.comboEl.style.display = 'block';
      this.comboEl.style.color = '#f6c453';
      this.comboEl.textContent = 'Surge ×4';
    } else if (h.surgeTier >= 2) {
      this.comboEl.style.display = 'block';
      this.comboEl.style.color = 'var(--accent)';
      this.comboEl.textContent = h.grazeCombo >= 3 ? `×${h.surgeTier}  Graze ${h.grazeCombo}` : `×${h.surgeTier}`;
    } else if (h.grazeCombo >= 3) {
      this.comboEl.style.display = 'block';
      this.comboEl.style.color = 'var(--accent)';
      this.comboEl.textContent = `Graze ${h.grazeCombo}`;
    } else {
      this.comboEl.style.display = 'none';
    }

    const loadoutKey =
      `${h.maxWeaponSlots}/${h.maxPassiveSlots}/${h.maxEquipmentSlots}|` +
      h.weapons.map((w) => `${w.id}${w.level}${w.evolved ? 'E' : ''}`).join(',') +
      '|' +
      h.passives.map((p) => `${p.id}${p.level}`).join(',') +
      '|' +
      h.equipment.map((e) => `${e.id}${e.level}`).join(',') +
      '|' +
      h.relics.join(',');
    if (loadoutKey !== this.lastLoadoutKey) {
      this.lastLoadoutKey = loadoutKey;
      const wSlots: string[] = [];
      for (let i = 0; i < h.maxWeaponSlots; i++) {
        const w = h.weapons[i];
        if (w) {
          const tier = rarityForLevel(w.level, w.evolved);
          wSlots.push(
            `<span class="r-frame hud-slot ${tier}">${artIconImg(w.id, 17)}<span class="slot-lv">${w.evolved ? '★' : w.level}</span></span>`
          );
        } else {
          wSlots.push('<span class="hud-slot empty-slot empty-weapon" aria-label="Empty weapon slot"></span>');
        }
      }

      const pSlots: string[] = [];
      for (let i = 0; i < h.maxPassiveSlots; i++) {
        const p = h.passives[i];
        if (p) {
          const tier = rarityForLevel(p.level, false);
          pSlots.push(
            `<span class="r-frame hud-slot passive-slot ${tier}">${artIconImg(p.id, 21)}<span class="slot-lv">${p.level}</span></span>`
          );
        } else {
          pSlots.push('<span class="hud-slot empty-slot empty-passive" aria-label="Empty stat slot"></span>');
        }
      }

      const eSlots: string[] = [];
      for (let i = 0; i < h.maxEquipmentSlots; i++) {
        const eq = h.equipment[i];
        if (eq) {
          const tier = rarityForEquipmentLevel(eq.level);
          eSlots.push(
            `<span class="r-frame hud-slot aux-slot ${tier}">${equipmentIconImg(eq.id, 17)}<span class="slot-lv">${eq.level}</span></span>`
          );
        } else {
          eSlots.push('<span class="hud-slot empty-slot empty-aux" aria-label="Empty ship system slot"></span>');
        }
      }
      const rHtml =
        h.relics.length > 0
          ? `<span class="hud-slot-sep"></span><span class="r-frame hud-slot relic-slot gold">${relicGenericSvg(20)}<span class="slot-lv">${h.relics.length}</span></span>`
          : '';
      this.weaponSlotsWrap.innerHTML = wSlots.join('');
      this.passiveSlotsWrap.innerHTML = pSlots.join('');
      this.auxSlotsWrap.innerHTML = eSlots.join('') + rHtml;
    }

    const bossKey = h.boss
      ? `b:${h.boss.name}`
      : h.bossWarning
        ? `w:${h.bossWarning}`
        : h.eventBanner
          ? `e:${h.eventBanner}`
          : '';
    if (bossKey !== this.lastBossKey) {
      this.lastBossKey = bossKey;
      this.bossFillEl = null;
      if (h.boss) {
        const pct = Math.max(0, Math.min(100, (h.boss.hp / Math.max(1, h.boss.maxHp)) * 100));
        this.bossArea.innerHTML = `
          <div class="boss-strip">
            <div class="boss-name">${h.boss.name}</div>
            <div class="boss-track"><div class="boss-fill" style="width:${pct.toFixed(1)}%"></div></div>
          </div>
        `;
        this.bossFillEl = this.bossArea.querySelector('.boss-fill');
      } else if (h.bossWarning) {
        this.bossArea.innerHTML = `<div class="boss-warn">${h.bossWarning}</div>`;
      } else if (h.eventBanner) {
        this.bossArea.innerHTML = `<div class="boss-warn" style="border-color:var(--accent);color:var(--accent)">${h.eventBanner}</div>`;
      } else {
        this.bossArea.innerHTML = '';
      }
    } else if (h.boss && this.bossFillEl) {
      const pct = Math.max(0, Math.min(100, (h.boss.hp / Math.max(1, h.boss.maxHp)) * 100));
      this.bossFillEl.style.width = `${pct.toFixed(1)}%`;
    }
  }
}

export function renderUpgradeDraftHtml(
  choices: UpgradeChoice[],
  level: number,
  rerolls: number,
  draftKind: DraftKind,
  slots?: DraftSlotContext,
  canReroll = true
): string {
  const isBossChest = draftKind === 'chest';
  const isDropPod = draftKind === 'pod';

  const slotsBarHtml = slots
    ? (() => {
        const eSockets = Array.from({ length: slots.maxEquipmentSlots }, (_, i) => {
          const eq = slots.equipment[i];
          if (eq) {
            const tier = rarityForEquipmentLevel(eq.level);
            return `<span class="r-frame draft-mini-slot aux-slot ${tier}">${equipmentIconImg(eq.id, 17)}<span class="slot-lv">${eq.level}</span></span>`;
          }
          return '<span class="draft-mini-slot empty-slot empty-aux"></span>';
        }).join('');

        if (isDropPod) {
          return `
            <div class="draft-slots-bar pod-mode">
              <div class="draft-slot-group">
                <div class="draft-slot-label">
                  <span style="color:#52d6e8">SHIP SYSTEMS (AUX)</span>
                  <span class="${slots.equipment.length >= slots.maxEquipmentSlots ? 'full' : ''}">${slots.equipment.length}/${slots.maxEquipmentSlots}</span>
                </div>
                <div class="draft-slot-row">${eSockets}</div>
              </div>
              <div class="draft-pod-hint">Drop Pod · Utility hardware (LV 1–3)</div>
            </div>
          `;
        }

        const wSockets = Array.from({ length: slots.maxWeaponSlots }, (_, i) => {
          const w = slots.weapons[i];
          if (w) {
            const tier = rarityForLevel(w.level, w.evolved);
            return `<span class="r-frame draft-mini-slot ${tier}">${artIconImg(w.id, 16)}<span class="slot-lv">${w.evolved ? '★' : w.level}</span></span>`;
          }
          return '<span class="draft-mini-slot empty-slot empty-weapon"></span>';
        }).join('');
        const pSockets = Array.from({ length: slots.maxPassiveSlots }, (_, i) => {
          const p = slots.passives[i];
          if (p) {
            const tier = rarityForLevel(p.level, false);
            return `<span class="r-frame draft-mini-slot passive-slot ${tier}">${artIconImg(p.id, 20)}<span class="slot-lv">${p.level}</span></span>`;
          }
          return '<span class="draft-mini-slot empty-slot empty-passive"></span>';
        }).join('');
        return `
          <div class="draft-slots-bar">
            <div class="draft-slot-group">
              <div class="draft-slot-label"><span>WEAPONS</span><span class="${slots.weapons.length >= slots.maxWeaponSlots ? 'full' : ''}">${slots.weapons.length}/${slots.maxWeaponSlots}</span></div>
              <div class="draft-slot-row">${wSockets}</div>
            </div>
            <div class="draft-slot-group">
              <div class="draft-slot-label"><span>STATS</span><span class="${slots.passives.length >= slots.maxPassiveSlots ? 'full' : ''}">${slots.passives.length}/${slots.maxPassiveSlots}</span></div>
              <div class="draft-slot-row">${pSockets}</div>
            </div>
          </div>
        `;
      })()
    : '';

  const cards = choices
    .map((c) => {
      const tier =
        c.kind === 'evolution'
          ? 'mythic'
          : c.kind === 'relic'
            ? 'gold'
            : c.kind === 'equipment'
              ? rarityForEquipmentLevel(c.level ?? 1)
              : c.kind === 'heal'
                ? 'good'
                : rarityForLevel(c.level ?? 1, false);
      const pips =
        c.level && c.maxLevel
          ? `<div class="pips">${Array.from({ length: c.maxLevel }, (_, i) => `<span class="pip ${i < c.level! ? 'on' : ''}"></span>`).join('')}</div>`
          : '';
      const kindLabel =
        c.kind === 'evolution'
          ? 'Evolve'
          : c.kind === 'relic'
            ? 'Relic'
            : c.kind === 'equipment'
              ? 'AUX'
              : c.kind === 'heal'
                ? 'Repair'
                : c.kind === 'passive'
                  ? 'Stat'
                  : 'Weapon';
      const tag = c.isOverclocked
        ? '+2 LV'
        : c.isTwinMount
          ? 'Twin AUX'
          : c.isNew && !c.pairIconKey
            ? `New ${kindLabel}`
            : kindLabel;
      const pairHtml = c.pairIconKey
        ? `<span class="pair-badge" title="Evolution pair">+${artIconImg(c.pairIconKey, 14)}</span>`
        : '';
      const cardClass =
        c.kind === 'evolution'
          ? 'evo'
          : c.kind === 'relic'
            ? 'relic'
            : c.kind === 'equipment'
              ? 'equipment'
              : c.isOverclocked
                ? 'cursed'
                : c.kind === 'passive'
                  ? 'passive'
                  : '';
      const iconBoxClass =
        c.kind === 'passive'
          ? 'passive-box'
          : c.kind === 'relic'
            ? 'relic-box'
            : c.kind === 'equipment'
              ? 'aux-box'
              : '';
      const iconHtml =
        c.kind === 'relic' && c.relicId
          ? relicBadgeSvg(c.relicId, 44)
          : c.kind === 'equipment' && c.equipmentId
            ? equipmentIconImg(c.equipmentId, 38)
            : artIconImg(c.iconKey, c.kind === 'passive' ? 44 : 36);
      const titleColor =
        c.kind === 'evolution'
          ? '#ff7c76'
          : c.kind === 'relic'
            ? 'var(--gold)'
            : c.kind === 'equipment'
              ? '#8be8f5'
              : c.isOverclocked
                ? '#f28a52'
                : c.kind === 'passive'
                  ? '#d8e6e2'
                  : 'var(--ink)';
      const tagStyle = c.isOverclocked
        ? 'color:#f47a72'
        : c.isTwinMount
          ? 'color:#f0bc42'
          : c.kind === 'equipment'
            ? 'color:#52d6e8'
            : c.kind === 'passive'
              ? 'color:var(--accent)'
            : '';
      return `
        <button class="draft-card ${cardClass}" data-choice="${c.id}">
          <div class="r-frame draft-icon-box ${iconBoxClass} ${tier}">
            ${iconHtml}
          </div>
          <div class="draft-body">
            <div class="draft-top">
              <span class="draft-name" style="color:${titleColor}">${c.title}</span>
              <span class="draft-tag-wrap">
                ${pairHtml}
                <span class="draft-tag" style="${tagStyle}">${tag}</span>
              </span>
            </div>
            <div class="draft-line">${c.line}</div>
            ${c.curseLine ? `<div class="draft-curse-line">${c.curseLine}</div>` : ''}
            ${pips}
          </div>
        </button>
      `;
    })
    .join('');

  const modalTitle = isDropPod ? 'Tactical Drop Pod' : isBossChest ? 'Relic cache' : `Level ${level}`;
  const modalTitleColor = isDropPod ? '#52d6e8' : isBossChest ? 'var(--gold)' : 'var(--ink)';
  const modalBorderStyle = isDropPod ? 'style="border-top-color:#52d6e8"' : '';

  return `
    <div class="modal-backdrop">
      <div class="modal-box" ${modalBorderStyle}>
        <div class="modal-head">
          <div class="modal-title" style="color:${modalTitleColor}">
            ${modalTitle}
          </div>
        </div>
        ${slotsBarHtml}
        ${cards}
        ${
          rerolls > 0 && canReroll
            ? `<button class="ghost-btn" id="btn-reroll">${svgIcon('reroll', 14)} <span>Reroll (${rerolls})</span></button>`
            : ''
        }
      </div>
    </div>
  `;
}
