const $ = (id) => document.getElementById(id);

// Counted by grapheme, what a reader sees as one character: 👍 is one, not two UTF-16 halves
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const collator = new Intl.Collator(undefined, { numeric: true });
const SPACING_OR_PUNCTUATION = /^[\p{White_Space}\p{P}]+$/u;
// Invisible characters get a name in the table
const NAMES = { " ": "Space", "\n": "Line break", "\t": "Tab", "\u00a0": "No-break space" };

const extractStats = (str, ignoreSpacing) => {
    const normalized = str
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        // Recomposed: scripts such as Korean would otherwise be counted in parts (한 as ᄒ, ᅡ, ᆫ)
        .normalize("NFC")
        .toLocaleUpperCase();
    const counts = new Map();
    for (const { segment } of graphemes.segment(normalized)) {
        if (ignoreSpacing && SPACING_OR_PUNCTUATION.test(segment)) continue;
        counts.set(segment, (counts.get(segment) ?? 0) + 1);
    }
    return counts;
};

const cell = (text, className) => {
    const td = document.createElement("td");
    td.textContent = text;
    if (className) td.className = className;
    return td;
};

const update = () => {
    const ignoreSpacing = $("ignore-spacing").checked;
    const a = extractStats($("text-a").value, ignoreSpacing);
    const b = extractStats($("text-b").value, ignoreSpacing);
    const letters = [...new Set([...a.keys(), ...b.keys()])].sort(collator.compare);

    $("response").replaceChildren(
        ...letters.map((letter) => {
            const [countA, countB] = [a.get(letter) ?? 0, b.get(letter) ?? 0];
            const tr = document.createElement("tr");
            tr.append(
                cell(NAMES[letter] ?? letter, countA === countB ? "eql" : ""),
                cell(countA, "a"),
                cell(countB, "b")
            );
            return tr;
        })
    );
};

$("text-a").addEventListener("input", update);
$("text-b").addEventListener("input", update);
$("ignore-spacing").addEventListener("change", update);

// On reload, browsers may restore the fields: the table follows without waiting for an edit
update();
