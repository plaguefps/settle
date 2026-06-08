import type { ResourceHand } from "@/shared/game/types"
import { createContext, useContext, type ReactNode } from "react"

const DisplayHandContext = createContext<ResourceHand | null>(null)

export function DisplayHandProvider({
	hand,
	children,
}: {
	hand: ResourceHand | null
	children: ReactNode
}) {
	return <DisplayHandContext.Provider value={hand}>{children}</DisplayHandContext.Provider>
}

export function useDisplayHand(fallback: ResourceHand): ResourceHand {
	const ctx = useContext(DisplayHandContext)
	return ctx ?? fallback
}
