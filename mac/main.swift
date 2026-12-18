// Map Studio for the Mac: a window on the local map server, which lives and dies with the app.
import AppKit
import WebKit

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    var window: NSWindow!
    var web: WKWebView!
    let server = Process()
    let lifeline = Pipe() // the server stops when this closes
    var quitting = false
    var home: URL?

    func applicationDidFinishLaunching(_ note: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addUserScript(WKUserScript(source: "document.documentElement.classList.add('app')", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if TEST
        config.userContentController.add(self, name: "test")
        #endif
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1380, height: 880), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Map Studio"
        window.minSize = NSSize(width: 900, height: 600)
        window.appearance = NSAppearance(named: .aqua) // colours are judged against a light desk
        window.contentView = web
        window.center()
        window.setFrameAutosaveName("main")
        window.makeKeyAndOrderFront(nil)
        menus()
        do { try start() } catch { fail("The map engine could not start.", error.localizedDescription) }
        NSApp.activate(ignoringOtherApps: true)
    }

    // MARK: The server
    func start() throws {
        let files = FileManager.default
        let code = Bundle.main.resourceURL!.appendingPathComponent("studio")
        var env = ProcessInfo.processInfo.environment
        let data = env["MAP_STUDIO_DATA"].map { URL(fileURLWithPath: $0) } ?? files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Map Studio")
        let seed = Bundle.main.resourceURL!.appendingPathComponent("seed")
        if !files.fileExists(atPath: data.path) {
            try files.createDirectory(at: data.deletingLastPathComponent(), withIntermediateDirectories: true)
            if files.fileExists(atPath: seed.path) { try files.copyItem(at: seed, to: data) } else { try files.createDirectory(at: data, withIntermediateDirectories: true) }
        }
        env["MAP_STUDIO_DATA"] = data.path
        if env["MAP_STUDIO_EXPORTS"] == nil { env["MAP_STUDIO_EXPORTS"] = files.urls(for: .picturesDirectory, in: .userDomainMask)[0].appendingPathComponent("Map Studio").path }
        env["PYTHONPATH"] = code.appendingPathComponent("lib").path
        env["PYTHONDONTWRITEBYTECODE"] = "1"
        server.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        server.arguments = [code.appendingPathComponent("server.py").path, "--app"]
        server.environment = env
        server.standardInput = lifeline
        let out = Pipe(), err = Pipe()
        server.standardOutput = out
        server.standardError = err
        var said = "", trouble = ""
        err.fileHandleForReading.readabilityHandler = { h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil; return }
            DispatchQueue.main.async { trouble = String((trouble + String(decoding: d, as: UTF8.self)).suffix(600)) }
        }
        out.fileHandleForReading.readabilityHandler = { h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil; return }
            DispatchQueue.main.async {
                guard self.home == nil else { return }
                said += String(decoding: d, as: UTF8.self)
                guard said.hasSuffix("\n"), let port = Int(said.replacingOccurrences(of: "PORT ", with: "").trimmingCharacters(in: .whitespacesAndNewlines)) else { return }
                self.home = URL(string: "http://127.0.0.1:\(port)/")!
                self.web.load(URLRequest(url: self.home!))
            }
        }
        server.terminationHandler = { _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
                if !self.quitting { self.fail("The map engine stopped.", trouble.isEmpty ? "Open Map Studio again to carry on. Your last change was saved." : trouble) }
            }
        }
        try server.run()
    }

    func fail(_ title: String, _ text: String) {
        quitting = true
        let a = NSAlert()
        a.messageText = title
        a.informativeText = text
        a.addButton(withTitle: "Quit")
        a.runModal()
        NSApp.terminate(nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }

    func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
        if quitting || home == nil { quitting = true; return .terminateNow }
        // Save the last change, and ask before an export is lost.
        var answered = false
        let finish = { (busy: Bool) in
            if answered { return }
            answered = true
            if busy {
                let a = NSAlert()
                a.messageText = "An export is still running."
                a.informativeText = "Quitting now cancels it."
                a.addButton(withTitle: "Keep Exporting")
                a.addButton(withTitle: "Quit Anyway")
                if a.runModal() == .alertFirstButtonReturn {
                    app.reply(toApplicationShouldTerminate: false)
                    self.window.makeKeyAndOrderFront(nil)
                    return
                }
            }
            self.quitting = true
            app.reply(toApplicationShouldTerminate: true)
        }
        web.callAsyncJavaScript("await saveNow(); return (await api('/api/export')).state === 'running'", arguments: [:], in: nil, in: .page) { r in
            finish(((try? r.get()) as? Bool) ?? false)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { finish(false) }
        return .terminateLater
    }

    func applicationWillTerminate(_ note: Notification) {
        try? lifeline.fileHandleForWriting.close()
        let until = Date().addingTimeInterval(2)
        while server.isRunning && Date() < until { usleep(20_000) }
        if server.isRunning { server.terminate() }
    }

    // MARK: The page
    func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let home else { return decisionHandler(.cancel) }
        if url.host == home.host && url.port == home.port { return decisionHandler(.allow) }
        if action.targetFrame?.isMainFrame ?? true {
            if url.scheme == "https" { NSWorkspace.shared.open(url) }
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, url.scheme == "https" { NSWorkspace.shared.open(url) }
        return nil
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { w.reload() }
    #if TEST
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { runTest() }
    #endif

    // MARK: Menus
    func js(_ code: String) { web.evaluateJavaScript(code) }
    func press(_ id: String) { js("document.querySelector('#dlg').open || document.querySelector('#\(id)').click()") }
    func travel(_ id: String) {
        js("/^(text|search|number)$/.test(document.activeElement?.type || '') ? document.execCommand('\(id)') : document.querySelector('#dlg').open || document.querySelector('#\(id)').click()")
    }
    @objc func savePreset() { press("save") }
    @objc func savePresetAs() { press("saveas") }
    @objc func exportMap() { press("export") }
    @objc func undoChange() { travel("undo") }
    @objc func redoChange() { travel("redo") }
    @objc func drawMap() { js("document.activeElement?.blur(); document.querySelector('#dlg').open || document.querySelector('#draw').disabled || draw()") }
    @objc func preview() { press("look") }
    @objc func zoomIn() { press("zin") }
    @objc func zoomOut() { press("zout") }
    @objc func fitView() { press("zfit") }

    func menus() {
        let bar = NSMenu()
        func menu(_ title: String, _ items: [NSMenuItem]) {
            let m = NSMenu(title: title)
            items.forEach(m.addItem)
            let i = NSMenuItem()
            i.submenu = m
            bar.addItem(i)
        }
        func own(_ t: String, _ s: Selector, _ key: String, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: s, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            i.target = self
            return i
        }
        func std(_ t: String, _ s: Selector, _ key: String, _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: s, keyEquivalent: key)
            i.keyEquivalentModifierMask = mods
            return i
        }
        menu("Map Studio", [std("About Map Studio", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), .separator(), std("Hide Map Studio", #selector(NSApplication.hide(_:)), "h"), std("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]), .separator(), std("Quit Map Studio", #selector(NSApplication.terminate(_:)), "q")])
        menu("File", [own("Save Preset", #selector(savePreset), "s"), own("Save Preset As…", #selector(savePresetAs), "s", [.command, .shift]), .separator(), own("Export…", #selector(exportMap), "e"), .separator(), std("Close Window", #selector(NSWindow.performClose(_:)), "w")])
        menu("Edit", [own("Undo", #selector(undoChange), "z"), own("Redo", #selector(redoChange), "z", [.command, .shift]), .separator(), std("Cut", #selector(NSText.cut(_:)), "x"), std("Copy", #selector(NSText.copy(_:)), "c"), std("Paste", #selector(NSText.paste(_:)), "v"), std("Select All", #selector(NSText.selectAll(_:)), "a")])
        menu("View", [own("Draw", #selector(drawMap), "\r"), own("Show or Hide Preview", #selector(preview), "p", [.command, .shift]), .separator(), own("Zoom In", #selector(zoomIn), "+"), own("Zoom Out", #selector(zoomOut), "-"), own("Fit", #selector(fitView), "0"), .separator(), std("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])])
        menu("Window", [std("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), std("Zoom", #selector(NSWindow.performZoom(_:)), "")])
        NSApp.mainMenu = bar
        NSApp.windowsMenu = bar.items.last?.submenu
    }

    #if TEST
    // Built only for checking the app: runs a script in the page, saves a picture of it, prints the answer.
    var tested = false
    /// Real mouse and key events for the page: {down|up|move: [x, y]} or {type: "text"}.
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let d = m.body as? [String: Any] else { return }
        let now = ProcessInfo.processInfo.systemUptime, n = window.windowNumber
        for (k, t) in [("down", NSEvent.EventType.leftMouseDown), ("move", .leftMouseDragged), ("up", .leftMouseUp)] {
            guard let p = d[k] as? [Double] else { continue }
            let at = web.convert(NSPoint(x: p[0], y: web.isFlipped ? p[1] : web.bounds.height - p[1]), to: nil)
            if let e = NSEvent.mouseEvent(with: t, location: at, modifierFlags: [], timestamp: now, windowNumber: n, context: nil, eventNumber: 0, clickCount: 1, pressure: 1) { window.sendEvent(e) }
        }
        for ch in (d["type"] as? String) ?? "" {
            for t in [NSEvent.EventType.keyDown, .keyUp] {
                if let e = NSEvent.keyEvent(with: t, location: .zero, modifierFlags: [], timestamp: now, windowNumber: n, context: nil, characters: String(ch), charactersIgnoringModifiers: String(ch), isARepeat: false, keyCode: ch == " " ? 49 : 0) { window.sendEvent(e) }
            }
        }
    }
    func runTest() {
        let env = ProcessInfo.processInfo.environment
        guard !tested, let code = env["TEST_JS"], let shot = env["TEST_PNG"] else { return }
        tested = true
        web.callAsyncJavaScript(code, arguments: [:], in: nil, in: .page) { r in
            print("RESULT", r); fflush(stdout)
            self.web.takeSnapshot(with: nil) { image, _ in
                if let t = image?.tiffRepresentation, let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: shot)) }
                NSApp.terminate(nil)
            }
        }
    }
    #endif
}

#if TEST
extension App: WKScriptMessageHandler {}
#endif

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = App()
app.delegate = delegate
app.run()
