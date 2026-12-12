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
    <aside class="w-[260px] shrink-0 h-full bg-[#161616] border-r border-[#282828] flex flex-col select-none">
      {/* Brand + New Project */}
      <div class="h-11 px-3 flex items-center justify-between border-b border-[#232323]">
        <div class="flex items-center gap-2">
          <div class="w-5 h-5 rounded bg-[#fab283]/15 border border-[#fab283]/40 flex items-center justify-center text-[11px] font-semibold text-[#fab283]">
            OC
          </div>
          <span class="font-semibold text-[13px] tracking-tight text-[#ededed]">OpenCode</span>
        </div>
        <button
          type="button"
          onClick={props.onAddProject}
          title="Open Project Folder"
          class="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-[#232323] hover:bg-[#2c2c2c] text-[#ededed] border border-[#323232] transition-colors cursor-pointer"
        >
          <IconPlus class="w-3.5 h-3.5 text-[#fab283]" />
          <span>Project</span>
        </button>
      </div>

      {/* Project & Session List */}
      <div class="flex-1 overflow-y-auto px-2 py-2 space-y-2">
        <Show
          when={props.projects.length > 0}
          fallback={
            <div class="px-3 py-8 text-center text-[#707070] text-xs space-y-2">
              <p>No projects added yet.</p>
              <button
                type="button"
                onClick={props.onAddProject}
                class="px-3 py-1.5 rounded bg-[#232323] hover:bg-[#2a2a2a] text-[#ededed] border border-[#323232] text-xs cursor-pointer"
              >
                + Select Workspace Folder
              </button>
            </div>
          }
        >
          <For each={props.projects}>
            {(project) => {
              const isActive = () => project.id === props.activeProjectId
              return (
                <div
                  class={`rounded-md border transition-colors ${
                    isActive()
                      ? "bg-[#1c1c1c] border-[#303030]"
                      : "bg-transparent border-transparent hover:bg-[#1a1a1a]"
                  }`}
                >
                  <div class="group flex items-center justify-between px-2 py-1.5 gap-1">
                    <button
                      type="button"
                      onClick={() => props.onSelectProject(project.id)}
                      class="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                      title={project.localPath}
                    >
                      <IconFolder
                        class={`w-3.5 h-3.5 shrink-0 ${isActive() ? "text-[#fab283]" : "text-[#707070]"}`}
                      />
                      <span
                        class={`truncate text-[12px] font-medium ${
                          isActive() ? "text-[#ededed]" : "text-[#a0a0a0]"
                        }`}
                      >
                        {project.name}
                      </span>
                    </button>
                    <div class="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => props.onCreateSession(project.id)}
                        title="New Web AI Session"
                        class="p-1 rounded hover:bg-[#282828] text-[#a0a0a0] hover:text-[#ededed] cursor-pointer"
                      >
                        <IconPlus class="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onRemoveProject(project.id)}
                        title="Remove Project"
                        class="p-1 rounded hover:bg-[#282828] text-[#707070] hover:text-[#fc533a] cursor-pointer"
                      >
                        <IconTrash class="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Sessions for active or expanded project */}
                  <Show when={isActive()}>
                    <div class="px-1.5 pb-1.5 space-y-0.5">
                      <For each={project.sessions}>
                        {(session) => {
                          const isSessionActive = () => project.activeSessionId === session.id
                          return (
                            <div
                              class={`group/sess flex items-center justify-between rounded px-2 py-1 text-[12px] transition-colors ${
                                isSessionActive()
                                  ? "bg-[#262626] text-[#ededed]"
                                  : "text-[#8a8a8a] hover:bg-[#222222] hover:text-[#d0d0d0]"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => props.onSelectSession(project.id, session.id)}
                                class="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer"
                                title={session.threadUrl}
                              >
                                <span class="truncate">{session.title}</span>
                                <span class="shrink-0 text-[10px] px-1.5 py-0.2 rounded bg-[#181818] border border-[#2d2d2d] text-[#a0a0a0]">
                                  {siteName(session.siteId)}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => props.onDeleteSession(project.id, session.id)}
                                title="Delete Session"
                                class="ml-1 p-0.5 rounded opacity-0 group-hover/sess:opacity-100 hover:bg-[#323232] text-[#707070] hover:text-[#fc533a] cursor-pointer"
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

      {/* Footer note */}
      <div class="px-3 py-2 border-t border-[#232323] text-[11px] text-[#707070] flex items-center justify-between">
        <span>WebView Mode</span>
        <span class="text-[#505050]">v2.5.1</span>
      </div>
    </aside>
  )
}
