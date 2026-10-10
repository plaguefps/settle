import type { GameRoomRpc } from "./game-room-rpc-types"
import { toRpcAsync } from "alchemy/Cloudflare/Bridge"

export function gameRoomRpc(namespace: Env["GAME_ROOM"], roomId: string) {
	return toRpcAsync<GameRoomRpc>(namespace.getByName(roomId))
}
