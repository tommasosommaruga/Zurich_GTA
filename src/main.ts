import "./style.css";
import { Game } from "./engine/Game";

const root = document.querySelector("#app");
if (!(root instanceof HTMLElement)) throw new Error("Missing #app");

const game = new Game(root);
void game.start().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const note = document.createElement("p");
  note.textContent = message;
  note.style.cssText = "position:fixed;left:16px;bottom:16px;color:#fff;background:#802020;padding:12px;";
  document.body.appendChild(note);
});
