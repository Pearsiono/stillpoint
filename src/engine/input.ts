import { ControlMode, InputSnapshot } from '../types';

const JOYSTICK_MAX_RADIUS = 56;
const JOYSTICK_DEADZONE = 5;

export class InputController {
  private canvas: HTMLCanvasElement;
  private activePointerId: number | null = null;
  private trackedPointers = new Map<number, { x: number; y: number }>();
  private pointerDown = false;
  private originX = 0;
  private originY = 0;
  private currentX = 0;
  private currentY = 0;
  private lastDirectX = 0;
  private lastDirectY = 0;
  private pendingDirectDx = 0;
  private pendingDirectDy = 0;
  private lastDirectMoveAt = 0;
  private controlMode: ControlMode = 'joystick';
  private hasInteracted = false;
  private awaitingTouchAfterResume = false;
  private mode: 'touch' | 'keyboard' = 'touch';
  private keys = new Set<string>();
  private enabled = false;
  private onFirstGestureCallback?: () => void;

  constructor(canvas: HTMLCanvasElement, onFirstGesture?: () => void) {
    this.canvas = canvas;
    this.onFirstGestureCallback = onFirstGesture;
    this.bindEvents();
  }

  setControlMode(mode: ControlMode): void {
    this.controlMode = mode;
    this.pendingDirectDx = 0;
    this.pendingDirectDy = 0;
  }

  consumeDirectDelta(): { dx: number; dy: number } {
    const dx = this.pendingDirectDx;
    const dy = this.pendingDirectDy;
    this.pendingDirectDx = 0;
    this.pendingDirectDy = 0;
    return { dx, dy };
  }

