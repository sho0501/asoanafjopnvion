import { type ChildProcess, execFile, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { promisify } from "node:util"
import { createPatch } from "diff"
import type { McpConfig, McpToolCategory } from "../../shared/types"
import type { PreviewViewManager } from "../webview/preview-view-manager"
import { createProjectIgnore, resolveSafeProjectPath } from "../workspace/workspace-service"
import type { ApprovalManager } from "./approval"

const execFileAsync = promisify(execFile)

export interface McpToolDef {
  name: string
  category: McpToolCategory
  description: string
  inputSchema: Record<string, unknown>
}

export interface McpToolResult {
  content: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }>
  isError?: boolean
}

interface TrackedProcess {
  id: string
  command: string
  status: "running" | "exited"
  code: number | null
  output: string
  startedAt: number
  child?: ChildProcess
}

const MAX_OUTPUT_BYTES = 64 * 1024

export const MCP_TOOLS: McpToolDef[] = [
  // Files
  {
    name: "read_file",
    category: "files",
    description: "Read a file inside the active project directory (optional startLine/endLine).",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        startLine: { type: "number" },
        endLine: { type: "number" },
      },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    category: "files",
    description: "Write or overwrite a file inside the active project directory.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        content: { type: "string" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    category: "files",
    description: "Replace an exact target text block inside a project file.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        target: { type: "string" },
        replacement: { type: "string" },
      },
      required: ["path", "target", "replacement"],
    },
  },
  {
    name: "list_dir",
    category: "files",
    description: "List files and directories inside the active project directory.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
      },
    },
  },
  // Search
  {
    name: "grep_search",
    category: "search",
    description: "Search text/regex across project files respecting .gitignore.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        isRegex: { type: "boolean" },
        maxResults: { type: "number" },
      },
      required: ["query"],
    },
  },
  {
    name: "glob_files",
    category: "search",
    description: "Find files matching a glob/substring pattern respecting .gitignore.",
    inputSchema: {
      type: "object",
      properties: {
        pattern: { type: "string" },
        limit: { type: "number" },
      },
      required: ["pattern"],
    },
  },
  // Shell
  {
    name: "bash_exec",
    category: "shell",
    description: "Execute a shell command in the active project directory (requires approval).",
    inputSchema: {
      type: "object",
      properties: {
        command: { type: "string" },
        timeoutMs: { type: "number" },
      },
      required: ["command"],
    },
  },
  {
    name: "process_status",
    category: "shell",
    description: "Check recent or running shell process status and output.",
    inputSchema: {
      type: "object",
      properties: {
        processId: { type: "string" },
      },
    },
  },
  // LSP
  {
    name: "lsp_diagnostics",
    category: "lsp",
    description: "Run TypeScript/workspace diagnostics for a file or project.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
      },
    },
  },
  {
    name: "lsp_definition",
    category: "lsp",
    description: "Find symbol definition locations in the project.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string" },
        path: { type: "string" },
        line: { type: "number" },
        character: { type: "number" },
      },
    },
  },
  {
    name: "lsp_references",
    category: "lsp",
    description: "Find symbol references across the project.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string" },
        path: { type: "string" },
        line: { type: "number" },
        character: { type: "number" },
      },
    },
  },
  // Preview Browser (exclusively preview view, never AI WebView)
  {
    name: "browser_open",
    category: "browser",
    description: "Open a URL in the built-in Preview Browser.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
      },
      required: ["url"],
    },
  },
  {
    name: "browser_click",
    category: "browser",
    description: "Click a selector or coordinates in the Preview Browser.",
    inputSchema: {
      type: "object",
      properties: {
        selector: { type: "string" },
        x: { type: "number" },
        y: { type: "number" },
      },
    },
  },
  {
    name: "browser_type",
    category: "browser",
    description: "Type text into an input selector in the Preview Browser.",
    inputSchema: {
      type: "object",
      properties: {
        selector: { type: "string" },
        text: { type: "string" },
        submit: { type: "boolean" },
      },
      required: ["selector", "text"],
    },
  },
  {
    name: "browser_snapshot",
    category: "browser",
    description: "Get DOM text summary, interactive elements, and optional PNG screenshot of Preview Browser.",
    inputSchema: {
      type: "object",
      properties: {
        includeScreenshot: { type: "boolean" },
      },
    },
  },
  {
    name: "browser_console_logs",
    category: "browser",
    description: "Read console logs captured from the Preview Browser via CDP.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  // Git & Safety
  {
    name: "git_status",
    category: "git",
    description: "Get git branch and status of the active project.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "git_diff",
    category: "git",
    description: "Get git diff of the active project.",
    inputSchema: {
      type: "object",
      properties: {
        staged: { type: "boolean" },
      },
    },
  },
  {
    name: "workspace_checkpoint",
    category: "git",
    description: "Create a safe git stash/snapshot checkpoint before risky edits (requires approval).",
    inputSchema: {
      type: "object",
      properties: {
        message: { type: "string" },
      },
    },
  },
  // Handoff
  {
    name: "save_handoff",
    category: "handoff",
    description: "Save AI session handoff notes to .ai-context/handoff.md with git diff summary.",
    inputSchema: {
      type: "object",
      properties: {
        summary: { type: "string" },
        nextSteps: { type: "string" },
      },
      required: ["summary"],
    },
  },
  {
    name: "load_handoff",
    category: "handoff",
    description: "Load .ai-context/handoff.md and current git diff summary for context continuity.",
    inputSchema: { type: "object", properties: {} },
  },
]

