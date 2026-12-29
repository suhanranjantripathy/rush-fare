import * as THREE from 'three';
import { AudioEngine } from './AudioEngine';
import { InputManager } from './InputManager';
import { GamePhase, HudSnapshot } from './types';
import { CityNav } from '../world/CityNav';
import { loadMumbaiCity, LoadedCity } from '../world/MumbaiCity';
import { Minimap } from '../world/Minimap';
import { CarMesh, CarModelId } from '../gameplay/CarMesh';
import { VehiclePhysics } from '../gameplay/VehiclePhysics';
import { PassengerSystem } from '../gameplay/PassengerSystem';

const HIGH_SCORE_KEY = 'rush_fare_mumbai_high_score_v1';

interface Spark {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

export class Game {
  public readonly input: InputManager;
  public readonly audio = new AudioEngine();
  public minimap: Minimap | null = null;

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly onHudUpdate: (snap: HudSnapshot) => void;
  private readonly onMinimapReady: (minimap: Minimap) => void;

  private nav: CityNav | null = null;
  private city: LoadedCity | null = null;
  private carMesh = new CarMesh();
  private physics = new VehiclePhysics();
  private passengers: PassengerSystem | null = null;

  private phase: GamePhase = 'loading';
  private phaseBeforePause: GamePhase = 'playing';
  private loadProgress = 0;
  private score = 0;
  private highScore = 0;
  private deliveries = 0;
  private day = 1;
  private combo = 0;
  private sessionTime = 90;
  private toastText = '';
  private toastId = 0;
  private timeSec = 0;
  private rafId = 0;
  private lastFrameMs = 0;
  private lastHudPushMs = 0;
  private lastMinimapMs = 0;
  private readonly isMobile: boolean;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private screenShake = 0;

  private sparks: Spark[] = [];
  private sparkGeom = new THREE.BoxGeometry(0.22, 0.22, 0.22);
  private sparkMat = new THREE.MeshBasicMaterial({ color: '#ffd166' });

  constructor(
    canvas: HTMLCanvasElement,
    onHudUpdate: (snap: HudSnapshot) => void,
    onMinimapReady: (minimap: Minimap) => void
  ) {
    this.canvas = canvas;
    this.onHudUpdate = onHudUpdate;
    this.onMinimapReady = onMinimapReady;

    try {
      this.highScore = Number(localStorage.getItem(HIGH_SCORE_KEY) || 0) || 0;
    } catch {
      this.highScore = 0;
    }

    this.isMobile =
      window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 820;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isMobile,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.25 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isMobile;
    if (!this.isMobile) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 2400);

    // Golden-hour Mumbai sky & atmosphere
    this.scene.background = new THREE.Color('#2b4a6f');
    this.scene.fog = new THREE.FogExp2('#c9a27e', 0.00065);

    this.setupLighting();
    this.scene.add(this.carMesh.root);

    this.input = new InputManager({
      onPauseToggle: () => this.togglePause(),
      onFirstGesture: () => this.audio.unlock(),
    });

    window.addEventListener('resize', this.handleResize);
    this.pushHud(true);
    this.initAssets();
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private setupLighting() {
    // Sky dome gradient (golden sunset horizon -> deep twilight zenith)
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext('2d')!;
    const grad = sctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#102542');
    grad.addColorStop(0.35, '#2b5876');
    grad.addColorStop(0.54, '#d98a5f');
    grad.addColorStop(0.68, '#f6c28b');
    grad.addColorStop(1.0, '#1c2b3a');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 4, 256);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(2000, 24, 16),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
    );
    this.scene.add(sky);

    // Ambient hemisphere light
    const hemi = new THREE.HemisphereLight('#ffd8a8', '#223344', 0.85);
    this.scene.add(hemi);

