import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import { runMigrations } from "../migrations/runner.js";
import { syncSatcat, syncAll } from "../services/tle-sync.service.js";
import { logger } from "../logger.js";

const VALID_SATCAT_CSV =
  "OBJECT_NAME,NORAD_CAT_ID,OWNER\n" +
  "ISS (ZARYA),25544,ISS\n" +
  "STARLINK-1007,44713,US\n";

function makeDb(): Database.Database {
  const db = new Database(":memory:");
  runMigrations(db);
  return db;
}

describe("syncSatcat", () => {
  let db: Database.Database;

  beforeEach(() => {
    db = makeDb();
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    db.close();
    vi.unstubAllGlobals();
  });

  it("populates satcat_countries from a well-formed CSV response", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok:   true,
      text: async () => VALID_SATCAT_CSV,
    });

    await syncSatcat(db);

    const rows = db.prepare("SELECT norad_id, country FROM satcat_countries ORDER BY norad_id").all() as
      { norad_id: number; country: string }[];
    expect(rows).toEqual([
      { norad_id: 25544, country: "ISS" },
      { norad_id: 44713, country: "US" },
    ]);
  });

  it("does not throw and leaves the table empty when the fetch fails", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("network down"));

    await expect(syncSatcat(db)).resolves.toBeUndefined();

    const count = db.prepare("SELECT COUNT(*) AS n FROM satcat_countries").get() as { n: number };
    expect(count.n).toBe(0);
  });

  it("logs an error and skips silently when expected CSV columns are missing", async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      ok:   true,
      text: async () => "SOME_OTHER_HEADER,FOO\nx,y\n",
    });
    const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => logger);

    await syncSatcat(db);

    expect(errorSpy).toHaveBeenCalled();
    const count = db.prepare("SELECT COUNT(*) AS n FROM satcat_countries").get() as { n: number };
    expect(count.n).toBe(0);
  });
});

describe("syncAll — consecutive-failure alerting", () => {
  let db: Database.Database;

  beforeEach(() => {
    db = makeDb();
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("celestrak unreachable")));
  });

  afterEach(() => {
    db.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not raise a fatal alert on the first failing sync cycle", async () => {
    const fatalSpy = vi.spyOn(logger, "fatal").mockImplementation(() => logger);

    const p = syncAll(db);
    await vi.runAllTimersAsync();
    await p;

    expect(fatalSpy).not.toHaveBeenCalled();
  });

  it("raises a fatal({alert:true}) log once failures reach the consecutive threshold", async () => {
    const fatalSpy = vi.spyOn(logger, "fatal").mockImplementation(() => logger);

    // First cycle establishes the failure baseline (module-level counter).
    let p = syncAll(db);
    await vi.runAllTimersAsync();
    await p;

    // Second consecutive failing cycle must cross ALERT_THRESHOLD (2).
    p = syncAll(db);
    await vi.runAllTimersAsync();
    await p;

    expect(fatalSpy).toHaveBeenCalledWith(
      expect.objectContaining({ alert: true }),
      expect.stringContaining("consecutive cycles"),
    );
  });
});
