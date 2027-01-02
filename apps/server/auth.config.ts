// Read by `vpr schema:auth` alone, which writes the tables Better Auth needs to `auth-schema.ts`.
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2"
import { betterAuth } from "better-auth"
import { authOptions } from "./src/auth/accounts"

export const auth = betterAuth({
	...authOptions,
	database: drizzleAdapter({}, { provider: "sqlite" }),
})
