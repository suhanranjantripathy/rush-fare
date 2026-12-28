# Rush Fare — Mumbai

A fast-paced 3D arcade taxi & passenger racing game built with **Three.js**, **TypeScript**, and **Vite**. Pick up passengers across a procedurally generated city of skyscrapers, malls, neighborhoods, parks, and river bridges, and race them to their destination before the clock runs out.

**Live Demo:** https://rush-fare-mumbai.vercel.app

## Features

- **Procedural 3D City & Districts**: 7×7 avenue grid (`1600m × 1600m`) featuring downtown skyscrapers, commercial malls, residential neighborhoods, green parks, a river channel with 7 bridges, and roadside streetlights & trees.
- **Instanced 3D Architecture**: Uses 15 CC0 `.glb` building models (Quaternius) loaded via `GLTFLoader` and rendered with `THREE.InstancedMesh` for high frame rates.
- **Procedural PBR Textures**: Custom canvas-generated albedo, roughness, metalness, bump, and animated water normal maps for asphalt lanes, sidewalks, parks, and river water.
- **Arcade Driving Physics**: Responsive steering, handbrake drifting (with spark particles and nitro recharge), nitro boost with dynamic camera FOV, and smooth building/boundary collision resolution.
- **Passenger & Combo Loop**: Glowing pickup beacons, timed drop-off destinations, combo multipliers, and bonus session time.
- **Procedural WebAudio**: Synthesized engine, tire screech, nitro whoosh, pickup/drop-off chimes, and crash effects with mute toggle.
- **Desktop & Mobile Ready**: Keyboard controls, responsive HUD, real-time 2D minimap, and multi-touch on-screen controls.

## Controls

| Action | Keyboard | Mobile |
| --- | --- | --- |
| Drive / Reverse | `W` / `S` or `↑` / `↓` | `GAS` / `BRAKE` |
| Steer | `A` / `D` or `←` / `→` | `◀` / `▶` |
| Drift (+Nitro) | `Space` | `DRIFT` |
| Nitro Boost | `Shift` | `NITRO` |
| Reset Car | `R` | `↺` button |
| Pause | `P` or `Esc` | `⏸` button |

## Getting Started

```bash
npm install
npm run dev
```

### Production Build

```bash
npm run build
npm run preview
```

## Project Structure

- `src/core/` — Game loop, input manager, WebAudio synthesizer, and shared types
- `src/gameplay/` — Arcade vehicle physics, car mesh, and passenger pickup/drop-off system
- `src/world/` — Procedural city layout, instanced GLB loader & PBR materials, navigation grid, and minimap
- `src/ui/` — HUD, overlays, and touch controls
- `public/models/buildings/` — CC0 `.glb` building, skyscraper, mall, and house models

## Credits

- 3D Building Models: [Quaternius](https://quaternius.com/) (CC0 1.0 Universal)
