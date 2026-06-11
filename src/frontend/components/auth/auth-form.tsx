import type { ReactNode } from "react"
import { useForm } from "@tanstack/react-form"
import { Link, useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"
import { Button } from "@/frontend/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/frontend/components/ui/field"
import { Input } from "@/frontend/components/ui/input"
import { LoginAuthFormSchema, SignupAuthFormSchema } from "@/shared/auth/auth-form-schema"
import { authClient } from "@/shared/lib/auth-client"

type AuthFormMode = "login" | "signup"

type LoginFormValues = {
	email: string
	password: string
}

type SignupFormValues = {
	name: string
	email: string
	password: string
}

type AuthFormProps = {
	mode: AuthFormMode
}

/** Shared email/password auth form for login and signup routes. */
export function AuthForm({ mode }: AuthFormProps) {
	if (mode === "login") {
		return <LoginAuthForm />
	}

	return <SignupAuthForm />
}

function LoginAuthForm() {
	const navigate = useNavigate()

	const form = useForm({
		defaultValues: { email: "", password: "" } satisfies LoginFormValues,
		validators: {
			onSubmit: LoginAuthFormSchema,
		},
		onSubmit: async ({ value }) => {
			const { error } = await authClient.signIn.email({
				email: value.email,
				password: value.password,
			})

			if (error) {
				toast.error(error.message)
				return
			}

			void navigate({ to: "/" })
		},
	})

	return (
		<AuthFormShell mode="login">
			<form
				className="space-y-4"
				onSubmit={event => {
					event.preventDefault()
					void form.handleSubmit()
				}}
			>
				<FieldGroup>
					<form.Field name="email">
						{field => (
							<AuthFormField
								field={field}
								id="login-email"
								label="Email"
								type="email"
								autoComplete="email"
							/>
						)}
					</form.Field>

					<form.Field name="password">
						{field => (
							<AuthFormField
								field={field}
								id="login-password"
								label="Password"
								type="password"
								autoComplete="current-password"
							/>
						)}
					</form.Field>
				</FieldGroup>

				<Button type="submit" className="w-full" disabled={form.state.isSubmitting}>
					{form.state.isSubmitting ? "Signing in…" : "Log in"}
				</Button>
			</form>
		</AuthFormShell>
	)
}

function SignupAuthForm() {
	const navigate = useNavigate()

	const form = useForm({
		defaultValues: { name: "", email: "", password: "" } satisfies SignupFormValues,
		validators: {
			onSubmit: SignupAuthFormSchema,
		},
		onSubmit: async ({ value }) => {
			const { error } = await authClient.signUp.email({
				name: value.name,
				email: value.email,
				password: value.password,
			})

			if (error) {
				toast.error(error.message)
				return
			}

			void navigate({ to: "/" })
		},
	})

	return (
		<AuthFormShell mode="signup">
			<form
				className="space-y-4"
				onSubmit={event => {
					event.preventDefault()
					void form.handleSubmit()
				}}
			>
				<FieldGroup>
					<form.Field name="name">
						{field => (
							<AuthFormField
								field={field}
								id="signup-name"
								label="Name"
								type="text"
								autoComplete="name"
							/>
						)}
					</form.Field>

					<form.Field name="email">
						{field => (
							<AuthFormField
								field={field}
								id="signup-email"
								label="Email"
								type="email"
								autoComplete="email"
							/>
						)}
					</form.Field>

					<form.Field name="password">
						{field => (
							<AuthFormField
								field={field}
								id="signup-password"
								label="Password"
								type="password"
								autoComplete="new-password"
							/>
						)}
					</form.Field>
				</FieldGroup>

				<Button type="submit" className="w-full" disabled={form.state.isSubmitting}>
					{form.state.isSubmitting ? "Creating account…" : "Sign up"}
				</Button>
			</form>
		</AuthFormShell>
	)
}

type AuthFormShellProps = {
	mode: AuthFormMode
	children: ReactNode
}

function AuthFormShell({ mode, children }: AuthFormShellProps) {
	const isLogin = mode === "login"

	return (
		<div className="min-h-screen bg-background px-4 py-8">
			<div className="mx-auto w-full max-w-md">
				<Card>
					<CardHeader>
						<CardTitle>{isLogin ? "Log in" : "Sign up"}</CardTitle>
					</CardHeader>
					<CardContent>
						{children}

						<p className="mt-4 text-center text-sm text-muted-foreground">
							{isLogin ? (
								<>
									No account?{" "}
									<Link to="/signup" className="text-primary hover:underline">
										Sign up
									</Link>
								</>
							) : (
								<>
									Already have an account?{" "}
									<Link to="/login" className="text-primary hover:underline">
										Log in
									</Link>
								</>
							)}
						</p>
					</CardContent>
				</Card>
			</div>
		</div>
	)
}

type AuthFormFieldProps = {
	id: string
	label: string
	type: "text" | "email" | "password"
	autoComplete: string
	field: {
		name: string
		state: {
			value: string
			meta: {
				errors: ReadonlyArray<unknown>
				isTouched: boolean
				isValid: boolean
			}
		}
		handleChange: (value: string) => void
		handleBlur: () => void
	}
}

function AuthFormField({ id, label, type, autoComplete, field }: AuthFormFieldProps) {
	const isInvalid =
		(field.state.meta.isTouched || field.state.meta.errors.length > 0) && !field.state.meta.isValid

	return (
		<Field data-invalid={isInvalid}>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Input
				id={id}
				name={field.name}
				type={type}
				autoComplete={autoComplete}
				required
				value={field.state.value}
				onBlur={field.handleBlur}
				onChange={event => field.handleChange(event.target.value)}
				aria-invalid={isInvalid}
			/>
			{isInvalid ? (
				<FieldError
					errors={
						field.state.meta.errors as ReadonlyArray<{ message?: string } | string | undefined>
					}
				/>
			) : null}
		</Field>
	)
}
