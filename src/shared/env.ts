import { createEnv } from "@t3-oss/env-core"
import * as S from "effect/Schema"

const OptionalString = S.optional(S.String)
const OptionalNonEmptyString = S.optional(S.String.check(S.isMinLength(1)))

/** Validated client and server environment variables. */
export const env = createEnv({
	server: {
		SERVER_URL: S.toStandardSchemaV1(OptionalString),
	},
	clientPrefix: "VITE_",
	client: {
		VITE_APP_TITLE: S.toStandardSchemaV1(OptionalNonEmptyString),
	},
	runtimeEnv: import.meta.env,
	emptyStringAsUndefined: true,
})
