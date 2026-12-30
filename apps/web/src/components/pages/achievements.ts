import { Array, Function, Match, Number as Num, Option, Schema, String as Str } from "effect"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { DialogInteraction, DialogTrigger, Drawer, makeRadioGroup } from "effect/ui/kit"
import {
	type Achievement,
	categories,
	type Category,
	type Tier,
	tiers,
} from "../../lib/achievements"
import { cn } from "../../lib/cn"
import { badge, tierMark } from "../ui/badge"
import { focusRing, note } from "../ui/styles"

const TierName = Schema.Literals(tiers)

const TierPicker = makeRadioGroup({ value: TierName })

export const AchievementsMessage = UiSchema.TaggedEnum({
	OpenedBadge: { id: Schema.String, method: DialogInteraction },
	ClosedBadge: {},
	PickedTier: { tier: TierName },
})

const Model = Schema.Struct({
	/** The badge held up. It stays while the dialog leaves, which still shows it. */
	shown: Schema.Option(Schema.String),
	open: Schema.Boolean,
	method: DialogInteraction,
	tier: TierName,
})

type Model = typeof Model.Type

type View = Html.H<typeof AchievementsMessage.Type>

type Shown = { readonly category: Category; readonly achievement: Achievement }

const top = "diamond" satisfies Tier

const dialogId = "badge"

const all: ReadonlyArray<Shown> = Array.flatMap(categories, category =>
	Array.map(category.achievements, achievement => ({ category, achievement })),
)

const findShown = (id: string) => Array.findFirst(all, ({ achievement }) => achievement.id === id)

/** The top tier's badge stands for all five. */
const rimOf = ({ earned }: Achievement) => (earned.kind === "tiers" ? top : "wood")

const names = cn("block text-18 leading-tight font-bold")

const tile = cn(
	"flex min-h-31 w-full items-center gap-4 rounded-2xl py-2.5 pr-2 pl-2.5 text-left phone:min-h-28 phone:py-1.5",
)

const tileBadge = cn("w-23 flex-none phone:w-21")

const tierRow = (h: View) =>
	h.span
		.class(cn("mt-2 flex items-center gap-1 text-14 font-semibold text-soft"))
		.children(
			...Array.map(tiers, tier =>
				h.span.key(tier).class(cn("w-3.5")).children(tierMark({ tier, h })),
			),
			h.span.class(cn("ml-1")).children("5 tiers"),
		)

type TileInput = Shown & { readonly model: Model; readonly h: View }

const badgeTile = ({ category, achievement, model, h }: TileInput) => {
	const { id, name, requirement, earned } = achievement

	if (earned.kind === "secret")
		return h.div
			.class(tile)
			.children(
				h.span
					.class(tileBadge)
					.children(badge({ picture: "secret", paint: category.paint, rim: "wood", h })),
				h.span
					.class(cn("min-w-0"))
					.children(
						h.span.class(names).children("Secret"),
						h.span
							.class(cn(note, "mt-1 block leading-snug text-pretty"))
							.children("Keep playing to find out"),
					),
			)

	return DialogTrigger(h, {
		element: h.button
			.id(`badge-${id}`)
			.class(
				cn(focusRing, tile, "group transition-transform duration-160 ease-out active:scale-98"),
			),
		props: { open: model.open && Option.contains(model.shown, id), popupId: dialogId },
		onPress: ({ method }) => AchievementsMessage.OpenedBadge({ id, method }),
	}).children(
		h.span
			.class(
				cn(
					tileBadge,
					"transition-transform duration-200 ease-out group-hover:-translate-y-1 group-hover:-rotate-2",
				),
			)
			.children(badge({ picture: id, paint: category.paint, rim: rimOf(achievement), h })),
		h.span
			.class(cn("min-w-0"))
			.children(
				h.span.class(names).children(name),
				h.span.class(cn(note, "mt-1 block leading-snug text-pretty")).children(requirement),
				...(earned.kind === "tiers" ? [tierRow(h)] : []),
			),
	)
}

/** A small hexagon in a category's colour. */
const categoryMark = ({ paint }: Category, h: View) =>
	h.span
		.attr("aria-hidden", "true")
		.class(cn("h-5 w-4.5 flex-none clip-hex"))
		.style({ backgroundColor: paint.base })

