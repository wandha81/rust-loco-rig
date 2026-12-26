import { handleMcpHttpRequest } from "@/features/tooling/infrastructure/mcp-http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  return handleMcpHttpRequest(request, { scope: "jira" });
}

export async function POST(request: Request): Promise<Response> {
  return handleMcpHttpRequest(request, { scope: "jira" });
}

export async function DELETE(request: Request): Promise<Response> {
  return handleMcpHttpRequest(request, { scope: "jira" });
}
