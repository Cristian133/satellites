"use strict";

// Wire-format types shared between the main thread (pass-prediction.service.ts)
// and the passes.worker.ts entry point. Kept in their own module so importing
// them doesn't pull in (or trigger module resolution against) the worker's
// executable code from the main thread.

export interface Observer {
  lat_deg: number;
  lon_deg: number;
  alt_km:  number;
}

export interface FindPassesOptions {
  days?:             number;
  minElevation_deg?: number;
}

export interface TleData {
  name:     string;
  line1:    string;
  line2:    string;
  epoch_ms: number;
}

export interface PassesWorkerData {
  tleRow:   TleData;
  noradId:  number;
  observer: Observer;
  opts:     FindPassesOptions;
}
