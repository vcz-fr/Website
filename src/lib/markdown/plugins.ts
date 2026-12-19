// Plugins that make remark/rehype output match what Jekyll's kramdown (GFM input + Rouge) produced.
import type { Element, ElementContent, Root as HastRoot } from "hast";
import { toString } from "hast-util-to-string";
import type { Link, Root as MdastRoot, Text } from "mdast";
import { SKIP, visit } from "unist-util-visit";
import { highlight } from "./rouge";

/** kramdown inline attribute lists after links: `[text](url){:rel="nofollow"}` */
export function remarkKramdownIal() {
    return (tree: MdastRoot) => {
        visit(tree, "link", (node: Link, index, parent) => {
            const next = parent?.children[index! + 1];
            if (next?.type !== "text") return;
            const m = /^\{:([^}]*)\}/.exec((next as Text).value);
            if (!m) return;
            const props: Record<string, string | string[]> = {};
            for (const [, key, quoted, bare] of m[1].matchAll(/([\w-]+)=(?:"([^"]*)"|'([^']*)')/g)) {
                props[key] = quoted ?? bare;
            }
            for (const [, cls] of m[1].matchAll(/(?:^|\s)\.([\w-]+)/g)) {
                props.className = [...((props.className as string[]) ?? []), cls];
            }
            node.data = { ...node.data, hProperties: { ...node.data?.hProperties, ...props } };
            (next as Text).value = (next as Text).value.slice(m[0].length);
            if (!(next as Text).value) parent!.children.splice(index! + 1, 1);
        });
    };
}

/** kramdown's auto_ids algorithm: per-document, `section` fallback, `-N` suffix on duplicates. */
function kramdownId(text: string, used: Map<string, number>): string {
    let id = text
        .replace(/^[^a-zA-Z]+/, "")
        .replace(/[^a-zA-Z0-9 -]/g, "")
        .replace(/ /g, "-")
        .toLowerCase();
    if (!id) id = "section";
    if (used.has(id)) {
        const n = used.get(id)! + 1;
        used.set(id, n);
        return `${id}-${n}`;
    }
    used.set(id, 0);
    return id;
}

const el = (tagName: string, properties: Element["properties"], children: ElementContent[] = []): Element => ({
    type: "element",
    tagName,
    properties,
    children,
});

/** `user-content-fnref-1-2` -> `fnref:1:1` (kramdown numbers repeated references from 1) */
function footnoteRefId(id: string): string {
    const m = /^user-content-fnref-(.+?)(?:-(\d+))?$/.exec(id)!;
    return m[2] ? `fnref:${m[1]}:${Number(m[2]) - 1}` : `fnref:${m[1]}`;
}

/** Rewrites GFM footnotes, code and headings into kramdown + Rouge markup. */
export function rehypeKramdown() {
    return (tree: HastRoot) => {
        // kramdown separates top-level blocks with a blank line; it matters wherever rendered HTML gets
        // stripped and re-parsed as Markdown (the blog index excerpt)
        for (const child of tree.children) {
            if (child.type === "text" && child.value === "\n") child.value = "\n\n";
        }
        const used = new Map<string, number>();
        visit(tree, (node, index, parent) => {
            if (node.type === "raw") {
                // `<div markdown="1">` is kramdown-only syntax: CommonMark already parses the inner Markdown
                node.value = node.value.replace(/\s+markdown=(["'])1\1/g, "");
                return;
            }
            if (node.type !== "element" || !parent || index === undefined) return;
            const props = node.properties;

            // Footnote reference
            if (node.tagName === "a" && props.dataFootnoteRef !== undefined) {
                const label = String(props.href).replace("#user-content-fn-", "");
                (parent as Element).properties.id = footnoteRefId(String(props.id));
                node.properties = { href: `#fn:${label}`, className: ["footnote"], rel: ["footnote"], role: "doc-noteref" };
                return SKIP;
            }

            // Footnote section
            if (node.tagName === "section" && props.dataFootnotes !== undefined) {
                const ol = node.children.find((c): c is Element => c.type === "element" && c.tagName === "ol")!;
                visit(ol, "element", (child: Element, i, p) => {
                    if (child.tagName === "li" && String(child.properties.id).startsWith("user-content-fn-")) {
                        child.properties = { id: `fn:${String(child.properties.id).slice("user-content-fn-".length)}` };
                    }
                    if (child.tagName === "a" && child.properties.dataFootnoteBackref !== undefined) {
                        const id = footnoteRefId(String(child.properties.href).slice(1));
                        const n = id.split(":").length > 2 ? Number(id.split(":")[2]) + 1 : 1;
                        // kramdown separates backlinks with non-breaking spaces
                        const before = p!.children[i! - 1];
                        if (before?.type === "text") before.value = before.value.replace(/ $/, " ");
                        p!.children[i!] = el(
                            "a",
                            { href: `#${id}`, className: ["reversefootnote"], role: "doc-backlink" },
                            [{ type: "text", value: "↩" }, ...(n > 1 ? [el("sup", {}, [{ type: "text", value: String(n) }])] : [])],
                        );
                        return SKIP;
                    }
                });
                // kramdown's indentation: it only matters to Jekyll's word count (reading time)
                const items = ol.children.filter((c): c is Element => c.type === "element");
                for (const li of items) {
                    const blocks = li.children.filter((c) => c.type === "element");
                    li.children = blocks.flatMap((b) => [{ type: "text", value: "\n      " } as const, b]).concat({ type: "text", value: "\n    " });
                }
                ol.children = items.flatMap((li) => [{ type: "text", value: "\n    " } as const, li]).concat({ type: "text", value: "\n  " });
                parent.children[index] = el("div", { className: ["footnotes"], role: "doc-endnotes" }, [
                    { type: "text", value: "\n  " },
                    ol,
                    { type: "text", value: "\n" },
                ]);
                return index; // visit the replacement (inline code in footnotes)
            }

            if (/^h[1-6]$/.test(node.tagName) && props.id === undefined) {
                props.id = kramdownId(toString(node), used);
                return;
            }

            // Fenced code: Rouge markup
            if (node.tagName === "pre") {
                const code = node.children.find((c): c is Element => c.type === "element" && c.tagName === "code");
                if (!code) return;
                const lang =
                    (code.properties.className as string[] | undefined)
                        ?.find((c) => c.startsWith("language-"))
                        ?.slice("language-".length) ?? "plaintext";
                const tokens = highlight(toString(code), lang).map(([cls, value]): ElementContent =>
                    cls ? el("span", { className: [cls] }, [{ type: "text", value }]) : { type: "text", value },
                );
                parent.children[index] = el("div", { className: [`language-${lang}`, "highlighter-rouge"] }, [
                    el("div", { className: ["highlight"] }, [el("pre", { className: ["highlight"] }, [el("code", {}, tokens)])]),
                ]);
                return SKIP;
            }

            // Inline code
            if (node.tagName === "code") {
                props.className = ["language-plaintext", "highlighter-rouge"];
            }
        });
    };
}