  restoreDirectDelta(dx: number, dy: number, maxRadius = 32): void {
    if (!this.pointerDown || this.controlMode !== 'direct') return;
    let nx = this.pendingDirectDx + dx;
    let ny = this.pendingDirectDy + dy;
    const len = Math.hypot(nx, ny);
    if (len > maxRadius && len > 0) {
      nx = (nx / len) * maxRadius;
      ny = (ny / len) * maxRadius;
    }
    this.pendingDirectDx = nx;
    this.pendingDirectDy = ny;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      if (this.activePointerId !== null) {
        try {
          this.canvas.releasePointerCapture?.(this.activePointerId);
        } catch {
          // Ignore if capture was already released
        }
      }
      this.pointerDown = false;
      this.activePointerId = null;
      this.trackedPointers.clear();
      this.pendingDirectDx = 0;
      this.pendingDirectDy = 0;
      this.awaitingTouchAfterResume = true;
    }
  }

  resetForNewRun(): void {
    this.pointerDown = false;
    this.activePointerId = null;
    this.trackedPointers.clear();
    this.pendingDirectDx = 0;
    this.pendingDirectDy = 0;
    this.lastDirectMoveAt = 0;
    this.hasInteracted = false;
    this.awaitingTouchAfterResume = false;
    this.keys.clear();
  }

  private bindEvents(): void {
    // Pointer events unify iOS touch & desktop mouse drag seamlessly
    this.canvas.addEventListener('pointerdown', this.onPointerDown, { passive: false });
    window.addEventListener('pointermove', this.onPointerMove, { passive: false });
    window.addEventListener('pointerup', this.onPointerUp, { passive: false });
    window.addEventListener('pointercancel', this.onPointerCancel, { passive: false });
    this.canvas.addEventListener('lostpointercapture', this.onPointerUp, { passive: false });
    this.canvas.addEventListener('contextmenu', (e) => {
      if (this.enabled) e.preventDefault();
    });

    // Prevent iOS gesture scroll/pinch inside canvas
    this.canvas.addEventListener(
      'touchstart',
      (e) => {
        if (this.enabled) e.preventDefault();
      },
      { passive: false }
    );
    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        if (this.enabled) e.preventDefault();
      },
      { passive: false }
    );

    // Desktop keyboard support (WASD / Arrows + Space / Shift for Stillpoint)
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => {
      if (this.activePointerId !== null) {
        try {
          this.canvas.releasePointerCapture?.(this.activePointerId);
        } catch {
          // Ignore if capture already released
        }
      }
      this.pointerDown = false;
      this.activePointerId = null;
      this.trackedPointers.clear();
      this.pendingDirectDx = 0;
      this.pendingDirectDy = 0;
      this.keys.clear();
      // Do not involuntarily trigger Stillpoint -> Reactor Stall when window/OS overlay steals focus
      if (this.enabled) {
        this.awaitingTouchAfterResume = true;
      }
    });
  }

  private pointerStartedFromKeyboard = false;

  private onPointerDown = (e: PointerEvent): void => {
    this.onFirstGestureCallback?.();
    if (!this.enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.preventDefault();
    this.trackedPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointerId !== null) return;

    try {
      this.canvas.setPointerCapture?.(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer
    }
    // On desktop, a stray mouse click while using keyboard should NOT switch into lift-to-Stillpoint touch mode
    // unless the user actually drags the mouse past the deadzone.
    this.pointerStartedFromKeyboard = this.mode === 'keyboard' && e.pointerType === 'mouse';
    if (!this.pointerStartedFromKeyboard) {
      this.mode = 'touch';
    }
    this.activePointerId = e.pointerId;
    this.pointerDown = true;
    this.hasInteracted = true;
    this.awaitingTouchAfterResume = false;
    this.originX = e.clientX;
    this.originY = e.clientY;
    this.currentX = e.clientX;
    this.currentY = e.clientY;
    this.lastDirectX = e.clientX;
    this.lastDirectY = e.clientY;
    this.pendingDirectDx = 0;
    this.pendingDirectDy = 0;
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return;
    if (this.trackedPointers.has(e.pointerId)) {
      this.trackedPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (!this.pointerDown || e.pointerId !== this.activePointerId) return;
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      this.onPointerUp(e);
      return;
    }

    e.preventDefault();
    if (this.pointerStartedFromKeyboard) {
      if (Math.hypot(e.clientX - this.originX, e.clientY - this.originY) <= JOYSTICK_DEADZONE + 3) {
        return;
      }
      this.pointerStartedFromKeyboard = false;
      this.mode = 'touch';
    }
    const stepDx = e.clientX - this.lastDirectX;
    const stepDy = e.clientY - this.lastDirectY;
    this.lastDirectX = e.clientX;
    this.lastDirectY = e.clientY;
    this.currentX = e.clientX;
    this.currentY = e.clientY;

    if (this.controlMode === 'direct') {
      this.pendingDirectDx += stepDx;
      this.pendingDirectDy += stepDy;
      // Check accumulated delta (not single raw event step) so 120Hz ProMotion micro-dodging registers smoothly
      if (Math.hypot(this.pendingDirectDx, this.pendingDirectDy) > 0.35) {
        this.lastDirectMoveAt = performance.now();
      }
      return;
    }

    // Dynamic floating joystick: gently follows thumb if pulled past max radius
    const dx = this.currentX - this.originX;
    const dy = this.currentY - this.originY;
    const dist = Math.hypot(dx, dy);
    if (dist > JOYSTICK_MAX_RADIUS * 1.15) {
      const pull = dist - JOYSTICK_MAX_RADIUS * 1.15;
      this.originX += (dx / dist) * pull;
      this.originY += (dy / dist) * pull;
    }
  };

  private onPointerCancel = (e: PointerEvent): void => {
    this.trackedPointers.delete(e.pointerId);
    if (e.pointerId !== this.activePointerId) return;
    try {
      this.canvas.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore if capture already released
    }
    this.pointerDown = false;
    this.activePointerId = null;
    this.pointerStartedFromKeyboard = false;
    this.pendingDirectDx = 0;
    this.pendingDirectDy = 0;
    // System gesture interruption (e.g. aborted iOS home swipe) should not count as an intentional Stillpoint lift
    if (this.enabled && this.mode === 'touch') {
      this.awaitingTouchAfterResume = true;
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.trackedPointers.delete(e.pointerId);
    if (e.pointerId !== this.activePointerId) return;
    try {
      this.canvas.releasePointerCapture?.(e.pointerId);
    } catch {
      // Ignore if capture already released
    }

    // Multi-touch thumb handoff: if another finger is still down, promote it seamlessly without triggering Stillpoint
    const nextEntry = this.trackedPointers.entries().next();
    if (!nextEntry.done && this.enabled) {
      const [nextId, pos] = nextEntry.value;
      this.activePointerId = nextId;
      this.pointerDown = true;
      this.originX = pos.x;
      this.originY = pos.y;
      this.currentX = pos.x;
      this.currentY = pos.y;
      this.lastDirectX = pos.x;
      this.lastDirectY = pos.y;
      this.pendingDirectDx = 0;
      this.pendingDirectDy = 0;
      try {
        this.canvas.setPointerCapture?.(nextId);
      } catch {
        // Ignore if pointer cannot be captured
      }
      return;
    }

    this.pointerDown = false;
    this.activePointerId = null;
    this.pointerStartedFromKeyboard = false;
    this.pendingDirectDx = 0;
    this.pendingDirectDy = 0;
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    const code = e.code;
    if (
      code === 'KeyW' ||
      code === 'KeyA' ||
      code === 'KeyS' ||
      code === 'KeyD' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space' ||
      code === 'ShiftLeft' ||
      code === 'ShiftRight'
    ) {
      e.preventDefault();
      this.onFirstGestureCallback?.();
      this.mode = 'keyboard';
      this.hasInteracted = true;
      this.keys.add(code);
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  sample(): InputSnapshot {
    if (!this.enabled) {
      return {
        moveX: 0,
        moveY: 0,
        isMoving: false,
        wantsStillpoint: false,
        hasInteracted: this.hasInteracted,
        joystickActive: false,
        joyOriginX: 0,
        joyOriginY: 0,
        joyCurrentX: 0,
        joyCurrentY: 0,
        mode: this.mode,
        controlMode: this.controlMode
      };
    }

    if (this.mode === 'keyboard') {
      let kx = 0;
      let ky = 0;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky += 1;
      const len = Math.hypot(kx, ky);
      if (len > 0) {
        kx /= len;
        ky /= len;
      }
      const spaceHeld =
        this.keys.has('Space') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

      return {
        moveX: spaceHeld ? 0 : kx,
        moveY: spaceHeld ? 0 : ky,
        isMoving: !spaceHeld && len > 0.05,
        wantsStillpoint: spaceHeld,
        hasInteracted: this.hasInteracted,
        joystickActive: false,
        joyOriginX: 0,
        joyOriginY: 0,
        joyCurrentX: 0,
        joyCurrentY: 0,
        mode: 'keyboard',
        controlMode: this.controlMode
      };
    }

    // Touch / Mouse drag mode: thumb DOWN = move in Normal Time; thumb LIFTED = STILLPOINT!
    let mx = 0;
    let my = 0;
    let isMoving = false;

    if (this.pointerDown) {
      if (this.controlMode === 'direct') {
        const recent = performance.now() - this.lastDirectMoveAt < 110;
        const pLen = Math.hypot(this.pendingDirectDx, this.pendingDirectDy);
        if (pLen > 0.08) {
          mx = this.pendingDirectDx / pLen;
          my = this.pendingDirectDy / pLen;
          isMoving = true;
        } else if (recent) {
          isMoving = true;
        }
      } else {
        const dx = this.currentX - this.originX;
        const dy = this.currentY - this.originY;
        const dist = Math.hypot(dx, dy);
        if (dist > JOYSTICK_DEADZONE) {
          const clamped = Math.min(1, (dist - JOYSTICK_DEADZONE) / (JOYSTICK_MAX_RADIUS - JOYSTICK_DEADZONE));
          mx = (dx / dist) * clamped;
          my = (dy / dist) * clamped;
          isMoving = clamped > 0.08;
        }
      }
    }

    return {
      moveX: mx,
      moveY: my,
      isMoving,
      wantsStillpoint: this.hasInteracted && !this.awaitingTouchAfterResume && !this.pointerDown,
      hasInteracted: this.hasInteracted,
      joystickActive: this.pointerDown && this.controlMode === 'joystick',
      joyOriginX: this.originX,
      joyOriginY: this.originY,
      joyCurrentX: this.currentX,
      joyCurrentY: this.currentY,
      mode: 'touch',
      controlMode: this.controlMode
    };
  }
}
