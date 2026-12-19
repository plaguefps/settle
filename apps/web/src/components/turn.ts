import type { Html } from "effect/ui/html"
import { BuildingCosts, type PlayerView, type SeatId } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { cn } from "cn"
import { Array, Match, Option, Schema } from "effect"
import { Message } from "../app/message"
import {
	DiscardField,
	MaritimePair,
	PlacementTarget,
	RollButton,
	TurnStatus,
	VictimButton,
} from "../app/refs"
import { placementChoices, screenPieces, type Screen } from "../app/screen"
import { BoardAttempt, targetId, targetOf } from "../canvas/board-renderer"
import { developmentControls } from "./development"
import { DiscardDraft } from "./discard-draft"
import { MaritimeChoice, pairOf } from "./maritime-choice"
import { button, numberField, select } from "./styles"
import { tradeControls } from "./trade"

const equal = Schema.toEquivalence(BoardAttempt)

/** Every owing seat discards at once; the status names all that still owe. */
const owingText = (owing: ReadonlyArray<SeatId>) =>
	Option.match(Array.last(owing), {
		onNone: () => "",
		onSome: last =>
			owing.length === 1
				? `Seat ${last} must discard.`
				: `Seats ${Array.join(Array.dropRight(owing, 1), ", ")} and ${last} must discard.`,
	})

const phaseText = (view: PlayerView) =>
	Match.value(view.phase).pipe(
		Match.discriminatorsExhaustive("kind")({
			"free-roads": () => "Place free roads to continue.",
			terminal: () =>
				Option.match(view.winner, {
					onNone: () => "Game over.",
					onSome: winner =>
						`Seat ${winner.seat} wins with ${winner.total} points, including ${winner.hidden} hidden victory points. Game over.`,
				}),
			discarding: phase => `Seat ${phase.seat} rolled seven. ${owingText(phase.owing)}`,
			"moving-robber": phase =>
				`Seat ${phase.seat} ${phase.cause === "knight" ? "played a Knight" : "rolled seven"}. Move the robber to a different hex.`,
			"choosing-victim": phase =>
				`Seat ${phase.seat}, choose an adjacent victim, including empty hands.`,
			"awaiting-roll": phase => `Seat ${phase.seat}. Roll the dice.`,
			actions: phase =>
				Option.match(phase.offer, {
					onNone: () => `Seat ${phase.seat}. Build, trade or end turn.`,
					onSome: offer =>
						`Seat ${phase.seat}. Trade offered by seat ${offer.from} to seat ${offer.to}. Respond or close to resume the turn.`,
				}),
		}),
	)

