/** The homepage's world: one day, told by scrolling. */
import { Planet, between, type Place, type Stage } from "./planet";

/** The pebble is turned this much between one part of the day and the next. */
const STEP = 0.2;

const PEOPLE: Place[] = [
  { name: "Clover", turn: 0, off: 0.02, action: "wave" },
  { name: "Arch", turn: 0, off: -0.3, action: "think" },
  { name: "Vega", turn: 0, off: 0.31, action: "laptop" },
  { name: "Spark", turn: 0, off: -0.56, action: "walk", roam: 0.07 },
  { name: "Coach", turn: 0, off: 0.58, action: "drink" },
  { name: "Muse", turn: STEP, off: 0.02, action: "listen" },
  { name: "Sleuth", turn: STEP * 2, off: -0.27, action: "laptop" },
  { name: "Quill", turn: STEP * 2, off: 0.3, action: "talk" },
  { name: "Ink", turn: STEP * 3, off: 0.03, action: "raise" },
  { name: "Beacon", turn: STEP * 4, off: 0.07, action: "walk", roam: 0.12 },
];

const WIDE: Stage[] = [
  {
    x: 0.5,
    y: 1.35,
    r: 0.56,
    turn: 0,
    gaze: 0.92,
    side: 0.06,
    night: 0,
    sky: ["#8fa8ff", "#cfdaff"],
    moon: [52, 1.36],
  },
  {
    x: 0.75,
    y: 1.04,
    r: 0.52,
    turn: STEP,
    gaze: 0.64,
    side: -0.34,
    night: 0,
    sky: ["#79b0ff", "#d3e8ff"],
    moon: [62, 1.3],
  },
  {
    x: 0.75,
    y: 1.04,
    r: 0.52,
    turn: STEP * 2,
    gaze: 0.64,
    side: -0.34,
    night: 0,
    sky: ["#5c9fff", "#c3e2ff"],
    moon: [78, 1.28],
  },
  {
    x: 0.75,
    y: 1.28,
    r: 0.68,
    turn: STEP * 3,
    gaze: 0.86,
    side: -0.3,
    night: 0.1,
    sky: ["#ff8a5c", "#ffcb9a"],
    moon: [40, 1.2],
  },
  {
    x: 0.75,
    y: 1.04,
    r: 0.52,
    turn: STEP * 4,
    gaze: 0.64,
    side: -0.34,
    night: 1,
    sky: ["#0e0f24", "#2d2f63"],
    moon: [43, 1.36],
  },
  { x: 0.5, y: 1.35, r: 0.58, turn: 1, gaze: 0.92, side: 0.06, night: 0, sky: ["#a7bbff", "#ffdcc6"], moon: [47, 1.3] },
];
const LAST: Stage = {
  x: 0.5,
  y: 1.24,
  r: 0.56,
  turn: 1,
  gaze: 1.1,
  side: 0.06,
  night: 0.92,
  sky: ["#0e0f24", "#383a78"],
  moon: [47, 1.32],
};

/** On an upright screen the words are on top and the ground starts three quarters of the way down. */
const narrow = (s: Stage): Stage => {
  const near = s.r > 0.64;
  const r = near ? 0.68 : 0.6;
  return {
    ...s,
    x: 0.5,
    side: 0.06,
    gaze: Math.max(s.gaze, near ? 1.06 : 0.95),
    y: 0.75 + r * Math.min(1, (innerWidth / innerHeight) * 1.15),
    r,
    moon: [34, 1.36],
  };
};

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const smooth = (t: number) => t * t * (3 - 2 * t);

