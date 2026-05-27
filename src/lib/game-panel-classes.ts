import { cva } from "class-variance-authority"

export const gamePanelVariants = cva("rounded-lg border text-primary-foreground", {
	variants: {
		variant: {
			default:
				"border-game-gold-muted/50 bg-gradient-to-b from-game-panel to-game-panel/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_4px_16px_rgba(0,0,0,0.35)]",
			inset:
				"border-game-gold-muted/35 bg-game-panel/90 shadow-[inset_0_2px_8px_rgba(0,0,0,0.25),inset_0_1px_0_rgba(255,255,255,0.06)]",
			elevated:
				"border-game-gold-muted/60 bg-gradient-to-b from-game-panel to-game-panel/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_6px_20px_rgba(0,0,0,0.4)]",
			compact:
				"border-game-gold-muted/40 bg-game-panel/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_8px_rgba(0,0,0,0.25)]",
		},
	},
	defaultVariants: {
		variant: "default",
	},
})
