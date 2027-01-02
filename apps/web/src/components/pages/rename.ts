import type { AppModel } from "../../app/root"
import type { Html } from "effect/ui/html"
import { Option } from "effect"
import { Popover } from "effect/ui/kit"
import { Message } from "../../app/message"
import { cn } from "../../lib/cn"
import { nameField } from "../ui/name-field"
import { pressable } from "../ui/pressable"
import { seatName } from "../ui/seat-name"
import { button, focusRing, paper } from "../ui/styles"

const pencil = (h: Html.H<Message>) =>
	h.svg
		.attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" })
		.class(cn("size-5 flex-none text-soft"))
		.children(
			h.path.attrs({
				d: "M4.5 19.5l1-4.2L16.2 4.6a2.3 2.3 0 0 1 3.2 3.2L8.7 18.5zM14 6.8l3.2 3.2",
				fill: "none",
				stroke: "currentColor",
				"stroke-width": "2",
				"stroke-linejoin": "round",
			}),
		)

type YouAreInput = { readonly name: string; readonly h: Html.H<Message> }

/** Your name on your own chair, with a line over it that says it is yours, and two for the name. */
export const youAre = ({ name, h }: YouAreInput) =>
	h.span
		.attr("data-slot", "you")
		.class(cn("line-clamp-3 min-w-0 leading-tight wrap-anywhere"))
		.children(
			h.span.class(cn("block text-14 leading-tight font-medium text-soft")).children("You are "),
			...seatName({ name, h }),
		)

type RenameInput = YouAreInput & Pick<AppModel, "renaming">

/** A guest's own name in the lobby, which opens the slip that changes it. */
export const renamePopover = ({ name, renaming, h }: RenameInput) => {
	const { text, problem } = Option.getOrElse(renaming, () => ({ text: "", problem: Option.none() }))

	return Popover(h, {
		key: "rename",
		props: {
			open: Option.isSome(renaming),
			side: "bottom",
			align: "start",
			sideOffset: 8,
			collisionPadding: 12,
		},
		onEmit: {
			RequestedOpen: () => Message.ToggledRename({ open: true }),
			RequestedClose: () => Message.ToggledRename({ open: false }),
			Settled: ({ open }) => Message.ToggledRename({ open }),
		},
		view: popover =>
			h.div.class(cn("min-w-0 flex-1")).children(
				popover
					.trigger({
						element: h.button
							.id("rename-open")
							.class(
								cn(
									focusRing,
									"flex min-h-11 max-w-full items-center gap-2 rounded-lg text-left font-extrabold active:scale-97 phone:gap-1",
								),
							),
					})
					.children(
						youAre({ name, h }),
						pencil(h),
						h.span.class(cn("sr-only")).children(", change your name"),
					),
				popover.portal(h.div)?.children(
					popover.positioner(h.div.class(cn("z-10 in-window-pixels"))).children(
						popover
							.popup(
								h.div
									.attr("aria-label", "Change your name")
									.class(cn(paper, "popup to-scale mat-width w-72 px-4.5 py-4 outline-none")),
							)
							.children(
								nameField({
									id: "rename",
									text,
									problem,
									onType: text => Message.TypedRename({ text }),
									onSubmit: Message.SubmittedRename(),
									h,
								}),
								h.div.class(cn("mt-3.5 flex justify-end")).children(
									pressable({
										element: h.button.id("rename-save").class(button()),
										disabled: false,
										onPress: Message.SubmittedRename(),
									}).children("Save"),
								),
							),
					),
				),
			),
	})
}
