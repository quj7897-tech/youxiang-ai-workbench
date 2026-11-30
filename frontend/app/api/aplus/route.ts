export const runtime = "nodejs";

// A complete A+ set may contain several already rendered, lossless canvases.
// Stream the multipart body so Next's general rewrite buffer does not cut a set in half.
export async function POST(request: Request) {
  const headers = new Headers();
  for (const key of ["content-type", "content-length"]) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  const backend = process.env.BACKEND_URL || "http://127.0.0.1:8011";
  const options: RequestInit & { duplex: "half" } = {
    method: "POST", body: request.body, headers, duplex: "half", signal: request.signal,
  };
  try {
    const upstream = await fetch(new URL("/api/aplus", backend), options);
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "content-type": upstream.headers.get("content-type") || "application/json" },
    });
  } catch {
    return Response.json({ error: { code: "APLUS_BACKEND_UNAVAILABLE", message: "A+ 生成服务暂时不可用，请稍后重试。" } }, { status: 502 });
  }
}
