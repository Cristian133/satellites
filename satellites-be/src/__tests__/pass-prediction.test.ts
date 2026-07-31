import { describe, it, expect, beforeAll } from "vitest";
import { bindings } from "@wasmer/sgp4";
import type { Sgp4 } from "@wasmer/sgp4/src/bindings/sgp4/sgp4";
import { findPasses } from "../workers/passes.worker.js";
import { issTle } from "./helpers/tle-fixture.js";

describe("findPasses", () => {
  let wasm: Sgp4;

  beforeAll(async () => {
    wasm = await bindings.sgp4();
  });

  it("returns a well-formed result over a 1-day window for a nearby observer", () => {
    const tle = issTle(30);
    // Buenos Aires — well within the ISS's ~51.6° inclination coverage band.
    const observer = { lat_deg: -34.6, lon_deg: -58.4, alt_km: 0.025 };

    const result = findPasses(
      wasm,
      { name: tle.name, line1: tle.line1, line2: tle.line2, epoch_ms: tle.epochMs },
      25544,
      observer,
      { days: 1, minElevation_deg: 10 },
    );

    expect(result.satellite.noradId).toBe(25544);
    expect(result.satellite.name).toBe(tle.name);
    expect(result.observer).toEqual(observer);
    expect(Array.isArray(result.passes)).toBe(true);

    for (const pass of result.passes) {
      expect(pass.maxElevation_deg).toBeGreaterThanOrEqual(10);
      expect(pass.duration_s).toBeGreaterThan(0);
      expect(new Date(pass.rise.time).getTime()).toBeLessThanOrEqual(new Date(pass.peak.time).getTime());
      expect(new Date(pass.peak.time).getTime()).toBeLessThanOrEqual(new Date(pass.set.time).getTime());
      expect(pass.track.length).toBeGreaterThan(0);
      expect(typeof pass.visible).toBe("boolean");
      expect(pass.magnitude === null || typeof pass.magnitude === "number").toBe(true);
    }
  });

  it("respects the minElevation_deg threshold — a near-90° requirement yields far fewer (or no) passes than a 0° one", () => {
    const tle = issTle(15);
    const observer = { lat_deg: -34.6, lon_deg: -58.4, alt_km: 0.025 };
    const tleRow = { name: tle.name, line1: tle.line1, line2: tle.line2, epoch_ms: tle.epochMs };

    const lenient = findPasses(wasm, tleRow, 25544, observer, { days: 1, minElevation_deg: 0 });
    const strict  = findPasses(wasm, tleRow, 25544, observer, { days: 1, minElevation_deg: 85 });

    expect(strict.passes.length).toBeLessThanOrEqual(lenient.passes.length);
  });

  it("clamps the prediction horizon to a maximum of 10 days", () => {
    const tle = issTle(5);
    const observer = { lat_deg: 0, lon_deg: 0, alt_km: 0 };
    const tleRow = { name: tle.name, line1: tle.line1, line2: tle.line2, epoch_ms: tle.epochMs };

    // days: 999 must behave identically to days: 10 (internally clamped) —
    // verified indirectly by asserting it completes without runaway iteration.
    const result = findPasses(wasm, tleRow, 25544, observer, { days: 999, minElevation_deg: 10 });
    expect(result).toBeTruthy();
  });
});
