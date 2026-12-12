import { createEffect, createSignal, For, onCleanup, Show } from "solid-js"
import type {
  FileEntry,
  PreviewConsoleEntry,
  TerminalOutputEvent,
  ViewBounds,
  WorkspaceGitSummary,
} from "../../shared/types"
import {
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconFile,
  IconFolder,
  IconGit,
  IconGlobe,
  IconRefresh,
  IconTerminal,
} from "./Icons"

export type RightPanelTab = "preview" | "files" | "diff" | "terminal"

interface RightPanelProps {
  projectPath: string | null
  activeTab: RightPanelTab
  onTabChange: (tab: RightPanelTab) => void
  onClose: () => void
  previewUrl: string
  onPreviewUrlChange: (url: string) => void
  previewLogs: PreviewConsoleEntry[]
  onClearPreviewLogs: () => void
  onPreviewBoundsChange: (bounds: ViewBounds | null) => void
  terminalLines: TerminalOutputEvent[]
  onClearTerminal: () => void
}

function FileTreeNode(props: {
  entry: FileEntry
  depth: number
  selectedPath: string | null
  onSelectFile: (entry: FileEntry) => void
}) {
  const [expanded, setExpanded] = createSignal(props.depth < 1)

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          if (props.entry.isDirectory) setExpanded(!expanded())
          else props.onSelectFile(props.entry)
        }}
        style={{ "padding-left": `${8 + props.depth * 12}px` }}
        class={`w-full flex items-center gap-1.5 py-1 pr-2 text-left text-[12px] rounded transition-colors cursor-pointer ${
          props.selectedPath === props.entry.relativePath
            ? "bg-[#242424] text-[#ededed]"
            : "text-[#9a9a9a] hover:bg-[#1e1e1e] hover:text-[#ededed]"
        }`}
      >
        <Show
          when={props.entry.isDirectory}
          fallback={<IconFile class="w-3.5 h-3.5 shrink-0 text-[#666666]" />}
        >
          <IconFolder class="w-3.5 h-3.5 shrink-0 text-[#fab283]/80" />
        </Show>
        <span class="truncate">{props.entry.name}</span>
      </button>
      <Show when={props.entry.isDirectory && expanded() && props.entry.children}>
        <For each={props.entry.children}>
          {(child) => (
            <FileTreeNode
              entry={child}
              depth={props.depth + 1}
              selectedPath={props.selectedPath}
              onSelectFile={props.onSelectFile}
            />
          )}
        </For>
      </Show>
    </div>
  )
}

