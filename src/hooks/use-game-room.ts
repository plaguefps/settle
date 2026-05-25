import type { WireError } from "@/errors/serialize"
import type {
	GamePublicState,
	GameAction,
	PlayerPrivateState,
	RoomView,
} from "@/game/protocol/messages"
import type { GameRoom, GameRoomSyncedState } from "@/server/durable-objects/game-room"
import { useAgent } from "agents/react"
import { Result } from "better-result"
import { useCallback, useEffect, useRef, useState } from "react"
import { wireErrorFromRpc } from "@/errors/serialize"

async function roomRpc<T>(fn: () => Promise<T>): Promise<Result<T, WireError>> {
	return Result.tryPromise({
		try: fn,
		catch: error => wireErrorFromRpc(error),
	})
}

export function useGameRoom(roomId: string, userId: string) {
	const [publicState, setPublicState] = useState<GamePublicState | null>(null)
	const [privateState, setPrivateState] = useState<PlayerPrivateState | null>(null)
	const [connected, setConnected] = useState(false)
	const [lastError, setLastError] = useState<WireError | null>(null)
	const reconnectTokenRef = useRef(crypto.randomUUID())
	const skipRevisionFetchRef = useRef(false)
	const fetchViewRef = useRef<(() => Promise<void>) | null>(null)

	const applyView = useCallback((view: RoomView) => {
		setPublicState(view.public)
		setPrivateState(view.private)
	}, [])

	const agent = useAgent<GameRoom, GameRoomSyncedState>({
		agent: "GameRoom",
		name: roomId,
		query: async () => ({ token: reconnectTokenRef.current }),
		onOpen: () => setConnected(true),
		onClose: () => setConnected(false),
		onStateUpdate: () => {
			if (skipRevisionFetchRef.current) {
				skipRevisionFetchRef.current = false
				return
			}
			void fetchViewRef.current?.()
		},
	})

	const fetchView = useCallback(async () => {
		if (!connected) return
		const viewResult = await roomRpc(() => agent.stub.getRoomView())
		if (Result.isError(viewResult)) {
			setLastError(viewResult.error)
			return
		}
		applyView(viewResult.value)
	}, [agent, applyView, connected])

	fetchViewRef.current = fetchView

	useEffect(() => {
		if (!userId || !roomId || !connected) return
		void fetchView()
	}, [userId, roomId, connected, fetchView])

	const sendAction = useCallback(
		async (action: GameAction): Promise<boolean> => {
			const viewResult = await roomRpc(() => agent.stub.applyGameAction(action))
			if (Result.isError(viewResult)) {
				setLastError(viewResult.error)
				return false
			}
			skipRevisionFetchRef.current = true
			applyView(viewResult.value)
			setLastError(null)
			return true
		},
		[agent, applyView],
	)

	return { publicState, privateState, connected, lastError, sendAction }
}
