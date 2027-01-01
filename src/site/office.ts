/** The app's own office, running on the page with a made-up busy day. */
import { Office, type OfficeRoom, type Resident } from "@/components/world/office";
import { TILE } from "@/components/world/layout";
import { show } from "@/components/world/stage";
import { lookOf } from "@/lib/ui/botLook";
import type { Mood } from "@/lib/ui/presence";

const ROOMS: [name: string, color: string, people: string[]][] = [
  ["Content Studio", "#A8738F", ["Muse", "Sleuth", "Ink", "Quill"]],
  ["Dev Crew", "#7FA36B", ["Arch", "Bolt", "Hawk", "Probe"]],
  ["Data Lab", "#C49A3C", ["Vega", "Sift", "Lens"]],
];
const WORK = [
  "Reading the notes",
  "Writing a draft",
  "Running the tests",
  "Checking sources",
  "Drawing a chart",
  "Tidying the data",
];
/** What a job looks like from the outside, and for how many seconds. */
const JOB: [Mood, number, string?][] = [
  ["think", 3, "On it!"],
  ["work", 9],
  ["ask", 4, "Can I go ahead?"],
  ["work", 5],
  ["done", 3, "Done!"],
];

interface Worker extends Resident {
  bubble: HTMLElement;
  tag: HTMLElement;
  step: number;
  until: number;
  doing: string;
}

export function openOffice(box: HTMLElement) {
  const canvas = box.querySelector("canvas")!;
  const labels = box.querySelector<HTMLElement>(".labels")!;
  const phone = innerWidth < 700;
  const make = (className: string, text = "") => {
    const el = document.createElement("span");
    el.className = className;
    el.textContent = text;
    labels.append(el);
    return el;
  };
  const workers: Worker[] = [];
  const rooms: OfficeRoom[] = ROOMS.map(([id, color, names]) => ({
    id,
    color,
    people: names.map((name) => {
      const worker: Worker = {
        id: name,
        look: lookOf(name),
        mood: "idle",
        bubble: make("says"),
        tag: make("tag", name),
        step: -1,
        until: 0,
        doing: "",
      };
      workers.push(worker);
      return worker;
    }),
  }));
  const office = new Office(rooms);
  const signs = rooms.map((room, i) => ({ el: make("sign", room.id), plan: office.plan.rooms[i] }));
  const { w, h } = office.size;
  // A phone looks into the left half, close enough to see faces.
  const across = phone ? (office.plan.rooms[0].w + 2) * TILE : w;
  box.style.setProperty("--ratio", String(across / h));
  let next = 0;
  let turn = 0;

  const start = (worker: Worker, time: number) => {
    worker.step = 0;
    worker.until = time + JOB[0][1];
    worker.doing = WORK[turn++ % WORK.length];
  };

  show({
    canvas,
    frame: (g, dt, time, ratio) => {
      // Somebody always has something on, and never everybody at once.
      if (dt && time > next) {
        const free = workers.filter((p) => p.step < 0);
        if (free.length > workers.length / 2) start(free[Math.floor(Math.random() * free.length)], time);
        next = time + 3.5;
      }
      const zoom = canvas.clientWidth / across;
      for (const worker of workers) {
        if (worker.step >= 0 && time > worker.until) {
          worker.step = worker.step + 1 < JOB.length ? worker.step + 1 : -1;
          worker.until = time + (JOB[worker.step]?.[1] ?? 0) * (0.8 + Math.random() * 0.5);
        }
        const now = JOB[worker.step];
        worker.mood = now?.[0] ?? "idle";
      }
      const moving = office.update(dt, time);
      g.setTransform(zoom * ratio, 0, 0, zoom * ratio, 0, 0);
      office.draw(g, time);
      for (const worker of workers) {
        const p = office.where(worker.id)!;
        const [x, y] = [p.x * zoom, p.y * zoom];
        worker.tag.style.transform = `translate(${x.toFixed(1)}px, ${(y + 3 * zoom).toFixed(1)}px) translateX(-50%)`;
        const says = worker.step < 0 ? "" : (JOB[worker.step][2] ?? worker.doing);
        if (worker.bubble.textContent !== says) worker.bubble.textContent = says;
        worker.bubble.hidden = !says;
        worker.bubble.dataset.mood = worker.mood;
        worker.bubble.style.transform = `translate(${x.toFixed(1)}px, ${(y - 42 * zoom).toFixed(1)}px) translate(-50%, -100%)`;
      }
      for (const { el, plan } of signs)
        el.style.transform = `translate(${(plan.x + plan.w / 2) * TILE * zoom}px, ${(plan.y - 2.6) * TILE * zoom}px) translateX(-50%)`;
      return moving;
    },
  });

  box.parentElement!.querySelector("[data-everyone]")?.addEventListener("click", () => {
    const time = performance.now() / 1000;
    workers.forEach((worker, i) => {
      if (worker.step < 0) start(worker, time + i * 0.25);
    });
  });
}