export async function tellStory(box: HTMLElement) {
  const canvas = box.querySelector("canvas")!;
  const planet = new Planet(canvas);
  const chapters = [...document.querySelectorAll<HTMLElement>("[data-stage]")];
  const last = document.querySelector<HTMLElement>("[data-last]")!;
  const words = chapters.map((c) => c.querySelector<HTMLElement>(".words"));
  const bubbles = [...box.querySelectorAll<HTMLElement>("[data-over]")];
  const hello = box.querySelector<HTMLElement>(".hello")!;
  const upright = matchMedia("(max-width: 799px), (max-aspect-ratio: 1/1)");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let at = 0;
  let before = performance.now();
  let greeted: string | undefined;
  let painted = "";

  const inView = () => {
    const end = chapters[chapters.length - 1].getBoundingClientRect().bottom;
    return end > 0 || last.getBoundingClientRect().top < innerHeight;
  };

  function frame(now: number) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const seen = inView();
    box.hidden = !seen;
    if (!seen) return;
    const dt = still.matches ? 0 : Math.min(0.1, (now - before) / 1000);
    before = now;
    planet.resize();
    const phone = upright.matches;
    const high = innerHeight;
    // How far each part of the day has come in.
    const come = chapters.map((c, i) => (i ? clamp((high - c.getBoundingClientRect().top) / high) : 1));
    const closing = last.getBoundingClientRect().top < high;

    let stage: Stage;
    if (closing) {
      const end = phone ? narrow(LAST) : LAST;
      const rise = clamp((high - last.getBoundingClientRect().top) / high);
      stage = { ...end, y: end.y + (1 - smooth(rise)) * 0.35 };
      at = chapters.length - 1;
    } else {
      const to = come.slice(1).reduce((sum, c) => sum + c, 0);
      at = dt ? at + (to - at) * (1 - Math.exp(-dt * 7)) : Math.round(to);
      const i = Math.min(chapters.length - 2, Math.floor(at));
      const [a, b] = phone ? [narrow(WIDE[i]), narrow(WIDE[i + 1])] : [WIDE[i], WIDE[i + 1]];
      stage = between(a, b, smooth(at - i));
    }
    words.forEach((w, i) => {
      if (!w || !i) return;
      const o = clamp((come[i] - 0.8) / 0.2) * (1 - clamp((come[i + 1] ?? 0) / 0.25));
      w.style.opacity = o.toFixed(3);
      w.style.transform = dt ? `translateY(${((1 - clamp((come[i] - 0.7) / 0.3)) * 40).toFixed(1)}px)` : "";
    });
    planet.draw(stage, dt, now / 1000);

    const sky = `linear-gradient(${stage.sky[0]}, ${stage.sky[1]})`;
    if (sky !== painted) box.style.background = painted = sky;

    let taken: DOMRect | undefined;
    for (const bubble of bubbles) {
      const near = closing ? 0 : 1 - clamp((Math.abs(at - Number(bubble.dataset.at)) - 0.12) / 0.2);
      bubble.style.visibility = near ? "visible" : "hidden";
      bubble.style.opacity = near.toFixed(2);
      if (!near) continue;
      place(bubble, bubble.dataset.over!);
      // Two at once on a narrow screen: the later one moves up a line.
      bubble.style.translate = "";
      const box = bubble.getBoundingClientRect();
      if (taken && box.left < taken.right + 8) bubble.style.translate = `0 ${taken.top - box.bottom - 10}px`;
      taken ??= box;
    }
    hello.hidden = !greeted;
    if (greeted) place(hello, greeted);
  }

  function place(el: HTMLElement, name: string) {
    const p = planet.above(name);
    if (!p) return;
    const half = el.offsetWidth / 2;
    const x = Math.max(half + 12, Math.min(innerWidth - half - 12, p.x));
    el.style.transform = `translate(${(x - half).toFixed(1)}px, ${(p.y - el.offsetHeight - 12).toFixed(1)}px)`;
    el.style.setProperty("--tail", `${(p.x - x + half).toFixed(0)}px`);
  }

  // The first picture is the bare world; people arrive one at a time so the page never locks up.
  planet.furnish(STEP);
  requestAnimationFrame(frame);
  box.classList.add("ready");
  for (const person of PEOPLE) {
    await new Promise((r) => setTimeout(r, 16));
    planet.add(person);
  }

  const free = (e: Event) => !box.hidden && !(e.target as Element).closest?.("a, button, summary, .words > *, .nav");
  addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    planet.watch((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    document.body.style.cursor = free(e) && planet.who(e.clientX, e.clientY) ? "pointer" : "";
  });
  let quiet = 0;
  addEventListener("click", (e) => {
    const name = free(e) ? planet.who(e.clientX, e.clientY) : undefined;
    if (!name || bubbles.some((b) => b.dataset.over === name && b.style.visibility === "visible")) return;
    planet.cheer(name);
    greeted = name;
    hello.textContent = `Hi, I'm ${name}!`;
    clearTimeout(quiet);
    quiet = window.setTimeout(() => (greeted = undefined), 2400);
  });

  // The one decision on the page that is yours.
  const ask = box.querySelector<HTMLElement>(".ask")!;
  const question = ask.innerHTML;
  ask.addEventListener("click", (e) => {
    const answer = (e.target as Element).closest<HTMLElement>("[data-answer]")?.dataset.answer;
    if (!answer) return;
    if (answer === "again") {
      ask.innerHTML = question;
      planet.act("Ink", "raise");
    } else {
      const yes = answer === "yes";
      ask.innerHTML = `<p>${yes ? "Saved. Thank you!" : "No problem. I haven't touched anything."}</p><div><button type="button" data-answer="again">Ask me again</button></div>`;
      planet.act("Ink", yes ? "stand" : "listen");
      if (yes) planet.cheer("Ink", 2.6);
    }
    ask.querySelector("button")?.focus({ preventScroll: true });
  });
}
