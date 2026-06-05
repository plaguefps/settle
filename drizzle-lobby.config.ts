import { defineConfig } from "drizzle-kit"

export default defineConfig({
	out: "./src/backend/db/drizzle/lobby-registry",
	schema: "./src/backend/db/lobby-registry/schema.ts",
	dialect: "sqlite",
	driver: "durable-sqlite",
})
