import { createContext, useContext, type ReactNode } from "react"

type RoomActionFeedback = {
	readonly actionHint: string | null
}

const RoomActionFeedbackContext = createContext<RoomActionFeedback | null>(null)

type RoomActionFeedbackProviderProps = RoomActionFeedback & {
	children: ReactNode
}

/** Supplies ephemeral inline feedback for invalid player actions. */
export function RoomActionFeedbackProvider({
	actionHint,
	children,
}: RoomActionFeedbackProviderProps) {
	return (
		<RoomActionFeedbackContext.Provider value={{ actionHint }}>
			{children}
		</RoomActionFeedbackContext.Provider>
	)
}

/** Reads the current room action hint from context. */
export function useRoomActionFeedback(): RoomActionFeedback {
	const value = useContext(RoomActionFeedbackContext)
	if (!value) {
		return { actionHint: null }
	}
	return value
}
