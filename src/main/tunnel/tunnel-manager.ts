import { type ChildProcess, execFile, spawn } from "node:child_process"
import { promisify } from "node:util"
import type { TunnelConfig, TunnelStatus } from "../../shared/types"

const execFileAsync = promisify(execFile)

export class TunnelManager {
  private child: ChildProcess | null = null
  private status: TunnelStatus = {
    state: "stopped",
    provider: null,
    publicUrl: null,
    message: "Not started",
    logs: [],
  }

  constructor(private readonly onStatusChanged: (status: TunnelStatus) => void) {}

  getStatus(): TunnelStatus {
    return this.status
  }

  private pushLog(line: string): void {
    const trimmed = line.trim()
    if (!trimmed) return
    this.status = {
      ...this.status,
      logs: [...this.status.logs.slice(-80), trimmed],
    }
    this.onStatusChanged(this.status)
  }

  private setStatus(patch: Partial<TunnelStatus>): void {
    this.status = { ...this.status, ...patch }
    this.onStatusChanged(this.status)
  }

  async detectTailscale(): Promise<{
    installed: boolean
    loggedIn: boolean
    dnsName: string | null
    detail: string
  }> {
    try {
      const { stdout } = await execFileAsync("tailscale", ["status", "--json"], { timeout: 6000 })
      const data = JSON.parse(stdout) as {
        BackendState?: string
        Self?: { DNSName?: string }
      }
      const backend = data.BackendState || "Unknown"
      const rawDns = data.Self?.DNSName ? data.Self.DNSName.replace(/\.$/, "") : null
      const loggedIn = backend === "Running" && Boolean(rawDns)
      return {
        installed: true,
        loggedIn,
        dnsName: rawDns,
        detail: `BackendState: ${backend}${rawDns ? ` (${rawDns})` : ""}`,
      }
    } catch (err) {
      return {
        installed: false,
        loggedIn: false,
        dnsName: null,
        detail: err instanceof Error ? err.message : "tailscale CLI not found",
      }
    }
  }

