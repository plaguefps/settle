import { Landmark, Users, X } from "lucide-react"
import { Button } from "@/frontend/components/ui/button"

type TradePanelProps = {
	bankEnabled: boolean
	playersEnabled: boolean
	showBank: boolean
	onBank: () => void
	onPlayers: () => void
	onCancel: () => void
	counterMode?: boolean
}

/** UI for trade panel. */
export function TradePanel({
	bankEnabled,
	playersEnabled,
	showBank,
	onBank,
	onPlayers,
	onCancel,
	counterMode,
}: TradePanelProps) {
	return (
		<div className="flex shrink-0 items-center justify-between gap-4 px-1 py-1">
			<p className="text-sm font-medium text-primary-foreground drop-shadow-sm">
				{counterMode
					? "Counter-offer — send to active player"
					: "Build your trade, then choose bank or players"}
			</p>
			<div className="flex items-center gap-2">
				{showBank && (
					<Button
						type="button"
						size="icon"
						variant="secondary"
						className="size-11"
						disabled={!bankEnabled}
						onClick={onBank}
						title="Trade with bank"
					>
						<Landmark className="size-6" />
					</Button>
				)}
				<Button
					type="button"
					size="icon"
					variant="secondary"
					className="size-11"
					disabled={!playersEnabled}
					onClick={onPlayers}
					title="Offer to players"
				>
					<Users className="size-6" />
				</Button>
				<Button type="button" size="icon" variant="ghost" onClick={onCancel} title="Cancel trade">
					<X className="size-5" />
				</Button>
			</div>
		</div>
	)
}
