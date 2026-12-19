// Ports of the Jekyll/Liquid filters the templates relied on, kept byte-compatible.

/** Ruby's String#split with no argument: runs of ASCII whitespace, leading whitespace ignored. */
const rubySplit = (s: string) => s.split(/[ \t\n\v\f\r]+/).filter(Boolean);

/** `strip_html` */
export const stripHtml = (s: string) =>
    s.replace(/<script.*?<\/script>|<!--[\s\S]*?-->|<style.*?<\/style>/gs, "").replace(/<[\s\S]*?>/g, "");

/** `truncatewords` (Liquid 4: truncates, with "...", as soon as there are `words` words or more) */
export function truncateWords(s: string, words: number): string {
    const list = rubySplit(s);
    return list.length > words - 1 ? `${list.slice(0, words).join(" ")}...` : s;
}

/** `number_of_words` */
export const numberOfWords = (s: string) => rubySplit(s).length;

/** `normalize_whitespace` */
export const normalizeWhitespace = (s: string) => s.replace(/[ \t\n\v\f\r]+/g, " ").trim();

/** `xml_escape` */
export const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");

/** `date: "%A %B %d, %Y"` (UTC, like the Cloudflare build) */
export const longDate = (d: Date) => `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCDate())}, ${d.getUTCFullYear()}`;

/** `date: "%m/%d/%Y"` */
export const shortDate = (d: Date) => `${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${d.getUTCFullYear()}`;

/** `date_to_xmlschema` */
export const xmlSchemaDate = (d: Date) => `${d.toISOString().slice(0, 19)}+00:00`;

/** `slugify` (default mode) */
export const slugify = (s: string) =>
    s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
