import { contextBridge, ipcRenderer } from "electron"
import type {
  ApprovalDecision,
  ApprovalRequest,
  AppState,
  DesktopAPI,
  McpConfig,
  PreviewConsoleEntry,
  SiteCssConfig,
  TerminalOutputEvent,
  TunnelConfig,
  TunnelStatus,
  ViewBounds,
  WebViewStateEvent,
} from "../shared/types"

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const desktopAPI: DesktopAPI = {
  getState: () => ipcRenderer.invoke("state:get"),
  addProject: (localPath) => ipcRenderer.invoke("project:add", localPath),
  removeProject: (projectId) => ipcRenderer.invoke("project:remove", projectId),
  selectProject: (projectId) => ipcRenderer.invoke("project:select", projectId),
  updateProjectPreviewUrl: (projectId, previewUrl) =>
    ipcRenderer.invoke("project:preview-url", projectId, previewUrl),
  createSession: (projectId, siteId, title) =>
    ipcRenderer.invoke("session:create", projectId, siteId, title),
  selectSession: (projectId, sessionId) =>
    ipcRenderer.invoke("session:select", projectId, sessionId),
  deleteSession: (projectId, sessionId) =>
    ipcRenderer.invoke("session:delete", projectId, sessionId),
  bookmarkCurrentUrl: (projectId, sessionId, title) =>
    ipcRenderer.invoke("session:bookmark", projectId, sessionId, title),

  selectSite: (siteId, url) => ipcRenderer.invoke("site:select", siteId, url),
  addCustomSite: (name, url) => ipcRenderer.invoke("site:add-custom", name, url),
  removeCustomSite: (siteId) => ipcRenderer.invoke("site:remove-custom", siteId),
  updateSiteCss: (siteId, config: SiteCssConfig) =>
    ipcRenderer.invoke("site:update-css", siteId, config),
  getBuiltinSiteCss: (siteId) => ipcRenderer.invoke("site:builtin-css", siteId),

  setAiViewBounds: (bounds: ViewBounds | null) => ipcRenderer.invoke("aiview:bounds", bounds),
  setOverlayOpen: (open: boolean) => ipcRenderer.invoke("aiview:overlay", open),
  aiViewNavigate: (action, url) => ipcRenderer.invoke("aiview:navigate", action, url),
  getAiViewState: () => ipcRenderer.invoke("aiview:state"),

  listFiles: (projectPath) => ipcRenderer.invoke("workspace:files", projectPath),
  readProjectFile: (projectPath, relativePath) =>
    ipcRenderer.invoke("workspace:read-file", projectPath, relativePath),
  getGitDiff: (projectPath) => ipcRenderer.invoke("workspace:git-diff", projectPath),
  buildHandoffPrompt: (projectPath) => ipcRenderer.invoke("workspace:handoff", projectPath),
  copyText: (text) => ipcRenderer.invoke("clipboard:copy", text),

  runTerminalCommand: (projectPath, command) =>
    ipcRenderer.invoke("terminal:run", projectPath, command),
  killTerminalCommand: (id) => ipcRenderer.invoke("terminal:kill", id),

  setPreviewBounds: (bounds: ViewBounds | null) => ipcRenderer.invoke("preview:bounds", bounds),
  previewNavigate: (action, url) => ipcRenderer.invoke("preview:navigate", action, url),
  getPreviewConsoleLogs: () => ipcRenderer.invoke("preview:console-logs"),
  clearPreviewConsoleLogs: () => ipcRenderer.invoke("preview:console-clear"),

  getMcpStatus: () => ipcRenderer.invoke("mcp:status"),
  updateMcpConfig: (patch: Partial<McpConfig>) => ipcRenderer.invoke("mcp:update-config", patch),
  regenerateMcpToken: () => ipcRenderer.invoke("mcp:regen-token"),
  respondApproval: (id: string, decision: ApprovalDecision) =>
    ipcRenderer.invoke("mcp:approval-respond", id, decision),

  getTunnelStatus: () => ipcRenderer.invoke("tunnel:status"),
  updateTunnelConfig: (patch: Partial<TunnelConfig>) =>
    ipcRenderer.invoke("tunnel:update-config", patch),
  startTunnel: () => ipcRenderer.invoke("tunnel:start"),
  stopTunnel: () => ipcRenderer.invoke("tunnel:stop"),
  detectTailscale: () => ipcRenderer.invoke("tunnel:detect-tailscale"),

  onStateChanged: (cb) => subscribe<AppState>("state:changed", cb),
  onAiViewState: (cb) => subscribe<WebViewStateEvent>("webview:state", cb),
  onTerminalOutput: (cb) => subscribe<TerminalOutputEvent>("terminal:output", cb),
  onPreviewUrlChanged: (cb) => subscribe<string>("preview:url-changed", cb),
  onPreviewConsole: (cb) => subscribe<PreviewConsoleEntry>("preview:console", cb),
  onMcpApprovalRequest: (cb) => subscribe<ApprovalRequest>("mcp:approval-request", cb),
  onTunnelStatus: (cb) => subscribe<TunnelStatus>("tunnel:status", cb),
}

contextBridge.exposeInMainWorld("desktopAPI", desktopAPI)
