import { InternalSelector } from "./types";
import { parse, Selector, SelectorType } from "css-what";
import { trueFunc, falseFunc } from "boolbase";
import sortRules from "./sort";
import { isTraversal } from "./procedure";
import { compileGeneralSelector } from "./general";
import {
    ensureIsTag,
    PLACEHOLDER_ELEMENT,
} from "./pseudo-selectors/subselects";
import { aliases } from "./pseudo-selectors/aliases";
import type { CompiledQuery, InternalOptions } from "./types";

/**
 * Compiles a selector to an executable function.
 *
 * @param selector Selector to compile.
 * @param options Compilation options.
 * @param context Optional context for the selector.
 */
export function compile<Node, ElementNode extends Node>(
    selector: string | Selector[][],
    options: InternalOptions<Node, ElementNode>,
    context?: Node[] | Node
): CompiledQuery<Node> {
    const next = compileUnsafe(selector, options, context);
    return ensureIsTag(next, options.adapter);
}

export function compileUnsafe<Node, ElementNode extends Node>(
    selector: string | Selector[][],
    options: InternalOptions<Node, ElementNode>,
    context?: Node[] | Node
): CompiledQuery<ElementNode> {
    const token = typeof selector === "string" ? parse(selector) : selector;
    return compileToken<Node, ElementNode>(token, options, context);
}

function includesScopePseudo(t: InternalSelector): boolean {
    return (
        t.type === "pseudo" &&
        (t.name === "scope" ||
            (Array.isArray(t.data) &&
                t.data.some((data) => data.some(includesScopePseudo))))
    );
}

/**
 * Check whether a token may read the query context: `:scope`, also when it
 * is nested or hidden behind an alias.
 *
 * @param t Selector token under inspection.
 */
export function canReadContext(t: InternalSelector): boolean {
    if (t.type !== "pseudo") return false;
    if (t.name === "scope") return true;

    if (Array.isArray(t.data)) {
        return t.data.some((data) => data.some(canReadContext));
    }

    if (Object.prototype.hasOwnProperty.call(aliases, t.name)) {
        try {
            return parse(aliases[t.name]).some((data) =>
                data.some(canReadContext)
            );
        } catch {
            // Stay on the safe side; compiling the alias will fail anyway.
            return true;
        }
    }

    return false;
}

/**
 * Check whether a token is expensive to test: `:has`, `:contains` and
 * `:icontains`, or a subselect containing a traversal or another expensive
 * token.
 *
 * @param t Selector token under inspection.
 */
function isExpensive(t: InternalSelector): boolean {
    if (t.type !== "pseudo" || t.data == null) return false;

    if (t.name === "has" || t.name === "contains" || t.name === "icontains") {
        return true;
    }

    return (
        Array.isArray(t.data) &&
        t.data.some((data) =>
            data.some((token) => isTraversal(token) || isExpensive(token))
        )
    );
}

const DESCENDANT_TOKEN: Selector = { type: SelectorType.Descendant };
const FLEXIBLE_DESCENDANT_TOKEN: InternalSelector = {
    type: "_flexibleDescendant",
};
const SCOPE_TOKEN: Selector = {
    type: SelectorType.Pseudo,
    name: "scope",
    data: null,
};

/*
 * CSS 4 Spec (Draft): 3.3.1. Absolutizing a Scope-relative Selector
 * http://www.w3.org/TR/selectors4/#absolutizing
 */
function absolutize<Node, ElementNode extends Node>(
    token: InternalSelector[][],
    { adapter }: InternalOptions<Node, ElementNode>,
    context?: Node[]
) {
    // TODO Use better check if the context is a document
    const hasContext = !!context?.every((e) => {
        const parent = adapter.isTag(e) && adapter.getParent(e);
        return e === PLACEHOLDER_ELEMENT || (parent && adapter.isTag(parent));
    });

    for (const t of token) {
        if (t.length > 0 && isTraversal(t[0]) && t[0].type !== "descendant") {
            // Don't continue in else branch
        } else if (hasContext && !t.some(includesScopePseudo)) {
            t.unshift(DESCENDANT_TOKEN);
        } else {
            continue;
        }

        t.unshift(SCOPE_TOKEN);
    }
}

export function compileToken<Node, ElementNode extends Node>(
    token: InternalSelector[][],
    options: InternalOptions<Node, ElementNode>,
    context?: Node[] | Node
): CompiledQuery<ElementNode> {
    token = token.filter((t) => t.length > 0);

    token.forEach(sortRules);

    context = options.context ?? context;
    const isArrayContext = Array.isArray(context);

    const finalContext =
        context && (Array.isArray(context) ? context : [context]);

    absolutize(token, options, finalContext);

    let shouldTestNextSiblings = false;

    const query = token
        .map((rules) => {
            if (rules.length >= 2) {
                const [first, second] = rules;

                if (first.type !== "pseudo" || first.name !== "scope") {
                    // Ignore
                } else if (isArrayContext && second.type === "descendant") {
                    rules[1] = FLEXIBLE_DESCENDANT_TOKEN;
                } else if (
                    second.type === "adjacent" ||
                    second.type === "sibling"
                ) {
                    shouldTestNextSiblings = true;
                }
            }

            return compileRules<Node, ElementNode>(
                rules,
                options,
                finalContext
            );
        })
        .reduce(reduceRules, falseFunc);

    query.shouldTestNextSiblings = shouldTestNextSiblings;

    return query;
}

function compileRules<Node, ElementNode extends Node>(
    rules: InternalSelector[],
    options: InternalOptions<Node, ElementNode>,
    context?: Node[]
): CompiledQuery<ElementNode> {
    let hasExpensiveSubselector = false;
    let hasTraversal = false;
    const isContextDependent = !!context && rules.some(canReadContext);

    return rules.reduce<CompiledQuery<ElementNode>>((previous, rule) => {
        if (previous === falseFunc) return falseFunc;

        const next = compileGeneralSelector(
            previous,
            rule,
            options,
            context,
            compileToken,
            hasExpensiveSubselector,
            hasTraversal,
            isContextDependent
        );

        hasExpensiveSubselector ||= isExpensive(rule);
        hasTraversal ||= isTraversal(rule);

        return next;
    }, options.rootFunc ?? trueFunc);
}

function reduceRules<Node, ElementNode extends Node>(
    a: CompiledQuery<ElementNode>,
    b: CompiledQuery<ElementNode>
): CompiledQuery<ElementNode> {
    if (b === falseFunc || a === trueFunc) {
        return a;
    }
    if (a === falseFunc || b === trueFunc) {
        return b;
    }

    return function combine(elem) {
        return a(elem) || b(elem);
    };
}
