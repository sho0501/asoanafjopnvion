import { randomBytes, randomUUID } from "node:crypto"
import http, { type IncomingMessage, type ServerResponse } from "node:http"
import type { McpConfig, McpServerStatus } from "../../shared/types"
import type { McpToolExecutor } from "./tools"

interface SseSession {
  id: string
  res: ServerResponse
  keepAlive: ReturnType<typeof setInterval>
}

interface JsonRpcRequest {
  jsonrpc?: string
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

export class IntegratedMcpServer {
  private server: http.Server | null = null
  private running = false
  private readonly sseSessions = new Map<string, SseSession>()
  private readonly oauthCodes = new Map<string, { redirectUri: string; expiresAt: number }>()
  private readonly oauthTokens = new Set<string>()
  private readonly registeredClients = new Map<string, { client_id: string; redirect_uris: string[] }>()

  constructor(
    private readonly getConfig: () => McpConfig,
    private readonly toolExecutor: McpToolExecutor,
  ) {}

  getStatus(): McpServerStatus {
    const cfg = this.getConfig()
    return {
      running: this.running,
      port: cfg.port,
      localUrl: `http://127.0.0.1:${cfg.port}/mcp`,
    }
  }

  async start(): Promise<void> {
    const cfg = this.getConfig()
    if (!cfg.enabled) {
      await this.stop()
      return
    }
    if (this.server) return

    this.server = http.createServer((req, res) => {
      void this.handleRequest(req, res)
    })

    await new Promise<void>((resolve) => {
      this.server!.listen(cfg.port, "127.0.0.1", () => {
        this.running = true
        resolve()
      })
      this.server!.on("error", () => {
        this.running = false
        resolve()
      })
    })
  }

  async stop(): Promise<void> {
    for (const sess of this.sseSessions.values()) {
      clearInterval(sess.keepAlive)
      try {
        sess.res.end()
      } catch {
        // ignore
      }
    }
    this.sseSessions.clear()

    if (!this.server) {
      this.running = false
      return
    }
    await new Promise<void>((resolve) => {
      this.server!.close(() => {
        this.server = null
        this.running = false
        resolve()
      })
    })
  }

  async restart(): Promise<void> {
    await this.stop()
    await this.start()
  }

  private setCors(res: ServerResponse): void {
    res.setHeader("Access-Control-Allow-Origin", "*")
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, Mcp-Session-Id, Last-Event-ID",
    )
    res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id")
  }

  private isAuthorized(req: IncomingMessage, pathToken?: string): boolean {
    const cfg = this.getConfig()
    if (cfg.enablePathToken && pathToken && pathToken === cfg.token) {
      return true
    }
    const auth = req.headers.authorization || ""
    if (auth.startsWith("Bearer ")) {
      const token = auth.slice(7).trim()
      if (token === cfg.token || (cfg.enableOAuth && this.oauthTokens.has(token))) {
        return true
      }
    }
    return false
  }

  private async readBody(req: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = []
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    return Buffer.concat(chunks).toString("utf8")
  }

  private getBaseUrl(req: IncomingMessage): string {
    const proto = (req.headers["x-forwarded-proto"] as string) || "http"
    const host = req.headers.host || `127.0.0.1:${this.getConfig().port}`
    return `${proto}://${host}`
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    this.setCors(res)
    if (req.method === "OPTIONS") {
      res.writeHead(204)
      res.end()
      return
    }

    const url = new URL(req.url || "/", `http://127.0.0.1:${this.getConfig().port}`)
    const pathname = url.pathname
    const cfg = this.getConfig()

    // --- OAuth 2.0 Discovery & Auto-Approve Endpoints ---
    if (cfg.enableOAuth) {
      if (pathname === "/.well-known/oauth-authorization-server" || pathname === "/.well-known/openid-configuration") {
        const base = this.getBaseUrl(req)
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(
          JSON.stringify({
            issuer: base,
            authorization_endpoint: `${base}/oauth/authorize`,
            token_endpoint: `${base}/oauth/token`,
            registration_endpoint: `${base}/oauth/register`,
            response_types_supported: ["code"],
            grant_types_supported: ["authorization_code", "refresh_token"],
            token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
            code_challenge_methods_supported: ["S256", "plain"],
          }),
        )
        return
      }

      if (pathname === "/.well-known/oauth-protected-resource") {
        const base = this.getBaseUrl(req)
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(
          JSON.stringify({
            resource: `${base}/mcp`,
            authorization_servers: [base],
            bearer_methods_supported: ["header"],
          }),
        )
        return
      }

      if (pathname === "/oauth/register" && req.method === "POST") {
        const raw = await this.readBody(req)
        const body = raw ? (JSON.parse(raw) as { redirect_uris?: string[] }) : {}
        const clientId = `oc-${randomBytes(8).toString("hex")}`
        const client = {
          client_id: clientId,
          redirect_uris: Array.isArray(body.redirect_uris) ? body.redirect_uris : [],
        }
        this.registeredClients.set(clientId, client)
        res.writeHead(201, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ ...client, token_endpoint_auth_method: "none" }))
        return
      }

      if (pathname === "/oauth/authorize" && req.method === "GET") {
        const redirectUri = url.searchParams.get("redirect_uri")
        const state = url.searchParams.get("state")
        if (!redirectUri) {
          res.writeHead(400, { "Content-Type": "application/json" })
          res.end(JSON.stringify({ error: "invalid_request" }))
          return
        }
        const code = randomBytes(16).toString("hex")
        this.oauthCodes.set(code, { redirectUri, expiresAt: Date.now() + 300_000 })
        const dest = new URL(redirectUri)
        dest.searchParams.set("code", code)
        if (state) dest.searchParams.set("state", state)
        res.writeHead(302, { Location: dest.toString() })
        res.end()
        return
      }

