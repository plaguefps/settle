import * as Alchemy from "alchemy"
import { Stage } from "alchemy"
import { adopt } from "alchemy/AdoptPolicy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"

const PUBLIC_AUTH_URL = "https://settle.plague.workers.dev"
const PUBLIC_AUTH_HOSTS = "settle.plague.workers.dev,*.plague.workers.dev"

const isDevStage = (stage: string) => stage === "dev" || stage.startsWith("dev_")

const durableObjectEnv = {
	USER_SESSION: Cloudflare.DurableObject("UserSession"),
	GAME_ROOM: Cloudflare.DurableObject("GameRoom"),
	LOBBY_REGISTRY: Cloudflare.DurableObject("LobbyRegistry"),
}

const secretEnv = {
	BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),
	GOOGLE_CLIENT_ID: Config.Redacted("GOOGLE_CLIENT_ID"),
	GOOGLE_CLIENT_SECRET: Config.Redacted("GOOGLE_CLIENT_SECRET"),
	DISCORD_CLIENT_ID: Config.Redacted("DISCORD_CLIENT_ID"),
	DISCORD_CLIENT_SECRET: Config.Redacted("DISCORD_CLIENT_SECRET"),
	TURSO_DATABASE_URL: Config.Redacted("TURSO_DATABASE_URL"),
	TURSO_DATABASE_TOKEN: Config.Redacted("TURSO_DATABASE_TOKEN"),
}

export const Website = Effect.gen(function* () {
	const stage = yield* Stage
	const dev = isDevStage(stage)
	return yield* Cloudflare.Website.Vite("Website", {
		name: "settle",
		main: "src/backend/server.ts",
		compatibility: {
			date: "2026-07-13",
			flags: ["nodejs_compat"],
		},
		workersDev: {
			enabled: true,
			previewsEnabled: true,
		},
		cache: { enabled: true },
		observability: {
			enabled: false,
			headSamplingRate: 1,
			logs: {
				enabled: true,
				headSamplingRate: 1,
				persist: true,
				invocationLogs: true,
			},
			traces: {
				enabled: true,
				persist: true,
				headSamplingRate: 1,
			},
		},
		dev: {
			port: 3000,
			strictPort: true,
		},
		env: {
			...durableObjectEnv,
			BETTER_AUTH_URL: dev ? Config.String("BETTER_AUTH_URL") : PUBLIC_AUTH_URL,
			BETTER_AUTH_ALLOWED_HOSTS: dev
				? Config.String("BETTER_AUTH_ALLOWED_HOSTS")
				: PUBLIC_AUTH_HOSTS,
			...secretEnv,
		},
	})
})

const stack = Alchemy.Stack(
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

export default Object.assign(stack.pipe(adopt(true)), {
	stackName: stack.stackName,
	state: stack.state,
	providers: stack.providers,
	secrets: stack.secrets,
})
