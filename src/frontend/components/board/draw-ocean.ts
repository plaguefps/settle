/** Canvas ocean is transparent; {@link BoardArea} supplies the full-bleed gradient. */
export function clearBoardCanvas(ctx: CanvasRenderingContext2D, width: number, height: number) {
	ctx.clearRect(0, 0, width, height)
}
