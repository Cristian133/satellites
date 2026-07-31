"use strict";

import rateLimit, { type RateLimitRequestHandler } from "express-rate-limit";

export function createRateLimiter(max: number, windowMs = 60_000): RateLimitRequestHandler {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders:   false,
    message:         { error: "Too many requests — try again in a minute" },
  });
}
