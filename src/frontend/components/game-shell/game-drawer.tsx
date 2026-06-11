import type { ReactNode } from "react"
import { MessageSquare, ScrollText } from "lucide-react"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/frontend/components/ui/sheet"
import { cn } from "@/shared/lib/utils"

export type GameDrawerTab = "log" | "chat" | null

type GameDrawerProps = {
	openTab: GameDrawerTab
	onClose: () => void
	logContent?: ReactNode
	chatContent: ReactNode
}

/** Slide-over panel for game log and chat. */
export function GameDrawer({ openTab, onClose, logContent, chatContent }: GameDrawerProps) {
	return (
		<Sheet open={openTab !== null} onOpenChange={open => !open && onClose()}>
			<SheetContent
				side="right"
				className={cn(
					"w-full max-w-md border-l border-white/10 bg-game-rail p-0 text-primary-foreground shadow-2xl",
					"[&_[data-slot=sheet-close]]:text-primary-foreground/80",
				)}
			>
				<SheetHeader className="border-b border-white/10 px-4 py-3">
					<SheetTitle className="flex items-center gap-2 text-sm font-semibold text-primary-foreground">
						{openTab === "log" ? (
							<>
								<ScrollText className="size-4" /> Game Log
							</>
						) : (
							<>
								<MessageSquare className="size-4" /> Chat
							</>
						)}
					</SheetTitle>
				</SheetHeader>
				<div className="min-h-0 flex-1 overflow-hidden p-3">
					{openTab === "log" ? logContent : chatContent}
				</div>
			</SheetContent>
		</Sheet>
	)
}