const categoryNav = (h: View) =>
	h.nav
		.attr("aria-label", "Categories")
		.class(
			cn(
				"sticky top-3 z-2 -mx-1 category-nav flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl bg-paper p-1 shadow-paper phone:-mx-3 phone:w-auto phone:max-w-none",
			),
		)
		.children(
			...Array.map(categories, category =>
				h.a
					.key(category.id)
					.attr("href", `#${category.id}`)
					.class(
						cn(
							focusRing,
							"flex min-h-11 flex-none category-link items-center gap-2 rounded-xl px-3 text-16 font-bold whitespace-nowrap focus-visible:-outline-offset-3",
						),
					)
					.children(categoryMark(category, h), category.short),
			),
		)

const categorySection = (category: Category, model: Model, h: View) =>
	h.section
		.key(category.id)
		.id(category.id)
		.attr("aria-labelledby", `${category.id}-name`)
		.class(cn("scroll-mt-20 rounded-3xl bg-paper px-5 pt-5 pb-4 shadow-paper phone:px-2.5"))
		.children(
			h.div
				.class(cn("mb-2 flex items-center gap-2.5 px-2.5"))
				.children(
					categoryMark(category, h),
					h.h2
						.id(`${category.id}-name`)
						.class(cn("text-26 leading-tight font-extrabold phone:text-22"))
						.children(category.name),
					h.span
						.class(cn("ml-auto text-18 font-bold text-soft tabular-nums"))
						.children(
							String(category.achievements.length),
							h.span.class(cn("sr-only")).children(" badges"),
						),
				),
			h.ul
				.class(cn("grid badge-grid gap-x-4 gap-y-1"))
				.children(
					...Array.map(category.achievements, achievement =>
						h.li.key(achievement.id).children(badgeTile({ category, achievement, model, h })),
					),
				),
		)

type PickerInput = {
	readonly counts: ReadonlyArray<number>
	readonly tier: Tier
	readonly h: View
}

/** The five tiers side by side, on a plate that slides to the one picked. */
const tierPicker = ({ counts, tier, h }: PickerInput) =>
	TierPicker(h, {
		props: { value: tier, items: Array.map(tiers, value => ({ value })) },
		onEmit: { Picked: ({ value }) => AchievementsMessage.PickedTier({ tier: value }) },
		view: group =>
			group
				.root(h.div.class(cn("relative mt-5 grid w-full grid-cols-5")).attr("aria-label", "Tiers"))
				.children(
					h.span
						.attr("aria-hidden", "true")
						.class(
							cn(
								"absolute inset-y-0 left-0 w-1/5 tier-plate rounded-xl bg-peg transition-transform duration-200 ease-in-out",
							),
						)
						.style({ "--index": String(tiers.indexOf(tier)) }),
					...Array.map(Array.zip(tiers, counts), ([value, count]) =>
						group
							.radio({
								element: h.button
									.id(`tier-${value}`)
									.class(
										cn(
											focusRing,
											"relative grid justify-items-center gap-0.5 rounded-xl px-0.5 pt-2.5 pb-2 transition-transform duration-120 ease-out active:scale-96",
										),
									),
								value,
							})
							.children(
								h.span.class(cn("mb-0.5 w-6.5")).children(tierMark({ tier: value, h })),
								h.span
									.class(cn("text-17 leading-tight font-extrabold tabular-nums phone:text-16"))
									.children(count.toLocaleString("en-US")),
								h.span
									.class(cn("text-13 leading-tight font-semibold text-soft"))
									.children(Str.capitalize(value)),
							),
					),
				),
	})

const badgeDetail = ({ category, achievement, model, h }: TileInput) => {
	const { id, earned } = achievement
	const rim = earned.kind === "tiers" ? model.tier : "wood"

	return {
		// A new key brings the light over the badge again.
		badge: h.div
			.key(`${id}-${rim}`)
			.attr("data-slot", "badge")
			.attr("data-rim", rim)
			.class(cn("relative mx-auto mt-5 w-46 phone:w-42"))
			.children(
				badge({ picture: id, paint: category.paint, rim, h }),
				h.div
					.attr("aria-hidden", "true")
					.class(cn("absolute inset-0 overflow-hidden clip-badge"))
					.children(h.div.class(cn("h-full w-1/2 badge-gleam"))),
			),
		tiers: Match.value(earned).pipe(
			Match.when({ kind: "tiers" }, ({ counts }) => [tierPicker({ counts, tier: model.tier, h })]),
			Match.orElse(() => []),
		),
	}
}

