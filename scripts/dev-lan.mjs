import { spawnSync } from "node:child_process";
import { networkInterfaces } from "node:os";

function isPrivateIPv4(address) {
  const octets = address.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return false;
  }
  const [first, second] = octets;
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

const requestedHost = process.env.LAN_HOST;
if (requestedHost && !isPrivateIPv4(requestedHost)) {
  console.error("LAN_HOST must be an RFC1918 private IPv4 address.");
  process.exit(1);
}

const lanHost =
  requestedHost ??
  Object.values(networkInterfaces())
    .flatMap((interfaces) => interfaces ?? [])
    .find(
      (network) =>
        (network.family === "IPv4" || network.family === 4) &&
        !network.internal &&
        isPrivateIPv4(network.address),
    )?.address;

if (!lanHost) {
  console.error("No private IPv4 interface found. Set LAN_HOST to an RFC1918 private address.");
  process.exit(1);
}

console.log(`Binding the calculator only to ${lanHost}.`);
const result = spawnSync("vite", ["--host", lanHost, ...process.argv.slice(2)], {
  stdio: "inherit",
});

if (result.error) throw result.error;
process.exit(result.status ?? 1);
