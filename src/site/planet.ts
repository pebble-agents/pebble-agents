/**
 * The small world on the homepage: the logo's pebble, with the app's own characters living round its
 * edge and the little orange pebble as its moon. It turns as the page scrolls, and a day goes by.
 */
import * as THREE from "three";
import { Figure } from "@/components/world/figure";
import { poseFor, type Action } from "@/components/world/pose";
import { Part, egg, line, pill, rod, slab, type Vec } from "@/components/world/shapes";
import { lookOf } from "@/lib/ui/botLook";

const { PI, sin, cos, abs, min, max, hypot, atan2 } = Math;
/** The pebble's radius, in figure units. Somebody is about 4.3 tall. */
const R = 14;
/** The logo's bone, warmed to meet the cool light. */
const BONE = "#f0ead9";
const ORANGE = "#e86a30";
const FAR = 200;
const FOV = 20;
/** The way the pebble turns as the day goes by. */
const AXIS = new THREE.Vector3(0, 0, 1);

/** How the world is framed at one point of the page. Lengths are in units of `min(height, width * 1.15)`. */
export interface Stage {
  /** Where the middle of the pebble is, from the left and the top of the screen, 0 to 1. */
  x: number;
  y: number;
  /** How big the pebble is. */
  r: number;
  /** How far round it has turned, in turns of the day. */
  turn: number;
  /** How far up its face is looking: 0 is straight at you. */
  gaze: number;
  /** How far its face has turned to the side: below 0 is left, toward the words. */
  side: number;
  /** 0 is day, 1 is night. */
  night: number;
  sky: [string, string];
  /** Where the moon is: degrees clockwise from the top, and how many radii out. */
  moon: [number, number];
}

interface Being {
  name: string;
  figure: Figure;
  pivot: THREE.Group;
  home: number;
  /** Where round the edge they are now, in radians. */
  at: number;
  /** How far they wander from home. 0 stays put. */
  roam: number;
  action: Action;
  seed: number;
  cheer: number;
}

/** The pebble is not quite round: this is how far out its ground is, in a direction. */
const ground = (x: number, y: number, z: number) => {
  const a = atan2(y, x);
  // Only its outline is uneven. The front is smooth, for the face.
  const edge = x * x + y * y;
  return R * (1 + edge * (0.028 * sin(2 * a + 0.5) + 0.018 * sin(3 * a + 2.1))) * (1 - 0.14 * z * z);
};

function pebble(radius: number, color: string, freckles: [number, number, number][] = []) {
  const shape = new THREE.IcosahedronGeometry(1, 28);
  const p = shape.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const out = (ground(x, y, z) / R) * radius;
    p.setXYZ(i, x * out, y * out, z * out);
  }
  const part = new Part().add(shape, color);
  // Shallow dents, so you can see it turn.
  for (const [a, tip, size] of freckles) {
    const v = new THREE.Vector3(sin(a) * cos(tip), cos(a) * cos(tip), sin(tip));
    const out = (ground(v.x, v.y, v.z) / R) * radius;
    const dent = new THREE.CircleGeometry(size, 40).scale(1, 0.72, 1);
    const q = dent.attributes.position;
    const face = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), v);
    const w = new THREE.Vector3();
    for (let i = 0; i < q.count; i++) {
      w.fromBufferAttribute(q, i).applyQuaternion(face).addScaledVector(v, out).normalize();
      const lift = (ground(w.x, w.y, w.z) / R) * radius * 1.003;
      q.setXYZ(i, w.x * lift, w.y * lift, w.z * lift);
    }
    part.paint(dent, "#dcd5c8");
  }
  return part.build();
}

const tree = (tall: number, leaves: string) =>
  new Part()
    .add(rod(0.16, 0.24, tall), "#a8683a", [0, tall / 2 - 0.2, 0])
    .add(egg(1.15, 1.3, 1.1), leaves, [0, tall + 0.7, 0])
    .add(egg(0.75, 0.8, 0.75), leaves, [0.85, tall + 0.15, 0.15])
    .add(egg(0.62, 0.66, 0.62), leaves, [-0.85, tall + 0.3, 0.1])
    .build();

const lamp = () =>
  new Part()
    .add(rod(0.3, 0.4, 0.3), "#3d4a6b", [0, 0.05, 0])
    .add(rod(0.09, 0.12, 4.4), "#3d4a6b", [0, 2.2, 0])
    .add(rod(0.2, 0.62, 0.5), "#3d4a6b", [0, 4.75, 0])
    .build();

