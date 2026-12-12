import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js"
import {
  DEFAULT_WEB_AI_SITES,
  type AppState,
  type ApprovalRequest,
  type McpServerStatus,
  type PreviewConsoleEntry,
  type TerminalOutputEvent,
  type TunnelStatus,
  type ViewBounds,
  type WebViewStateEvent,
} from "../shared/types"
import { ApprovalModal } from "./components/ApprovalModal"
import { BottomSwitcherBar } from "./components/BottomSwitcherBar"
import { BottomTerminal } from "./components/BottomTerminal"
import {
  IconBookmark,
  IconChevronLeft,
  IconChevronRight,
  IconCopy,
  IconRefresh,
  IconSettings,
  IconSidebar,
  IconTerminal,
} from "./components/Icons"
import { RightPanel, type RightPanelTab } from "./components/RightPanel"
import { SettingsModal, type SettingsTab } from "./components/SettingsModal"
import { Sidebar } from "./components/Sidebar"
import { TunnelWizardModal } from "./components/TunnelWizardModal"

export function App() {
  const [state, setState] = createSignal<AppState | null>(null)
  const [aiViewState, setAiViewState] = createSignal<WebViewStateEvent | null>(null)
  const [urlBar, setUrlBar] = createSignal("")
  const [sidebarOpen, setSidebarOpen] = createSignal(true)
  const [rightOpen, setRightOpen] = createSignal(true)
  const [rightTab, setRightTab] = createSignal<RightPanelTab>("files")
  const [terminalOpen, setTerminalOpen] = createSignal(false)
  const [terminalLines, setTerminalLines] = createSignal<TerminalOutputEvent[]>([])
  const [previewLogs, setPreviewLogs] = createSignal<PreviewConsoleEntry[]>([])

  const [settingsOpen, setSettingsOpen] = createSignal(false)
  const [settingsTab, setSettingsTab] = createSignal<SettingsTab>("css")
  const [tunnelWizardOpen, setTunnelWizardOpen] = createSignal(false)
  const [approvalReq, setApprovalReq] = createSignal<ApprovalRequest | null>(null)
  const [toast, setToast] = createSignal<string | null>(null)

  const [mcpStatus, setMcpStatus] = createSignal<McpServerStatus>({
    running: false,
    port: 38471,
    localUrl: "http://127.0.0.1:38471/mcp",
  })
  const [tunnelStatus, setTunnelStatus] = createSignal<TunnelStatus>({
    state: "stopped",
    provider: null,
    publicUrl: null,
    message: "Not started",
    logs: [],
  })

  let aiHostRef: HTMLDivElement | undefined

  const showToast = (msg: string) => {
    setToast(msg)
    setTimeout(() => {
      if (toast() === msg) setToast(null)
    }, 2400)
  }

  const allSites = createMemo(() => {
    const s = state()
    return s ? [...DEFAULT_WEB_AI_SITES, ...s.customSites] : DEFAULT_WEB_AI_SITES
  })

  const activeProject = createMemo(() => {
    const s = state()
    if (!s || !s.activeProjectId) return null
    return s.projects.find((p) => p.id === s.activeProjectId) ?? null
  })

  const activeSession = createMemo(() => {
    const p = activeProject()
    if (!p) return null
    return p.sessions.find((sess) => sess.id === p.activeSessionId) ?? p.sessions[0] ?? null
  })

  const syncAiViewBounds = () => {
    if (!aiHostRef) {
      void window.desktopAPI.setAiViewBounds(null)
      return
    }
    const rect = aiHostRef.getBoundingClientRect()
    if (rect.width < 10 || rect.height < 10) {
      void window.desktopAPI.setAiViewBounds(null)
      return
    }
    const bounds: ViewBounds = {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    }
    void window.desktopAPI.setAiViewBounds(bounds)
  }

  createEffect(() => {
    const anyOverlay = settingsOpen() || tunnelWizardOpen() || approvalReq() !== null
    void window.desktopAPI.setOverlayOpen(anyOverlay)
  })

  createEffect(() => {
    sidebarOpen()
    rightOpen()
    terminalOpen()
    state()
    queueMicrotask(syncAiViewBounds)
  })

  onMount(async () => {
    const initial = await window.desktopAPI.getState()
    setState(initial)
    setMcpStatus(await window.desktopAPI.getMcpStatus())
    setTunnelStatus(await window.desktopAPI.getTunnelStatus())
    setPreviewLogs(await window.desktopAPI.getPreviewConsoleLogs())
    if (!initial.tunnel.wizardCompleted) {
      setTunnelWizardOpen(true)
    }

    // Lazy-open active session or site only after mount
    const proj = initial.projects.find((p) => p.id === initial.activeProjectId)
    const sess = proj?.sessions.find((s) => s.id === proj.activeSessionId) ?? proj?.sessions[0]
    if (sess) {
      await window.desktopAPI.selectSite(sess.siteId, sess.threadUrl)
    } else if (initial.activeSiteId) {
      await window.desktopAPI.selectSite(initial.activeSiteId)
    }

    const unsubs = [
      window.desktopAPI.onStateChanged(async (next) => {
        setState(next)
        setMcpStatus(await window.desktopAPI.getMcpStatus())
      }),
      window.desktopAPI.onAiViewState((ev) => {
        setAiViewState(ev)
        setUrlBar(ev.url)
      }),
      window.desktopAPI.onTerminalOutput((ev) => {
        setTerminalLines((prev) => [...prev.slice(-400), ev])
      }),
      window.desktopAPI.onPreviewUrlChanged((url) => {
        const p = activeProject()
        if (p && p.previewUrl !== url) {
          void window.desktopAPI.updateProjectPreviewUrl(p.id, url)
        }
      }),
      window.desktopAPI.onPreviewConsole((entry) => {
        setPreviewLogs((prev) => [...prev.slice(-199), entry])
      }),
      window.desktopAPI.onTunnelStatus((st) => setTunnelStatus(st)),
      window.desktopAPI.onMcpApprovalRequest((req) => setApprovalReq(req)),
    ]

    if (aiHostRef) {
      const ro = new ResizeObserver(() => syncAiViewBounds())
      ro.observe(aiHostRef)
      window.addEventListener("resize", syncAiViewBounds)
      onCleanup(() => {
        ro.disconnect()
        window.removeEventListener("resize", syncAiViewBounds)
      })
    }

    onCleanup(() => {
      for (const unsub of unsubs) unsub()
    })
  })

  const handleBookmark = async () => {
    const proj = activeProject()
    const sess = activeSession()
    if (!proj || !sess) {
      showToast("Select or create a project session first")
      return
    }
    const title = aiViewState()?.title
    await window.desktopAPI.bookmarkCurrentUrl(proj.id, sess.id, title)
    showToast("Bookmarked URL to session")
  }

  const handleCopyHandoff = async () => {
    const proj = activeProject()
    if (!proj) {
      showToast("Select a project first")
      return
    }
    const prompt = await window.desktopAPI.buildHandoffPrompt(proj.localPath)
    await window.desktopAPI.copyText(prompt)
    showToast("Handoff prompt copied to clipboard")
  }

  return (
    <div class="w-full h-full flex flex-col bg-[#1c1c1c] text-[#ededed] overflow-hidden">
      {/* Main Body */}
      <div class="flex-1 min-h-0 flex">
        <Show when={sidebarOpen() && state()}>
          {(s) => (
            <Sidebar
              projects={s().projects}
              activeProjectId={s().activeProjectId}
              sites={allSites()}
              onAddProject={() => void window.desktopAPI.addProject()}
              onSelectProject={(pid) => void window.desktopAPI.selectProject(pid)}
              onRemoveProject={(pid) => void window.desktopAPI.removeProject(pid)}
              onCreateSession={(pid) => void window.desktopAPI.createSession(pid)}
              onSelectSession={(pid, sid) => void window.desktopAPI.selectSession(pid, sid)}
              onDeleteSession={(pid, sid) => void window.desktopAPI.deleteSession(pid, sid)}
            />
          )}
        </Show>

        {/* Center + Bottom Terminal Column */}
        <div class="flex-1 min-w-0 flex flex-col">
          {/* Top Header Bar */}
          <header class="h-11 shrink-0 px-2.5 border-b border-[#282828] bg-[#181818] flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSidebarOpen(!sidebarOpen())}
              title="Toggle Sidebar"
              class="p-1.5 rounded hover:bg-[#262626] text-[#a0a0a0] hover:text-[#ededed] cursor-pointer"
            >
              <IconSidebar class="w-4 h-4" />
            </button>

            <Show when={activeProject()}>
              {(proj) => (
                <div class="hidden md:flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#222222] border border-[#2d2d2d] text-[11px] max-w-[180px]">
                  <span class="truncate text-[#ededed] font-medium">{proj().name}</span>
                </div>
              )}
            </Show>

            {/* WebView Nav Controls */}
            <div class="flex items-center gap-0.5">
              <button
                type="button"
                disabled={!aiViewState()?.canGoBack}
                onClick={() => void window.desktopAPI.aiViewNavigate("back")}
                class="p-1.5 rounded hover:bg-[#262626] text-[#a0a0a0] disabled:opacity-30 cursor-pointer"
                title="Back"
              >
                <IconChevronLeft class="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!aiViewState()?.canGoForward}
                onClick={() => void window.desktopAPI.aiViewNavigate("forward")}
                class="p-1.5 rounded hover:bg-[#262626] text-[#a0a0a0] disabled:opacity-30 cursor-pointer"
                title="Forward"
              >
                <IconChevronRight class="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void window.desktopAPI.aiViewNavigate("reload")}
                class="p-1.5 rounded hover:bg-[#262626] text-[#a0a0a0] hover:text-[#ededed] cursor-pointer"
                title="Reload"
              >
                <IconRefresh class="w-3.5 h-3.5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                void window.desktopAPI.aiViewNavigate("go", urlBar())
              }}
              class="flex-1 min-w-0"
            >
              <input
                type="text"
                value={urlBar()}
                onInput={(e) => setUrlBar(e.currentTarget.value)}
                placeholder="Web AI URL..."
                class="w-full bg-[#121212] border border-[#2b2b2b] rounded px-2.5 py-1 text-[12px] text-[#d0d0d0] oc-mono focus:outline-none focus:border-[#fab283]"
              />
            </form>

            {/* 1-Click Bookmark URL to Session */}
            <button
              type="button"
              onClick={() => void handleBookmark()}
              title="Bookmark current Web AI thread URL to active session"
              class="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#232323] hover:bg-[#2c2c2c] border border-[#323232] text-[11.5px] text-[#ededed] cursor-pointer shrink-0"
            >
              <IconBookmark class="w-3.5 h-3.5 text-[#fab283]" />
              <span class="hidden sm:inline">Bookmark</span>
            </button>

            {/* 1-Click Copy Handoff Prompt */}
            <button
              type="button"
              onClick={() => void handleCopyHandoff()}
              title="Copy MCP context handoff prompt to clipboard for switching AI"
              class="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#232323] hover:bg-[#2c2c2c] border border-[#323232] text-[11.5px] text-[#ededed] cursor-pointer shrink-0"
            >
              <IconCopy class="w-3.5 h-3.5 text-[#fab283]" />
              <span class="hidden sm:inline">Handoff</span>
            </button>

            {/* Panel toggles */}
            <div class="flex items-center gap-1 border-l border-[#282828] pl-2">
              <button
                type="button"
                onClick={() => setTerminalOpen(!terminalOpen())}
                title="Toggle Terminal"
                class={`p-1.5 rounded cursor-pointer ${
                  terminalOpen() ? "bg-[#2a2a2a] text-[#fab283]" : "text-[#a0a0a0] hover:bg-[#262626]"
                }`}
              >
                <IconTerminal class="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setRightOpen(!rightOpen())}
                title="Toggle Workspace Panel (Files / Diff / Preview)"
                class={`px-2 py-1 rounded text-[11px] cursor-pointer ${
                  rightOpen() ? "bg-[#2a2a2a] text-[#ededed]" : "text-[#a0a0a0] hover:bg-[#262626]"
                }`}
              >
                Workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsTab("css")
                  setSettingsOpen(true)
                }}
                title="Settings"
                class="p-1.5 rounded hover:bg-[#262626] text-[#a0a0a0] hover:text-[#ededed] cursor-pointer"
              >
                <IconSettings class="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* Center WebContentsView Host */}
          <div ref={aiHostRef} class="flex-1 min-h-0 relative bg-[#1c1c1c]">
            <div class="absolute inset-0 flex flex-col items-center justify-center text-center p-6 text-[#707070] pointer-events-none select-none">
              <div class="text-sm font-medium text-[#a0a0a0]">Loading Web AI View...</div>
              <div class="text-xs mt-1">
                Select a Web AI service below or add a project in the left sidebar.
              </div>
            </div>
          </div>

          <Show when={terminalOpen()}>
            <BottomTerminal
              projectPath={activeProject()?.localPath ?? null}
              lines={terminalLines()}
              onClear={() => setTerminalLines([])}
              onClose={() => setTerminalOpen(false)}
            />
          </Show>
        </div>

        {/* Right Panel */}
        <Show when={rightOpen()}>
          <RightPanel
            projectPath={activeProject()?.localPath ?? null}
            activeTab={rightTab()}
            onTabChange={setRightTab}
            previewUrl={activeProject()?.previewUrl ?? "http://localhost:3000"}
            onPreviewUrlChange={(url) => {
              const proj = activeProject()
              if (proj) void window.desktopAPI.updateProjectPreviewUrl(proj.id, url)
            }}
            previewLogs={previewLogs()}
            onClearPreviewLogs={() => {
              setPreviewLogs([])
              void window.desktopAPI.clearPreviewConsoleLogs()
            }}
            onPreviewBoundsChange={(bounds) => void window.desktopAPI.setPreviewBounds(bounds)}
          />
        </Show>
      </div>

      {/* Bottom AI Switcher Bar */}
      <Show when={state()}>
        {(s) => (
          <BottomSwitcherBar
            sites={allSites()}
            activeSiteId={s().activeSiteId}
            siteCss={s().siteCss}
            mcpStatus={mcpStatus()}
            tunnelStatus={tunnelStatus()}
            onSelectSite={(siteId) => void window.desktopAPI.selectSite(siteId)}
            onToggleSiteCss={(siteId, enabled) => {
              const existing = s().siteCss[siteId] ?? { enabled: true, customCss: "" }
              void window.desktopAPI.updateSiteCss(siteId, { ...existing, enabled })
            }}
            onOpenSettings={(tab = "css") => {
              setSettingsTab(tab)
              setSettingsOpen(true)
            }}
            onOpenTunnelWizard={() => setTunnelWizardOpen(true)}
          />
        )}
      </Show>

      {/* Toast */}
      <Show when={toast()}>
        {(msg) => (
          <div class="fixed bottom-12 right-4 z-50 px-3 py-2 rounded bg-[#262626] border border-[#fab283]/50 text-xs text-[#ededed] shadow-lg">
            {msg()}
          </div>
        )}
      </Show>

      {/* Settings Modal */}
      <Show when={state()}>
        {(s) => (
          <SettingsModal
            open={settingsOpen()}
            initialTab={settingsTab()}
            state={s()}
            sites={allSites()}
            onClose={() => setSettingsOpen(false)}
          />
        )}
      </Show>

      {/* Tunnel Wizard Modal */}
      <Show when={state()}>
        {(s) => (
          <TunnelWizardModal
            open={tunnelWizardOpen()}
            state={s()}
            tunnelStatus={tunnelStatus()}
            onClose={() => setTunnelWizardOpen(false)}
          />
        )}
      </Show>

      {/* Destructive MCP Action Approval Modal */}
      <ApprovalModal
        request={approvalReq()}
        onDecision={(id, decision) => {
          setApprovalReq(null)
          void window.desktopAPI.respondApproval(id, decision)
        }}
      />
    </div>
  )
}
