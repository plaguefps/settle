import * as Alchemy from "alchemy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"

export const Website = Cloudflare.Website.Vite("Website", {
	name: "settle",
	main: "src/backend/server.ts",
	compatibility: {
		date: "2026-07-13",
	},
	dev: {
		port: 3000,
		strictPort: true,
	},
	env: {
		USER_SESSION: Cloudflare.DurableObject("UserSession"),
		GAME_ROOM: Cloudflare.DurableObject("GameRoom"),
		LOBBY_REGISTRY: Cloudflare.DurableObject("LobbyRegistry"),
		BETTER_AUTH_URL: Config.String("BETTER_AUTH_URL"),
		BETTER_AUTH_ALLOWED_HOSTS: Config.String("BETTER_AUTH_ALLOWED_HOSTS"),
		BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),
		GOOGLE_CLIENT_ID: Config.Redacted("GOOGLE_CLIENT_ID"),
		GOOGLE_CLIENT_SECRET: Config.Redacted("GOOGLE_CLIENT_SECRET"),
		DISCORD_CLIENT_ID: Config.Redacted("DISCORD_CLIENT_ID"),
		DISCORD_CLIENT_SECRET: Config.Redacted("DISCORD_CLIENT_SECRET"),
		TURSO_DATABASE_URL: Config.Redacted("TURSO_DATABASE_URL"),
		TURSO_DATABASE_TOKEN: Config.Redacted("TURSO_DATABASE_TOKEN"),
	},
})

export default Alchemy.Stack(
	"settle",
	{
		providers: Cloudflare.providers(),
		state: Cloudflare.state(),
		secrets: ({ stage }) =>
			stage === "dev" || stage.startsWith("dev_")
				? Alchemy.Secrets.DotEnv({ path: ".dev.vars" })
				: [],
	},
	Effect.gen(function* () {
		const website = yield* Website
		return {
			url: website.url.as<string>(),
		}
	}),
)
