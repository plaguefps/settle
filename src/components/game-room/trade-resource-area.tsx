import type { GamePublicState } from "@/game/protocol/messages"
import { ArrowDown, ArrowUp, Users } from "lucide-react"
import { ResourceClickRow } from "@/components/game-room/resource-click-row"
import { MysteryCardIcon, ResourceIcon } from "@/components/game/icons"
import { bankTradeReceiveCredits, getPlayerPortAccess, sumHand } from "@/game/rules/trade"
import { RESOURCES, emptyHand, type Resource, type ResourceHand } from "@/game/types"
import { cn } from "@/lib/utils"

export type TradeRow = "give" | "receive"

type TradeResourceAreaProps = {
	publicState: GamePublicState
	userId: string
	hand: ResourceHand
	give: ResourceHand
	receive: ResourceHand
	offerAny: boolean
	requestAny: boolean
	activeRow: TradeRow
	onActiveRowChange: (row: TradeRow) => void
	onPaletteClick: (resource: Resource) => void
	onMysteryGive: () => void
	onMysteryRequest: () => void
	onRemoveFromGive: (resource: Resource) => void
	onRemoveFromReceive: (resource: Resource) => void
}

export function computeBankTradeValidity(
	publicState: GamePublicState,
	userId: string,
	hand: ResourceHand,
	give: ResourceHand,
	receive: ResourceHand,
): boolean {
	if (sumHand(give) <= 0 || sumHand(receive) <= 0) return false
	const access = getPlayerPortAccess(publicState, userId)
	const credits = bankTradeReceiveCredits(give, access)
	if (!credits.ok || credits.credits !== sumHand(receive)) return false
	for (const r of RESOURCES) {
		const need = receive[r] ?? 0
		if (need > (publicState.bankStock[r] ?? 0)) return false
	}
	return RESOURCES.every(r => (give[r] ?? 0) <= (hand[r] ?? 0))
}

export function TradeResourceArea({
	publicState,
	userId,
	hand,
	give,
	receive,
	offerAny,
	requestAny,
	activeRow,
	onActiveRowChange,
	onPaletteClick,
	onMysteryGive,
	onMysteryRequest,
	onRemoveFromGive,
	onRemoveFromReceive,
}: TradeResourceAreaProps) {
	const handDisplay = Object.fromEntries(
		RESOURCES.map(r => [r, (hand[r] ?? 0) - (give[r] ?? 0)]),
	) as ResourceHand

	const access = getPlayerPortAccess(publicState, userId)
	const creditsResult = bankTradeReceiveCredits(give, access)
	const earnedCredits = creditsResult.ok ? creditsResult.credits : 0
	const receiveTotal = sumHand(receive)

	return (
		<div className="flex min-w-0 flex-1 flex-col gap-2">
			<div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-2">
				{RESOURCES.map(r => {
					const inHand = handDisplay[r] ?? 0
					const bankLeft = publicState.bankStock[r] ?? 0
					const canAddGive = activeRow === "give" && inHand > 0
					const canAddReceive = activeRow === "receive" && bankLeft > 0
					const disabled =
						activeRow === "give" ? !canAddGive : activeRow === "receive" ? !canAddReceive : true
					return (
						<button
							key={r}
							type="button"
							disabled={disabled}
							className="rounded-lg p-1 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
							onClick={() => onPaletteClick(r)}
						>
							<ResourceIcon resource={r} count={inHand > 0 ? inHand : bankLeft} size={36} />
						</button>
					)
				})}
				<button
					type="button"
					className={cn(
						"rounded-lg border border-dashed p-1 transition-colors",
						offerAny ? "border-primary bg-primary/20" : "border-white/20 hover:bg-white/10",
					)}
					onClick={onMysteryGive}
					title="Offer anything"
				>
					<MysteryCardIcon size={36} />
				</button>
				<button
					type="button"
					className={cn(
						"rounded-lg border border-dashed p-1 transition-colors",
						requestAny ? "border-primary bg-primary/20" : "border-white/20 hover:bg-white/10",
					)}
					onClick={onMysteryRequest}
					title="Request anything"
				>
					<MysteryCardIcon size={36} />
				</button>
			</div>

			<button
				type="button"
				className={cn(
					"flex min-h-12 flex-wrap items-center gap-3 rounded-md border px-2 py-2 text-left transition-colors",
					activeRow === "receive"
						? "border-emerald-500/50 bg-emerald-500/10"
						: "border-white/10 bg-white/5",
				)}
				onClick={() => onActiveRowChange("receive")}
			>
				<Users className="size-5 shrink-0 text-emerald-400" />
				<ArrowDown className="size-6 shrink-0 text-emerald-500" strokeWidth={3} />
				{requestAny ? (
					<MysteryCardIcon size={40} />
				) : (
					<ResourceClickRow
						counts={receive}
						onResourceClick={onRemoveFromReceive}
						emptyMessage="Select resources to receive"
						variant="selected"
					/>
				)}
			</button>

			<button
				type="button"
				className={cn(
					"flex min-h-12 flex-wrap items-center gap-3 rounded-md border px-2 py-2 text-left transition-colors",
					activeRow === "give" ? "border-red-500/50 bg-red-500/10" : "border-white/10 bg-white/5",
				)}
				onClick={() => onActiveRowChange("give")}
			>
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
					<ResourceClickRow
						counts={give}
						onResourceClick={onRemoveFromGive}
						emptyMessage="Select resources to give"
						variant="selected"
					/>
				)}
			</button>

			<p className="text-xs text-muted-foreground">
				Bank credits: {earnedCredits}/{receiveTotal || "—"}
			</p>
		</div>
	)
}

export function emptyTradeHand(): ResourceHand {
	return emptyHand()
}