function textResult(text: string, isError = false): McpToolResult {
  return { content: [{ type: "text", text }], isError }
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "___GLOBSTAR___")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    .replace(/___GLOBSTAR___/g, ".*")
  return new RegExp(escaped, "i")
}

function collectProjectFiles(projectRoot: string, maxFiles = 3000): string[] {
  const ig = createProjectIgnore(projectRoot)
  const files: string[] = []

  const walk = (dir: string) => {
    if (files.length >= maxFiles) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) break
      if (entry.name === ".git" || entry.name === "node_modules") continue
      const full = path.join(dir, entry.name)
      const rel = path.relative(projectRoot, full).replace(/\\/g, "/")
      if (ig.ignores(entry.isDirectory() ? `${rel}/` : rel)) continue
      if (entry.isDirectory()) walk(full)
      else files.push(rel)
    }
  }
  walk(projectRoot)
  return files
}

export class McpToolExecutor {
  private readonly processes = new Map<string, TrackedProcess>()

  constructor(
    private readonly getProjectRoot: () => string | null,
    private readonly getMcpConfig: () => McpConfig,
    private readonly previewManager: PreviewViewManager,
    private readonly approvalManager: ApprovalManager,
  ) {}

  getEnabledTools(): McpToolDef[] {
    const cats = this.getMcpConfig().categories
    return MCP_TOOLS.filter((t) => cats[t.category])
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    const def = MCP_TOOLS.find((t) => t.name === name)
    if (!def) return textResult(`Unknown tool: ${name}`, true)
    if (!this.getMcpConfig().categories[def.category]) {
      return textResult(`Tool category '${def.category}' is disabled in settings`, true)
    }

    const projectRoot = this.getProjectRoot()
    const needsProject = def.category !== "browser"
    if (needsProject && (!projectRoot || !existsSync(projectRoot))) {
      return textResult("No active project folder selected in OpenCode WebView.", true)
    }

    try {
      switch (name) {
        case "read_file": {
          const abs = resolveSafeProjectPath(projectRoot!, String(args.path || ""))
          const content = readFileSync(abs, "utf8")
          const lines = content.split(/\r?\n/)
          const start = typeof args.startLine === "number" ? Math.max(1, args.startLine) : 1
          const end = typeof args.endLine === "number" ? Math.min(lines.length, args.endLine) : lines.length
          const slice = lines.slice(start - 1, end).map((l, i) => `${start + i}: ${l}`).join("\n")
          return textResult(slice.slice(0, MAX_OUTPUT_BYTES))
        }

        case "write_file": {
          const relPath = String(args.path || "")
          const abs = resolveSafeProjectPath(projectRoot!, relPath)
          const exists = existsSync(abs)
          if (exists) {
            const ok = await this.approvalManager.requestApproval(
              "write_file",
              `Overwrite existing file: ${relPath}`,
              { path: relPath, bytes: String(args.content ?? "").length },
            )
            if (!ok) return textResult("Action denied by user.", true)
          }
          mkdirSync(path.dirname(abs), { recursive: true })
          const content = String(args.content ?? "")
          writeFileSync(abs, content, "utf8")
          return textResult(`Wrote ${content.length} chars to ${relPath}`)
        }

        case "edit_file": {
          const relPath = String(args.path || "")
          const abs = resolveSafeProjectPath(projectRoot!, relPath)
          const original = readFileSync(abs, "utf8")
          const target = String(args.target ?? "")
          const replacement = String(args.replacement ?? "")
          if (!target || !original.includes(target)) {
            return textResult(`Target block not found in ${relPath}`, true)
          }
          const updated = original.replace(target, replacement)
          writeFileSync(abs, updated, "utf8")
          const patch = createPatch(relPath, original, updated)
          return textResult(patch)
        }

        case "list_dir": {
          const relPath = String(args.path || ".")
          const abs = resolveSafeProjectPath(projectRoot!, relPath)
          const entries = readdirSync(abs, { withFileTypes: true })
            .map((e) => `${e.isDirectory() ? "[DIR]" : "[FILE]"} ${e.name}`)
            .sort()
          return textResult(entries.join("\n") || "(empty directory)")
        }

        case "grep_search": {
          const query = String(args.query || "")
          const isRegex = Boolean(args.isRegex)
          const maxResults = typeof args.maxResults === "number" ? args.maxResults : 100
          const re = isRegex ? new RegExp(query, "i") : null
          const files = collectProjectFiles(projectRoot!)
          const matches: string[] = []
          for (const rel of files) {
            if (matches.length >= maxResults) break
            const abs = path.join(projectRoot!, rel)
            try {
              if (statSync(abs).size > 512 * 1024) continue
              const lines = readFileSync(abs, "utf8").split(/\r?\n/)
              for (let i = 0; i < lines.length; i++) {
                const line = lines[i]
                const hit = re ? re.test(line) : line.toLowerCase().includes(query.toLowerCase())
                if (hit) {
                  matches.push(`${rel}:${i + 1}: ${line.trim().slice(0, 200)}`)
                  if (matches.length >= maxResults) break
                }
              }
            } catch {
              // ignore binary/unreadable files
            }
          }
          return textResult(matches.join("\n") || "No matches found.")
        }

        case "glob_files": {
          const pattern = String(args.pattern || "*")
          const limit = typeof args.limit === "number" ? args.limit : 200
          const re = globToRegex(pattern)
          const files = collectProjectFiles(projectRoot!)
          const matched = files.filter((f) => re.test(f)).slice(0, limit)
          return textResult(matched.join("\n") || "No matching files.")
        }

        case "bash_exec": {
          const command = String(args.command || "").trim()
          if (!command) return textResult("Command is required", true)
          const ok = await this.approvalManager.requestApproval(
            "bash_exec",
            `Execute shell command in ${path.basename(projectRoot!)}`,
            { command },
          )
          if (!ok) return textResult("Command execution denied by user.", true)
          return await this.runShell(projectRoot!, command, Number(args.timeoutMs) || 30_000)
        }

        case "process_status": {
          const pid = args.processId ? String(args.processId) : null
          if (pid) {
            const proc = this.processes.get(pid)
            if (!proc) return textResult(`Process ${pid} not found`, true)
            return textResult(JSON.stringify({ id: proc.id, command: proc.command, status: proc.status, code: proc.code, output: proc.output }, null, 2))
          }
          const list = [...this.processes.values()].slice(-10).map((p) => ({
            id: p.id,
            command: p.command,
            status: p.status,
            code: p.code,
          }))
          return textResult(JSON.stringify(list, null, 2))
        }

        case "lsp_diagnostics": {
          return await this.runLspDiagnostics(projectRoot!, args.path ? String(args.path) : undefined)
        }

        case "lsp_definition": {
          const symbol = String(args.symbol || "").trim()
          return await this.findSymbolLocations(projectRoot!, symbol, true)
        }

        case "lsp_references": {
          const symbol = String(args.symbol || "").trim()
          return await this.findSymbolLocations(projectRoot!, symbol, false)
        }

        case "browser_open": {
          const res = await this.previewManager.cdpOpen(String(args.url || "http://localhost:3000"))
          return textResult(JSON.stringify(res, null, 2))
        }

        case "browser_click": {
          const res = await this.previewManager.cdpClick(
            args.selector ? String(args.selector) : undefined,
            typeof args.x === "number" ? args.x : undefined,
            typeof args.y === "number" ? args.y : undefined,
          )
          return textResult(JSON.stringify(res, null, 2))
        }

        case "browser_type": {
          const res = await this.previewManager.cdpType(
            String(args.selector || ""),
            String(args.text ?? ""),
            Boolean(args.submit),
          )
          return textResult(JSON.stringify(res, null, 2))
        }

        case "browser_snapshot": {
          const snap = await this.previewManager.cdpSnapshot(Boolean(args.includeScreenshot))
          const content: McpToolResult["content"] = [
            {
              type: "text",
              text: JSON.stringify(
                {
                  url: snap.url,
                  title: snap.title,
                  textSummary: snap.textSummary,
                  interactiveElements: snap.interactiveElements,
                },
                null,
                2,
              ),
            },
          ]
          if (snap.screenshotBase64) {
            content.push({
              type: "image",
              data: snap.screenshotBase64,
              mimeType: "image/png",
            })
          }
          return { content }
        }

        case "browser_console_logs": {
          const logs = this.previewManager.getConsoleLogs()
          return textResult(JSON.stringify(logs, null, 2))
        }

        case "git_status": {
          const { stdout } = await execFileAsync("git", ["status", "--short", "--branch"], {
            cwd: projectRoot!,
            timeout: 8000,
          })
          return textResult(stdout.trim() || "Clean working tree")
        }

        case "git_diff": {
          const gitArgs = ["diff", "--no-color"]
          if (args.staged) gitArgs.push("--cached")
          const { stdout } = await execFileAsync("git", gitArgs, {
            cwd: projectRoot!,
            timeout: 10000,
            maxBuffer: 2 * 1024 * 1024,
          })
          return textResult((stdout || "(no diff)").slice(0, MAX_OUTPUT_BYTES))
        }

        case "workspace_checkpoint": {
          const msg = String(args.message || `opencode-checkpoint-${Date.now()}`)
          const ok = await this.approvalManager.requestApproval(
            "workspace_checkpoint",
            `Create git stash checkpoint: ${msg}`,
            { message: msg },
          )
          if (!ok) return textResult("Checkpoint denied by user.", true)
          const { stdout } = await execFileAsync("git", ["stash", "create", msg], {
            cwd: projectRoot!,
            timeout: 8000,
          })
          const hash = stdout.trim()
          if (!hash) return textResult("Working tree has no changes to checkpoint.")
          await execFileAsync("git", ["stash", "store", "-m", msg, hash], {
            cwd: projectRoot!,
            timeout: 8000,
          })
          return textResult(`Created git checkpoint ${hash}: ${msg}`)
        }

        case "save_handoff": {
          const dir = path.join(projectRoot!, ".ai-context")
          mkdirSync(dir, { recursive: true })
          const { stdout: statusOut } = await execFileAsync("git", ["status", "--short"], {
            cwd: projectRoot!,
            timeout: 5000,
          }).catch(() => ({ stdout: "" }))
          const { stdout: diffStat } = await execFileAsync("git", ["diff", "--stat"], {
            cwd: projectRoot!,
            timeout: 5000,
          }).catch(() => ({ stdout: "" }))
          const md = [
            "# AI Handoff Context",
            `Updated: ${new Date().toISOString()}`,
            "",
            "## Summary",
            String(args.summary || ""),
            "",
            args.nextSteps ? `## Next Steps\n${String(args.nextSteps)}\n` : "",
            "## Git Status",
            "```",
            statusOut.trim() || "(clean)",
            "```",
            "",
            "## Git Diff Stat",
            "```",
            diffStat.trim() || "(no diff)",
            "```",
          ]
            .filter((line) => line !== undefined)
            .join("\n")
          const target = path.join(dir, "handoff.md")
          writeFileSync(target, md, "utf8")
          return textResult(`Saved handoff context to .ai-context/handoff.md`)
        }

        case "load_handoff": {
          const target = path.join(projectRoot!, ".ai-context", "handoff.md")
          const handoff = existsSync(target) ? readFileSync(target, "utf8") : "(No .ai-context/handoff.md found)"
          const { stdout: diffStat } = await execFileAsync("git", ["diff", "--stat"], {
            cwd: projectRoot!,
            timeout: 5000,
          }).catch(() => ({ stdout: "" }))
          return textResult(`${handoff}\n\n---\nCurrent git diff --stat:\n${diffStat.trim() || "(clean)"}`)
        }

        default:
          return textResult(`Unhandled tool: ${name}`, true)
      }
    } catch (err) {
      return textResult(err instanceof Error ? err.message : String(err), true)
    }
  }

