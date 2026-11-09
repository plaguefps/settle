import type { ESTree } from "@oxlint/plugins";
import { defineRule } from "@oxlint/plugins";

import { resolveVariable } from "../../shared/scope.ts";
import { effectApi, importedReference, memberName, unwrap } from "../shared/imports.ts";

const nullishSchemas = new Set([
	"Schema.optional",
	"Schema.optionalKey",
	"Schema.NullOr",
	"Schema.UndefinedOr",
	"Schema.NullishOr",
]);
const optionConversions = new Set(["Option.getOrUndefined", "Option.getOrNull"]);

const externalGlobals = new Set([
	"document",
	"window",
	"globalThis",
	"localStorage",
	"sessionStorage",
	"navigator",
	"fetch",
	"setTimeout",
	"setInterval",
	"clearTimeout",
	"clearInterval",
	"console",
]);

export const noNullishAbsenceRule = defineRule({
	meta: {
		type: "problem",
		docs: {
			description:
				"Keep absence in Option instead of nullish values, optional types, or internal Option.getOrUndefined conversions.",
		},
		messages: {
			absence:
				"Represent absence with Option.Option and Option.none(). Wrap nullish external results with Option.fromNullishOr; use Option operations instead of null/undefined sentinels.",
			optional:
				"Represent an optional domain value with Option.Option instead of an optional property, parameter, or tuple slot. Adapt an external API's required shape at its boundary.",
			conversion:
				"Keep this value as Option. Use Option.getOrUndefined only directly at an external API boundary that specifically requires undefined.",
		},
	},
	createOnce(context) {
		const isExternalCall = (callee: ESTree.Node): boolean => {
			callee = unwrap(callee);
			const imported = importedReference(context.sourceCode, callee);
			if (imported !== undefined) {
				return (
					imported.source !== "effect" &&
					!imported.source.startsWith("effect/") &&
					!imported.source.startsWith(".") &&
					!imported.source.startsWith("/") &&
					!imported.source.startsWith("@settle/")
				);
			}
			while (callee.type === "MemberExpression") callee = unwrap(callee.object);
			return (
				callee.type === "Identifier" &&
				externalGlobals.has(callee.name) &&
				(resolveVariable(context.sourceCode, callee)?.defs.length ?? 0) === 0
			);
		};
		const atExternalBoundary = (node: ESTree.Node): boolean => {
			let current = node;
			for (;;) {
				const parent = current.parent;
				if (parent === null) return false;
				if (parent.type === "CallExpression") {
					return (
						parent.arguments.some((argument) => argument === current) &&
						isExternalCall(parent.callee)
					);
				}
				if (parent.type === "Property" && parent.value === current) {
					current = parent;
				} else if (
					parent.type === "ObjectExpression" ||
					parent.type === "ArrayExpression" ||
					parent.type === "ParenthesizedExpression" ||
					parent.type === "TSAsExpression" ||
					parent.type === "TSSatisfiesExpression"
				) {
					current = parent;
				} else return false;
			}
		};
		const reportAbsence = (node: ESTree.Node) => context.report({ node, messageId: "absence" });
		return {
			Literal(node) {
				if (node.value === null) reportAbsence(node);
			},
			Identifier(node) {
				if (node.optional) context.report({ node, messageId: "optional" });
				if (node.name !== "undefined") return;
				const parent = node.parent;
				if (
					(parent.type === "MemberExpression" && !parent.computed && parent.property === node) ||
					(parent.type === "Property" &&
						!parent.computed &&
						parent.key === node &&
						!parent.shorthand) ||
					parent.type === "ImportSpecifier" ||
					parent.type === "ExportSpecifier" ||
					parent.type === "TSPropertySignature"
				)
					return;
				const variable = resolveVariable(context.sourceCode, node);
				if (variable === null || variable.defs.length === 0) reportAbsence(node);
			},
			UnaryExpression(node) {
				if (
					node.operator === "void" &&
					node.argument.type === "Literal" &&
					node.argument.value === 0
				)
					reportAbsence(node);
			},
			TSNullKeyword: reportAbsence,
			TSUndefinedKeyword: reportAbsence,
			TSOptionalType(node) {
				context.report({ node, messageId: "optional" });
			},
			TSPropertySignature(node) {
				if (node.optional) context.report({ node, messageId: "optional" });
			},
			TSNamedTupleMember(node) {
				if (node.optional) context.report({ node, messageId: "optional" });
			},
			PropertyDefinition(node) {
				if (node.optional) context.report({ node, messageId: "optional" });
			},
			CallExpression(node) {
				const callee = unwrap(node.callee);
				const name = effectApi(context.sourceCode, callee);
				const isPipe =
					name === "pipe" ||
					name === "Function.pipe" ||
					(callee.type === "MemberExpression" && memberName(callee) === "pipe");
				if (nullishSchemas.has(name ?? "")) context.report({ node, messageId: "optional" });
				if (isPipe) {
					for (const [index, stage] of node.arguments.entries()) {
						if (
							stage.type !== "SpreadElement" &&
							optionConversions.has(effectApi(context.sourceCode, stage) ?? "") &&
							(index !== node.arguments.length - 1 || !atExternalBoundary(node))
						) {
							context.report({ node: stage, messageId: "conversion" });
						}
					}
				}
				if (
					optionConversions.has(effectApi(context.sourceCode, node.callee) ?? "") &&
					!atExternalBoundary(node)
				) {
					context.report({ node, messageId: "conversion" });
				}
			},
		};
	},
});
