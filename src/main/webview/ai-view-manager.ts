import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { app, type BaseWindow, WebContentsView } from "electron"
import type { SiteCssConfig, ViewBounds, WebAiSite, WebViewStateEvent } from "../../shared/types"

interface ManagedAiView {
  siteId: string
  view: WebContentsView
  attached: boolean
  lastUrl: string
  lastUsedAt: number
  builtinCssKey: string | null
  customCssKey: string | null
}

const MAX_LIVE_AI_VIEWS = 2

export class AiViewManager {
  private readonly views = new Map<string, ManagedAiView>()
  private readonly lastUrls = new Map<string, string>()
  private activeSiteId: string | null = null
  private currentBounds: ViewBounds | null = null
  private overlayOpen = false

  constructor(
    private readonly win: BaseWindow,
    private readonly getSite: (siteId: string) => WebAiSite | undefined,
    private readonly getCssConfig: (siteId: string) => SiteCssConfig,
    private readonly onStateEvent: (event: WebViewStateEvent) => void,
  ) {}

  resolveSiteStylePath(siteId: string): string {
    const safeId = siteId.replace(/[^a-zA-Z0-9_-]/g, "")
    const candidates = [
      path.join(app.getAppPath(), "src", "site-styles"),
      path.join(process.resourcesPath, "app.asar", "src", "site-styles"),
      path.join(process.cwd(), "src", "site-styles"),
    ]
    for (const dir of candidates) {
      const specific = path.join(dir, `${safeId}.css`)
      if (existsSync(specific)) return specific
      const fallback = path.join(dir, "default-dark.css")
      if (existsSync(fallback)) return fallback
    }
    return ""
  }

  readBuiltinCss(siteId: string): string {
    const cssPath = this.resolveSiteStylePath(siteId)
    if (!cssPath) return ""
    try {
      return readFileSync(cssPath, "utf8")
    } catch {
      return ""
    }
  }

