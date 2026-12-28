// Standalone Rex pane: no Pi instance, model, credentials, or goal files.
import { createConnection } from "node:net";
import { createInterface, emitKeypressEvents } from "node:readline";

const { stdin, stdout } = process;
const socket = createConnection(process.argv[2]);
let lines = ["Goals", "", "Loading goal status…"];
let top = 0;
let closed = false;

function draw() {
  const rows = stdout.rows || 24;
  const overflow = rows > 1 && lines.length > rows;
  const page = overflow ? rows - 1 : rows;
  top = Math.max(0, Math.min(top, lines.length - page));
  const shown = lines.slice(top, top + page);
  if (overflow) {
    shown.push(
      `${top + 1}–${top + page}/${lines.length} ↑↓`.slice(
        0,
        stdout.columns || 80,
      ),
    );
  }
  stdout.write(`\x1b[H\x1b[2J${shown.join("\r\n")}`);
}

stdout.write("\x1b[?1049h\x1b[?25l");
const reportWidth = () => socket.write(`${stdout.columns || 80}\n`);
const resized = () => {
  reportWidth();
  draw();
};
const disconnect = () => socket.destroy();
socket.once("connect", reportWidth);
stdout.on("resize", resized);
const frames = createInterface({ input: socket, terminal: false });
frames.on("error", disconnect);
frames.on("line", (line) => {
  try {
    lines = JSON.parse(line);
    draw();
  } catch {
    disconnect();
  }
});
socket.on("error", disconnect);
socket.once("close", () => {
  if (closed) return;
  closed = true;
  stdout.off("resize", resized);
  stdin.setRawMode?.(false);
  stdin.pause();
  stdout.write("\x1b[?25h\x1b[?1049l");
});

if (stdin.isTTY) {
  emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  stdin.on("keypress", (_, key) => {
    const page = Math.max(1, (stdout.rows || 24) - 2);
    switch (key?.name) {
      case "up":
        top--;
        break;
      case "down":
        top++;
        break;
      case "pageup":
        top -= page;
        break;
      case "pagedown":
        top += page;
        break;
      case "home":
        top = 0;
        break;
      case "end":
        top = lines.length;
        break;
      case "escape":
        socket.destroy();
        return;
      case "c":
        if (key.ctrl) socket.destroy();
        return;
      default:
        return;
    }
    draw();
  });
  stdin.resume();
}
draw();
