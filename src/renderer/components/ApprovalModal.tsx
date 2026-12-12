import type { ApprovalDecision, ApprovalRequest } from "../../shared/types"

interface ApprovalModalProps {
  request: ApprovalRequest | null
  onDecision: (id: string, decision: ApprovalDecision) => void
}

export function ApprovalModal(props: ApprovalModalProps) {
  const req = () => props.request
  if (!req()) return null

  return (
    <div class="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4">
      <div class="w-full max-w-lg bg-[#1c1c1c] border border-[#fab283]/50 rounded-lg shadow-2xl overflow-hidden">
        <div class="px-4 py-3 bg-[#161616] border-b border-[#282828] flex items-center justify-between">
          <span class="text-sm font-semibold text-[#fab283]">MCP Action Approval Required</span>
          <span class="text-[11px] px-2 py-0.5 rounded bg-[#262626] oc-mono text-[#ededed]">
            {req()!.tool}
          </span>
        </div>

        <div class="p-4 space-y-3">
          <div class="text-xs text-[#ededed]">{req()!.summary}</div>
          <pre class="p-2.5 rounded bg-[#141414] border border-[#282828] text-[11px] oc-mono text-[#d0d0d0] max-h-48 overflow-auto whitespace-pre-wrap">
            {JSON.stringify(req()!.args, null, 2)}
          </pre>
        </div>

        <div class="px-4 py-3 bg-[#161616] border-t border-[#282828] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => props.onDecision(req()!.id, "deny")}
            class="px-3 py-1.5 rounded bg-[#2a1816] hover:bg-[#3a1f1c] border border-[#fc533a]/40 text-xs text-[#fc533a] cursor-pointer"
          >
            Deny
          </button>
          <button
            type="button"
            onClick={() => props.onDecision(req()!.id, "allow_once")}
            class="px-3 py-1.5 rounded bg-[#262626] hover:bg-[#323232] border border-[#3a3a3a] text-xs text-[#ededed] cursor-pointer"
          >
            Allow Once
          </button>
          <button
            type="button"
            onClick={() => props.onDecision(req()!.id, "allow_session")}
            class="px-3 py-1.5 rounded bg-[#fab283] hover:opacity-90 text-xs font-semibold text-[#141414] cursor-pointer"
          >
            Auto-Allow ({req()!.tool}) in Session
          </button>
        </div>
      </div>
    </div>
  )
}
