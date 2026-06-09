import type { ResourceHand } from "@/shared/game/types"
import { createContext, useContext, type ReactNode } from "react"

export type DisplayHandValue = {
	displayHand: ResourceHand
	serverHand: ResourceHand
}

const DisplayHandContext = createContext<DisplayHandValue | null>(null)

export function DisplayHandProvider({
	value,
	children,
}: {
	value: DisplayHandValue
	children: ReactNode
}) {
	return <DisplayHandContext.Provider value={value}>{children}</DisplayHandContext.Provider>
}

export function useDisplayHandContext(): DisplayHandValue {
	const ctx = useContext(DisplayHandContext)
	if (!ctx) throw new Error("useDisplayHandContext must be used within DisplayHandProvider")
	return ctx
}
