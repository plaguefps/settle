import { drizzle } from "drizzle-orm/d1"
import { schema } from "./schema"

/** Create db. */
export function createDb(d1: D1Database) {
	return drizzle(d1, { schema })
}

/** Database. */
export type Database = ReturnType<typeof createDb>
