import type { GameRoom } from "@/backend/durable-objects/game-room"
import type { UserSessionState } from "@/shared/game/protocol/agent-state"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { useAgent } from "agents/react"
import { useCallback, useEffect, useRef, useState } from "react"
import { usePlayerIdentity } from "@/frontend/hooks/use-player-identity"
import { parseMessage, type MessageEnvelope, type GameAction } from "@/shared/game/protocol"

/** React hook for the game room agent. */
export function useRoomSocket(roomId: string, ready = true) {
	const [publicState, setPublicState] = useState<GamePublicState | null>(null)
	const [privateState, setPrivateState] = useState<PlayerPrivateState | null>(null)
	const [connected, setConnected] = useState(false)
	const [lastError, setLastError] = useState<{ message?: string } | null>(null)
	const reconnectTokenRef = useRef(crypto.randomUUID())

	const isActive = ready && !!roomId

	useEffect(() => {
		setPublicState(null)
		setPrivateState(null)
		setLastError(null)
	}, [roomId])

	const handleMessage = useCallback((msg: MessageEnvelope) => {
		if (msg.type === "event" && msg.name === "state") {
			setPublicState(msg.payload as GamePublicState)
		}
		if (msg.type === "event" && msg.name === "private") {
			setPrivateState(msg.payload as PlayerPrivateState)
		}
	}, [])

	const agent = useAgent<GameRoom, unknown>({
		agent: "GameRoom",
		name: roomId || "pending",
		query: { token: reconnectTokenRef.current },
		startClosed: !isActive,
		onOpen: () => setConnected(true),
		onClose: () => setConnected(false),
		onMessage: event => {
			const msg = parseMessage(event.data as string)
			if (msg) handleMessage(msg)
		},
	})

	useEffect(() => {
		if (isActive) {
			agent.reconnect()
		} else {
			agent.close()
			setConnected(false)
		}
		return () => {
			agent.close()
		}
	}, [isActive, roomId, agent])

	const sendAction = useCallback(
		async (action: GameAction) => {
			if (!isActive || agent.readyState !== WebSocket.OPEN) return
			setLastError(null)
			const result = await agent.stub.playAction(action)
			if (result) setLastError(result)
		},
		[agent, isActive],
	)

	return {
		publicState,
		privateState,
		connected: isActive && connected,
		lastError,
		sendAction,
		setPublicState,
		setPrivateState,
	}
}

/** React hook for the per-user session agent. */
export function useUserSocket() {
	const { identity, isReady } = usePlayerIdentity()
	const userId = isReady && identity ? identity.userId : ""
	const isActive = isReady && !!userId

	const agent = useAgent<UserSessionState>({
		agent: "UserSession",
		name: userId || "pending",
		startClosed: !isActive,
	})

	useEffect(() => {
		if (isActive) {
			agent.reconnect()
		} else {
			agent.close()
		}
		return () => {
			agent.close()
		}
	}, [isActive, userId, agent])

	return { pendingRoom: isActive ? (agent.state?.pendingRoom ?? null) : null }
}
