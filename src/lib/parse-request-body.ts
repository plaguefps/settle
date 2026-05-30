import { Result } from "better-result"
import { z } from "zod"
import { ValidationError } from "@/errors/validation"

/** Parses request body. */
export function parseRequestBody<T>(
	request: Request,
	schema: z.ZodType<T>,
	invalidMessage: string,
): Promise<Result<T, ValidationError>> {
	return Result.tryPromise({
		try: async () => schema.parse(await request.json()),
		catch: cause =>
			new ValidationError({
				message: cause instanceof z.ZodError ? invalidMessage : "Invalid request body",
				cause,
			}),
	})
}
