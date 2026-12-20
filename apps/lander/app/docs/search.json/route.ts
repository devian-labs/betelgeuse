import { searchIndex } from "@/lib/docs";

/** The docs search index, built with the site (it's a static export) and fetched when search opens. */
export const dynamic = "force-static";

export function GET() {
  return Response.json(searchIndex());
}