export function RightPanel(props: RightPanelProps) {
  const [files, setFiles] = createSignal<FileEntry[]>([])
  const [selectedFile, setSelectedFile] = createSignal<string | null>(null)
  const [fileContent, setFileContent] = createSignal<string>("")
  const [gitSummary, setGitSummary] = createSignal<WorkspaceGitSummary>({
    branch: "",
    isRepo: false,
    files: [],
    rawDiff: "",
  })
  const [urlInput, setUrlInput] = createSignal(props.previewUrl)
  const [showConsole, setShowConsole] = createSignal(false)
  const [cmd, setCmd] = createSignal("")
  const [runningCmd, setRunningCmd] = createSignal(false)
  const [previewSlotEl, setPreviewSlotEl] = createSignal<HTMLDivElement | undefined>(undefined)

  createEffect(() => {
    setUrlInput(props.previewUrl)
  })

  createEffect(() => {
    if (props.projectPath && props.activeTab === "preview") {
      void window.desktopAPI.previewNavigate("go", props.previewUrl)
    }
  })

  const refreshFiles = async () => {
    if (!props.projectPath) {
      setFiles([])
      return
    }
    setFiles(await window.desktopAPI.listFiles(props.projectPath))
  }

  const refreshDiff = async () => {
    if (!props.projectPath) {
      setGitSummary({ branch: "", isRepo: false, files: [], rawDiff: "" })
      return
    }
    setGitSummary(await window.desktopAPI.getGitDiff(props.projectPath))
  }

  createEffect(() => {
    const p = props.projectPath
    setSelectedFile(null)
    setFileContent("")
    if (p) {
      void refreshFiles()
      void refreshDiff()
    } else {
      setFiles([])
      setGitSummary({ branch: "", isRepo: false, files: [], rawDiff: "" })
    }
  })

  const openFile = async (entry: FileEntry) => {
    if (!props.projectPath) return
    setSelectedFile(entry.relativePath)
    setFileContent(await window.desktopAPI.readProjectFile(props.projectPath, entry.relativePath))
  }

  const syncPreviewBounds = () => {
    const el = previewSlotEl()
    if (props.activeTab !== "preview" || !el) {
      props.onPreviewBoundsChange(null)
      return
    }
    const rect = el.getBoundingClientRect()
    if (rect.width < 10 || rect.height < 10) {
      props.onPreviewBoundsChange(null)
      return
    }
    props.onPreviewBoundsChange({
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
    })
  }

  createEffect(() => {
    const el = previewSlotEl()
    const isPreview = props.activeTab === "preview"
    showConsole()

    if (!isPreview || !el) {
      props.onPreviewBoundsChange(null)
      return
    }

    syncPreviewBounds()
    const ro = new ResizeObserver(() => syncPreviewBounds())
    ro.observe(el)
    window.addEventListener("resize", syncPreviewBounds)
    onCleanup(() => {
      ro.disconnect()
      window.removeEventListener("resize", syncPreviewBounds)
      props.onPreviewBoundsChange(null)
    })
  })

  const submitCommand = async (e: Event) => {
    e.preventDefault()
    const command = cmd().trim()
    if (!command || !props.projectPath || runningCmd()) return
    setCmd("")
    setRunningCmd(true)
    try {
      await window.desktopAPI.runTerminalCommand(props.projectPath, command)
    } finally {
      setRunningCmd(false)
    }
  }

  return (
    <aside class="w-[44%] min-w-[360px] max-w-[680px] shrink-0 h-full bg-[#141414] border border-[#222222] rounded-[10px] flex flex-col overflow-hidden">
      {/* Compact OpenCode Card Header */}
      <div class="h-10 px-2.5 border-b border-[#1f1f1f] flex items-center justify-between gap-2 shrink-0">
        <div class="flex items-center gap-1">
          <button
            type="button"
            onClick={() => props.onTabChange("preview")}
            class={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] cursor-pointer transition-colors ${
              props.activeTab === "preview"
                ? "bg-[#222222] text-[#ededed]"
                : "text-[#8a8a8a] hover:text-[#ededed] hover:bg-[#1a1a1a]"
            }`}
          >
            <IconGlobe class="w-3.5 h-3.5" />
            <span>ブラウザ</span>
          </button>
          <button
            type="button"
            onClick={() => props.onTabChange("files")}
            class={`px-2.5 py-1 rounded-md text-[12px] cursor-pointer transition-colors ${
              props.activeTab === "files"
                ? "bg-[#222222] text-[#ededed]"
                : "text-[#8a8a8a] hover:text-[#ededed] hover:bg-[#1a1a1a]"
            }`}
          >
            ファイル
          </button>
          <button
            type="button"
            onClick={() => {
              props.onTabChange("diff")
              void refreshDiff()
            }}
            class={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[12px] cursor-pointer transition-colors ${
              props.activeTab === "diff"
                ? "bg-[#222222] text-[#ededed]"
                : "text-[#8a8a8a] hover:text-[#ededed] hover:bg-[#1a1a1a]"
            }`}
          >
            <IconGit class="w-3.5 h-3.5" />
            <span>Diff</span>
            <Show when={gitSummary().files.length > 0}>
              <span class="px-1 rounded text-[10px] bg-[#fab283]/20 text-[#fab283]">
                {gitSummary().files.length}
              </span>
            </Show>
          </button>
          <button
            type="button"
            onClick={() => props.onTabChange("terminal")}
            class={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[12px] cursor-pointer transition-colors ${
              props.activeTab === "terminal"
                ? "bg-[#222222] text-[#ededed]"
                : "text-[#8a8a8a] hover:text-[#ededed] hover:bg-[#1a1a1a]"
            }`}
          >
            <IconTerminal class="w-3.5 h-3.5" />
            <span>ターミナル</span>
          </button>
        </div>

        <div class="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              if (props.activeTab === "files") void refreshFiles()
              else if (props.activeTab === "diff") void refreshDiff()
              else if (props.activeTab === "preview") void window.desktopAPI.previewNavigate("reload")
            }}
            title="更新"
            class="p-1.5 rounded-md hover:bg-[#222222] text-[#8a8a8a] hover:text-[#ededed] cursor-pointer"
          >
            <IconRefresh class="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={props.onClose}
            title="ペインを閉じる"
            class="p-1.5 rounded-md hover:bg-[#222222] text-[#8a8a8a] hover:text-[#ededed] cursor-pointer"
          >
            <IconClose class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Preview Browser Tab */}
      <Show when={props.activeTab === "preview"}>
        <div class="flex-1 min-h-0 flex flex-col">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              props.onPreviewUrlChange(urlInput())
              void window.desktopAPI.previewNavigate("go", urlInput())
            }}
            class="px-2.5 py-2 border-b border-[#1f1f1f] flex items-center gap-1.5"
          >
            <button
              type="button"
              onClick={() => void window.desktopAPI.previewNavigate("back")}
              class="p-1 rounded hover:bg-[#222222] text-[#8a8a8a] cursor-pointer"
            >
              <IconChevronLeft class="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void window.desktopAPI.previewNavigate("forward")}
              class="p-1 rounded hover:bg-[#222222] text-[#8a8a8a] cursor-pointer"
            >
              <IconChevronRight class="w-3.5 h-3.5" />
            </button>
            <input
              type="text"
              value={urlInput()}
              onInput={(e) => setUrlInput(e.currentTarget.value)}
              placeholder="http://localhost:3000"
              class="flex-1 min-w-0 bg-[#0e0e0e] border border-[#242424] rounded-md px-2.5 py-1 text-[12px] text-[#d0d0d0] oc-mono focus:outline-none focus:border-[#3a3a3a]"
            />
            <button
              type="button"
              onClick={() => setShowConsole(!showConsole())}
              class={`px-2 py-1 rounded-md text-[11px] border cursor-pointer ${
                showConsole()
                  ? "bg-[#fab283]/15 border-[#fab283]/40 text-[#fab283]"
                  : "bg-[#1b1b1b] border-[#282828] text-[#8a8a8a]"
              }`}
            >
              Console ({props.previewLogs.length})
            </button>
          </form>

          <div ref={setPreviewSlotEl} class="flex-1 min-h-0 bg-[#141414] relative">
            <div class="absolute inset-0 flex flex-col items-center justify-center text-center px-6 text-[#666666] pointer-events-none">
              <IconGlobe class="w-5 h-5 mb-2 text-[#555555]" />
              <div class="text-xs text-[#9a9a9a]">ページを開く</div>
              <div class="text-[11px] mt-1">ローカルサーバーやプレビューURLを表示できます。</div>
            </div>
          </div>

          <Show when={showConsole()}>
            <div class="h-40 border-t border-[#222222] bg-[#0e0e0e] flex flex-col">
              <div class="px-2.5 py-1 border-b border-[#1f1f1f] flex items-center justify-between text-[11px] text-[#8a8a8a]">
                <span>Console (CDP)</span>
                <button
                  type="button"
                  onClick={props.onClearPreviewLogs}
                  class="hover:text-[#ededed] cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <div class="flex-1 overflow-y-auto p-2 space-y-1 text-[11px] oc-mono">
                <For each={props.previewLogs}>
                  {(entry) => (
                    <div
                      class={
                        entry.level === "error"
                          ? "text-[#fc533a]"
                          : entry.level === "warning"
                            ? "text-[#fcd53a]"
                            : "text-[#cccccc]"
                      }
                    >
                      [{entry.level}] {entry.text}
                    </div>
                  )}
                </For>
              </div>
            </div>
          </Show>
        </div>
      </Show>

      {/* Files Tab */}
      <Show when={props.activeTab === "files"}>
        <div class="flex-1 min-h-0 flex flex-col">
          <div class="h-1/2 overflow-y-auto p-1.5 border-b border-[#1f1f1f]">
            <Show
              when={props.projectPath}
              fallback={<div class="p-4 text-xs text-[#666666]">プロジェクトを選択してください。</div>}
            >
              <For each={files()}>
                {(entry) => (
                  <FileTreeNode
                    entry={entry}
                    depth={0}
                    selectedPath={selectedFile()}
                    onSelectFile={openFile}
                  />
                )}
              </For>
            </Show>
          </div>
          <div class="h-1/2 flex flex-col min-h-0 bg-[#0e0e0e]">
            <div class="px-3 py-1.5 text-[11px] text-[#8a8a8a] border-b border-[#1f1f1f] truncate oc-mono">
              {selectedFile() ?? "ファイル未選択"}
            </div>
            <pre class="flex-1 overflow-auto p-3 text-[11.5px] leading-relaxed text-[#d4d4d4] oc-mono whitespace-pre">
              {fileContent()}
            </pre>
          </div>
        </div>
      </Show>

      {/* Git Diff Tab */}
      <Show when={props.activeTab === "diff"}>
        <div class="flex-1 overflow-y-auto p-2 space-y-3">
          <Show
            when={gitSummary().isRepo}
            fallback={<div class="p-4 text-xs text-[#666666]">Gitリポジトリではありません。</div>}
          >
            <div class="px-2.5 py-1.5 text-[11px] text-[#9a9a9a] flex items-center justify-between bg-[#1b1b1b] rounded-md border border-[#242424]">
              <span>Branch: <strong class="text-[#ededed]">{gitSummary().branch}</strong></span>
              <span>{gitSummary().files.length} changed</span>
            </div>
            <Show when={gitSummary().files.length === 0}>
              <div class="p-4 text-xs text-[#666666]">変更はありません。</div>
            </Show>
            <For each={gitSummary().files}>
              {(file) => (
                <div class="rounded-md border border-[#242424] bg-[#0e0e0e] overflow-hidden">
                  <div class="px-2.5 py-1.5 bg-[#191919] border-b border-[#222222] flex items-center justify-between gap-2 text-[11px]">
                    <span class="truncate text-[#ededed] oc-mono">{file.path}</span>
                    <div class="shrink-0 flex items-center gap-2 oc-mono">
                      <span class="text-[#c8ffc4]">+{file.additions}</span>
                      <span class="text-[#fc533a]">-{file.deletions}</span>
                    </div>
                  </div>
                  <Show when={file.patch}>
                    <div class="overflow-x-auto p-2 text-[11px] oc-mono leading-snug">
                      <For each={file.patch.split(/\r?\n/)}>
                        {(line) => {
                          const cls = line.startsWith("+") && !line.startsWith("+++")
                            ? "bg-[#12c905]/10 text-[#c8ffc4]"
                            : line.startsWith("-") && !line.startsWith("---")
                              ? "bg-[#fc533a]/12 text-[#fc533a]"
                              : line.startsWith("@@")
                                ? "text-[#edb2f1]"
                                : "text-[#8a8a8a]"
                          return <div class={`px-1 whitespace-pre ${cls}`}>{line}</div>
                        }}
                      </For>
                    </div>
                  </Show>
                </div>
              )}
            </For>
          </Show>
        </div>
      </Show>

      {/* Terminal Tab */}
      <Show when={props.activeTab === "terminal"}>
        <div class="flex-1 min-h-0 flex flex-col bg-[#0e0e0e]">
          <div class="px-3 py-1.5 border-b border-[#1f1f1f] flex items-center justify-between text-[11px] text-[#8a8a8a]">
            <span class="truncate oc-mono">{props.projectPath ?? "No workspace"}</span>
            <button
              type="button"
              onClick={props.onClearTerminal}
              class="hover:text-[#ededed] cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div class="flex-1 overflow-y-auto p-2.5 oc-mono text-[11.5px] leading-snug space-y-0.5">
            <For each={props.terminalLines}>
              {(line) => (
                <pre
                  class={`m-0 whitespace-pre-wrap break-all ${
                    line.stream === "stderr"
                      ? "text-[#fc533a]"
                      : line.stream === "system"
                        ? "text-[#fab283]"
                        : "text-[#d4d4d4]"
                  }`}
                >
                  {line.data}
                </pre>
              )}
            </For>
          </div>
          <form onSubmit={submitCommand} class="px-3 py-2 border-t border-[#1f1f1f] flex items-center gap-2 bg-[#141414]">
            <span class="text-[#fab283] oc-mono text-xs">$</span>
            <input
              type="text"
              value={cmd()}
              onInput={(e) => setCmd(e.currentTarget.value)}
              disabled={!props.projectPath || runningCmd()}
              placeholder={props.projectPath ? "コマンドを実行..." : "プロジェクトを選択してください"}
              class="flex-1 bg-transparent text-[#ededed] oc-mono text-[12px] focus:outline-none placeholder-[#555555]"
            />
          </form>
        </div>
      </Show>
    </aside>
  )
}
