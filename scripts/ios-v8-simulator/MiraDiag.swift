import UIKit
import WebKit

@main final class MiraDiag: UIResponder, UIApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    var window: UIWindow?
    var webView: WKWebView?
    var logURL: URL!
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let args = CommandLine.arguments
        let url = args.dropFirst().first.flatMap(URL.init(string:)) ?? URL(string: "http://127.0.0.1:8765/")!
        let night = args.contains("night")
        let seconds = args.compactMap { Int($0) }.first ?? 90
        let compactWidth = args.first(where: { $0.hasPrefix("se-width=") }).flatMap { Int($0.dropFirst(9)) } ?? 360
        logURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("probe.jsonl")
        FileManager.default.createFile(atPath: logURL.path, contents: nil)
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        // Diagnostic harness only: permits actual recorded audio without a hardware gesture.
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "probe")
        let path = Bundle.main.url(forResource: "probe", withExtension: "js")!
        let source = try! String(contentsOf: path, encoding: .utf8)
            .replacingOccurrences(of: "__MIRA_NIGHT__", with: night ? "true" : "false")
            .replacingOccurrences(of: "__MIRA_SECONDS__", with: String(seconds))
            .replacingOccurrences(of: "__MIRA_SE_WIDTH__", with: String(compactWidth))
            .replacingOccurrences(of: "__MIRA_FLAT__", with: args.contains("flat") ? "true" : "false")
        config.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        let view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.scrollView.contentInsetAdjustmentBehavior = .never
        let vc = UIViewController()
        vc.view = view
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.rootViewController = vc
        w.makeKeyAndVisible()
        window = w
        webView = view
        append(["kind":"native_launch", "os": UIDevice.current.systemVersion, "screenWidth": UIScreen.main.bounds.width, "screenHeight": UIScreen.main.bounds.height, "nativeScale": UIScreen.main.nativeScale])
        view.load(URLRequest(url: url, timeoutInterval: 180))
        return true
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if let object = message.body as? [String: Any] { append(object) }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { append(["kind":"error", "error":"WebContent process terminated"]) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { append(["kind":"error", "error":error.localizedDescription]) }
    private func append(_ row: [String: Any]) {
        var record = row
        record["receivedAtMs"] = Date().timeIntervalSince1970 * 1000
        guard let data = try? JSONSerialization.data(withJSONObject: record), let file = try? FileHandle(forWritingTo: logURL) else { return }
        defer { try? file.close() }
        try? file.seekToEnd()
        try? file.write(contentsOf: data + Data([10]))
    }
}
