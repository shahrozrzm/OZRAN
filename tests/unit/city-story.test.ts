import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { locales } from "@/i18n/routing";
import { headlineWords, LAST_STOP, skyAt, SpeedKeeper, STOPS, rgb, storyPosition, textOpacity, toneAt } from "@/components/landing/city/story";
import { buildWorld, rocketLift, stillRanges, STRIDE } from "@/components/landing/city/world";

describe("the city's story", () => {
  const keys = [0, 1000, 2000, 3000, 4000];
  it("goes from the opening to the last stop, never backwards, and rests at each stop", () => {
    expect(storyPosition(0, keys)).toBe(0);
    expect(storyPosition(-80, keys)).toBe(0); // the bounce at the top of an iPhone page
    expect(storyPosition(1000, keys)).toBe(1);
    expect(storyPosition(1090, keys)).toBe(1);
    expect(storyPosition(99999, keys)).toBe(LAST_STOP);
    let last = 0;
    for (let y = 0; y <= 4200; y += 7) { const p = storyPosition(y, keys); expect(p).toBeGreaterThanOrEqual(last); last = p; }
  });
  it("shows one chapter's text at a time, readable at its own stop", () => {
    for (let i = 0; i <= LAST_STOP; i++) expect(textOpacity(i, i)).toBe(1);
    for (let p = 0; p <= LAST_STOP; p += 0.01) expect(STOPS.filter((_, i) => textOpacity(p, i) > 0.3).length).toBeLessThanOrEqual(1);
  });
  it("starts each stop with its own sky, and white text belongs to the night only", () => {
    STOPS.forEach((s, i) => { skyAt(i).forEach((v, c) => expect(v).toBeCloseTo(rgb(s.sky)[c], 5)); expect(toneAt(i)).toBe(s.night === 1 ? "night" : "day"); });
  });
  it("finds four words in the headline of every language", () => {
    for (const l of locales) {
      const words = headlineWords(JSON.parse(readFileSync(`src/messages/${l}.json`, "utf8")).landing.headline);
      expect(words, l).toHaveLength(4);
      expect(words.every((w) => /\S+.*[.。]$/.test(w)), l).toBe(true);
    }
  });
});

describe("the city's speed keeper", () => {
  const run = (k: SpeedKeeper, seconds: number, frames: number) => { const seen = new Set<string>(); for (let i = 0; i < frames; i++) seen.add(k.sample(seconds)); return seen; };
  it("leaves a smooth device alone", () => {
    const k = new SpeedKeeper();
    expect([...run(k, 1 / 60, 600)]).toEqual(["ok"]);
    expect(k.scale).toBe(1);
  });
  it("draws fewer pixels on a slow device, down to its limit", () => {
    const k = new SpeedKeeper();
    run(k, 0.05, 90);
    expect(k.scale).toBeLessThan(1);
    expect(k.scale).toBeGreaterThanOrEqual(0.42);
  });
  it("gives the sharpness back when the screen itself runs at 30 frames a second", () => {
    const k = new SpeedKeeper();
    expect(run(k, 1 / 30, 900).has("light")).toBe(false);
    expect(k.scale).toBe(1);
  });
  it("switches to the light version when even the smallest picture is far too slow, at once when it is hopeless", () => {
    expect(run(new SpeedKeeper(), 0.07, 400).has("light")).toBe(true);
    expect(run(new SpeedKeeper(), 0.4, 12).has("light")).toBe(true);
  });
  it("ignores the first measurement after a pause", () => {
    const k = new SpeedKeeper();
    run(k, 1 / 60, 90);
    k.restart();
    expect([...run(k, 0.4, 3)]).toEqual(["ok"]);
  });
});

describe("the city's town", () => {
  const world = buildWorld();
  const vertices = world.data.length / STRIDE;
  it("is whole triangles of finite numbers, the same on every visit", () => {
    expect(vertices % 3).toBe(0);
    expect(world.data.every(Number.isFinite)).toBe(true);
    expect(buildWorld().data).toEqual(world.data);
  });
  it("draws every vertex: as part of the still town or of something that moves", () => {
    const own = new Map(world.parts.map((p) => [p.start, p.count]));
    const still = world.still.reduce((n, [, c]) => n + c, 0), moving = [...own.values()].reduce((n, c) => n + c, 0);
    expect(still + moving).toBe(vertices);
    expect(stillRanges(10, [{ start: 3, count: 3 }, { start: 3, count: 3 }])).toEqual([[0, 3], [6, 4]]);
  });
  it("keeps the rocket on its pad until the launch stop is passed", () => {
    expect(rocketLift(2)).toBe(0);
    expect(rocketLift(2.6)).toBeGreaterThan(20);
  });
});
