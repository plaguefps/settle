import { ChevronDown } from "lucide-react"
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@/frontend/components/ui/collapsible"
import { Input } from "@/frontend/components/ui/input"

/** UI for chat panel. */
export function ChatPanel() {
	return (
		<Collapsible defaultOpen={false} className="shrink-0">
			<CollapsibleTrigger className="flex w-full items-center justify-between rounded-md px-3 py-2 text-sm font-medium text-primary-foreground/90 transition-colors hover:bg-white/10">
				Chat
				<ChevronDown className="size-4 transition-transform [[data-state=open]_&]:rotate-180" />
			</CollapsibleTrigger>
			<CollapsibleContent className="px-3 pb-3">
				<Input
					placeholder="Chat coming soon…"
					disabled
					className="h-8 bg-white/90 text-sm text-foreground"
				/>
			</CollapsibleContent>
		</Collapsible>
	)
}
