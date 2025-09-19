import type { NextRequest } from "next/server"

export async function GET(request: NextRequest) {
  if (!process.env.OPENAI_API_KEY) {
    return new Response("OpenAI API key not configured", { status: 500 })
  }

  // WebSocketアップグレードのヘッダーをチェック
  const upgrade = request.headers.get("upgrade")
  if (upgrade !== "websocket") {
    return new Response("Expected WebSocket upgrade", { status: 400 })
  }

  try {
    // Next.jsでのWebSocket処理は制限があるため、
    // クライアントサイドから直接OpenAI APIに接続する方式に変更
    return new Response("WebSocket upgrade not supported in this environment", {
      status: 501,
      headers: {
        "Content-Type": "application/json",
      },
    })
  } catch (error) {
    console.error("WebSocket proxy error:", error)
    return new Response("Internal server error", { status: 500 })
  }
}
