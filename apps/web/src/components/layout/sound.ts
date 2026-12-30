import type { Html } from "effect/ui/html"
import { Array } from "effect"
import { Popover, Slider, Switch } from "effect/ui/kit"
import { Message } from "../../app/message"
import { heardVolume, type SoundSettings, volumeLimit } from "../../audio/settings"
import { cn } from "../../lib/cn"
import { groove, switchFace } from "../ui/controls"
import { cornerButton, focusRing, matTitle, paper } from "../ui/styles"

type SoundInput = {
	readonly sound: SoundSettings
	readonly h: Html.H<Message>
}

/** The volume in words. Muted is not the same as a volume of nothing. */
const level = ({ volume, muted }: SoundSettings) => (muted ? "Off" : `${volume}%`)

/** A loudspeaker, with more waves the louder it is and a cross when nothing is heard. */
const speaker = ({ sound, h }: SoundInput) => {
	const heard = heardVolume(sound)

	const lines =
		heard === 0
			? ["m16 9.5 5 5m0-5-5 5"]
			: ["M15.5 9.3a3.8 3.8 0 0 1 0 5.4", ...(heard > 50 ? ["M18 6.8a7.4 7.4 0 0 1 0 10.4"] : [])]

	return h.svg
		.attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" })
		.class(cn("size-6 flex-none"))
		.children(
			h.path.attrs({ d: "M4 9.5h3.5L12.5 5v14l-5-4.5H4z" }).class(cn("fill-current")),
			...Array.map(lines, d =>
				h.path.attrs({
					d,
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "2",
					"stroke-linecap": "round",
				}),
			),
		)
}

const volumeSlider = ({ sound, h }: SoundInput) =>
	Slider(h, {
		key: "volume",
		props: {
			value: sound.volume,
			min: volumeLimit.minimum,
			max: volumeLimit.maximum,
			step: volumeLimit.step,
			largeStep: 2 * volumeLimit.step,
		},
		onEmit: {
			Moved: ({ value }) => Message.MovedVolume({ volume: Array.ensure(value)[0] ?? 0 }),
			Committed: () => Message.ReleasedVolume(),
		},
		view: parts =>
			groove({
				parts,
				// Nothing scrolls under this slider, so a finger on it only ever moves it.
				control: parts.control(h.div).class(cn("touch-none")),
				input: h.input
					.id("volume")
					.attr("aria-labelledby", "volume-name")
					.attr("aria-valuetext", level(sound)),
				h,
			}),
	})

const muteSwitch = ({ sound, h }: SoundInput) =>
	Switch(h, {
		props: { checked: sound.muted },
		onToggle: ({ checked }) => Message.ToggledMute({ muted: checked }),
		view: parts =>
			parts
				.root(h.button)
				.id("mute")
				.class(
					cn(
						focusRing,
						"group flex min-h-11 w-full items-center justify-between gap-3 rounded-lg text-left font-bold",
					),
				)
				.children("Mute", switchFace(h, parts)),
	})

/** The volume at a glance, and one press away the slider and the switch that set it. */
export const soundPopover = ({ sound, open, h }: SoundInput & { readonly open: boolean }) =>
	Popover(h, {
		key: "sound",
		props: { open, side: "bottom", align: "start", sideOffset: 8, collisionPadding: 12 },
		onEmit: {
			RequestedOpen: () => Message.ToggledSound({ open: true }),
			RequestedClose: () => Message.ToggledSound({ open: false }),
			Settled: ({ open }) => Message.ToggledSound({ open }),
		},
		view: popover =>
			h.div.children(
				popover
					.trigger({ element: h.button.id("sound-open").class(cn(cornerButton, "gap-1.5")) })
					.children(
						speaker({ sound, h }),
						h.span.class(cn("sr-only")).children("Sound "),
						// As wide as its longest, so the link beside it stays put.
						h.span
							.attr("data-slot", "volume")
							.class(cn("inline-block min-w-11 text-left tabular-nums"))
							.children(level(sound)),
					),
				// The arrow keys set the volume from anywhere, so it is said here. The open slider says its own.
				h.span
					.id("volume-status")
					.attr("aria-live", open ? "off" : "polite")
					.class(cn("sr-only"))
					.children(`Volume ${level(sound)}`),
				popover
					.portal(h.div)
					?.children(
						popover
							.positioner(h.div.class(cn("z-10")))
							.children(
								popover
									.popup(
										h.div.class(
											cn(paper, "popup mat-width w-72 px-4.5 pt-3.5 pb-2.5 outline-none"),
										),
									)
									.children(
										popover.title(h.h2.class(matTitle)).children("Sound"),
										h.div
											.class(cn("flex items-baseline justify-between gap-3 font-bold"))
											.children(
												h.span.id("volume-name").children("Sound effects"),
												h.span
													.attr("aria-hidden", "true")
													.class(cn("text-20 font-extrabold tabular-nums"))
													.children(level(sound)),
											),
										volumeSlider({ sound, h }),
										muteSwitch({ sound, h }),
									),
							),
					),
			),
	})
