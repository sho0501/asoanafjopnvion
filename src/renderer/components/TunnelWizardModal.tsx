import { createEffect, createMemo, createSignal, For, Show } from "solid-js"
import type { AppState, TunnelProvider, TunnelStatus } from "../../shared/types"
import { IconCopy } from "./Icons"

interface TunnelWizardModalProps {
  open: boolean
  state: AppState
  tunnelStatus: TunnelStatus
  onClose: () => void
}

type TargetAiOption = "muse" | "dots" | "duet" | "grokbot" | "gemini-task" | "generic"

const PROVIDERS: Array<{ id: TunnelProvider; title: string; subtitle: string }> = [
  { id: "tailscale", title: "Tailscale Funnel", subtitle: "Fixed *.ts.net HTTPS URL via tailscale CLI" },
  { id: "ngrok", title: "ngrok", subtitle: "Static *.ngrok-free.app domain + Authtoken" },
  { id: "cloudflare", title: "Cloudflare Tunnel", subtitle: "Custom domain via cloudflared tunnel token" },
  { id: "cloudflare-quick", title: "Cloudflare Quick Tunnel", subtitle: "Account-free trycloudflare.com URL" },
]

export function TunnelWizardModal(props: TunnelWizardModalProps) {
  const [provider, setProvider] = createSignal<TunnelProvider>(props.state.tunnel.provider)
  const [ngrokAuthtoken, setNgrokAuthtoken] = createSignal(props.state.tunnel.ngrokAuthtoken)
  const [ngrokDomain, setNgrokDomain] = createSignal(props.state.tunnel.ngrokDomain)
  const [cfToken, setCfToken] = createSignal(props.state.tunnel.cloudflareToken)
  const [cfHostname, setCfHostname] = createSignal(props.state.tunnel.cloudflareHostname)

  const [tsInfo, setTsInfo] = createSignal<{
    installed: boolean
    loggedIn: boolean
    dnsName: string | null
    detail: string
  } | null>(null)
  const [targetAi, setTargetAi] = createSignal<TargetAiOption>("muse")
  const [copiedLabel, setCopiedLabel] = createSignal<string | null>(null)

  createEffect(() => {
    if (props.open) {
      setProvider(props.state.tunnel.provider)
      setNgrokAuthtoken(props.state.tunnel.ngrokAuthtoken)
      setNgrokDomain(props.state.tunnel.ngrokDomain)
      setCfToken(props.state.tunnel.cloudflareToken)
      setCfHostname(props.state.tunnel.cloudflareHostname)
      if (props.state.tunnel.provider === "tailscale") {
        void window.desktopAPI.detectTailscale().then(setTsInfo)
      }
    }
  })

  const saveConfig = async () => {
    await window.desktopAPI.updateTunnelConfig({
      provider: provider(),
      ngrokAuthtoken: ngrokAuthtoken(),
      ngrokDomain: ngrokDomain(),
      cloudflareToken: cfToken(),
      cloudflareHostname: cfHostname(),
      wizardCompleted: true,
    })
  }

  const handleStart = async () => {
    await saveConfig()
    await window.desktopAPI.startTunnel()
  }

  const handleSkipOrClose = async () => {
    if (!props.state.tunnel.wizardCompleted) {
      await window.desktopAPI.updateTunnelConfig({ wizardCompleted: true })
    }
    props.onClose()
  }

  const copyField = async (label: string, value: string) => {
    await window.desktopAPI.copyText(value)
    setCopiedLabel(label)
    setTimeout(() => {
      if (copiedLabel() === label) setCopiedLabel(null)
    }, 1800)
  }

  const connectionGuide = createMemo(() => {
    const baseUrl =
      props.tunnelStatus.publicUrl?.replace(/\/$/, "") || `http://127.0.0.1:${props.state.mcp.port}`
    const token = props.state.mcp.token
    const streamableUrl = `${baseUrl}/mcp`
    const sseUrl = `${baseUrl}/sse`
    const pathTokenUrl = `${baseUrl}/mcp/${token}`

    switch (targetAi()) {
      case "muse":
        return {
          transport: "Streamable HTTP or OAuth 2.0",
          primaryUrl: streamableUrl,
          altUrl: props.state.mcp.enablePathToken ? pathTokenUrl : sseUrl,
          authHeader: `Bearer ${token}`,
          note: "Supports Bearer token, auto-approved OAuth 2.0, or URL-path token if headers are omitted.",
        }
      case "dots":
        return {
          transport: "Streamable HTTP + Bearer / OAuth",
          primaryUrl: streamableUrl,
          altUrl: sseUrl,
          authHeader: `Bearer ${token}`,
          note: "Paste Streamable HTTP URL and Authorization Bearer token (or use OAuth auto-approve).",
        }
      case "duet":
        return {
          transport: "Streamable HTTP / Legacy SSE",
          primaryUrl: streamableUrl,
          altUrl: sseUrl,
          authHeader: `Bearer ${token}`,
          note: "Use /mcp (Streamable HTTP) or /sse (Legacy SSE) with Bearer token.",
        }
      case "grokbot":
        return {
          transport: "Streamable HTTP + URL Path Token / Bearer",
          primaryUrl: props.state.mcp.enablePathToken ? pathTokenUrl : streamableUrl,
          altUrl: streamableUrl,
          authHeader: `Bearer ${token}`,
          note: "If custom headers are unavailable, use the URL-path token endpoint.",
        }
      case "gemini-task":
        return {
          transport: "Streamable HTTP / OAuth 2.0",
          primaryUrl: streamableUrl,
          altUrl: sseUrl,
          authHeader: `Bearer ${token}`,
          note: "Supports Streamable HTTP (/mcp) with Bearer auth or local OAuth 2.0 discovery.",
        }
      default:
        return {
          transport: "Streamable HTTP (/mcp) & Legacy SSE (/sse)",
          primaryUrl: streamableUrl,
          altUrl: sseUrl,
          authHeader: `Bearer ${token}`,
          note: "Compatible with any remote MCP client supporting Streamable HTTP or SSE.",
        }
    }
  })

  if (!props.open) return null

  return (
    <div class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div class="w-full max-w-3xl max-h-[88vh] bg-[#1c1c1c] border border-[#323232] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div class="px-4 py-3 border-b border-[#282828] bg-[#161616] flex items-center justify-between">
          <div>
            <div class="text-sm font-semibold text-[#ededed]">Remote MCP HTTPS Tunnel Wizard</div>
            <div class="text-[11px] text-[#8a8a8a]">
              Expose local MCP server (port {props.state.mcp.port}) over HTTPS for Web AI tools
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSkipOrClose()}
            class="px-2.5 py-1 rounded bg-[#262626] hover:bg-[#323232] text-xs text-[#ededed] cursor-pointer"
          >
            {props.state.tunnel.wizardCompleted ? "Close" : "Skip for Now"}
          </button>
        </div>

        <div class="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Provider cards */}
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <For each={PROVIDERS}>
              {(item) => (
                <button
                  type="button"
                  onClick={() => {
                    setProvider(item.id)
                    if (item.id === "tailscale") {
                      void window.desktopAPI.detectTailscale().then(setTsInfo)
                    }
                  }}
                  class={`p-3 rounded border text-left transition-colors cursor-pointer ${
                    provider() === item.id
                      ? "bg-[#fab283]/10 border-[#fab283] text-[#ededed]"
                      : "bg-[#161616] border-[#282828] text-[#a0a0a0] hover:border-[#383838]"
                  }`}
                >
                  <div class="text-xs font-semibold text-[#ededed]">{item.title}</div>
                  <div class="text-[11px] text-[#8a8a8a] mt-0.5">{item.subtitle}</div>
                </button>
              )}
            </For>
          </div>

          {/* Provider specific config */}
          <div class="p-3.5 rounded bg-[#161616] border border-[#282828] space-y-3">
            <Show when={provider() === "tailscale"}>
              <div class="flex items-center justify-between gap-2">
                <div class="text-xs text-[#d0d0d0]">
                  Runs <code class="oc-mono text-[#fab283]">tailscale funnel --bg {props.state.mcp.port}</code>
                </div>
                <button
                  type="button"
                  onClick={() => void window.desktopAPI.detectTailscale().then(setTsInfo)}
                  class="px-2.5 py-1 rounded bg-[#232323] hover:bg-[#2d2d2d] text-xs text-[#ededed] cursor-pointer"
                >
                  Detect Tailscale Status
                </button>
              </div>
              <Show when={tsInfo()}>
                {(info) => (
                  <div class="p-2.5 rounded bg-[#121212] border border-[#282828] text-xs space-y-1">
                    <div>
                      Installed:{" "}
                      <span class={info().installed ? "text-[#12c905]" : "text-[#fc533a]"}>
                        {info().installed ? "Yes" : "No"}
                      </span>{" "}
                      | Logged In:{" "}
                      <span class={info().loggedIn ? "text-[#12c905]" : "text-[#fc533a]"}>
                        {info().loggedIn ? "Yes" : "No"}
                      </span>
                    </div>
                    <div class="text-[11px] text-[#8a8a8a] oc-mono">{info().detail}</div>
                  </div>
                )}
              </Show>
            </Show>

            <Show when={provider() === "ngrok"}>
              <div class="space-y-2.5">
                <div>
                  <label class="block text-[11px] text-[#a0a0a0] mb-1">ngrok Authtoken</label>
                  <input
                    type="password"
                    value={ngrokAuthtoken()}
                    onInput={(e) => setNgrokAuthtoken(e.currentTarget.value)}
                    placeholder="2abc..."
                    class="w-full bg-[#121212] border border-[#303030] rounded px-2.5 py-1.5 text-xs text-[#ededed] oc-mono"
                  />
                </div>
                <div>
                  <label class="block text-[11px] text-[#a0a0a0] mb-1">
                    Static Domain (optional, e.g. my-app.ngrok-free.app)
                  </label>
                  <input
                    type="text"
                    value={ngrokDomain()}
                    onInput={(e) => setNgrokDomain(e.currentTarget.value)}
                    placeholder="your-static-domain.ngrok-free.app"
                    class="w-full bg-[#121212] border border-[#303030] rounded px-2.5 py-1.5 text-xs text-[#ededed] oc-mono"
                  />
                </div>
              </div>
            </Show>

            <Show when={provider() === "cloudflare"}>
              <div class="space-y-2.5">
                <div>
                  <label class="block text-[11px] text-[#a0a0a0] mb-1">Cloudflare Tunnel Token</label>
                  <input
                    type="password"
                    value={cfToken()}
                    onInput={(e) => setCfToken(e.currentTarget.value)}
                    placeholder="eyJhIjoi..."
                    class="w-full bg-[#121212] border border-[#303030] rounded px-2.5 py-1.5 text-xs text-[#ededed] oc-mono"
                  />
                </div>
                <div>
                  <label class="block text-[11px] text-[#a0a0a0] mb-1">
                    Public Hostname (configured in Cloudflare Zero Trust)
                  </label>
                  <input
                    type="text"
                    value={cfHostname()}
                    onInput={(e) => setCfHostname(e.currentTarget.value)}
                    placeholder="mcp.yourdomain.com"
                    class="w-full bg-[#121212] border border-[#303030] rounded px-2.5 py-1.5 text-xs text-[#ededed] oc-mono"
                  />
                </div>
              </div>
            </Show>

            <Show when={provider() === "cloudflare-quick"}>
              <div class="text-xs text-[#a0a0a0]">
                Starts an ephemeral <code class="oc-mono text-[#fab283]">trycloudflare.com</code> HTTPS
                tunnel with zero account setup:
                <code class="block mt-1 oc-mono text-[11px] text-[#ededed]">
                  cloudflared tunnel --url http://127.0.0.1:{props.state.mcp.port}
                </code>
              </div>
            </Show>

            <div class="flex items-center justify-between pt-1">
              <div class="text-xs">
                Status:{" "}
                <span
                  class={
                    props.tunnelStatus.state === "running"
                      ? "text-[#12c905] font-medium"
                      : props.tunnelStatus.state === "error"
                        ? "text-[#fc533a] font-medium"
                        : "text-[#a0a0a0]"
                  }
                >
                  {props.tunnelStatus.message}
                </span>
              </div>
              <div class="flex items-center gap-2">
                <Show when={props.tunnelStatus.state === "running" || props.tunnelStatus.state === "starting"}>
                  <button
                    type="button"
                    onClick={() => void window.desktopAPI.stopTunnel()}
                    class="px-3 py-1.5 rounded bg-[#2a1816] border border-[#fc533a]/40 text-xs text-[#fc533a] cursor-pointer"
                  >
                    Stop Tunnel
                  </button>
                </Show>
                <button
                  type="button"
                  onClick={() => void handleStart()}
                  class="px-3.5 py-1.5 rounded bg-[#fab283] text-[#141414] font-semibold text-xs cursor-pointer hover:opacity-90"
                >
                  {props.tunnelStatus.state === "running" ? "Restart Tunnel" : "Start Tunnel"}
                </button>
              </div>
            </div>
          </div>

          {/* 1-Click AI Connection Copier */}
          <div class="p-3.5 rounded bg-[#161616] border border-[#282828] space-y-3">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-semibold text-[#ededed]">
                Connect Web AI Service (1-Click Copy)
              </span>
              <select
                value={targetAi()}
                onChange={(e) => setTargetAi(e.currentTarget.value as TargetAiOption)}
                class="bg-[#232323] border border-[#343434] rounded px-2.5 py-1 text-xs text-[#ededed]"
              >
                <option value="muse">Muse.ai</option>
                <option value="dots">Dots</option>
                <option value="duet">Duet</option>
                <option value="grokbot">Grokbot</option>
                <option value="gemini-task">Gemini Task</option>
                <option value="generic">Generic MCP Client</option>
              </select>
            </div>

            <div class="text-[11px] text-[#8a8a8a]">{connectionGuide().note}</div>

            <div class="space-y-2">
              <div class="flex items-center gap-2">
                <span class="w-28 shrink-0 text-[11px] text-[#a0a0a0]">Primary MCP URL:</span>
                <code class="flex-1 px-2 py-1 rounded bg-[#121212] border border-[#282828] text-[11px] oc-mono text-[#fab283] truncate">
                  {connectionGuide().primaryUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void copyField("primary", connectionGuide().primaryUrl)}
                  class="flex items-center gap-1 px-2 py-1 rounded bg-[#232323] hover:bg-[#2d2d2d] text-[11px] text-[#ededed] cursor-pointer"
                >
                  <IconCopy class="w-3 h-3" />
                  <span>{copiedLabel() === "primary" ? "Copied" : "Copy"}</span>
                </button>
              </div>

              <div class="flex items-center gap-2">
                <span class="w-28 shrink-0 text-[11px] text-[#a0a0a0]">Alt / SSE URL:</span>
                <code class="flex-1 px-2 py-1 rounded bg-[#121212] border border-[#282828] text-[11px] oc-mono text-[#d0d0d0] truncate">
                  {connectionGuide().altUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void copyField("alt", connectionGuide().altUrl)}
                  class="flex items-center gap-1 px-2 py-1 rounded bg-[#232323] hover:bg-[#2d2d2d] text-[11px] text-[#ededed] cursor-pointer"
                >
                  <IconCopy class="w-3 h-3" />
                  <span>{copiedLabel() === "alt" ? "Copied" : "Copy"}</span>
                </button>
              </div>

              <div class="flex items-center gap-2">
                <span class="w-28 shrink-0 text-[11px] text-[#a0a0a0]">Auth Header:</span>
                <code class="flex-1 px-2 py-1 rounded bg-[#121212] border border-[#282828] text-[11px] oc-mono text-[#d0d0d0] truncate">
                  Authorization: {connectionGuide().authHeader}
                </code>
                <button
                  type="button"
                  onClick={() => void copyField("auth", connectionGuide().authHeader)}
                  class="flex items-center gap-1 px-2 py-1 rounded bg-[#232323] hover:bg-[#2d2d2d] text-[11px] text-[#ededed] cursor-pointer"
                >
                  <IconCopy class="w-3 h-3" />
                  <span>{copiedLabel() === "auth" ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>
          </div>

          <Show when={props.tunnelStatus.logs.length > 0}>
            <div class="p-2.5 rounded bg-[#121212] border border-[#282828] max-h-28 overflow-y-auto oc-mono text-[11px] text-[#8a8a8a] space-y-0.5">
              <For each={props.tunnelStatus.logs}>
                {(line) => <div class="truncate">{line}</div>}
              </For>
            </div>
          </Show>
        </div>
      </div>
    </div>
  )
}
