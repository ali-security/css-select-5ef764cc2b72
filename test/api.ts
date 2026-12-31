import * as CSSselect from "../src";
import { parseDOM, parseDocument } from "htmlparser2";
import { trueFunc, falseFunc } from "boolbase";
import * as DomUtils from "domutils";
import type { Node, Element } from "domhandler";
import { SelectorType, AttributeAction, parse } from "css-what";
import { Adapter } from "../src/types";
import { canReadContext } from "../src/compile";

const [dom] = parseDOM("<div id=foo><p>foo</p></div>") as Element[];
const [xmlDom] = parseDOM("<DiV id=foo><P>foo</P></DiV>", {
    xmlMode: true,
}) as Element[];

const notYet = "not yet supported by css-select";

describe("API", () => {
    describe("removes duplicates", () => {
        it("between identical trees", () => {
            expect(CSSselect.selectAll("div", [dom, dom])).toHaveLength(1);
        });
        it("between a superset and subset", () => {
            expect(
                CSSselect.selectAll("p", [dom, dom.children[0]])
            ).toHaveLength(1);
        });
        it("betweeen a subset and superset", () => {
            expect(
                CSSselect.selectAll("p", [dom.children[0], dom])
            ).toHaveLength(1);
        });
    });

    describe("can be queried with more than a selector", () => {
        it("function in `is`", () => {
            expect(CSSselect.is(dom, (elem) => elem.attribs.id === "foo")).toBe(
                true
            );
        });

        it("parsed selector in `is`", () => {
            expect(
                CSSselect.is(dom, [
                    [
                        {
                            type: SelectorType.Attribute,
                            action: AttributeAction.Equals,
                            ignoreCase: false,
                            name: "id",
                            namespace: null,
                            value: "foo",
                        },
                    ],
                ])
            ).toBe(true);
        });
        // Probably more cases should be added here
    });

    describe("selectAll", () => {
        it("should query array elements directly when they have no parents", () => {
            const divs = [dom];
            expect(CSSselect.selectAll("div", divs)).toStrictEqual(divs);
        });
        it("should query array elements directly when they have parents", () => {
            const ps = CSSselect.selectAll("p", [dom]);
            expect(CSSselect.selectAll("p", ps)).toStrictEqual(ps);
        });
        it("should support pseudos led by a traversal (#111)", () => {
            const [dom] = parseDOM(
                '<div><div class="foo">a</div><div class="bar">b</div></div>'
            ) as Element[];
            const a = CSSselect.selectAll(".foo:has(+.bar)", dom);
            expect(a).toHaveLength(1);
            expect(a[0]).toStrictEqual(dom.children[0] as Element);
        });

        it("should accept document root nodes", () => {
            const doc = parseDocument("<div id=foo><p>foo</p></div>");
            expect(CSSselect.selectAll(":contains(foo)", doc)).toHaveLength(2);
        });
    });

    describe("errors", () => {
        it("should throw with a pseudo-element", () => {
            expect(() => CSSselect.compile("::after")).toThrow("not supported");
        });

        it("should throw with a column combinator", () => {
            expect(() => CSSselect.compile("foo || bar")).toThrow(notYet);
        });

        it("should throw with attribute namespace", () => {
            expect(() => CSSselect.compile("[foo|bar]")).toThrow(notYet);
            expect(() => CSSselect.compile("[|bar]")).not.toThrow();
            expect(() => CSSselect.compile("[*|bar]")).toThrow(notYet);
        });

        it("should throw with tag namespace", () => {
            expect(() => CSSselect.compile("foo|bar")).toThrow(notYet);
            expect(() => CSSselect.compile("|bar")).toThrow(notYet);
            expect(() => CSSselect.compile("*|bar")).toThrow(notYet);
        });

        it("should throw with universal selector", () => {
            expect(() => CSSselect.compile("foo|*")).toThrow(notYet);
            expect(() => CSSselect.compile("|*")).toThrow(notYet);
            expect(() => CSSselect.compile("*|*")).not.toThrow();
        });

        it("should throw if parameter is supplied for pseudo", () => {
            expect(() => CSSselect.compile(":any-link(test)")).toThrow(
                "doesn't have any arguments"
            );

            expect(() => CSSselect.compile(":only-child(test)")).toThrow(
                "doesn't have any arguments"
            );
        });

        it("should throw if no parameter is supplied for pseudo", () => {
            CSSselect.pseudos.foovalue = (elem, { adapter }, subselect) =>
                adapter.getAttributeValue(elem, "foo") === subselect;

            expect(() => CSSselect.compile(":foovalue")).toThrow(
                "requires an argument"
            );

            delete CSSselect.pseudos.foovalue;
        });
    });

    describe("unsatisfiable and universally valid selectors", () => {
        it("in :not", () => {
            let func = CSSselect._compileUnsafe(":not(*)");
            expect(func).toBe(falseFunc);
            func = CSSselect._compileUnsafe(":not(:nth-child(-1n-1))");
            expect(func).toBe(trueFunc);
            func = CSSselect._compileUnsafe(":not(:not(:not(*)))");
            expect(func).toBe(falseFunc);
        });

        it("in :has", () => {
            const matches = CSSselect.selectAll(":has(*)", [dom]);
            expect(matches).toHaveLength(1);
            expect(matches[0]).toBe(dom);
            const func = CSSselect._compileUnsafe(":has(:nth-child(-1n-1))");
            expect(func).toBe(falseFunc);
        });

        it("should skip unsatisfiable", () => {
            const func = CSSselect._compileUnsafe("* :not(*) foo");
            expect(func).toBe(falseFunc);
        });

        it("should promote universally valid", () => {
            const func = CSSselect._compileUnsafe("*, foo");
            expect(func).toBe(trueFunc);
        });
    });

    describe(":matches", () => {
        it("should select multiple elements", () => {
            let matches = CSSselect.selectAll(":matches(p, div)", [dom]);
            expect(matches).toHaveLength(2);
            matches = CSSselect.selectAll(":matches(div, :not(div))", [dom]);
            expect(matches).toHaveLength(2);
            matches = CSSselect.selectAll(
                ":matches(boo, baa, tag, div, foo, bar, baz)",
                [dom]
            );
            expect(matches).toHaveLength(1);
            expect(matches[0]).toBe(dom);
        });

        it("should support traversals", () => {
            let matches = CSSselect.selectAll(":matches(div p)", [dom]);
            expect(matches).toHaveLength(1);
            expect(matches[0].name).toBe("p");

            matches = CSSselect.selectAll(":matches(div > p)", [dom]);
            expect(matches).toHaveLength(1);
            expect(matches[0].name).toBe("p");

            matches = CSSselect.selectAll(":matches(p < div)", [dom]);
            expect(matches).toHaveLength(1);
            expect(matches[0].name).toBe("div");

            matches = CSSselect.selectAll(":matches(> p)", [dom]);
            expect(matches).toHaveLength(1);
            expect(matches[0].name).toBe("p");

            matches = CSSselect.selectAll("div:has(:is(:scope p))", [dom]);
            expect(matches).toHaveLength(1);
            expect(matches[0].name).toBe("div");

            const [multiLevelDom] = parseDOM("<a><b><c><d>") as Element[];
            matches = CSSselect.selectAll(":is(* c)", multiLevelDom);
            expect(matches).toHaveLength(1);
            expect(matches[0].name).toBe("c");
        });

        it("should support alias :is", () => {
            let matches = CSSselect.selectAll(":is(p, div)", [dom]);
            expect(matches).toHaveLength(2);
            matches = CSSselect.selectAll(":is(div, :not(div))", [dom]);
            expect(matches).toHaveLength(2);
            matches = CSSselect.selectAll(
                ":is(boo, baa, tag, div, foo, bar, baz)",
                [dom]
            );
            expect(matches).toHaveLength(1);
            expect(matches[0]).toBe(dom);
        });

        it("should support alias :where", () => {
            let matches = CSSselect.selectAll(":where(p, div)", [dom]);
            expect(matches).toHaveLength(2);
            matches = CSSselect.selectAll(":where(div, :not(div))", [dom]);
            expect(matches).toHaveLength(2);
            matches = CSSselect.selectAll(
                ":where(boo, baa, tag, div, foo, bar, baz)",
                [dom]
            );
            expect(matches).toHaveLength(1);
            expect(matches[0]).toBe(dom);
        });
    });

    describe("parent selector (<)", () => {
        it("should select the right element", () => {
            const matches = CSSselect.selectAll("p < div", [dom]);
            expect(matches).toHaveLength(1);
            expect(matches[0]).toBe(dom);
        });
        it("should not select nodes without children", () => {
            const matches = CSSselect.selectAll("p < div", [dom]);
            expect(matches).toStrictEqual(CSSselect.selectAll("* < *", [dom]));
        });
    });

    describe("selectOne", () => {
        it("should select elements in traversal order", () => {
            expect(CSSselect.selectOne("p", [dom])).toBe(dom.children[0]);
            expect(CSSselect.selectOne(":contains(foo)", [dom])).toBe(dom);
        });
        it("should take shortcuts when applicable", () => {
            let match = CSSselect.selectOne(falseFunc, {
                get length() {
                    throw new Error("Did not take shortcut");
                },
            });
            expect(match).toBeNull();
            match = CSSselect.selectOne("*", []);
            expect(match).toBeNull();
        });
        it("should properly handle root elements", () => {
            expect(CSSselect.selectOne("div:root", [dom])).toBe(dom);
            expect(CSSselect.selectOne("* > div", [dom])).toBeNull();
        });
    });

    describe("options", () => {
        const opts = { xmlMode: true };
        it("should recognize xmlMode in :has and :not", () => {
            expect(CSSselect.is(xmlDom, "DiV:has(P)", opts)).toBe(true);
            expect(CSSselect.is(xmlDom, "DiV:not(div)", opts)).toBe(true);
            expect(
                CSSselect.is(xmlDom.children[0], "DiV:has(P) :not(p)", opts)
            ).toBe(true);
        });

        it("should recognize contexts", () => {
            const div = CSSselect.selectAll("div", [dom]);
            const p = CSSselect.selectAll("p", [dom]);

            expect(CSSselect.selectOne("div", div, { context: div })).toBe(
                div[0]
            );
            expect(CSSselect.selectOne("div", div, { context: p })).toBe(null);
            expect(
                CSSselect.selectAll("p", div, { context: div })
            ).toStrictEqual(p);
        });

        it("should not crash when siblings repeat", () => {
            const dom = parseDOM(`<div></div>`.repeat(51)) as Element[];

            expect(
                CSSselect.selectAll("+div", dom, { context: dom })
            ).toHaveLength(50);
        });

        it("should not revisit siblings for chained general sibling combinators", () => {
            const dom = parseDocument("<div></div>".repeat(100))
                .children as Element[];
            let nameCallCount = 0;
            const adapter: Adapter<Node, Element> = {
                ...DomUtils,
                getName(node) {
                    nameCallCount++;
                    return DomUtils.getName(node);
                },
            };

            expect(
                CSSselect.selectAll("article ~ div ~ div", dom, { adapter })
            ).toHaveLength(0);
            expect(nameCallCount).toBeLessThan(15_000);
        });

        /**
         * Selects without a match and counts how often tag names are read.
         *
         * @param selector Selector to select.
         * @param elements Elements to select from.
         * @returns The number of tag name reads.
         */
        function countNameReads(
            selector: string,
            elements: Node | Node[]
        ): number {
            let nameCallCount = 0;
            const adapter: Adapter<Node, Element> = {
                ...DomUtils,
                getName(node) {
                    nameCallCount++;
                    return DomUtils.getName(node);
                },
            };

            expect(
                CSSselect.selectAll(selector, elements, { adapter })
            ).toHaveLength(0);
            return nameCallCount;
        }

        it("should not revisit siblings after an expensive subselector", () => {
            const dom = parseDocument("<div></div>".repeat(100))
                .children as Element[];

            expect(
                countNameReads(":is(article ~ div) ~ div", dom)
            ).toBeLessThan(15_000);
        });

        it("should not revisit siblings for chained general sibling combinators in `:has()`", () => {
            const dom = parseDocument(
                `<section>${"<div></div>".repeat(100)}</section>`
            );

            expect(
                countNameReads("section:has(article ~ div ~ div)", dom)
            ).toBeLessThan(15_000);
        });

        it("should not revisit siblings for chained general sibling combinators below a nested context", () => {
            const [main] = parseDocument(
                `<main><section>${"<div></div>".repeat(100)}</section></main>`
            ).children as Element[];

            expect(
                countNameReads("article ~ div ~ div", main.children[0])
            ).toBeLessThan(15_000);
        });

        it("should match chained sibling combinators with and without caching", () => {
            const dom = parseDocument(
                "<section><a></a><b></b><p></p><b></b><c></c><p></p><c></c></section>" +
                    "<section><b></b><a></a><c></c><p></p><c></c></section>"
            );

            for (const selector of [
                "a ~ b ~ c",
                "a ~ p ~ c",
                "b ~ p ~ c ~ p",
                ":is(a ~ b) ~ c",
                ":not(a ~ b) ~ c",
                "section:has(a ~ b ~ c) > p ~ c",
                "p:has(~ b ~ c)",
            ]) {
                expect(CSSselect.selectAll(selector, dom)).toStrictEqual(
                    CSSselect.selectAll(selector, dom, { cacheResults: false })
                );
            }
            expect(CSSselect.selectAll("a ~ b ~ c", dom)).toHaveLength(2);
        });

        it("should not reuse sibling results across anchors for aliased `:scope`", () => {
            const dom = parseDocument(
                '<div id="a"></div><b></b><c></c><div id="d"></div><c></c>'
            );

            CSSselect.aliases.anchor = ":scope";
            try {
                expect(
                    CSSselect.selectAll<Node, Element>(
                        "div:has(~ :is(:anchor ~ b ~ c))",
                        dom
                    ).map((element) => element.attribs.id)
                ).toStrictEqual(["a"]);
            } finally {
                delete CSSselect.aliases.anchor;
            }
        });

        it("should support chained sibling combinators on primitive nodes", () => {
            const names = ["a", "b", "c"];
            const nodes = [0, 1, 2];
            const adapter: Adapter<number, number> = {
                isTag: (_node): _node is number => true,
                existsOne: (test, elems) => elems.some(test),
                getName: (node) => names[node],
                getChildren: () => [],
                getParent: () => null,
                getSiblings: () => nodes,
                getAttributeValue: (node, name) =>
                    name === "id" ? names[node] : undefined,
                hasAttrib: () => false,
                getText: () => "",
                removeSubsets: (list) => list,
                findAll: (test, elems) => elems.filter(test),
                findOne: (test, elems) => {
                    const found = elems.filter(test);
                    return found.length > 0 ? found[0] : null;
                },
            };

            expect(
                CSSselect.selectAll("a ~ b ~ c", nodes, { adapter })
            ).toStrictEqual([2]);
        });

        it("should support chained sibling combinators below a primitive root", () => {
            const elements = [{ name: "a" }, { name: "b" }, { name: "c" }];
            type Item = typeof elements[number];
            function isItem(node: Item | "root"): node is Item {
                return typeof node === "object";
            }
            function findAll(
                test: (node: Item) => boolean,
                nodes: (Item | "root")[]
            ): Item[] {
                return nodes.filter(isItem).filter((node) => test(node));
            }
            const adapter: Adapter<Item | "root", Item> = {
                isTag: isItem,
                existsOne: (test, elems) => findAll(test, elems).length > 0,
                getName: (node) => node.name,
                getChildren: (node) => (node === "root" ? elements : []),
                getParent: () => null,
                getSiblings: () => elements,
                getAttributeValue: (node, name) =>
                    name === "id" ? node.name : undefined,
                hasAttrib: () => false,
                getText: () => "",
                removeSubsets: (list) => list,
                findAll,
                findOne: (test, elems) => {
                    const found = findAll(test, elems);
                    return found.length > 0 ? found[0] : null;
                },
            };

            expect(
                CSSselect.selectAll("a ~ b ~ c", "root", { adapter })
            ).toStrictEqual([elements[2]]);
        });

        it("should not reuse sibling results across primitive `:has()` anchors", () => {
            type Item = number | { name: string; parent: number };
            const inner = [
                { name: "p", parent: 2 },
                { name: "b", parent: 2 },
                { name: "c", parent: 2 },
            ];
            const outer: Item[] = [2, { name: "b", parent: 1 }];
            function children(node: Item | "root"): Item[] {
                return node === "root"
                    ? [1]
                    : node === 1
                    ? outer
                    : node === 2
                    ? inner
                    : [];
            }
            function parentOf(node: Item) {
                return typeof node === "number"
                    ? node === 1
                        ? null
                        : 1
                    : node.parent;
            }
            function isTag(node: Item | "root"): node is Item {
                return node !== "root";
            }
            function findAll(
                test: (node: Item) => boolean,
                nodes: (Item | "root")[]
            ): Item[] {
                const result: Item[] = [];
                for (const node of nodes) {
                    if (isTag(node) && test(node)) result.push(node);
                    result.push(...findAll(test, children(node)));
                }
                return result;
            }
            const adapter: Adapter<Item | "root", Item> = {
                isTag,
                existsOne: (test, elems) => findAll(test, elems).length > 0,
                getName: (node) =>
                    typeof node === "number" ? "div" : node.name,
                getChildren: children,
                getParent: parentOf,
                getSiblings: (node) => {
                    if (node === "root") return [node];
                    const parent = parentOf(node);
                    return parent === null ? [node] : children(parent);
                },
                getAttributeValue: (node, name) =>
                    name === "id" && typeof node === "number"
                        ? String(node)
                        : undefined,
                hasAttrib: () => false,
                getText: () => "",
                removeSubsets: (list) => list,
                findAll,
                findOne: (test, elems) => {
                    const found = findAll(test, elems);
                    return found.length > 0 ? found[0] : null;
                },
            };

            expect(
                CSSselect.selectAll("div:has(:scope > p ~ b ~ c)", "root", {
                    adapter,
                })
            ).toStrictEqual([2]);
        });

        it("should match chained siblings when `WeakRef` is not available", () => {
            const globals = global as unknown as Record<string, unknown>;
            const hadWeakRef = "WeakRef" in globals;
            const originalWeakRef = globals.WeakRef;
            globals.WeakRef = undefined;
            try {
                const dom = parseDocument("<div><p></p><b></b><c></c></div>");
                expect(
                    CSSselect.selectAll("div:has(:scope > p ~ b ~ c)", dom)
                ).toHaveLength(1);
            } finally {
                if (hadWeakRef) {
                    globals.WeakRef = originalWeakRef;
                } else {
                    delete globals.WeakRef;
                }
            }
        });

        it("should read the whole context again when a compiled query is reused", () => {
            const [a, b, p, d] = parseDocument(
                "<a></a><b></b><p></p><div></div>"
            ).children as Element[];
            const context: Node[] = [d, d];
            const query = CSSselect.compile(":scope ~ p ~ div", {}, context);

            expect(query(d)).toBe(false);
            context[1] = b;
            expect(query(d)).toBe(true);
            expect(a).toBeDefined();
            expect(p).toBeDefined();
        });

        it("should read a single-element context again when a compiled query is reused", () => {
            const [a, b, p, d] = parseDocument(
                "<a></a><b></b><p></p><div></div>"
            ).children as Element[];
            const context: Node[] = [d];
            const query = CSSselect.compile(":scope ~ p ~ div", {}, context);

            expect(query(d)).toBe(false);
            context[0] = b;
            expect(query(d)).toBe(true);
            context[0] = p;
            expect(query(d)).toBe(false);
            context[0] = a;
            expect(query(d)).toBe(true);
        });

        it("should read the context through an alias again when a compiled query is reused", () => {
            const [, b, , d] = parseDocument(
                "<a></a><b></b><p></p><div></div>"
            ).children as Element[];
            const context: Node[] = [d];

            CSSselect.aliases.anchor = ":scope";
            try {
                const query = CSSselect.compile(
                    ":anchor ~ p ~ div",
                    {},
                    context
                );

                expect(query(d)).toBe(false);
                context[0] = b;
                expect(query(d)).toBe(true);
            } finally {
                delete CSSselect.aliases.anchor;
            }
        });

        it("should skip caching sibling results if asked to", () => {
            const [a, , div] = parseDocument("<a></a><p></p><div></div>")
                .children as Element[];
            const queries = [
                CSSselect.compile("a ~ p ~ div", { cacheResults: false }),
                CSSselect.compile(":is(a ~ p ~ div)", {
                    cacheResults: false,
                }),
            ];

            queries.forEach((query) => expect(query(div)).toBe(true));
            a.name = "b";
            // The changed tag name should be picked up.
            queries.forEach((query) => expect(query(div)).toBe(false));
        });

        it("should cache results by default", () => {
            const [dom] = parseDOM(
                '<div id="foo"><p>bar</p></div>'
            ) as Element[];
            const query = CSSselect.compile("#bar p");

            expect(CSSselect.selectAll(query, [dom])).toHaveLength(0);
            dom.attribs.id = "bar";
            // The query should be cached and the changed attribute should be ignored.
            expect(CSSselect.selectAll(query, [dom])).toHaveLength(0);
        });

        it("should skip cacheing results if asked to", () => {
            const [dom] = parseDOM(
                '<div id="foo"><p>bar</p></div>'
            ) as Element[];
            const query = CSSselect.compile("#bar p", { cacheResults: false });

            expect(CSSselect.selectAll(query, [dom])).toHaveLength(0);
            dom.attribs.id = "bar";
            // The query should not be cached, the changed attribute should be picked up.
            expect(CSSselect.selectAll(query, [dom])).toHaveLength(1);
        });
    });

    describe("optional adapter methods", () => {
        it("should support prevElementSibling", () => {
            const adapter: Adapter<Node, Element> = {
                ...DomUtils,
                prevElementSibling: undefined,
            };

            const dom = parseDOM(
                `${"<p>foo".repeat(10)}<div>bar</div>`
            ) as Element[];

            expect(
                CSSselect.selectAll("p + div", dom, { adapter })
            ).toStrictEqual(CSSselect.selectAll("p + div", dom));
        });

        it("should support isHovered", () => {
            const dom = parseDOM(`${"<p>foo".repeat(10)}`) as Element[];

            const adapter: Adapter<Node, Element> = {
                ...DomUtils,
                isHovered: (el) => el === dom[dom.length - 1],
            };

            const selection = CSSselect.selectAll("p:hover", dom, { adapter });
            expect(selection).toHaveLength(1);
            expect(selection[0]).toBe(dom[dom.length - 1]);
        });
    });
});

