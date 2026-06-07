import type { BoardSceneTextures } from "@/frontend/components/board/pixi/asset-loader"
import type { GameAnimationEvent, PlayerPanelAnchor } from "@/frontend/components/board/pixi/types"
import type { Resource } from "@/shared/game/types"
import { Container, Graphics, Sprite, type Texture } from "pixi.js"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import { hexBitmapCenter } from "@/frontend/components/board/pixi/hex-coordinates"

const ANIM_MS = 650
const DICE_HIGHLIGHT_MS = 900

function wait(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise(resolve => {
		const id = setTimeout(resolve, ms)
		signal?.addEventListener("abort", () => {
			clearTimeout(id)
			resolve()
		})
	})
}

function panelAnchorForPlayer(
	anchors: PlayerPanelAnchor[],
	playerId: string,
	fallbackIndex: number,
	viewportWidth: number,
	viewportHeight: number,
): { x: number; y: number } {
	const found = anchors.find(a => a.playerId === playerId)
	if (found) return { x: found.x, y: found.y }
	const slots = [
		{ x: viewportWidth * 0.12, y: viewportHeight * 0.88 },
		{ x: viewportWidth * 0.88, y: viewportHeight * 0.88 },
		{ x: viewportWidth * 0.12, y: viewportHeight * 0.12 },
		{ x: viewportWidth * 0.88, y: viewportHeight * 0.12 },
	]
	return slots[fallbackIndex % slots.length] ?? { x: viewportWidth / 2, y: viewportHeight * 0.9 }
}

function resourceTexture(textures: BoardSceneTextures, resource: Resource): Texture | null {
	return textures.resources.get(resource) ?? null
}

function spawnResourceSprite(
	layer: Container,
	texture: Texture,
	x: number,
	y: number,
	scale = 0.22,
): Sprite {
	const sprite = new Sprite(texture)
	sprite.anchor.set(0.5)
	sprite.position.set(x, y)
	sprite.scale.set(scale)
	layer.addChild(sprite)
	return sprite
}

async function flySprite(
	sprite: Sprite,
	toX: number,
	toY: number,
	ms = ANIM_MS,
	signal?: AbortSignal,
): Promise<void> {
	const fromX = sprite.x
	const fromY = sprite.y
	const start = performance.now()
	return new Promise(resolve => {
		const tick = () => {
			if (signal?.aborted) {
				resolve()
				return
			}
			const t = Math.min(1, (performance.now() - start) / ms)
			const eased = 1 - (1 - t) ** 3
			sprite.x = fromX + (toX - fromX) * eased
			sprite.y = fromY + (toY - fromY) * eased
			sprite.alpha = 1 - t * 0.15
			if (t < 1) {
				requestAnimationFrame(tick)
			} else {
				resolve()
			}
		}
		requestAnimationFrame(tick)
	})
}

export type AnimationContext = {
	flightLayer: Container
	highlightLayer: Container
	textures: BoardSceneTextures
	panelAnchors: PlayerPanelAnchor[]
	viewportWidth: number
	viewportHeight: number
	worldToScreen: (bitmapX: number, bitmapY: number) => { x: number; y: number }
	signal?: AbortSignal
}

/** Plays a single board animation event in the Pixi scene. */
export async function playBoardAnimation(
	event: GameAnimationEvent,
	ctx: AnimationContext,
): Promise<void> {
	switch (event.type) {
		case "diceRolled":
			await playDiceHighlight(event.highlightedHexIds, ctx)
			break
		case "resourcesProduced":
			await playResourceProduction(event, ctx)
			break
		case "resourcesDiscarded":
			await playResourceDiscard(event, ctx)
			break
		case "tradeCompleted":
			await playTrade(event, ctx)
			break
		case "robberMoved":
			// Robber position updates via renderState; brief pause for choreography.
			await wait(280, ctx.signal)
			break
		case "resourceStolen":
			await playResourceStolen(event, ctx)
			break
		case "buildPlaced":
			await wait(220, ctx.signal)
			break
		case "turnChanged":
			await wait(120, ctx.signal)
			break
	}
}

async function playDiceHighlight(hexIds: number[], ctx: AnimationContext): Promise<void> {
	const glow = new Graphics()
	ctx.highlightLayer.addChild(glow)

	const start = performance.now()
	while (performance.now() - start < DICE_HIGHLIGHT_MS) {
		if (ctx.signal?.aborted) break
		glow.clear()
		const pulse = 0.55 + 0.45 * Math.sin((performance.now() - start) / 180)
		for (const hexId of hexIds) {
			const center = hexBitmapCenter(hexId, BOARD_HEX_SIZE)
			const screen = ctx.worldToScreen(center.x, center.y)
			glow.circle(screen.x, screen.y, BOARD_HEX_SIZE * 0.55 * pulse)
			glow.fill({ color: 0xfde047, alpha: 0.22 * pulse })
			glow.circle(screen.x, screen.y, BOARD_HEX_SIZE * 0.42)
			glow.stroke({ color: 0xfbbf24, width: 3, alpha: 0.65 * pulse })
		}
		await wait(32, ctx.signal)
	}

	glow.destroy()
}

