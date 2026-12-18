// Draws the app icon: the sheet as a window on a wider map.
import AppKit
func hex(_ v: Int) -> NSColor { NSColor(srgbRed: CGFloat(v >> 16) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1) }
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1024, pixelsHigh: 1024, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
func path(_ p: [(CGFloat, CGFloat)], curve: Bool = false) -> NSBezierPath {
    let b = NSBezierPath(); b.move(to: NSPoint(x: p[0].0, y: p[0].1)); b.lineCapStyle = .round; b.lineJoinStyle = .round
    if curve { b.curve(to: NSPoint(x: p[3].0, y: p[3].1), controlPoint1: NSPoint(x: p[1].0, y: p[1].1), controlPoint2: NSPoint(x: p[2].0, y: p[2].1)) } else { p.dropFirst().forEach { b.line(to: NSPoint(x: $0.0, y: $0.1)) } }
    return b
}
/// The little map, in a ghosted or a full set of colours.
func map(_ land: Int, _ green: Int, _ water: Int, _ road: Int) {
    hex(land).setFill(); NSRect(x: 0, y: 0, width: 1024, height: 1024).fill()
    hex(green).setFill(); path([(90, 90), (470, 90), (430, 330), (250, 420), (90, 360)]).fill(); path([(600, 700), (800, 640), (940, 760), (940, 940), (640, 940)]).fill()
    for (p, w) in [([(60.0, 560.0), (960, 250)], 22.0), ([(330, 60), (420, 480), (690, 960)], 22), ([(700, 60), (640, 420), (960, 600)], 14)] { hex(road).setStroke(); let b = path(p.map { (CGFloat($0.0), CGFloat($0.1)) }); b.lineWidth = w; b.stroke() }
    hex(water).setStroke(); let r = path([(60, 800), (420, 760), (460, 420), (980, 420)], curve: true); r.lineWidth = 96; r.stroke()
}
let shape = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 186, yRadius: 186)
shape.addClip()
map(0xB9C9D3, 0xA6BFB1, 0x94B2C6, 0x9FB2BE)
let sheet = NSRect(x: 262, y: 300, width: 500, height: 424)
NSGraphicsContext.saveGraphicsState()
let s = NSShadow(); s.shadowColor = NSColor(white: 0, alpha: 0.35); s.shadowBlurRadius = 46; s.shadowOffset = NSSize(width: 0, height: -14); s.set()
NSColor.white.setFill(); sheet.fill()
NSGraphicsContext.restoreGraphicsState()
NSGraphicsContext.saveGraphicsState()
NSBezierPath(rect: sheet.insetBy(dx: 30, dy: 30)).addClip()
map(0xFBF8F0, 0x7FA468, 0x3F7FA6, 0x3B2B1C)
NSGraphicsContext.restoreGraphicsState()
hex(0x2B5876).setStroke(); let f = NSBezierPath(rect: sheet); f.lineWidth = 14; f.stroke()
for x in [sheet.minX, sheet.maxX] { for y in [sheet.minY, sheet.maxY] { let c = NSBezierPath(ovalIn: NSRect(x: x - 34, y: y - 34, width: 68, height: 68)); NSColor.white.setFill(); c.fill(); c.lineWidth = 16; c.stroke() } }
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
