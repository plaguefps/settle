import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { PlayerView } from "@settle/game-engine"
import { Function, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html as HtmlModule } from "effect/ui/html"
import { Drawer } from "effect/ui/kit"
import { type Message } from "../../app/message"
import { cn } from "../../lib/cn"

/** The kit drawer's parts, as a sheet uses them. */
export type SheetParts = Pick<
	Parameters<Parameters<typeof Drawer>[1]["view"]>[0],
	| "portal"
	| "viewport"
	| "popup"
	| "content"
	| "title"
	| "description"
	| "close"
	| "initialFocus"
	| "openMethod"
>

/** Whether a click came from the keyboard, which names no pointer. */
export const isKeyPress = ({ pointerType }: { readonly pointerType: string }) => pointerType === ""

type SheetInput = {
	readonly id: string
	readonly open: boolean
	/** What moves focus to the sheet as it opens. The page moves it to a prompt itself. */
	readonly focusedBy: "keyboard" | "pointer" | "page"
}

/**
 * The drawer behind every sheet. It is drawn where the view puts it, since a wide window lays the same
 * mat on the table, and it leaves the board and the rest of the page in use.
 */
export const sheetProps = ({ id, open, focusedBy }: SheetInput) => ({
	id,
	open,
	modal: false as const,
	topLayer: false,
	// The table is drawn inside its trade draft, so the sheets on it would count as the trade's own.
	nested: false,
	disablePointerDismissal: true,
	initialFocus: focusedBy !== "page",
	// The kit then puts focus on the sheet and not on a control in it, whatever the pointer was.
	openMethod: focusedBy === "keyboard" ? ("keyboard" as const) : ("touch" as const),
})

/** What a sheet's component hears of it: only the wish to put it away, however that was asked for. */
export const sheetEvents = <A>(requestedClose: () => A) => ({
	RequestedOpen: Function.constUndefined,
	RequestedClose: requestedClose,
	Settled: Function.constUndefined,
	Snapped: Function.constUndefined,
})

/** A `div` with its classes and attributes, still without children. */
export type Div = ReturnType<Html.H<Message>["div"]["class"]>

type SheetViewInput<R> = {
	readonly sheet: SheetParts
	/** The sheet's own surface. */
	readonly surface: Div
	/** What the sheet hangs in where the window is wide enough, if anything, such as a speech bubble. */
	readonly frame: Option.Option<Div>
	readonly children: ReadonlyArray<View.Content<Message, R>>
	readonly h: Html.H<Message>
}

/** A sheet with its content, or nothing while it is away. A mouse drags it only by its edge. */
export const sheetView = <R = never>({ sheet, surface, frame, children, h }: SheetViewInput<R>) => {
	// Only a phone's sheet slides away. A mat on the table is gone at once.
	const bare = sheet.popup(surface.class(cn("dragged not-phone:data-ending-style:hidden")))

	// Safari focuses what the kit marks here by itself, with a ring that a press should not bring.
	const popup = (sheet.openMethod === "keyboard" ? sheet.initialFocus(bare) : bare).children(
		sheet.content(h.div.class(cn("contents"))).children(...children),
	)

	return h.div.class(cn("contents")).children(
		sheet.portal(h.div.class(cn("contents")))?.children(
			Option.match(frame, {
				onNone: () => popup,
				onSome: frame => sheet.viewport(frame).children(popup),
			}),
		),
	)
}

const PromptMessage = UiSchema.TaggedEnum({
	SwipedAway: { question: Schema.String },
	SlidAway: {},
	Answered: { view: PlayerView, busy: Schema.Boolean },
})

export const PromptEvents = UiSchema.TaggedEnum({
	/** A swipe put away a question that allows it, and its sheet is out of sight. The consumer gives the room its answer. */
	SwipedAway: {},
})

/** Whether a swipe put away the question that is asked now. */
const isAway = (
	{ swipeable }: { readonly swipeable: Option.Option<string> },
	{ away }: { readonly away: Option.Option<string> },
) => Option.exists(swipeable, question => Option.contains(away, question))

/** For a sheet whose question no swipe answers. */
export const staysUp = { SwipedAway: Function.constUndefined }

/**
 * A sheet the game puts up: it asks something of this seat, and leaves once the room has the answer.
 * Escape does not put it away, and a swipe does only where `swipeable` names the question; otherwise
 * the sheet slides back. While it leaves it still shows what it asked, which the view on screen no
 * longer holds.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const Prompt = HtmlModule.component({
	name: "Prompt",
	props: Schema.Struct({
		id: Schema.String,
		/** Whether the view on screen asks it. */
		asks: Schema.Boolean,
		view: PlayerView,
		busy: Schema.Boolean,
		/** What tells this question from the next one, if a swipe may put it away. */
		swipeable: Schema.Option(Schema.String),
	}),
	model: Schema.Struct({
		/** The question a swipe put away. The next one comes up again. */
		away: Schema.Option(Schema.String),
		/** Whether the room has yet to be told of it. */
		untold: Schema.Boolean,
		last: Schema.Option(Schema.Struct({ view: PlayerView, busy: Schema.Boolean })),
	}),
	message: PromptMessage,
	events: PromptEvents,
}).make({
	init: () => ({ away: Option.none(), untold: false, last: Option.none() }),
	onPropsChange: (props, previous) =>
		previous.asks && !props.asks
			? PromptMessage.Answered({ view: previous.view, busy: previous.busy })
			: // oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
				undefined,
	update: {
		SwipedAway: ($, { question }) =>
			// An answer on its way to the room stands.
			$.props.busy
				? $.model
				: $.evolve({
						away: Option.some(question),
						untold: true,
						last: Option.some({ view: $.props.view, busy: true }),
					}),
		// The answer redraws the table, which would hold up the frames of a slide still under way.
		SlidAway: $ => {
			const told = $.evolve({ untold: false })

			// The question may have run out meanwhile, and the answer is not for the next one.
			return $.model.untold && isAway($.props, $.model)
				? told.emit(PromptEvents.SwipedAway())
				: told
		},
		Answered: ($, { view, busy }) => $.evolve({ last: Option.some({ view, busy }) }),
	},
	parts: (p, model) => {
		const { id, asks, view, busy, swipeable } = p.props
		const open = asks && !isAway(p.props, model)

		return p.child(Drawer, {
			props: sheetProps({ id, open, focusedBy: "page" }),
			onEmit: {
				...sheetEvents(Function.constUndefined),
				RequestedClose: ({ reason }) =>
					swipeable.pipe(
						Option.filter(() => reason === "swipe"),
						Option.map(question => PromptMessage.SwipedAway({ question })),
						// oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
						Option.getOrUndefined,
					),
				Settled: ({ open }) =>
					// oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
					open ? undefined : PromptMessage.SlidAway(),
			},
			parts: sheet => ({
				...sheet,
				/** The view that asks, or the one that last did. */
				asked: open ? Option.some({ view, busy }) : model.last,
			}),
		})
	},
})
