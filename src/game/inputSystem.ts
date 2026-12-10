import { soundEngine } from './audioSystem';
import { InputState } from './types';

export type TouchControlName = 'up' | 'down' | 'left' | 'right' | 'handbrake';

/**
 * Unified input controller managing both desktop keyboard bindings
 * (WASD, Arrow keys, Space handbrake, R reset, C camera, M mute, P/Esc pause)
 * and true multi-touch pointer ID tracking so simultaneous thumb inputs
 * (e.g. GAS + RIGHT, GAS + LEFT + DRIFT, BRAKE + LEFT) work independently
 * without one finger release cancelling another active control.
 */
export class InputController {
  private keysHeld = new Set<string>();
  private activePointers = new Map<number, TouchControlName>();
  private directTouchHeld: Record<TouchControlName, boolean> = {
    up: false,
    down: false,
    left: false,
    right: false,
    handbrake: false,
  };
  private touchHeld: Record<TouchControlName, boolean> = {
    up: false,
    down: false,
    left: false,
    right: false,
    handbrake: false,
  };

  private justPressedPause = false;
  private justPressedReset = false;
  private justPressedCamera = false;
  private justPressedMute = false;

  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onBlurBound: () => void;
  private onVisibilityBound: () => void;
  private onGlobalPointerUpBound: (e: PointerEvent) => void;

  constructor() {
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onBlurBound = this.clearAll.bind(this);
    this.onVisibilityBound = () => {
      if (document.hidden) this.clearAll();
    };
    this.onGlobalPointerUpBound = (e: PointerEvent) => {
      if (this.activePointers.has(e.pointerId)) {
        this.releasePointerControl(e.pointerId);
      }
    };
  }

  public attach(): void {
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('blur', this.onBlurBound);
    window.addEventListener('orientationchange', this.onBlurBound);
    window.addEventListener('pagehide', this.onBlurBound);
    window.addEventListener('pointerup', this.onGlobalPointerUpBound);
    window.addEventListener('pointercancel', this.onGlobalPointerUpBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);
  }

  public detach(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    window.removeEventListener('orientationchange', this.onBlurBound);
    window.removeEventListener('pagehide', this.onBlurBound);
    window.removeEventListener('pointerup', this.onGlobalPointerUpBound);
    window.removeEventListener('pointercancel', this.onGlobalPointerUpBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
  }

  private recomputeTouchHeld(): void {
    const next: Record<TouchControlName, boolean> = {
      up: this.directTouchHeld.up,
      down: this.directTouchHeld.down,
      left: this.directTouchHeld.left,
      right: this.directTouchHeld.right,
      handbrake: this.directTouchHeld.handbrake,
    };

    for (const ctrl of this.activePointers.values()) {
      next[ctrl] = true;
    }

    this.touchHeld = next;
  }

  public clearAll(): void {
    this.keysHeld.clear();
    this.activePointers.clear();
    this.directTouchHeld.up = false;
    this.directTouchHeld.down = false;
    this.directTouchHeld.left = false;
    this.directTouchHeld.right = false;
    this.directTouchHeld.handbrake = false;
    this.recomputeTouchHeld();
  }

  public getPointerControl(pointerId: number): TouchControlName | undefined {
    return this.activePointers.get(pointerId);
  }

  /**
   * Registers a specific pointerId pressing a touch control button.
   * Multiple pointerIds can hold different (or even the same) controls simultaneously.
   */
  public pressPointerControl(pointerId: number, control: TouchControlName): void {
    soundEngine.init();
    this.activePointers.set(pointerId, control);
    this.recomputeTouchHeld();
  }

  /**
   * Releases a specific pointerId without affecting any other active fingers.
   */
  public releasePointerControl(pointerId: number): void {
    if (this.activePointers.delete(pointerId)) {
      this.recomputeTouchHeld();
    }
  }

  /**
   * Direct boolean toggle (used for synthetic events or fallback).
   */
  public setTouchControl(control: TouchControlName, pressed: boolean): void {
    if (pressed) soundEngine.init();
    this.directTouchHeld[control] = pressed;
    if (!pressed) {
      for (const [pid, c] of this.activePointers.entries()) {
        if (c === control) {
          this.activePointers.delete(pid);
        }
      }
    }
    this.recomputeTouchHeld();
  }

  public isControlActive(control: TouchControlName): boolean {
    if (this.touchHeld[control]) return true;
    switch (control) {
      case 'up':
        return this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp');
      case 'down':
        return this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown');
      case 'left':
        return this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft');
      case 'right':
        return this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight');
      case 'handbrake':
        return (
          this.keysHeld.has('Space') ||
          this.keysHeld.has('ShiftLeft') ||
          this.keysHeld.has('ShiftRight')
        );
    }
  }

  public getActiveTouchControls(): Record<TouchControlName, boolean> {
    return { ...this.touchHeld };
  }

  private handleKeyDown(e: KeyboardEvent): void {
    soundEngine.init();
    const code = e.code;

    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    if (!this.keysHeld.has(code)) {
      if (code === 'Escape' || code === 'KeyP') {
        this.justPressedPause = true;
      } else if (code === 'KeyR') {
        this.justPressedReset = true;
      } else if (code === 'KeyC') {
        this.justPressedCamera = true;
      } else if (code === 'KeyM') {
        this.justPressedMute = true;
      }
    }

    this.keysHeld.add(code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysHeld.delete(e.code);
  }

  public consumeFrameInput(): InputState {
    const up = this.isControlActive('up');
    const down = this.isControlActive('down');
    const left = this.isControlActive('left');
    const right = this.isControlActive('right');
    const handbrake = this.isControlActive('handbrake');

    const state: InputState = {
      up,
      down,
      left,
      right,
      handbrake,
      justPressedPause: this.justPressedPause,
      justPressedReset: this.justPressedReset,
      justPressedCamera: this.justPressedCamera,
      justPressedMute: this.justPressedMute,
    };

    this.justPressedPause = false;
    this.justPressedReset = false;
    this.justPressedCamera = false;
    this.justPressedMute = false;

    return state;
  }
}
