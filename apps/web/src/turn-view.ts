import type { HtmlBuilder } from "foldkit/html"
import {
	MaritimeAttempt,
	BuildingCosts,
	type DrawView,
	type PlayerView,
	type SeatId,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Match, Option, Result, Schema } from "effect"
import { BoardAttempt } from "./board-renderer"
import { developmentControls } from "./development-view"
import { Message, parseDiscard } from "./main"
import { screenPieces, targetId, targetOf, type Screen } from "./session-view"
import { placementChoices } from "./setup-view"
import { tradeControls } from "./trade-view"

const equal = Schema.toEquivalence(BoardAttempt)

const drawText = (draw: DrawView) =>
	Match.value(draw).pipe(
		Match.discriminatorsExhaustive("kind")({
			"deck-pending": () => "Preparing development deck. Wait or restart.",
			"deck-failed": () => "Development deck preparation failed. Retry or restart.",
			"roll-pending": draw => `Seat ${draw.request.expected.seat} is rolling.`,
			"theft-pending": draw =>
				`Seat ${draw.request.expected.seat} is drawing one resource from seat ${draw.request.victim}.`,
			"theft-failed": draw => `Resource draw failed. Victim seat ${draw.victim} remains committed.`,
		}),
	)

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
			discarding: phase =>
				`Seat ${phase.seat} rolled seven. Seat ${phase.queue.actor} must discard.`,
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
	readonly h: HtmlBuilder<Message>
}) => {
	const { table, ui, busy } = screen
	const board = table.board
	const pieces = screenPieces(screen)

	const chosen = Option.filter(ui.selectedAttempt, selected =>
		Array.some(pieces.targets, attempt => equal(attempt, selected)),
	)

	const setup = table.kind === "placing" ? Option.some(table.setup) : Option.none()
	const game = table.kind === "playing" ? Option.some(table.view) : Option.none()
	const draw = table.kind === "playing" ? table.draw : Option.none()

	const choices = Option.match(setup, {
		onNone: () => [],
		onSome: setup => placementChoices({ board, setup }),
	})

	const instruction = busy
		? Option.isSome(screen.local)
			? "Generating board. Wait or restart."
			: "Sending your action. Wait for the room."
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
				onNone: () =>
					Option.getOrElse(
						Option.orElse(Option.map(draw, drawText), () => Option.map(game, phaseText)),
						() => "",
					),
			})

	const turn = Option.map(game, game => game.turn)

	return h.aside(
		[h.Class("setup-controls"), h.AriaLabel("Game controls")],
		[
			h.p(
				[
					h.Id(Option.isSome(setup) ? "setup-status" : "turn-status"),
					h.Tabindex(-1),
					h.AriaLive("polite"),
					h.Class("setup-status"),
				],
				[instruction, ...Option.toArray(ui.placementError)],
			),
			developmentControls({ screen, h }),
			tradeControls({ screen, h }),
			...Option.match(screen.local, {
				onNone: () => [],
				onSome: ({ seatCount }) => [
					h.label([h.For("seat-count")], ["Seats (changing restarts setup)"]),
					h.select(
						[
							h.Id("seat-count"),
							h.Value(String(seatCount)),
							h.OnChange(value =>
								Message.SelectedSeatCount({ seatCount: value === "4" ? 4 : 3 }),
							),
						],
						[h.option([h.Value("3")], ["3 seats"]), h.option([h.Value("4")], ["4 seats"])],
					),
					h.button([h.OnClick(Message.ClickedRestart()), h.Class("restart")], ["Restart setup"]),
				],
			}),
			...Option.toArray(
				Option.map(turn, turn =>
					h.div(
						[],
						turn.kind === "awaiting-roll"
							? [
									h.button(
										[
											h.Id("roll"),
											h.Disabled(busy),
											h.OnClick(Message.AttemptedTurn({ attempt: turn.roll })),
										],
										["Roll dice"],
									),
								]
							: turn.kind === "actions"
								? [
										h.button(
											[
												h.Disabled(busy),
												h.OnClick(Message.AttemptedTurn({ attempt: turn.endTurn })),
											],
											["End turn"],
										),
										h.label([h.For("build-kind")], ["Build piece"]),
										h.select(
											[
												h.Id("build-kind"),
												h.Value(ui.buildKind),
												h.OnChange(value =>
													Message.SelectedBuildKind({
														kind:
															value === "city"
																? "city"
																: value === "settlement"
																	? "settlement"
																	: "road",
													}),
												),
											],
											Array.map(["road", "settlement", "city"], kind =>
												h.option([h.Value(kind)], [kind]),
											),
										),
										h.p(
											[],
											[
												`Cost: ${Array.join(
													Array.map(
														Resource.literals,
														resource => `${BuildingCosts[ui.buildKind][resource]} ${resource}`,
													),
													", ",
												)}.`,
											],
										),
									]
								: [],
					),
				),
			),
			...Option.toArray(
				Option.map(game, game => {
					const turn = game.turn

					if (turn.kind === "actions") {
						const selected = Option.filter(ui.selectedMaritime, selected =>
							Array.some(turn.maritime, attempt =>
								Schema.toEquivalence(MaritimeAttempt)(attempt, selected),
							),
						)

						const key = (give: Resource, receive: Resource) => `${give}:${receive}`

						const hand = game.own.hand

						return h.div(
							[],
							[
								h.label([h.For("maritime-pair")], ["Bank or owned-port exchange"]),
								h.select(
									[
										h.Id("maritime-pair"),
										h.Disabled(busy),
										h.Value(
											Option.match(selected, {
												onNone: () => "",
												onSome: attempt => key(attempt.give, attempt.receive),
											}),
										),
										h.OnChange(value =>
											Message.SelectedMaritime({
												attempt: Array.findFirst(
													turn.maritime,
													attempt => key(attempt.give, attempt.receive) === value,
												),
											}),
										),
									],
									[
										h.option([h.Value("")], ["Choose an exchange"]),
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

													return h.option(
														[h.Value(key(give, receive)), h.Disabled(!available)],
														[
															`Give ${turn.rates[give]} ${give} for 1 ${receive}${available ? "" : ` (${reason})`}`,
														],
													)
												},
											),
										),
									],
								),
								h.p(
									[h.AriaLive("polite")],
									[
										Option.match(selected, {
											onNone: () =>
												"Choose an available exchange. Rates use your owned port buildings.",
											onSome: attempt =>
												`Pay ${turn.rates[attempt.give]} ${attempt.give}. Receive 1 ${attempt.receive}.`,
										}),
									],
								),
								...Option.toArray(
									Option.map(selected, attempt =>
										h.button(
											[h.Disabled(busy), h.OnClick(Message.AttemptedTurn({ attempt }))],
											["Exchange cards"],
										),
									),
								),
							],
						)
					}

					if (turn.kind === "discarding") {
						const fields = Option.isSome(ui.discardDraft)
							? ui.discardDraft.value.fields
							: { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }

						const draft = { expected: turn.expected, fields }
						const parsed = parseDiscard(fields)

						const sum = Result.isSuccess(parsed)
							? Array.reduce(Resource.literals, 0, (sum, r) => sum + parsed.success[r])
							: 0

						const valid =
							Result.isSuccess(parsed) &&
							sum === turn.required &&
							Array.every(Resource.literals, r => parsed.success[r] <= game.own.hand[r])

						return h.div(
							[],
							[
								...Array.flatMap(Resource.literals, resource => [
									h.label(
										[h.For(`discard-${resource}`)],
										[
											`Seat ${turn.expected.seat} ${resource} to discard (holding ${game.own.hand[resource]})`,
										],
									),
									h.input([
										h.Id(`discard-${resource}`),
										h.Type("number"),
										h.Min("0"),
										h.Max(String(game.own.hand[resource])),
										h.Step("1"),
										h.Value(fields[resource]),
										h.Disabled(busy),
										h.OnInput(value =>
											Message.EditedDiscard({ expected: turn.expected, resource, value }),
										),
									]),
								]),
								h.p(
									[h.AriaLive("polite")],
									[
										`Selected ${sum} of ${turn.required} required. ${valid ? "Ready to discard." : "Choose exact whole card counts within your hand."}`,
									],
								),
								h.button(
									[h.Disabled(busy || !valid), h.OnClick(Message.SubmittedDiscard({ draft }))],
									["Discard cards"],
								),
							],
						)
					}

					if (turn.kind === "choosing-victim")
						return h.div(
							[],
							Array.map(turn.choices, (attempt, index) =>
								h.button(
									[
										h.Id(`victim-${index}`),
										h.Disabled(busy),
										h.OnClick(Message.AttemptedTurn({ attempt })),
									],
									[
										// The engine projects victim choices only for seats in this same roster.
										`Steal from seat ${attempt.victim} (${Option.getOrThrow(Array.findFirst(game.seats, s => s.id === attempt.victim)).handCount} cards)`,
									],
								),
							),
						)

					if (turn.kind === "unavailable")
						return h.p(
							[],
							[
								Option.isSome(screen.local)
									? "Turn capacity exhausted. Restart setup or choose New board."
									: "Turn capacity exhausted. This room cannot continue.",
							],
						)

					return h.div([], [])
				}),
			),

			...Option.toArray(
				Option.flatMap(draw, draw =>
					draw.kind === "theft-failed"
						? Option.some(
								draw.recovery.kind === "retry"
									? h.button(
											[
												h.Id("retry-theft"),
												h.Disabled(busy),
												h.OnClick(Message.AttemptedTurn({ attempt: draw.recovery.attempt })),
											],
											["Retry resource draw"],
										)
									: h.p(
											[],
											[
												"Resource draw capacity exhausted. Restart setup or choose New board to recover.",
											],
										),
							)
						: draw.kind === "deck-failed"
							? Option.some(
									Option.match(draw.retry, {
										onNone: () => h.p([], ["Deck preparation capacity exhausted. Restart setup."]),
										onSome: attempt =>
											h.button(
												[
													h.Id("retry-deck"),
													h.Disabled(busy),
													h.OnClick(Message.AttemptedTurn({ attempt })),
												],
												["Retry deck preparation"],
											),
									}),
								)
							: Option.none(),
				),
			),
			...(Option.isSome(setup) ||
			(Option.isSome(turn) &&
				(turn.value.kind === "actions" ||
					turn.value.kind === "free-roads" ||
					turn.value.kind === "moving-robber"))
				? [
						h.div(
							[h.Class("placement-controls")],
							[
								h.label(
									[h.For("placement-target")],
									[
										Option.isSome(setup) && setup.value.progress.kind === "waiting"
											? `Waiting for seat ${setup.value.progress.seat}`
											: Option.isSome(setup) && setup.value.progress.kind !== "complete"
												? `${setup.value.progress.kind === "road" ? "Road" : "Settlement"} target for seat ${setup.value.progress.seat}`
											: Option.isSome(turn) && turn.value.kind === "moving-robber"
												? "Robber hex target"
												: Option.isSome(turn) && turn.value.kind === "free-roads"
													? "Free road target"
													: `${ui.buildKind} target`,
									],
								),
								h.select(
									[
										h.Id("placement-target"),
										h.Disabled(busy),
										h.Value(Option.match(chosen, { onNone: () => "", onSome: targetId })),
										h.OnChange(value =>
											Message.SelectedTarget({
												attempt: Array.findFirst(
													pieces.targets,
													attempt => targetId(attempt) === value,
												),
											}),
										),
									],
									[
										h.option([h.Value("")], ["Choose a marked target"]),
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
																Array.findFirstIndex(
																	board.vertices,
																	vertex => vertex.id === id,
																),
															)

											const label = Option.map(
												Array.findFirst(choices, choice => choice.id === id),
												choice => choice.label,
											)

											return h.option(
												[h.Value(id)],
												[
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
												],
											)
										}),
									],
								),
								...Option.match(chosen, {
									onNone: () => [
										h.button(
											[h.Disabled(true)],
											[
												Option.isSome(setup)
													? "Place piece"
													: Option.isSome(turn) && turn.value.kind === "moving-robber"
														? "Move robber"
														: Option.isSome(turn) && turn.value.kind === "free-roads"
															? "Place free road"
															: "Build piece",
											],
										),
									],
									onSome: attempt => [
										h.button(
											[h.OnClick(Message.AttemptedPlacement({ attempt }))],
											[
												attempt.kind === "free-road"
													? "Place free road"
													: `${attempt.kind === "robber" ? "Move robber to" : attempt.kind === "setup" ? "Place" : "Build"} ${targetOf(attempt).kind}`,
											],
										),
									],
								}),
							],
						),
					]
				: []),
			...Option.toArray(
				Option.map(game, game =>
					h.div(
						[],
						[
							h.p(
								[],
								[
									"dice" in game.phase
										? `Dice ${game.phase.dice[0]} + ${game.phase.dice[1]} = ${game.phase.dice[0] + game.phase.dice[1]}`
										: "timing" in game.phase
											? game.phase.timing.kind === "before-roll"
												? "Before rolling."
												: `Dice ${game.phase.timing.dice[0]} + ${game.phase.timing.dice[1]} = ${game.phase.timing.dice[0] + game.phase.timing.dice[1]}`
											: "",
								],
							),
							h.p(
								[],
								[
									`Bank: ${Array.join(
										Array.map(Resource.literals, resource => `${resource} ${game.bank[resource]}`),
										", ",
									)}`,
								],
							),
						],
					),
				),
			),
			h.div(
				[h.AriaLive("polite"), h.AriaLabel("Game log")],
				Array.map(ui.log, entry => h.p([], [entry])),
			),
		],
	)
}
