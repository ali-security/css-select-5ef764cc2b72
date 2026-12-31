import { attributeRules } from "./attributes";
import { compilePseudoSelector } from "./pseudo-selectors";
import type {
    CompiledQuery,
    InternalOptions,
    InternalSelector,
    CompileToken,
} from "./types";
import { SelectorType } from "css-what";

/*
 * All available rules
 */

/**
 * @param hasExpensiveSubselector Whether the selector so far contains an expensive subselector.
 * @param hasTraversal Whether the selector so far contains a traversal.
 * @param isContextDependent Whether the selector may read the query context.
 */
export function compileGeneralSelector<Node, ElementNode extends Node>(
    next: CompiledQuery<ElementNode>,
    selector: InternalSelector,
    options: InternalOptions<Node, ElementNode>,
    context: Node[] | undefined,
    compileToken: CompileToken<Node, ElementNode>,
    hasExpensiveSubselector = false,
    hasTraversal = false,
    isContextDependent = false
): CompiledQuery<ElementNode> {
    const { adapter, equals } = options;

    switch (selector.type) {
        case SelectorType.PseudoElement: {
            throw new Error("Pseudo-elements are not supported by css-select");
        }
        case SelectorType.ColumnCombinator: {
            throw new Error(
                "Column combinators are not yet supported by css-select"
            );
        }
        case SelectorType.Attribute: {
            if (selector.namespace != null) {
                throw new Error(
                    "Namespaced attributes are not yet supported by css-select"
                );
            }

            if (!options.xmlMode || options.lowerCaseAttributeNames) {
                selector.name = selector.name.toLowerCase();
            }
            return attributeRules[selector.action](next, selector, options);
        }
        case SelectorType.Pseudo: {
            return compilePseudoSelector(
                next,
                selector,
                options,
                context,
                compileToken
            );
        }
        // Tags
        case SelectorType.Tag: {
            if (selector.namespace != null) {
                throw new Error(
                    "Namespaced tag names are not yet supported by css-select"
                );
            }

            let { name } = selector;

            if (!options.xmlMode || options.lowerCaseTags) {
                name = name.toLowerCase();
            }

            return function tag(elem: ElementNode): boolean {
                return adapter.getName(elem) === name && next(elem);
            };
        }

        // Traversal
        case SelectorType.Descendant: {
            if (
                options.cacheResults === false ||
                typeof WeakSet === "undefined"
            ) {
                return function descendant(elem: ElementNode): boolean {
                    let current: ElementNode | null = elem;

                    while ((current = adapter.getParent(current))) {
                        if (adapter.isTag(current) && next(current)) {
                            return true;
                        }
                    }

                    return false;
                };
            }

            // @ts-expect-error `ElementNode` is not extending object
            const isFalseCache = new WeakSet<ElementNode>();
            return function cachedDescendant(elem: ElementNode): boolean {
                let current: ElementNode | null = elem;

                while ((current = adapter.getParent(current))) {
                    if (!isFalseCache.has(current)) {
                        if (adapter.isTag(current) && next(current)) {
                            return true;
                        }
                        isFalseCache.add(current);
                    }
                }

                return false;
            };
        }
        case "_flexibleDescendant": {
            // Include element itself, only used while querying an array
            return function flexibleDescendant(elem: ElementNode): boolean {
                let current: ElementNode | null = elem;

                do {
                    if (adapter.isTag(current) && next(current)) return true;
                } while ((current = adapter.getParent(current)));

                return false;
            };
        }
        case SelectorType.Parent: {
            return function parent(elem: ElementNode): boolean {
                return adapter
                    .getChildren(elem)
                    .some((elem) => adapter.isTag(elem) && next(elem));
            };
        }
        case SelectorType.Child: {
            return function child(elem: ElementNode): boolean {
                const parent = adapter.getParent(elem);
                return parent != null && adapter.isTag(parent) && next(parent);
            };
        }
        case SelectorType.Sibling: {
            /*
             * Chained sibling combinators (eg. `a ~ b ~ c`) would test the
             * same siblings again for every element. Once the selector
             * contains a traversal or an expensive subselector, cache the
             * result of `next` for every sibling.
             *
             * Cached results are only valid while the query context stays the
             * same. When the selector may read the context (through `:scope`,
             * also the one `:has()` adds, or an alias), start over whenever
             * the context changes, and skip the cache for larger contexts.
             */
            if (
                !(hasExpensiveSubselector || hasTraversal) ||
                (isContextDependent && (!context || context.length > 1)) ||
                options.cacheResults === false ||
                typeof WeakMap === "undefined"
            ) {
                return function sibling(elem: ElementNode): boolean {
                    const siblings = adapter.getSiblings(elem);

                    for (let i = 0; i < siblings.length; i++) {
                        const currentSibling = siblings[i];
                        if (equals(elem, currentSibling)) break;
                        if (
                            adapter.isTag(currentSibling) &&
                            next(currentSibling)
                        ) {
                            return true;
                        }
                    }

                    return false;
                };
            }

            let contextSnapshot =
                isContextDependent && context ? context.slice() : null;
            let siblingMatchCache = new WeakMap<object, boolean>();

            return function cachedSibling(elem: ElementNode): boolean {
                if (contextSnapshot && context) {
                    let hasContextChanged =
                        contextSnapshot.length !== context.length;

                    for (
                        let i = 0;
                        !hasContextChanged && i < context.length;
                        i++
                    ) {
                        hasContextChanged = contextSnapshot[i] !== context[i];
                    }

                    if (hasContextChanged) {
                        contextSnapshot = context.slice();
                        siblingMatchCache = new WeakMap<object, boolean>();
                    }
                }

                const siblings = adapter.getSiblings(elem);

                for (let i = 0; i < siblings.length; i++) {
                    const currentSibling = siblings[i];
                    if (equals(elem, currentSibling)) break;
                    if (!adapter.isTag(currentSibling)) continue;

                    const node: unknown = currentSibling;
                    if (typeof node !== "object" || node === null) {
                        // Adapters may use primitives as nodes, which can't be cached.
                        if (next(currentSibling)) return true;
                        continue;
                    }

                    let matches = siblingMatchCache.get(node);
                    if (matches === undefined) {
                        matches = next(currentSibling);
                        siblingMatchCache.set(node, matches);
                    }
                    if (matches) return true;
                }

                return false;
            };
        }
        case SelectorType.Adjacent: {
            if (adapter.prevElementSibling) {
                return function adjacent(elem: ElementNode): boolean {
                    const previous = adapter.prevElementSibling!(elem);
                    return previous != null && next(previous);
                };
            }

            return function adjacent(elem: ElementNode): boolean {
                const siblings = adapter.getSiblings(elem);
                let lastElement;

                for (let i = 0; i < siblings.length; i++) {
                    const currentSibling = siblings[i];
                    if (equals(elem, currentSibling)) break;
                    if (adapter.isTag(currentSibling)) {
                        lastElement = currentSibling;
                    }
                }

                return !!lastElement && next(lastElement);
            };
        }
        case SelectorType.Universal: {
            if (selector.namespace != null && selector.namespace !== "*") {
                throw new Error(
                    "Namespaced universal selectors are not yet supported by css-select"
                );
            }

            return next;
        }
    }
}
