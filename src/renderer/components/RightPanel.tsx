import { createEffect, createSignal, For, onCleanup, Show } from "solid-js"
import type { FileEntry, PreviewConsoleEntry, ViewBounds, WorkspaceGitSummary } from "../../shared/types"
import { IconChevronLeft, IconChevronRight, IconFile, IconFolder, IconGit, IconGlobe, IconRefresh } from "./Icons"

export type RightPanelTab = "files" | "diff" | "preview"

interface RightPanelProps {
  projectPath: string | null
  activeTab: RightPanelTab
  onTabChange: (tab: RightPanelTab) => void
  previewUrl: string
  onPreviewUrlChange: (url: string) => void
  previewLogs: PreviewConsoleEntry[]
  onClearPreviewLogs: () => void
  onPreviewBoundsChange: (bounds: ViewBounds | null) => void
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
            ? "bg-[#282828] text-[#ededed]"
            : "text-[#a0a0a0] hover:bg-[#222222] hover:text-[#ededed]"
        }`}
      >
        <Show
          when={props.entry.isDirectory}
          fallback={<IconFile class="w-3.5 h-3.5 shrink-0 text-[#707070]" />}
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
  let previewSlotRef: HTMLDivElement | undefined
  let previewObserver: ResizeObserver | undefined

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
    const list = await window.desktopAPI.listFiles(props.projectPath)
    setFiles(list)
  }

  const refreshDiff = async () => {
    if (!props.projectPath) {
      setGitSummary({ branch: "", isRepo: false, files: [], rawDiff: "" })
      return
    }
    const summary = await window.desktopAPI.getGitDiff(props.projectPath)
    setGitSummary(summary)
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
    const content = await window.desktopAPI.readProjectFile(props.projectPath, entry.relativePath)
    setFileContent(content)
  }

  const syncPreviewBounds = () => {
    if (props.activeTab !== "preview" || !previewSlotRef) {
      props.onPreviewBoundsChange(null)
      return
    }
    const rect = previewSlotRef.getBoundingClientRect()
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
    const isPreview = props.activeTab === "preview"
    showConsole()
    if (!isPreview) {
      previewObserver?.disconnect()
      previewObserver = undefined
      props.onPreviewBoundsChange(null)
      return
    }
    queueMicrotask(() => {
      syncPreviewBounds()
      if (previewSlotRef) {
        previewObserver?.disconnect()
        previewObserver = new ResizeObserver(() => syncPreviewBounds())
        previewObserver.observe(previewSlotRef)
      }
    })
  })

  onCleanup(() => {
    previewObserver?.disconnect()
    window.removeEventListener("resize", syncPreviewBounds)
    props.onPreviewBoundsChange(null)
  })

  window.addEventListener("resize", syncPreviewBounds)

  return (
    <aside class="w-[400px] shrink-0 h-full bg-[#181818] border-l border-[#282828] flex flex-col">
      {/* Tabs */}
      <div class="h-10 px-2 border-b border-[#232323] flex items-center justify-between">
        <div class="flex items-center gap-1">
          <button
            type="button"
            onClick={() => props.onTabChange("files")}
            class={`px-2.5 py-1 rounded text-[12px] font-medium cursor-pointer ${
              props.activeTab === "files"
                ? "bg-[#262626] text-[#ededed]"
                : "text-[#8a8a8a] hover:text-[#ededed]"
            }`}
          >
            Files
          </button>
          <button
            type="button"
            onClick={() => {
              props.onTabChange("diff")
              void refreshDiff()
            }}
            class={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-medium cursor-pointer ${
              props.activeTab === "diff"
                ? "bg-[#262626] text-[#ededed]"
                : "text-[#8a8a8a] hover:text-[#ededed]"
            }`}
          >
            <IconGit class="w-3.5 h-3.5" />
            <span>Diff</span>
            <Show when={gitSummary().files.length > 0}>
              <span class="px-1.5 rounded-full text-[10px] bg-[#fab283]/20 text-[#fab283]">
                {gitSummary().files.length}
              </span>
            </Show>
          </button>
          <button
            type="button"
            onClick={() => props.onTabChange("preview")}
            class={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-medium cursor-pointer ${
              props.activeTab === "preview"
                ? "bg-[#262626] text-[#ededed]"
                : "text-[#8a8a8a] hover:text-[#ededed]"
            }`}
          >
            <IconGlobe class="w-3.5 h-3.5" />
            <span>Preview</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            if (props.activeTab === "files") void refreshFiles()
            else if (props.activeTab === "diff") void refreshDiff()
            else void window.desktopAPI.previewNavigate("reload")
          }}
          title="Refresh"
          class="p-1.5 rounded hover:bg-[#262626] text-[#8a8a8a] hover:text-[#ededed] cursor-pointer"
        >
          <IconRefresh class="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Tab Content */}
      <Show when={props.activeTab === "files"}>
        <div class="flex-1 min-h-0 flex flex-col">
          <div class="h-1/2 overflow-y-auto p-1.5 border-b border-[#232323]">
            <Show
              when={props.projectPath}
              fallback={<div class="p-4 text-xs text-[#707070]">Select a project to browse files.</div>}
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
          <div class="h-1/2 flex flex-col min-h-0 bg-[#141414]">
            <div class="px-3 py-1.5 text-[11px] text-[#8a8a8a] border-b border-[#232323] truncate oc-mono">
              {selectedFile() ?? "No file selected"}
            </div>
            <pre class="flex-1 overflow-auto p-3 text-[11.5px] leading-relaxed text-[#d4d4d4] oc-mono whitespace-pre">
              {fileContent()}
            </pre>
          </div>
        </div>
      </Show>

      <Show when={props.activeTab === "diff"}>
        <div class="flex-1 overflow-y-auto p-2 space-y-3">
          <Show
            when={gitSummary().isRepo}
            fallback={<div class="p-4 text-xs text-[#707070]">Not a git repository or no project selected.</div>}
          >
            <div class="px-2 py-1 text-[11px] text-[#a0a0a0] flex items-center justify-between bg-[#1e1e1e] rounded border border-[#282828]">
              <span>Branch: <strong class="text-[#ededed]">{gitSummary().branch}</strong></span>
              <span>{gitSummary().files.length} changed</span>
            </div>
            <Show when={gitSummary().files.length === 0}>
              <div class="p-4 text-xs text-[#707070]">Working tree clean.</div>
            </Show>
            <For each={gitSummary().files}>
              {(file) => (
                <div class="rounded border border-[#282828] bg-[#141414] overflow-hidden">
                  <div class="px-2.5 py-1.5 bg-[#1e1e1e] border-b border-[#282828] flex items-center justify-between gap-2 text-[11px]">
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

      <Show when={props.activeTab === "preview"}>
        <div class="flex-1 min-h-0 flex flex-col">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              props.onPreviewUrlChange(urlInput())
              void window.desktopAPI.previewNavigate("go", urlInput())
            }}
            class="p-2 border-b border-[#232323] flex items-center gap-1.5"
          >
            <button
              type="button"
              onClick={() => void window.desktopAPI.previewNavigate("back")}
              class="p-1 rounded hover:bg-[#262626] text-[#a0a0a0] cursor-pointer"
            >
              <IconChevronLeft class="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void window.desktopAPI.previewNavigate("forward")}
              class="p-1 rounded hover:bg-[#262626] text-[#a0a0a0] cursor-pointer"
            >
              <IconChevronRight class="w-3.5 h-3.5" />
            </button>
            <input
              type="text"
              value={urlInput()}
              onInput={(e) => setUrlInput(e.currentTarget.value)}
              placeholder="http://localhost:3000"
              class="flex-1 min-w-0 bg-[#141414] border border-[#2d2d2d] rounded px-2 py-1 text-[12px] text-[#ededed] oc-mono focus:outline-none focus:border-[#fab283]"
            />
            <button
              type="button"
              onClick={() => setShowConsole(!showConsole())}
              class={`px-2 py-1 rounded text-[11px] border cursor-pointer ${
                showConsole()
                  ? "bg-[#fab283]/15 border-[#fab283]/40 text-[#fab283]"
                  : "bg-[#232323] border-[#303030] text-[#a0a0a0]"
              }`}
            >
              Console ({props.previewLogs.length})
            </button>
          </form>

          {/* Native Preview WebContentsView Host */}
          <div ref={previewSlotRef} class="flex-1 min-h-0 bg-[#141414] relative">
            <div class="absolute inset-0 flex items-center justify-center text-xs text-[#505050] pointer-events-none">
              Preview Browser Host ({urlInput()})
            </div>
          </div>

          <Show when={showConsole()}>
            <div class="h-40 border-t border-[#282828] bg-[#141414] flex flex-col">
              <div class="px-2.5 py-1 border-b border-[#232323] flex items-center justify-between text-[11px] text-[#8a8a8a]">
                <span>Console Logs (CDP)</span>
                <button
                  type="button"
                  onClick={props.onClearPreviewLogs}
                  class="text-[#a0a0a0] hover:text-[#ededed] cursor-pointer"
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
    </aside>
  )
}
