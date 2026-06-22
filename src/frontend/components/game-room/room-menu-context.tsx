import { useHotkey } from "@tanstack/react-hotkeys"
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react"
import { RoomMenuDialog } from "@/frontend/components/game-room/room-menu-dialog"

type RoomMenuContextValue = {
	open: boolean
	setOpen: (open: boolean) => void
	toggle: () => void
}

const RoomMenuContext = createContext<RoomMenuContextValue | null>(null)

export function RoomMenuProvider({ children }: { children: ReactNode }) {
	const [open, setOpen] = useState(false)
	const toggle = useCallback(() => {
		setOpen(current => !current)
	}, [])

	useHotkey({ key: "/", shift: true }, toggle)

	const value = useMemo(
		() => ({
			open,
			setOpen,
			toggle,
		}),
		[open, toggle],
	)

	return (
		<RoomMenuContext.Provider value={value}>
			{children}
			<RoomMenuDialog open={open} onOpenChange={setOpen} />
		</RoomMenuContext.Provider>
	)
}

export function useRoomMenu(): RoomMenuContextValue {
	const context = useContext(RoomMenuContext)
	if (!context) {
		throw new Error("useRoomMenu must be used within RoomMenuProvider")
	}
	return context
}
