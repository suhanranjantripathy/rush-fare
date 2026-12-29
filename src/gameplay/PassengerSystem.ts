import * as THREE from 'three';
import { ActivePassenger, Vec2 } from '../core/types';
import { CityNav } from '../world/CityNav';

const DEST_LABELS = [
  'Bandra West Home',
  'Kurla Residency',
  'Andheri Heights',
  'Dadar Sea View',
  'Powai Lake Villa',
  'Mahim Cottage',
  'Santacruz Terrace',
  'Worli Towers',
  'Chembur Garden',
  'Vakola Flats',
  'Sion Crossing',
  'Matunga House',
];

export interface PassengerUpdateResult {
  pickedUp: boolean;
  delivered: boolean;
  timedOut: boolean;
  payout: number;
  bonusTime: number;
  label: string;
}

export class PassengerSystem {
  public readonly group = new THREE.Group();
  public active: ActivePassenger | null = null;
  public currentPickup: Vec2;
  public goingHome = false;
  public readonly garagePoint: Vec2;
  private readonly nav: CityNav;
  private readonly pickupRadius = 11.0;
  private readonly dropoffRadius = 12.5;

  private readonly ringMesh: THREE.Mesh;
  private readonly beamMesh: THREE.Mesh;
  private readonly figureGroup = new THREE.Group();
  private readonly homePin = new THREE.Group();

