"use strict";

import { Router } from "express";
import type Database from "better-sqlite3";
import { makeSatelliteControllers } from "../controllers/satellite.controller.js";
import { createRateLimiter }        from "../middleware/rate-limit.js";

const searchLimiter   = createRateLimiter(60);
const positionLimiter = createRateLimiter(60);

export function satelliteRouter(db: Database.Database): Router {
  const router = Router();
  const ctrl   = makeSatelliteControllers(db);

  router.get("/satellite/:id", positionLimiter, ctrl.getPosition);
  router.get("/satellites",    searchLimiter,   ctrl.search);

  return router;
}
