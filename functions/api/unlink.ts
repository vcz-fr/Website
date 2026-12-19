const MAX_RECURSION = 20;
const STEP_TIMEOUT_MS = 3000;
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

// A failure worth telling the user about, as opposed to an unexpected one
class StepError extends Error {}

const isHttpUrl = (value: unknown): value is string => {
    if (typeof value !== "string") return false;
    try {
        const { protocol } = new URL(value);
        return protocol === "http:" || protocol === "https:";
    } catch {
        return false;
    }
};

const reply = (status: number, reason: string, content: unknown = "") =>
    new Response(JSON.stringify({ reason, content }), {
        status,
        headers: { "Content-Type": "application/json; charset=utf-8" },
    });

export const onRequestPost: PagesFunction = async (ctx) => {
    if (ctx.request.headers.get("content-type") !== "application/json") {
        return new Response(null, { status: 400 });
    }

    let url: unknown;
    try {
        ({ url } = <any>await ctx.request.json());
    } catch {
        return reply(400, "The request is not valid JSON");
    }
    if (url === null || url === undefined) {
        return reply(400, "No URL to resolve");
    }
    if (!isHttpUrl(url)) {
        return reply(400, "Invalid URL: it must start with http:// or https://");
    }

    try {
        return reply(200, "OK", await followRedirects(url));
    } catch (e) {
        return e instanceof StepError ? reply(502, e.message) : reply(500, "Some redirection could not be resolved");
    }
};

// One step: a HEAD request, or a GET for servers that refuse HEAD. Each request gets STEP_TIMEOUT_MS to answer.
async function request(url: string): Promise<Response> {
    const fetchStep = async (method: "HEAD" | "GET") => {
        const signal = AbortSignal.timeout(STEP_TIMEOUT_MS);
        try {
            return await fetch(url, { method, redirect: "manual", signal });
        } catch (e) {
            if (signal.aborted) {
                throw new StepError(`No response from ${new URL(url).host} within ${STEP_TIMEOUT_MS / 1000} seconds`);
            }
            throw e;
        }
    };

    const head = await fetchStep("HEAD");
    if (head.status !== 405 && head.status !== 501) return head;
    const get = await fetchStep("GET");
    await get.body?.cancel(); // Only the status and headers matter
    return get;
}

async function followRedirects(start: string): Promise<Array<{ url: string; status: number }>> {
    const trace: Array<{ url: string; status: number }> = [];
    let url = start;
    for (let rec = 0; rec <= MAX_RECURSION; rec++) {
        const response = await request(url);
        trace.push({ url, status: response.status });

        const location = response.headers.get("Location");
        if (!REDIRECT_STATUSES.includes(response.status) || location === null) break;
        // Location may be relative, such as "/landing": it resolves against the URL that sent it
        url = new URL(location, url).href;
    }
    return trace;
}
