import { HotkeysProvider } from "@tanstack/react-hotkeys"
import { QueryClient } from "@tanstack/react-query"
import { createRouter as createTanStackRouter } from "@tanstack/react-router"
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query"
import { Toaster } from "./components/ui/sonner"
import { TooltipProvider } from "./components/ui/tooltip"
import { routeTree } from "./routeTree.gen"

export function getRouter() {
	const queryClient = new QueryClient()

	const router = createTanStackRouter({
		routeTree,
		context: { queryClient },
		scrollRestoration: true,
		defaultPreload: "intent",
		defaultPreloadStaleTime: 0,
		Wrap: ({ children }) => (
			<HotkeysProvider>
				<TooltipProvider>
					{children}
					<Toaster closeButton position="top-center" />
				</TooltipProvider>
			</HotkeysProvider>
		),
	})

	setupRouterSsrQueryIntegration({ router, queryClient, wrapQueryClient: true })

	return router
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof getRouter>
	}
}
