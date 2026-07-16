import { ManagedRuntime } from "effect"
import { Auth } from "@/backend/services/auth"
/** Pre-provisioned runtime for auth/database effects at HTTP boundaries. */
export const AuthRuntime = ManagedRuntime.make(Auth.layer)
