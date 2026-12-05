import { existsSync, mkdirSync, copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const localCargo = join(homedir(), ".cargo", "bin", "cargo");
const cargo = process.env.CARGO ?? (existsSync(localCargo) ? localCargo : "cargo");
const result = spawnSync(
  cargo,
  [
    "build",
    "--manifest-path",
    "engine/Cargo.toml",
    "--target",
    "wasm32-unknown-unknown",
    "--release",
  ],
  { cwd: root, stdio: "inherit" },
);

if (result.error) {
  throw result.error;
}
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const wasmPath = join(
  root,
  "engine",
  "target",
  "wasm32-unknown-unknown",
  "release",
  "graphing_calculator_engine.wasm",
);
const publicDir = join(root, "public");
mkdirSync(publicDir, { recursive: true });
copyFileSync(wasmPath, join(publicDir, "engine.wasm"));
console.log("Built public/engine.wasm");
