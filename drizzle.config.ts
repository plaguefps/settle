import { config } from "dotenv"
import { defineConfig } from "drizzle-kit"

config({ path: ".dev.vars" })

const tursoUrl = process.env.TURSO_DATABASE_URL
if (!tursoUrl) {
	throw new Error("TURSO_DATABASE_URL is required (set it in .dev.vars)")
}

export default defineConfig({
	out: "./src/backend/db/drizzle",
	schema: "./src/backend/db/schema.ts",
	dialect: "turso",
	dbCredentials: {
		url: tursoUrl,
		authToken: process.env.TURSO_DATABASE_TOKEN,
	},
})
