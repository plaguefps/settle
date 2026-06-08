import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import type { FlyingResource, HexHighlight } from "@/frontend/game-animation/animation-state"
import type { DisplayHandState } from "@/frontend/game-animation/display-state"
import { createContext, useContext, type ReactNode } from "react"

export type AnimationContextValue = {
	hexHighlights: HexHighlight[]
	flyingResources: FlyingResource[]
	displayHand: DisplayHandState | null
	setBoardViewport: (el: HTMLElement | null) => void
	setBoardView: (view: BoardViewState) => void
	setViewportSize: (size: { width: number; height: number }) => void
}

const AnimationContext = createContext<AnimationContextValue | null>(null)

export function AnimationProvider({
	value,
	children,
}: {
	value: AnimationContextValue
	children: ReactNode
}) {
	return <AnimationContext.Provider value={value}>{children}</AnimationContext.Provider>
}

export function useAnimationState(): AnimationContextValue {
	const ctx = useContext(AnimationContext)
	if (!ctx) throw new Error("useAnimationState must be used within AnimationProvider")
	return ctx
}
