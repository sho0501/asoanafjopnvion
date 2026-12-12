import { type ChildProcess, execFile, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { promisify } from "node:util"
import ignore from "ignore"
import type { FileEntry, GitDiffFile, TerminalOutputEvent, WorkspaceGitSummary } from "../../shared/types"

const execFileAsync = promisify(execFile)

const ALWAYS_IGNORED = new Set([".git", "node_modules", ".DS_Store"])

export function resolveSafeProjectPath(projectRoot: string, targetRelPath: string): string {
  const root = path.resolve(projectRoot)
  const resolved = path.resolve(root, targetRelPath)
  const rel = path.relative(root, resolved)
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Access denied outside project directory: ${targetRelPath}`)
  }
  return resolved
}

export function createProjectIgnore(projectRoot: string) {
  const ig = ignore()
  ig.add([".git", "node_modules"])
  const gitignorePath = path.join(projectRoot, ".gitignore")
  if (existsSync(gitignorePath)) {
    try {
      ig.add(readFileSync(gitignorePath, "utf8"))
    } catch {
      // ignore unreadable .gitignore
    }
  }
  return ig
}

export class WorkspaceService {
  private readonly runningTerminals = new Map<string, ChildProcess>()

  listFiles(projectPath: string, maxDepth = 4): FileEntry[] {
    if (!projectPath || !existsSync(projectPath)) return []
    const root = path.resolve(projectPath)
    const ig = createProjectIgnore(root)

    const walk = (dir: string, depth: number): FileEntry[] => {
      if (depth > maxDepth) return []
      let entries
      try {
        entries = readdirSync(dir, { withFileTypes: true })
      } catch {
        return []
      }

      const result: FileEntry[] = []
      const sorted = entries.sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
        return a.name.localeCompare(b.name)
      })

      for (const entry of sorted) {
        if (ALWAYS_IGNORED.has(entry.name)) continue
        const full = path.join(dir, entry.name)
        const rel = path.relative(root, full).replace(/\\/g, "/")
        const checkPath = entry.isDirectory() ? `${rel}/` : rel
        if (ig.ignores(checkPath)) continue

        if (entry.isDirectory()) {
          result.push({
            name: entry.name,
            path: full,
            relativePath: rel,
            isDirectory: true,
            children: walk(full, depth + 1),
          })
        } else {
          result.push({
            name: entry.name,
            path: full,
            relativePath: rel,
            isDirectory: false,
          })
        }
      }
      return result
    }

    return walk(root, 0)
  }

  readProjectFile(projectPath: string, relativePath: string): string {
    const abs = resolveSafeProjectPath(projectPath, relativePath)
    const st = statSync(abs)
    if (st.size > 512 * 1024) {
      return readFileSync(abs, "utf8").slice(0, 512 * 1024) + "\n\n... [Truncated at 512KB]"
    }
    return readFileSync(abs, "utf8")
  }

  async getGitDiff(projectPath: string): Promise<WorkspaceGitSummary> {
    if (!projectPath || !existsSync(projectPath)) {
      return { branch: "", isRepo: false, files: [], rawDiff: "" }
    }
    try {
      const { stdout: branchOut } = await execFileAsync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
        cwd: projectPath,
        timeout: 5000,
      })
      const branch = branchOut.trim()

      const { stdout: statusOut } = await execFileAsync("git", ["status", "--porcelain"], {
        cwd: projectPath,
        timeout: 5000,
      })
      const { stdout: diffOut } = await execFileAsync("git", ["diff", "--no-color"], {
        cwd: projectPath,
        timeout: 8000,
        maxBuffer: 2 * 1024 * 1024,
      })
      const { stdout: stagedDiffOut } = await execFileAsync("git", ["diff", "--cached", "--no-color"], {
        cwd: projectPath,
        timeout: 8000,
        maxBuffer: 2 * 1024 * 1024,
      })

      const combinedDiff = [stagedDiffOut, diffOut].filter(Boolean).join("\n")
      const patchByFile = parseDiffByFile(combinedDiff)

      const files: GitDiffFile[] = []
      for (const line of statusOut.split(/\r?\n/)) {
        if (!line.trim()) continue
        const status = line.slice(0, 2).trim() || "M"
        const filePath = line.slice(3).trim()
        const patch = patchByFile.get(filePath) ?? ""
        let additions = 0
        let deletions = 0
        for (const pLine of patch.split(/\r?\n/)) {
          if (pLine.startsWith("+") && !pLine.startsWith("+++")) additions++
          else if (pLine.startsWith("-") && !pLine.startsWith("---")) deletions++
        }
        files.push({ path: filePath, status, additions, deletions, patch })
      }

      return { branch, isRepo: true, files, rawDiff: combinedDiff }
    } catch {
      return { branch: "", isRepo: false, files: [], rawDiff: "" }
    }
  }

  async buildHandoffPrompt(projectPath: string): Promise<string> {
    const handoffFile = path.join(projectPath, ".ai-context", "handoff.md")
    let handoffContent = ""
    if (existsSync(handoffFile)) {
      try {
        handoffContent = readFileSync(handoffFile, "utf8").trim()
      } catch {
        handoffContent = ""
      }
    }

    const git = await this.getGitDiff(projectPath)
    const changedList =
      git.files.length > 0
        ? git.files.map((f) => `- [${f.status}] ${f.path} (+${f.additions}/-${f.deletions})`).join("\n")
        : "(No uncommitted changes)"

    const lines = [
      "### AI Session Handoff Context",
      `Project: \`${path.basename(projectPath)}\` (${projectPath})`,
      git.isRepo ? `Git Branch: \`${git.branch}\`` : "Git: Not a git repository",
      "",
      "#### Modified Files:",
      changedList,
      "",
      "#### Saved Handoff Notes (`.ai-context/handoff.md`):",
      handoffContent || "(No handoff.md recorded yet. Use MCP tool `load_handoff` / `save_handoff` or inspect repo via MCP.)",
      "",
      "Please continue from this context using the connected workspace MCP tools.",
    ]
    return lines.join("\n")
  }

  runTerminalCommand(
    projectPath: string,
    command: string,
    onOutput: (event: TerminalOutputEvent) => void,
  ): Promise<{ id: string; code: number | null }> {
    const id = randomUUID()
    const isWin = process.platform === "win32"
    const shell = isWin ? "powershell.exe" : process.env.SHELL || "/bin/bash"
    const args = isWin ? ["-NoProfile", "-Command", command] : ["-lc", command]

    return new Promise((resolve) => {
      onOutput({ id, stream: "system", data: `$ ${command}\n` })
      const child = spawn(shell, args, {
        cwd: projectPath && existsSync(projectPath) ? projectPath : process.cwd(),
        env: { ...process.env, FORCE_COLOR: "0" },
      })
      this.runningTerminals.set(id, child)

      child.stdout?.on("data", (chunk: Buffer) => {
        onOutput({ id, stream: "stdout", data: chunk.toString("utf8") })
      })
      child.stderr?.on("data", (chunk: Buffer) => {
        onOutput({ id, stream: "stderr", data: chunk.toString("utf8") })
      })
      child.on("close", (code) => {
        this.runningTerminals.delete(id)
        onOutput({ id, stream: "system", data: `\n[exit ${code ?? "null"}]\n` })
        resolve({ id, code })
      })
      child.on("error", (err) => {
        this.runningTerminals.delete(id)
        onOutput({ id, stream: "stderr", data: `${err.message}\n` })
        resolve({ id, code: 1 })
      })
    })
  }

  killTerminalCommand(id: string): void {
    const child = this.runningTerminals.get(id)
    if (child) {
      child.kill()
      this.runningTerminals.delete(id)
    }
  }
}

function parseDiffByFile(diffText: string): Map<string, string> {
  const map = new Map<string, string>()
  if (!diffText.trim()) return map
  const chunks = diffText.split(/^diff --git /m)
  for (const chunk of chunks) {
    if (!chunk.trim()) continue
    const firstLine = chunk.split(/\r?\n/, 1)[0] ?? ""
    const match = /b\/(.+)$/.exec(firstLine)
    if (match?.[1]) {
      map.set(match[1].trim(), `diff --git ${chunk}`)
    }
  }
  return map
}
