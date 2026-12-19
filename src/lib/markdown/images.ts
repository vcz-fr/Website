import type { Element, Root as HastRoot } from "hast";
import { join } from "node:path";
import sharp from "sharp";
import { visit } from "unist-util-visit";

// The same image can appear on several pages (a post and the blog index): read each file once
const sizes = new Map<string, Promise<{ width?: number; height?: number } | null>>();
const sizeOf = (src: string) => {
    if (!sizes.has(src)) {
        sizes.set(src, sharp(join("public", decodeURI(src))).metadata().catch(() => null));
    }
    return sizes.get(src)!;
};

/**
 * Gives images their intrinsic size, so the browser reserves their space before they load instead of shifting the
 * text, and loads all but the first one lazily: the first is usually near the top of the page.
 */
export function rehypeImages() {
    return async (tree: HastRoot) => {
        const images: Element[] = [];
        visit(tree, "element", (node: Element) => {
            if (node.tagName === "img") images.push(node);
        });
        await Promise.all(
            images.map(async (img, i) => {
                if (i > 0) img.properties.loading = "lazy";
                const src = String(img.properties.src ?? "");
                if (!src.startsWith("/") || img.properties.width !== undefined) return;
                const size = await sizeOf(src);
                if (size?.width && size.height) {
                    img.properties.width = size.width;
                    img.properties.height = size.height;
                }
            }),
        );
    };
}
