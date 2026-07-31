import { lineChecksum } from "../../tle-parser.js";

/**
 * Builds a syntactically valid TLE pair for the ISS with an epoch anchored
 * `minutesAgo` minutes before the moment it's called. Keeping the epoch
 * close to "now" keeps SGP4 propagation inside its valid range regardless
 * of when the test actually runs — a stale (multi-year) epoch causes SGP4
 * to report orbital decay and throw.
 */
export function issTle(minutesAgo = 60): { name: string; line1: string; line2: string; epochMs: number } {
  const epochDate = new Date(Date.now() - minutesAgo * 60_000);
  const fullYear    = epochDate.getUTCFullYear();
  const startOfYear = Date.UTC(fullYear, 0, 1);
  const epochDay    = 1 + (epochDate.getTime() - startOfYear) / 86_400_000;
  const yy          = String(fullYear % 100).padStart(2, "0");
  const dayInt      = Math.floor(epochDay);
  const dayStr      = String(dayInt).padStart(3, "0") + "." + epochDay.toFixed(8).slice(-8);

  const line1 = buildLine1({ noradId: "25544", yy, dayStr });
  const line2 = buildLine2({ noradId: "25544" });

  return { name: "ISS (ZARYA)", line1, line2, epochMs: epochDate.getTime() };
}

function place(arr: string[], start: number, value: string): void {
  for (let i = 0; i < value.length; i++) arr[start + i] = value[i]!;
}

function withChecksum(arr: string[]): string {
  const cs = lineChecksum(arr.join(""));
  arr[68] = String(cs);
  return arr.join("");
}

function buildLine1({ noradId, yy, dayStr }: { noradId: string; yy: string; dayStr: string }): string {
  const arr = new Array(69).fill(" ");
  place(arr, 0,  "1");
  place(arr, 2,  noradId);
  place(arr, 7,  "U");
  place(arr, 9,  "98067A");
  place(arr, 18, yy);
  place(arr, 20, dayStr);
  place(arr, 33, " .00016717");
  place(arr, 44, " 00000-0");
  place(arr, 53, " 30412-3");
  place(arr, 62, "0");
  place(arr, 64, " 999");
  return withChecksum(arr);
}

function buildLine2({ noradId }: { noradId: string }): string {
  const arr = new Array(69).fill(" ");
  place(arr, 0,  "2");
  place(arr, 2,  noradId);
  place(arr, 8,  " 51.6416");
  place(arr, 17, "247.4627");
  place(arr, 26, "0006703");
  place(arr, 34, "130.5360");
  place(arr, 43, "325.0288");
  place(arr, 52, "15.49560637");
  place(arr, 63, "44296");
  return withChecksum(arr);
}
