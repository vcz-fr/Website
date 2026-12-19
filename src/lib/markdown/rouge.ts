// Minimal port of Rouge's RegexLexer semantics, so code blocks keep the Pygments-style short classes
// (`.highlight .k`, `.s2`, ...) that src/styles/code.scss targets. Only the lexers this site uses are ported;
// any other language falls back to plain text, like Rouge does for unknown languages.

type Next = string | string[]; // state to push, "#pop", or a sequence of both
type Rule =
    | { mixin: string }
    | { re: RegExp; tok: string | string[]; next?: Next }
    | { re: RegExp; fn: (m: RegExpExecArray) => { tok: string; next?: Next } };
type States = Record<string, Rule[]>;
export type Token = [cls: string, text: string];

const sticky = (re: RegExp) => new RegExp(re.source, `${re.flags.replace(/[gy]/g, "")}my`);

function compile(states: States): Record<string, Exclude<Rule, { mixin: string }>[]> {
    const out: Record<string, Exclude<Rule, { mixin: string }>[]> = {};
    const expand = (name: string): Exclude<Rule, { mixin: string }>[] =>
        (out[name] ??= states[name].flatMap((r) =>
            "mixin" in r ? expand(r.mixin) : [{ ...r, re: sticky(r.re) } as Exclude<Rule, { mixin: string }>],
        ));
    for (const name of Object.keys(states)) expand(name);
    return out;
}

function lex(states: ReturnType<typeof compile>, text: string): Token[] {
    const tokens: Token[] = [];
    const emit = (cls: string, val: string) => {
        if (!val) return;
        const last = tokens.at(-1);
        if (last && last[0] === cls) last[1] += val;
        else tokens.push([cls, val]);
    };
    const stack = ["root"];
    const apply = (next?: Next) => {
        for (const n of next === undefined ? [] : [next].flat()) {
            if (n === "#pop") {
                if (stack.length > 1) stack.pop();
            } else stack.push(n);
        }
    };
    let pos = 0;
    outer: while (pos < text.length) {
        for (const rule of states[stack.at(-1)!]) {
            rule.re.lastIndex = pos;
            const m = rule.re.exec(text);
            if (!m) continue;
            if ("fn" in rule) {
                const { tok, next } = rule.fn(m);
                emit(tok, m[0]);
                apply(next);
            } else {
                if (Array.isArray(rule.tok)) rule.tok.forEach((t, i) => emit(t, m[i + 1] ?? ""));
                else emit(rule.tok, m[0]);
                apply(rule.next);
            }
            if (m[0].length === 0 && rule.re.lastIndex === pos && !("next" in rule && rule.next)) continue;
            pos += m[0].length;
            continue outer;
        }
        // Rouge emits unmatched characters as errors and resets on newlines
        if (text[pos] === "\n") stack.splice(1);
        emit(text[pos] === "\n" ? "" : "err", text[pos]);
        pos++;
    }
    return tokens;
}

// ---------------------------------------------------------------------------------------------------------- Shell
const SH_KEYWORDS = "if fi else while do done for then return function select continue until esac elif in".split(" ");
const SH_BUILTINS = (
    "alias bg bind break builtin caller cd command compgen complete declare dirs disown enable eval exec exit export " +
    "false fc fg getopts hash help history jobs let local logout mapfile popd pushd pwd read readonly set shift shopt " +
    "source suspend test time times trap true type typeset ulimit umask unalias unset wait cat tac nl od base32 base64 " +
    "fmt pr fold head tail split csplit wc sum cksum b2sum md5sum sha1sum sha224sum sha256sum sha384sum sha512sum sort " +
    "shuf uniq comm ptx tsort cut paste join tr expand unexpand ls dir vdir dircolors cp dd install mv rm shred link ln " +
    "mkdir mkfifo mknod readlink rmdir unlink chown chgrp chmod touch df du stat sync truncate echo printf yes expr tee " +
    "basename dirname pathchk mktemp realpath stty printenv tty id logname whoami groups users who date arch nproc " +
    "uname hostname hostid uptime chcon runcon chroot env nice nohup stdbuf timeout kill sleep factor numfmt seq tar " +
    "grep sudo awk sed gzip gunzip"
).split(" ");

