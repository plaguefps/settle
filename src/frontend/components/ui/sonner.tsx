import type { CSSProperties } from "react"
import {
	CircleCheckIcon,
	InfoIcon,
	Loader2Icon,
	OctagonXIcon,
	TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

function Toaster({ ...props }: ToasterProps) {
	return (
		<Sonner
			theme="dark"
			className="toaster group"
			icons={{
				success: <CircleCheckIcon className="size-4" />,
				info: <InfoIcon className="size-4" />,
				warning: <TriangleAlertIcon className="size-4" />,
				error: <OctagonXIcon className="size-4" />,
				loading: <Loader2Icon className="size-4 animate-spin" />,
			}}
			style={
				{
					"--normal-bg": "var(--popover)",
					"--normal-text": "var(--popover-foreground)",
					"--normal-border": "var(--border)",
					"--border-radius": "var(--radius)",
					"--success-bg": "color-mix(in oklch, var(--success) 14%, var(--popover))",
					"--success-border": "color-mix(in oklch, var(--success) 45%, var(--border))",
					"--success-text": "var(--foreground)",
					"--error-bg": "color-mix(in oklch, var(--destructive) 14%, var(--popover))",
					"--error-border": "color-mix(in oklch, var(--destructive) 45%, var(--border))",
					"--error-text": "var(--foreground)",
					"--warning-bg": "color-mix(in oklch, var(--warning) 18%, var(--popover))",
					"--warning-border": "color-mix(in oklch, var(--warning) 50%, var(--border))",
					"--warning-text": "var(--foreground)",
					"--info-bg": "color-mix(in oklch, var(--primary) 12%, var(--popover))",
					"--info-border": "color-mix(in oklch, var(--primary) 40%, var(--border))",
					"--info-text": "var(--foreground)",
				} as CSSProperties
			}
			toastOptions={{
				classNames: {
					toast:
						"group toast cn-toast group-[.toaster]:bg-popover group-[.toaster]:text-popover-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
					description: "group-[.toast]:text-muted-foreground",
					success:
						"!border-[var(--success-border)] !bg-[var(--success-bg)] !text-[var(--success-text)] [&_[data-icon]]:!text-success",
					error:
						"!border-[var(--error-border)] !bg-[var(--error-bg)] !text-[var(--error-text)] [&_[data-icon]]:!text-destructive",
					warning:
						"!border-[var(--warning-border)] !bg-[var(--warning-bg)] !text-[var(--warning-text)] [&_[data-icon]]:!text-warning",
					info: "!border-[var(--info-border)] !bg-[var(--info-bg)] !text-[var(--info-text)] [&_[data-icon]]:!text-primary",
					actionButton:
						"group-[.toast]:!bg-primary group-[.toast]:!text-primary-foreground group-[.toast]:hover:!bg-primary/80",
					cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
					closeButton:
						"group-[.toast]:border-border group-[.toast]:bg-background group-[.toast]:text-foreground group-[.toast]:hover:bg-muted",
				},
			}}
			{...props}
		/>
	)
}

export { Toaster }
