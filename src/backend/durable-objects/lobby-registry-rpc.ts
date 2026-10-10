import type { LobbyRegistryRpc } from "@/backend/durable-objects/lobby-registry-rpc-types"
import { toRpcAsync } from "alchemy/Cloudflare/Bridge"

export function lobbyRegistryRpc(namespace: Env["LOBBY_REGISTRY"]) {
	return toRpcAsync<LobbyRegistryRpc>(namespace.getByName("global"))
}
