export type BuiltinSiteId = "muse" | "dots" | "duet" | "grokbot" | "gemini-task"

export interface WebAiSite {
  id: string
  name: string
  url: string
  isCustom?: boolean
}

export const DEFAULT_WEB_AI_SITES: WebAiSite[] = [
  { id: "muse", name: "Muse.ai", url: "https://muse.ai" },
  { id: "dots", name: "Dots", url: "https://dots.ai" },
  { id: "duet", name: "Duet", url: "https://duet.ai" },
  { id: "grokbot", name: "Grokbot", url: "https://grok.com" },
  { id: "gemini-task", name: "Gemini Task", url: "https://gemini.google.com" },
]

export interface SiteCssConfig {
  enabled: boolean
  customCss: string
}

export interface AiSession {
  id: string
  title: string
  siteId: string
  threadUrl: string
  updatedAt: number
}

export interface Project {
  id: string
  name: string
  localPath: string
  previewUrl: string
  sessions: AiSession[]
  activeSessionId: string | null
  createdAt: number
}

export type McpToolCategory = "files" | "search" | "shell" | "lsp" | "browser" | "git" | "handoff"

export interface McpConfig {
  enabled: boolean
  port: number
  token: string
  enableOAuth: boolean
  enablePathToken: boolean
  categories: Record<McpToolCategory, boolean>
}

export type TunnelProvider = "tailscale" | "ngrok" | "cloudflare" | "cloudflare-quick"

export interface TunnelConfig {
  provider: TunnelProvider
  ngrokAuthtoken: string
  ngrokDomain: string
  cloudflareToken: string
  cloudflareHostname: string
  wizardCompleted: boolean
}

export interface TunnelStatus {
  state: "stopped" | "starting" | "running" | "error"
  provider: TunnelProvider | null
  publicUrl: string | null
  message: string
  logs: string[]
}

export interface McpServerStatus {
  running: boolean
  port: number
  localUrl: string
}

export interface AppState {
  projects: Project[]
  activeProjectId: string | null
  activeSiteId: string
  customSites: WebAiSite[]
  siteCss: Record<string, SiteCssConfig>
  mcp: McpConfig
  tunnel: TunnelConfig
}

export interface FileEntry {
  name: string
  path: string
  relativePath: string
  isDirectory: boolean
  children?: FileEntry[]
}

export interface GitDiffFile {
  path: string
  status: string
  additions: number
  deletions: number
  patch: string
}

export interface WorkspaceGitSummary {
  branch: string
  isRepo: boolean
  files: GitDiffFile[]
  rawDiff: string
}

export interface ViewBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface WebViewStateEvent {
  siteId: string
  url: string
  title: string
  canGoBack: boolean
  canGoForward: boolean
  isLoading: boolean
  error?: string
}

export interface TerminalOutputEvent {
  id: string
  stream: "stdout" | "stderr" | "system"
  data: string
}

export interface ApprovalRequest {
  id: string
  tool: string
  summary: string
  args: Record<string, unknown>
}

export type ApprovalDecision = "allow_once" | "deny" | "allow_session"

export interface PreviewConsoleEntry {
  level: string
  text: string
  timestamp: number
}

export interface DesktopAPI {
  getState: () => Promise<AppState>
  addProject: (localPath?: string) => Promise<Project | null>
  removeProject: (projectId: string) => Promise<AppState>
  selectProject: (projectId: string) => Promise<AppState>
  updateProjectPreviewUrl: (projectId: string, previewUrl: string) => Promise<AppState>
  createSession: (projectId: string, siteId?: string, title?: string) => Promise<AppState>
  selectSession: (projectId: string, sessionId: string) => Promise<AppState>
  deleteSession: (projectId: string, sessionId: string) => Promise<AppState>
  bookmarkCurrentUrl: (projectId: string, sessionId: string, title?: string) => Promise<AppState>

  selectSite: (siteId: string, url?: string) => Promise<AppState>
  addCustomSite: (name: string, url: string) => Promise<AppState>
  removeCustomSite: (siteId: string) => Promise<AppState>
  updateSiteCss: (siteId: string, config: SiteCssConfig) => Promise<AppState>
  getBuiltinSiteCss: (siteId: string) => Promise<string>

  setAiViewBounds: (bounds: ViewBounds | null) => Promise<void>
  setOverlayOpen: (open: boolean) => Promise<void>
  aiViewNavigate: (action: "back" | "forward" | "reload" | "go", url?: string) => Promise<void>
  getAiViewState: () => Promise<WebViewStateEvent | null>

  listFiles: (projectPath: string) => Promise<FileEntry[]>
  readProjectFile: (projectPath: string, relativePath: string) => Promise<string>
  getGitDiff: (projectPath: string) => Promise<WorkspaceGitSummary>
  buildHandoffPrompt: (projectPath: string) => Promise<string>
  copyText: (text: string) => Promise<void>

  runTerminalCommand: (projectPath: string, command: string) => Promise<{ id: string; code: number | null }>
  killTerminalCommand: (id: string) => Promise<void>

  // Step 2 APIs (preview, MCP, tunnel) - present on interface cleanly
  setPreviewBounds: (bounds: ViewBounds | null) => Promise<void>
  previewNavigate: (action: "back" | "forward" | "reload" | "go", url?: string) => Promise<void>
  getPreviewConsoleLogs: () => Promise<PreviewConsoleEntry[]>
  clearPreviewConsoleLogs: () => Promise<void>

  getMcpStatus: () => Promise<McpServerStatus>
  updateMcpConfig: (patch: Partial<McpConfig>) => Promise<AppState>
  regenerateMcpToken: () => Promise<AppState>
  respondApproval: (id: string, decision: ApprovalDecision) => Promise<void>

  getTunnelStatus: () => Promise<TunnelStatus>
  updateTunnelConfig: (patch: Partial<TunnelConfig>) => Promise<AppState>
  startTunnel: () => Promise<TunnelStatus>
  stopTunnel: () => Promise<TunnelStatus>
  detectTailscale: () => Promise<{ installed: boolean; loggedIn: boolean; dnsName: string | null; detail: string }>

  onStateChanged: (cb: (state: AppState) => void) => () => void
  onAiViewState: (cb: (event: WebViewStateEvent) => void) => () => void
  onTerminalOutput: (cb: (event: TerminalOutputEvent) => void) => () => void
  onPreviewUrlChanged: (cb: (url: string) => void) => () => void
  onPreviewConsole: (cb: (entry: PreviewConsoleEntry) => void) => () => void
  onMcpApprovalRequest: (cb: (req: ApprovalRequest) => void) => () => void
  onTunnelStatus: (cb: (status: TunnelStatus) => void) => () => void
}
