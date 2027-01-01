/** "What's on your plate?": pick a job and meet the team for it. */
import { perform, type Act } from "@/components/world/buddies";
import { CREWS } from "./crews";

/** Living characters in any canvas that names one. */
export function bringToLife(root: ParentNode) {
  for (const canvas of root.querySelectorAll<HTMLCanvasElement>("canvas[data-agent]")) {
    const { poke } = perform(canvas, canvas.dataset.agent!, "body", () => ({ mood: "idle" }));
    canvas.addEventListener("click", poke);
  }
}

export function castCrew(section: HTMLElement) {
  const jobs = [...section.querySelectorAll<HTMLAnchorElement>("[data-crew]")];
  const line = section.querySelector<HTMLElement>(".lineup")!;
  const ask = section.querySelector<HTMLElement>(".crew-ask")!;
  const name = section.querySelector<HTMLElement>(".crew-name")!;
  const more = section.querySelector<HTMLAnchorElement>(".crew-more")!;
  let stops: (() => void)[] = [];

  function choose(slug: string) {
    const crew = CREWS.find((c) => c.slug === slug);
    if (!crew) return;
    for (const stop of stops) stop();
    for (const job of jobs) {
      if (job.dataset.crew === slug) job.setAttribute("aria-current", "true");
      else job.removeAttribute("aria-current");
    }
    const since = performance.now();
    ask.textContent = crew.ask;
    name.textContent = crew.name;
    more.href = `/packs/${slug}/`;
    more.textContent = `Meet ${crew.name}`;
    line.style.setProperty("--n", String(crew.team.length));
    line.replaceChildren(
      ...crew.team.map(([who, does], i) => {
        const item = document.createElement("li");
        const canvas = document.createElement("canvas");
        const label = document.createElement("b");
        const role = document.createElement("span");
        canvas.setAttribute("aria-hidden", "true");
        label.textContent = who;
        role.textContent = does;
        item.append(canvas, label, role);
        item.style.setProperty("--i", String(i));
        return item;
      }),
    );
    // They say hello, the lead thinks it over, everybody gets to work, and it is done.
    stops = [...line.querySelectorAll("canvas")].map((canvas, i) => {
      const act = (): Act => {
        const t = (performance.now() - since) / 1000;
        if (t < 2) return { mood: "greet" };
        if (t < 4.5) return { mood: i ? "idle" : "think" };
        if (t < 9 + i) return { mood: i ? "work" : "talk" };
        if (t < 15) return { mood: i ? "work" : "idle" };
        if (t < 18) return { mood: "done" };
        return { mood: "idle" };
      };
      const { stop, poke } = perform(canvas, crew.team[i][0], "body", act);
      canvas.addEventListener("click", poke);
      return stop;
    });
  }

  for (const job of jobs)
    job.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      choose(job.dataset.crew!);
    });
  choose(jobs[0].dataset.crew!);
}
