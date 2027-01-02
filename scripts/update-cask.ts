// Point the Homebrew cask at the latest published release. release.yml runs this
// after every release; by hand it is `node scripts/update-cask.ts`.
// The checksum is the one GitHub computed for the DMG, so nothing is downloaded.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export interface Release {
  tag_name: string;
  assets: { name: string; digest?: string | null }[];
}

/** The cask with its version and checksum taken from `release`. */
export function updateCask(cask: string, release: Release): string {
  const version = /^v(\d+\.\d+\.\d+)$/.exec(release.tag_name)?.[1];
  if (!version) throw new Error(`Unexpected release tag: ${release.tag_name}`);

  const dmg = `Pebble.Agents_${version}_universal.dmg`;
  const asset = release.assets.find((a) => a.name === dmg);
  if (!asset) throw new Error(`${release.tag_name} has no ${dmg}. Is its build still running?`);
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset.digest ?? "")?.[1];
  if (!sha256) throw new Error(`GitHub lists no SHA-256 for ${dmg}.`);

  const versionLine = /^ {2}version ".*"$/m;
  const shaLine = /^ {2}sha256 ".*"$/m;
  if (!versionLine.test(cask) || !shaLine.test(cask)) throw new Error("The cask has no version or sha256 line.");
  return cask.replace(versionLine, `  version "${version}"`).replace(shaLine, `  sha256 "${sha256}"`);
}

async function main() {
  const file = new URL("../Casks/pebble-agents.rb", import.meta.url);
  // CI machines share the small anonymous rate limit, so sign in there.
  const token = process.env.GITHUB_TOKEN;
  const res = await fetch("https://api.github.com/repos/pebble-agents/pebble-agents/releases/latest", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for the latest release.`);
  const release = (await res.json()) as Release;
  const before = await readFile(file, "utf8");
  const after = updateCask(before, release);
  if (after !== before) await writeFile(file, after);
  process.stdout.write(`Cask ${after === before ? "already at" : "updated to"} ${release.tag_name}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