  private runShell(cwd: string, command: string, timeoutMs: number): Promise<McpToolResult> {
    const id = randomUUID()
    const isWin = process.platform === "win32"
    const shell = isWin ? "powershell.exe" : process.env.SHELL || "/bin/bash"
    const shellArgs = isWin ? ["-NoProfile", "-Command", command] : ["-lc", command]

    const record: TrackedProcess = {
      id,
      command,
      status: "running",
      code: null,
      output: "",
      startedAt: Date.now(),
    }
    this.processes.set(id, record)

    return new Promise((resolve) => {
      const child = spawn(shell, shellArgs, { cwd, env: process.env })
      record.child = child
      let timedOut = false

      const timer = setTimeout(() => {
        timedOut = true
        child.kill()
      }, Math.min(timeoutMs, 120_000))

      const append = (chunk: Buffer) => {
        if (record.output.length < MAX_OUTPUT_BYTES) {
          record.output += chunk.toString("utf8")
          if (record.output.length > MAX_OUTPUT_BYTES) {
            record.output = record.output.slice(0, MAX_OUTPUT_BYTES) + "\n...[truncated]"
          }
        }
      }

      child.stdout?.on("data", append)
      child.stderr?.on("data", append)
      child.on("close", (code) => {
        clearTimeout(timer)
        record.status = "exited"
        record.code = code
        record.child = undefined
        const header = timedOut ? `[process ${id} timed out]\n` : `[exit ${code ?? "null"}]\n`
        resolve(textResult(`${header}${record.output}`, timedOut || (code !== null && code !== 0)))
      })
      child.on("error", (err) => {
        clearTimeout(timer)
        record.status = "exited"
        record.code = 1
        record.output += err.message
        resolve(textResult(err.message, true))
      })
    })
  }

