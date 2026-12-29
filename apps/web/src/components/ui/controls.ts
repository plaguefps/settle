import type { Message } from "../../app/message"
import type { Html } from "effect/ui/html"
import type { Slider, SwitchParts } from "effect/ui/kit"
import { cn } from "../../lib/cn"

export type SliderParts = Parameters<Parameters<typeof Slider>[1]["view"]>[0]

/** A slider's own `<input>`, inside its knob. */
export type SliderInput = Html.VoidElement<
	Message,
	never,
	Html.EventsOf<"input">,
	HTMLInputElement,
	"input"
>

export const knobRing = cn(
	"has-focus-visible:outline-3 has-focus-visible:outline-offset-3 outline-focus",
)

type GrooveInput = {
	readonly parts: SliderParts
	/** The slider's control, with the way it takes a touch. */
	readonly control: ReturnType<SliderParts["control"]>
	readonly input: SliderInput
	readonly h: Html.H<Message>
}

/** A groove in the table with a painted knob in it. */
export const groove = ({ parts, control, input, h }: GrooveInput) =>
	control
		.class(cn("flex h-11 cursor-pointer items-center px-3.5 data-disabled:opacity-60"))
		.children(
			parts
				.track(h.div)
				.class(
					cn(
						"relative h-3 flex-1 before:absolute before:-inset-x-3.5 before:inset-y-0 before:rounded-lg before:bg-groove",
					),
				)
				.children(
					parts.indicator(h.div).class(cn("absolute inset-y-0 groove-paint rounded-lg bg-ink")),
					parts
						.thumb({ element: h.div, input })
						.class(
							cn(
								knobRing,
								"absolute top-1/2 groove-knob size-7 rounded-lg border-3 border-paper bg-main shadow-knob transition-press duration-120 ease-out data-dragging:scale-110",
							),
						),
				),
		)

/** The switch itself, beside its name. The root that holds both is a `group`. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view, called with the parent's h as every view is.
export const switchFace = (h: Html.H<Message>, parts: SwitchParts<Message>) =>
	h.span
		.class(
			cn(
				"flex h-8 w-13.5 flex-none rounded-xl bg-groove-low p-1 transition-colors duration-140 group-data-checked:bg-lumber",
			),
		)
		.children(
			parts
				.thumb(h.span)
				.class(
					cn(
						"size-6 rounded-lg bg-paper shadow-dot transition-transform duration-180 ease-out data-checked:translate-x-5.5",
					),
				),
		)
