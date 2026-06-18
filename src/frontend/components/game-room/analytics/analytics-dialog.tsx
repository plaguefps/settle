import type { ReactNode } from "react"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/frontend/components/ui/dialog"
import { cn } from "@/shared/lib/utils"

export const ANALYTICS_DIALOG_CONTENT_CLASS =
	"flex max-h-[90vh] max-w-3xl flex-col gap-4 overflow-hidden sm:max-w-3xl"

type AnalyticsDialogProps = {
	open: boolean
	onOpenChange?: (open: boolean) => void
	title: ReactNode
	description?: ReactNode
	headerClassName?: string
	titleClassName?: string
	showCloseButton?: boolean
	contentClassName?: string
	overlayClassName?: string
	footer?: ReactNode
	children?: ReactNode
}

/** Shared dialog shell for mid-game and end-game analytics. */
export function AnalyticsDialog({
	open,
	onOpenChange,
	title,
	description,
	headerClassName,
	titleClassName,
	showCloseButton,
	contentClassName,
	overlayClassName,
	footer,
	children,
}: AnalyticsDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				showCloseButton={showCloseButton}
				className={cn(ANALYTICS_DIALOG_CONTENT_CLASS, contentClassName)}
				overlayClassName={overlayClassName}
			>
				<DialogHeader className={headerClassName}>
					<DialogTitle className={titleClassName}>{title}</DialogTitle>
					{description != null ? <DialogDescription>{description}</DialogDescription> : null}
				</DialogHeader>
				{children}
				{footer}
			</DialogContent>
		</Dialog>
	)
}
