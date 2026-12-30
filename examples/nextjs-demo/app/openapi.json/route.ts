import { cante } from "../../lib/cante";

export const dynamic = "force-dynamic";

const id = { name: "id", in: "path", required: true, schema: { type: "string" } };
const ok = { description: "OK" };

export function GET() {
  return Response.json({
    openapi: "3.1.0",
    info: { title: "Cante demo", version: "0.1.0", description: `Register first: ${cante.origin}/auth.md` },
    servers: [{ url: cante.origin }],
    components: { securitySchemes: { agent: { type: "http", scheme: "bearer" } } },
    security: [{ agent: [] }],
    paths: {
      "/api/product": { get: { summary: "Features and pricing", responses: { "200": ok } } },
      "/api/previews": {
        post: {
          summary: "Create a sandbox preview",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["prompt"],
                  properties: { prompt: { type: "string", maxLength: 500 } },
                },
              },
            },
          },
          responses: { "201": ok },
        },
      },
      "/api/previews/{id}": {
        get: { summary: "Read your own preview", parameters: [id], responses: { "200": ok } },
      },
    },
  });
}
