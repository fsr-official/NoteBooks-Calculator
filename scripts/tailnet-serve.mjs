import { spawnSync } from "node:child_process";

function isTailscaleIPv4(address) {
  const octets = address.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }
  return octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127;
}

function getTailscaleIPv4() {
  const result = spawnSync("tailscale", ["ip", "-4"], { encoding: "utf8" });
  if (result.error) {
    console.error("Could not run the Tailscale CLI. Install and start Tailscale first.");
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(result.stderr.trim() || "Tailscale could not provide this device's IPv4 address.");
    process.exit(result.status ?? 1);
  }

  const address = result.stdout.trim();
  if (!isTailscaleIPv4(address)) {
    console.error("Tailscale returned an invalid shared-overlay IPv4 address.");
    process.exit(1);
  }
  return address;
}

const [mode = "dev", ...forwardedArgs] = process.argv.slice(2);
if (mode !== "dev" && mode !== "preview") {
  console.error("Usage: node scripts/tailnet-serve.mjs [dev|preview] [Vite options]");
  process.exit(1);
}

const viteArgs = forwardedArgs[0] === "--" ? forwardedArgs.slice(1) : forwardedArgs;
const host = getTailscaleIPv4();
const args = mode === "preview" ? ["preview", ...viteArgs] : viteArgs;

console.log(`Serving ${mode === "preview" ? "the production preview" : "the development app"} only on Tailscale IPv4 ${host}.`);
const result = spawnSync("vite", [...args, "--host", host], { stdio: "inherit" });

if (result.error) throw result.error;
process.exit(result.status ?? 1);
