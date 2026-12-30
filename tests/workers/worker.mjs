// A tiny app on Cloudflare Workers: Cante's routes plus one protected endpoint.
import { createCante, memoryStore } from "@canteio/core";

const store = memoryStore();
let cante;

export default {
  async fetch(request) {
    cante ??= createCante({
      origin: "https://app.example.com",
      secret: "w".repeat(32),
      store,
      serviceName: "Workers test",
      scopes: { "notes:read": "Read notes." },
    });
    const { pathname } = new URL(request.url);
    if (Object.values(cante.paths).includes(pathname)) return cante.handle(request);

    if (pathname === "/api/me") {
      const auth = await cante.authorize(request, "notes:read");
      return auth.ok ? Response.json({ account: auth.agent.accountId }) : auth.response;
    }
    if (pathname === "/fetch-check") {
      try {
        await (await import("@canteio/core")).safeFetchJson("https://localhost/x");
        return new Response("fetched");
      } catch (error) {
        return new Response(error.message);
      }
    }
    return new Response("not found", { status: 404 });
  },
};
