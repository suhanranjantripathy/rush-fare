import './styles/main.css';
import { Game } from './core/Game';
import { HUD } from './ui/HUD';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

let hud: HUD | null = null;

const game = new Game(
  canvas,
  (snapshot) => hud?.update(snapshot),
  (minimap) => hud?.attachMinimap(minimap)
);

hud = new HUD(uiRoot, game);
