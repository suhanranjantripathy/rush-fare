import { ControlState } from './types';

export class InputManager {
  private keys = new Set<string>();
  private touch: ControlState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    drift: false,
    nitro: false,
    reset: false,
  };
  private touchLeft = false;
  private touchRight = false;
  private resetPending = false;
  private onPauseToggle?: () => void;
  private onFirstGesture?: () => void;
  private gestureFired = false;

  constructor(callbacks?: { onPauseToggle?: () => void; onFirstGesture?: () => void }) {
    this.onPauseToggle = callbacks?.onPauseToggle;
    this.onFirstGesture = callbacks?.onFirstGesture;
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('pointerdown', this.handleFirstGesture, { passive: true });
    window.addEventListener('blur', this.clearAll);
  }

  private handleFirstGesture = () => {
    if (!this.gestureFired) {
      this.gestureFired = true;
      this.onFirstGesture?.();
    }
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    this.handleFirstGesture();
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
    if (code === 'KeyP' || code === 'Escape') {
      if (!e.repeat) this.onPauseToggle?.();
      return;
    }
    if (code === 'KeyR' && !e.repeat) {
      this.resetPending = true;
    }
    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private clearAll = () => {
    this.keys.clear();
    this.touchLeft = false;
    this.touchRight = false;
    this.touch.throttle = 0;
    this.touch.brake = 0;
    this.touch.steer = 0;
    this.touch.drift = false;
    this.touch.nitro = false;
  };

  // Called by TouchControls
  public setTouchSteerLeft(active: boolean) {
    this.handleFirstGesture();
    this.touchLeft = active;
    this.recomputeTouchSteer();
  }

  public setTouchSteerRight(active: boolean) {
    this.handleFirstGesture();
    this.touchRight = active;
    this.recomputeTouchSteer();
  }

  private recomputeTouchSteer() {
    if (this.touchLeft && !this.touchRight) this.touch.steer = -1;
    else if (this.touchRight && !this.touchLeft) this.touch.steer = 1;
    else this.touch.steer = 0;
  }

  public setTouchThrottle(active: boolean) {
    this.handleFirstGesture();
    this.touch.throttle = active ? 1 : 0;
  }

  public setTouchBrake(active: boolean) {
    this.handleFirstGesture();
    this.touch.brake = active ? 1 : 0;
  }

  public setTouchDrift(active: boolean) {
    this.handleFirstGesture();
    this.touch.drift = active;
  }

  public setTouchNitro(active: boolean) {
    this.handleFirstGesture();
    this.touch.nitro = active;
  }

  public triggerReset() {
    this.handleFirstGesture();
    this.resetPending = true;
  }

  public getState(): ControlState {
    const kbThrottle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const kbBrake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const kbLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const kbRight = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const kbSteer = kbRight - kbLeft;
    const kbDrift = this.keys.has('Space');
    const kbNitro = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    const reset = this.resetPending;
    this.resetPending = false;

    return {
      throttle: Math.max(kbThrottle, this.touch.throttle),
      brake: Math.max(kbBrake, this.touch.brake),
      steer: kbSteer !== 0 ? kbSteer : this.touch.steer,
      drift: kbDrift || this.touch.drift,
      nitro: kbNitro || this.touch.nitro,
      reset,
    };
  }

  public dispose() {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointerdown', this.handleFirstGesture);
    window.removeEventListener('blur', this.clearAll);
  }
}
