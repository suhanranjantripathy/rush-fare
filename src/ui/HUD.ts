import { Game } from '../core/Game';
import { HudSnapshot } from '../core/types';
import { CarModelId } from '../gameplay/CarMesh';
import { Minimap } from '../world/Minimap';

export class HUD {
  private readonly root: HTMLElement;
  private readonly game: Game;

  private loadingOverlay: HTMLElement;
  private loadBarFill: HTMLElement;
  private titleOverlay: HTMLElement;
  private pauseOverlay: HTMLElement;
  private gameOverOverlay: HTMLElement;
  private playingHud: HTMLElement;
  private minimapSlot: HTMLElement;

  private scoreEl: HTMLElement;
  private deliveriesEl: HTMLElement;
  private dayEl: HTMLElement;
  private timerEl: HTMLElement;
  private targetLabelEl: HTMLElement;
  private targetDistEl: HTMLElement;
  private fareTimerWrap: HTMLElement;
  private fareTimerFill: HTMLElement;
  private fareTimerText: HTMLElement;
  private speedEl: HTMLElement;
  private speedSegments: HTMLElement[] = [];
  private nitroSegments: HTMLElement[] = [];
  private nitroFillEl: HTMLElement;
  private driftBadge: HTMLElement;
  private toastEl: HTMLElement;
  private muteBtn: HTMLElement;
  private fullscreenBtn: HTMLElement;
  private highScoreTitleEl: HTMLElement;
  private finalScoreEl: HTMLElement;
  private finalDeliveriesEl: HTMLElement;
  private finalBestEl: HTMLElement;

  private lastToastId = -1;
  private toastTimer: number | null = null;

