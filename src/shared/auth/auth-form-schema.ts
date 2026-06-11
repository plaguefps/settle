import * as S from "effect/Schema"

const emailGroup = S.makeFilterGroup(
	[
		S.isMaxLength(256, { message: "Email must be shorter than 256 characters." }),
		S.isTrimmed({ message: "Email must not contain any leading or trailing whitespace" }),
		S.isPattern(/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*$/, {
			message: "Please enter a valid email address.",
		}),
	],
	{
		title: "email",
		description: "represents a valid email address.",
	},
)

const EmailSchema = S.String.pipe(S.check(emailGroup))

/** Validates lobby login form values. */
export const LoginAuthFormSchema = S.Struct({
	email: EmailSchema,
	password: S.String.check(S.isMinLength(1, { expected: "a password" })),
}).pipe(S.toStandardSchemaV1)

/** Validates lobby signup form values. */
export const SignupAuthFormSchema = S.Struct({
	name: S.String.check(S.isMinLength(1, { expected: "a name" })),
	email: EmailSchema,
	password: S.String.check(S.isMinLength(8, { expected: "a password of at least 8 characters" })),
}).pipe(S.toStandardSchemaV1)
