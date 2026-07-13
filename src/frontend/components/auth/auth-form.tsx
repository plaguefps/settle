import { Link } from "@tanstack/react-router"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import { Badge } from "@/frontend/components/ui/badge"
import { Button } from "@/frontend/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
import { useLastAuthProvider } from "@/frontend/hooks/use-last-auth-provider"
import { SOCIAL_AUTH_PROVIDERS, type AuthProvider } from "@/shared/auth/social-providers"
import { authClient } from "@/shared/lib/auth-client"
import {
	clearPendingAuthProvider,
	setPendingAuthProvider,
} from "@/shared/lib/auth-provider-storage"
import { cn } from "@/shared/lib/utils"

type ProviderConfig = {
	id: AuthProvider
	label: string
	className: string
	icon: ReactNode
}

const providerUi: Record<AuthProvider, Omit<ProviderConfig, "id">> = {
	discord: {
		label: "Continue with Discord",
		className:
			"border-transparent bg-[#5865F2] text-white hover:bg-[#4752C4] hover:text-white dark:border-transparent dark:bg-[#5865F2] dark:text-white dark:hover:bg-[#4752C4] dark:hover:text-white",
		icon: <DiscordIcon />,
	},
	google: {
		label: "Continue with Google",
		className: "border-border bg-card text-foreground hover:bg-muted",
		icon: <GoogleIcon />,
	},
}

const providers = SOCIAL_AUTH_PROVIDERS.map(id => ({
	id,
	...providerUi[id],
}))

/** Social-only sign-in for Discord and Google. */
export function AuthForm() {
	const lastUsedProvider = useLastAuthProvider()
	const [pendingProvider, setPendingProvider] = useState<AuthProvider | null>(null)

	async function handleSignIn(provider: AuthProvider) {
		setPendingProvider(provider)
		setPendingAuthProvider(provider)

		const { error } = await authClient.signIn.social({
			provider,
			callbackURL: "/",
		})

		if (error) {
			clearPendingAuthProvider()
			setPendingProvider(null)
			toast.error(error.message)
		}
	}

	return (
		<div className="page-atmosphere flex min-h-screen flex-col">
			<header className="flex items-center justify-between px-4 py-4 sm:px-6">
				<Link to="/" className="text-2xl font-bold tracking-tight text-primary no-underline">
					Settle
				</Link>
			</header>

			<main className="flex flex-1 animate-page-enter items-center justify-center px-4 pb-12">
				<Card className="surface-glass w-full max-w-md shadow-none">
					<CardHeader className="space-y-2 pb-2 text-center">
						<CardTitle className="text-2xl tracking-tight">Log in</CardTitle>
						<p className="text-sm text-muted-foreground">
							Sign in with a social account to save your progress across sessions.
						</p>
					</CardHeader>
					<CardContent className="space-y-3 pt-4">
						{providers.map(provider => {
							const isLastUsed = lastUsedProvider === provider.id
							const isPending = pendingProvider === provider.id

							return (
								<Button
									key={provider.id}
									type="button"
									variant={provider.id === "discord" ? "default" : "outline"}
									className={cn("relative h-11 w-full justify-center gap-2", provider.className)}
									disabled={pendingProvider !== null}
									onClick={() => void handleSignIn(provider.id)}
								>
									{provider.icon}
									<span>{isPending ? "Redirecting…" : provider.label}</span>
									{isLastUsed ? (
										<Badge
											variant="secondary"
											className="absolute top-1/2 right-2 -translate-y-1/2"
										>
											Last used
										</Badge>
									) : null}
								</Button>
							)
						})}

						<p className="pt-2 text-center">
							<Link
								to="/"
								className="text-sm text-muted-foreground transition-colors hover:text-foreground hover:underline"
							>
								Continue as Guest
							</Link>
						</p>
					</CardContent>
				</Card>
			</main>
		</div>
	)
}

function DiscordIcon() {
	return (
		<svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="currentColor">
			<path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
		</svg>
	)
}

function GoogleIcon() {
	return (
		<svg aria-hidden="true" className="size-5" viewBox="0 0 24 24">
			<path
				fill="#4285F4"
				d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
			/>
			<path
				fill="#34A853"
				d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
			/>
			<path
				fill="#FBBC05"
				d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
			/>
			<path
				fill="#EA4335"
				d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
			/>
		</svg>
	)
}
