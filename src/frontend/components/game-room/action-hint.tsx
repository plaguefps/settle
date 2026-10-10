type ActionHintProps = {
	message: string | null
	className?: string
}

export function ActionHint({ message, className }: ActionHintProps) {
	if (!message) return null

	return (
		<p
			role="status"
			aria-live="polite"
			className={className ?? "text-center text-xs text-muted-foreground"}
		>
			{message}
		</p>
	)
}