  async start(cfg: TunnelConfig, port: number): Promise<TunnelStatus> {
    await this.stop()
    this.setStatus({
      state: "starting",
      provider: cfg.provider,
      publicUrl: null,
      message: `Starting ${cfg.provider} tunnel on port ${port}...`,
      logs: [],
    })

    try {
      switch (cfg.provider) {
        case "tailscale":
          return await this.startTailscale(port)
        case "ngrok":
          return await this.startNgrok(cfg, port)
        case "cloudflare":
          return await this.startCloudflareToken(cfg)
        case "cloudflare-quick":
          return await this.startCloudflareQuick(port)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.setStatus({ state: "error", message: msg })
      return this.status
    }
  }

  private async startTailscale(port: number): Promise<TunnelStatus> {
    const info = await this.detectTailscale()
    if (!info.installed) {
      throw new Error("Tailscale CLI not found. Please install Tailscale and sign in.")
    }
    if (!info.loggedIn || !info.dnsName) {
      throw new Error(`Tailscale is not logged in (${info.detail}).`)
    }
    this.pushLog(`Detected Tailscale node: ${info.dnsName}`)
    await execFileAsync("tailscale", ["funnel", "--bg", String(port)], { timeout: 15_000 })
    const publicUrl = `https://${info.dnsName}`
    this.pushLog(`Tailscale Funnel active: ${publicUrl}`)
    this.setStatus({
      state: "running",
      publicUrl,
      message: "Tailscale Funnel active",
    })
    return this.status
  }

  private async startNgrok(cfg: TunnelConfig, port: number): Promise<TunnelStatus> {
    if (cfg.ngrokAuthtoken.trim()) {
      await execFileAsync("ngrok", ["config", "add-authtoken", cfg.ngrokAuthtoken.trim()], {
        timeout: 10_000,
      })
      this.pushLog("Configured ngrok authtoken.")
    }

    const args = ["http"]
    if (cfg.ngrokDomain.trim()) {
      args.push(`--domain=${cfg.ngrokDomain.trim()}`)
    }
    args.push(String(port))

    const child = spawn("ngrok", args, { stdio: ["ignore", "pipe", "pipe"] })
    this.child = child

    child.stdout?.on("data", (d: Buffer) => this.pushLog(d.toString("utf8")))
    child.stderr?.on("data", (d: Buffer) => this.pushLog(d.toString("utf8")))
    child.on("close", (code) => {
      if (this.child === child) {
        this.child = null
        if (this.status.state === "running" || this.status.state === "starting") {
          this.setStatus({ state: "stopped", message: `ngrok exited (code ${code ?? "null"})` })
        }
      }
    })
    child.on("error", (err) => {
      this.setStatus({ state: "error", message: `Failed to start ngrok: ${err.message}` })
    })

    // Poll ngrok local API http://127.0.0.1:4040/api/tunnels
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 500))
      if (!this.child) break
      try {
        const res = await fetch("http://127.0.0.1:4040/api/tunnels")
        if (res.ok) {
          const data = (await res.json()) as { tunnels?: Array<{ public_url?: string }> }
          const httpsUrl = data.tunnels?.find((t) => t.public_url?.startsWith("https://"))?.public_url
            || data.tunnels?.[0]?.public_url
          if (httpsUrl) {
            this.pushLog(`ngrok tunnel online: ${httpsUrl}`)
            this.setStatus({
              state: "running",
              publicUrl: httpsUrl,
              message: "ngrok tunnel active",
            })
            return this.status
          }
        }
      } catch {
        // retry until ngrok API binds
      }
    }

    if (this.status.state === "starting") {
      this.setStatus({ state: "error", message: "Timed out waiting for ngrok local API (127.0.0.1:4040)." })
    }
    return this.status
  }

  private async startCloudflareToken(cfg: TunnelConfig): Promise<TunnelStatus> {
    const token = cfg.cloudflareToken.trim()
    if (!token) throw new Error("Cloudflare Tunnel Token is required.")
    const hostname = cfg.cloudflareHostname.trim()
    if (!hostname) throw new Error("Cloudflare public hostname (e.g. mcp.example.com) is required.")
    const publicUrl = /^https?:\/\//i.test(hostname) ? hostname : `https://${hostname}`

    const child = spawn("cloudflared", ["tunnel", "run", "--token", token], {
      stdio: ["ignore", "pipe", "pipe"],
    })
    this.child = child

    return await new Promise<TunnelStatus>((resolve) => {
      let settled = false
      const finish = (st: TunnelStatus) => {
        if (!settled) {
          settled = true
          resolve(st)
        }
      }

      const timer = setTimeout(() => {
        if (this.status.state === "starting") {
          this.setStatus({
            state: "running",
            publicUrl,
            message: "Cloudflare Tunnel running (check logs for connection status)",
          })
          finish(this.status)
        }
      }, 12_000)

      const onData = (buf: Buffer) => {
        const text = buf.toString("utf8")
        this.pushLog(text)
        if (/Registered tunnel connection|Connection .* registered/i.test(text)) {
          clearTimeout(timer)
          this.setStatus({
            state: "running",
            publicUrl,
            message: "Cloudflare Tunnel connected",
          })
          finish(this.status)
        }
      }

      child.stdout?.on("data", onData)
      child.stderr?.on("data", onData)
      child.on("error", (err) => {
        clearTimeout(timer)
        this.setStatus({ state: "error", message: `Failed to start cloudflared: ${err.message}` })
        finish(this.status)
      })
      child.on("close", (code) => {
        clearTimeout(timer)
        if (this.child === child) this.child = null
        this.setStatus({ state: "stopped", message: `cloudflared exited (${code ?? "null"})` })
        finish(this.status)
      })
    })
  }

  private async startCloudflareQuick(port: number): Promise<TunnelStatus> {
    const child = spawn("cloudflared", ["tunnel", "--url", `http://127.0.0.1:${port}`], {
      stdio: ["ignore", "pipe", "pipe"],
    })
    this.child = child

    return await new Promise<TunnelStatus>((resolve) => {
      let settled = false
      const finish = (st: TunnelStatus) => {
        if (!settled) {
          settled = true
          resolve(st)
        }
      }

      const timer = setTimeout(() => {
        if (this.status.state === "starting") {
          this.setStatus({ state: "error", message: "Timed out waiting for trycloudflare.com URL." })
          finish(this.status)
        }
      }, 20_000)

      const onData = (buf: Buffer) => {
        const text = buf.toString("utf8")
        this.pushLog(text)
        const match = /https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/.exec(text)
        if (match?.[0]) {
          clearTimeout(timer)
          this.setStatus({
            state: "running",
            publicUrl: match[0],
            message: "Cloudflare Quick Tunnel active",
          })
          finish(this.status)
        }
      }

      child.stdout?.on("data", onData)
      child.stderr?.on("data", onData)
      child.on("error", (err) => {
        clearTimeout(timer)
        this.setStatus({ state: "error", message: `Failed to start cloudflared: ${err.message}` })
        finish(this.status)
      })
      child.on("close", (code) => {
        clearTimeout(timer)
        if (this.child === child) this.child = null
        if (this.status.state !== "error") {
          this.setStatus({ state: "stopped", message: `cloudflared exited (${code ?? "null"})` })
        }
        finish(this.status)
      })
    })
  }

  async stop(): Promise<TunnelStatus> {
    if (this.status.provider === "tailscale" && this.status.state === "running") {
      await execFileAsync("tailscale", ["funnel", "--bg", "off"], { timeout: 6000 }).catch(() => undefined)
    }
    if (this.child) {
      try {
        this.child.kill()
      } catch {
        // ignore
      }
      this.child = null
    }
    this.setStatus({
      state: "stopped",
      publicUrl: null,
      message: "Stopped",
    })
    return this.status
  }
}
