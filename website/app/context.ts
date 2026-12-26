import type { DrizzleD1Database } from "drizzle-orm/d1";
import { createContext } from "react-router";
import type * as schema from "../database/schema.d";

/** The Worker's bindings and execution context, set for every request in `workers/app.ts` */
export const cloudflareContext = createContext<{
  env: Env;
  ctx: ExecutionContext;
}>();

/** Drizzle client for the D1 database, set for every request in `workers/app.ts` */
export const dbContext = createContext<DrizzleD1Database<typeof schema>>();
