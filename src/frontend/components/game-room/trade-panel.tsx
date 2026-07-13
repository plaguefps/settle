import { Landmark, Users, X } from "lucide-react"
import { Button } from "@/frontend/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/frontend/components/ui/tooltip"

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
		<div className="game-chrome-surface flex shrink-0 items-center justify-between gap-4 rounded-xl px-3 py-2">
			<p className="text-sm font-medium text-game-chrome-foreground">
				{counterMode
					? "Counter-offer — send to active player"
					: "Build your trade, then choose bank or players"}
			</p>
			<div className="flex items-center gap-2">
				{showBank && (
					<Tooltip>
						<TooltipTrigger
							render={
								<Button
									type="button"
									size="icon"
									variant="secondary"
									className="size-11"
									disabled={!bankEnabled}
									onClick={onBank}
								/>
							}
						>
							<Landmark className="size-6" />
						</TooltipTrigger>
						<TooltipContent>Trade with bank</TooltipContent>
					</Tooltip>
				)}
				<Tooltip>
					<TooltipTrigger
						render={
							<Button
								type="button"
								size="icon"
								variant="secondary"
								className="size-11"
								disabled={!playersEnabled}
								onClick={onPlayers}
							/>
						}
					>
						<Users className="size-6" />
					</TooltipTrigger>
					<TooltipContent>Offer to players</TooltipContent>
				</Tooltip>
				<Tooltip>
					<TooltipTrigger
						render={<Button type="button" size="icon" variant="ghost" onClick={onCancel} />}
					>
						<X className="size-5" />
					</TooltipTrigger>
					<TooltipContent>Cancel trade</TooltipContent>
				</Tooltip>
			</div>
		</div>
	)
}
