// Parsing and rule processing, shared by the page and the worker that runs the rules off the main thread

/**
 * Splits pasted text into strings: one per row, as a single-column CSV.
 * Commas are part of the text, never delimiters. A row that starts with a double quote is quoted: it may then span
 * lines, and "" inside it stands for one double quote. A double quote anywhere else is plain text.
 * @param {string} csv - The text to parse.
 * @returns {string[]} The strings, empty rows skipped.
 */
export function parseCSV(csv) {
  if (!csv || typeof csv !== "string") return [];
  const rows = [];
  let field = "";
  let fieldStarted = false; // Anything read on this row yet: only a leading quote opens a quoted field
  let insideQuotes = false;
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (insideQuotes) {
      if (char === '"' && csv[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        insideQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"' && !fieldStarted) {
      insideQuotes = true;
      fieldStarted = true;
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && csv[i + 1] === "\n") i++;
      if (fieldStarted) rows.push(field);
      field = "";
      fieldStarted = false;
    } else {
      field += char;
      fieldStarted = true;
    }
  }
  if (fieldStarted) rows.push(field);
  return rows;
}

/**
 * Formats one field: quoted when it contains a delimiter, a quote or a line break
 * @param {*} value - Raw value
 * @param {string} delimiter - The CSV field delimiter
 * @returns {string} The CSV-escaped and potentially quoted value representation
 */
export const toCSVField = (value, delimiter = ",") => {
  const strValue = value === null || value === undefined ? "" : String(value);
  if (
    strValue.includes(delimiter) ||
    strValue.includes('"') ||
    strValue.includes("\n") ||
    strValue.includes("\r")
  ) {
    return `"${strValue.replace(/"/g, '""')}"`;
  }
  return strValue;
};

/** Header-less, single-column CSV */
export const stringifyCSV = (values) => values.map((value) => toCSVField(value)).join("\n");

// Length as most systems limit it: in characters (code points), so that 👍 counts once, not as two UTF-16 units
export const charLength = (str) => {
  let n = 0;
  for (const _ of str) n++;
  return n;
};

export const regexFlags = (settings) =>
  (settings.globalMatch ? "g" : "") + (settings.caseSensitive ? "" : "i") + (settings.unicode ? "u" : "");

/**
 * Turns a replacement string into parts once per rule: literal strings, and tokens for $&, $`, $', $n and $<name>,
 * resolved as String.prototype.replace does. A function replacer is what lets matches be counted in the same pass;
 * precompiling keeps it from re-reading the replacement string at every match.
 */
function compileReplacement(replacement, captureCount, hasNamedGroups) {
  const parts = [];
  let literal = "";
  const token = /\$(\$|&|`|'|(\d{1,2})|<([^>]*)>)/g;
  let last = 0;
  for (let m; (m = token.exec(replacement)); ) {
    literal += replacement.slice(last, m.index);
    last = token.lastIndex;
    const [text, kind, digits, name] = m;
    let part = null;
    if (kind === "$") literal += "$";
    else if (kind === "&") part = { match: true };
    else if (kind === "`") part = { before: true };
    else if (kind === "'") part = { after: true };
    else if (digits !== undefined) {
      // $10 means group 10 only if it exists; otherwise group 1 followed by "0"
      const n = parseInt(digits, 10);
      if (n >= 1 && n <= captureCount) part = { group: n };
      else if (digits.length === 2 && digits[0] !== "0" && +digits[0] <= captureCount) {
        parts.push(literal, { group: +digits[0] });
        literal = digits[1];
        continue;
      } else literal += text;
    } else if (hasNamedGroups) part = { name };
    else {
      literal += "$<";
      last = token.lastIndex = m.index + 2;
    }
    if (part) {
      parts.push(literal, part);
      literal = "";
    }
  }
  literal += replacement.slice(last);
  parts.push(literal);
  return parts.filter((part) => part !== "");
}

function compileRule(rule, flags) {
  const regex = new RegExp(rule.match, flags);
  // Matching the empty string reveals the number of capture groups and whether any is named
  const probe = new RegExp(`|${rule.match}`, flags).exec("");
  const captureCount = probe.length - 1;
  const parts = compileReplacement(rule.replace, captureCount, probe.groups !== undefined);
  return { regex, parts, captureCount, staticText: parts.every((p) => typeof p === "string") ? parts.join("") : null };
}

function applyRule(rule, str, count) {
  const { regex, parts, captureCount, staticText } = rule;
  if (staticText !== null) {
    return str.replace(regex, () => {
      count.n++;
      return staticText;
    });
  }
  return str.replace(regex, (...args) => {
    count.n++;
    const match = args[0];
    const offset = args[captureCount + 1];
    let out = "";
    for (const part of parts) {
      if (typeof part === "string") out += part;
      else if (part.group) out += args[part.group] ?? "";
      else if (part.match) out += match;
      else if (part.before) out += args[captureCount + 2].slice(0, offset);
      else if (part.after) out += args[captureCount + 2].slice(offset + match.length);
      else out += args[captureCount + 3]?.[part.name] ?? "";
    }
    return out;
  });
}

/**
 * Parses the input and applies the rules in order.
 * @returns {{ inputs: string[], outputs: string[], ruleMatches: (number|undefined)[], invalidRules: number[] }}
 *   ruleMatches is by rule index, undefined for empty, disabled or invalid rules; invalidRules are 1-based rule numbers.
 */
export function processAll(text, rules, settings) {
  const flags = regexFlags(settings);
  const compiled = [];
  const invalidRules = [];
  const ruleMatches = rules.map(() => undefined);
  rules.forEach((r, index) => {
    if (r.match === "" || r.enabled === false) return;
    try {
      compiled.push({ index, rule: compileRule(r, flags), count: { n: 0 } });
    } catch {
      invalidRules.push(index + 1);
    }
  });

  const inputs = parseCSV(text);
  const outputs = inputs.map((original) => {
    let processed = original;
    if (settings.stripDiacritics) {
      // Recomposed afterwards: scripts such as Korean would otherwise stay decomposed into separate parts
      processed = processed.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
    }
    for (const c of compiled) processed = applyRule(c.rule, processed, c.count);
    return processed;
  });

  for (const c of compiled) ruleMatches[c.index] = c.count.n;
  return { inputs, outputs, ruleMatches, invalidRules };
}
