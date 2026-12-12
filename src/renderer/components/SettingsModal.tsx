import { createEffect, createSignal, For, Show } from "solid-js"
import type { AppState, McpToolCategory, WebAiSite } from "../../shared/types"
import { IconCopy, IconTrash } from "./Icons"

export type SettingsTab = "css" | "sites" | "mcp"

interface SettingsModalProps {
  open: boolean
  initialTab: SettingsTab
  state: AppState
  sites: WebAiSite[]
  onClose: () => void
}

const TOOL_CATEGORIES: { key: McpToolCategory; label: string; desc: string }[] = [
  { key: "files", label: "Files", desc: "read_file, write_file, edit_file, list_dir" },
  { key: "search", label: "Search", desc: "grep_search, glob_files (.gitignore aware)" },
  { key: "shell", label: "Shell", desc: "bash_exec, process_status" },
  { key: "lsp", label: "LSP", desc: "lsp_diagnostics, lsp_definition, lsp_references" },
  { key: "browser", label: "Preview Browser", desc: "browser_open, click, type, snapshot, console_logs" },
  { key: "git", label: "Git & Safety", desc: "git_status, git_diff, workspace_checkpoint" },
  { key: "handoff", label: "Handoff Memory", desc: "save_handoff, load_handoff (.ai-context/handoff.md)" },
]

