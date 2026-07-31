import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import Database from "better-sqlite3";
import { runMigrations } from "../migrations/runner.js";
import { upsertTles } from "../repositories/tle.repository.js";
import { parseTleBlock } from "../tle-parser.js";
import { createApp } from "../app.js";
import { issTle } from "./helpers/tle-fixture.js";
import type { Application } from "express";

// findPassesInWorker spawns a real worker_thread that (in dev) loads a raw
// .ts file via a generated tsx bootstrap. That mechanism is exercised and
// verified manually against both `tsx watch` and the compiled build — but
// nesting it inside Vitest's own already-instrumented worker/module-loader
// environment triggers an unrelated require/import cycle that's specific to
// that test runner, not a real bug (see pass-prediction.service.ts). The
// pass-finding algorithm itself is covered directly (with the real WASM
// SGP4 binding, no worker) in pass-prediction.test.ts — here we only need to
// verify the HTTP wiring, so the worker call is stubbed out.
vi.mock("../services/pass-prediction.service.js", () => ({
  findPassesInWorker: vi.fn().mockResolvedValue({
    satellite: { noradId: 25544, name: "ISS (ZARYA)", tleAge_h: 1 },
    observer:  { lat_deg: -34.6, lon_deg: -58.4, alt_km: 0 },
    passes:    [],
  }),
}));

describe("API integration", () => {
  let db:  Database.Database;
  let app: Application;

  beforeAll(() => {
    db = new Database(":memory:");
    runMigrations(db);
    app = createApp(db);

    const tle    = issTle(60);
    const parsed = parseTleBlock(tle.name, tle.line1, tle.line2);
    if (!parsed.ok) throw new Error(`Test fixture TLE failed to parse: ${parsed.errors.join("; ")}`);
    upsertTles(db, [parsed.tle], "Space Stations");
  });

  afterAll(() => {
    db.close();
  });

  describe("GET /api/satellite/:id", () => {
    it("404s when the NORAD ID is not in the catalog", async () => {
      const res = await request(app).get("/api/satellite/999999");
      expect(res.status).toBe(404);
      expect(res.body.error).toMatch(/No TLE found/);
    });

    it("400s on a non-numeric NORAD ID", async () => {
      const res = await request(app).get("/api/satellite/not-a-number");
      expect(res.status).toBe(400);
    });

    it("200s with a propagated state for a known satellite", async () => {
      const res = await request(app).get("/api/satellite/25544");
      expect(res.status).toBe(200);
      expect(res.body.satellite).toEqual({ noradId: 25544, name: "ISS (ZARYA)" });
      expect(res.body.state.geodetic.alt_km).toBeGreaterThan(0);
    });
  });

  describe("GET /api/satellites", () => {
    it("finds the seeded satellite by name fragment", async () => {
      const res = await request(app).get("/api/satellites").query({ q: "ZARYA" });
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.some((s: { noradId: number }) => s.noradId === 25544)).toBe(true);
    });

    it("returns an empty-safe result for a query matching nothing", async () => {
      const res = await request(app).get("/api/satellites").query({ q: "zzz-nonexistent-zzz" });
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it("sets rate-limit headers", async () => {
      const res = await request(app).get("/api/satellites").query({ q: "ZARYA" });
      const headerNames = Object.keys(res.headers).map((h) => h.toLowerCase());
      expect(headerNames).toContain("ratelimit-limit");
    });
  });

  describe("GET /api/starlink/census", () => {
    it("returns the census shape even with no Starlink satellites loaded", async () => {
      const res = await request(app).get("/api/starlink/census");
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ total: 0, active: 0, climbing: 0, decaying: 0 });
      expect(res.body.criticalList).toEqual([]);
      expect(res.body.recentLaunches).toEqual([]);
    });

    it("sets a Cache-Control header and rate-limit headers", async () => {
      const res = await request(app).get("/api/starlink/census");
      expect(res.headers["cache-control"]).toMatch(/max-age=300/);
      const headerNames = Object.keys(res.headers).map((h) => h.toLowerCase());
      expect(headerNames).toContain("ratelimit-limit");
    });
  });

  describe("GET /api/passes", () => {
    it("400s when required observer coordinates are missing", async () => {
      const res = await request(app).get("/api/passes").query({ noradId: 25544 });
      expect(res.status).toBe(400);
    });

    it("404s for a NORAD ID not in the catalog", async () => {
      const res = await request(app).get("/api/passes").query({ noradId: 1, lat: 0, lon: 0 });
      expect(res.status).toBe(404);
    });

    it("200s with a passes result for a valid request", async () => {
      const res = await request(app)
        .get("/api/passes")
        .query({ noradId: 25544, lat: -34.6, lon: -58.4, days: 1, minEl: 80 });

      expect(res.status).toBe(200);
      expect(res.body.satellite.noradId).toBe(25544);
      expect(Array.isArray(res.body.passes)).toBe(true);
    });

    it("sets rate-limit headers on the response", async () => {
      const res = await request(app)
        .get("/api/passes")
        .query({ noradId: 25544, lat: -34.6, lon: -58.4, days: 1, minEl: 89 });

      const headerNames = Object.keys(res.headers).map((h) => h.toLowerCase());
      expect(headerNames).toContain("ratelimit-limit");
    });
  });

  describe("GET /api/openapi.json", () => {
    it("serves the OpenAPI spec", async () => {
      const res = await request(app).get("/api/openapi.json");
      expect(res.status).toBe(200);
      expect(res.body.openapi).toBeDefined();
    });
  });

  describe("unknown routes", () => {
    it("404s through Express's default handler", async () => {
      const res = await request(app).get("/api/does-not-exist");
      expect(res.status).toBe(404);
    });
  });
});
