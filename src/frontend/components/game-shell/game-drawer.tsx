import type { ReactNode } from "react"
import { MessageSquare, ScrollText, X } from "lucide-react"
import { motion, AnimatePresence } from "motion/react"
import { Button } from "@/frontend/components/ui/button"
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
		<AnimatePresence>
			{openTab && (
				<>
					<motion.button
						type="button"
						className="fixed inset-0 z-40 bg-black/40"
						initial={{ opacity: 0 }}
						animate={{ opacity: 1 }}
						exit={{ opacity: 0 }}
						onClick={onClose}
						aria-label="Close panel"
					/>
					<motion.aside
						className="fixed top-0 right-0 z-50 flex h-full w-full max-w-md flex-col border-l border-white/10 bg-game-rail shadow-2xl"
						initial={{ x: "100%" }}
						animate={{ x: 0 }}
						exit={{ x: "100%" }}
						transition={{ type: "spring", stiffness: 380, damping: 36 }}
					>
						<div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
							<div className="flex items-center gap-2 text-sm font-semibold text-primary-foreground">
								{openTab === "log" ? (
									<>
										<ScrollText className="size-4" /> Game Log
									</>
								) : (
									<>
										<MessageSquare className="size-4" /> Chat
									</>
								)}
							</div>
							<Button type="button" variant="ghost" size="icon-sm" onClick={onClose}>
								<X className="size-4" />
							</Button>
						</div>
						<div className={cn("min-h-0 flex-1 overflow-hidden p-3")}>
							{openTab === "log" ? logContent : chatContent}
						</div>
					</motion.aside>
				</>
			)}
		</AnimatePresence>
	)
}
