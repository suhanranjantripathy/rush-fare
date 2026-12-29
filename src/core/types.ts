export interface Vec2 {
  x: number;
  z: number;
}

export interface SpawnPoint {
  x: number;
  z: number;
  heading: number;
}

export interface MumbaiNavData {
  gridSize: number;
  worldMinX: number;
  worldMaxX: number;
  worldMinZ: number;
  worldMaxZ: number;
  groundY: number;
  playerSpawn: SpawnPoint;
  pickupPoints: Vec2[];
  homePoints: Vec2[];
  cells: string; // base64 uint8
}

export type GamePhase = 'loading' | 'title' | 'playing' | 'going_home' | 'paused' | 'gameover';

export interface ActivePassenger {
  pickup: Vec2;
  home: Vec2;
  fareBase: number;
  timeLimit: number;
  timeRemaining: number;
  label: string;
}

export interface HudSnapshot {
  phase: GamePhase;
  speedKmh: number;
  nitro: number; // 0..100
  isDrifting: boolean;
  isBoosting: boolean;
  score: number;
  highScore: number;
  deliveries: number;
  day: number;
  combo: number;
  sessionTime: number;
  hasPassenger: boolean;
  passengerTimer: number;
  passengerMaxTimer: number;
  passengerLabel: string;
  targetDistM: number;
  currentFare: number;
  lastToast: string;
  lastToastId: number;
  muted: boolean;
  loadProgress: number;
}

export interface ControlState {
  throttle: number; // 0..1
  brake: number;    // 0..1
  steer: number;    // -1 (left) .. +1 (right)
  drift: boolean;
  nitro: boolean;
  reset: boolean;
}
