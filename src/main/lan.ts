import os from "node:os";

/** Adapters made by other software. A phone can't reach the computer there. */
const VIRTUAL = /virtual|vethernet|vmware|vbox|docker|wsl|hyper-v|vpn|tailscale|zerotier|hamachi/i;
const WIFI = /wi-?fi|wlan|wireless/i;

/** This computer's network addresses, the likeliest to be the WiFi first. */
export function getLanAddresses(): string[] {
  const found: Array<{ address: string; rank: number }> = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const { family, internal, address } of addresses ?? []) {
      // 169.254.x.x means the adapter isn't connected to a network.
      if (family !== "IPv4" || internal || address.startsWith("169.254.")) continue;
      found.push({ address, rank: VIRTUAL.test(name) ? 2 : WIFI.test(name) ? 0 : 1 });
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map((f) => f.address);
}
