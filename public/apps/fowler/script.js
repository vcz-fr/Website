const $ = (id) => document.getElementById(id);
const show = (msg) => ($("response").value = msg);
const showError = (msg) => show(`[INFO] ${msg}`);

const encoder = new TextEncoder();

// Base64 by chunks: spreading every byte into one call overflows the stack on long messages
const toBase64 = (bytes) => {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
};
const fromBase64 = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

// Current format: "v2:" then base64 of salt (16 bytes), IV (12 bytes) and ciphertext. Salt and IV are random for every
// message, and the key is stretched with PBKDF2, so that guessing a key is slow and no two messages share a nonce.
const PREFIX = "v2:";
const PBKDF2_ITERATIONS = 600_000; // OWASP's recommendation for PBKDF2-SHA256

const deriveKey = async (password, salt, usage) =>
    crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
        await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]),
        { name: "AES-GCM", length: 256 },
        false,
        [usage]
    );

const encryptMessage = async (message, password) => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt, "encrypt");
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(message)));
    const out = new Uint8Array(salt.length + iv.length + ciphertext.length);
    out.set(salt);
    out.set(iv, salt.length);
    out.set(ciphertext, salt.length + iv.length);
    return PREFIX + toBase64(out);
};

const decryptMessage = async (text, password) => {
    if (!text.startsWith(PREFIX)) return decryptLegacy(text, password);
    const bytes = fromBase64(text.slice(PREFIX.length));
    const [salt, iv, ciphertext] = [bytes.subarray(0, 16), bytes.subarray(16, 28), bytes.subarray(28)];
    const key = await deriveKey(password, salt, "decrypt");
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext));
};

// Messages encrypted before "v2:" have no prefix. Their key and IV both derive from the key text alone, which reused
// the same nonce for every message with that key: they can still be read, but nothing is encrypted this way anymore.
const legacyKey = (str) => {
    const enc = new Uint8Array(16);
    encoder.encodeInto(str, enc);
    const salt = [184, 73, 31, 78, 223, 87, 15, 28, 153, 252, 59, 9, 255, 158, 253, 133];
    return enc.map((a, b) => (a * 4129 + salt[b] * 7583) % 256);
};

const decryptLegacy = async (base64, password) =>
    new TextDecoder().decode(
        await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: encoder.encode(password) },
            await crypto.subtle.importKey("raw", legacyKey(password), { name: "AES-GCM" }, false, ["decrypt"]),
            fromBase64(base64)
        )
    );

const describeError = (err) => {
    if (err?.name === "OperationError") return "Could not decrypt: wrong key, or the message is incomplete or altered.";
    if (err?.name === "InvalidCharacterError") return "This is not an encrypted message. Check that it was copied whole.";
    return `An error has occurred: ${err?.message ?? err}`;
};

const buttons = [$("action-enc"), $("action-dec")];

const main = (action) => async (e) => {
    e.preventDefault();
    const key = $("key").value;
    const msg = $("message").value;
    if (key === "" || msg === "") {
        showError("These inputs are required: key, message");
        return;
    }
    buttons.forEach((b) => (b.disabled = true));
    show("Working…");
    try {
        // Pasted messages often carry a trailing line break
        show(action === "enc" ? await encryptMessage(msg, key) : await decryptMessage(msg.trim(), key));
    } catch (err) {
        showError(describeError(err));
    } finally {
        buttons.forEach((b) => (b.disabled = false));
    }
};

$("action-enc").addEventListener("click", main("enc"));
$("action-dec").addEventListener("click", main("dec"));
$("response").addEventListener("click", (e) => e.target.select());
