import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { chromium, type Locator, type Page } from "playwright"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import {
	boardToViewport,
	createInitialBoardView,
} from "@/frontend/components/board/board-view-state"
import { listBuildableSettlementIntersections } from "@/shared/game/building/validators"
import { intersectionPositions } from "@/shared/game/topology/hexes"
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
	await placeSetupSettlement(page)
	const roomPath = new URL(page.url()).pathname
	if (!isRoomPath(roomPath)) throw new Error(`expected a room path, got ${roomPath}`)
	return roomPath
}

async function placeSetupSettlement(page: Page): Promise<void> {
	await page.getByText("Build Settlement", { exact: true }).waitFor()
	const named = page.getByRole("button", { name: /settlement|vertex/i })
	if ((await named.count()) > 0) {
		await named.first().click()
	} else {
		await clickSetupVertex(page)
	}
	await page.getByText("Build Road", { exact: true }).waitFor()
}

async function clickSetupVertex(page: Page): Promise<void> {
	const shot = readEnv("SHOT")
	const viewport = page.locator("div.cursor-grab")
	await viewport.locator("canvas").waitFor()
	const before = beforeShotPath(shot)
	mkdirSync(dirname(before), { recursive: true })
	await page.screenshot({ path: before })

	const positions = intersectionPositions(BOARD_HEX_SIZE)
	const ids = listBuildableSettlementIntersections(
		{ roads: [], buildings: [] },
		asUserId("guest-drive"),
		true,
	)
	const road = page.getByText("Build Road", { exact: true })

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
			try {
				await road.waitFor({ timeout: 400 })
				return
			} catch {
				continue
			}
		}
	}

	throw new Error("setup settlement click did not leave Build Settlement")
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
