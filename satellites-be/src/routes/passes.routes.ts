"use strict";

import { Router }     from "express";
import type Database  from "better-sqlite3";
import { makePassesController } from "../controllers/passes.controller.js";
import { createRateLimiter }    from "../middleware/rate-limit.js";

const passesLimiter = createRateLimiter(30);

export function passesRouter(db: Database.Database): Router {
  const router = Router();
  const ctrl   = makePassesController(db);

  router.get("/passes", passesLimiter, ctrl.getPasses);

  return router;
}
