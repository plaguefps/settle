import * as Alchemy from "alchemy"
import { Stage } from "alchemy"
import { adopt } from "alchemy/AdoptPolicy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as GitHub from "alchemy/GitHub"
import * as Output from "alchemy/Output"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

const SCRIPT_NAME = "settle"
const WORKERS_DEV_SUBDOMAIN = "plague"
const PUBLIC_AUTH_URL = `https://${SCRIPT_NAME}.${WORKERS_DEV_SUBDOMAIN}.workers.dev`
const PUBLIC_AUTH_HOSTS = `${SCRIPT_NAME}.${WORKERS_DEV_SUBDOMAIN}.workers.dev,*.${WORKERS_DEV_SUBDOMAIN}.workers.dev`

const isDevStage = (stage: string) => stage === "dev" || stage.startsWith("dev_")

/** CI preview stages (`pr-42`). These must not publish the production script. */
const isPullRequestStage = (stage: string) => /^pr-\d+$/.test(stage)

/**
 * Stable Preview URL Alchemy publishes for `preview: { of: "settle", name: stage }`:
 * `https://<stage>-settle.<subdomain>.workers.dev`.
 */
const previewAuthUrl = (stage: string) =>
	`https://${stage}-${SCRIPT_NAME}.${WORKERS_DEV_SUBDOMAIN}.workers.dev`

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
	const pullRequest = isPullRequestStage(stage)
	// Vite bakes `import.meta.env.BETTER_AUTH_URL` from the process at build time.
	// Pull-request Previews must not inherit the production origin.
	if (pullRequest) {
		process.env.BETTER_AUTH_URL = previewAuthUrl(stage)
	} else if (!dev && process.env.BETTER_AUTH_URL === undefined) {
		process.env.BETTER_AUTH_URL = PUBLIC_AUTH_URL
	}
	const authUrl = pullRequest ? previewAuthUrl(stage) : PUBLIC_AUTH_URL
	const authHosts = pullRequest
		? `${new URL(authUrl).host},${PUBLIC_AUTH_HOSTS}`
		: PUBLIC_AUTH_HOSTS
	return yield* Cloudflare.Website.Vite("Website", {
		// `name` and `workersDev` belong to the parent script. A Preview of
		// `settle` gets its own workers.dev host and Durable Object storage.
		...(pullRequest
			? {
					preview: {
						of: SCRIPT_NAME,
						name: stage,
						...(process.env.GITHUB_SHA ? { tag: process.env.GITHUB_SHA } : {}),
						...(process.env.PULL_REQUEST
							? { message: `Pull request #${process.env.PULL_REQUEST}` }
							: {}),
					},
				}
			: {
					name: SCRIPT_NAME,
					workersDev: {
						enabled: true,
						previewsEnabled: true,
					},
				}),
		main: "src/backend/server.ts",
		compatibility: {
			date: "2026-07-13",
			flags: ["nodejs_compat"],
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
			BETTER_AUTH_URL: dev ? Config.String("BETTER_AUTH_URL") : authUrl,
			BETTER_AUTH_ALLOWED_HOSTS: dev ? Config.String("BETTER_AUTH_ALLOWED_HOSTS") : authHosts,
			...secretEnv,
		},
	})
})

const stack = Alchemy.Stack(
	"settle",
	{
		providers: Layer.mergeAll(Cloudflare.providers(), GitHub.providers()),
		state: Cloudflare.state(),
		secrets: ({ stage }) =>
			stage === "dev" || stage.startsWith("dev_")
				? Alchemy.Secrets.DotEnv({ path: ".dev.vars" })
				: [],
	},
	Effect.gen(function* () {
		const website = yield* Website
		if (process.env.PULL_REQUEST) {
			yield* GitHub.Comment("preview-comment", {
				owner: "PlagueFPS",
				repository: "settle",
				issueNumber: Number(process.env.PULL_REQUEST),
				body: Output.interpolate`
					## Preview Deployed

					**URL:** ${website.url}

					Built from commit ${process.env.GITHUB_SHA?.slice(0, 7)}

					---
					_This comment updates automatically with each push._
				`,
			})
		}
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
