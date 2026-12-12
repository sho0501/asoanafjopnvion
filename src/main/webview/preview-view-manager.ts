import { type BaseWindow, WebContentsView } from "electron"
import type { PreviewConsoleEntry, ViewBounds } from "../../shared/types"

const MAX_CONSOLE_LOGS = 200

export class PreviewViewManager {
  private view: WebContentsView | null = null
  private attached = false
  private debuggerAttached = false
  private currentBounds: ViewBounds | null = null
  private overlayOpen = false
  private currentUrl = "http://localhost:3000"
  private consoleLogs: PreviewConsoleEntry[] = []

  constructor(
    private readonly win: BaseWindow,
    private readonly onUrlChanged: (url: string) => void,
    private readonly onConsoleEntry: (entry: PreviewConsoleEntry) => void,
  ) {}

  private ensureView(): WebContentsView {
    if (this.view) return this.view

    const view = new WebContentsView({
      webPreferences: {
        partition: "persist:preview",
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    view.setBackgroundColor("#141414")
    const wc = view.webContents

    const emitUrl = () => {
      const url = wc.getURL()
      if (url) {
        this.currentUrl = url
        this.onUrlChanged(url)
      }
    }

    wc.on("did-navigate", emitUrl)
    wc.on("did-navigate-in-page", emitUrl)

    this.attachDebugger(wc)
    this.view = view
    void wc.loadURL(this.currentUrl).catch(() => undefined)
    return view
  }

  private attachDebugger(wc: Electron.WebContents): void {
    if (this.debuggerAttached) return
    try {
      wc.debugger.attach("1.3")
      this.debuggerAttached = true
      void wc.debugger.sendCommand("Runtime.enable").catch(() => undefined)
      void wc.debugger.sendCommand("Log.enable").catch(() => undefined)
      void wc.debugger.sendCommand("DOM.enable").catch(() => undefined)

      wc.debugger.on("message", (_event, method, params) => {
        if (method === "Runtime.consoleAPICalled") {
          const args = Array.isArray(params?.args)
            ? params.args
                .map((a: { value?: unknown; description?: string }) =>
                  a.value !== undefined ? String(a.value) : a.description ?? "[object]",
                )
                .join(" ")
            : ""
          this.pushLog(String(params?.type || "log"), args)
        } else if (method === "Log.entryAdded" && params?.entry) {
          this.pushLog(String(params.entry.level || "info"), String(params.entry.text || ""))
        }
      })

      wc.debugger.on("detach", () => {
        this.debuggerAttached = false
      })
    } catch {
      this.debuggerAttached = false
    }
  }

  private pushLog(level: string, text: string): void {
    const entry: PreviewConsoleEntry = { level, text, timestamp: Date.now() }
    this.consoleLogs.push(entry)
    if (this.consoleLogs.length > MAX_CONSOLE_LOGS) {
      this.consoleLogs.shift()
    }
    this.onConsoleEntry(entry)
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
    const shouldShow =
      !this.overlayOpen &&
      this.currentBounds !== null &&
      this.currentBounds.width > 10 &&
      this.currentBounds.height > 10

    if (shouldShow && this.currentBounds) {
      const view = this.ensureView()
      if (!this.attached) {
        this.win.contentView.addChildView(view)
        this.attached = true
      }
      view.webContents.setBackgroundThrottling(false)
      view.setBounds({
        x: Math.round(this.currentBounds.x),
        y: Math.round(this.currentBounds.y),
        width: Math.round(this.currentBounds.width),
        height: Math.round(this.currentBounds.height),
      })
    } else if (this.view && this.attached) {
      this.view.webContents.setBackgroundThrottling(true)
      try {
        this.win.contentView.removeChildView(this.view)
      } catch {
        // ignore
      }
      this.attached = false
    }
  }

  navigate(action: "back" | "forward" | "reload" | "go", url?: string): void {
    const view = this.ensureView()
    const wc = view.webContents
    if (action === "back" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
    else if (action === "forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
    else if (action === "reload") wc.reload()
    else if (action === "go" && url) {
      const normalized = /^https?:\/\//i.test(url.trim()) ? url.trim() : `http://${url.trim()}`
      this.currentUrl = normalized
      void wc.loadURL(normalized).catch(() => undefined)
    }
  }

  // --- CDP Operations exclusively for Preview Browser ---

  async cdpOpen(url: string): Promise<{ url: string; title: string }> {
    const normalized = /^https?:\/\//i.test(url.trim()) ? url.trim() : `http://${url.trim()}`
    const view = this.ensureView()
    this.currentUrl = normalized
    await view.webContents.loadURL(normalized)
    return {
      url: view.webContents.getURL() || normalized,
      title: view.webContents.getTitle() || "",
    }
  }

  private async evalInPreview<T>(expression: string): Promise<T> {
    const view = this.ensureView()
    const wc = view.webContents
    this.attachDebugger(wc)
    if (!this.debuggerAttached) {
      throw new Error("Preview debugger is not attached")
    }
    const res = (await wc.debugger.sendCommand("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })) as { result?: { value?: T }; exceptionDetails?: { text?: string } }
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || "Preview evaluation failed")
    }
    return res.result?.value as T
  }

  async cdpClick(selector?: string, x?: number, y?: number): Promise<{ clicked: boolean; detail: string }> {
    const view = this.ensureView()
    const wc = view.webContents
    this.attachDebugger(wc)

    if (typeof x === "number" && typeof y === "number") {
      await wc.debugger.sendCommand("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x,
        y,
        button: "left",
        clickCount: 1,
      })
      await wc.debugger.sendCommand("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x,
        y,
        button: "left",
        clickCount: 1,
      })
      return { clicked: true, detail: `Clicked coordinates (${x}, ${y})` }
    }

    if (!selector) {
      throw new Error("Provide either selector or (x, y) coordinates")
    }

    const result = await this.evalInPreview<{ ok: boolean; reason?: string }>(
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return { ok: false, reason: "Selector not found" };
        el.scrollIntoView({ block: "center", inline: "center" });
        el.click();
        return { ok: true };
      })()`,
    )
    if (!result?.ok) {
      throw new Error(result?.reason || `Element not found: ${selector}`)
    }
    return { clicked: true, detail: `Clicked ${selector}` }
  }

  async cdpType(selector: string, text: string, submit?: boolean): Promise<{ typed: boolean; detail: string }> {
    const result = await this.evalInPreview<{ ok: boolean; reason?: string }>(
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return { ok: false, reason: "Selector not found" };
        el.focus();
        if ("value" in el) {
          const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const desc = Object.getOwnPropertyDescriptor(proto, "value");
          if (desc && desc.set) desc.set.call(el, ${JSON.stringify(text)});
          else el.value = ${JSON.stringify(text)};
          el.dispatchEvent(new Event("input", { bubbles: true }));
          el.dispatchEvent(new Event("change", { bubbles: true }));
        } else {
          el.textContent = ${JSON.stringify(text)};
        }
        if (${Boolean(submit)} && el.form) {
          el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit();
        }
        return { ok: true };
      })()`,
    )
    if (!result?.ok) {
      throw new Error(result?.reason || `Element not found: ${selector}`)
    }
    return { typed: true, detail: `Typed into ${selector}` }
  }

  async cdpSnapshot(includeScreenshot = false): Promise<{
    url: string
    title: string
    textSummary: string
    interactiveElements: Array<{ tag: string; text: string; selector: string }>
    screenshotBase64?: string
  }> {
    const view = this.ensureView()
    const wc = view.webContents
    this.attachDebugger(wc)

    const domData = await this.evalInPreview<{
      url: string
      title: string
      textSummary: string
      interactiveElements: Array<{ tag: string; text: string; selector: string }>
    }>(
      `(() => {
        const text = (document.body?.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 6000);
        const els = Array.from(document.querySelectorAll("a,button,input,textarea,select,[role='button']"))
          .slice(0, 60)
          .map((el) => {
            const tag = el.tagName.toLowerCase();
            const id = el.id ? "#" + el.id : "";
            const cls = typeof el.className === "string" && el.className.trim()
              ? "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".")
              : "";
            const label = (el.textContent || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "").trim().slice(0, 60);
            return { tag, text: label, selector: tag + id + cls };
          });
        return { url: location.href, title: document.title, textSummary: text, interactiveElements: els };
      })()`,
    )

    let screenshotBase64: string | undefined
    if (includeScreenshot && this.debuggerAttached) {
      const shot = (await wc.debugger.sendCommand("Page.captureScreenshot", {
        format: "png",
      })) as { data?: string }
      screenshotBase64 = shot?.data
    }

    return {
      ...domData,
      screenshotBase64,
    }
  }

  getConsoleLogs(): PreviewConsoleEntry[] {
    return [...this.consoleLogs]
  }

  clearConsoleLogs(): void {
    this.consoleLogs = []
  }

  dispose(): void {
    if (!this.view) return
    if (this.attached) {
      try {
        this.win.contentView.removeChildView(this.view)
      } catch {
        // ignore
      }
    }
    try {
      if (this.debuggerAttached) this.view.webContents.debugger.detach()
    } catch {
      // ignore
    }
    try {
      this.view.webContents.close()
    } catch {
      // ignore
    }
    this.view = null
  }
}
