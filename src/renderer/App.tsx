import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import {
  DEFAULT_WEB_AI_SITES,
  type AiSession,
  type AppState,
  type ApprovalRequest,
  type McpServerStatus,
  type PreviewConsoleEntry,
  type Project,
  type TerminalOutputEvent,
  type TunnelStatus,
  type ViewBounds,
  type WebViewStateEvent,
} from "../shared/types"
import { ApprovalModal } from "./components/ApprovalModal"
import { BottomSwitcherBar } from "./components/BottomSwitcherBar"
import {
  IconArrowUp,
  IconBookmark,
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconCopy,
  IconFolder,
  IconHome,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconSidebar,
  IconSplitPane,
} from "./components/Icons"
import { RightPanel, type RightPanelTab } from "./components/RightPanel"
import { SettingsModal, type SettingsTab } from "./components/SettingsModal"
import { Sidebar } from "./components/Sidebar"
import { TunnelWizardModal } from "./components/TunnelWizardModal"
import { Wordmark } from "./components/Wordmark"

type ViewMode = "home" | "new-session" | "session"

interface OpenTab {
  projectId: string
  sessionId: string
}

export function App() {
  const [state, setState] = createSignal<AppState | null>(null)
  const [viewMode, setViewMode] = createSignal<ViewMode>("new-session")
  const [openTabs, setOpenTabs] = createSignal<OpenTab[]>([])
  const [searchQuery, setSearchQuery] = createSignal("")
  const [launchUrlInput, setLaunchUrlInput] = createSignal("")

  const [aiViewState, setAiViewState] = createSignal<WebViewStateEvent | null>(null)
  const [urlBar, setUrlBar] = createSignal("")
  const [sidebarOpen, setSidebarOpen] = createSignal(false)
  const [rightOpen, setRightOpen] = createSignal(false)
  const [rightTab, setRightTab] = createSignal<RightPanelTab>("preview")
  const [terminalLines, setTerminalLines] = createSignal<TerminalOutputEvent[]>([])
  const [previewLogs, setPreviewLogs] = createSignal<PreviewConsoleEntry[]>([])

  const [settingsOpen, setSettingsOpen] = createSignal(false)
  const [settingsTab, setSettingsTab] = createSignal<SettingsTab>("css")
  const [tunnelWizardOpen, setTunnelWizardOpen] = createSignal(false)
  const [approvalReq, setApprovalReq] = createSignal<ApprovalRequest | null>(null)
  const [toast, setToast] = createSignal<string | null>(null)

  const [aiHostEl, setAiHostEl] = createSignal<HTMLDivElement | undefined>(undefined)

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

  const recentSessions = createMemo(() => {
    const s = state()
    if (!s) return []
    const q = searchQuery().trim().toLowerCase()
    const items: Array<{ project: Project; session: AiSession }> = []
    for (const project of s.projects) {
      for (const session of project.sessions) {
        if (
          !q ||
          session.title.toLowerCase().includes(q) ||
          project.name.toLowerCase().includes(q)
        ) {
          items.push({ project, session })
        }
      }
    }
    return items.sort((a, b) => b.session.updatedAt - a.session.updatedAt)
  })

  const syncAiViewBounds = () => {
    const el = aiHostEl()
    if (viewMode() !== "session" || !el) {
      void window.desktopAPI.setAiViewBounds(null)
      return
    }
    const rect = el.getBoundingClientRect()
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

  // Detach WebContentsViews whenever an overlay modal is open
  createEffect(() => {
    const anyOverlay = settingsOpen() || tunnelWizardOpen() || approvalReq() !== null
    void window.desktopAPI.setOverlayOpen(anyOverlay)
  })

  // Reactive bounds sync: properly tracks DOM element mount/unmount & layout changes
  createEffect(() => {
    const el = aiHostEl()
    const mode = viewMode()
    sidebarOpen()
    rightOpen()
    state()

    if (mode !== "session" || !el) {
      void window.desktopAPI.setAiViewBounds(null)
      return
    }

    syncAiViewBounds()
    const ro = new ResizeObserver(() => syncAiViewBounds())
    ro.observe(el)
    window.addEventListener("resize", syncAiViewBounds)
    onCleanup(() => {
      ro.disconnect()
      window.removeEventListener("resize", syncAiViewBounds)
    })
  })

  onMount(() => {
    const unsubs = [
      window.desktopAPI.onStateChanged((next) => {
        setState(next)
        void window.desktopAPI.getMcpStatus().then(setMcpStatus)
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

    onCleanup(() => {
      for (const unsub of unsubs) unsub()
    })

    void (async () => {
      const initial = await window.desktopAPI.getState()
      setState(initial)
      setMcpStatus(await window.desktopAPI.getMcpStatus())
      setTunnelStatus(await window.desktopAPI.getTunnelStatus())
      setPreviewLogs(await window.desktopAPI.getPreviewConsoleLogs())

      const proj = initial.projects.find((p) => p.id === initial.activeProjectId)
      const sess = proj?.sessions.find((s) => s.id === proj.activeSessionId) ?? proj?.sessions[0]
      if (proj && sess) {
        setOpenTabs([{ projectId: proj.id, sessionId: sess.id }])
        setViewMode("session")
        await window.desktopAPI.selectSite(sess.siteId, sess.threadUrl)
      } else {
        setViewMode("new-session")
      }
    })()
  })

  const openSessionTab = async (projectId: string, sessionId: string) => {
    setOpenTabs((prev) => {
      if (prev.some((t) => t.projectId === projectId && t.sessionId === sessionId)) return prev
      return [...prev, { projectId, sessionId }]
    })
    setViewMode("session")
    await window.desktopAPI.selectSession(projectId, sessionId)
  }

  const closeTab = (e: Event, tab: OpenTab) => {
    e.stopPropagation()
    const remaining = openTabs().filter(
      (t) => !(t.projectId === tab.projectId && t.sessionId === tab.sessionId),
    )
    setOpenTabs(remaining)
    const activeSess = activeSession()
    if (activeSess && activeSess.id === tab.sessionId) {
      const next = remaining[remaining.length - 1]
      if (next) {
        void openSessionTab(next.projectId, next.sessionId)
      } else {
        setViewMode("home")
      }
    }
  }

  const startFromNewSession = async () => {
    const s = state()
    if (!s) return
    const siteId = s.activeSiteId
    const customUrl = launchUrlInput().trim()
    const site = allSites().find((item) => item.id === siteId)
    const targetUrl = customUrl
      ? /^https?:\/\//i.test(customUrl)
        ? customUrl
        : `https://${customUrl}`
      : site?.url

    const proj = activeProject()
    if (proj) {
      const next = await window.desktopAPI.createSession(proj.id, siteId)
      const updatedProj = next.projects.find((p) => p.id === proj.id)
      const createdSess = updatedProj?.sessions.find((ss) => ss.id === updatedProj.activeSessionId)
      if (createdSess) {
        setOpenTabs((prev) => [...prev, { projectId: proj.id, sessionId: createdSess.id }])
      }
      setViewMode("session")
      if (targetUrl) {
        await window.desktopAPI.selectSite(siteId, targetUrl)
      }
      setLaunchUrlInput("")
      return
    }

    // No project selected yet: still launch the Web AI view directly!
    setViewMode("session")
    await window.desktopAPI.selectSite(siteId, targetUrl)
    setLaunchUrlInput("")
  }

  const handleBookmark = async () => {
    const proj = activeProject()
    const sess = activeSession()
    if (!proj || !sess) {
      showToast("プロジェクトとセッションを選択してください")
      return
    }
    const title = aiViewState()?.title
    await window.desktopAPI.bookmarkCurrentUrl(proj.id, sess.id, title)
    showToast("現在のURLをセッションに保存しました")
  }

  const handleCopyHandoff = async () => {
    const proj = activeProject()
    if (!proj) {
      showToast("プロジェクトを選択してください")
      return
    }
    const prompt = await window.desktopAPI.buildHandoffPrompt(proj.localPath)
    await window.desktopAPI.copyText(prompt)
    showToast("引き継ぎプロンプトをコピーしました")
  }

  const projectInitial = (name: string) => (name.trim()[0] || "P").toUpperCase()

  return (
    <div class="w-full h-full flex flex-col bg-[#0c0c0c] text-[#ededed] overflow-hidden select-none">
      {/* Frameless OpenCode Top Bar (38px, native Windows titleBarOverlay space on right) */}
      <header class="h-[38px] shrink-0 px-2.5 pr-[142px] bg-[#0c0c0c] flex items-center gap-1.5 oc-drag">
        <div class="flex items-center gap-1 oc-no-drag">
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen())}
            title="サイドバー切替"
            class={`p-1.5 rounded-md transition-colors cursor-pointer ${
              sidebarOpen() ? "bg-[#1f1f1f] text-[#ededed]" : "text-[#8a8a8a] hover:bg-[#181818] hover:text-[#ededed]"
            }`}
          >
            <IconSidebar class="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setViewMode("home")}
            title="ホーム"
            class={`p-1.5 rounded-md transition-colors cursor-pointer ${
              viewMode() === "home"
                ? "bg-[#1f1f1f] text-[#ededed]"
                : "text-[#8a8a8a] hover:bg-[#181818] hover:text-[#ededed]"
            }`}
          >
            <IconHome class="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setViewMode("home")}
            title="セッション検索"
            class="p-1.5 rounded-md text-[#8a8a8a] hover:bg-[#181818] hover:text-[#ededed] transition-colors cursor-pointer"
          >
            <IconSearch class="w-4 h-4" />
          </button>
        </div>

        {/* Open Session Tabs */}
        <div class="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto oc-no-drag">
          <For each={openTabs()}>
            {(tab) => {
              const proj = () => state()?.projects.find((p) => p.id === tab.projectId)
              const sess = () => proj()?.sessions.find((s) => s.id === tab.sessionId)
              const isTabActive = () =>
                viewMode() === "session" && activeSession()?.id === tab.sessionId
              return (
                <Show when={proj() && sess()}>
                  <div
                    onClick={() => void openSessionTab(tab.projectId, tab.sessionId)}
                    class={`group flex items-center gap-1.5 pl-2 pr-1.5 py-1 rounded-md text-[12px] max-w-[200px] border cursor-pointer transition-colors ${
                      isTabActive()
                        ? "bg-[#1b1b1b] border-[#2a2a2a] text-[#ededed]"
                        : "bg-transparent border-transparent text-[#8a8a8a] hover:bg-[#161616] hover:text-[#cccccc]"
                    }`}
                  >
                    <span class="w-4 h-4 rounded text-[10px] font-semibold bg-[#262626] text-[#cccccc] flex items-center justify-center shrink-0">
                      {projectInitial(proj()!.name)}
                    </span>
                    <span class="truncate">{sess()!.title}</span>
                    <button
                      type="button"
                      onClick={(e) => closeTab(e, tab)}
                      class="p-0.5 rounded opacity-60 group-hover:opacity-100 hover:bg-[#2c2c2c] cursor-pointer"
                    >
                      <IconClose class="w-3 h-3" />
                    </button>
                  </div>
                </Show>
              )
            }}
          </For>

          <Show when={viewMode() === "new-session"}>
            <div class="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] bg-[#1b1b1b] border border-[#2a2a2a] text-[#ededed]">
              <span>セッション</span>
            </div>
          </Show>

          <button
            type="button"
            onClick={() => setViewMode("new-session")}
            title="新しいセッション"
            class="p-1.5 rounded-md text-[#8a8a8a] hover:bg-[#181818] hover:text-[#ededed] transition-colors cursor-pointer shrink-0"
          >
            <IconPlus class="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Content Area: Rounded #141414 Cards inside #0c0c0c Frame */}
      <div class="flex-1 min-h-0 px-1.5 pb-1.5 flex gap-1.5">
        {/* Collapsible Left Sidebar */}
        <Show when={sidebarOpen() && state()}>
          {(s) => (
            <Sidebar
              projects={s().projects}
              activeProjectId={s().activeProjectId}
              sites={allSites()}
              onAddProject={() => void window.desktopAPI.addProject()}
              onSelectProject={(pid) => {
                void window.desktopAPI.selectProject(pid)
                setViewMode("session")
              }}
              onRemoveProject={(pid) => void window.desktopAPI.removeProject(pid)}
              onCreateSession={async (pid) => {
                const next = await window.desktopAPI.createSession(pid)
                const proj = next.projects.find((p) => p.id === pid)
                const sess = proj?.sessions.find((ss) => ss.id === proj.activeSessionId)
                if (sess) {
                  setOpenTabs((prev) => [...prev, { projectId: pid, sessionId: sess.id }])
                }
                setViewMode("session")
              }}
              onSelectSession={(pid, sid) => void openSessionTab(pid, sid)}
              onDeleteSession={(pid, sid) => void window.desktopAPI.deleteSession(pid, sid)}
            />
          )}
        </Show>

        {/* Center Card */}
        <main class="flex-1 min-w-0 h-full bg-[#141414] border border-[#222222] rounded-[10px] flex flex-col overflow-hidden">
          {/* VIEW 1: HOME SCREEN */}
          <Show when={viewMode() === "home"}>
            <div class="flex-1 overflow-y-auto px-6 py-12">
              <div class="max-w-[780px] mx-auto space-y-10">
                {/* Search Box */}
                <div class="max-w-[440px] mx-auto relative">
                  <IconSearch class="w-4 h-4 text-[#666666] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery()}
                    onInput={(e) => setSearchQuery(e.currentTarget.value)}
                    placeholder="セッションを検索"
                    class="w-full bg-[#1c1c1c] border border-[#2a2a2a] rounded-lg pl-9 pr-3 py-2 text-[13px] text-[#ededed] placeholder-[#666666] focus:outline-none focus:border-[#3c3c3c]"
                  />
                </div>

                {/* 2-Column Home Grid */}
                <div class="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-10">
                  {/* Left Column: Projects & Quick Tools */}
                  <div class="space-y-6">
                    <div class="space-y-2.5">
                      <div class="flex items-center justify-between">
                        <span class="text-[12px] text-[#8a8a8a]">プロジェクト</span>
                        <button
                          type="button"
                          onClick={() => void window.desktopAPI.addProject()}
                          title="プロジェクトを開く"
                          class="p-1 rounded hover:bg-[#222222] text-[#8a8a8a] hover:text-[#ededed] cursor-pointer"
                        >
                          <IconFolder class="w-4 h-4" />
                        </button>
                      </div>

                      <div class="space-y-1">
                        <For each={state()?.projects ?? []}>
                          {(proj) => (
                            <button
                              type="button"
                              onClick={() => {
                                void window.desktopAPI.selectProject(proj.id)
                                const sess =
                                  proj.sessions.find((s) => s.id === proj.activeSessionId) ??
                                  proj.sessions[0]
                                if (sess) {
                                  void openSessionTab(proj.id, sess.id)
                                } else {
                                  setViewMode("new-session")
                                }
                              }}
                              class="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-[#1d1d1d] text-left cursor-pointer transition-colors"
                            >
                              <span class="w-5 h-5 rounded bg-[#242424] text-[#d0d0d0] text-[11px] font-semibold flex items-center justify-center shrink-0">
                                {projectInitial(proj.name)}
                              </span>
                              <span class="text-[13px] text-[#ededed] truncate">{proj.name}</span>
                            </button>
                          )}
                        </For>
                        <Show when={(state()?.projects.length ?? 0) === 0}>
                          <button
                            type="button"
                            onClick={() => void window.desktopAPI.addProject()}
                            class="w-full px-2.5 py-2 rounded-md border border-dashed border-[#2a2a2a] hover:border-[#3c3c3c] text-xs text-[#8a8a8a] hover:text-[#ededed] cursor-pointer text-left"
                          >
                            + フォルダを選択して開始
                          </button>
                        </Show>
                      </div>
                    </div>

                    <div class="pt-3 border-t border-[#1f1f1f] space-y-1 text-[12.5px]">
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsTab("mcp")
                          setSettingsOpen(true)
                        }}
                        class="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-[#9a9a9a] hover:bg-[#1d1d1d] hover:text-[#ededed] cursor-pointer"
                      >
                        <span
                          class={`w-2 h-2 rounded-full ${mcpStatus().running ? "bg-[#12c905]" : "bg-[#666666]"}`}
                        />
                        <span>MCPサーバー設定 (:{mcpStatus().port})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTunnelWizardOpen(true)}
                        class="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-[#9a9a9a] hover:bg-[#1d1d1d] hover:text-[#ededed] cursor-pointer"
                      >
                        <span
                          class={`w-2 h-2 rounded-full ${
                            tunnelStatus().state === "running" ? "bg-[#12c905]" : "bg-[#666666]"
                          }`}
                        />
                        <span>トンネル設定 (HTTPS公開)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsTab("css")
                          setSettingsOpen(true)
                        }}
                        class="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-[#9a9a9a] hover:bg-[#1d1d1d] hover:text-[#ededed] cursor-pointer"
                      >
                        <IconSettings class="w-3.5 h-3.5 text-[#777777]" />
                        <span>Web AI CSS・サイト設定</span>
                      </button>
                    </div>
                  </div>

                  {/* Right Column: Recent Sessions */}
                  <div class="space-y-3">
                    <div class="flex items-center justify-between">
                      <span class="text-[12px] text-[#8a8a8a]">今日 / 最近のセッション</span>
                      <button
                        type="button"
                        onClick={() => setViewMode("new-session")}
                        class="flex items-center gap-1.5 px-2.5 py-1 rounded-md hover:bg-[#1f1f1f] text-[12px] text-[#cccccc] hover:text-[#ededed] cursor-pointer"
                      >
                        <IconPlus class="w-3.5 h-3.5" />
                        <span>新しいセッション</span>
                      </button>
                    </div>

                    <div class="space-y-1">
                      <For each={recentSessions()}>
                        {({ project, session }) => (
                          <button
                            type="button"
                            onClick={() => void openSessionTab(project.id, session.id)}
                            class="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-md hover:bg-[#1c1c1c] text-left cursor-pointer transition-colors"
                          >
                            <div class="flex items-center gap-2.5 min-w-0">
                              <span class="w-4 h-4 rounded bg-[#222222] text-[#a0a0a0] text-[10px] font-semibold flex items-center justify-center shrink-0">
                                {projectInitial(project.name)}
                              </span>
                              <span class="text-[13px] text-[#ededed] truncate">{session.title}</span>
                              <span class="text-[12px] text-[#666666] truncate">{project.name}</span>
                            </div>
                            <span class="text-[11px] text-[#777777] shrink-0">
                              {allSites().find((s) => s.id === session.siteId)?.name ?? session.siteId}
                            </span>
                          </button>
                        )}
                      </For>
                      <Show when={recentSessions().length === 0}>
                        <div class="py-8 text-xs text-[#666666]">
                          まだセッションがありません。「新しいセッション」からWeb AIを開けます。
                        </div>
                      </Show>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </Show>

          {/* VIEW 2: NEW SESSION SCREEN (OpenCode Wordmark + Launcher Card) */}
          <Show when={viewMode() === "new-session"}>
            <div class="flex-1 flex flex-col items-center justify-center px-6 pb-12">
              <div class="w-full max-w-[600px] space-y-6">
                <div class="flex justify-center">
                  <Wordmark class="w-[240px] h-auto text-[#ededed]" />
                </div>

                {/* Launcher Card */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void startFromNewSession()
                  }}
                  class="bg-[#1a1a1a] border border-[#282828] rounded-xl p-3 space-y-3 shadow-lg"
                >
                  <input
                    type="text"
                    value={launchUrlInput()}
                    onInput={(e) => setLaunchUrlInput(e.currentTarget.value)}
                    placeholder="Web AI スレッドURLを入力（空欄で選択中のAIを開く）..."
                    class="w-full bg-transparent text-[13px] text-[#ededed] placeholder-[#666666] px-1 py-1 focus:outline-none"
                  />

                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsTab("sites")
                          setSettingsOpen(true)
                        }}
                        title="カスタムサイトを追加"
                        class="p-1.5 rounded-md hover:bg-[#242424] text-[#8a8a8a] hover:text-[#ededed] cursor-pointer"
                      >
                        <IconPlus class="w-4 h-4" />
                      </button>

                      <Show when={state()}>
                        {(s) => (
                          <select
                            value={s().activeSiteId}
                            onChange={(e) => void window.desktopAPI.selectSite(e.currentTarget.value)}
                            class="bg-transparent hover:bg-[#242424] text-[#cccccc] text-[12.5px] rounded-md px-2 py-1 focus:outline-none cursor-pointer"
                          >
                            <For each={allSites()}>
                              {(site) => (
                                <option value={site.id} class="bg-[#1b1b1b] text-[#ededed]">
                                  {site.name}
                                </option>
                              )}
                            </For>
                          </select>
                        )}
                      </Show>

                      <span class="px-1.5 py-0.5 rounded bg-[#242424] text-[10.5px] text-[#8a8a8a]">
                        WebView
                      </span>
                    </div>

                    <button
                      type="submit"
                      title="Web AIを開く"
                      class="w-8 h-8 rounded-lg bg-[#3a3a3a] hover:bg-[#4a4a4a] text-[#ededed] flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <IconArrowUp class="w-4 h-4" />
                    </button>
                  </div>
                </form>

                {/* Project selector row below card */}
                <div class="flex items-center justify-between px-1 text-[12px] text-[#8a8a8a]">
                  <div class="flex items-center gap-2">
                    <Show
                      when={activeProject()}
                      fallback={
                        <button
                          type="button"
                          onClick={() => void window.desktopAPI.addProject()}
                          class="flex items-center gap-1.5 hover:text-[#ededed] cursor-pointer"
                        >
                          <IconFolder class="w-3.5 h-3.5" />
                          <span>+ プロジェクトフォルダを選択</span>
                        </button>
                      }
                    >
                      {(proj) => (
                        <div class="flex items-center gap-2">
                          <span class="w-4 h-4 rounded bg-[#242424] text-[#d0d0d0] text-[10px] font-semibold flex items-center justify-center">
                            {projectInitial(proj().name)}
                          </span>
                          <select
                            value={proj().id}
                            onChange={(e) => void window.desktopAPI.selectProject(e.currentTarget.value)}
                            class="bg-transparent text-[#cccccc] hover:text-[#ededed] focus:outline-none cursor-pointer"
                          >
                            <For each={state()?.projects ?? []}>
                              {(p) => (
                                <option value={p.id} class="bg-[#1b1b1b] text-[#ededed]">
                                  {p.name}
                                </option>
                              )}
                            </For>
                          </select>
                          <button
                            type="button"
                            onClick={() => void window.desktopAPI.addProject()}
                            class="text-[11px] text-[#666666] hover:text-[#ededed] cursor-pointer"
                          >
                            (+追加)
                          </button>
                        </div>
                      )}
                    </Show>
                  </div>

                  <Show when={activeProject()}>
                    {(proj) => (
                      <span class="oc-mono text-[11px] text-[#666666] truncate max-w-[280px]">
                        {proj().localPath}
                      </span>
                    )}
                  </Show>
                </div>
              </div>
            </div>
          </Show>

          {/* VIEW 3: ACTIVE SESSION (WebContentsView + Compact OpenCode Controls) */}
          <Show when={viewMode() === "session"}>
            {/* Compact 40px Session Header */}
            <div class="h-10 shrink-0 px-3 border-b border-[#1f1f1f] flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <Show when={activeProject()}>
                  {(proj) => (
                    <div class="flex items-center gap-1.5 text-[12px] min-w-0">
                      <span class="w-4 h-4 rounded bg-[#242424] text-[#d0d0d0] text-[10px] font-semibold flex items-center justify-center shrink-0">
                        {projectInitial(proj().name)}
                      </span>
                      <span class="text-[#8a8a8a] truncate max-w-[110px]">{proj().name}</span>
                      <span class="text-[#505050]">/</span>
                    </div>
                  )}
                </Show>
                <span class="text-[12.5px] font-medium text-[#ededed] truncate max-w-[180px]">
                  {activeSession()?.title ??
                    allSites().find((s) => s.id === state()?.activeSiteId)?.name ??
                    "Web AI"}
                </span>
              </div>

              {/* Compact Nav + Address Pill */}
              <div class="flex-1 max-w-[440px] flex items-center gap-1">
                <button
                  type="button"
                  disabled={!aiViewState()?.canGoBack}
                  onClick={() => void window.desktopAPI.aiViewNavigate("back")}
                  class="p-1 rounded hover:bg-[#222222] text-[#8a8a8a] disabled:opacity-30 cursor-pointer"
                  title="戻る"
                >
                  <IconChevronLeft class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!aiViewState()?.canGoForward}
                  onClick={() => void window.desktopAPI.aiViewNavigate("forward")}
                  class="p-1 rounded hover:bg-[#222222] text-[#8a8a8a] disabled:opacity-30 cursor-pointer"
                  title="進む"
                >
                  <IconChevronRight class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void window.desktopAPI.aiViewNavigate("reload")}
                  class="p-1 rounded hover:bg-[#222222] text-[#8a8a8a] hover:text-[#ededed] cursor-pointer"
                  title="再読み込み"
                >
                  <IconRefresh class="w-3.5 h-3.5" />
                </button>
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
                    placeholder="https://..."
                    class="w-full bg-[#0e0e0e] border border-[#242424] rounded-md px-2.5 py-1 text-[11.5px] text-[#b0b0b0] oc-mono focus:outline-none focus:border-[#3c3c3c]"
                  />
                </form>
              </div>

              {/* Right Header Actions */}
              <div class="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleBookmark()}
                  title="現在のURLをセッションにブックマーク保存"
                  class="flex items-center gap-1 px-2 py-1 rounded-md bg-[#1b1b1b] hover:bg-[#242424] border border-[#282828] text-[11.5px] text-[#dcdcdc] cursor-pointer"
                >
                  <IconBookmark class="w-3.5 h-3.5 text-[#fab283]" />
                  <span class="hidden lg:inline">保存</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyHandoff()}
                  title="文脈引き継ぎプロンプトをコピー"
                  class="flex items-center gap-1 px-2 py-1 rounded-md bg-[#1b1b1b] hover:bg-[#242424] border border-[#282828] text-[11.5px] text-[#dcdcdc] cursor-pointer"
                >
                  <IconCopy class="w-3.5 h-3.5 text-[#fab283]" />
                  <span class="hidden lg:inline">引き継ぎ</span>
                </button>

                <button
                  type="button"
                  onClick={() => setRightOpen(!rightOpen())}
                  title="ブラウザ / ファイル / Diff / ターミナルを開く"
                  class={`p-1.5 rounded-md border cursor-pointer transition-colors ${
                    rightOpen()
                      ? "bg-[#242424] border-[#343434] text-[#ededed]"
                      : "bg-transparent border-transparent text-[#8a8a8a] hover:bg-[#1f1f1f] hover:text-[#ededed]"
                  }`}
                >
                  <IconSplitPane class="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab("css")
                    setSettingsOpen(true)
                  }}
                  title="設定"
                  class="p-1.5 rounded-md text-[#8a8a8a] hover:bg-[#1f1f1f] hover:text-[#ededed] cursor-pointer"
                >
                  <IconSettings class="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* WebContentsView Host Region */}
            <div ref={setAiHostEl} class="flex-1 min-h-0 relative bg-[#141414]">
              <Show
                when={aiViewState()?.error}
                fallback={
                  <div class="absolute inset-0 flex flex-col items-center justify-center text-center p-6 text-[#666666] pointer-events-none">
                    <div class="text-xs text-[#9a9a9a]">
                      {aiViewState()?.isLoading ? "ページを読み込み中..." : "Web AI ビュー"}
                    </div>
                  </div>
                }
              >
                {(err) => (
                  <div class="absolute inset-0 flex flex-col items-center justify-center text-center p-6 space-y-3 bg-[#141414]">
                    <div class="text-xs text-[#fc533a]">{err()}</div>
                    <button
                      type="button"
                      onClick={() => void window.desktopAPI.aiViewNavigate("reload")}
                      class="px-3 py-1.5 rounded-md bg-[#222222] hover:bg-[#2c2c2c] text-xs text-[#ededed] cursor-pointer"
                    >
                      再読み込み
                    </button>
                  </div>
                )}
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
          </Show>
        </main>

        {/* Right Split Pane Card (Browser / Files / Diff / Terminal) */}
        <Show when={viewMode() === "session" && rightOpen()}>
          <RightPanel
            projectPath={activeProject()?.localPath ?? null}
            activeTab={rightTab()}
            onTabChange={setRightTab}
            onClose={() => setRightOpen(false)}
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
            terminalLines={terminalLines()}
            onClearTerminal={() => setTerminalLines([])}
          />
        </Show>
      </div>

      {/* Toast */}
      <Show when={toast()}>
        {(msg) => (
          <div class="fixed bottom-12 right-4 z-50 px-3 py-2 rounded-md bg-[#1f1f1f] border border-[#fab283]/40 text-xs text-[#ededed] shadow-lg">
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