  constructor(root: HTMLElement, game: Game) {
    this.root = root;
    this.game = game;

    this.root.innerHTML = `
      <!-- Loading Overlay -->
      <div class="overlay loading-overlay" id="loading-overlay">
        <div class="panel">
          <div class="brand-tag">MUMBAI · V1</div>
          <h1 class="title">RUSH <span>FARE</span></h1>
          <p class="subtitle">Loading 3D city…</p>
          <div class="progress-bar"><div class="progress-fill" id="load-bar-fill"></div></div>
        </div>
      </div>

      <!-- Title Overlay -->
      <div class="overlay title-overlay hidden" id="title-overlay">
        <div class="panel title-panel">
          <div class="brand-tag">MUMBAI · KAALI-PEELI EDITION</div>
          <h1 class="title">RUSH <span>FARE</span></h1>
          <p class="subtitle">Pick up passengers across Mumbai and race them home before the clock runs out.</p>
          <div class="best-row">Best Earnings: <strong id="title-high-score">₹0</strong></div>
          <div class="car-picker" id="car-picker">
            <button class="car-pill active" data-car="taxi">Kaali-Peeli</button>
            <button class="car-pill" data-car="lamborghini">Lambo Aventador</button>
            <button class="car-pill" data-car="cadillac">Cadillac CT5</button>
          </div>
          <button class="btn-primary" id="btn-play">PLAY</button>
          <div class="controls-hint">
            <span><b>WASD / Arrows</b> Drive</span>
            <span><b>Space</b> Drift (+Nitro)</span>
            <span><b>Shift</b> Nitro</span>
            <span><b>R</b> Reset</span>
          </div>
          <div class="attribution">Map data © OpenStreetMap contributors · TerraPrinter</div>
        </div>
      </div>

      <!-- Playing HUD (Horizon-style Arcade Layout) -->
      <div class="hud hidden" id="playing-hud">
        <div class="hud-top">
          <!-- Top-Left: Fare, Drops, Day, Timer & Floating Transparent Minimap -->
          <div class="hud-left">
            <div class="arcade-score-row">
              <span class="arcade-score" id="hud-score">₹0</span>
              <span class="arcade-drops">DAY <strong id="hud-day">1</strong></span>
              <span class="arcade-drops">DROPS <strong id="hud-deliveries">0</strong></span>
            </div>
            <div class="arcade-timer" id="hud-timer">01' 30"</div>
            <div class="minimap-slot" id="minimap-slot"></div>
          </div>

          <!-- Top-Center: Passenger Target & Fare Bar -->
          <div class="hud-center-timer">
            <div class="target-banner" id="hud-target-banner">
              <span id="hud-target-label">Waiting Passenger</span>
              <strong id="hud-target-dist">0m</strong>
            </div>
            <div class="fare-timer-bar hidden" id="fare-timer-wrap">
              <div class="fare-timer-fill" id="fare-timer-fill"></div>
              <span id="fare-timer-text">30s</span>
            </div>
          </div>

          <!-- Top-Right: Actions, Speedometer + Segmented Tach, Nitro -->
          <div class="hud-right">
            <div class="hud-actions">
              <button class="icon-btn" id="btn-reset" aria-label="Reset car" title="Reset car (R)">↺</button>
              <button class="icon-btn" id="btn-mute" aria-label="Toggle audio" title="Toggle audio">🔊</button>
              <button class="icon-btn" id="btn-fullscreen" aria-label="Toggle fullscreen" title="Fullscreen (F)">⛶</button>
              <button class="icon-btn" id="btn-pause" aria-label="Pause game" title="Pause (P)">⏸</button>
            </div>
            <div class="speed-block">
              <div class="speed-readout">
                <span id="hud-speed">0</span>
                <small>KM/H</small>
              </div>
              <div class="tach-bar" id="tach-bar">
                ${Array.from({ length: 14 }, (_, i) => `<span class="tach-seg" data-idx="${i}"></span>`).join('')}
              </div>
              <div class="nitro-row">
                <span class="nitro-icon">⚡</span>
                <div class="nitro-segs" id="nitro-segs">
                  ${Array.from({ length: 10 }, () => `<span class="nitro-seg"></span>`).join('')}
                </div>
                <div class="nitro-bar hidden"><div class="nitro-fill" id="hud-nitro-fill"></div></div>
              </div>
              <div class="drift-badge hidden" id="drift-badge">DRIFT!</div>
            </div>
          </div>
        </div>

        <div class="toast hidden" id="hud-toast"></div>

        <div class="hud-bottom">
          <!-- Bottom-Left: Nitro orb + Left/Right Circular Steering -->
          <div class="touch-cluster touch-left-wrap">
            <button class="touch-btn nitro-orb" id="touch-nitro" aria-label="Nitro Boost">⚡</button>
            <div class="touch-steer-row">
              <button class="touch-btn steer-circle" id="touch-left" aria-label="Steer Left">◀</button>
              <button class="touch-btn steer-circle" id="touch-right" aria-label="Steer Right">▶</button>
            </div>
          </div>

          <!-- Bottom-Right: Brake/Drift + Textured Gas Pedal -->
          <div class="touch-cluster touch-right-wrap">
            <div class="touch-side-col">
              <button class="touch-btn util-pill drift-btn" id="touch-drift" aria-label="Drift">DRIFT</button>
              <button class="touch-btn util-pill brake-btn" id="touch-brake" aria-label="Brake">BRAKE</button>
            </div>
            <button class="touch-btn gas-pedal" id="touch-gas" aria-label="Gas Pedal">
              <span class="pedal-dots"></span>
            </button>
          </div>
        </div>
      </div>

      <!-- Pause Overlay -->
      <div class="overlay hidden" id="pause-overlay">
        <div class="panel">
          <h2 class="title small">PAUSED</h2>
          <button class="btn-primary" id="btn-resume">RESUME</button>
          <button class="btn-secondary" id="btn-restart-pause">RESTART</button>
        </div>
      </div>

      <!-- Game Over Overlay -->
      <div class="overlay hidden" id="gameover-overlay">
        <div class="panel">
          <div class="brand-tag">SHIFT COMPLETE</div>
          <h2 class="title small">TIME <span>UP!</span></h2>
          <div class="results-grid">
            <div><span>Earnings</span><strong id="final-score">₹0</strong></div>
            <div><span>Drops</span><strong id="final-deliveries">0</strong></div>
            <div><span>Best</span><strong id="final-best">₹0</strong></div>
          </div>
          <button class="btn-primary" id="btn-retry">DRIVE AGAIN</button>
        </div>
      </div>
    `;

    this.loadingOverlay = root.querySelector('#loading-overlay')!;
    this.loadBarFill = root.querySelector('#load-bar-fill')!;
    this.titleOverlay = root.querySelector('#title-overlay')!;
    this.pauseOverlay = root.querySelector('#pause-overlay')!;
    this.gameOverOverlay = root.querySelector('#gameover-overlay')!;
    this.playingHud = root.querySelector('#playing-hud')!;
    this.minimapSlot = root.querySelector('#minimap-slot')!;

    this.scoreEl = root.querySelector('#hud-score')!;
    this.deliveriesEl = root.querySelector('#hud-deliveries')!;
    this.dayEl = root.querySelector('#hud-day')!;
    this.timerEl = root.querySelector('#hud-timer')!;
    this.targetLabelEl = root.querySelector('#hud-target-label')!;
    this.targetDistEl = root.querySelector('#hud-target-dist')!;
    this.fareTimerWrap = root.querySelector('#fare-timer-wrap')!;
    this.fareTimerFill = root.querySelector('#fare-timer-fill')!;
    this.fareTimerText = root.querySelector('#fare-timer-text')!;
    this.speedEl = root.querySelector('#hud-speed')!;
    this.speedSegments = Array.from(root.querySelectorAll('#tach-bar .tach-seg'));
    this.nitroSegments = Array.from(root.querySelectorAll('#nitro-segs .nitro-seg'));
    this.nitroFillEl = root.querySelector('#hud-nitro-fill')!;
    this.driftBadge = root.querySelector('#drift-badge')!;
    this.toastEl = root.querySelector('#hud-toast')!;
    this.muteBtn = root.querySelector('#btn-mute')!;
    this.fullscreenBtn = root.querySelector('#btn-fullscreen')!;
    this.highScoreTitleEl = root.querySelector('#title-high-score')!;
    this.finalScoreEl = root.querySelector('#final-score')!;
    this.finalDeliveriesEl = root.querySelector('#final-deliveries')!;
    this.finalBestEl = root.querySelector('#final-best')!;

    this.bindButtons();
  }

