import { Settings } from "lucide-react"
import { useRoomMenu } from "@/frontend/components/game-room/room-menu-context"
import { Button } from "@/frontend/components/ui/button"
import { cn } from "@/shared/lib/utils"

type RoomMenuButtonProps = {
	className?: string
	size?: "icon" | "icon-sm" | "default"
	variant?: "ghost" | "outline" | "default"
}

/** Opens the room menu modal. */
export function RoomMenuButton({
	className,
	size = "icon-sm",
	variant = "ghost",
}: RoomMenuButtonProps) {
	const { setOpen } = useRoomMenu()

	return (
		<Button
			type="button"
			variant={variant}
			size={size}
			className={cn(className)}
			aria-label="Open settings"
			title="Settings (Shift+?)"
			onClick={() => setOpen(true)}
		>
			<Settings className="size-4" />
		</Button>
	)
}
