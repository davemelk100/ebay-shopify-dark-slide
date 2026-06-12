import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import * as schema from "./schema"

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Fail fast if Neon's control plane stalls (e.g. compute waking from
  // autosuspend) instead of hanging on the ~60s OS TCP timeout.
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  max: 10,
  allowExitOnIdle: true,
})

// Avoid crashing the process if Neon drops an idle connection.
pool.on("error", (err) => {
  console.log("[v0] db pg pool error:", err.message)
})

export const db = drizzle(pool, { schema })
