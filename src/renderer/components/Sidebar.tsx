import { For, Show } from "solid-js"
import type { Project, WebAiSite } from "../../shared/types"
import { IconFolder, IconPlus, IconTrash } from "./Icons"

interface SidebarProps {
  projects: Project[]
  activeProjectId: string | null
  sites: WebAiSite[]
  onAddProject: () => void
  onSelectProject: (projectId: string) => void
  onRemoveProject: (projectId: string) => void
  onCreateSession: (projectId: string) => void
  onSelectSession: (projectId: string, sessionId: string) => void
  onDeleteSession: (projectId: string, sessionId: string) => void
}

export function Sidebar(props: SidebarProps) {
  const siteName = (siteId: string) => props.sites.find((s) => s.id === siteId)?.name ?? siteId

  return (
    <aside class="w-[248px] shrink-0 h-full bg-[#141414] border border-[#222222] rounded-[10px] flex flex-col select-none overflow-hidden">
      <div class="h-10 px-3 flex items-center justify-between border-b border-[#1f1f1f]">
        <span class="text-[12px] font-medium text-[#9a9a9a]">プロジェクト</span>
        <button
          type="button"
          onClick={props.onAddProject}
          title="プロジェクトフォルダを開く"
          class="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-[#1b1b1b] hover:bg-[#242424] text-[#ededed] border border-[#2a2a2a] transition-colors cursor-pointer"
        >
          <IconPlus class="w-3 h-3 text-[#fab283]" />
          <span>追加</span>
        </button>
      </div>

      <div class="flex-1 overflow-y-auto px-2 py-2 space-y-1.5">
        <Show
          when={props.projects.length > 0}
          fallback={
            <div class="px-3 py-8 text-center text-[#666666] text-xs space-y-2.5">
              <p>プロジェクトがありません</p>
              <button
                type="button"
                onClick={props.onAddProject}
                class="px-3 py-1.5 rounded-md bg-[#1b1b1b] hover:bg-[#242424] text-[#ededed] border border-[#2a2a2a] text-xs cursor-pointer"
              >
                + フォルダを選択
              </button>
            </div>
          }
        >
          <For each={props.projects}>
            {(project) => {
              const isActive = () => project.id === props.activeProjectId
              const badge = () => (project.name.trim()[0] || "P").toUpperCase()
              return (
                <div
                  class={`rounded-lg transition-colors ${
                    isActive() ? "bg-[#1a1a1a]" : "hover:bg-[#181818]"
                  }`}
                >
                  <div class="group flex items-center justify-between px-2 py-1.5 gap-1">
                    <button
                      type="button"
                      onClick={() => props.onSelectProject(project.id)}
                      class="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                      title={project.localPath}
                    >
                      <span
                        class={`w-5 h-5 rounded flex items-center justify-center text-[11px] font-semibold shrink-0 ${
                          isActive()
                            ? "bg-[#2a2a2a] text-[#ededed]"
                            : "bg-[#202020] text-[#8a8a8a]"
                        }`}
                      >
                        {badge()}
                      </span>
                      <span
                        class={`truncate text-[12px] font-medium ${
                          isActive() ? "text-[#ededed]" : "text-[#9a9a9a]"
                        }`}
                      >
                        {project.name}
                      </span>
                    </button>
                    <div class="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => props.onCreateSession(project.id)}
                        title="新しいセッション"
                        class="p-1 rounded hover:bg-[#262626] text-[#9a9a9a] hover:text-[#ededed] cursor-pointer"
                      >
                        <IconPlus class="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onRemoveProject(project.id)}
                        title="プロジェクト削除"
                        class="p-1 rounded hover:bg-[#262626] text-[#666666] hover:text-[#fc533a] cursor-pointer"
                      >
                        <IconTrash class="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <Show when={isActive()}>
                    <div class="px-1.5 pb-1.5 space-y-0.5">
                      <For each={project.sessions}>
                        {(session) => {
                          const isSessionActive = () => project.activeSessionId === session.id
                          return (
                            <div
                              class={`group/sess flex items-center justify-between rounded-md px-2 py-1 text-[12px] transition-colors ${
                                isSessionActive()
                                  ? "bg-[#242424] text-[#ededed]"
                                  : "text-[#8a8a8a] hover:bg-[#202020] hover:text-[#d0d0d0]"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => props.onSelectSession(project.id, session.id)}
                                class="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer"
                                title={session.threadUrl}
                              >
                                <span class="truncate">{session.title}</span>
                                <span class="shrink-0 text-[10px] px-1.5 rounded bg-[#141414] border border-[#282828] text-[#8a8a8a]">
                                  {siteName(session.siteId)}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => props.onDeleteSession(project.id, session.id)}
                                title="セッション削除"
                                class="ml-1 p-0.5 rounded opacity-0 group-hover/sess:opacity-100 hover:bg-[#303030] text-[#666666] hover:text-[#fc533a] cursor-pointer"
                              >
                                <IconTrash class="w-3 h-3" />
                              </button>
                            </div>
                          )
                        }}
                      </For>
                    </div>
                  </Show>
                </div>
              )
            }}
          </For>
        </Show>
      </div>

      <div class="px-3 py-2 border-t border-[#1f1f1f] text-[11px] text-[#666666] flex items-center justify-between">
        <span class="flex items-center gap-1.5">
          <IconFolder class="w-3.5 h-3.5" />
          <span>Workspace</span>
        </span>
        <span class="text-[#4a4a4a]">v2.5.1</span>
      </div>
    </aside>
  )
}
