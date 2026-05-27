import { ChevronDown } from "lucide-react"
import { GamePanel } from "@/components/game/game-panel"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"

export function ChatPanel() {
	return (
		<GamePanel variant="compact" className="shrink-0 overflow-hidden p-0">
			<Collapsible defaultOpen={false}>
				<CollapsibleTrigger className="flex w-full items-center justify-between px-3 py-2 font-game-display text-sm font-medium tracking-wide text-primary-foreground/90 transition-colors hover:bg-white/5">
					Chat
					<ChevronDown className="size-4 transition-transform [[data-state=open]_&]:rotate-180" />
				</CollapsibleTrigger>
				<CollapsibleContent className="px-3 pb-3">
					<Input
						placeholder="Chat coming soon…"
						disabled
						className="h-8 border-game-gold-muted/30 bg-game-panel/80 text-sm text-card-foreground"
					/>
				</CollapsibleContent>
			</Collapsible>
		</GamePanel>
	)
}
