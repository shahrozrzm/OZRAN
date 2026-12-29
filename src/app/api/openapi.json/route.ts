import spec from "@/openapi/openapi.json";

export const dynamic = "force-static";
export const GET = () => Response.json(spec, { headers: { "Cache-Control": "public, max-age=300" } });
