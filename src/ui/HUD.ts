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
  private timerEl: HTMLElement;
  private targetLabelEl: HTMLElement;
  private targetDistEl: HTMLElement;
  private fareTimerWrap: HTMLElement;
  private fareTimerFill: HTMLElement;
  private fareTimerText: HTMLElement;
  private speedEl: HTMLElement;
  private nitroFillEl: HTMLElement;
  private driftBadge: HTMLElement;
  private toastEl: HTMLElement;
  private muteBtn: HTMLElement;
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
          <p class="subtitle">Loading real Mumbai 3D city map…</p>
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
            <button class="car-pill active" data-car="lamborghini">Lambo Aventador</button>
            <button class="car-pill" data-car="cadillac">Cadillac CT5</button>
            <button class="car-pill" data-car="taxi">Kaali-Peeli</button>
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

      <!-- Playing HUD -->
      <div class="hud hidden" id="playing-hud">
        <div class="hud-top">
          <div class="hud-stat-group">
            <div class="stat-pill">
              <span class="label">FARE</span>
              <span class="value" id="hud-score">₹0</span>
            </div>
            <div class="stat-pill">
              <span class="label">DROPS</span>
              <span class="value" id="hud-deliveries">0</span>
            </div>
          </div>

          <div class="hud-center-timer">
            <div class="session-timer" id="hud-timer">90</div>
            <div class="target-banner" id="hud-target-banner">
              <span id="hud-target-label">Waiting Passenger</span>
              <strong id="hud-target-dist">0m</strong>
            </div>
            <div class="fare-timer-bar hidden" id="fare-timer-wrap">
              <div class="fare-timer-fill" id="fare-timer-fill"></div>
              <span id="fare-timer-text">30s</span>
            </div>
          </div>

          <div class="hud-right-top">
            <div class="hud-actions">
              <button class="icon-btn" id="btn-reset" title="Reset car (R)">↺</button>
              <button class="icon-btn" id="btn-mute" title="Toggle audio">🔊</button>
              <button class="icon-btn" id="btn-pause" title="Pause (P)">⏸</button>
            </div>
            <div class="minimap-slot" id="minimap-slot"></div>
          </div>
        </div>

        <div class="toast hidden" id="hud-toast"></div>

        <div class="hud-bottom">
          <!-- Mobile Left Touch Controls -->
          <div class="touch-cluster touch-left">
            <button class="touch-btn steer-btn" id="touch-left" aria-label="Steer Left">◀</button>
            <button class="touch-btn steer-btn" id="touch-right" aria-label="Steer Right">▶</button>
          </div>

          <!-- Speed & Nitro Cluster -->
          <div class="gauge-cluster">
            <div class="drift-badge hidden" id="drift-badge">DRIFT!</div>
            <div class="speed-readout">
              <span id="hud-speed">0</span>
              <small>KM/H</small>
            </div>
            <div class="nitro-bar">
              <div class="nitro-fill" id="hud-nitro-fill"></div>
              <span>NITRO</span>
            </div>
          </div>

          <!-- Mobile Right Touch Controls -->
          <div class="touch-cluster touch-right">
            <div class="touch-row">
              <button class="touch-btn util-btn drift-btn" id="touch-drift">DRIFT</button>
              <button class="touch-btn util-btn nitro-btn" id="touch-nitro">NITRO</button>
            </div>
            <div class="touch-row">
              <button class="touch-btn pedal-btn brake-btn" id="touch-brake">BRAKE</button>
              <button class="touch-btn pedal-btn gas-btn" id="touch-gas">GAS</button>
            </div>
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
    this.timerEl = root.querySelector('#hud-timer')!;
    this.targetLabelEl = root.querySelector('#hud-target-label')!;
    this.targetDistEl = root.querySelector('#hud-target-dist')!;
    this.fareTimerWrap = root.querySelector('#fare-timer-wrap')!;
    this.fareTimerFill = root.querySelector('#fare-timer-fill')!;
    this.fareTimerText = root.querySelector('#fare-timer-text')!;
    this.speedEl = root.querySelector('#hud-speed')!;
    this.nitroFillEl = root.querySelector('#hud-nitro-fill')!;
    this.driftBadge = root.querySelector('#drift-badge')!;
    this.toastEl = root.querySelector('#hud-toast')!;
    this.muteBtn = root.querySelector('#btn-mute')!;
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

  public attachMinimap(minimap: Minimap) {
    this.minimapSlot.innerHTML = '';
    this.minimapSlot.appendChild(minimap.canvas);
  }

  public update(snap: HudSnapshot) {
    this.loadingOverlay.classList.toggle('hidden', snap.phase !== 'loading');
    this.titleOverlay.classList.toggle('hidden', snap.phase !== 'title');
    this.playingHud.classList.toggle('hidden', snap.phase !== 'playing' && snap.phase !== 'paused');
    this.pauseOverlay.classList.toggle('hidden', snap.phase !== 'paused');
    this.gameOverOverlay.classList.toggle('hidden', snap.phase !== 'gameover');

    this.loadBarFill.style.width = `${Math.round(snap.loadProgress * 100)}%`;
    this.highScoreTitleEl.textContent = `₹${snap.highScore.toLocaleString()}`;
    this.muteBtn.textContent = snap.muted ? '🔇' : '🔊';

    this.scoreEl.textContent = `₹${snap.score.toLocaleString()}`;
    this.deliveriesEl.textContent = String(snap.deliveries);
    this.timerEl.textContent = String(snap.sessionTime);
    this.timerEl.classList.toggle('danger', snap.sessionTime <= 15);

    this.targetLabelEl.textContent = snap.hasPassenger ? `→ ${snap.passengerLabel}` : 'Pickup Passenger';
    this.targetDistEl.textContent = `${snap.targetDistM}m`;
    this.targetLabelEl.parentElement?.classList.toggle('has-passenger', snap.hasPassenger);

    this.fareTimerWrap.classList.toggle('hidden', !snap.hasPassenger);
    if (snap.hasPassenger) {
      const pct = Math.max(0, Math.min(100, (snap.passengerTimer / snap.passengerMaxTimer) * 100));
      this.fareTimerFill.style.width = `${pct}%`;
      this.fareTimerFill.classList.toggle('low', snap.passengerTimer <= 8);
      this.fareTimerText.textContent = `${snap.passengerTimer}s`;
    }

    this.speedEl.textContent = String(snap.speedKmh);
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
