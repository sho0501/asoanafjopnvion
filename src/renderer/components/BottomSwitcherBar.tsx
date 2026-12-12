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
    <footer class="h-10 shrink-0 px-3 border-t border-[#282828] bg-[#161616] flex items-center justify-between gap-3 select-none">
      {/* Left: OpenCode Bottom Model Selector repurposed as Web AI Switcher */}
      <div class="flex items-center gap-2">
        <span class="text-[11px] uppercase tracking-wider text-[#707070] font-medium">Web AI</span>
        <select
          value={props.activeSiteId}
          onChange={(e) => props.onSelectSite(e.currentTarget.value)}
          class="bg-[#232323] hover:bg-[#2a2a2a] text-[#ededed] border border-[#343434] rounded px-2.5 py-1 text-[12px] font-medium focus:outline-none focus:border-[#fab283] cursor-pointer"
        >
          <For each={props.sites}>
            {(site) => <option value={site.id}>{site.name}</option>}
          </For>
        </select>

        <button
          type="button"
          onClick={() => props.onToggleSiteCss(props.activeSiteId, !currentCssEnabled())}
          title="Toggle Stylus-style OpenCode Dark CSS injection for current AI site"
          class={`px-2 py-1 rounded text-[11px] border transition-colors cursor-pointer ${
            currentCssEnabled()
              ? "bg-[#fab283]/15 border-[#fab283]/40 text-[#fab283]"
              : "bg-[#232323] border-[#303030] text-[#8a8a8a]"
          }`}
        >
          Dark CSS: {currentCssEnabled() ? "ON" : "OFF"}
        </button>

        <button
          type="button"
          onClick={() => props.onOpenSettings("sites")}
          class="px-2 py-1 rounded text-[11px] bg-[#202020] hover:bg-[#282828] border border-[#2e2e2e] text-[#a0a0a0] hover:text-[#ededed] cursor-pointer"
        >
          + Custom URL
        </button>
      </div>

      {/* Right: MCP + Tunnel Quick Status */}
      <div class="flex items-center gap-2">
        <button
          type="button"
          onClick={() => props.onOpenSettings("mcp")}
          class="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#202020] hover:bg-[#282828] border border-[#2e2e2e] text-[11.5px] text-[#d0d0d0] cursor-pointer"
        >
          <span
            class={`w-2 h-2 rounded-full ${
              props.mcpStatus.running ? "bg-[#12c905]" : "bg-[#707070]"
            }`}
          />
          <span>MCP :{props.mcpStatus.port}</span>
        </button>

        <button
          type="button"
          onClick={props.onOpenTunnelWizard}
          class="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#202020] hover:bg-[#282828] border border-[#2e2e2e] text-[11.5px] text-[#d0d0d0] cursor-pointer"
        >
          <span
            class={`w-2 h-2 rounded-full ${
              props.tunnelStatus.state === "running"
                ? "bg-[#12c905]"
                : props.tunnelStatus.state === "starting"
                  ? "bg-[#fcd53a]"
                  : "bg-[#707070]"
            }`}
          />
          <span>
            {props.tunnelStatus.state === "running" && props.tunnelStatus.publicUrl
              ? `Tunnel: ${props.tunnelStatus.provider}`
              : "Setup Tunnel"}
          </span>
        </button>
      </div>
    </footer>
  )
}
