import { randomUUID } from "node:crypto"
import type { ApprovalDecision, ApprovalRequest } from "../../shared/types"

export class ApprovalManager {
  private readonly sessionAllowedTools = new Set<string>()
  private readonly pending = new Map<string, (decision: ApprovalDecision) => void>()

  constructor(private readonly sendToRenderer: (req: ApprovalRequest) => void) {}

  resetSession(): void {
    this.sessionAllowedTools.clear()
  }

  async requestApproval(tool: string, summary: string, args: Record<string, unknown>): Promise<boolean> {
    if (this.sessionAllowedTools.has(tool)) {
      return true
    }

    const id = randomUUID()
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id)
          resolve(false)
        }
      }, 120_000)

      this.pending.set(id, (decision) => {
        clearTimeout(timer)
        if (decision === "allow_session") {
          this.sessionAllowedTools.add(tool)
          resolve(true)
        } else {
          resolve(decision === "allow_once")
        }
      })

      this.sendToRenderer({ id, tool, summary, args })
    })
  }

  respond(id: string, decision: ApprovalDecision): void {
    const resolver = this.pending.get(id)
    if (!resolver) return
    this.pending.delete(id)
    resolver(decision)
  }
}
