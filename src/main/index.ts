import { existsSync } from "node:fs"
import path from "node:path"
import { app, BaseWindow, clipboard, dialog, ipcMain, WebContentsView } from "electron"
import { AppStore } from "./storage/store"
import { AiViewManager } from "./webview/ai-view-manager"
import { WorkspaceService } from "./workspace/workspace-service"
import type {
  ApprovalDecision,
  McpConfig,
  SiteCssConfig,
  TunnelConfig,
  ViewBounds,
} from "../shared/types"

let mainWindow: BaseWindow | null = null
let rendererView: WebContentsView | null = null
let store: AppStore
let aiViewManager: AiViewManager
let workspaceService: WorkspaceService

function sendToRenderer(channel: string, payload: unknown): void {
  if (rendererView && !rendererView.webContents.isDestroyed()) {
    rendererView.webContents.send(channel, payload)
  }
}

function getPreloadPath(): string {
  return path.join(__dirname, "../preload/index.cjs")
}

function createWindow(): void {
  store = new AppStore()
  workspaceService = new WorkspaceService()

  mainWindow = new BaseWindow({
    width: 1480,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: "#1c1c1c",
    title: "OpenCode",
    icon: path.join(app.getAppPath(), "resources", "icons", "icon.png"),
  })

  rendererView = new WebContentsView({
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })
  rendererView.setBackgroundColor("#1c1c1c")
  mainWindow.contentView.addChildView(rendererView)

  const syncRendererBounds = () => {
    if (!mainWindow || !rendererView) return
    const [width, height] = mainWindow.getContentSize()
    rendererView.setBounds({ x: 0, y: 0, width, height })
  }
  syncRendererBounds()
  mainWindow.on("resize", syncRendererBounds)

  aiViewManager = new AiViewManager(
    mainWindow,
    (siteId) => store.getSiteById(siteId),
    (siteId) => store.getState().siteCss[siteId] ?? { enabled: true, customCss: "" },
    (event) => sendToRenderer("webview:state", event),
  )

  if (process.env.ELECTRON_RENDERER_URL) {
    void rendererView.webContents.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void rendererView.webContents.loadFile(path.join(__dirname, "../renderer/index.html"))
  }

  mainWindow.on("closed", () => {
    aiViewManager.disposeAll()
    mainWindow = null
    rendererView = null
  })
}

