import type { ESTree, SourceCode } from "@oxlint/plugins";

import { resolveVariable } from "../../shared/scope.ts";

type Imported = Readonly<{ source: string; path: ReadonlyArray<string> }>;

export const unwrap = (node: ESTree.Node): ESTree.Node => {
	while (
		node.type === "ParenthesizedExpression" ||
		node.type === "TSAsExpression" ||
		node.type === "TSSatisfiesExpression" ||
		node.type === "TSNonNullExpression" ||
		node.type === "TSInstantiationExpression"
	) {
		node = node.expression;
	}
	return node;
};

export const memberName = (node: ESTree.MemberExpression): string | undefined => {
	if (!node.computed && node.property.type === "Identifier") return node.property.name;
	if (
		node.computed &&
		node.property.type === "Literal" &&
		typeof node.property.value === "string"
	) {
		return node.property.value;
	}
	return undefined;
};

export const constantValue = (
	sourceCode: SourceCode,
	node: Extract<ESTree.Node, { type: "Identifier" }>,
): ESTree.Expression | undefined => {
	const variable = resolveVariable(sourceCode, node);
	if (variable === null || variable.defs.length !== 1) return undefined;
	const definition = variable.defs[0];
	if (
		definition?.node.type !== "VariableDeclarator" ||
		definition.node.id.type !== "Identifier" ||
		definition.node.parent.type !== "VariableDeclaration" ||
		definition.node.parent.kind !== "const" ||
		variable.references.some((reference) => reference.isWrite() && !reference.init)
	)
		return undefined;
	return definition.node.init ?? undefined;
};

export const importedReference = (
	sourceCode: SourceCode,
	node: ESTree.Node,
	seen = new Set<ESTree.Node>(),
): Imported | undefined => {
	node = unwrap(node);
	if (seen.has(node)) return undefined;
	seen.add(node);

	if (node.type === "MemberExpression") {
		const owner = importedReference(sourceCode, node.object, seen);
		const name = memberName(node);
		return owner !== undefined && name !== undefined
			? { source: owner.source, path: [...owner.path, name] }
			: undefined;
	}
	if (node.type !== "Identifier") return undefined;

	const variable = resolveVariable(sourceCode, node);
	if (variable === null || variable.defs.length !== 1) return undefined;
	const definition = variable.defs[0];
	if (definition === undefined) return undefined;
	const specifier = definition.node;
	if (
		(specifier.type === "ImportSpecifier" ||
			specifier.type === "ImportNamespaceSpecifier" ||
			specifier.type === "ImportDefaultSpecifier") &&
		specifier.parent.type === "ImportDeclaration" &&
		specifier.parent.importKind !== "type" &&
		!(specifier.type === "ImportSpecifier" && specifier.importKind === "type")
	) {
		const path =
			specifier.type === "ImportSpecifier"
				? [
						specifier.imported.type === "Literal"
							? specifier.imported.value
							: specifier.imported.name,
					]
				: [];
		return { source: specifier.parent.source.value, path };
	}

	const value = constantValue(sourceCode, node);
	return value === undefined ? undefined : importedReference(sourceCode, value, seen);
};

export const effectApi = (sourceCode: SourceCode, node: ESTree.Node): string | undefined => {
	const imported = importedReference(sourceCode, node);
	if (imported === undefined) return undefined;
	const { source, path } = imported;
	if (source === "effect") return path.join(".");
	if (source.startsWith("effect/") && !source.slice(7).includes("/")) {
		return [source.slice(7), ...path].join(".");
	}
	return undefined;
};
