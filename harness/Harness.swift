// Offscreen WKWebView harness that mimics MarkEdit's script environment.
//
// Usage:
//   swiftc -O -o build/harness harness/Harness.swift
//   build/harness --md test/sample.md --out build/out.pdf [--preview <markedit-preview.js>]
//                 [--bundle dist/markedit-vector-pdf.js] [--settings settings.json] [--snapshot build/layout.png]
//
// It loads mock-api.js, MarkEdit-preview and the extension bundle as user scripts, then runs the export
// through the mocked `MarkEdit.showSavePanel`, writing the PDF to --out.

import AppKit
import Foundation
import WebKit

struct Options {
  var md = ""
  var out = "build/out.pdf"
  var preview = NSString(string: "~/Library/Containers/app.cyan.markedit/Data/Documents/scripts/markedit-preview.js").expandingTildeInPath
  var bundle = "dist/markedit-vector-pdf.js"
  var mock = "harness/mock-api.js"
  var settings: String?
  var snapshot: String?
  var eval: String?
  var timeout: Double = 180
  var dark = false
  var shot: String?
}

func parseOptions() -> Options {
  var o = Options()
  var args = Array(CommandLine.arguments.dropFirst())
  while !args.isEmpty {
    let key = args.removeFirst()
    func value() -> String { args.isEmpty ? "" : args.removeFirst() }
    switch key {
    case "--md": o.md = value()
    case "--out": o.out = value()
    case "--preview": o.preview = value()
    case "--bundle": o.bundle = value()
    case "--mock": o.mock = value()
    case "--settings": o.settings = value()
    case "--snapshot": o.snapshot = value()
    case "--eval": o.eval = value()
    case "--timeout": o.timeout = Double(value()) ?? 180
    case "--dark": o.dark = true
    case "--shot": o.shot = value()
    default: FileHandle.standardError.write("Unknown option \(key)\n".data(using: .utf8)!)
    }
  }
  return o
}