  private getOrCreateView(siteId: string, initialUrl?: string): ManagedAiView | null {
    const existing = this.views.get(siteId)
    if (existing) {
      existing.lastUsedAt = Date.now()
      return existing
    }

    const site = this.getSite(siteId)
    if (!site) return null

    // Enforce LRU memory cap before instantiating a new WebContentsView
    if (this.views.size >= MAX_LIVE_AI_VIEWS) {
      let oldest: ManagedAiView | null = null
      for (const entry of this.views.values()) {
        if (entry.siteId === siteId) continue
        if (!oldest || entry.lastUsedAt < oldest.lastUsedAt) {
          oldest = entry
        }
      }
      if (oldest) {
        this.destroyView(oldest.siteId)
      }
    }

    const targetUrl = initialUrl || this.lastUrls.get(siteId) || site.url
    const view = new WebContentsView({
      webPreferences: {
        partition: `persist:ai-${siteId}`,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })

    view.setBackgroundColor("#141414")
    const wc = view.webContents

    // Strip Electron/app tokens from User-Agent so Web AI sites load cleanly
    const cleanUa = wc
      .getUserAgent()
      .replace(/\s*Electron\/[^\s]+/gi, "")
      .replace(/\s*opencode-webview\/[^\s]+/gi, "")
    wc.setUserAgent(cleanUa)

    // Allow OAuth/SSO login popups within the same persistent partition
    wc.setWindowOpenHandler(({ url }) => {
      if (url.startsWith("https://") || url.startsWith("http://")) {
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            width: 560,
            height: 700,
            backgroundColor: "#1c1c1c",
            webPreferences: {
              partition: `persist:ai-${siteId}`,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        }
      }
      return { action: "deny" }
    })

    const managed: ManagedAiView = {
      siteId,
      view,
      attached: false,
      lastUrl: targetUrl,
      lastUsedAt: Date.now(),
      builtinCssKey: null,
      customCssKey: null,
    }

    const emitState = (error?: string) => {
      const url = wc.getURL() || managed.lastUrl
      managed.lastUrl = url
      this.lastUrls.set(siteId, url)
      if (this.activeSiteId === siteId) {
        this.onStateEvent({
          siteId,
          url,
          title: wc.getTitle() || site.name,
          canGoBack: wc.navigationHistory.canGoBack(),
          canGoForward: wc.navigationHistory.canGoForward(),
          isLoading: wc.isLoading(),
          error,
        })
      }
    }

    wc.on("did-navigate", () => emitState())
    wc.on("did-navigate-in-page", () => emitState())
    wc.on("page-title-updated", () => emitState())
    wc.on("did-start-loading", () => emitState())
    wc.on("did-fail-load", (_ev, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (isMainFrame && errorCode !== -3) {
        emitState(`${errorDescription || "Load failed"} (${errorCode}) - ${validatedURL}`)
      }
    })
    wc.on("did-stop-loading", () => {
      emitState()
      void this.applyCssToView(managed)
    })
    wc.on("dom-ready", () => {
      void this.applyCssToView(managed)
    })

    this.views.set(siteId, managed)
    void wc.loadURL(targetUrl).catch(() => undefined)
    return managed
  }

  private destroyView(siteId: string): void {
    const entry = this.views.get(siteId)
    if (!entry) return
    this.lastUrls.set(siteId, entry.lastUrl)
    if (entry.attached) {
      try {
        this.win.contentView.removeChildView(entry.view)
      } catch {
        // ignore if already removed
      }
    }
    try {
      entry.view.webContents.close()
    } catch {
      // ignore close errors
    }
    this.views.delete(siteId)
  }

  async applyCss(siteId: string): Promise<void> {
    const entry = this.views.get(siteId)
    if (entry) {
      await this.applyCssToView(entry)
    }
  }

  private async applyCssToView(entry: ManagedAiView): Promise<void> {
    const wc = entry.view.webContents
    if (wc.isDestroyed()) return
    const cfg = this.getCssConfig(entry.siteId)

    if (entry.builtinCssKey) {
      await wc.removeInsertedCSS(entry.builtinCssKey).catch(() => undefined)
      entry.builtinCssKey = null
    }
    if (entry.customCssKey) {
      await wc.removeInsertedCSS(entry.customCssKey).catch(() => undefined)
      entry.customCssKey = null
    }

    if (cfg.enabled) {
      const builtinCss = this.readBuiltinCss(entry.siteId)
      if (builtinCss.trim()) {
        entry.builtinCssKey = await wc.insertCSS(builtinCss).catch(() => null)
      }
    }

    if (cfg.customCss && cfg.customCss.trim()) {
      entry.customCssKey = await wc.insertCSS(cfg.customCss).catch(() => null)
    }
  }

  showSite(siteId: string, url?: string): void {
    this.activeSiteId = siteId
    const target = this.getOrCreateView(siteId, url)
    if (!target) return

    if (url && url !== target.lastUrl) {
      target.lastUrl = url
      this.lastUrls.set(siteId, url)
      void target.view.webContents.loadURL(url).catch(() => undefined)
    }

    // Throttle and detach inactive views to minimize CPU/GPU memory overhead
    for (const entry of this.views.values()) {
      if (entry.siteId !== siteId) {
        entry.view.webContents.setBackgroundThrottling(true)
        if (entry.attached) {
          try {
            this.win.contentView.removeChildView(entry.view)
          } catch {
            // ignore
          }
          entry.attached = false
        }
      }
    }

    target.view.webContents.setBackgroundThrottling(false)
    this.syncVisibility()

    const wc = target.view.webContents
    const site = this.getSite(siteId)
    this.onStateEvent({
      siteId,
      url: wc.getURL() || target.lastUrl,
      title: wc.getTitle() || site?.name || siteId,
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      isLoading: wc.isLoading(),
    })
  }

  setBounds(bounds: ViewBounds | null): void {
    this.currentBounds = bounds
    this.syncVisibility()
  }

  setOverlayOpen(open: boolean): void {
    this.overlayOpen = open
    this.syncVisibility()
  }

  private syncVisibility(): void {
    if (!this.activeSiteId) return
    const active = this.views.get(this.activeSiteId)
    if (!active) return

    const shouldShow =
      !this.overlayOpen &&
      this.currentBounds !== null &&
      this.currentBounds.width > 10 &&
      this.currentBounds.height > 10

    if (shouldShow && this.currentBounds) {
      if (!active.attached) {
        this.win.contentView.addChildView(active.view)
        active.attached = true
      }
      active.view.setBounds({
        x: Math.round(this.currentBounds.x),
        y: Math.round(this.currentBounds.y),
        width: Math.round(this.currentBounds.width),
        height: Math.round(this.currentBounds.height),
      })
    } else if (active.attached) {
      try {
        this.win.contentView.removeChildView(active.view)
      } catch {
        // ignore
      }
      active.attached = false
    }
  }

  navigate(action: "back" | "forward" | "reload" | "go", url?: string): void {
    if (!this.activeSiteId) return
    const active = this.views.get(this.activeSiteId)
    if (!active) return
    const wc = active.view.webContents
    if (action === "back" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
    else if (action === "forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
    else if (action === "reload") wc.reload()
    else if (action === "go" && url) {
      const normalized = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`
      void wc.loadURL(normalized).catch(() => undefined)
    }
  }

  getActiveState(): WebViewStateEvent | null {
    if (!this.activeSiteId) return null
    const active = this.views.get(this.activeSiteId)
    if (!active) return null
    const wc = active.view.webContents
    const site = this.getSite(this.activeSiteId)
    return {
      siteId: this.activeSiteId,
      url: wc.getURL() || active.lastUrl,
      title: wc.getTitle() || site?.name || this.activeSiteId,
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      isLoading: wc.isLoading(),
    }
  }

  getCurrentUrl(): string | null {
    if (!this.activeSiteId) return null
    const active = this.views.get(this.activeSiteId)
    if (!active) return null
    return active.view.webContents.getURL() || active.lastUrl
  }

  disposeAll(): void {
    for (const siteId of [...this.views.keys()]) {
      this.destroyView(siteId)
    }
  }
}
