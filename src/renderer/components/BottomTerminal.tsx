import { createSignal, For } from "solid-js"
import type { TerminalOutputEvent } from "../../shared/types"
import { IconTerminal } from "./Icons"

interface BottomTerminalProps {
  projectPath: string | null
  lines: TerminalOutputEvent[]
  onClear: () => void
  onClose: () => void
}

export function BottomTerminal(props: BottomTerminalProps) {
  const [cmd, setCmd] = createSignal("")
  const [runningId, setRunningId] = createSignal<string | null>(null)
  let logRef: HTMLDivElement | undefined

  const submit = async (e: Event) => {
    e.preventDefault()
    const command = cmd().trim()
    if (!command || !props.projectPath) return
    setCmd("")
    setRunningId("active")
    await window.desktopAPI.runTerminalCommand(props.projectPath, command)
    setRunningId(null)
    if (logRef) logRef.scrollTop = logRef.scrollHeight
  }

  return (
    <div class="h-52 shrink-0 border-t border-[#282828] bg-[#141414] flex flex-col">
      <div class="h-8 px-3 border-b border-[#232323] bg-[#181818] flex items-center justify-between text-[11.5px]">
        <div class="flex items-center gap-2 text-[#ededed]">
          <IconTerminal class="w-3.5 h-3.5 text-[#fab283]" />
          <span class="font-medium">Terminal</span>
          <span class="text-[#707070] oc-mono truncate max-w-[360px]">
            {props.projectPath ?? "No workspace selected"}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            onClick={props.onClear}
            class="px-2 py-0.5 rounded hover:bg-[#262626] text-[#8a8a8a] hover:text-[#ededed] cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={props.onClose}
            class="px-2 py-0.5 rounded hover:bg-[#262626] text-[#8a8a8a] hover:text-[#ededed] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      <div ref={logRef} class="flex-1 overflow-y-auto p-2.5 oc-mono text-[12px] leading-snug space-y-0.5">
        <For each={props.lines}>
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

      <form onSubmit={submit} class="px-3 py-1.5 border-t border-[#232323] flex items-center gap-2 bg-[#161616]">
        <span class="text-[#fab283] oc-mono text-xs">$</span>
        <input
          type="text"
          value={cmd()}
          onInput={(e) => setCmd(e.currentTarget.value)}
          disabled={!props.projectPath || runningId() !== null}
          placeholder={
            props.projectPath
              ? "Run shell command in active project folder..."
              : "Select a project first..."
          }
          class="flex-1 bg-transparent text-[#ededed] oc-mono text-[12px] focus:outline-none placeholder-[#505050]"
        />
      </form>
    </div>
  )
}
