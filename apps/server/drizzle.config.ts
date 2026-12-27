// Read by `vpr schema:migration`, which writes a migration for what changed in `auth-schema.ts`.
import { defineConfig } from "drizzle-kit"

export default defineConfig({
	dialect: "sqlite",
	schema: "./src/persistence/auth-schema.ts",
	out: "./migrations",
})
