import { randomBytes, randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { app } from "electron"
import {
  DEFAULT_WEB_AI_SITES,
  type AiSession,
  type AppState,
  type McpConfig,
  type Project,
  type SiteCssConfig,
  type TunnelConfig,
  type WebAiSite,
} from "../../shared/types"

const DEFAULT_MCP_CONFIG = (): McpConfig => ({
  enabled: true,
  port: 38471,
  token: randomBytes(24).toString("hex"),
  enableOAuth: true,
  enablePathToken: true,
  categories: {
    files: true,
    search: true,
    shell: true,
    lsp: true,
    browser: true,
    git: true,
    handoff: true,
  },
})

const DEFAULT_TUNNEL_CONFIG = (): TunnelConfig => ({
  provider: "tailscale",
  ngrokAuthtoken: "",
  ngrokDomain: "",
  cloudflareToken: "",
  cloudflareHostname: "",
  wizardCompleted: false,
})

function createDefaultState(): AppState {
  const siteCss: Record<string, SiteCssConfig> = {}
  for (const site of DEFAULT_WEB_AI_SITES) {
    siteCss[site.id] = { enabled: true, customCss: "" }
  }
  return {
    projects: [],
    activeProjectId: null,
    activeSiteId: "muse",
    customSites: [],
    siteCss,
    mcp: DEFAULT_MCP_CONFIG(),
    tunnel: DEFAULT_TUNNEL_CONFIG(),
  }
}

export class AppStore {
  private readonly filePath: string
  private state: AppState

  constructor() {
    const dir = app.getPath("userData")
    mkdirSync(dir, { recursive: true })
    this.filePath = path.join(dir, "state.json")
    this.state = this.load()
  }

  private load(): AppState {
    if (!existsSync(this.filePath)) {
      const initial = createDefaultState()
      this.saveRaw(initial)
      return initial
    }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, "utf8")) as Partial<AppState>
      const def = createDefaultState()
      const merged: AppState = {
        projects: Array.isArray(raw.projects) ? raw.projects : [],
        activeProjectId: raw.activeProjectId ?? null,
        activeSiteId: raw.activeSiteId || "muse",
        customSites: Array.isArray(raw.customSites) ? raw.customSites : [],
        siteCss: { ...def.siteCss, ...(raw.siteCss ?? {}) },
        mcp: {
          ...def.mcp,
          ...(raw.mcp ?? {}),
          token: raw.mcp?.token || def.mcp.token,
          categories: { ...def.mcp.categories, ...(raw.mcp?.categories ?? {}) },
        },
        tunnel: {
          ...def.tunnel,
          ...(raw.tunnel ?? {}),
        },
      }
      return merged
    } catch {
      const fallback = createDefaultState()
      this.saveRaw(fallback)
      return fallback
    }
  }

  private saveRaw(next: AppState): void {
    const tmp = `${this.filePath}.tmp`
    writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8")
    renameSync(tmp, this.filePath)
  }

  private persist(): void {
    this.saveRaw(this.state)
  }

  getState(): AppState {
    return this.state
  }

  getAllSites(): WebAiSite[] {
    return [...DEFAULT_WEB_AI_SITES, ...this.state.customSites]
  }

  getSiteById(siteId: string): WebAiSite | undefined {
    return this.getAllSites().find((s) => s.id === siteId)
  }

  getActiveProject(): Project | null {
    if (!this.state.activeProjectId) return null
    return this.state.projects.find((p) => p.id === this.state.activeProjectId) ?? null
  }

  addProject(localPath: string): Project {
    const existing = this.state.projects.find(
      (p) => path.resolve(p.localPath) === path.resolve(localPath),
    )
    if (existing) {
      this.state.activeProjectId = existing.id
      this.persist()
      return existing
    }
    const site = this.getSiteById(this.state.activeSiteId) ?? DEFAULT_WEB_AI_SITES[0]
    const initialSession: AiSession = {
      id: randomUUID(),
      title: `${site.name} Session`,
      siteId: site.id,
      threadUrl: site.url,
      updatedAt: Date.now(),
    }
    const project: Project = {
      id: randomUUID(),
      name: path.basename(localPath) || localPath,
      localPath,
      previewUrl: "http://localhost:3000",
      sessions: [initialSession],
      activeSessionId: initialSession.id,
      createdAt: Date.now(),
    }
    this.state.projects.unshift(project)
    this.state.activeProjectId = project.id
    this.persist()
    return project
  }

  removeProject(projectId: string): AppState {
    this.state.projects = this.state.projects.filter((p) => p.id !== projectId)
    if (this.state.activeProjectId === projectId) {
      this.state.activeProjectId = this.state.projects[0]?.id ?? null
    }
    this.persist()
    return this.state
  }

  selectProject(projectId: string): AppState {
    const found = this.state.projects.find((p) => p.id === projectId)
    if (found) {
      this.state.activeProjectId = found.id
      const session = found.sessions.find((s) => s.id === found.activeSessionId) ?? found.sessions[0]
      if (session) {
        found.activeSessionId = session.id
        this.state.activeSiteId = session.siteId
      }
      this.persist()
    }
    return this.state
  }

  updateProjectPreviewUrl(projectId: string, previewUrl: string): AppState {
    const project = this.state.projects.find((p) => p.id === projectId)
    if (project) {
      project.previewUrl = previewUrl.trim() || "http://localhost:3000"
      this.persist()
    }
    return this.state
  }

  createSession(projectId: string, siteId?: string, title?: string): AppState {
    const project = this.state.projects.find((p) => p.id === projectId)
    if (!project) return this.state
    const targetSite = this.getSiteById(siteId || this.state.activeSiteId) ?? DEFAULT_WEB_AI_SITES[0]
    const session: AiSession = {
      id: randomUUID(),
      title: title?.trim() || `${targetSite.name} #${project.sessions.length + 1}`,
      siteId: targetSite.id,
      threadUrl: targetSite.url,
      updatedAt: Date.now(),
    }
    project.sessions.unshift(session)
    project.activeSessionId = session.id
    this.state.activeProjectId = project.id
    this.state.activeSiteId = targetSite.id
    this.persist()
    return this.state
  }

  selectSession(projectId: string, sessionId: string): AppState {
    const project = this.state.projects.find((p) => p.id === projectId)
    if (!project) return this.state
    const session = project.sessions.find((s) => s.id === sessionId)
    if (!session) return this.state
    this.state.activeProjectId = project.id
    project.activeSessionId = session.id
    this.state.activeSiteId = session.siteId
    this.persist()
    return this.state
  }

  deleteSession(projectId: string, sessionId: string): AppState {
    const project = this.state.projects.find((p) => p.id === projectId)
    if (!project) return this.state
    project.sessions = project.sessions.filter((s) => s.id !== sessionId)
    if (project.activeSessionId === sessionId) {
      project.activeSessionId = project.sessions[0]?.id ?? null
    }
    this.persist()
    return this.state
  }

  bookmarkSessionUrl(projectId: string, sessionId: string, url: string, title?: string): AppState {
    const project = this.state.projects.find((p) => p.id === projectId)
    if (!project) return this.state
    const session = project.sessions.find((s) => s.id === sessionId)
    if (!session) return this.state
    session.threadUrl = url
    session.siteId = this.state.activeSiteId
    if (title && title.trim()) {
      session.title = title.trim().slice(0, 60)
    }
    session.updatedAt = Date.now()
    this.persist()
    return this.state
  }

  selectSite(siteId: string): AppState {
    if (this.getSiteById(siteId)) {
      this.state.activeSiteId = siteId
      this.persist()
    }
    return this.state
  }

  addCustomSite(name: string, url: string): AppState {
    const normalizedUrl = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
    const id = `custom-${slug || "ai"}-${Date.now().toString(36)}`
    const site: WebAiSite = {
      id,
      name: name.trim() || "Custom AI",
      url: normalizedUrl,
      isCustom: true,
    }
    this.state.customSites.push(site)
    this.state.siteCss[id] = { enabled: true, customCss: "" }
    this.state.activeSiteId = id
    this.persist()
    return this.state
  }

  removeCustomSite(siteId: string): AppState {
    this.state.customSites = this.state.customSites.filter((s) => s.id !== siteId)
    delete this.state.siteCss[siteId]
    if (this.state.activeSiteId === siteId) {
      this.state.activeSiteId = DEFAULT_WEB_AI_SITES[0].id
    }
    this.persist()
    return this.state
  }

  updateSiteCss(siteId: string, config: SiteCssConfig): AppState {
    this.state.siteCss[siteId] = {
      enabled: Boolean(config.enabled),
      customCss: config.customCss ?? "",
    }
    this.persist()
    return this.state
  }

  updateMcpConfig(patch: Partial<McpConfig>): AppState {
    this.state.mcp = {
      ...this.state.mcp,
      ...patch,
      categories: {
        ...this.state.mcp.categories,
        ...(patch.categories ?? {}),
      },
    }
    this.persist()
    return this.state
  }

  regenerateMcpToken(): AppState {
    this.state.mcp.token = randomBytes(24).toString("hex")
    this.persist()
    return this.state
  }

  updateTunnelConfig(patch: Partial<TunnelConfig>): AppState {
    this.state.tunnel = {
      ...this.state.tunnel,
      ...patch,
    }
    this.persist()
    return this.state
  }
}
