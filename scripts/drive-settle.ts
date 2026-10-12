import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { chromium, type Locator, type Page } from "playwright"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import {
	boardToViewport,
	createInitialBoardView,
} from "@/frontend/components/board/board-view-state"
import { listBuildableSettlementIntersections } from "@/shared/game/building/validators"
import {
	EDGE_INTERSECTIONS,
	INTERSECTION_EDGES,
	intersectionPositions,
} from "@/shared/game/topology/hexes"
import { asUserId } from "@/shared/types/ids"

const ROOM_PATH = /^\/room\/[^/]+$/

export function isRoomPath(pathname: string): boolean {
	return ROOM_PATH.test(pathname)
}

function readEnv(name: string): string {
	const value = process.env[name]
	if (!value) throw new Error(`${name} is required`)
	return value
}

function beforeShotPath(shot: string): string {
	if (shot.endsWith(".png")) return `${shot.slice(0, -4)}.before.png`
	return `${shot}.before.png`
}

async function driveGuestSetup(page: Page, baseUrl: string): Promise<string> {
	await page.goto(baseUrl)
	await page.getByRole("button", { name: "Create Room" }).click()
	await page.waitForURL(url => isRoomPath(new URL(url).pathname))
	await page.getByRole("heading", { name: "Get ready to play" }).waitFor()
	await page.getByRole("button", { name: "Add CPU opponent" }).click()
	await page.getByText("CPU", { exact: true }).waitFor()
	await page.getByRole("button", { name: "Ready up" }).click()
	await page.getByRole("button", { name: "Ready ✓" }).waitFor()
	await page.getByRole("button", { name: "Start Game" }).click()

	const intersectionId = await placeSetupSettlement(page)
	await placeSetupRoad(page, intersectionId)
	await waitForBotSetupTurns(page)

	const roomPath = new URL(page.url()).pathname
	if (!isRoomPath(roomPath)) throw new Error(`expected a room path, got ${roomPath}`)
	return roomPath
}

async function placeSetupSettlement(page: Page): Promise<number | undefined> {
	await page.getByRole("heading", { name: "Get ready to play" }).waitFor({ state: "detached" })
	await page.waitForFunction(() =>
		[...document.querySelectorAll("button")].some(
			button => button.textContent?.trim() === "5" && !button.disabled,
		),
	)
	const before = await settlementLogCount(page)
	const named = page.getByRole("button", { name: /settlement|vertex/i })
	if ((await named.count()) > 0) {
		await named.first().click()
		await page.waitForFunction(
			previous => document.body.innerText.split("built a Settlement").length - 1 > previous,
			before,
		)
		return undefined
	} else {
		return await clickSetupVertex(page, before)
	}
}

async function settlementLogCount(page: Page): Promise<number> {
	const text = await page.locator("body").innerText()
	return text.split("built a Settlement").length - 1
}

async function roadLogCount(page: Page): Promise<number> {
	const text = await page.locator("body").innerText()
	return text.split("built a Road").length - 1
}

async function clickSetupVertex(page: Page, settlementsBefore: number): Promise<number> {
	const shot = readEnv("SHOT")
	const viewport = page.locator("div.cursor-grab")
	await viewport.locator("canvas").waitFor()
	const beforeShot = beforeShotPath(shot)
	mkdirSync(dirname(beforeShot), { recursive: true })
	await page.screenshot({ path: beforeShot })

	const positions = intersectionPositions(BOARD_HEX_SIZE)
	const ids = listBuildableSettlementIntersections(
		{ roads: [], buildings: [] },
		asUserId("guest-drive"),
		true,
	)

	for (let pass = 0; pass < 2; pass++) {
		for (const id of ids) {
			const pos = positions[id]
			if (!pos) continue
			const point = await viewportPoint(viewport, pos.x, pos.y)
			if (!point) continue
			try {
				await viewport.click({ position: point, timeout: 1000 })
			} catch {
				continue
			}
			const placed = await page
				.waitForFunction(
					previous => document.body.innerText.split("built a Settlement").length - 1 > previous,
					settlementsBefore,
					{ timeout: 700 },
				)
				.then(() => true)
				.catch(() => false)
			if (placed) return id
		}
	}

	throw new Error("setup settlement click did not add a settlement to the log")
}

async function placeSetupRoad(page: Page, intersectionId?: number): Promise<void> {
	const before = await roadLogCount(page)
	const viewport = page.locator("div.cursor-grab")
	await viewport.locator("canvas").waitFor()
	const positions = intersectionPositions(BOARD_HEX_SIZE)

	const candidateEdges =
		intersectionId != null
			? (INTERSECTION_EDGES[intersectionId] ?? [])
			: Object.keys(EDGE_INTERSECTIONS).map(Number)

	for (const edgeId of candidateEdges) {
		const ends = EDGE_INTERSECTIONS[edgeId]
		if (!ends) continue
		const [a, b] = ends
		const pa = positions[a]
		const pb = positions[b]
		if (!pa || !pb) continue
		const point = await viewportPoint(viewport, (pa.x + pb.x) / 2, (pa.y + pb.y) / 2)
		if (!point) continue
		try {
			await viewport.click({ position: point, timeout: 1000 })
		} catch {
			continue
		}
		const placed = await page
			.waitForFunction(
				previous => document.body.innerText.split("built a Road").length - 1 > previous,
				before,
				{ timeout: 1000 },
			)
			.then(() => true)
			.catch(() => false)
		if (placed) return
	}

	throw new Error("setup road click did not add a road to the log")
}

async function waitForBotSetupTurns(page: Page): Promise<void> {
	// In a 2-player match with a bot, after human places settlement + road,
	// the CPU bot takes its setup turn (settlement + road).
	await page.waitForFunction(
		() => {
			const text = document.body.innerText
			const settlements = text.split("built a Settlement").length - 1
			const roads = text.split("built a Road").length - 1
			return settlements >= 2 && roads >= 2
		},
		{ timeout: 10_000 },
	)
}

async function viewportPoint(
	viewport: Locator,
	boardX: number,
	boardY: number,
): Promise<{ x: number; y: number } | null> {
	const size = await viewport.evaluate(element => {
		const rect = element.getBoundingClientRect()
		return {
			width: Math.max(1, Math.floor(rect.width)),
			height: Math.max(1, Math.floor(rect.height)),
		}
	})
	const view = createInitialBoardView(size.width, size.height)
	const local = boardToViewport(boardX, boardY, size.width, size.height, view)
	if (local.x < 0 || local.y < 0 || local.x > size.width || local.y > size.height) return null
	return { x: local.x, y: local.y }
}

async function main(): Promise<void> {
	const baseUrl = readEnv("BASE_URL")
	const shot = readEnv("SHOT")
	const browser = await chromium.launch({ headless: true })
	const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
	page.setDefaultTimeout(20_000)
	try {
		const roomPath = await driveGuestSetup(page, baseUrl)
		mkdirSync(dirname(shot), { recursive: true })
		await page.screenshot({ path: shot, fullPage: true })
		console.log(`drive-settle ok ${roomPath}`)
	} catch (error) {
		mkdirSync(dirname(shot), { recursive: true })
		await page.screenshot({ path: shot, fullPage: true }).catch(() => undefined)
		throw error
	} finally {
		await browser.close()
	}
}

if (import.meta.main) {
	await main()
}
