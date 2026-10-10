import { fileURLToPath } from "node:url"
import { Stage } from "alchemy"
import * as Cloudflare from "alchemy/Cloudflare"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import { GameRoom, GameRoomLive } from "./durable-objects/game-room"
import { LobbyRegistry, LobbyRegistryLive } from "./durable-objects/lobby-registry"
import { UserSession, UserSessionLive } from "./durable-objects/user-session"

const tsconfigFilename = fileURLToPath(new URL("../../tsconfig.json", import.meta.url))

const isPullRequestStage = (stage: string) => /^pr-\d+$/.test(stage)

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
			env: {
				LOBBY_REGISTRY: Cloudflare.DurableObject("LobbyRegistry"),
				USER_SESSION: Cloudflare.DurableObject("UserSession"),
			},
			build: {
				input: {
					resolve: {
						tsconfigFilename,
					},
				},
			},
		}
	}),
	Effect.gen(function* () {
		yield* LobbyRegistry
		yield* UserSession
		yield* GameRoom
		return {
			fetch: Effect.succeed(HttpServerResponse.text("settle-game-host")),
		}
	}).pipe(Effect.provide(Layer.mergeAll(LobbyRegistryLive, UserSessionLive, GameRoomLive))),
) {}
