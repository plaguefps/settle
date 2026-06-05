import { defineConfig } from "drizzle-kit"

export default defineConfig({
	out: "./src/backend/db/drizzle",
	schema: "./src/backend/db/schema.ts",
	dialect: "sqlite",
})
