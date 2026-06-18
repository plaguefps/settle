import type { UserId } from "@/shared/types/ids"
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	type ReactNode,
	type RefObject,
} from "react"

export type AnchorId = string

type AnchorGetter = () => HTMLElement | null

type AnchorRegistryContextValue = {
	registerAnchor: (id: AnchorId, getter: AnchorGetter) => void
	unregisterAnchor: (id: AnchorId) => void
	getAnchor: (id: AnchorId) => HTMLElement | null
	playerAnchorId: (userId: UserId) => AnchorId
	playerResourceCountAnchorId: (userId: UserId) => AnchorId
	resourceSlotAnchorId: (userId: UserId, resource: string) => AnchorId
	bankAnchorId: () => AnchorId
}

const AnchorRegistryContext = createContext<AnchorRegistryContextValue | null>(null)

/** Provides DOM anchor lookup for resource fly animations. */
export function AnchorRegistryProvider({ children }: { children: ReactNode }) {
	const anchorsRef = useRef(new Map<AnchorId, AnchorGetter>())

	const registerAnchor = useCallback((id: AnchorId, getter: AnchorGetter) => {
		anchorsRef.current.set(id, getter)
	}, [])

	const unregisterAnchor = useCallback((id: AnchorId) => {
		anchorsRef.current.delete(id)
	}, [])

	const getAnchor = useCallback((id: AnchorId) => {
		return anchorsRef.current.get(id)?.() ?? null
	}, [])

	const value = useMemo<AnchorRegistryContextValue>(
		() => ({
			registerAnchor,
			unregisterAnchor,
			getAnchor,
			playerAnchorId: userId => `player:${userId}`,
			playerResourceCountAnchorId: userId => `player:${userId}:resource-count`,
			resourceSlotAnchorId: (userId, resource) => `player:${userId}:resource:${resource}`,
			bankAnchorId: () => "bank",
		}),
		[registerAnchor, unregisterAnchor, getAnchor],
	)

	return <AnchorRegistryContext.Provider value={value}>{children}</AnchorRegistryContext.Provider>
}

export function useAnchorRegistry(): AnchorRegistryContextValue {
	const ctx = useContext(AnchorRegistryContext)
	if (!ctx) throw new Error("useAnchorRegistry must be used within AnchorRegistryProvider")
	return ctx
}

/** Register a DOM element as an animation anchor. */
export function useAnimationAnchor(id: AnchorId, ref: RefObject<HTMLElement | null>): void {
	const { registerAnchor, unregisterAnchor } = useAnchorRegistry()

	useEffect(() => {
		registerAnchor(id, () => ref.current)
		return () => unregisterAnchor(id)
	}, [id, ref, registerAnchor, unregisterAnchor])
}
