# Rush Fare — Mumbai: Continuation Checklist

Current state: The project files (`src/`, `public/assets/mumbai_city.bin`, `public/assets/mumbai_nav.json`, `scripts/process_mumbai.py`) were scaffolded, but the previous session stopped before fixing a TypeScript import error and running build/runtime verification.

---

## 1. Fix Blocking Build Error
- [x] Update `src/world/CityNav.ts` line 1: change `import { MumbaiNavData, SpawnPoint, Vec2 } from './types';` to `import { MumbaiNavData, SpawnPoint, Vec2 } from '../core/types';`.
- [x] Run `npm run build` (`tsc --noEmit && vite build`) and confirm it exits with code `0` and produces `dist/`.

## 2. Runtime & Gameplay Verification
Start the dev server (`npm run dev`) and verify in the browser (desktop + mobile viewport) with zero console/runtime errors:
- [ ] **Asset loading**: Confirm `/assets/mumbai_nav.json` and `/assets/mumbai_city.bin` load cleanly and the loading bar transitions to the title screen.
- [ ] **Title & Game Over flows**: Verify `PLAY`, `PAUSE` (`P` / `Esc` / button), `RESUME`, `RESTART`, and `DRIVE AGAIN` buttons work.
- [ ] **Driving & Physics (`src/gameplay/VehiclePhysics.ts`)**: Verify throttle, brake/reverse, steering, drift (`Space`), nitro (`Shift`), and reset (`R` / button) feel responsive and don't get stuck in buildings or water.
- [ ] **Passenger Loop (`src/gameplay/PassengerSystem.ts`)**: Verify picking up the green passenger beacon, switching to the gold home dropoff beacon, fare payout, combo multiplier, bonus time, and timeout behavior.
- [ ] **Minimap & HUD (`src/world/Minimap.ts`, `src/ui/HUD.ts`)**: Verify player chevron heading matches 3D car orientation, target guide line updates, and mobile touch controls (`touch-left`, `touch-right`, `touch-gas`, `touch-brake`, `touch-drift`, `touch-nitro`) work on touch/narrow viewports.
- [ ] **Audio (`src/core/AudioEngine.ts`)**: Verify WebAudio unlocks on first user gesture, engine/drift/nitro/pickup/dropoff/crash sounds play, and mute toggle (`🔊`/`🔇`) works.

## 3. Incomplete / Polish Items
- [ ] **PWA Icons**: `public/manifest.json` currently has `"icons": []`. Add app icon assets in `public/` and reference them in `public/manifest.json` (and `index.html` if desired).
- [ ] **Documentation & Git**: Initialize a git repository (`git init`) and add a `README.md` if needed.
