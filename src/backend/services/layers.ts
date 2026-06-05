import { Layer, ManagedRuntime } from "effect"
import { Auth } from "@/backend/services/auth"
import { Database } from "@/backend/services/database"

/** Live layer stack for database + auth services. */
export const AppLive = Auth.layer.pipe(Layer.provide(Database.layer))

/** Pre-provisioned runtime for auth/database effects at HTTP boundaries. */
export const AuthRuntime = ManagedRuntime.make(AppLive)

/** Services available from {@link AuthRuntime}. */
export type AuthServices = typeof Auth | typeof Database
