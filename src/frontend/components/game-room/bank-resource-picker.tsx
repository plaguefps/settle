import { ResourceIcon } from "@/frontend/components/game/icons"
import { Button } from "@/frontend/components/ui/button"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"
import { cn } from "@/shared/lib/utils"

/** Bank resource picker props. */
export type BankResourcePickerProps = {
	bankStock?: ResourceHand
	selectedCounts?: ResourceHand
	onPick: (resource: Resource) => void
	disabled?: (resource: Resource) => boolean
	showBankCounts?: boolean
	iconSize?: number
	buttonClassName?: string
	useGhostButtons?: boolean
}

/** UI for bank resource picker. */
export function BankResourcePicker({
	bankStock,
	selectedCounts,
	onPick,
	disabled,
	showBankCounts = false,
	iconSize = 36,
	buttonClassName,
	useGhostButtons = false,
}: BankResourcePickerProps) {
	return (
		<div className="flex flex-wrap items-center gap-2">
			{RESOURCES.map(resource => {
				const picked = selectedCounts?.[resource] ?? 0
				const bankCount = bankStock?.[resource] ?? 0
				const isDisabled = disabled?.(resource) ?? false
				const className = cn(
					useGhostButtons
						? "relative h-auto w-auto p-1 hover:bg-muted disabled:opacity-40"
						: "rounded-lg p-1 transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40",
					picked > 0 && "ring-2 ring-primary",
					buttonClassName,
				)

				if (useGhostButtons) {
					return (
						<Button
							key={resource}
							type="button"
							variant="ghost"
							size="icon"
							disabled={isDisabled}
							className={className}
							onClick={() => onPick(resource)}
							aria-label={`Select ${resource}`}
						>
							<ResourceIcon resource={resource} size={iconSize} />
							{showBankCounts && (
								<span className="absolute -right-0.5 -bottom-0.5 rounded bg-foreground/80 px-1 text-[10px] text-background">
									{bankCount}
								</span>
							)}
						</Button>
					)
				}

				return (
					<Button
						key={resource}
						type="button"
						variant="ghost"
						size="icon"
						disabled={isDisabled}
						className={cn("relative", className)}
						onClick={() => onPick(resource)}
						aria-label={`Select ${resource}`}
					>
						<ResourceIcon resource={resource} size={iconSize} />
						{showBankCounts && bankStock && (
							<span className="absolute -right-0.5 -bottom-0.5 rounded bg-foreground/80 px-1 text-[10px] text-background">
								{bankCount}
							</span>
						)}
					</Button>
				)
			})}
		</div>
	)
}
