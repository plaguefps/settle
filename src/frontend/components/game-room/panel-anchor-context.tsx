import { createContext, useContext, type RefObject } from "react"

export const PanelAnchorRefsContext = createContext<RefObject<
	Map<string, HTMLDivElement | null>
> | null>(null)

/** Player panel DOM refs for Pixi resource-flight animations. */
export function usePanelAnchorRefs() {
	return useContext(PanelAnchorRefsContext)
}
