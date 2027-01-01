import { describe, expect, it } from "vitest";
import { marketplaceCatalog } from "@/lib/packs/seed";
import { CREWS } from "@/site/crews";

describe("the teams on the website", () => {
  const catalog = new Map(marketplaceCatalog().map(({ gap }) => [gap.slug, gap]));
  it.each(CREWS)("$name is a team you can really get", ({ slug, name, team }) => {
    const pack = catalog.get(slug);
    expect(pack?.name).toBe(name);
    expect(team.map(([who]) => who)).toEqual(pack?.agents.map((a) => a.name));
  });
});