const desk = () => {
  const part = new Part()
    .add(slab(3.1, 0.2, 1.5), "#f3bd7c", [0, 1.5, 0])
    .add(slab(0.2, 1.6, 1.3), "#cf8a4d", [-1.35, 0.7, 0])
    .add(slab(0.2, 1.6, 1.3), "#cf8a4d", [1.35, 0.7, 0])
    .add(slab(1.9, 1.3, 0.16), "#3d4a6b", [0.1, 2.5, -0.2], [0, 0.25, 0])
    .add(rod(0.2, 0.34, 0.3), "#3d4a6b", [0.1, 1.7, -0.25]);
  const glow: Vec = [0, 0.25, 0];
  part.paint(slab(1.66, 1.06, 0.18), "#4f8df5", [0.1, 2.5, -0.17], glow);
  for (const [x, y, w, color] of [
    [-0.25, 2.8, 0.8, "#dcebff"],
    [0.1, 2.58, 1.1, "#ffe08a"],
    [-0.1, 2.36, 0.9, "#dcebff"],
  ] as const)
    part.paint(slab(w, 0.09, 0.19), color, [x + 0.1, y, -0.16], glow);
  return part.build();
};

const bigPhone = () => {
  const part = new Part().add(slab(2, 3.7, 0.34), "#1c1a17", [0, 1.85, 0], [0, 0, -0.06]);
  part.paint(slab(1.7, 3.2, 0.36), "#a7bbff", [0, 1.9, 0], [0, 0, -0.06]);
  for (const [x, y, w, color] of [
    [0.25, 2.95, 0.95, "#1c1a17"],
    [-0.25, 2.35, 1, "#ffffff"],
    [-0.15, 1.75, 1.2, "#ffffff"],
    [0.25, 1.15, 0.95, "#1c1a17"],
  ] as const)
    part.paint(slab(w, 0.38, 0.38), color, [x, y, 0], [0, 0, -0.06]);
  return part.build();
};

const cloud = (size: number) =>
  new Part()
    .add(egg(1.5 * size, 1 * size, 0.8 * size), "#ffffff")
    .add(egg(1 * size, 0.75 * size, 0.7 * size), "#ffffff", [1.5 * size, -0.2 * size, 0])
    .add(egg(1.05 * size, 0.7 * size, 0.7 * size), "#ffffff", [-1.5 * size, -0.25 * size, 0])
    .build();

const mailbox = () =>
  new Part()
    .add(rod(0.12, 0.14, 1.7), "#a8683a", [0, 0.8, 0])
    .add(
      pill(0.55, 0.9)
        .rotateX(PI / 2)
        .rotateY(0.95),
      "#4f8df5",
      [0, 2, 0],
    )
    .add(slab(0.1, 0.8, 0.3), ORANGE, [0.3, 2.75, 0.45])
    .build();

/** A soft round light, for lamps and the moon at night. */
function halo(color: string, size: number) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, "rgb(255 255 255 / 0.9)");
  fade.addColorStop(0.25, "rgb(255 255 255 / 0.35)");
  fade.addColorStop(1, "rgb(255 255 255 / 0)");
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  const map = new THREE.CanvasTexture(c);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  sprite.scale.setScalar(size);
  return sprite;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const colorA = new THREE.Color();
const colorB = new THREE.Color();
const blend = (a: string, b: string, t: number) => `#${colorA.set(a).lerp(colorB.set(b), t).getHexString()}`;

/** The frame between two others. */
export function between(a: Stage, b: Stage, t: number): Stage {
  return {
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    r: mix(a.r, b.r, t),
    turn: mix(a.turn, b.turn, t),
    gaze: mix(a.gaze, b.gaze, t),
    side: mix(a.side, b.side, t),
    night: mix(a.night, b.night, t),
    sky: [blend(a.sky[0], b.sky[0], t), blend(a.sky[1], b.sky[1], t)],
    moon: [mix(a.moon[0], b.moon[0], t), mix(a.moon[1], b.moon[1], t)],
  };
}

/** Who lives where. `turn` is the part of the day that brings them to the top; `off` is how far to the side. */
export interface Place {
  name: string;
  turn: number;
  off: number;
  action: Action;
  roam?: number;
}