/**
 * Checks whether any token of a selector can read the context.
 *
 * @param selector Selector to check.
 * @returns Whether the selector can read the context.
 */
function canSelectorReadContext(selector: string): boolean {
    return parse(selector).some((tokens) => tokens.some(canReadContext));
}

describe("canReadContext", () => {
    it("should find `:scope`, also when nested or behind an alias", () => {
        expect(canSelectorReadContext(":scope")).toBe(true);
        expect(canSelectorReadContext("div:is(p, :not(:scope))")).toBe(true);

        CSSselect.aliases.me = ":scope";
        try {
            expect(canSelectorReadContext(":me")).toBe(true);
            expect(canSelectorReadContext("p:has(> :is(b, :me))")).toBe(true);
        } finally {
            delete CSSselect.aliases.me;
        }
    });

    it("should not flag `:nth-child()` that cannot read the context", () => {
        expect(canSelectorReadContext(":nth-child(2n)")).toBe(false);
        expect(canSelectorReadContext(":nth-child(1 of p)")).toBe(false);
        expect(canSelectorReadContext(":nth-of-type(1)")).toBe(false);
    });

    it("should not flag built-in aliases", () => {
        expect(
            canSelectorReadContext(":selected, :disabled, :link ~ :checked")
        ).toBe(false);
    });
});