  private async runLspDiagnostics(projectRoot: string, relPath?: string): Promise<McpToolResult> {
    const tscBin = path.join(
      projectRoot,
      "node_modules",
      ".bin",
      process.platform === "win32" ? "tsc.cmd" : "tsc",
    )
    if (existsSync(tscBin)) {
      try {
        const { stdout, stderr } = await execFileAsync(tscBin, ["--noEmit", "--pretty", "false"], {
          cwd: projectRoot,
          timeout: 20_000,
          shell: process.platform === "win32",
        })
        const out = [stdout, stderr].filter(Boolean).join("\n").trim()
        return textResult(out || "No TypeScript diagnostics errors.")
      } catch (err) {
        const execErr = err as { stdout?: string; stderr?: string; message?: string }
        const out = [execErr.stdout, execErr.stderr].filter(Boolean).join("\n").trim()
        if (relPath && out) {
          const filtered = out
            .split(/\r?\n/)
            .filter((l) => l.includes(relPath.replace(/\\/g, "/")) || l.includes(relPath))
            .join("\n")
          return textResult(filtered || out.slice(0, MAX_OUTPUT_BYTES))
        }
        return textResult((out || execErr.message || "Diagnostics failed").slice(0, MAX_OUTPUT_BYTES))
      }
    }

    // Try loading typescript dynamically from target project if present
    try {
      const req = createRequire(path.join(projectRoot, "package.json"))
      const ts = req("typescript") as typeof import("typescript")
      const configPath = ts.findConfigFile(projectRoot, ts.sys.fileExists, "tsconfig.json")
      if (configPath) {
        const configFile = ts.readConfigFile(configPath, ts.sys.readFile)
        const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, path.dirname(configPath))
        const program = ts.createProgram(parsed.fileNames, parsed.options)
        const diags = ts.getPreEmitDiagnostics(program)
        const formatted = diags
          .slice(0, 80)
          .map((d) => {
            const msg = ts.flattenDiagnosticMessageText(d.messageText, "\n")
            if (d.file && d.start !== undefined) {
              const { line, character } = d.file.getLineAndCharacterOfPosition(d.start)
              return `${path.relative(projectRoot, d.file.fileName)}:${line + 1}:${character + 1} - ${msg}`
            }
            return msg
          })
          .join("\n")
        return textResult(formatted || "No TypeScript diagnostics errors.")
      }
    } catch {
      // fall through
    }
    return textResult("No project TypeScript compiler found; run bash_exec with your language linter/compiler.")
  }

  private async findSymbolLocations(
    projectRoot: string,
    symbol: string,
    definitionsOnly: boolean,
  ): Promise<McpToolResult> {
    if (!symbol) return textResult("symbol is required", true)
    const files = collectProjectFiles(projectRoot)
    const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const defRegex = new RegExp(
      `\\b(function|class|interface|type|enum|const|let|var|def|fn|struct|pub\\s+fn)\\s+${escaped}\\b`,
    )
    const refRegex = new RegExp(`\\b${escaped}\\b`)
    const results: string[] = []
    for (const rel of files) {
      if (results.length >= 80) break
      const abs = path.join(projectRoot, rel)
      try {
        if (statSync(abs).size > 384 * 1024) continue
        const lines = readFileSync(abs, "utf8").split(/\r?\n/)
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]
          if (definitionsOnly ? defRegex.test(line) : refRegex.test(line)) {
            results.push(`${rel}:${i + 1}: ${line.trim().slice(0, 180)}`)
            if (results.length >= 80) break
          }
        }
      } catch {
        // skip
      }
    }
    return textResult(results.join("\n") || `No ${definitionsOnly ? "definitions" : "references"} found for '${symbol}'.`)
  }
}
