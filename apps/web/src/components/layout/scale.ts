import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { makeRadioGroup, Popover } from "effect/ui/kit"
import { Message } from "../../app/message"
import { drawnStep, fitsQuery, ScaleChoice, type ScaleStep } from "../../display/settings"
import { cn } from "../../lib/cn"
import { focusRing, matTitle, paper } from "../ui/styles"
import { cornerButton, cornerIcon, cornerTip } from "./corner-button"

const ScaleGroup = makeRadioGroup({ value: ScaleChoice })

type ScaleInput = {
	readonly scale: ScaleChoice
	/** The steps the window has room for. */
	readonly fitting: ReadonlyArray<ScaleStep>
	readonly h: Html.H<Message>
}

const nameOf = (choice: ScaleChoice) => (choice === "auto" ? "Auto" : `${choice}×`)

/** The choice in force. A window that became too small for the chosen step has the largest one that fits. */
const inForce = ({ scale, fitting }: Omit<ScaleInput, "h">): ScaleChoice =>
	scale === "auto"
		? scale
		: drawnStep({
				choice: scale,
				matches: query => Array.some(fitting, step => fitsQuery(step) === query),
			})

const scaleChoices = ({ scale, fitting, h }: ScaleInput) => {
	const choices: ReadonlyArray<ScaleChoice> = ["auto", ...fitting]

	return ScaleGroup(h, {
		key: "scale",
		props: {
			value: inForce({ scale, fitting }),
			items: Array.map(choices, value => ({ value })),
		},
		onEmit: { Picked: ({ value }) => Message.ChoseScale({ choice: value }) },
		view: parts =>
			parts
				.root(h.div)
				.attr("aria-labelledby", "scale-title")
				.class(cn("grid grid-cols-3 gap-2 pb-2"))
				.children(
					...Array.map(choices, value =>
						parts
							.radio({ element: h.button, value })
							.key(value)
							.id(`scale-${value}`)
							.class(
								cn(
									focusRing,
									"min-h-11 rounded-lg bg-plain font-bold tabular-nums transition-press duration-120 ease-out active:scale-97 data-checked:bg-ink data-checked:text-white",
								),
							)
							.children(nameOf(value)),
					),
				),
	})
}

/** How large the interface is, one press away. */
export const scalePopover = ({
	scale,
	fitting,
	open,
	tip,
	h,
}: ScaleInput & { readonly open: boolean; readonly tip: boolean }) => {
	const label = `Interface Size ${nameOf(inForce({ scale, fitting }))}`

	return Popover(h, {
		key: "scale",
		props: { open, side: "right", align: "start", sideOffset: 8, collisionPadding: 12 },
		onEmit: {
			RequestedOpen: () => Message.ToggledScale({ open: true }),
			RequestedClose: () => Message.ToggledScale({ open: false }),
			Settled: ({ open }) => Message.ToggledScale({ open }),
		},
		view: popover =>
			h.div.children(
				cornerTip({
					control: "scale",
					label,
					shown: tip,
					open,
					h,
					view: trigger =>
						popover
							.trigger({
								element: trigger(h.button.id("scale-open").class(cornerButton({ open }))),
							})
							.children(
								// Two corners pulled apart.
								cornerIcon({
									solids: [],
									lines: ["M13.5 4.5h6v6M19.5 4.5 13.5 10.5", "M10.5 19.5h-6v-6M4.5 19.5l6-6"],
									h,
								}),
								h.span.class(cn("sr-only")).children(label),
							),
				}),
				popover
					.portal(h.div)
					?.children(
						popover
							.positioner(h.div.class(cn("z-10 in-window-pixels")))
							.children(
								popover
									.popup(
										h.div.class(
											cn(paper, "popup to-scale mat-width w-72 px-4.5 pt-3.5 pb-2.5 outline-none"),
										),
									)
									.children(
										popover
											.title(h.h2.id("scale-title").class(matTitle))
											.children("Interface size"),
										scaleChoices({ scale, fitting, h }),
									),
							),
					),
			),
	})
}
