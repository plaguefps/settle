import { createBaseBoard, Resource } from "@settle/game-model"
import { Array, Effect, Option, Schema, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import {
	attemptPlacement,
	createSetup,
	PlacementView,
	projectPlacement,
	projectSetup,
	type Setup,
} from "./index"

const board = await Effect.runPromise(createBaseBoard({ seed: 4242 }))

const prefixes = (() => {
	let setup = createSetup({ board, seatCount: 4, generation: 2 })
	const all: Setup[] = [setup]

	for (;;) {
		const { progress } = projectSetup(setup)

		if (progress.kind === "complete") return all

		const placement =
			progress.kind === "settlement"
				? // The fixture board always offers a legal vertex.
					{
						kind: "settlement" as const,
						vertex: Option.getOrThrow(Array.last(progress.legalVertices)),
					}
				: // The fixture board always offers a legal edge.
					{ kind: "road" as const, edge: Option.getOrThrow(Array.last(progress.legalEdges)) }

		const result = attemptPlacement({
			setup,
			attempt: { expected: progress.expected, seat: progress.seat, placement },
		})

		// A rejected fixture placement must fail the suite.
		if (result.kind !== "accepted") throw new Error(result.reason.kind)
		setup = result.setup
		all.push(setup)
	}
})()

const encode = Schema.encodeSync(Schema.fromJsonString(Schema.toCodecJson(PlacementView)))

describe("placement view", () => {
	it("gives the token and legal targets only to the seat that must place", () => {
		for (const setup of prefixes) {
			const { progress } = projectSetup(setup)

			for (const seat of projectSetup(setup).seats) {
				const view = projectPlacement({ setup, viewer: seat.id })

				if (progress.kind === "complete") expect(view.progress).toEqual({ kind: "complete" })
				else if (seat.id === progress.seat) expect(view.progress).toEqual(progress)
				else
					expect(view.progress).toEqual({
						kind: "waiting",
						seat: progress.seat,
						round: progress.round,
						placement: progress.kind,
					})
			}
		}
	})

	it("holds only the viewer's own hand and a public count for every seat", () => {
		const complete = Option.getOrThrow(Array.last(prefixes))
		const full = projectSetup(complete)

		expect(
			Array.some(full.seats, seat => Array.some(Resource.literals, r => seat.hand[r] > 0)),
		).toBe(true)

		for (const seat of full.seats) {
			const view = projectPlacement({ setup: complete, viewer: seat.id })
			const text = encode(view)

			expect(view.own).toEqual({ id: seat.id, hand: seat.hand })
			expect(Str.split('"hand"')(text)).toHaveLength(2)

			for (const other of full.seats)
				expect(Array.findFirst(view.seats, entry => entry.id === other.id)).toEqual(
					Option.some({
						id: other.id,
						color: other.color,
						supply: other.supply,
						handCount: Array.reduce(Resource.literals, 0, (sum, r) => sum + other.hand[r]),
					}),
				)
		}
	})
})
