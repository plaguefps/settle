import { defineRule, type ESTree, type SourceCode } from "@oxlint/plugins";

import { constantValue, memberName, unwrap } from "../shared/imports.ts";

/** Whether an expression produces class text that no class helper wraps. */
const isPlainClassText = (
	sourceCode: SourceCode,
	node: ESTree.Node,
	seen: ReadonlySet<ESTree.Node>,
): boolean => {
	const expression = unwrap(node);
	if (seen.has(expression)) return false;
	const next = new Set(seen).add(expression);
	switch (expression.type) {
		case "Literal":
			return typeof expression.value === "string";
		case "TemplateLiteral":
			return true;
		case "BinaryExpression":
			return expression.operator === "+";
		case "ConditionalExpression":
			return (
				isPlainClassText(sourceCode, expression.consequent, next) ||
				isPlainClassText(sourceCode, expression.alternate, next)
			);
		case "LogicalExpression":
			return (
				isPlainClassText(sourceCode, expression.left, next) ||
				isPlainClassText(sourceCode, expression.right, next)
			);
		case "Identifier": {
			const value = constantValue(sourceCode, expression);
			return value !== undefined && isPlainClassText(sourceCode, value, next);
		}
		default:
			return false;
	}
};

/** Require class text to pass through `cn` or a `cva` variant, where @shadcn/lint reads it. */
export const requireCnClassRule = defineRule({
	meta: {
		type: "problem",
		docs: {
			description:
				"Pass classes to `.class()` and `className` through `cn(...)` or a `cva` variant, so @shadcn/lint can check them.",
		},
		messages: {
			plain:
				'Wrap these classes in `cn(...)` or a `cva` variant. @shadcn/lint reads only class helper calls, so plain class text skips its token and spelling checks. Example: `.class(cn("p-4 text-sm"))`.',
		},
	},
	createOnce(context) {
		return {
			CallExpression(node) {
				const callee = unwrap(node.callee);
				if (callee.type !== "MemberExpression" || memberName(callee) !== "class") return;
				const [argument] = node.arguments;
				if (argument === undefined || argument.type === "SpreadElement") return;
				if (isPlainClassText(context.sourceCode, argument, new Set())) {
					context.report({ node: argument, messageId: "plain" });
				}
			},
			AssignmentExpression(node) {
				if (
					node.left.type !== "MemberExpression" ||
					memberName(node.left) !== "className" ||
					!isPlainClassText(context.sourceCode, node.right, new Set())
				) {
					return;
				}
				context.report({ node: node.right, messageId: "plain" });
			},
		};
	},
});