    // Golden-hour sun directional light
    const sun = new THREE.DirectionalLight('#ffe4b8', 1.85);
    sun.position.set(180, 240, 140);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 750;
    const d = 160;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;
  }

  private sunLight: THREE.DirectionalLight | null = null;

  private async initAssets() {
    try {
      this.loadProgress = 0.08;
      this.pushHud(true);

      const nav = await CityNav.load('/assets/mumbai_nav.json');
      this.nav = nav;
      this.loadProgress = 0.25;
      this.pushHud(true);

      this.minimap = new Minimap(nav);
      this.onMinimapReady(this.minimap);

      const city = await loadMumbaiCity(
        '/assets/mumbai_city.bin',
        (p) => {
          this.loadProgress = 0.25 + p * 0.7;
          this.pushHud(true);
        },
        nav
      );
      this.city = city;
      this.scene.add(city.group);

      this.passengers = new PassengerSystem(nav);
      this.scene.add(this.passengers.group);

      this.resetRunState();
      this.phase = 'title';
      this.loadProgress = 1;
      this.pushHud(true);
    } catch (err) {
      console.error('Failed to load Mumbai assets:', err);
      this.showToast('Failed to load Mumbai city map');
    }
  }

  public startGame() {
    if (!this.nav || !this.passengers) return;
    this.audio.unlock();
    this.resetRunState();
    this.phase = 'playing';
    this.showToast('Pick up the glowing green passenger!');
    this.pushHud(true);
  }

  public async setCarModel(id: CarModelId) {
    try {
      await this.carMesh.setCarModel(id);
    } catch (err) {
      console.error(`Failed to load car model ${id}:`, err);
      this.showToast(`Failed to load ${id} model`);
    }
  }

  public togglePause() {
    if (this.phase === 'playing' || this.phase === 'going_home') {
      this.phaseBeforePause = this.phase;
      this.phase = 'paused';
      this.audio.update(0, false, false, false);
      this.pushHud(true);
    } else if (this.phase === 'paused') {
      this.phase = this.phaseBeforePause;
      this.lastFrameMs = performance.now();
      this.pushHud(true);
    }
  }

  public toggleMute(): boolean {
    this.audio.unlock();
    const muted = this.audio.toggleMute();
    this.pushHud(true);
    return muted;
  }

  private resetRunState() {
    if (!this.nav || !this.passengers) return;
    const sp = this.nav.playerSpawn;
    this.physics.reset(sp.x, sp.z, sp.heading);
    this.physics.nitro = 70;
    this.score = 0;
    this.deliveries = 0;
    this.day = 1;
    this.combo = 0;
    this.sessionTime = 90;
    this.passengers.reset(sp.x, sp.z);
    this.syncCarTransform();

    // Snap camera behind car
    const bx = sp.x - Math.sin(sp.heading) * 14;
    const bz = sp.z - Math.cos(sp.heading) * 14;
    this.camPos.set(bx, 7.5, bz);
    this.camLook.set(sp.x, 1.5, sp.z);
  }

  private respawnCar() {
    if (!this.nav) return;
    const safe = this.nav.findNearestSafeSpot(this.physics.x, this.physics.z);
    this.physics.reset(safe.x, safe.z, this.physics.heading);
    this.showToast('Back on the road!');
  }

  private showToast(msg: string) {
    this.toastText = msg;
    this.toastId++;
  }

  private spawnDriftSpark() {
    if (this.sparks.length > 36) return;
    const h = this.physics.heading;
    const side = Math.random() > 0.5 ? 0.9 : -0.9;
    const rx = this.physics.x - Math.sin(h) * 1.4 + Math.cos(h) * side;
    const rz = this.physics.z - Math.cos(h) * 1.4 - Math.sin(h) * side;

    const mesh = new THREE.Mesh(this.sparkGeom, this.sparkMat);
    mesh.position.set(rx, 0.35, rz);
    this.scene.add(mesh);
    this.sparks.push({
      mesh,
      vx: (Math.random() - 0.5) * 6,
      vy: 2.5 + Math.random() * 4.5,
      vz: (Math.random() - 0.5) * 6,
      life: 0.25 + Math.random() * 0.2,
    });
  }

  private updateSparks(dt: number) {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this.sparks.splice(i, 1);
      } else {
        s.vy -= 18 * dt;
        s.mesh.position.x += s.vx * dt;
        s.mesh.position.y += s.vy * dt;
        s.mesh.position.z += s.vz * dt;
        const sc = Math.max(0.1, s.life * 3.5);
        s.mesh.scale.setScalar(sc);
      }
    }
  }

  private syncCarTransform() {
    this.carMesh.root.position.set(this.physics.x, 0.14, this.physics.z);
    this.carMesh.root.rotation.y = this.physics.heading;
  }

  private loop = (nowMs: number) => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.timeSec += dt;

    if (this.city) {
      this.city.updateWater(this.timeSec);
    }

    if ((this.phase === 'playing' || this.phase === 'going_home') && this.nav && this.passengers) {
      const ctrl = this.input.getState();
      if (ctrl.reset) this.respawnCar();

      const step = this.physics.step(dt, ctrl, this.nav);
      if (step.crashed) {
        this.audio.playCrash(step.crashIntensity);
        this.screenShake = Math.min(0.9, step.crashIntensity * 0.75);
      }

      if (step.isDrifting && Math.random() < 0.7) {
        this.spawnDriftSpark();
      }
      this.updateSparks(dt);

      if (this.phase === 'playing') {
        // Update passenger loop
        const pr = this.passengers.update(dt, this.timeSec, this.physics.x, this.physics.z, this.combo);
        if (pr.pickedUp) {
          this.audio.playPickup();
          this.showToast(`Passenger aboard! Race to ${pr.label}`);
        } else if (pr.delivered) {
          this.deliveries++;
          this.combo++;
          this.score += pr.payout;
          this.sessionTime += pr.bonusTime;
          this.physics.nitro = Math.min(100, this.physics.nitro + 30);
          if (this.score > this.highScore) {
            this.highScore = this.score;
            try {
              localStorage.setItem(HIGH_SCORE_KEY, String(this.highScore));
            } catch {
              // ignore
            }
          }
          this.audio.playDropoff();
          this.showToast(`Delivered! +₹${pr.payout}  +${pr.bonusTime}s`);
        } else if (pr.timedOut) {
          this.combo = 0;
          this.audio.playFail();
          this.showToast('Passenger left! Hurry next fare!');
        }

        // Session countdown -> Drive Home to start next day
        this.sessionTime -= dt;
        if (this.sessionTime <= 0) {
          this.sessionTime = 0;
          this.combo = 0;
          this.phase = 'going_home';
          this.passengers.startGoingHome();
          this.showToast(`Shift Over! Drive HOME for Day ${this.day + 1}!`);
          this.pushHud(true);
        }
      } else if (this.phase === 'going_home') {
        this.passengers.update(dt, this.timeSec, this.physics.x, this.physics.z, this.combo);
        if (this.passengers.isAtGarage(this.physics.x, this.physics.z)) {
          this.day++;
          this.sessionTime = 90;
          this.physics.nitro = 100;
          this.phase = 'playing';
          this.passengers.finishGoingHome(this.physics.x, this.physics.z);
          this.audio.playDropoff();
          this.showToast(`Day ${this.day} Started! Nitro Full!`);
          this.pushHud(true);
        }
      }

      // Update car visuals & audio
      const target = this.passengers.getTargetPoint();
      this.syncCarTransform();
      this.carMesh.updateVisuals({
        dt,
        speed: this.physics.speed,
        steerAngle: this.physics.steerAngle,
        isBraking: ctrl.brake > 0.1 && this.physics.speed > 1,
        isBoosting: step.isBoosting,
        isDrifting: step.isDrifting,
        hasPassenger: this.passengers.active !== null,
        targetX: target.x,
        targetZ: target.z,
        carX: this.physics.x,
        carZ: this.physics.z,
        carHeading: this.physics.heading,
        timeSec: this.timeSec,
      });

      this.audio.update(
        Math.abs(this.physics.speed) / 48,
        step.isDrifting,
        step.isBoosting,
        true
      );

      // Update shadow camera to follow car
      if (this.sunLight) {
        this.sunLight.position.set(this.physics.x + 140, 210, this.physics.z + 110);
        this.sunLight.target.position.set(this.physics.x, 0, this.physics.z);
        this.sunLight.target.updateMatrixWorld();
      }

      // Smooth arcade chase camera with dynamic speed FOV
      const backDist = step.isBoosting ? 18.5 : 16.5;
      const desiredX = this.physics.x - Math.sin(this.physics.heading) * backDist;
      const desiredZ = this.physics.z - Math.cos(this.physics.heading) * backDist;
      const desiredY = 8.2 + (step.isBoosting ? 0.8 : 0);

      this.camPos.lerp(new THREE.Vector3(desiredX, desiredY, desiredZ), Math.min(1, dt * 6.5));
      const lookX = this.physics.x + Math.sin(this.physics.heading) * 7.5;
      const lookZ = this.physics.z + Math.cos(this.physics.heading) * 7.5;
      this.camLook.lerp(new THREE.Vector3(lookX, 2.5, lookZ), Math.min(1, dt * 9));

      const shakeX = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake * 1.4 : 0;
      const shakeY = this.screenShake > 0 ? (Math.random() - 0.5) * this.screenShake * 0.9 : 0;
      this.screenShake = Math.max(0, this.screenShake - dt * 3.5);

      this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
      this.camera.lookAt(this.camLook);

      const targetFov = step.isBoosting ? 74 : 62 + Math.min(7, Math.abs(this.physics.speed) * 0.14);
      if (Math.abs(this.camera.fov - targetFov) > 0.1) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
        this.camera.updateProjectionMatrix();
      }

      // Minimap render (throttled to ~15fps to save mobile CPU/compositor)
      if (nowMs - this.lastMinimapMs > 66) {
        this.minimap?.render(
          this.physics.x,
          this.physics.z,
          this.physics.heading,
          target.x,
          target.z,
          this.passengers.active !== null
        );
        this.lastMinimapMs = nowMs;
      }
    } else if (this.phase === 'title' || this.phase === 'loading') {
      // Sweeping hero orbit around Mumbai skyline
      const r = 420;
      const ang = this.timeSec * 0.12;
      this.camera.position.set(Math.cos(ang) * r, 165, Math.sin(ang) * r);
      this.camera.lookAt(0, 14, 0);
    }

    this.renderer.render(this.scene, this.camera);

    if (nowMs - this.lastHudPushMs > 65) {
      this.pushHud(false);
      this.lastHudPushMs = nowMs;
    }
  };

  private pushHud(force: boolean) {
    if (!force && this.phase === 'paused') return;
    const target = this.passengers ? this.passengers.getTargetPoint() : { x: 0, z: 0 };
    const dist = Math.round(Math.hypot(target.x - this.physics.x, target.z - this.physics.z));
    const act = this.passengers?.active ?? null;

    this.onHudUpdate({
      phase: this.phase,
      speedKmh: Math.round(Math.abs(this.physics.speed) * 3.6),
      nitro: Math.round(this.physics.nitro),
      isDrifting: this.physics.isDrifting,
      isBoosting: this.physics.isBoosting,
      score: this.score,
      highScore: this.highScore,
      deliveries: this.deliveries,
      day: this.day,
      combo: this.combo,
      sessionTime: Math.ceil(this.sessionTime),
      hasPassenger: act !== null,
      passengerTimer: act ? Math.ceil(Math.max(0, act.timeRemaining)) : 0,
      passengerMaxTimer: act ? act.timeLimit : 1,
      passengerLabel: act ? act.label : 'Waiting Passenger',
      targetDistM: dist,
      currentFare: act ? act.fareBase : 0,
      lastToast: this.toastText,
      lastToastId: this.toastId,
      muted: this.audio.isMuted(),
      loadProgress: this.loadProgress,
    });
  }

  private handleResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.25 : 2));
  };

  public dispose() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.input.dispose();
    this.renderer.dispose();
  }
}
