// Render PDF pages to PNG and dump extracted text: swift harness/render.swift in.pdf outPrefix [scale]
import AppKit
import PDFKit
let args = CommandLine.arguments
guard args.count >= 3, let doc = PDFDocument(url: URL(fileURLWithPath: args[1])) else { print("usage"); exit(1) }
let scale = args.count > 3 ? Double(args[3])! : 2.0
for i in 0..<doc.pageCount {
  guard let page = doc.page(at: i) else { continue }
  let box = page.bounds(for: .mediaBox)
  let w = Int(box.width * scale), h = Int(box.height * scale)
  let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.saveGraphicsState()
  let ctx = NSGraphicsContext(bitmapImageRep: rep)!
  NSGraphicsContext.current = ctx
  ctx.cgContext.setFillColor(NSColor.white.cgColor)
  ctx.cgContext.fill(CGRect(x: 0, y: 0, width: w, height: h))
  ctx.cgContext.scaleBy(x: scale, y: scale)
  page.draw(with: .mediaBox, to: ctx.cgContext)
  NSGraphicsContext.restoreGraphicsState()
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: "\(args[2])-\(i + 1).png"))
}
print("pages: \(doc.pageCount)")
print("outline: \(doc.outlineRoot?.numberOfChildren ?? 0)")
func dump(_ o: PDFOutline, _ depth: Int) {
  for i in 0..<o.numberOfChildren {
    let c = o.child(at: i)!
    let page = c.destination?.page.map { doc.index(for: $0) + 1 } ?? -1
    print(String(repeating: "  ", count: depth) + "- \(c.label ?? "") -> p\(page) y=\(Int(c.destination?.point.y ?? -1))")
    dump(c, depth + 1)
  }
}
if let root = doc.outlineRoot { dump(root, 0) }
print("---TEXT---")
print(doc.string ?? "")
