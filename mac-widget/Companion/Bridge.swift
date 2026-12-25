import AppKit
import WidgetKit

@main
struct Launcher {
    @MainActor
    static func main() {
        let app = NSApplication.shared
        let bridge = Bridge()
        app.delegate = bridge
        withExtendedLifetime(bridge) { app.run() }
    }
}

@MainActor
private final class Bridge: NSObject, NSApplicationDelegate {
    private let directoryKey = "DayleafDirectory"
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let status = NSMenuItem(title: "正在读取待办", action: nil, keyEquivalent: "")
    private var timer: Timer?

    private var folder: URL {
        if let directory = UserDefaults.standard.url(forKey: directoryKey) { return directory }
        return FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".dayleaf")
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        item.button?.image = NSImage(systemSymbolName: "leaf", accessibilityDescription: "页间小组件")
        let menu = NSMenu()
        menu.addItem(status)
        menu.addItem(.separator())
        addAction("打开页间", #selector(openDayleaf), menu)
        addAction("立即刷新", #selector(refresh), menu)
        addAction("选择数据目录…", #selector(selectFolder), menu)
        addAction("恢复默认目录", #selector(resetFolder), menu)
        menu.addItem(.separator())
        addAction("退出页间小组件助手", #selector(quit), menu)
        item.menu = menu
        update(force: true)
        // The desktop app can atomically replace widget.json. Reopen its path on each check.
        timer = Timer.scheduledTimer(timeInterval: 15, target: self, selector: #selector(poll(_:)),
                                     userInfo: nil, repeats: true)
        timer?.tolerance = 2
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        guard let url = Dayleaf.openURL, urls.contains(url) else { return }
        openDayleaf()
    }

    private func addAction(_ label: String, _ action: Selector, _ menu: NSMenu) {
        let option = menu.addItem(withTitle: label, action: action, keyEquivalent: "")
        option.target = self
    }

    @objc private func openDayleaf() {
        let workspace = NSWorkspace.shared
        guard let url = workspace.urlForApplication(withBundleIdentifier: "app.dayleaf.todo") else {
            let alert = NSAlert()
            alert.messageText = "请先安装页间"
            alert.informativeText = "将 Dayleaf.app 移到应用程序目录并打开一次。"
            NSApp.activate()
            alert.runModal()
            return
        }
        workspace.openApplication(at: url, configuration: NSWorkspace.OpenConfiguration(), completionHandler: nil)
    }

    @objc private func selectFolder() {
        let picker = NSOpenPanel()
        picker.message = "选择包含 widget.json 的页间数据目录"
        picker.canChooseFiles = false
        picker.canChooseDirectories = true
        picker.showsHiddenFiles = true
        picker.directoryURL = folder
        NSApp.activate()
        guard picker.runModal() == .OK, let url = picker.url else { return }
        UserDefaults.standard.set(url, forKey: directoryKey)
        refresh()
    }

    @objc private func resetFolder() {
        UserDefaults.standard.removeObject(forKey: directoryKey)
        refresh()
    }

    @objc private func quit() { NSApp.terminate(nil) }
    @objc private func refresh() { update(force: true) }
    @objc private func poll(_ timer: Timer) { update(force: false) }

    private func update(force: Bool) {
        let source = folder.appendingPathComponent(Dayleaf.filename)
        item.button?.toolTip = source.path
        guard let target = Dayleaf.snapshotURL, source.resolvingSymlinksInPath() != target.resolvingSymlinksInPath() else {
            status.title = "请检查共享目录与签名"
            return
        }
        let next: Snapshot
        do {
            next = try Snapshot.load(source)
        } catch {
            status.title = "请检查数据目录中的 widget.json"
            // Never leave tasks from a previously selected directory visible.
            if FileManager.default.fileExists(atPath: target.path) {
                do {
                    try FileManager.default.removeItem(at: target)
                    WidgetCenter.shared.reloadTimelines(ofKind: Dayleaf.widget)
                } catch {
                    status.title = "清除旧数据失败，请检查共享目录"
                }
            }
            return
        }
        do {
            if try next.publish(to: target) || force {
                WidgetCenter.shared.reloadTimelines(ofKind: Dayleaf.widget)
            }
            status.title = "页间 · \(next.total) 项待办"
        } catch {
            status.title = "无法写入小组件，请检查签名"
        }
    }
}
