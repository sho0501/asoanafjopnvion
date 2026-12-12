import { For } from "solid-js"
import type { McpServerStatus, SiteCssConfig, TunnelStatus, WebAiSite } from "../../shared/types"

interface BottomSwitcherBarProps {
  sites: WebAiSite[]
  activeSiteId: string
  siteCss: Record<string, SiteCssConfig>
  mcpStatus: McpServerStatus
  tunnelStatus: TunnelStatus
  onSelectSite: (siteId: string) => void
  onToggleSiteCss: (siteId: string, enabled: boolean) => void
  onOpenSettings: (tab?: "css" | "sites" | "mcp") => void
  onOpenTunnelWizard: () => void
}

export function BottomSwitcherBar(props: BottomSwitcherBarProps) {
  const currentCssEnabled = () => props.siteCss[props.activeSiteId]?.enabled ?? true

  return (
    <footer class="h-10 shrink-0 px-3 border-t border-[#1f1f1f] bg-[#161616] flex items-center justify-between gap-2 select-none">
      {/* Left: OpenCode Bottom Model Selector repurposed as Web AI Switcher */}
      <div class="flex items-center gap-1.5">
        <select
          value={props.activeSiteId}
          onChange={(e) => props.onSelectSite(e.currentTarget.value)}
          class="bg-[#1f1f1f] hover:bg-[#262626] text-[#ededed] border border-[#2c2c2c] rounded-md px-2.5 py-1 text-[12px] font-medium focus:outline-none focus:border-[#444444] cursor-pointer"
        >
          <For each={props.sites}>
            {(site) => <option value={site.id}>{site.name}</option>}
          </For>
        </select>

        <button
          type="button"
          onClick={() => props.onToggleSiteCss(props.activeSiteId, !currentCssEnabled())}
          title="Stylus方式 OpenCodeダークCSSのON/OFF"
          class={`px-2 py-1 rounded-md text-[11px] border transition-colors cursor-pointer ${
            currentCssEnabled()
              ? "bg-[#fab283]/12 border-[#fab283]/35 text-[#fab283]"
              : "bg-[#1f1f1f] border-[#2c2c2c] text-[#8a8a8a]"
          }`}
        >
          Dark CSS: {currentCssEnabled() ? "ON" : "OFF"}
        </button>

        <button
          type="button"
          onClick={() => props.onOpenSettings("sites")}
          class="px-2 py-1 rounded-md text-[11px] bg-[#1b1b1b] hover:bg-[#242424] border border-[#282828] text-[#9a9a9a] hover:text-[#ededed] cursor-pointer"
        >
          + Custom URL
        </button>
      </div>

      {/* Right: MCP + Tunnel Quick Status */}
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => props.onOpenSettings("mcp")}
          class="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1b1b1b] hover:bg-[#242424] border border-[#282828] text-[11.5px] text-[#d0d0d0] cursor-pointer"
        >
          <span
            class={`w-1.5 h-1.5 rounded-full ${
              props.mcpStatus.running ? "bg-[#12c905]" : "bg-[#666666]"
            }`}
          />
          <span>MCP :{props.mcpStatus.port}</span>
        </button>

        <button
          type="button"
          onClick={props.onOpenTunnelWizard}
          class="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1b1b1b] hover:bg-[#242424] border border-[#282828] text-[11.5px] text-[#d0d0d0] cursor-pointer"
        >
          <span
            class={`w-1.5 h-1.5 rounded-full ${
              props.tunnelStatus.state === "running"
                ? "bg-[#12c905]"
                : props.tunnelStatus.state === "starting"
                  ? "bg-[#fcd53a]"
                  : "bg-[#666666]"
            }`}
          />
          <span>
            {props.tunnelStatus.state === "running" && props.tunnelStatus.publicUrl
              ? `Tunnel: ${props.tunnelStatus.provider}`
              : "トンネル設定"}
          </span>
        </button>
      </div>
    </footer>
  )
}
