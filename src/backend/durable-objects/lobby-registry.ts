import type { LobbyRegistryRpc } from "@/backend/durable-objects/lobby-registry-rpc-types"
import type { PublicRoom, RegisterRoomBody, UnregisterRoomBody } from "@/shared/game/protocol"
import * as Cloudflare from "alchemy/Cloudflare"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/durable-sqlite"
import * as Effect from "effect/Effect"
import { registryRoom } from "@/backend/db/lobby-registry/schema"
import { registryRowsToPublicRooms } from "@/backend/durable-objects/public-room-list"
import { encodeLobbySocketMessage } from "@/shared/game/protocol/lobby-socket"

type LobbyRegistryShape = LobbyRegistryRpc & Cloudflare.DurableObjectShape

/**
 * Global lobby listing. Hosted by the Effect worker so Alchemy can inject the
 * Durable Object bridge. The TanStack Start worker binds this class cross-script.
 *
 * `transferredFrom: "Website"` moves the SQLite namespace off the Vite worker
 * that used to export the Agents `LobbyRegistry` class.
 */
export class LobbyRegistry extends Cloudflare.DurableObject<LobbyRegistry, LobbyRegistryShape>()(
	"LobbyRegistry",
	{
		transferredFrom: "Website",
	},
) {}

const lobbyRegistryImpl = Effect.gen(function* () {
	const migrations = yield* Cloudflare.SqlMigrations("./src/backend/db/lobby-registry/drizzle")
	const state = yield* Cloudflare.DurableObjectState

	return Effect.gen(function* () {
		yield* migrations.apply().pipe(Effect.orDie)
		const db = drizzle(state.raw.storage)

		const readRooms = (): PublicRoom[] =>
			registryRowsToPublicRooms(db.select().from(registryRoom).all())

		const publish = () =>
			Effect.gen(function* () {
				const rooms = readRooms()
				const payload = encodeLobbySocketMessage({ rooms })
				for (const socket of yield* state.getWebSockets()) {
					yield* socket.send(payload)
				}
			})

		return {
			register: (body: RegisterRoomBody) =>
				Effect.gen(function* () {
					if (body.playerCount < 1) {
						db.delete(registryRoom).where(eq(registryRoom.roomId, body.roomId)).run()
					} else {
						const updatedAt = Date.now()
						db.insert(registryRoom)
							.values({
								roomId: body.roomId,
								name: body.name,
								hostName: body.hostName,
								playerCount: body.playerCount,
								maxPlayers: body.maxPlayers,
								settings: body.settings,
								updatedAt,
							})
							.onConflictDoUpdate({
								target: registryRoom.roomId,
								set: {
									name: body.name,
									hostName: body.hostName,
									playerCount: body.playerCount,
									maxPlayers: body.maxPlayers,
									settings: body.settings,
									updatedAt,
								},
							})
							.run()
					}
					yield* publish()
				}),
			unregister: (body: UnregisterRoomBody) =>
				Effect.gen(function* () {
					db.delete(registryRoom).where(eq(registryRoom.roomId, body.roomId)).run()
					yield* publish()
				}),
			listRooms: () => Effect.sync(readRooms),
			fetch: Effect.gen(function* () {
				const [response, socket] = yield* Cloudflare.upgrade()
				yield* socket.send(encodeLobbySocketMessage({ rooms: readRooms() }))
				return response
			}),
			webSocketMessage: () => Effect.void,
			webSocketClose: (socket: Cloudflare.WebSocket, code: number, reason: string) =>
				socket.close(code, reason),
			webSocketError: () => Effect.void,
		}
	})
})

export const LobbyRegistryLive = LobbyRegistry.make(lobbyRegistryImpl)
