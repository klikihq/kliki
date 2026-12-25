// Mouse presses, names of what was pressed, and windows on macOS. See README.md.
import AppKit
import ApplicationServices

let output = DispatchQueue(label: "output")
func say(_ message: [String: Any]) {
  output.async {
    guard let data = try? JSONSerialization.data(withJSONObject: message) else { return }
    FileHandle.standardOutput.write(data + Data([10]))
  }
}
func now() -> Double { (Date().timeIntervalSince1970 * 1000).rounded() }

// MARK: What stands where the mouse was pressed

let system = AXUIElementCreateSystemWide()
let reading = DispatchQueue(label: "reading")

func value(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var result: AnyObject?
  return AXUIElementCopyAttributeValue(element, name as CFString, &result) == .success ? result : nil
}
func text(_ element: AXUIElement, _ name: String) -> String {
  ((value(element, name) as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
}
func related(_ element: AXUIElement, _ name: String) -> AXUIElement? {
  guard let found = value(element, name), CFGetTypeID(found) == AXUIElementGetTypeID() else {
    return nil
  }
  return (found as! AXUIElement)
}

let roles: [String: String] = [
  "AXButton": "button", "AXMenuButton": "button", "AXDisclosureTriangle": "button",
  "AXColorWell": "button", "AXDockItem": "button", "AXMenuItem": "menuitem",
  "AXMenuBarItem": "menuitem", "AXLink": "link", "AXCheckBox": "checkbox",
  "AXRadioButton": "radio", "AXPopUpButton": "combobox", "AXComboBox": "combobox",
  "AXTextField": "textbox", "AXTextArea": "textbox", "AXSearchField": "searchbox",
  "AXSlider": "slider", "AXIncrementor": "spinbutton", "AXSwitch": "switch", "AXTab": "tab",
  "AXRow": "option", "AXCell": "option", "AXImage": "img", "AXStaticText": "",
]

/// The name people see. Never what is written in a field.
func name(_ element: AXUIElement, field: Bool) -> String {
  if let label = related(element, kAXTitleUIElementAttribute) {
    let found = text(label, kAXValueAttribute)
    if !found.isEmpty { return found }
  }
  for attribute in [kAXTitleAttribute, kAXDescriptionAttribute, "AXPlaceholderValue"] {
    let found = text(element, attribute)
    if !found.isEmpty { return found }
  }
  if !field && text(element, kAXRoleAttribute) == "AXStaticText" {
    return text(element, kAXValueAttribute)
  }
  return ""
}

func describe(_ n: Int, _ point: CGPoint) {
  var found: AXUIElement?
  guard
    AXUIElementCopyElementAtPosition(system, Float(point.x), Float(point.y), &found) == .success,
    var element = found
  else { return }
  let first = element
  // The text or picture inside a button is found first; the button is what counts.
  for _ in 0..<4 {
    let role = roles[text(element, kAXRoleAttribute)] ?? ""
    if !role.isEmpty && role != "img" { break }
    guard let parent = related(element, kAXParentAttribute) else { break }
    element = parent
  }
  if (roles[text(element, kAXRoleAttribute)] ?? "").isEmpty { element = first }
  let role = text(element, kAXRoleAttribute)
  let kind = text(element, kAXSubroleAttribute)
  let secret = kind == "AXSecureTextField"
  var known = roles[role] ?? ""
  if kind == "AXTabButton" { known = "tab" }
  if kind == "AXSwitch" { known = "switch" }
  let field = ["textbox", "searchbox", "combobox"].contains(known)
  var label = name(element, field: field)
  if label.isEmpty && !field { label = name(first, field: false) }
  var origin = CGPoint.zero
  var size = CGSize.zero
  if let v = value(element, kAXPositionAttribute), CFGetTypeID(v) == AXValueGetTypeID() {
    AXValueGetValue(v as! AXValue, .cgPoint, &origin)
  }
  if let v = value(element, kAXSizeAttribute), CFGetTypeID(v) == AXValueGetTypeID() {
    AXValueGetValue(v as! AXValue, .cgSize, &size)
  }
  say([
    "t": "element", "n": n, "name": String(label.prefix(300)), "role": known, "secret": secret,
    "x": Double(origin.x), "y": Double(origin.y), "w": Double(size.width), "h": Double(size.height),
  ])
}

/// Programs made with web technology only tell the names of their buttons when asked to.
var asked = Set<pid_t>()
func askForNames(_ pid: pid_t) {
  guard AXIsProcessTrusted(), asked.insert(pid).inserted else { return }
  reading.async { tellNames(pid, true) }
}
func tellNames(_ pid: pid_t, _ on: Bool) {
  let program = AXUIElementCreateApplication(pid)
  AXUIElementSetMessagingTimeout(program, 0.4)
  AXUIElementSetAttributeValue(program, "AXManualAccessibility" as CFString, on as CFBoolean)
}

// MARK: Windows

var last = ""
func windows() {
  let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
  guard let all = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] else {
    return
  }
  var list: [[String: Any]] = []
  for window in all {
    guard let bounds = window[kCGWindowBounds as String] as? [String: Double],
      let x = bounds["X"], let y = bounds["Y"], let w = bounds["Width"], let h = bounds["Height"],
      w > 4, h > 4
    else { continue }
    let alpha = window[kCGWindowAlpha as String] as? Double ?? 1
    let layer = window[kCGWindowLayer as String] as? Int ?? 0
    if alpha == 0 { continue }
    if layer == 0, let pid = window[kCGWindowOwnerPID as String] as? Int { askForNames(pid_t(pid)) }
    list.append([
      "id": window[kCGWindowNumber as String] as? Int ?? 0,
      "pid": window[kCGWindowOwnerPID as String] as? Int ?? 0,
      "app": window[kCGWindowOwnerName as String] as? String ?? "",
      "title": window[kCGWindowName as String] as? String ?? "",
      "x": x, "y": y, "w": w, "h": h, "solid": layer == 0 && alpha == 1,
      // The menu bar, the Dock and what the system lays over everything. Menus are at 101.
      "shell": layer >= 20 && layer != 101,
    ])
  }
  guard
    let data = try? JSONSerialization.data(withJSONObject: list, options: .sortedKeys),
    let found = String(data: data, encoding: .utf8), found != last
  else { return }
  last = found
  say(["t": "windows", "at": now(), "list": list])
}

// MARK: Start

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
AXUIElementSetMessagingTimeout(system, 0.4)
var presses = 0
let monitor = NSEvent.addGlobalMonitorForEvents(matching: [
  .leftMouseDown, .rightMouseDown, .otherMouseDown,
]) { event in
  // When it happened. The windows may have been listed since.
  let ago = ProcessInfo.processInfo.systemUptime - event.timestamp
  let at = (now() - min(max(ago, 0), 2) * 1000).rounded()
  presses += 1
  let n = presses
  let point = event.cgEvent?.location ?? CGEvent(source: nil)?.location ?? .zero
  // Control and click is how many people right-click.
  let right =
    event.type == .rightMouseDown
    || (event.type == .leftMouseDown && event.modifierFlags.contains(.control))
  let button = right ? "right" : event.type == .leftMouseDown ? "left" : "middle"
  say([
    "t": "press", "n": n, "x": Double(point.x), "y": Double(point.y), "button": button, "at": at,
  ])
  if AXIsProcessTrusted() { reading.async { describe(n, point) } }
}
say(["t": monitor == nil ? "failed" : "ready", "names": AXIsProcessTrusted()])
let timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { _ in windows() }
windows()
// The recorder closes this when it ends.
DispatchQueue.global().async {
  while !FileHandle.standardInput.availableData.isEmpty {}
  DispatchQueue.main.async {
    for pid in asked { tellNames(pid, false) }
    exit(0)
  }
}
app.run()
