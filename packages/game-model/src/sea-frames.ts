import type { EdgeId, Port, PortTrade, SeaFrame } from "./schema"
import { Array } from "effect"
import { FrameId, PortId } from "./schema"
import { seededShuffle } from "./setup"

type PrintedPort = { readonly offset: number; readonly trade: PortTrade }

type FrameDefinition = { readonly id: FrameId; readonly ports: readonly PrintedPort[] }

const generic: PortTrade = { kind: "generic", ratio: 3 }

// Sixth-edition rulebook page 3, transcribed in docs/board-rendering.md in clockwise coast order.
const catalogue: readonly FrameDefinition[] = [
	{
		id: FrameId.make(1),
		ports: [
			{ offset: 0, trade: generic },
			{ offset: 3, trade: { kind: "resource", resource: "wool", ratio: 2 } },
		],
	},
	{ id: FrameId.make(2), ports: [{ offset: 2, trade: generic }] },
	{
		id: FrameId.make(3),
		ports: [
			{ offset: 0, trade: generic },
			{ offset: 3, trade: { kind: "resource", resource: "brick", ratio: 2 } },
		],
	},
	{
		id: FrameId.make(4),
		ports: [{ offset: 2, trade: { kind: "resource", resource: "lumber", ratio: 2 } }],
	},
	{
		id: FrameId.make(5),
		ports: [
			{ offset: 0, trade: generic },
			{ offset: 3, trade: { kind: "resource", resource: "grain", ratio: 2 } },
		],
	},
	{
		id: FrameId.make(6),
		ports: [{ offset: 2, trade: { kind: "resource", resource: "ore", ratio: 2 } }],
	},
]

export const createSeaFrames = ({
	seed,
	coast,
}: {
	readonly seed: number
	readonly coast: readonly EdgeId[]
}) => {
	const ports: Port[] = []
	const frames: SeaFrame[] = []
	const shuffled = seededShuffle({ seed: seed ^ 0xad90777d, values: catalogue })

	for (const [slot, definition] of shuffled.entries()) {
		const frameCoast = coast.slice(slot * 5, slot * 5 + 5)

		const framePorts = Array.map(definition.ports, printed => ({
			id: PortId.make(`p:${definition.id}:${printed.offset}`),
			frame: definition.id,
			edge: Array.getUnsafe(frameCoast, printed.offset),
			trade: printed.trade,
		}))

		ports.push(...framePorts)
		frames.push({
			id: definition.id,
			coast: frameCoast,
			ports: Array.map(framePorts, port => port.id),
		})
	}

	return { frames, ports }
}
