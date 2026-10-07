import type { LobbyRegistryRpc } from "@/backend/durable-objects/lobby-registry-rpc-types"
import { toRpcAsync } from "alchemy/Cloudflare/Bridge"

/** Typed stub for the global lobby registry, from the TanStack Start worker. */
export function lobbyRegistryRpc(namespace: Env["LOBBY_REGISTRY"]) {
	return toRpcAsync<LobbyRegistryRpc>(namespace.getByName("global"))
}