export const turnControls = ({
	screen,
	h,
}: {
	readonly screen: Screen
	readonly h: Html.H<Message>
}) => {
	const { table, ui, busy, at } = screen
	const board = table.board
	const pieces = screenPieces(screen)

	const chosen = Option.filter(ui.selectedAttempt, selected =>
		Array.some(pieces.targets, attempt => equal(attempt, selected)),
	)

	const setup = table.kind === "placing" ? Option.some(table.setup) : Option.none()
	const game = table.kind === "playing" ? Option.some(table.view) : Option.none()

	const choices = Option.match(setup, {
		onNone: () => [],
		onSome: setup => placementChoices({ board, setup }),
	})

	const instruction = busy
		? screen.waitText
		: Option.match(setup, {
				onSome: setup => {
					const progress = setup.progress

					if (progress.kind === "complete") return "Starting turns."

					const seats: ReadonlyArray<{ readonly id: SeatId; readonly color: string }> = setup.seats

					// Setup progress names a seat in its projected roster; absence means an engine defect.
					const color = Option.getOrThrow(
						Array.findFirst(seats, seat => seat.id === progress.seat),
					).color

					return progress.kind === "waiting"
						? `Seat ${progress.seat} (${color}), round ${progress.round} of 2, is placing a ${progress.placement}.`
						: `Seat ${progress.seat} (${color}), round ${progress.round} of 2. Place a ${progress.kind}${progress.kind === "road" ? " touching your new settlement" : " at a marked vertex"}.`
				},
				onNone: () => Option.match(game, { onNone: () => "", onSome: phaseText }),
			})

	const turn = Option.map(game, game => game.turn)

	return h.aside
		.class(
			cn("min-w-0 rounded-lg border border-line bg-panel p-5 text-13 leading-panel narrow:p-4"),
		)
		.attr("aria-label", "Game controls")
		.children(
			h.p
				.ref(TurnStatus)
				.id(Option.isSome(setup) ? "setup-status" : "turn-status")
				.attr("tabindex", String(-1))
				.attr("aria-live", "polite")
				.class(
					cn(
						"text-17 leading-normal font-semibold focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-warning",
					),
				)
				.children(instruction, ...Option.toArray(ui.placementError)),
			// An offer to this seat runs out in seconds, so it comes before everything else.
			tradeControls({ screen, h }),
			developmentControls({ screen, h }),
			...turn.pipe(
				Option.map(turn =>
					h.div.children(
						turn.kind === "awaiting-roll"
							? [
									h.button
										.class(button())
										.ref(RollButton)
										.id("roll")
										.disabled(busy)
										.on("click", Message.AttemptedTurn({ attempt: turn.roll }))
										.children("Roll dice"),
								]
							: turn.kind === "actions"
								? [
										h.button
											.class(button())
											.disabled(busy)
											.on("click", Message.AttemptedTurn({ attempt: turn.endTurn }))
											.children("End turn"),
										h.label
											.class(cn("font-semibold"))
											.attr("for", "build-kind")
											.children("Build piece"),
										h.select
											.class(select)
											.id("build-kind")
											.value(ui.buildKind)
											.on("change", ({ value }) =>
												Message.SelectedBuildKind({
													kind:
														value === "city"
															? "city"
															: value === "settlement"
																? "settlement"
																: "road",
												}),
											)
											.children(
												Array.map(["road", "settlement", "city"], kind =>
													h.option.attr("value", kind).children(kind),
												),
											),
										h.p.children(
											`Cost: ${Array.join(
												Array.map(
													Resource.literals,
													resource => `${BuildingCosts[ui.buildKind][resource]} ${resource}`,
												),
												", ",
											)}.`,
										),
									]
								: [],
					),
				),
				Option.toArray,
			),
			...game.pipe(
				Option.map(game => {
					const turn = game.turn

					if (turn.kind === "actions") {
						const hand = game.own.hand

						return MaritimeChoice(h, {
							props: { at, offered: turn.maritime, busy },
							onEmit: { Submitted: ({ attempt }) => Message.AttemptedTurn({ attempt }) },
							view: maritimeChoice =>
								h.div.children(
									h.label
										.class(cn("font-semibold"))
										.attr("for", "maritime-pair")
										.children("Bank or owned-port exchange"),
									maritimeChoice
										.picker(h.select.class(select).ref(MaritimePair).id("maritime-pair"))
										.children(
											h.option.attr("value", "").children("Choose an exchange"),
											...Array.flatMap(Resource.literals, give =>
												Array.map(
													Array.filter(Resource.literals, receive => receive !== give),
													receive => {
														const available = Array.some(
															turn.maritime,
															attempt => attempt.give === give && attempt.receive === receive,
														)

														const reason =
															hand[give] < turn.rates[give]
																? "insufficient cards"
																: game.bank[receive] === 0
																	? "bank empty"
																	: "turn capacity exhausted"

														return h.option
															.attr("value", pairOf({ give, receive }))
															.disabled(!available)
															.children(
																`Give ${turn.rates[give]} ${give} for 1 ${receive}${available ? "" : ` (${reason})`}`,
															)
													},
												),
											),
										),
									h.p.attr("aria-live", "polite").children(
										Option.match(maritimeChoice.chosen, {
											onNone: () =>
												"Choose an available exchange. Rates use your owned port buildings.",
											onSome: attempt =>
												`Pay ${turn.rates[attempt.give]} ${attempt.give}. Receive 1 ${attempt.receive}.`,
										}),
									),
									...maritimeChoice.chosen.pipe(
										Option.map(() =>
											maritimeChoice.exchange(h.button.class(button())).children("Exchange cards"),
										),
										Option.toArray,
									),
								),
						})
					}

					if (turn.kind === "discarding") {
						const { expected, required } = turn

						return DiscardDraft(h, {
							// Another seat's discard leaves this seat's token unchanged, so its draft stays.
							key: `${expected.generation}:${expected.revision}:${expected.seat}`,
							props: { expected, required, hand: game.own.hand, busy },
							onEmit: { Submitted: ({ attempt }) => Message.AttemptedTurn({ attempt }) },
							view: discardDraft =>
								h.div.children(
									...Array.flatMap(Resource.literals, resource => [
										h.label
											.class(cn("font-semibold"))
											.attr("for", `discard-${resource}`)
											.children(
												`Seat ${expected.seat} ${resource} to discard (holding ${game.own.hand[resource]})`,
											),
										discardDraft.field(
											h.input
												.class(numberField())
												.ref(DiscardField.at(resource))
												.id(`discard-${resource}`)
												.attr("type", "number")
												.attr("min", "0")
												.attr("max", String(game.own.hand[resource]))
												.attr("step", "1"),
											resource,
										),
									]),
									h.p
										.attr("aria-live", "polite")
										.children(
											`Selected ${discardDraft.sum} of ${required} required. ${discardDraft.ready ? "Ready to discard." : "Choose exact whole card counts within your hand."}`,
										),
									discardDraft.submit(h.button.class(button())).children("Discard cards"),
								),
						})
					}

					if (turn.kind === "choosing-victim")
						return h.div.children(
							Array.map(turn.choices, (attempt, index) =>
								h.button
									.class(button())
									.ref(VictimButton.at(index))
									.id(`victim-${index}`)
									.disabled(busy)
									.on("click", Message.AttemptedTurn({ attempt }))
									.children(
										`Steal from seat ${attempt.victim} (${Option.getOrThrow(Array.findFirst(game.seats, s => s.id === attempt.victim)).handCount} cards)`,
									),
							),
						)

					if (turn.kind === "unavailable")
						return h.p.children("Turn capacity exhausted. This room cannot continue.")

					return h.div
				}),
				Option.toArray,
			),
			...(Option.isSome(setup) ||
			(Option.isSome(turn) &&
				(turn.value.kind === "actions" ||
					turn.value.kind === "free-roads" ||
					turn.value.kind === "moving-robber"))
				? [
						h.div
							.attr("data-slot", "placement-controls")
							.class(cn("mt-5.5 grid gap-2.5"))
							.children(
								h.label
									.class(cn("font-semibold"))
									.attr("for", "placement-target")
									.children(
										Option.isSome(setup) && setup.value.progress.kind === "waiting"
											? `Waiting for seat ${setup.value.progress.seat}`
											: Option.isSome(setup) && setup.value.progress.kind !== "complete"
												? `${setup.value.progress.kind === "road" ? "Road" : "Settlement"} target for seat ${setup.value.progress.seat}`
												: Option.isSome(turn) && turn.value.kind === "moving-robber"
													? "Robber hex target"
													: Option.isSome(turn) && turn.value.kind === "free-roads"
														? "Free road target"
														: `${ui.buildKind} target`,
									),
								h.select
									.class(select)
									.ref(PlacementTarget)
									.id("placement-target")
									.disabled(busy)
									.value(Option.match(chosen, { onNone: () => "", onSome: targetId }))
									.on("change", ({ value }) =>
										Message.SelectedTarget({
											attempt: Array.findFirst(
												pieces.targets,
												attempt => targetId(attempt) === value,
											),
										}),
									)
									.children(
										h.option.attr("value", "").children("Choose a marked target"),
										...Array.map(pieces.targets, attempt => {
											const id = targetId(attempt)
											const target = targetOf(attempt)

											// Engine targets reference this board; a missing ID means mismatched projections.
											const index =
												target.kind === "hex"
													? Option.getOrThrow(
															Array.findFirstIndex(board.hexes, hex => hex.id === id),
														)
													: target.kind === "road"
														? Option.getOrThrow(
																Array.findFirstIndex(board.edges, edge => edge.id === id),
															)
														: Option.getOrThrow(
																Array.findFirstIndex(board.vertices, vertex => vertex.id === id),
															)

											const label = Option.map(
												Array.findFirst(choices, choice => choice.id === id),
												choice => choice.label,
											)

											return h.option.attr("value", id).children(
												Option.getOrElse(label, () => {
													if (target.kind === "hex") {
														// Engine robber targets reference this board; absence means mismatched projections.
														const hex = Option.getOrThrow(
															Array.findFirst(board.hexes, hex => hex.id === target.hex),
														)

														return `H${index + 1} · ${hex.face.terrain}${"number" in hex.face ? ` ${hex.face.number}` : ""} (${id})`
													}

													return `${target.kind === "road" ? "E" : "V"}${index + 1} (${id})`
												}),
											)
										}),
									),
								...Option.match(chosen, {
									onNone: () => [
										h.button
											.class(button())
											.disabled(true)
											.children(
												Option.isSome(setup)
													? "Place piece"
													: Option.isSome(turn) && turn.value.kind === "moving-robber"
														? "Move robber"
														: Option.isSome(turn) && turn.value.kind === "free-roads"
															? "Place free road"
															: "Build piece",
											),
									],
									onSome: attempt => [
										h.button
											.class(button())
											.on("click", Message.AttemptedPlacement({ attempt }))
											.children(
												attempt.kind === "free-road"
													? "Place free road"
													: `${attempt.kind === "robber" ? "Move robber to" : attempt.kind === "setup" ? "Place" : "Build"} ${targetOf(attempt).kind}`,
											),
									],
								}),
							),
					]
				: []),
			...game.pipe(
				Option.map(game =>
					h.div.children(
						h.p.children(
							"dice" in game.phase
								? `Dice ${game.phase.dice[0]} + ${game.phase.dice[1]} = ${game.phase.dice[0] + game.phase.dice[1]}`
								: "timing" in game.phase
									? game.phase.timing.kind === "before-roll"
										? "Before rolling."
										: `Dice ${game.phase.timing.dice[0]} + ${game.phase.timing.dice[1]} = ${game.phase.timing.dice[0] + game.phase.timing.dice[1]}`
									: "",
						),
						h.p.children(
							`Bank: ${Array.join(
								Array.map(Resource.literals, resource => `${resource} ${game.bank[resource]}`),
								", ",
							)}`,
						),
					),
				),
				Option.toArray,
			),
			h.div
				.attr("aria-live", "polite")
				.attr("aria-label", "Game log")
				.children(Array.map(ui.log, entry => h.p.children(entry))),
		)
}
