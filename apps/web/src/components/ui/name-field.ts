import type { Html } from "effect/ui/html"
import { guestNameLimit } from "@settle/protocol"
import { Option } from "effect"
import { Field } from "effect/ui/kit"
import { cn } from "../../lib/cn"
import { focusRing } from "./styles"

type NameFieldInput<M> = {
	readonly id: string
	readonly text: string
	/** What is wrong with the name, once the player tried to use it. */
	readonly problem: Option.Option<string>
	readonly onType: (text: string) => M
	/** Enter in the field. */
	readonly onSubmit: M
	readonly h: Html.H<M>
}

/** The label over a name. */
const nameLabel = cn("mb-1.5 block text-16 font-bold")

/** Where a guest types what the others will call them. */
export const nameField = <M>({ id, text, problem, onType, onSubmit, h }: NameFieldInput<M>) =>
	h.form
		.attr("novalidate", "")
		.on("submit", onSubmit)
		.children(
			Field(h, {
				key: id,
				props: { id, invalid: Option.isSome(problem) },
				view: field =>
					field.root(h.div).children(
						field.label(h.label.class(nameLabel)).children("Your name"),
						field
							.control(h.input)
							.class(
								cn(
									focusRing,
									"min-h-12 w-full rounded-xl border-2 border-ink/25 bg-paper px-3.5 text-20 font-bold text-ink data-invalid:border-short",
								),
							)
							.attrs({
								type: "text",
								maxlength: String(guestNameLimit),
								autocomplete: "nickname",
								autocapitalize: "words",
								spellcheck: "false",
								enterkeyhint: "done",
							})
							.value(text)
							.on("input", ({ value }) => onType(value)),
						field
							.error(h.p.class(cn("mt-1.5 text-16 font-semibold text-short")))
							?.children(h.span.id(`${id}-problem`).children(Option.getOrElse(problem, () => ""))),
					),
			}),
		)