export class Planet {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 10, 600);
  /** Everything that moves with the pebble on the page. */
  private readonly world = new THREE.Group();
  /** What turns. */
  private readonly globe = new THREE.Group();
  private readonly sky = new THREE.Group();
  private readonly face = new THREE.Group();
  private readonly eyes: THREE.Group[] = [];
  private readonly moon = new THREE.Group();
  private readonly moonLight = new THREE.PointLight("#ffb07a", 0, 12, 0.6);
  private readonly moonGlow = halo("#ffb37a", 11);
  private readonly lamps: THREE.Sprite[] = [];
  private readonly lights: THREE.PointLight[] = [];
  private readonly stars: THREE.Points;
  private readonly sun = new THREE.DirectionalLight("#ffffff", 2.1);
  private readonly air = new THREE.AmbientLight("#fff3e2", 1.3);
  private readonly beings: Being[] = [];
  /** Painted details ignore the lights, so night is laid over them while this draws. */
  private readonly paints = new Set<THREE.MeshBasicMaterial>();
  private look = { x: 0, y: 0 };
  private blink = 3;
  private width = 1;
  private height = 1;

  /** Throws when there is no WebGL. */
  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setClearColor(0x000000, 0);
    this.camera.position.z = FAR;
    this.sun.position.set(-6, 9, 10);
    this.scene.add(this.air, this.sun, this.world);

    // Near the edge, clear of the face.
    const dents: [number, number, number][] = [
      [0.62, 0.4, 1.2],
      [1.45, 0.36, 0.8],
      [2.15, 0.46, 1.5],
      [3.25, 0.4, 1],
      [4.05, 0.38, 1.3],
      [5.05, 0.48, 1.1],
      [5.85, 0.36, 0.7],
    ];
    this.globe.add(pebble(R, BONE, dents));
    this.world.add(this.globe, this.sky, this.face, this.moon);

    for (const x of [-2.1, 2.1]) {
      const eye = new Part()
        .paint(egg(1.02, 1.6, 0.3), "#1c1a17")
        .paint(egg(0.3, 0.36, 0.1), "#ffffff", [0.3, 0.62, 0.28])
        .build([x, 0, 12.25]);
      this.eyes.push(eye);
      this.face.add(eye);
    }
    this.moon.add(pebble(2.3, ORANGE), this.moonGlow, this.moonLight);
    this.moonGlow.position.z = -3.4;
    this.moonLight.position.set(-2, 3, 6);

    // Between one part of the day and the next, so they never drift behind the words.
    const puffs: [number, number, number, number][] = [
      [0.7, 1.24, -9, 1.2],
      [1.86, 1.3, -6, 0.9],
      [3.18, 1.26, -10, 1.3],
      [4.38, 1.3, -7, 1],
      [5.6, 1.25, -9, 1.1],
    ];
    for (const [a, out, z, size] of puffs) {
      const puff = cloud(size);
      puff.position.set(sin(a) * R * out, cos(a) * R * out, z);
      puff.rotation.z = -a;
      this.sky.add(puff);
    }

    const points = new Float32Array(360 * 3);
    for (let i = 0; i < points.length; i += 3) {
      // The golden angle scatters them evenly without ever lining up.
      const n = i / 3;
      const out = Math.sqrt(n / 360) * 95;
      points.set([cos(n * 2.39996) * out, sin(n * 2.39996) * out, -60 - (n % 7) * 9], i);
    }
    this.stars = new THREE.Points(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(points, 3)),
      new THREE.PointsMaterial({ color: "#ffffff", size: 2.4, sizeAttenuation: false, transparent: true, opacity: 0 }),
    );
    this.scene.add(this.stars);
  }

  /** Stand something on the ground, `off` radians from where the day is at `turn`. `tip` is toward the viewer. */
  private plant(what: THREE.Object3D, turn: number, off: number, tip = 0.1) {
    const pivot = new THREE.Group();
    const at = turn * PI * 2 + off;
    pivot.rotation.set(0, 0, -at);
    what.position.set(0, ground(sin(at), cos(at), 0) * cos(tip) - 0.12, R * sin(tip));
    what.rotation.x = tip;
    pivot.add(what);
    this.globe.add(pivot);
    return pivot;
  }

  private glow(turn: number, off: number, tip: number, high: number, size: number) {
    const light = halo("#ffcf7a", size);
    const bulb = new THREE.PointLight("#ffb45e", 0, 13, 1);
    const post = new THREE.Group();
    light.position.y = bulb.position.y = high;
    bulb.position.z = 2;
    post.add(light, bulb);
    this.plant(post, turn, off, tip);
    this.lamps.push(light);
    this.lights.push(bulb);
  }

  /** Put the furniture out. Separate from the people, so the first picture comes quickly. */
  furnish(step: number) {
    const green = ["#62c274", "#4fa98a", "#86cf78"];
    for (let day = 0; day < 5; day++) {
      const turn = day * step;
      this.plant(tree(1.7 + (day % 3) * 0.5, green[day % 3]), turn, step * PI - 0.02, -0.22);
      this.plant(tree(1.3 + (day % 2) * 0.5, green[(day + 1) % 3]), turn, step * PI + 0.2, -0.05);
    }
    this.plant(mailbox(), step, 0.31, 0.02);
    this.plant(desk(), step * 2, 0.02, -0.16);
    this.plant(lamp(), step * 3, -0.25, -0.05);
    this.glow(step * 3, -0.25, -0.05, 4.5, 7);
    this.plant(lamp(), step * 4, 0.3, -0.05);
    this.glow(step * 4, 0.3, -0.05, 4.5, 8);
    this.plant(bigPhone(), step * 4, -0.16, -0.06);
  }

  /** Bring somebody in. Each takes a moment to build, so the caller lets the page breathe between them. */
  add({ name, turn, off, action, roam = 0 }: Place) {
    const figure = new Figure(lookOf(name));
    const pivot = this.plant(figure.root, turn, off, 0.14);
    const home = turn * PI * 2 + off;
    this.beings.push({ name, figure, pivot, home, at: home, roam, action, seed: this.beings.length * 1.37, cheer: 0 });
    this.repaint();
  }

  private repaint() {
    this.scene.traverse((o) => {
      const material = (o as THREE.Mesh).material;
      if (material instanceof THREE.MeshBasicMaterial && material.vertexColors) this.paints.add(material);
    });
  }

  /** Change what somebody is doing. */
  act(name: string, action: Action) {
    const being = this.beings.find((b) => b.name === name);
    if (being) being.action = action;
  }

  cheer(name: string, seconds = 1.8) {
    const being = this.beings.find((b) => b.name === name);
    if (being) being.cheer = performance.now() / 1000 + seconds;
  }

  /** Look toward a point on the screen, each way from -1 to 1. */
  watch(x: number, y: number) {
    this.look = { x, y };
  }

  /** The spot just above somebody's head, in CSS pixels. */
  above(name: string): { x: number; y: number } | undefined {
    const being = this.beings.find((b) => b.name === name);
    return being && this.project(being, 4.7);
  }

  private project(being: Being, high: number) {
    const v = new THREE.Vector3(0, high, 0);
    being.figure.root.localToWorld(v).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }

  /** Who is under a point on the screen. */
  who(x: number, y: number): string | undefined {
    let best: string | undefined;
    let least = this.world.scale.x * this.pixels * 2.1;
    for (const being of this.beings) {
      const p = this.project(being, 2);
      const far = hypot(p.x - x, p.y - y);
      if (far < least) [best, least] = [being.name, far];
    }
    return best;
  }

  /** CSS pixels to a unit of the scene, at the pebble. */
  private get pixels() {
    return this.height / (2 * FAR * Math.tan((FOV * PI) / 360));
  }

  resize() {
    const { clientWidth, clientHeight } = this.canvas;
    if (clientWidth === this.width && clientHeight === this.height) return;
    this.width = clientWidth;
    this.height = clientHeight;
    this.renderer.setPixelRatio(min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Draw the world. `dt` is 0 when the person asked for less motion. */
  draw(stage: Stage, dt: number, time: number) {
    const { width, height, world } = this;
    const { night } = stage;
    const t = dt ? time : 1;
    const px = this.pixels;
    const unit = min(height, width * 1.15);
    const scale = (stage.r * unit) / px / R;
    world.scale.setScalar(scale);
    world.position.set((stage.x - 0.5) * (width / px), (0.5 - stage.y) * (height / px), 0);
    // It bobs, as anything afloat does.
    world.position.y += sin(t * 0.7) * 0.12 * scale;
    this.globe.rotation.z = stage.turn * PI * 2;
    this.sky.rotation.z = stage.turn * PI * 2 + sin(t * 0.09) * 0.05;

    for (const b of this.beings) {
      const cheering = b.cheer > time;
      let action: Action = cheering ? "cheer" : b.action;
      let yaw = 0;
      if (b.roam && !cheering) {
        // There and back, with a rest at each end.
        const lap = ((t * 0.085 + b.seed * 0.31) % 2) - 1;
        const going = abs(lap) < 0.06 || abs(lap) > 0.94;
        const ease = min(1, max(0, (abs(lap) - 0.06) / 0.88));
        b.at = b.home + b.roam * (ease * 2 - 1);
        if (!going && dt) {
          action = "walk";
          yaw = lap > 0 ? 1.05 : -1.05;
        } else action = b.action === "walk" ? "stand" : b.action;
      }
      b.pivot.rotation.z = -b.at;
      const pose = poseFor(action, t + b.seed);
      b.figure.pose(pose);
      const root = b.figure.root;
      root.position.y = ground(sin(b.at), cos(b.at), 0) * cos(0.14) - 0.12 + pose.lift;
      root.rotation.set(0.14, yaw, pose.tilt);
      root.scale.set(1 - pose.stretch / 2, 1 + pose.stretch, 1);
    }

    // The pebble looks at you, or at whatever is going on up top, and blinks.
    const ease = dt ? 1 - Math.exp(-dt * 5) : 1;
    this.face.rotation.x += (-stage.gaze + this.look.y * 0.07 - this.face.rotation.x) * ease;
    this.face.rotation.y += (stage.side + this.look.x * 0.16 - this.face.rotation.y) * ease;
    if (t > this.blink) this.blink = t + 2.4 + ((t * 7.3) % 3);
    const shut = dt && this.blink - t < 0.14 ? 0.1 : 1;
    // The ground rises toward the edge, and the eyes stay on it, leaning as it does.
    const lean = (angle: number) => -Math.atan(0.28 * cos(angle) * sin(angle));
    const { x: tip, y: side } = this.face.rotation;
    for (const eye of this.eyes) {
      const { x } = eye.position;
      // Where this eye is on the pebble, which has turned underneath it.
      const spot = new THREE.Vector3(x, 0, 12).normalize().applyEuler(this.face.rotation);
      spot.applyAxisAngle(AXIS, -this.globe.rotation.z);
      eye.position.z = Math.sqrt(ground(spot.x, spot.y, spot.z) ** 2 - x * x) + 0.1;
      eye.rotation.set(lean(tip), x / R + lean(side), 0);
    }
    for (const eye of this.eyes) eye.scale.y += (shut - eye.scale.y) * (dt ? min(1, dt * 30) : 1);

    const [degrees, out] = stage.moon;
    const a = (degrees * PI) / 180 + sin(t * 0.25) * 0.03;
    this.moon.position.set(sin(a) * R * out, cos(a) * R * out, 3);
    this.moon.rotation.z = -t * 0.12;

    this.air.color.set(blend("#fff3e2", "#7d86ff", night));
    this.air.intensity = mix(1.3, 0.5, night);
    // The sky colours the light: peach at dusk, blue at night.
    this.sun.color.set(blend(blend("#ffffff", stage.sky[1], 0.45), "#9fb0ff", night));
    this.sun.intensity = mix(2.1, 0.5, night);
    for (const sprite of this.lamps) {
      sprite.material.opacity = night * (0.85 + 0.05 * sin(t * 3));
      sprite.visible = night > 0.02;
    }
    for (const bulb of this.lights) {
      // Lights measure in the scene's own units, whatever size the world is shown at.
      bulb.distance = 9 * scale;
      bulb.intensity = night * 9 * scale;
    }
    this.moonGlow.material.opacity = night * 0.7;
    this.moonLight.distance = 12 * scale;
    this.moonLight.intensity = night * 9 * scale ** 0.6;
    const stars = this.stars.material as THREE.PointsMaterial;
    stars.opacity = max(0, night * 1.3 - 0.4);
    this.stars.visible = stars.opacity > 0;
    this.stars.rotation.z = stage.turn * 0.8;

    line.value = max(0.05, 1.5 / (scale * px));
    // The app's other pictures share these materials, so they are put back at once.
    for (const paint of this.paints) paint.color.set(blend("#ffffff", "#7d83b8", night * 0.8));
    this.renderer.render(this.scene, this.camera);
    for (const paint of this.paints) paint.color.set("#ffffff");
  }
}
