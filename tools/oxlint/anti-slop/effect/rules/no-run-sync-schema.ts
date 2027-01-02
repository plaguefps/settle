import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { constantValue, effectApi, memberName, unwrap } from "../shared/imports.ts";

const decoders = new Set([
	"Schema.decodeEffect",
	"Schema.decodeUnknownEffect",
	"Schema.encodeEffect",
	"Schema.encodeUnknownEffect",
]);
const handled = new Set([
	"Effect.catch",
	"Effect.catchAll",
	"Effect.catchCause",
	"Effect.catchAllCause",
	"Effect.orDie",
	"Effect.orElse",
	"Effect.orElseSucceed",
	"Effect.result",
	"Effect.either",
	"Effect.exit",
	"Effect.option",
]);

export const noRunSyncSchemaRule = defineRule({
	meta: {
		type: "problem",
		docs: {
			description:
				"Use synchronous Schema decoders or explicitly handle a codec Effect's failure before running it synchronously.",
		},
		messages: {
			decode:
				"Do not immediately run a fallible Schema codec with Effect.runSync. Use Schema.decodeUnknownSync / Schema.decodeSync / Schema.encodeSync, or handle the SchemaError explicitly before running the Effect.",
		},
	},
	createOnce(context) {
		const api = (node: ESTree.Node) => effectApi(context.sourceCode, node);
		const isPipe = (node: ESTree.Node) => {
			const name = api(node);
			return name === "pipe" || name === "Function.pipe";
		};
		const resolvesToDecoder = (node: ESTree.Node, seen = new Set<ESTree.Node>()): boolean => {
			node = unwrap(node);
			if (seen.has(node)) return false;
			seen.add(node);
			if (node.type === "CallExpression") return decoders.has(api(node.callee) ?? "");
			if (node.type !== "Identifier") return false;
			const value = constantValue(context.sourceCode, node);
			return value !== undefined && resolvesToDecoder(value, seen);
		};
		const handlesFailure = (node: ESTree.Node): boolean => {
			node = unwrap(node);
			const name = api(node.type === "CallExpression" ? node.callee : node);
			if (handled.has(name ?? "")) return true;
			if (node.type !== "CallExpression") return false;
			if (name === "Effect.catchTag") {
				return node.arguments.some(
					(argument) => argument.type === "Literal" && argument.value === "SchemaError",
				);
			}
			if (name === "Effect.catchTags") {
				return node.arguments.some(
					(argument) =>
						argument.type === "ObjectExpression" &&
						argument.properties.some(
							(property) =>
								property.type === "Property" &&
								!property.computed &&
								((property.key.type === "Identifier" && property.key.name === "SchemaError") ||
									(property.key.type === "Literal" && property.key.value === "SchemaError")),
						),
				);
			}
			return false;
		};
		const applyStages = (unsafe: boolean, stages: ReadonlyArray<ESTree.Argument>): boolean => {
			for (const stage of stages) {
				if (stage.type === "SpreadElement") continue;
				if (resolvesToDecoder(stage)) unsafe = true;
				else if (handlesFailure(stage)) unsafe = false;
				else if (api(stage) === "Effect.runSync") unsafe = false;
			}
			return unsafe;
		};
		const unsafeDecode = (node: ESTree.Node, seen = new Set<ESTree.Node>()): boolean => {
			node = unwrap(node);
			if (seen.has(node)) return false;
			seen.add(node);
			if (node.type === "Identifier") {
				const value = constantValue(context.sourceCode, node);
				return value !== undefined && unsafeDecode(value, seen);
			}
			if (node.type !== "CallExpression") return false;
			if (resolvesToDecoder(node.callee)) return true;
			if (handlesFailure(node)) return false;
			if (isPipe(node.callee)) {
				const [first, ...stages] = node.arguments;
				return (
					first !== undefined &&
					first.type !== "SpreadElement" &&
					applyStages(unsafeDecode(first, seen), stages)
				);
			}
			const callee = unwrap(node.callee);
			if (callee.type === "MemberExpression" && memberName(callee) === "pipe") {
				return applyStages(unsafeDecode(callee.object, seen), node.arguments);
			}
			if (callee.type === "CallExpression" && api(callee.callee)?.startsWith("Effect.")) {
				if (handlesFailure(callee)) return false;
				const first = node.arguments[0];
				return first !== undefined && first.type !== "SpreadElement" && unsafeDecode(first, seen);
			}
			if (api(callee)?.startsWith("Effect.")) {
				const first = node.arguments[0];
				return first !== undefined && first.type !== "SpreadElement" && unsafeDecode(first, seen);
			}
			return false;
		};
		const checkPipeline = (initial: ESTree.Node, stages: ReadonlyArray<ESTree.Argument>) => {
			let unsafe = unsafeDecode(initial);
			for (const stage of stages) {
				if (stage.type === "SpreadElement") continue;
				if (api(stage) === "Effect.runSync" && unsafe)
					context.report({ node: stage, messageId: "decode" });
				unsafe = applyStages(unsafe, [stage]);
			}
		};
		return {
			CallExpression(node) {
				const name = api(node.callee);
				const first = node.arguments[0];
				if (
					name === "Effect.runSync" &&
					first !== undefined &&
					first.type !== "SpreadElement" &&
					unsafeDecode(first)
				) {
					context.report({ node, messageId: "decode" });
				} else if (isPipe(node.callee) && first !== undefined && first.type !== "SpreadElement") {
					checkPipeline(first, node.arguments.slice(1));
				} else {
					const callee = unwrap(node.callee);
					if (callee.type === "MemberExpression" && memberName(callee) === "pipe")
						checkPipeline(callee.object, node.arguments);
				}
			},
		};
	},
});
