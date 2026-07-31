"use strict";

import { Router }     from "express";
import type Database  from "better-sqlite3";
import { makeStarlinkController } from "../controllers/starlink.controller.js";
import { createRateLimiter }      from "../middleware/rate-limit.js";

const censusLimiter = createRateLimiter(30);

export function starlinkRouter(db: Database.Database): Router {
  const router = Router();
  const ctrl   = makeStarlinkController(db);

  router.get("/starlink/census", censusLimiter, ctrl.getCensus);

  return router;
}
