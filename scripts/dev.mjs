#!/usr/bin/env node
/**
 * Кроссплатформенный запуск dev-сервера с записью лога
 * (аналог `next dev -p 3000 2>&1 | tee dev.log`, который не работает на Windows).
 * Используется через: npm run dev
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const logPath = path.join(__dirname, "..", "dev.log");
const log = fs.createWriteStream(logPath, { flags: "a" });

const child = spawn("npx", ["next", "dev", "-p", "3000"], {
  // на Windows npx — это .cmd, без shell он не запустится
  shell: process.platform === "win32",
  stdio: ["inherit", "pipe", "pipe"],
  env: process.env,
});

function pipe(stream) {
  stream.on("data", (chunk) => {
    process.stdout.write(chunk); // в консоль
    log.write(chunk);            // и в dev.log
  });
}
pipe(child.stdout);
pipe(child.stderr);

child.on("exit", (code) => {
  log.end();
  process.exit(code ?? 0);
});

// Ctrl+C корректно останавливает и дочерний процесс
["SIGINT", "SIGTERM"].forEach((sig) => {
  process.on(sig, () => {
    try { child.kill(sig); } catch {}
    process.exit(0);
  });
});