export function SettingsModal(props: SettingsModalProps) {
  const [tab, setTab] = createSignal<SettingsTab>(props.initialTab)
  const [selectedSiteId, setSelectedSiteId] = createSignal(props.state.activeSiteId)
  const [builtinCss, setBuiltinCss] = createSignal("")
  const [customCss, setCustomCss] = createSignal("")
  const [cssEnabled, setCssEnabled] = createSignal(true)

  const [newSiteName, setNewSiteName] = createSignal("")
  const [newSiteUrl, setNewSiteUrl] = createSignal("")

  createEffect(() => {
    if (props.open) {
      setTab(props.initialTab)
      setSelectedSiteId(props.state.activeSiteId)
    }
  })

  createEffect(() => {
    const sid = selectedSiteId()
    const cfg = props.state.siteCss[sid] ?? { enabled: true, customCss: "" }
    setCssEnabled(cfg.enabled)
    setCustomCss(cfg.customCss)
    void window.desktopAPI.getBuiltinSiteCss(sid).then(setBuiltinCss)
  })

  if (!props.open) return null

  return (
    <div class="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div class="w-full max-w-3xl max-h-[85vh] bg-[#1c1c1c] border border-[#323232] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div class="px-4 py-3 border-b border-[#282828] flex items-center justify-between bg-[#161616]">
          <div class="flex items-center gap-2">
            <span class="font-semibold text-[#ededed]">Settings</span>
            <div class="flex items-center gap-1 ml-4">
              <button
                type="button"
                onClick={() => setTab("css")}
                class={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                  tab() === "css" ? "bg-[#2a2a2a] text-[#ededed]" : "text-[#8a8a8a] hover:text-[#ededed]"
                }`}
              >
                Site CSS Styles
              </button>
              <button
                type="button"
                onClick={() => setTab("sites")}
                class={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                  tab() === "sites" ? "bg-[#2a2a2a] text-[#ededed]" : "text-[#8a8a8a] hover:text-[#ededed]"
                }`}
              >
                Web AI Sites
              </button>
              <button
                type="button"
                onClick={() => setTab("mcp")}
                class={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                  tab() === "mcp" ? "bg-[#2a2a2a] text-[#ededed]" : "text-[#8a8a8a] hover:text-[#ededed]"
                }`}
              >
                MCP Server & Tools
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={props.onClose}
            class="px-2.5 py-1 rounded bg-[#262626] hover:bg-[#303030] text-xs text-[#ededed] cursor-pointer"
          >
            Close
          </button>
        </div>

        {/* Body */}
        <div class="flex-1 overflow-y-auto p-4 space-y-4">
          <Show when={tab() === "css"}>
            <div class="space-y-3">
              <div class="flex items-center justify-between gap-3">
                <div class="flex items-center gap-2">
                  <label class="text-xs text-[#a0a0a0]">Target Site:</label>
                  <select
                    value={selectedSiteId()}
                    onChange={(e) => setSelectedSiteId(e.currentTarget.value)}
                    class="bg-[#232323] border border-[#343434] rounded px-2.5 py-1 text-xs text-[#ededed]"
                  >
                    <For each={props.sites}>
                      {(s) => <option value={s.id}>{s.name}</option>}
                    </For>
                  </select>
                </div>
                <label class="flex items-center gap-2 text-xs text-[#ededed] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cssEnabled()}
                    onChange={(e) => {
                      const next = e.currentTarget.checked
                      setCssEnabled(next)
                      void window.desktopAPI.updateSiteCss(selectedSiteId(), {
                        enabled: next,
                        customCss: customCss(),
                      })
                    }}
                  />
                  <span>Enable Built-in Dark Theme CSS</span>
                </label>
              </div>

              <div>
                <div class="text-[11px] text-[#8a8a8a] mb-1">
                  Built-in Stylesheet (`src/site-styles/{selectedSiteId()}.css`)
                </div>
                <pre class="p-2.5 rounded bg-[#141414] border border-[#282828] text-[11px] text-[#9a9a9a] oc-mono max-h-36 overflow-auto">
                  {builtinCss()}
                </pre>
              </div>

              <div>
                <div class="text-[11px] text-[#8a8a8a] mb-1">User Custom CSS Override</div>
                <textarea
                  value={customCss()}
                  onInput={(e) => setCustomCss(e.currentTarget.value)}
                  rows={7}
                  placeholder="/* Optional custom CSS injected via webContents.insertCSS() */"
                  class="w-full p-2.5 rounded bg-[#141414] border border-[#303030] text-[12px] text-[#ededed] oc-mono focus:outline-none focus:border-[#fab283]"
                />
              </div>

              <div class="flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    void window.desktopAPI.updateSiteCss(selectedSiteId(), {
                      enabled: cssEnabled(),
                      customCss: customCss(),
                    })
                  }
                  class="px-3 py-1.5 rounded bg-[#fab283] text-[#141414] font-semibold text-xs cursor-pointer hover:opacity-90"
                >
                  Apply & Save CSS
                </button>
              </div>
            </div>
          </Show>

          <Show when={tab() === "sites"}>
            <div class="space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!newSiteName().trim() || !newSiteUrl().trim()) return
                  void window.desktopAPI.addCustomSite(newSiteName(), newSiteUrl())
                  setNewSiteName("")
                  setNewSiteUrl("")
                }}
                class="p-3 rounded bg-[#161616] border border-[#282828] flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={newSiteName()}
                  onInput={(e) => setNewSiteName(e.currentTarget.value)}
                  placeholder="Site Name (e.g. Claude)"
                  class="flex-1 min-w-[140px] bg-[#1c1c1c] border border-[#303030] rounded px-2.5 py-1.5 text-xs text-[#ededed]"
                />
                <input
                  type="text"
                  value={newSiteUrl()}
                  onInput={(e) => setNewSiteUrl(e.currentTarget.value)}
                  placeholder="https://..."
                  class="flex-[2] min-w-[200px] bg-[#1c1c1c] border border-[#303030] rounded px-2.5 py-1.5 text-xs text-[#ededed] oc-mono"
                />
                <button
                  type="submit"
                  class="px-3 py-1.5 rounded bg-[#fab283] text-[#141414] font-semibold text-xs cursor-pointer"
                >
                  Add Site
                </button>
              </form>

              <div class="space-y-1.5">
                <For each={props.sites}>
                  {(site) => (
                    <div class="px-3 py-2 rounded bg-[#161616] border border-[#282828] flex items-center justify-between gap-3">
                      <div class="min-w-0">
                        <div class="text-xs font-medium text-[#ededed]">
                          {site.name}{" "}
                          <span class="text-[10px] text-[#707070] oc-mono">
                            (partition: persist:ai-{site.id})
                          </span>
                        </div>
                        <div class="text-[11px] text-[#8a8a8a] oc-mono truncate">{site.url}</div>
                      </div>
                      <Show when={site.isCustom}>
                        <button
                          type="button"
                          onClick={() => void window.desktopAPI.removeCustomSite(site.id)}
                          class="p-1.5 rounded hover:bg-[#282828] text-[#8a8a8a] hover:text-[#fc533a] cursor-pointer"
                        >
                          <IconTrash class="w-3.5 h-3.5" />
                        </button>
                      </Show>
                    </div>
                  )}
                </For>
              </div>
            </div>
          </Show>

          <Show when={tab() === "mcp"}>
            <div class="space-y-4">
              <div class="p-3 rounded bg-[#161616] border border-[#282828] space-y-2.5">
                <div class="flex items-center justify-between">
                  <span class="text-xs font-medium text-[#ededed]">Local Remote MCP Server</span>
                  <label class="flex items-center gap-2 text-xs text-[#ededed] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={props.state.mcp.enabled}
                      onChange={(e) =>
                        void window.desktopAPI.updateMcpConfig({ enabled: e.currentTarget.checked })
                      }
                    />
                    <span>Enabled (Port {props.state.mcp.port})</span>
                  </label>
                </div>

                <div class="flex items-center gap-2">
                  <span class="text-[11px] text-[#8a8a8a] w-24 shrink-0">Bearer Token:</span>
                  <code class="flex-1 px-2 py-1 rounded bg-[#121212] border border-[#282828] text-[11px] oc-mono text-[#fab283] truncate">
                    {props.state.mcp.token}
                  </code>
                  <button
                    type="button"
                    onClick={() => void window.desktopAPI.copyText(props.state.mcp.token)}
                    class="p-1.5 rounded bg-[#232323] hover:bg-[#2d2d2d] text-[#ededed] cursor-pointer"
                    title="Copy token"
                  >
                    <IconCopy class="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void window.desktopAPI.regenerateMcpToken()}
                    class="px-2 py-1 rounded bg-[#232323] hover:bg-[#2d2d2d] text-[11px] text-[#ededed] cursor-pointer"
                  >
                    Regenerate
                  </button>
                </div>

                <div class="flex flex-wrap gap-4 pt-1 text-xs text-[#d0d0d0]">
                  <label class="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={props.state.mcp.enableOAuth}
                      onChange={(e) =>
                        void window.desktopAPI.updateMcpConfig({ enableOAuth: e.currentTarget.checked })
                      }
                    />
                    <span>Enable Local OAuth 2.0 Auto-Approve</span>
                  </label>
                  <label class="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={props.state.mcp.enablePathToken}
                      onChange={(e) =>
                        void window.desktopAPI.updateMcpConfig({ enablePathToken: e.currentTarget.checked })
                      }
                    />
                    <span>Enable URL Path Token (`/mcp/&lt;token&gt;`)</span>
                  </label>
                </div>
              </div>

              <div class="space-y-2">
                <div class="text-xs font-medium text-[#ededed]">Tool Categories</div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <For each={TOOL_CATEGORIES}>
                    {(cat) => (
                      <label class="p-2.5 rounded bg-[#161616] border border-[#282828] flex items-start gap-2.5 cursor-pointer hover:border-[#363636]">
                        <input
                          type="checkbox"
                          class="mt-0.5"
                          checked={props.state.mcp.categories[cat.key]}
                          onChange={(e) =>
                            void window.desktopAPI.updateMcpConfig({
                              categories: {
                                ...props.state.mcp.categories,
                                [cat.key]: e.currentTarget.checked,
                              },
                            })
                          }
                        />
                        <div>
                          <div class="text-xs font-medium text-[#ededed]">{cat.label}</div>
                          <div class="text-[11px] text-[#707070] oc-mono">{cat.desc}</div>
                        </div>
                      </label>
                    )}
                  </For>
                </div>
              </div>
            </div>
          </Show>
        </div>
      </div>
    </div>
  )
}