async function playResourceProduction(
	event: Extract<GameAnimationEvent, { type: "resourcesProduced" }>,
	ctx: AnimationContext,
): Promise<void> {
	const tasks: Promise<void>[] = []
	let tokenIndex = 0

	for (const grant of event.hexGrants) {
		const texture = resourceTexture(ctx.textures, grant.resource)
		if (!texture) continue
		const center = hexBitmapCenter(grant.hexId, BOARD_HEX_SIZE)
		const from = ctx.worldToScreen(center.x, center.y)
		const to = panelAnchorForPlayer(
			ctx.panelAnchors,
			event.playerId,
			tokenIndex,
			ctx.viewportWidth,
			ctx.viewportHeight,
		)

		for (let i = 0; i < grant.amount; i++) {
			const sprite = spawnResourceSprite(
				ctx.flightLayer,
				texture,
				from.x + (i - grant.amount / 2) * 8,
				from.y - 12,
			)
			tasks.push(
				flySprite(sprite, to.x, to.y, ANIM_MS + i * 40, ctx.signal).then(() => sprite.destroy()),
			)
			tokenIndex++
		}
	}

	await Promise.all(tasks)
}

async function playResourceDiscard(
	event: Extract<GameAnimationEvent, { type: "resourcesDiscarded" }>,
	ctx: AnimationContext,
): Promise<void> {
	const from = panelAnchorForPlayer(
		ctx.panelAnchors,
		event.playerId,
		0,
		ctx.viewportWidth,
		ctx.viewportHeight,
	)
	const to = { x: ctx.viewportWidth / 2, y: ctx.viewportHeight * 0.08 }
	const tasks: Promise<void>[] = []
	let i = 0

	for (const [resource, amount] of Object.entries(event.resources) as [Resource, number][]) {
		const texture = resourceTexture(ctx.textures, resource)
		if (!texture || amount <= 0) continue
		for (let n = 0; n < amount; n++) {
			const sprite = spawnResourceSprite(ctx.flightLayer, texture, from.x + i * 6, from.y)
			tasks.push(
				flySprite(sprite, to.x + i * 5, to.y, ANIM_MS, ctx.signal).then(() => sprite.destroy()),
			)
			i++
		}
	}

	await Promise.all(tasks)
}

async function playTrade(
	event: Extract<GameAnimationEvent, { type: "tradeCompleted" }>,
	ctx: AnimationContext,
): Promise<void> {
	const fromA = panelAnchorForPlayer(
		ctx.panelAnchors,
		event.fromPlayerId,
		0,
		ctx.viewportWidth,
		ctx.viewportHeight,
	)
	const fromB =
		event.toPlayerId === "bank"
			? { x: ctx.viewportWidth / 2, y: ctx.viewportHeight * 0.08 }
			: panelAnchorForPlayer(
					ctx.panelAnchors,
					event.toPlayerId,
					1,
					ctx.viewportWidth,
					ctx.viewportHeight,
				)

	const tasks: Promise<void>[] = []
	let idx = 0

	const flyHand = (
		hand: Partial<Record<Resource, number>>,
		from: { x: number; y: number },
		to: { x: number; y: number },
	) => {
		for (const [resource, amount] of Object.entries(hand) as [Resource, number][]) {
			const texture = resourceTexture(ctx.textures, resource)
			if (!texture || amount <= 0) continue
			for (let n = 0; n < amount; n++) {
				const sprite = spawnResourceSprite(ctx.flightLayer, texture, from.x + idx * 5, from.y)
				tasks.push(
					flySprite(sprite, to.x + idx * 5, to.y, ANIM_MS, ctx.signal).then(() => sprite.destroy()),
				)
				idx++
			}
		}
	}

	flyHand(event.fromGives, fromA, fromB)
	flyHand(event.toGives, fromB, fromA)
	await Promise.all(tasks)
}

async function playResourceStolen(
	event: Extract<GameAnimationEvent, { type: "resourceStolen" }>,
	ctx: AnimationContext,
): Promise<void> {
	if (!event.resource) {
		await wait(ANIM_MS / 2, ctx.signal)
		return
	}
	const texture = resourceTexture(ctx.textures, event.resource)
	if (!texture) return

	const from = panelAnchorForPlayer(
		ctx.panelAnchors,
		event.victimId,
		0,
		ctx.viewportWidth,
		ctx.viewportHeight,
	)
	const to = panelAnchorForPlayer(
		ctx.panelAnchors,
		event.thiefId,
		1,
		ctx.viewportWidth,
		ctx.viewportHeight,
	)
	const sprite = spawnResourceSprite(ctx.flightLayer, texture, from.x, from.y)
	await flySprite(sprite, to.x, to.y, ANIM_MS, ctx.signal)
	sprite.destroy()
}