  private bindHold(el: HTMLElement, onChange: (active: boolean) => void) {
    const start = (e: Event) => {
      e.preventDefault();
      el.classList.add('active');
      onChange(true);
    };
    const end = (e: Event) => {
      e.preventDefault();
      el.classList.remove('active');
      onChange(false);
    };
    el.addEventListener('pointerdown', start);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', end);
  }

  private bindButtons() {
    this.root.querySelector('#btn-play')!.addEventListener('click', () => this.game.startGame());
    this.root.querySelector('#btn-retry')!.addEventListener('click', () => this.game.startGame());
    this.root.querySelector('#btn-resume')!.addEventListener('click', () => this.game.togglePause());
    this.root.querySelector('#btn-restart-pause')!.addEventListener('click', () => this.game.startGame());
    this.root.querySelector('#btn-pause')!.addEventListener('click', () => this.game.togglePause());
    this.root.querySelector('#btn-mute')!.addEventListener('click', () => this.game.toggleMute());
    this.fullscreenBtn.addEventListener('click', () => this.toggleFullscreen());
    document.addEventListener('fullscreenchange', () => this.syncFullscreenBtn());
    document.addEventListener('webkitfullscreenchange', () => this.syncFullscreenBtn());
    this.root.querySelector('#btn-reset')!.addEventListener('click', () => this.game.input.triggerReset());

    const carPills = this.root.querySelectorAll<HTMLButtonElement>('#car-picker .car-pill');
    carPills.forEach((btn) => {
      btn.addEventListener('click', () => {
        carPills.forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        const id = btn.dataset.car as CarModelId;
        if (id) this.game.setCarModel(id);
      });
    });

    // Mobile multi-touch controls
    this.bindHold(this.root.querySelector('#touch-left')!, (v) => this.game.input.setTouchSteerLeft(v));
    this.bindHold(this.root.querySelector('#touch-right')!, (v) => this.game.input.setTouchSteerRight(v));
    this.bindHold(this.root.querySelector('#touch-gas')!, (v) => this.game.input.setTouchThrottle(v));
    this.bindHold(this.root.querySelector('#touch-brake')!, (v) => this.game.input.setTouchBrake(v));
    this.bindHold(this.root.querySelector('#touch-drift')!, (v) => this.game.input.setTouchDrift(v));
    this.bindHold(this.root.querySelector('#touch-nitro')!, (v) => this.game.input.setTouchNitro(v));
  }

  private toggleFullscreen() {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const rootEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    const isFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    if (!isFs) {
      const req = rootEl.requestFullscreen?.bind(rootEl) || rootEl.webkitRequestFullscreen?.bind(rootEl);
      Promise.resolve(req?.()).catch(() => {});
    } else {
      const exit = doc.exitFullscreen?.bind(doc) || doc.webkitExitFullscreen?.bind(doc);
      Promise.resolve(exit?.()).catch(() => {});
    }
  }

  private syncFullscreenBtn() {
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    const isFs = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    this.fullscreenBtn.textContent = isFs ? '✕' : '⛶';
    this.fullscreenBtn.setAttribute('aria-label', isFs ? 'Exit fullscreen' : 'Enter fullscreen');
    this.fullscreenBtn.title = isFs ? 'Exit fullscreen' : 'Fullscreen';
  }