/** The badge held up: large, with its story, and every tier it comes in. */
const badgeDialog = (model: Model, h: View) =>
	Drawer(h, {
		key: dialogId,
		props: { id: dialogId, open: model.open, openMethod: model.method },
		onEmit: {
			RequestedOpen: Function.constUndefined,
			RequestedClose: () => AchievementsMessage.ClosedBadge(),
			Settled: Function.constUndefined,
			Snapped: Function.constUndefined,
		},
		view: drawer =>
			h.div.class(cn("contents")).children(
				drawer.portal(h.div)?.children(
					drawer.backdrop(
						h.div.class(
							cn(
								"fixed inset-0 bg-dusk/55 transition-opacity duration-200 ease-out data-ending-style:opacity-0 data-ending-style:duration-140 data-starting-style:opacity-0",
							),
						),
					),
					drawer
						.viewport(h.div.class(cn("fixed inset-0 not-phone:grid not-phone:place-items-center")))
						.children(
							...model.shown.pipe(
								Option.flatMap(findShown),
								Option.map(({ category, achievement }) => {
									const detail = badgeDetail({ category, achievement, model, h })

									return drawer
										.popup(
											h.div.class(
												cn(
													"rounded-3xl bg-paper text-center text-ink shadow-mat outline-none not-phone:badge-mat not-phone:w-108 not-phone:px-6 not-phone:pt-6 not-phone:pb-7 phone:sheet",
												),
											),
										)
										.children(
											drawer
												.content(h.div)
												.children(
													drawer
														.close(
															h.button
																.attr("aria-label", "Close")
																.class(
																	cn(
																		focusRing,
																		"absolute top-2.5 right-2.5 z-1 grid size-11 place-items-center rounded-full text-26 leading-none text-soft active:scale-95",
																	),
																),
														)
														.children("×"),
													detail.badge,
													drawer
														.title(
															h.h2.class(
																cn(
																	"mt-3 text-26 leading-tight font-black tracking-tight text-balance",
																),
															),
														)
														.children(achievement.name),
													h.p.class(cn(note, "text-balance")).children(achievement.description),
													drawer
														.description(
															h.p.class(
																cn(
																	"mx-auto mt-4 max-w-86 text-18 leading-snug font-bold text-balance",
																),
															),
														)
														.children(achievement.requirement),
													...detail.tiers,
												),
										)
								}),
								Option.toArray,
							),
						),
				),
			),
	})

const count = Num.sumAll(Array.map(categories, ({ achievements }) => achievements.length))

/** Every badge there is. Nobody's progress is shown, since the game does not keep it yet. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const AchievementsPage = Html.component({
	name: "AchievementsPage",
	props: Schema.Struct({}),
	model: Model,
	message: AchievementsMessage,
}).make({
	init: () => ({ shown: Option.none(), open: false, method: "mouse", tier: top }),
	update: {
		OpenedBadge: ($, { id, method }) =>
			$.evolve({ shown: Option.some(id), open: true, method, tier: top }),
		ClosedBadge: $ => $.evolve({ open: false }),
		PickedTier: ($, { tier }) => $.evolve({ tier }),
	},
	head: () => [Head.title("Settle · Achievements")],
	view: (h, model) =>
		h.main
			.class(cn("mx-auto max-w-310 px-8 pt-6 pb-20 phone:px-4.5 phone:pt-3 phone:pb-14"))
			.children(
				h.a
					.attr("href", "/")
					.class(
						cn(
							focusRing,
							"-ml-2 inline-flex min-h-11 items-center rounded-lg px-2 font-bold whitespace-nowrap underline decoration-ink/30 decoration-2 underline-offset-4 active:scale-97",
						),
					)
					.children("Back to Settle"),
				h.h1
					.class(cn("mt-3 text-title leading-none font-black tracking-display"))
					.children("Achievements"),
				h.p
					.class(cn("mt-4 max-w-150 text-lead leading-tight font-medium text-pretty"))
					.children(
						`${count} badges to earn. Sign in, and sit down with at least two other people. Guests count, bots do not.`,
					),
				h.p
					.class(cn("mt-3 mb-7 max-w-150 text-16 text-faded text-pretty"))
					.children(
						"Play by the usual rules: 10 points to win, a card limit of 7 and no friendly robber. You may hide the bank and set any turn timer.",
					),
				categoryNav(h),
				h.div
					.class(cn("mt-6 grid gap-7"))
					.children(...Array.map(categories, category => categorySection(category, model, h))),
				badgeDialog(model, h),
			),
})
