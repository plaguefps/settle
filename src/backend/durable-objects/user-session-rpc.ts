import type { UserSessionRpc } from "./user-session-rpc-types"
import { toRpcAsync } from "alchemy/Cloudflare/Bridge"

export function userSessionRpc(namespace: Env["USER_SESSION"], userId: string) {
	return toRpcAsync<UserSessionRpc>(namespace.getByName(userId))
}