      if (pathname === "/oauth/token" && req.method === "POST") {
        const raw = await this.readBody(req)
        const params = new URLSearchParams(raw)
        const code = params.get("code")
        if (code && this.oauthCodes.has(code)) {
          this.oauthCodes.delete(code)
        }
        const accessToken = randomBytes(24).toString("hex")
        this.oauthTokens.add(accessToken)
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(
          JSON.stringify({
            access_token: accessToken,
            token_type: "Bearer",
            expires_in: 86400 * 30,
          }),
        )
        return
      }
    }

    // --- Health check ---
    if (pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ ok: true, server: "opencode-webview-mcp" }))
      return
    }

    // --- Parse Streamable HTTP (/mcp or /mcp/<token>) and Legacy SSE (/sse or /sse/<token>) ---
    const mcpMatch = /^\/mcp(?:\/([^/]+))?$/.exec(pathname)
    const sseMatch = /^\/sse(?:\/([^/]+))?$/.exec(pathname)
    const msgMatch = /^\/messages(?:\/([^/]+))?$/.exec(pathname)
    const pathToken = mcpMatch?.[1] || sseMatch?.[1] || msgMatch?.[1]

    if (!mcpMatch && !sseMatch && !msgMatch) {
      res.writeHead(404, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ error: "Not found" }))
      return
    }

    if (!this.isAuthorized(req, pathToken)) {
      const base = this.getBaseUrl(req)
      res.writeHead(401, {
        "Content-Type": "application/json",
        "WWW-Authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`,
      })
      res.end(JSON.stringify({ error: "Unauthorized" }))
      return
    }

    // --- Streamable HTTP (/mcp) ---
    if (mcpMatch) {
      if (req.method === "GET") {
        // Optional server-initiated SSE stream for Streamable HTTP clients
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        })
        const keepAlive = setInterval(() => {
          res.write(": ping\n\n")
        }, 20_000)
        req.on("close", () => clearInterval(keepAlive))
        return
      }
      if (req.method === "DELETE") {
        res.writeHead(204)
        res.end()
        return
      }
      if (req.method === "POST") {
        const raw = await this.readBody(req)
        let parsed: JsonRpcRequest | JsonRpcRequest[]
        try {
          parsed = JSON.parse(raw) as JsonRpcRequest | JsonRpcRequest[]
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" })
          res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }))
          return
        }

        const sessionId = (req.headers["mcp-session-id"] as string) || randomUUID()
        res.setHeader("Mcp-Session-Id", sessionId)

        if (Array.isArray(parsed)) {
          const responses = (await Promise.all(parsed.map((item) => this.dispatchJsonRpc(item)))).filter(
            (r): r is Record<string, unknown> => r !== null,
          )
          res.writeHead(200, { "Content-Type": "application/json" })
          res.end(JSON.stringify(responses))
          return
        }

        const response = await this.dispatchJsonRpc(parsed)
        if (response === null) {
          res.writeHead(202)
          res.end()
          return
        }
        res.writeHead(200, { "Content-Type": "application/json" })
        res.end(JSON.stringify(response))
        return
      }
    }

    // --- Legacy SSE (/sse + /messages) ---
    if (sseMatch && req.method === "GET") {
      const sessionId = randomUUID()
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      })
      const messagesPath = pathToken ? `/messages/${pathToken}?sessionId=${sessionId}` : `/messages?sessionId=${sessionId}`
      res.write(`event: endpoint\ndata: ${messagesPath}\n\n`)
      const keepAlive = setInterval(() => {
        res.write(": ping\n\n")
      }, 20_000)

      this.sseSessions.set(sessionId, { id: sessionId, res, keepAlive })
      req.on("close", () => {
        clearInterval(keepAlive)
        this.sseSessions.delete(sessionId)
      })
      return
    }

    if (msgMatch && req.method === "POST") {
      const sessionId = url.searchParams.get("sessionId") || ""
      const sess = this.sseSessions.get(sessionId)
      if (!sess) {
        res.writeHead(404, { "Content-Type": "application/json" })
        res.end(JSON.stringify({ error: "SSE session not found" }))
        return
      }
      const raw = await this.readBody(req)
      const parsed = JSON.parse(raw) as JsonRpcRequest
      const response = await this.dispatchJsonRpc(parsed)
      if (response !== null) {
        sess.res.write(`event: message\ndata: ${JSON.stringify(response)}\n\n`)
      }
      res.writeHead(202)
      res.end("Accepted")
    }
  }

  private async dispatchJsonRpc(req: JsonRpcRequest): Promise<Record<string, unknown> | null> {
    const id = req.id ?? null

    // Notifications (no id) do not return a JSON-RPC response object
    if (req.method === "notifications/initialized" || req.method === "notifications/cancelled") {
      return null
    }

    if (req.method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: {
            tools: { listChanged: true },
          },
          serverInfo: {
            name: "opencode-webview-mcp",
            version: "2.5.1",
          },
        },
      }
    }

    if (req.method === "ping") {
      return { jsonrpc: "2.0", id, result: {} }
    }

    if (req.method === "tools/list") {
      const tools = this.toolExecutor.getEnabledTools().map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }))
      return { jsonrpc: "2.0", id, result: { tools } }
    }

    if (req.method === "tools/call") {
      const toolName = String(req.params?.name || "")
      const args = (req.params?.arguments as Record<string, unknown>) || {}
      const result = await this.toolExecutor.callTool(toolName, args)
      return { jsonrpc: "2.0", id, result }
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${req.method}` },
    }
  }
}