const shell = compile({
    basic: [
        { re: /#.*$/, tok: "c" },
        { re: new RegExp(`\\b(?:${SH_KEYWORDS.join("|")})\\s*\\b`), tok: "k" },
        { re: /\bcase\b/, tok: "k", next: "case" },
        { re: new RegExp(`\\b(?:${SH_BUILTINS.join("|")})\\s*\\b(?!(\\.|-))`), tok: "nb" },
        { re: /[.](?=\s)/, tok: "nb" },
        { re: /(\b\w+)(=)/, tok: ["nv", "o"] },
        { re: /[\[\]{}()!=>]/, tok: "o" },
        { re: /&&|\|\|/, tok: "o" },
        { re: /<<</, tok: "o" },
    ],
    double_quotes: [
        { re: /(?:\$#?)?"/, tok: "s2", next: "#pop" },
        { mixin: "interp" },
        { re: /[^"`\\$]+/, tok: "s2" },
    ],
    ansi_string: [{ re: /\\./, tok: "se" }, { re: /[^\\']+/, tok: "s1" }, { mixin: "single_quotes" }],
    single_quotes: [
        { re: /'/, tok: "s1", next: "#pop" },
        { re: /[^']+/, tok: "s1" },
    ],
    data: [
        { re: /\s+/, tok: "" },
        { re: /\\./, tok: "se" },
        { re: /\$?"/, tok: "s2", next: "double_quotes" },
        { re: /\$'/, tok: "s1", next: "ansi_string" },
        { re: /'/, tok: "s1", next: "single_quotes" },
        { re: /\*/, tok: "k" },
        { re: /;/, tok: "p" },
        { re: /--?[\w-]+/, tok: "nt" },
        { re: /[^=*\s{}()$"'`;\\<]+/, tok: "" },
        { re: /\d+(?= |(?![\s\S]))/, tok: "m" },
        { re: /</, tok: "" },
        { mixin: "interp" },
    ],
    curly: [
        { re: /\}/, tok: "k", next: "#pop" },
        { re: /:-/, tok: "k" },
        { re: /[a-zA-Z0-9_]+/, tok: "nv" },
        { re: /[^}:"`'$]+/, tok: "p" },
        { mixin: "root" },
    ],
    paren: [{ re: /\)/, tok: "k", next: "#pop" }, { mixin: "root" }],
    math: [
        { re: /\)\)/, tok: "k", next: "#pop" },
        { re: /[-+*/%^|&!]|\*\*|\|\|/, tok: "o" },
        { re: /\d+(#\w+)?/, tok: "m" },
        { mixin: "root" },
    ],
    case: [
        { re: /\besac\b/, tok: "k", next: "#pop" },
        { re: /\|/, tok: "p" },
        { re: /\)/, tok: "p", next: "case_stanza" },
        { mixin: "root" },
    ],
    case_stanza: [{ re: /;;/, tok: "p", next: "#pop" }, { mixin: "root" }],
    backticks: [{ re: /`/, tok: "sb", next: "#pop" }, { mixin: "root" }],
    interp: [
        { re: /\\$/, tok: "se" },
        { re: /\\./, tok: "se" },
        { re: /\$\(\(/, tok: "k", next: "math" },
        { re: /\$\(/, tok: "k", next: "paren" },
        { re: /\$\{#?/, tok: "k", next: "curly" },
        { re: /`/, tok: "sb", next: "backticks" },
        { re: /\$#?(\w+|.)/, tok: "nv" },
        { re: /\$[*@]/, tok: "nv" },
    ],
    root: [{ mixin: "basic" }, { mixin: "data" }],
});

// ------------------------------------------------------------------------------------------------- HCL / Terraform
function hcl(words: { keywords: string[]; declarations: string[]; constants: string[] }) {
    const identifier = (m: RegExpExecArray) => {
        if (words.keywords.includes(m[0])) return { tok: "k", next: "composite" };
        if (words.declarations.includes(m[0])) return { tok: "kd", next: "composite" };
        if (words.constants.includes(m[0])) return { tok: "kc" };
        return { tok: "nx", next: "composite" };
    };
    return compile({
        multiline_comment: [
            { re: /[*]\//, tok: "cm", next: "#pop" },
            { re: /[^*/]+/, tok: "cm" },
            { re: /[*/]/, tok: "cm" },
        ],
        comments_and_whitespace: [
            { re: /\s+/, tok: "" },
            { re: /\/\/.*?$/, tok: "c1" },
            { re: /#.*?$/, tok: "c1" },
            { re: /\/[*]/, tok: "cm", next: "multiline_comment" },
        ],
        primitives: [
            { re: /[0-9][0-9]*\.[0-9]+([eE][0-9]+)?[fd]?([kKmMgG]b?)?/, tok: "mf" },
            { re: /[0-9]+([kKmMgG]b?)?/, tok: "mi" },
            { re: /"/, tok: "s2", next: "dq" },
            { re: /'/, tok: "s1", next: "sq" },
        ],
        root: [
            { mixin: "comments_and_whitespace" },
            { mixin: "primitives" },
            { re: /\{/, tok: "p", next: "hash" },
            { re: /\[/, tok: "p", next: "array" },
            { re: /[$a-z_\-][a-z0-9_\-]*/i, fn: identifier },
        ],
        composite: [
            { mixin: "comments_and_whitespace" },
            { re: /[{]/, tok: "p", next: ["#pop", "hash"] },
            { re: /[\[]/, tok: "p", next: ["#pop", "array"] },
            { mixin: "root" },
            { re: /(?:)/, tok: "", next: "#pop" },
        ],
        hash: [
            { re: /[.,()*]/, tok: "p" },
            { mixin: "comments_and_whitespace" },
            { re: /[=:?!<>&|+\-*/%]+/, tok: "o" },
            { re: /\}/, tok: "p", next: "#pop" },
            { mixin: "root" },
        ],
        array: [
            { re: /[.,()*]/, tok: "p" },
            { mixin: "comments_and_whitespace" },
            { re: /\]/, tok: "p", next: "#pop" },
            { mixin: "root" },
        ],
        dq: [
            { re: /[^\\"$]+/, tok: "s2" },
            { re: /\\./, tok: "se" },
            { re: /"/, tok: "s2", next: "#pop" },
            { re: /\$\{/, tok: "p", next: "interpolation" },
            { re: /\$/, tok: "s2" },
        ],
        sq: [
            { re: /[^\\']+/, tok: "s1" },
            { re: /\\./, tok: "se" },
            { re: /'/, tok: "s1", next: "#pop" },
        ],
        interpolation: [{ re: /\}/, tok: "p", next: "#pop" }, { mixin: "hash" }],
    });
}

const constants = ["true", "false", "null"];
const lexers: Record<string, ReturnType<typeof compile>> = {};
lexers.hcl = hcl({ keywords: [], declarations: [], constants });
lexers.terraform = lexers.tf = hcl({
    keywords: ["terraform", "module", "provider", "variable", "resource", "data", "provisioner", "output"],
    declarations: ["var", "local"],
    constants,
});
for (const alias of ["shell", "sh", "bash", "zsh", "ksh"]) lexers[alias] = shell;

export function highlight(code: string, lang: string): Token[] {
    const lexer = lexers[lang.toLowerCase()];
    return lexer ? lex(lexer, code) : [["", code]];
}
