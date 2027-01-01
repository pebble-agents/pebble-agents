/** Brings the homepage to life. Every word of it reads fine without this file. */
import { castCrew } from "./crew";
import { openOffice } from "./office";
import { tellStory } from "./story";

/** Wait until somebody is about to see it. */
function soon(selector: string, begin: (el: HTMLElement) => void) {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return;
  const watcher = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      watcher.disconnect();
      begin(el);
    },
    { rootMargin: "500px" },
  );
  watcher.observe(el);
}

const world = document.querySelector<HTMLElement>(".world");
if (world)
  tellStory(world).catch((e) => {
    // No WebGL: the page lays itself out as it does without scripts, over a still picture.
    document.documentElement.classList.remove("live");
    world.hidden = false;
    console.warn("The live world could not start.", e);
  });
soon("#teams", castCrew);
soon(".office", openOffice);
