import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import tauri from "../../src-tauri/tauri.conf.json";
import { updateCask } from "../../scripts/update-cask.ts";

const cask = readFileSync("Casks/pebble-agents.rb", "utf8");
const sha = "ab".repeat(32);
const release = (version: string, digest: string | null = `sha256:${sha}`) => ({
  tag_name: `v${version}`,
  assets: [
    { name: "latest.json", digest: `sha256:${"0".repeat(64)}` },
    { name: `Pebble.Agents_${version}_universal.dmg`, digest },
  ],
});

describe("Homebrew cask", () => {
  it("takes the version and the DMG's checksum from a release, and changes nothing else", () => {
    const changed = updateCask(cask, release("9.8.7"))
      .split("\n")
      .filter((line, i) => line !== cask.split("\n")[i]);
    expect(changed).toEqual(['  version "9.8.7"', `  sha256 "${sha}"`]);
  });

  it("refuses a release it cannot take a checksum from", () => {
    expect(() => updateCask(cask, { tag_name: "v9.8.7", assets: [] })).toThrow("has no Pebble.Agents_9.8.7");
    expect(() => updateCask(cask, release("9.8.7", null))).toThrow("no SHA-256");
    expect(() => updateCask(cask, release("9.8.7-beta"))).toThrow("Unexpected release tag");
    expect(() => updateCask("", release("9.8.7"))).toThrow("no version or sha256 line");
  });

  it("installs and quits the app that the build produces", () => {
    expect(cask).toContain(`app "${tauri.productName}.app"`);
    expect(cask).toContain(`uninstall quit: "${tauri.identifier}"`);
  });
});
