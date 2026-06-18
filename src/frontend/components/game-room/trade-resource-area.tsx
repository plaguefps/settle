import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { ArrowDown, ArrowUp, Users } from "lucide-react"
import { BankResourcePicker } from "@/frontend/components/game-room/bank-resource-picker"
import { ResourceClickRow } from "@/frontend/components/game-room/resource-click-row"
import { MysteryCardIcon } from "@/frontend/components/game/icons"
import { Button } from "@/frontend/components/ui/button"
import { Separator } from "@/frontend/components/ui/separator"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/frontend/components/ui/tooltip"
import {
	bankTradeReceiveCredits,
	getPlayerPortAccess,
	sumHand,
	tradeSidesOverlap,
} from "@/shared/game/trading/trade"
import { RESOURCES, emptyHand, type Resource, type ResourceHand } from "@/shared/game/types"
import { cn } from "@/shared/lib/utils"

type TradeResourceAreaProps = {
	hand: ResourceHand
	give: ResourceHand
	receive: ResourceHand
	offerAny: boolean
	requestAny: boolean
	onReceiveClick: (resource: Resource) => void
	onHandGiveClick: (resource: Resource) => void
	onMysteryGive: () => void
	onMysteryRequest: () => void
	onRemoveFromGive: (resource: Resource) => void
	onRemoveFromReceive: (resource: Resource) => void
}

/** Computes bank trade validity. */
export function computeBankTradeValidity(
	publicState: GamePublicState,
	userId: UserId,
	hand: ResourceHand,
	give: ResourceHand,
	receive: ResourceHand,
): boolean {
	if (sumHand(give) <= 0 || sumHand(receive) <= 0) return false
	if (tradeSidesOverlap(give, receive)) return false
	const access = getPlayerPortAccess(publicState, userId)
	const credits = bankTradeReceiveCredits(give, access)
	if (!credits.ok || credits.credits !== sumHand(receive)) return false
	for (const r of RESOURCES) {
		const need = receive[r] ?? 0
		if (need > (publicState.bankStock[r] ?? 0)) return false
	}
	return RESOURCES.every(r => (give[r] ?? 0) <= (hand[r] ?? 0))
}

/** UI for trade resource area. */
export function TradeResourceArea({
	hand,
	give,
	receive,
	offerAny,
	requestAny,
	onReceiveClick,
	onHandGiveClick,
	onMysteryGive,
	onMysteryRequest,
	onRemoveFromGive,
	onRemoveFromReceive,
}: TradeResourceAreaProps) {
	const handDisplay = Object.fromEntries(
		RESOURCES.map(r => [r, (hand[r] ?? 0) - (give[r] ?? 0)]),
	) as ResourceHand

	return (
		<div className="flex min-w-0 flex-1 flex-col gap-2">
			<div className="flex flex-wrap items-center gap-2 pb-2">
				<BankResourcePicker onPick={onReceiveClick} disabled={() => requestAny} />
				<Tooltip>
					<TooltipTrigger
						render={
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className={cn(
									"size-auto rounded-lg border border-dashed p-1",
									requestAny ? "border-primary bg-primary/20" : "border-white/20 hover:bg-white/10",
								)}
								onClick={onMysteryRequest}
							/>
						}
					>
						<MysteryCardIcon size={36} />
					</TooltipTrigger>
					<TooltipContent>Request anything</TooltipContent>
				</Tooltip>
			</div>
			<Separator className="bg-white/10" />

			<div className="flex min-h-12 flex-wrap items-center gap-3 rounded-md border border-emerald-500/50 bg-emerald-500/10 px-2 py-2">
				<Users className="size-5 shrink-0 text-emerald-400" />
				<ArrowDown className="size-6 shrink-0 text-emerald-500" strokeWidth={3} />
				{requestAny ? (
					<MysteryCardIcon size={40} />
				) : (
					<ResourceClickRow
						counts={receive}
						onResourceClick={onRemoveFromReceive}
						variant="selected"
					/>
				)}
			</div>

			<div className="flex min-h-12 flex-wrap items-center gap-3 rounded-md border border-red-500/50 bg-red-500/10 px-2 py-2">
				<span
					className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground"
					aria-hidden
				>
					You
				</span>
				<ArrowUp className="size-6 shrink-0 text-red-500" strokeWidth={3} />
				{offerAny ? (
					<MysteryCardIcon size={40} />
				) : (
					<ResourceClickRow counts={give} onResourceClick={onRemoveFromGive} variant="selected" />
				)}
				<Tooltip>
					<TooltipTrigger
						render={
							<Button
								type="button"
								variant="ghost"
								size="icon"
								className={cn(
									"size-auto rounded-lg border border-dashed p-1",
									offerAny ? "border-primary bg-primary/20" : "border-white/20 hover:bg-white/10",
								)}
								onClick={onMysteryGive}
							/>
						}
					>
						<MysteryCardIcon size={36} />
					</TooltipTrigger>
					<TooltipContent>Offer anything</TooltipContent>
				</Tooltip>
			</div>

			<div className="flex min-h-12 flex-wrap items-center gap-3">
				<ResourceClickRow
					counts={handDisplay}
					onResourceClick={onHandGiveClick}
					variant="hand"
					addDisabled={offerAny}
				/>
			</div>
		</div>
	)
}

/** Empty trade hand. */
export function emptyTradeHand(): ResourceHand {
	return emptyHand()
}