final class ImageLoader: NSObject, WKURLSchemeHandler {
  let baseURL: URL
  init(baseURL: URL) { self.baseURL = baseURL }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url else { return }
    let name = url.absoluteString.replacingOccurrences(of: "image-loader://", with: "")
    let fileURL = baseURL.appending(path: name.removingPercentEncoding ?? name, directoryHint: .notDirectory)
    if let data = try? Data(contentsOf: fileURL) {
      task.didReceive(URLResponse(url: url, mimeType: nil, expectedContentLength: data.count, textEncodingName: nil))
      task.didReceive(data)
      task.didFinish()
    } else {
      task.didReceive(HTTPURLResponse(url: url, statusCode: 404, httpVersion: nil, headerFields: nil)!)
      task.didFinish()
    }
  }

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class Bridge: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
  let options: Options
  let docURL: URL
  var webView: WKWebView!
  var window: NSWindow!
  var finished = false

  init(options: Options) {
    self.options = options
    self.docURL = URL(fileURLWithPath: options.md).standardizedFileURL
  }

  func log(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }

  func resolve(_ path: String?) -> URL {
    guard let path, !path.isEmpty else { return docURL }
    if path.hasPrefix("/") { return URL(fileURLWithPath: path) }
    return docURL.deletingLastPathComponent().appending(path: path).standardizedFileURL
  }

  func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
    guard let body = message.body as? [String: Any], let method = body["method"] as? String else {
      replyHandler(nil, "bad message"); return
    }
    let args = body["args"] as? [String: Any] ?? [:]
    switch method {
    case "log":
      log("[js] \(args["message"] as? String ?? "")")
      replyHandler(nil, nil)
    case "getFileObject":
      let url = resolve(args["path"] as? String)
      guard let data = try? Data(contentsOf: url) else { replyHandler(NSNull(), nil); return }
      replyHandler(["data": data.base64EncodedString(), "filenameExtension": url.pathExtension], nil)
    case "getFileContent":
      let url = resolve(args["path"] as? String)
      replyHandler((try? String(contentsOf: url, encoding: .utf8)) ?? NSNull(), nil)
    case "getFileInfo":
      let url = resolve(args["path"] as? String)
      var isDir: ObjCBool = false
      guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir) else { replyHandler(NSNull(), nil); return }
      let attrs = (try? FileManager.default.attributesOfItem(atPath: url.path)) ?? [:]
      replyHandler([
        "filePath": url.path,
        "fileSize": (attrs[.size] as? NSNumber)?.intValue ?? 0,
        "parentPath": url.deletingLastPathComponent().path,
        "isDirectory": isDir.boolValue,
      ], nil)
    case "listFiles":
      let url = resolve(args["path"] as? String)
      if let items = try? FileManager.default.contentsOfDirectory(atPath: url.path) { replyHandler(items, nil) } else { replyHandler(NSNull(), nil) }
    case "showSavePanel":
      let out = URL(fileURLWithPath: options.out)
      if let b64 = args["data"] as? String, let data = Data(base64Encoded: b64) {
        try? data.write(to: out)
        log("[harness] saved \(data.count) bytes to \(out.path) (suggested name: \(args["fileName"] as? String ?? "-"))")
        replyHandler(true, nil)
      } else if let s = args["string"] as? String {
        try? s.write(to: out, atomically: true, encoding: .utf8)
        replyHandler(true, nil)
      } else {
        replyHandler(false, nil)
      }
    case "showAlert":
      log("[alert] \(args["title"] as? String ?? "") — \(args["message"] as? String ?? "")")
      replyHandler(0, nil)
    default:
      replyHandler(nil, "unknown method \(method)")
    }
  }

  func start() {
    let config = WKWebViewConfiguration()
    let ucc = WKUserContentController()
    ucc.addScriptMessageHandler(self, contentWorld: .page, name: "native")

    func add(_ path: String) {
      guard let src = try? String(contentsOfFile: path, encoding: .utf8) else { log("missing script \(path)"); exit(2) }
      // Mimic MarkEdit's per-script wrapper and surface load errors.
      let wrapped = "try { (function(){ const module={exports:{}}; const exports=module.exports;\n" + src + "\n})(); } catch (e) { window.webkit.messageHandlers.native.postMessage({method:'log', args:{message:'LOAD ERROR ' + '\(URL(fileURLWithPath: path).lastPathComponent) ' + e + '\\n' + e.stack}}); }"
      ucc.addUserScript(WKUserScript(source: wrapped, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
    }

    let markdown = (try? String(contentsOf: docURL, encoding: .utf8)) ?? ""
    let settings = options.settings.flatMap { try? String(contentsOfFile: $0, encoding: .utf8) } ?? "{}"
    let boot = "window.__harness__ = { markdown: \(jsonString(markdown)), filePath: \(jsonString(docURL.path)), settings: \(settings) };"
    ucc.addUserScript(WKUserScript(source: boot, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    add(options.mock)
    if !options.preview.isEmpty { add(options.preview) }
    add(options.bundle)

    config.userContentController = ucc
    config.setURLSchemeHandler(ImageLoader(baseURL: docURL.deletingLastPathComponent()), forURLScheme: "image-loader")

    let frame = NSRect(x: 0, y: 0, width: 1000, height: 1200)
    webView = WKWebView(frame: frame, configuration: config)
    webView.isInspectable = true
    webView.navigationDelegate = self
    webView.uiDelegate = self
    if options.dark { NSApp.appearance = NSAppearance(named: .darkAqua) } else { NSApp.appearance = NSAppearance(named: .aqua) }
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1000, height: 1200), styleMask: [.borderless], backing: .buffered, defer: false)
    window.contentView = webView
    window.alphaValue = 0.01
    window.ignoresMouseEvents = true
    window.orderFront(nil)
    webView.loadHTMLString("<!doctype html><html><head><meta charset=\"utf-8\"></head><body></body></html>", baseURL: URL(string: "http://localhost/"))

    DispatchQueue.main.asyncAfter(deadline: .now() + options.timeout) {
      self.log("[harness] timeout"); exit(3)
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    let script = options.eval ?? "return await window.__harnessRun__();"
    webView.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
      switch result {
      case .success(let value):
        if let s = value as? String { print(s) } else { print(value) }
        if let shot = self.options.shot {
          self.takeWindowShot(to: shot) { exit(0) }
        } else if let snap = self.options.snapshot {
          self.takeSnapshot(to: snap) { exit(0) }
        } else {
          exit(0)
        }
      case .failure(let error):
        self.log("[harness] JS error: \(error)")
        exit(1)
      }
    }
  }

  /// Snapshot the whole web view (dialogs, previews).
  func takeWindowShot(to path: String, done: @escaping () -> Void) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
      let cfg = WKSnapshotConfiguration()
      cfg.rect = self.webView.bounds
      self.webView.takeSnapshot(with: cfg) { image, error in
        if let image, let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
           let png = rep.representation(using: .png, properties: [:]) {
          try? png.write(to: URL(fileURLWithPath: path))
          self.log("[harness] shot \(path)")
        } else {
          self.log("[harness] shot failed \(String(describing: error))")
        }
        done()
      }
    }
  }

  /// Snapshot the export layout iframe (made visible by `__harnessShowLayout__`).
  func takeSnapshot(to path: String, done: @escaping () -> Void) {
    webView.callAsyncJavaScript("return await window.__harnessShowLayout__?.() ?? null;", arguments: [:], in: nil, in: .page) { result in
      guard case .success(let value) = result, let dims = value as? [String: Any],
            let w = (dims["width"] as? NSNumber)?.doubleValue, let h = (dims["height"] as? NSNumber)?.doubleValue else {
        self.log("[harness] no layout to snapshot"); done(); return
      }
      self.window.setContentSize(NSSize(width: w, height: min(h, 16000)))
      self.webView.frame = NSRect(x: 0, y: 0, width: w, height: min(h, 16000))
      DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
        let cfg = WKSnapshotConfiguration()
        cfg.rect = NSRect(x: 0, y: 0, width: w, height: min(h, 16000))
        cfg.snapshotWidth = NSNumber(value: w * 2)
        self.webView.takeSnapshot(with: cfg) { image, error in
          if let image, let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
             let png = rep.representation(using: .png, properties: [:]) {
            try? png.write(to: URL(fileURLWithPath: path))
            self.log("[harness] snapshot \(path)")
          } else {
            self.log("[harness] snapshot failed \(String(describing: error))")
          }
          done()
        }
      }
    }
  }
}

func jsonString(_ s: String) -> String {
  let data = try! JSONSerialization.data(withJSONObject: [s], options: [])
  let arr = String(data: data, encoding: .utf8)!
  return String(arr.dropFirst().dropLast())
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let bridge = Bridge(options: parseOptions())
bridge.start()
app.run()
