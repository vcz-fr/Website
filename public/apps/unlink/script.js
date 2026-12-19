const $ = (id) => document.getElementById(id);
const show = (msg) => ($("response").value = msg);
const showError = (msg) => show(`[INFO] Error: ${msg}`);
const block = (disabled) => ($("action-send").disabled = disabled);

// A link without a scheme, such as "bit.ly/abc", is taken as https. Only http and https links can be resolved.
const normalizeUrl = (input) => {
    let url = input.trim();
    // Chrome's parser accepts spaces in host names, against the URL standard: "https://not a link" would pass
    if (url === "" || /\s/.test(url)) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`;
    if (!URL.canParse(url)) return null;
    const { protocol, href } = new URL(url);
    return protocol === "http:" || protocol === "https:" ? href : null;
};

const genMsg = (trace) =>
    "Traversed locations, from origin to destination:\n\n" +
    trace.map((t, i) => `#${i}: [HTTP ${t.status}] ${t.url}`).join("\n");

const send = async () => {
    const input = $("url").value;
    if (input.trim() === "") {
        showError("These inputs are required: url");
        return;
    }
    const url = normalizeUrl(input);
    if (url === null) {
        showError("This is not a valid web link. It should look like https://example.com/page.");
        return;
    }

    block(true);
    try {
        const r = await fetch("/api/unlink", {
            method: "POST",
            body: JSON.stringify({ url }),
            headers: { "content-type": "application/json" },
        });
        const json = await r.json();
        if (!r.ok) throw new Error(`Could not resolve the URL. Reason: ${json.reason}`);
        show(genMsg(json.content));
    } catch (err) {
        showError(err.message);
    } finally {
        block(false);
    }
};

$("action-send").addEventListener("click", send);
// Enter in the field submits the form: resolve instead of reloading the page
$("form").addEventListener("submit", (e) => {
    e.preventDefault();
    send();
});