  constructor(nav: CityNav) {
    this.nav = nav;
    this.garagePoint = { x: nav.playerSpawn.x, z: nav.playerSpawn.z };
    this.currentPickup = this.pickRandomPoint(nav.pickupPoints, { x: nav.playerSpawn.x, z: nav.playerSpawn.z }, 80, 360);

    // Pulsing ground zone ring
    const ringGeom = new THREE.RingGeometry(5.5, 7.2, 32);
    ringGeom.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#22c55e',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    this.ringMesh = new THREE.Mesh(ringGeom, ringMat);
    this.ringMesh.position.y = 0.25;
    this.group.add(this.ringMesh);

    // Tall translucent skyward beacon beam
    const beamGeom = new THREE.CylinderGeometry(1.1, 4.2, 75, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: '#22c55e',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.beamMesh = new THREE.Mesh(beamGeom, beamMat);
    this.beamMesh.position.y = 37.5;
    this.group.add(this.beamMesh);

    // Simple waving passenger silhouette
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.55, 1.5, 8),
      new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#c2410c', emissiveIntensity: 0.4 })
    );
    body.position.y = 1.0;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.4, 10, 10),
      new THREE.MeshStandardMaterial({ color: '#fde68a' })
    );
    head.position.y = 2.1;
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.9, 0.22),
      new THREE.MeshStandardMaterial({ color: '#f97316' })
    );
    arm.position.set(0.65, 1.85, 0);
    arm.rotation.z = -0.6;
    this.figureGroup.add(body, head, arm);
    this.group.add(this.figureGroup);

    // Floating home marker (shown during delivery)
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(2.6, 2.2, 4),
      new THREE.MeshStandardMaterial({ color: '#ffbe0b', emissive: '#f59e0b', emissiveIntensity: 1.2 })
    );
    roof.position.y = 5.2;
    roof.rotation.y = Math.PI / 4;
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 2.4, 3.2),
      new THREE.MeshStandardMaterial({ color: '#fff8eb', emissive: '#fde68a', emissiveIntensity: 0.45 })
    );
    base.position.y = 2.9;
    this.homePin.add(roof, base);
    this.homePin.visible = false;
    this.group.add(this.homePin);

    this.syncBeaconVisuals();
  }

  public reset(playerX: number, playerZ: number) {
    this.active = null;
    this.goingHome = false;
    this.currentPickup = this.pickRandomPoint(this.nav.pickupPoints, { x: playerX, z: playerZ }, 80, 360);
    this.syncBeaconVisuals();
  }

  public startGoingHome() {
    this.active = null;
    this.goingHome = true;
    this.syncBeaconVisuals();
  }

  public finishGoingHome(playerX: number, playerZ: number) {
    this.goingHome = false;
    this.active = null;
    this.currentPickup = this.pickRandomPoint(this.nav.pickupPoints, { x: playerX, z: playerZ }, 80, 360);
    this.syncBeaconVisuals();
  }

  public isAtGarage(playerX: number, playerZ: number): boolean {
    return Math.hypot(playerX - this.garagePoint.x, playerZ - this.garagePoint.z) <= this.dropoffRadius + 2;
  }

  public getTargetPoint(): Vec2 {
    if (this.goingHome) return this.garagePoint;
    return this.active ? this.active.home : this.currentPickup;
  }

  public update(
    dt: number,
    timeSec: number,
    playerX: number,
    playerZ: number,
    combo: number
  ): PassengerUpdateResult {
    const res: PassengerUpdateResult = {
      pickedUp: false,
      delivered: false,
      timedOut: false,
      payout: 0,
      bonusTime: 0,
      label: '',
    };

    const target = this.getTargetPoint();
    const dist = Math.hypot(playerX - target.x, playerZ - target.z);

    // Animate beacon
    const pulse = 1 + Math.sin(timeSec * 5) * 0.14;
    this.ringMesh.scale.set(pulse, pulse, 1);
    this.figureGroup.position.y = Math.abs(Math.sin(timeSec * 6)) * 0.45;
    this.homePin.rotation.y = timeSec * 1.4;
    this.homePin.position.y = Math.sin(timeSec * 3.5) * 0.55;

    if (this.goingHome) {
      return res;
    }

    if (!this.active) {
      if (dist <= this.pickupRadius) {
        const home = this.pickRandomPoint(this.nav.homePoints, this.currentPickup, 180, 680);
        const routeDist = Math.hypot(home.x - this.currentPickup.x, home.z - this.currentPickup.z);
        const timeLimit = Math.max(25, Math.min(80, Math.round(routeDist / 12.5 + 16)));
        const fareBase = Math.round(150 + routeDist * 2.2);
        const label = DEST_LABELS[Math.floor(Math.random() * DEST_LABELS.length)];

        this.active = {
          pickup: { ...this.currentPickup },
          home,
          fareBase,
          timeLimit,
          timeRemaining: timeLimit,
          label,
        };
        res.pickedUp = true;
        res.label = label;
        this.syncBeaconVisuals();
      }
    } else {
      this.active.timeRemaining -= dt;
      if (dist <= this.dropoffRadius) {
        const timeBonus = Math.round(Math.max(0, this.active.timeRemaining) * 18);
        const mult = 1 + combo * 0.25;
        res.delivered = true;
        res.payout = Math.round((this.active.fareBase + timeBonus) * mult);
        res.bonusTime = 12;
        res.label = this.active.label;
        this.active = null;
        this.currentPickup = this.pickRandomPoint(this.nav.pickupPoints, { x: playerX, z: playerZ }, 90, 420);
        this.syncBeaconVisuals();
      } else if (this.active.timeRemaining <= 0) {
        res.timedOut = true;
        res.label = this.active.label;
        this.active = null;
        this.currentPickup = this.pickRandomPoint(this.nav.pickupPoints, { x: playerX, z: playerZ }, 90, 420);
        this.syncBeaconVisuals();
      }
    }

    return res;
  }

  private syncBeaconVisuals() {
    const isDropoff = this.active !== null || this.goingHome;
    const target = this.getTargetPoint();
    const color = this.goingHome ? '#38bdf8' : this.active !== null ? '#ffbe0b' : '#22c55e';

    this.ringMesh.position.set(target.x, 0.28, target.z);
    (this.ringMesh.material as THREE.MeshBasicMaterial).color.set(color);

    this.beamMesh.position.set(target.x, 37.5, target.z);
    (this.beamMesh.material as THREE.MeshBasicMaterial).color.set(color);

    this.figureGroup.visible = !isDropoff;
    this.figureGroup.position.set(target.x, 0, target.z);

    this.homePin.visible = isDropoff;
    this.homePin.position.set(target.x, 0, target.z);
  }

  private pickRandomPoint(pool: Vec2[], from: Vec2, minDist: number, maxDist = 9999): Vec2 {
    const filtered = pool.filter((p) => {
      const d = Math.hypot(p.x - from.x, p.z - from.z);
      return d >= minDist && d <= maxDist;
    });
    const list = filtered.length > 0 ? filtered : pool;
    return list[Math.floor(Math.random() * list.length)];
  }
}
