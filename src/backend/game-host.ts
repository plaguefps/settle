import { Stage } from "alchemy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
// Relative imports: `alchemy dev` loads this module with Bun's tsconfig override,
// which does not apply the project's `@/` paths.
import { LobbyRegistry, LobbyRegistryLive } from "./durable-objects/lobby-registry"
import { UserSession, UserSessionLive } from "./durable-objects/user-session"

const isPullRequestStage = (stage: string) => /^pr-\d+$/.test(stage)

/**
 * Effect worker that hosts Settle's Alchemy Durable Objects.
 * The TanStack Start site stays on {@link Cloudflare.Website.Vite} and binds here.
 * Pull-request stages get their own script name so a preview deploy does not
 * upload the production host.
 */
export default class GameHost extends Cloudflare.Worker<GameHost>()(
	"GameHost",
	Effect.gen(function* () {
		const stage = yield* Stage
		const pullRequest = isPullRequestStage(stage)
		return {
			main: import.meta.url,
			name: pullRequest ? `settle-game-${stage}` : "settle-game",
			compatibility: {
				date: "2026-07-13",
				flags: ["nodejs_compat"],
			},
			workersDev: false,
		}
	}),
	Effect.gen(function* () {
		yield* LobbyRegistry
		yield* UserSession
		return {
			fetch: Effect.succeed(HttpServerResponse.text("settle-game-host")),
		}
	}).pipe(Effect.provide(Layer.mergeAll(LobbyRegistryLive, UserSessionLive))),
) {}
