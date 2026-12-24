// Presses the mouse: click x y [left|right] [count]
import CoreGraphics
import Foundation

let a = CommandLine.arguments
let point = CGPoint(x: Double(a[1])!, y: Double(a[2])!)
let right = a.count > 3 && a[3] == "right"
let count = a.count > 4 ? Int(a[4])! : 1
func post(_ type: CGEventType, _ n: Int) {
  let e = CGEvent(
    mouseEventSource: nil, mouseType: type, mouseCursorPosition: point,
    mouseButton: right ? .right : .left)!
  e.setIntegerValueField(.mouseEventClickState, value: Int64(n))
  e.post(tap: .cghidEventTap)
  usleep(40000)
}
post(.mouseMoved, 0)
usleep(200000)
for n in 1...count {
  post(right ? .rightMouseDown : .leftMouseDown, n)
  post(right ? .rightMouseUp : .leftMouseUp, n)
}
