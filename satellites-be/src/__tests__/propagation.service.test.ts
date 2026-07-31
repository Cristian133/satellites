import { describe, it, expect } from "vitest";
import { propagateSatellite } from "../services/propagation.service.js";
import { issTle } from "./helpers/tle-fixture.js";
import type { TleRow } from "../types/index.js";

function rowFromTle(tle: ReturnType<typeof issTle>): TleRow {
  return { name: tle.name, line1: tle.line1, line2: tle.line2, epoch_ms: tle.epochMs } as TleRow;
}

describe("propagateSatellite", () => {
  it("returns a geodetic position within physically valid bounds for a recent TLE", async () => {
    const tle   = issTle(60);
    const state = await propagateSatellite(25544, rowFromTle(tle));

    expect(state.satellite).toEqual({ noradId: 25544, name: tle.name });
    expect(state.state.geodetic.lat_deg).toBeGreaterThanOrEqual(-90);
    expect(state.state.geodetic.lat_deg).toBeLessThanOrEqual(90);
    expect(state.state.geodetic.lon_deg).toBeGreaterThanOrEqual(-180);
    expect(state.state.geodetic.lon_deg).toBeLessThanOrEqual(180);
    // ISS orbits at ~400-430 km; allow generous margin for the synthetic fixture.
    expect(state.state.geodetic.alt_km).toBeGreaterThan(300);
    expect(state.state.geodetic.alt_km).toBeLessThan(600);
  });

  it("echoes back the input TLE lines and epoch untouched", async () => {
    const tle   = issTle(30);
    const state = await propagateSatellite(25544, rowFromTle(tle));

    expect(state.tle.line1).toBe(tle.line1);
    expect(state.tle.line2).toBe(tle.line2);
    expect(state.tle.epochMs).toBe(tle.epochMs);
  });

  it("produces a TEME position vector whose magnitude matches Earth radius + altitude", async () => {
    const tle   = issTle(45);
    const state = await propagateSatellite(25544, rowFromTle(tle));
    const { x, y, z } = state.state.teme.position_km;
    const magnitude = Math.sqrt(x * x + y * y + z * z);

    // Earth mean radius (~6371 km) + ISS altitude, generous bounds.
    expect(magnitude).toBeGreaterThan(6600);
    expect(magnitude).toBeLessThan(7100);
  });

  it("reuses cached SGP4 constants for repeated calls with the same TLE epoch", async () => {
    const tle = issTle(20);
    const row = rowFromTle(tle);

    // Calling twice with an identical epoch must not throw and must yield
    // consistent (near-identical) results — exercises the sgp4Cache path.
    const first  = await propagateSatellite(25544, row);
    const second = await propagateSatellite(25544, row);

    expect(second.state.geodetic.alt_km).toBeCloseTo(first.state.geodetic.alt_km, 1);
  });

  it("rejects a TLE with mismatched checksum/garbled lines", async () => {
    const tle = issTle(10);
    const row = rowFromTle(tle);
    const corrupted: TleRow = { ...row, line2: "garbage-not-a-tle-line" };

    await expect(propagateSatellite(25544, corrupted)).rejects.toBeTruthy();
  });
});
