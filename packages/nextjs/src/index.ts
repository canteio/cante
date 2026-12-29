import type { Agent, Cante } from "@canteio/core";

/** Route Handlers for the discovery and OAuth paths. Re-export from each route.ts. */
export function canteRoutes(cante: Cante) {
  const handler = (request: Request) => cante.handle(request);
  return { GET: handler, POST: handler };
}

/** Wrap a Route Handler so only an agent holding `scope` reaches it. */
export function withAgent<Context = unknown>(
  cante: Cante,
  scope: string,
  handler: (request: Request, agent: Agent, context: Context) => Response | Promise<Response>,
) {
  return async (request: Request, context: Context): Promise<Response> => {
    const auth = await cante.authorize(request, scope);
    return auth.ok ? handler(request, auth.agent, context) : auth.response;
  };
}
