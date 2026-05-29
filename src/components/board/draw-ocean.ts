import { BOARD_OCEAN } from "@/components/board/board-layout"

/** Radial ocean gradient with soft vignette. */
export function drawOceanLayer(ctx: CanvasRenderingContext2D, width: number, height: number) {
	const cx = width / 2
	const cy = height / 2
	const radius = Math.max(width, height) * 0.65

	const grad = ctx.createRadialGradient(cx, cy, radius * 0.15, cx, cy, radius)
	grad.addColorStop(0, "oklch(0.42 0.1 235)")
	grad.addColorStop(0.55, BOARD_OCEAN)
	grad.addColorStop(1, "oklch(0.22 0.06 250)")

	ctx.fillStyle = grad
	ctx.fillRect(0, 0, width, height)

	const vignette = ctx.createRadialGradient(cx, cy, radius * 0.35, cx, cy, radius * 0.95)
	vignette.addColorStop(0, "rgba(0,0,0,0)")
	vignette.addColorStop(1, "rgba(0,0,0,0.35)")
	ctx.fillStyle = vignette
	ctx.fillRect(0, 0, width, height)
}
