export type SpawnKind = "car" | "bus" | "boat" | "plane";

/** `spawn car` or just `car`. Anything else is not a spawn command. */
export function parseSpawn(line: string): SpawnKind | null {
  const words = line.trim().toLowerCase().split(/\s+/).filter((word) => word.length > 0);
  const name = words[0] === "spawn" ? words[1] : words[0];
  if (name === "car" || name === "bus" || name === "boat" || name === "plane") return name;
  return null;
}

export class CheatConsole {
  private readonly input: HTMLInputElement;
  private readonly note: HTMLElement;

  constructor(parent: HTMLElement, run: (line: string) => string) {
    const form = document.createElement("form");
    form.id = "cheat";
    form.innerHTML = `<p id="cheat-note"></p><input id="cheat-line" autocomplete="off" spellcheck="false" placeholder="/ spawn car, bus, boat, plane" />`;
    parent.appendChild(form);
    const input = form.querySelector("#cheat-line");
    const note = form.querySelector("#cheat-note");
    if (!(input instanceof HTMLInputElement) || !(note instanceof HTMLElement)) {
      throw new Error("Cheat console missing");
    }
    this.input = input;
    this.note = note;
    window.addEventListener("keydown", (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.code !== "Backquote" && event.code !== "Slash") return;
      event.preventDefault();
      document.exitPointerLock();
      this.input.focus();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.note.textContent = run(this.input.value);
      this.input.value = "";
      this.input.blur();
    });
    this.input.addEventListener("keydown", (event) => {
      if (event.code === "Escape") {
        event.preventDefault();
        this.input.blur();
      }
    });
  }
}
