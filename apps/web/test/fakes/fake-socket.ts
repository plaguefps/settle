import type * as Socket from "effect/socket/Socket"
import { Array, Option } from "effect"

type Listener = (event: Socket.WebSocketEvent) => void

type EventName = "open" | "message" | "error" | "close"

/** What the far end of the connection learns from the page. */
type FarEnd = {
	readonly sent: (data: Parameters<Socket.WebSocketLike["send"]>[0]) => void
	readonly closed: (code: number) => void
}

const nobody: FarEnd = { sent: () => {}, closed: () => {} }

/**
 * A browser WebSocket. The test plays the room's side of the connection, or gives a `farEnd` that
 * hears what the page does.
 */
export const fakeSocket = (farEnd: FarEnd = nobody) => {
	const listeners: Record<EventName, Array<Listener>> = {
		open: [],
		message: [],
		error: [],
		close: [],
	}

	const state = {
		readyState: 0,
		url: Option.none<string>(),
		sent: Array.empty<unknown>(),
		closedWith: Option.none<number>(),
	}

	const emit = (type: EventName, event: Socket.WebSocketEvent) => {
		for (const listener of listeners[type]) listener(event)
	}

	const socket: Socket.WebSocketLike = {
		get readyState() {
			return state.readyState
		},
		addEventListener: (type, listener) => {
			listeners[type].push(listener)
		},
		removeEventListener: (type, listener) => {
			listeners[type] = Array.filter(listeners[type], other => other !== listener)
		},
		close: code => {
			state.closedWith = Option.some(code ?? 1005)
			state.readyState = 3
			farEnd.closed(code ?? 1005)
		},
		send: data => {
			state.sent.push(data)
			farEnd.sent(data)
		},
	}

	return {
		socket,
		state,
		listening: () => listeners.open.length > 0,
		open: () => {
			state.readyState = 1
			emit("open", {})
		},
		message: (data: string | ArrayBuffer) => emit("message", { data }),
		fail: () => emit("error", { type: "error" }),
		closeFromRoom: (code: number, reason: string) => {
			state.readyState = 3
			emit("close", { code, reason })
		},
	}
}

export type FakeSocket = ReturnType<typeof fakeSocket>