function registerIpcHandlers(): void {
  ipcMain.handle("state:get", () => store.getState())

  ipcMain.handle("project:add", async (_e, localPath?: string) => {
    let targetPath = localPath
    if (!targetPath && mainWindow) {
      aiViewManager.setOverlayOpen(true)
      try {
        const res = await dialog.showOpenDialog(mainWindow, {
          properties: ["openDirectory"],
          title: "Select Project Folder",
        })
        if (res.canceled || res.filePaths.length === 0) return null
        targetPath = res.filePaths[0]
      } finally {
        aiViewManager.setOverlayOpen(false)
      }
    }
    if (!targetPath || !existsSync(targetPath)) return null
    const project = store.addProject(targetPath)
    sendToRenderer("state:changed", store.getState())
    const activeSession = project.sessions.find((s) => s.id === project.activeSessionId)
    if (activeSession) {
      aiViewManager.showSite(activeSession.siteId, activeSession.threadUrl)
    }
    return project
  })

  ipcMain.handle("project:remove", (_e, projectId: string) => {
    const next = store.removeProject(projectId)
    sendToRenderer("state:changed", next)
    return next
  })

  ipcMain.handle("project:select", (_e, projectId: string) => {
    const next = store.selectProject(projectId)
    sendToRenderer("state:changed", next)
    const activeProject = store.getActiveProject()
    const activeSession = activeProject?.sessions.find((s) => s.id === activeProject.activeSessionId)
    if (activeSession) {
      aiViewManager.showSite(activeSession.siteId, activeSession.threadUrl)
    }
    return next
  })

  ipcMain.handle("project:preview-url", (_e, projectId: string, previewUrl: string) => {
    const next = store.updateProjectPreviewUrl(projectId, previewUrl)
    sendToRenderer("state:changed", next)
    return next
  })

  ipcMain.handle("session:create", (_e, projectId: string, siteId?: string, title?: string) => {
    const next = store.createSession(projectId, siteId, title)
    sendToRenderer("state:changed", next)
    const activeProject = store.getActiveProject()
    const activeSession = activeProject?.sessions.find((s) => s.id === activeProject.activeSessionId)
    if (activeSession) {
      aiViewManager.showSite(activeSession.siteId, activeSession.threadUrl)
    }
    return next
  })

  ipcMain.handle("session:select", (_e, projectId: string, sessionId: string) => {
    const next = store.selectSession(projectId, sessionId)
    sendToRenderer("state:changed", next)
    const activeProject = store.getActiveProject()
    const activeSession = activeProject?.sessions.find((s) => s.id === activeProject.activeSessionId)
    if (activeSession) {
      aiViewManager.showSite(activeSession.siteId, activeSession.threadUrl)
    }
    return next
  })

  ipcMain.handle("session:delete", (_e, projectId: string, sessionId: string) => {
    const next = store.deleteSession(projectId, sessionId)
    sendToRenderer("state:changed", next)
    return next
  })

  ipcMain.handle("session:bookmark", (_e, projectId: string, sessionId: string, title?: string) => {
    const url = aiViewManager.getCurrentUrl() || store.getSiteById(store.getState().activeSiteId)?.url || ""
    const next = store.bookmarkSessionUrl(projectId, sessionId, url, title)
    sendToRenderer("state:changed", next)
    return next
  })

  ipcMain.handle("site:select", (_e, siteId: string, url?: string) => {
    const next = store.selectSite(siteId)
    sendToRenderer("state:changed", next)
    aiViewManager.showSite(siteId, url)
    return next
  })

  ipcMain.handle("site:add-custom", (_e, name: string, url: string) => {
    const next = store.addCustomSite(name, url)
    sendToRenderer("state:changed", next)
    aiViewManager.showSite(next.activeSiteId)
    return next
  })

  ipcMain.handle("site:remove-custom", (_e, siteId: string) => {
    const next = store.removeCustomSite(siteId)
    sendToRenderer("state:changed", next)
    aiViewManager.showSite(next.activeSiteId)
    return next
  })

  ipcMain.handle("site:update-css", async (_e, siteId: string, config: SiteCssConfig) => {
    const next = store.updateSiteCss(siteId, config)
    await aiViewManager.applyCss(siteId)
    sendToRenderer("state:changed", next)
    return next
  })

  ipcMain.handle("site:builtin-css", (_e, siteId: string) => {
    return aiViewManager.readBuiltinCss(siteId)
  })

  ipcMain.handle("aiview:bounds", (_e, bounds: ViewBounds | null) => {
    aiViewManager.setBounds(bounds)
  })

  ipcMain.handle("aiview:overlay", (_e, open: boolean) => {
    aiViewManager.setOverlayOpen(open)
  })

  ipcMain.handle("aiview:navigate", (_e, action: "back" | "forward" | "reload" | "go", url?: string) => {
    aiViewManager.navigate(action, url)
  })

  ipcMain.handle("aiview:state", () => aiViewManager.getActiveState())

  ipcMain.handle("workspace:files", (_e, projectPath: string) => {
    return workspaceService.listFiles(projectPath)
  })

  ipcMain.handle("workspace:read-file", (_e, projectPath: string, relativePath: string) => {
    return workspaceService.readProjectFile(projectPath, relativePath)
  })

  ipcMain.handle("workspace:git-diff", (_e, projectPath: string) => {
    return workspaceService.getGitDiff(projectPath)
  })

  ipcMain.handle("workspace:handoff", (_e, projectPath: string) => {
    return workspaceService.buildHandoffPrompt(projectPath)
  })

  ipcMain.handle("clipboard:copy", (_e, text: string) => {
    clipboard.writeText(text)
  })

  ipcMain.handle("terminal:run", (_e, projectPath: string, command: string) => {
    return workspaceService.runTerminalCommand(projectPath, command, (ev) => {
      sendToRenderer("terminal:output", ev)
    })
  })

  ipcMain.handle("terminal:kill", (_e, id: string) => {
    workspaceService.killTerminalCommand(id)
  })

  // Step 2 endpoints (initialized as safe stubs for Step 1)
  ipcMain.handle("preview:bounds", () => undefined)
  ipcMain.handle("preview:navigate", () => undefined)
  ipcMain.handle("preview:console-logs", () => [])
  ipcMain.handle("preview:console-clear", () => undefined)

  ipcMain.handle("mcp:status", () => ({
    running: false,
    port: store.getState().mcp.port,
    localUrl: `http://127.0.0.1:${store.getState().mcp.port}/mcp`,
  }))
  ipcMain.handle("mcp:update-config", (_e, patch: Partial<McpConfig>) => {
    const next = store.updateMcpConfig(patch)
    sendToRenderer("state:changed", next)
    return next
  })
  ipcMain.handle("mcp:regen-token", () => {
    const next = store.regenerateMcpToken()
    sendToRenderer("state:changed", next)
    return next
  })
  ipcMain.handle("mcp:approval-respond", (_e, _id: string, _decision: ApprovalDecision) => undefined)

  ipcMain.handle("tunnel:status", () => ({
    state: "stopped",
    provider: null,
    publicUrl: null,
    message: "Not started",
    logs: [],
  }))
  ipcMain.handle("tunnel:update-config", (_e, patch: Partial<TunnelConfig>) => {
    const next = store.updateTunnelConfig(patch)
    sendToRenderer("state:changed", next)
    return next
  })
  ipcMain.handle("tunnel:start", () => ({
    state: "stopped",
    provider: null,
    publicUrl: null,
    message: "Tunnel engine initializes in Step 2",
    logs: [],
  }))
  ipcMain.handle("tunnel:stop", () => ({
    state: "stopped",
    provider: null,
    publicUrl: null,
    message: "Stopped",
    logs: [],
  }))
  ipcMain.handle("tunnel:detect-tailscale", () => ({
    installed: false,
    loggedIn: false,
    dnsName: null,
    detail: "Pending Step 2",
  }))
}

void app.whenReady().then(() => {
  registerIpcHandlers()
  createWindow()
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit()
  }
})