  public attachMinimap(minimap: Minimap) {
    this.minimapSlot.innerHTML = '';
    this.minimapSlot.appendChild(minimap.canvas);
  }

  public update(snap: HudSnapshot) {
    this.loadingOverlay.classList.toggle('hidden', snap.phase !== 'loading');
    this.titleOverlay.classList.toggle('hidden', snap.phase !== 'title');
    this.playingHud.classList.toggle(
      'hidden',
      snap.phase !== 'playing' && snap.phase !== 'going_home' && snap.phase !== 'paused'
    );
    this.pauseOverlay.classList.toggle('hidden', snap.phase !== 'paused');
    this.gameOverOverlay.classList.toggle('hidden', snap.phase !== 'gameover');

    this.loadBarFill.style.width = `${Math.round(snap.loadProgress * 100)}%`;
    this.highScoreTitleEl.textContent = `₹${snap.highScore.toLocaleString()}`;
    this.muteBtn.textContent = snap.muted ? '🔇' : '🔊';

    this.scoreEl.textContent = `₹${snap.score.toLocaleString()}`;
    this.deliveriesEl.textContent = String(snap.deliveries);
    this.dayEl.textContent = String(snap.day);

    const isGoingHome = snap.phase === 'going_home';
    if (isGoingHome) {
      this.timerEl.textContent = 'DRIVE HOME';
      this.timerEl.classList.remove('danger');
      this.timerEl.classList.add('home-mode');
    } else {
      const mins = Math.floor(snap.sessionTime / 60);
      const secs = snap.sessionTime % 60;
      this.timerEl.textContent = `${String(mins).padStart(2, '0')}' ${String(secs).padStart(2, '0')}"`;
      this.timerEl.classList.toggle('danger', snap.sessionTime <= 15);
      this.timerEl.classList.remove('home-mode');
    }

    this.targetLabelEl.textContent = isGoingHome
      ? '🏠 Drive Home'
      : snap.hasPassenger
      ? `→ ${snap.passengerLabel}`
      : 'Pickup Passenger';
    this.targetDistEl.textContent = `${snap.targetDistM}m`;
    this.targetLabelEl.parentElement?.classList.toggle('has-passenger', snap.hasPassenger && !isGoingHome);
    this.targetLabelEl.parentElement?.classList.toggle('going-home', isGoingHome);

    this.fareTimerWrap.classList.toggle('hidden', !snap.hasPassenger);
    if (snap.hasPassenger) {
      const pct = Math.max(0, Math.min(100, (snap.passengerTimer / snap.passengerMaxTimer) * 100));
      this.fareTimerFill.style.width = `${pct}%`;
      this.fareTimerFill.classList.toggle('low', snap.passengerTimer <= 8);
      this.fareTimerText.textContent = `${snap.passengerTimer}s`;
    }

    this.speedEl.textContent = String(snap.speedKmh);
    const activeTach = Math.round((Math.min(240, snap.speedKmh) / 240) * this.speedSegments.length);
    this.speedSegments.forEach((seg, idx) => {
      seg.classList.toggle('on', idx < activeTach);
    });

    const activeNitro = Math.round((snap.nitro / 100) * this.nitroSegments.length);
    this.nitroSegments.forEach((seg, idx) => {
      seg.classList.toggle('on', idx < activeNitro);
      seg.classList.toggle('boosting', snap.isBoosting && idx < activeNitro);
    });

    this.nitroFillEl.style.width = `${snap.nitro}%`;
    this.nitroFillEl.classList.toggle('boosting', snap.isBoosting);
    this.driftBadge.classList.toggle('hidden', !snap.isDrifting);

    if (snap.phase === 'gameover') {
      this.finalScoreEl.textContent = `₹${snap.score.toLocaleString()}`;
      this.finalDeliveriesEl.textContent = String(snap.deliveries);
      this.finalBestEl.textContent = `₹${snap.highScore.toLocaleString()}`;
    }

    if (snap.lastToastId !== this.lastToastId && snap.lastToast) {
      this.lastToastId = snap.lastToastId;
      this.toastEl.textContent = snap.lastToast;
      this.toastEl.classList.remove('hidden');
      if (this.toastTimer) window.clearTimeout(this.toastTimer);
      this.toastTimer = window.setTimeout(() => {
        this.toastEl.classList.add('hidden');
      }, 2400);
    }
  }
}
