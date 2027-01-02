import type { ToastData } from "effect/ui/kit"
import { Array, Option, Schema } from "effect"
import { Component } from "effect/ui"
import { Html } from "effect/ui/html"
import { Toaster, ToasterRelay, ToastProvider } from "effect/ui/kit"
import { App } from "../../app/application"
import { cn } from "../../lib/cn"
import { dot, focusRing } from "../ui/styles"

const isColor = Schema.is(Schema.Literals(["red", "blue", "orange", "white"]))

/** The paint of the seat a piece of news is about, which it carries as its type. */
const newsColor = (toast: ToastData) =>
	Option.fromUndefinedOr(toast.type).pipe(
		Option.filter(isColor),
		Option.getOrElse(() => "white" as const),
	)

const card = cn(
	"news-card select-none flex min-h-16.5 items-center gap-3 rounded-2xl bg-paper pt-2.5 pr-2 pb-3 pl-4 text-16 leading-tight text-ink shadow-paper",
)

/** The root: the app, and the news it lays on the table. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const Shell = Html.component({
	name: "Shell",
	props: App.props,
	model: Schema.Struct({}),
	message: Schema.Never,
})
	.make({
		init: () => ({}),
		update: $ => $.model,
		view: h =>
			ToastProvider(h, {
				props: { limit: 3, timeout: 6000, swipeDirections: ["up", "left", "right"] },
				view: toastProvider =>
					h.div.children(
						App(h, { props: h.props }),
						ToasterRelay(h, {}),
						toastProvider.viewport(h.div.class(cn("news-stack fixed z-30"))).children(
							...Array.map(toastProvider.toasts, toast =>
								toastProvider.root({ element: h.div.class(card), toast }).children(
									h.span
										.attr("aria-hidden", "true")
										.class(cn(dot({ color: newsColor(toast) }), "h-8.5 w-5")),
									h.div.class(cn("min-w-0 flex-1")).children(
										toastProvider
											.title({ element: h.p.class(cn("text-18 font-extrabold")), toast })
											.children(toast.title),
										...Option.fromUndefinedOr(toast.description).pipe(
											Option.map(note =>
												toastProvider
													.description({ element: h.p.class(cn("text-soft")), toast })
													.children(note),
											),
											Option.toArray,
										),
									),
									toastProvider
										.close({
											element: h.button
												.attr("aria-label", "Dismiss")
												.class(
													cn(
														focusRing,
														"grid size-11 place-items-center rounded-full text-22 leading-none text-soft",
													),
												),
											toast,
										})
										.children("×"),
								),
							),
						),
					),
			}),
	})
	.pipe(Component.provide(Toaster.layer))
