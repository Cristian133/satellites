import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import { runMigrations } from "../migrations/runner.js";
import { getStarlinkCensus } from "../repositories/tle.repository.js";

let noradSeq = 50000;

function seedStarlink(db: Database.Database, count: number): void {
  const insert = db.prepare(`
    INSERT INTO tles (norad_id, name, line1, line2, epoch_ms, group_name, updated_at, mean_motion)
    VALUES (@noradId, @name, 'x', 'x', @epochMs, 'Starlink', @updatedAt, @meanMotion)
  `);
  const now = new Date().toISOString();
  for (let i = 0; i < count; i++) {
    const noradId = noradSeq++;
    insert.run({ noradId, name: `STARLINK-${noradId}`, epochMs: Date.now(), updatedAt: now, meanMotion: 15.05 });
  }
}

describe("getStarlinkCensus caching", () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(":memory:");
    runMigrations(db);
  });

  afterEach(() => {
    db.close();
    vi.useRealTimers();
  });

  it("serves a cached result for identical subsequent calls within the TTL", () => {
    seedStarlink(db, 5);
    const first  = getStarlinkCensus(db);
    seedStarlink(db, 5); // mutate the underlying table without recomputing
    const second = getStarlinkCensus(db);

    expect(second).toBe(first); // same object reference — cache hit
    expect(second.total).toBe(5);
  });

  it("recomputes once the TTL expires", () => {
    vi.useFakeTimers();
    seedStarlink(db, 3);

    const first = getStarlinkCensus(db);
    expect(first.total).toBe(3);

    vi.advanceTimersByTime(5 * 60_000 + 1);
    seedStarlink(db, 2);
    const second = getStarlinkCensus(db);

    expect(second).not.toBe(first);
    expect(second.total).toBe(5);
  });

  it("keeps independent caches per database instance", () => {
    const dbA = new Database(":memory:");
    const dbB = new Database(":memory:");
    runMigrations(dbA);
    runMigrations(dbB);
    seedStarlink(dbA, 1);
    seedStarlink(dbB, 4);

    expect(getStarlinkCensus(dbA).total).toBe(1);
    expect(getStarlinkCensus(dbB).total).toBe(4);

    dbA.close();
    dbB.close();
  });
});
