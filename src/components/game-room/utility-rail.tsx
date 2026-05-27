import { BookOpen, Expand, Info, Settings } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

function RailButton({
	label,
	onClick,
	children,
}: {
	label: string
	onClick?: () => void
	children: React.ReactNode
}) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					className="size-10 text-primary-foreground/90 hover:bg-white/10 hover:text-game-gold hover:ring-1 hover:ring-game-gold-muted/50"
					onClick={onClick}
				>
					{children}
				</Button>
			</TooltipTrigger>
			<TooltipContent side="right">{label}</TooltipContent>
		</Tooltip>
	)
}

export function UtilityRail() {
	function toggleFullscreen() {
		if (!document.fullscreenElement) {
			document.documentElement.requestFullscreen().catch(() => {})
		} else {
			document.exitFullscreen().catch(() => {})
		}
	}

	return (
		<aside className="flex w-12 shrink-0 flex-col items-center gap-2 self-stretch border-r border-white/10 bg-game-rail py-4">
			<Dialog>
				<DialogTrigger asChild>
					<RailButton label="Settings">
						<Settings className="size-5" />
					</RailButton>
				</DialogTrigger>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Settings</DialogTitle>
					</DialogHeader>
					<p className="text-sm text-muted-foreground">Game settings coming soon.</p>
				</DialogContent>
			</Dialog>

			<Dialog>
				<DialogTrigger asChild>
					<RailButton label="Rules">
						<BookOpen className="size-5" />
					</RailButton>
				</DialogTrigger>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Rules</DialogTitle>
					</DialogHeader>
					<p className="text-sm text-muted-foreground">
						Standard Settlers of Catan rules apply. Build settlements, cities, and roads; trade
						resources; earn 10 victory points to win.
					</p>
				</DialogContent>
			</Dialog>

			<RailButton label="Fullscreen" onClick={toggleFullscreen}>
				<Expand className="size-5" />
			</RailButton>

			<Dialog>
				<DialogTrigger asChild>
					<RailButton label="About">
						<Info className="size-5" />
					</RailButton>
				</DialogTrigger>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>About Settle</DialogTitle>
					</DialogHeader>
					<p className="text-sm text-muted-foreground">
						Settle — Settlers of Catan on Cloudflare. Play with friends in real time.
					</p>
				</DialogContent>
			</Dialog>
		</aside>
	)
}
