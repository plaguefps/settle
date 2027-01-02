import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array } from "effect"
import { Tooltip } from "effect/ui/kit"
import { type CornerControl } from "../../app/corner"
import { Message } from "../../app/message"
import { cn } from "../../lib/cn"
import { focusRing } from "../ui/styles"

/** One of the room's own controls: a small tile that a press pushes into the table. It is dark while what it opens is open. */
export const cornerButton = cva(
	cn(
		focusRing,
		"relative grid size-11 flex-none place-items-center rounded-xl shadow-tag transition-press duration-120 ease-out active:translate-y-0.5 active:shadow-none",
		// Small on a phone, to fit beside the board. A finger may still land just beside it.
		"phone:size-9 phone:after:absolute phone:after:-inset-1",
	),
	{
		variants: {
			open: { true: "bg-ink text-white", false: "bg-paper text-ink hover:bg-white" },
		},
	},
)

type IconInput<M> = {
	/** Shapes drawn with a round pen. */
	readonly lines: ReadonlyArray<string>
	/** Shapes filled in. */
	readonly solids: ReadonlyArray<string>
	readonly h: Html.H<M>
}

/** The picture on a tile. The words beside it name the control. */
export const cornerIcon = <M>({ lines, solids, h }: IconInput<M>) =>
	h.svg
		.attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" })
		.class(cn("size-6"))
		.children(
			...Array.map(solids, d => h.path.attrs({ d }).class(cn("fill-current"))),
			...Array.map(lines, d =>
				h.path.attrs({
					d,
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "2.2",
					"stroke-linecap": "round",
					"stroke-linejoin": "round",
				}),
			),
		)

type TipInput = {
	readonly control: CornerControl
	readonly label: string
	/** Whether this is the control whose name shows. */
	readonly shown: boolean
	/** Whether what it opens is open, which says its own name. */
	readonly open: boolean
	readonly h: Html.H<Message>
	readonly view: (trigger: Trigger) => View.Content<Message>
}

/** Makes a button the one the name belongs to. */
type Trigger = Parameters<Parameters<typeof Tooltip>[1]["view"]>[0]["trigger"]

/** The name of a tile, for a pointer that rests on it or the keyboard on it. */
export const cornerTip = ({ control, label, shown, open, h, view }: TipInput) =>
	Tooltip(h, {
		key: `tip-${control}`,
		props: {
			open: shown,
			disabled: open,
			side: "right",
			sideOffset: 8,
			delay: 400,
			disableHoverablePopup: true,
			keepOpenWhenFocused: false,
		},
		onEmit: {
			RequestedOpen: () => Message.ShowedTip({ control }),
			RequestedClose: () => Message.HidTip({ control }),
		},
		view: tip =>
			h.div.children(
				view(tip.trigger),
				tip.positioner(h.div.class(cn("z-10 in-window-pixels bg-transparent"))).children(
					tip
						.popup(
							h.div
								.attr("data-slot", "corner-tip")
								// The button says the same to a screen reader.
								.attr("aria-hidden", "true")
								.class(
									cn(
										"tip to-scale rounded-lg bg-ink px-2.5 py-1 text-16 font-bold whitespace-nowrap text-white tabular-nums",
									),
								),
						)
						.children(label),
				),
			),
	})
