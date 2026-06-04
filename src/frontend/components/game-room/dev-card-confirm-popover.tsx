import type { DevCardType } from "@/shared/game/types"
import type { ReactElement } from "react"
import { Button } from "@/frontend/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/frontend/components/ui/popover"
import { DEV_CARD_INFO } from "@/shared/game/dev-cards"

type DevCardConfirmPopoverProps = {
	cardType: DevCardType
	onConfirm: () => void
	onCancel: () => void
	children: ReactElement
}

/** UI for dev card confirm popover. */
export function DevCardConfirmPopover({
	cardType,
	onConfirm,
	onCancel,
	children,
}: DevCardConfirmPopoverProps) {
	const { name, description } = DEV_CARD_INFO[cardType]

	return (
		<Popover
			open
			onOpenChange={next => {
				if (!next) onCancel()
			}}
		>
			<PopoverTrigger render={children} />
			<PopoverContent className="w-64 space-y-3" align="start" side="top">
				<div>
					<p className="font-semibold">{name}</p>
					<p className="text-sm text-muted-foreground">{description}</p>
				</div>
				<div className="flex gap-2">
					<Button type="button" size="sm" className="flex-1" onClick={onConfirm}>
						Play
					</Button>
					<Button type="button" size="sm" variant="outline" className="flex-1" onClick={onCancel}>
						Cancel
					</Button>
				</div>
			</PopoverContent>
		</Popover>
	)
}
