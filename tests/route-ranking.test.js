import assert from "node:assert/strict";
import test from "node:test";

import { rankRoutes, scoreRoute } from "../route-ranking.js";

function route(id, duration, offset = 0, scores = {}) {
  return {
    id,
    dur: duration,
    dist: 1000,
    line: [[0, 0], [0.002, offset], [0.005, offset], [0.008, offset], [0.01, 0]],
    near: { green: [], life: [], arch: [], water: [], quiet: [], loud: [] },
    sub: { green: 0, life: 0, arch: 0, water: 0, quiet: 0, ...scores },
    loud: 0,
  };
}

function rankedIds(fastest, candidates, detour, preferences = ["green"]) {
  return rankRoutes([fastest, ...candidates], fastest, new Set(preferences), detour).map((item) => item.id);
}

test("counts a nearby café and park but excludes a distant café", () => {
  const nearbyCafe = { k: "life", ll: [0.005, 0.0002], radius: 35, w: 1.4 };
  const distantCafe = { ...nearbyCafe, ll: [0.005, 0.0005] };
  const park = { k: "green", ll: [0.005, 0.0005], bb: [0.004, 0.0001, 0.006, 0.001], radius: 35, w: 3 };
  const scored = scoreRoute(route("direct", 600), [nearbyCafe, distantCafe, park]);
  assert.deepEqual(scored.near.life, [nearbyCafe]);
  assert.deepEqual(scored.near.green, [park]);
  assert.ok(Math.abs(scored.sub.life - 0.14) < 1e-12);
  assert.equal(scored.sub.green, 0.75);
});

test("returns only the primary walk at the low end of the slider", () => {
  const fastest = route("direct", 600);
  const scenic = route("park", 630, 0.001, { green: 0.9 });
  assert.deepEqual(rankedIds(fastest, [scenic], 0), ["direct"]);
});

test("keeps the primary walk and excludes a candidate outside the detour limit", () => {
  const fastest = route("direct", 600);
  const admissible = route("park", 690, 0.001, { green: 0.7 });
  const tooLong = route("longer-park", 750, -0.001, { green: 0.95 });
  assert.deepEqual(rankedIds(fastest, [tooLong, admissible], 50), ["park", "direct"]);
});

test("caps the output at three distinct scenic routes plus the primary walk", () => {
  const fastest = route("direct", 600);
  const candidates = [1, 2, 3, 4, 5].map((index) =>
    route(`candidate-${index}`, 620, index * 0.001, { green: (10 - index) / 10 }),
  );
  assert.deepEqual(rankedIds(fastest, candidates, 100), ["candidate-1", "candidate-2", "candidate-3", "direct"]);
});

test("suppresses candidates nearly identical to the primary walk or a better scenic route", () => {
  const fastest = route("direct", 600);
  const nearPrimary = route("near-direct", 620, 0.00005, { green: 0.99 });
  const betterScenic = route("park", 630, 0.001, { green: 0.95 });
  const nearScenic = route("near-park", 630, 0.00105, { green: 0.9 });
  assert.deepEqual(rankedIds(fastest, [nearPrimary, betterScenic, nearScenic], 100), ["park", "direct"]);
});

test("suppresses a candidate without sufficient scenic gain", () => {
  const fastest = route("direct", 600, 0, { green: 0.5 });
  const negligibleGain = route("small-gain", 630, 0.001, { green: 0.504 });
  assert.deepEqual(rankedIds(fastest, [negligibleGain], 100), ["direct"]);
});

test("changes the preferred route when the user changes categories", () => {
  const fastest = route("direct", 600);
  const park = route("park", 650, 0.001, { green: 0.9 });
  const cafés = route("cafes", 650, -0.001, { life: 0.9 });
  assert.deepEqual(rankedIds(fastest, [park, cafés], 100, ["green"]), ["park", "direct"]);
  assert.deepEqual(rankedIds(fastest, [park, cafés], 100, ["life"]), ["cafes", "direct"]);
});

test("applies a stronger busy-road penalty when quiet streets are selected", () => {
  const fastest = route("direct", 600, 0, { green: 0.75, quiet: 0.75 });
  fastest.loud = 0.5;
  rankedIds(fastest, [], 100, ["green"]);
  assert.equal(fastest.alive, 0.675);
  rankedIds(fastest, [], 100, ["green", "quiet"]);
  assert.equal(fastest.alive, 0.575);
});
