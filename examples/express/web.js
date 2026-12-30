// Express speaks Node's req/res. Cante speaks the web's Request/Response. This joins them.
import { Readable } from "node:stream";

/**
 * Build a web Request from an Express request. `origin` is yours, never the Host header.
 * Pass `{ body: false }` when only the headers matter, so the body is left for your route.
 */
export function toRequest(req, origin, { body = true } = {}) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach((v) => headers.append(name, v));
    else if (value !== undefined) headers.set(name, value);
  }
  const hasBody = body && req.method !== "GET" && req.method !== "HEAD";
  return new Request(new URL(req.originalUrl, origin), {
    method: req.method,
    headers,
    // Cante reads the body itself and stops at 64 KB, so don't put express.json() in front of it.
    body: hasBody ? Readable.toWeb(req) : undefined,
    duplex: "half",
  });
}

/** Send a web Response back through Express. */
export async function send(res, response) {
  res.status(response.status);
  response.headers.forEach((value, name) => res.append(name, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}
