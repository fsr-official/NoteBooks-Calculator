import { existsSync, mkdirSync, copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const localCargo = join(homedir(), ".cargo", "bin", "cargo");
const cargo = process.env.CARGO ?? (existsSync(localCargo) ? localCargo : "cargo");
const targetDir = resolve(root, process.env.CARGO_TARGET_DIR ?? "engine/target");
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
  targetDir,
  "wasm32-unknown-unknown",
  "release",
  "graphing_calculator_engine.wasm",
);
const sourceDir = join(root, "src");
mkdirSync(sourceDir, { recursive: true });
copyFileSync(wasmPath, join(sourceDir, "engine.wasm"));
console.log("Built src/engine.wasm");
