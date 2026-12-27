import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { Desktop } from "./desktop";

/**
 * Reads and presses the window through the Accessibility API, the interface of VoiceOver, with a small Swift program. It needs
 * the command line tools of Xcode, a desktop session and two rights: Accessibility and Screen Recording. macOS asks for the
 * rights of the program that is responsible for the test: the terminal, or the agent of a GitHub runner, which has both.
 *
 * WebKit builds the tree of a page when somebody first asks for it, so no attribute has to be switched on. The first answer
 * can still be a window without a page, and then the program asks again.
 */
const source = String.raw`
import ApplicationServices
import Foundation

struct Problem: Error { let text: String }

func fail(_ text: String) -> Never {
  FileHandle.standardError.write(Data((text + "\n").utf8))
  exit(1)
}
func clean(_ text: String) -> String {
  return text.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
}
func explain(_ error: AXError) -> String {
  switch error {
  case .apiDisabled: return "error -25211: the app or the system refuses accessibility"
  case .cannotComplete: return "error -25204: the app did not answer in time"
  case .invalidUIElement: return "error -25202: the element is gone"
  case .actionUnsupported: return "error -25206: it has no such action"
  default: return "error \(error.rawValue)"
  }
}
func elements(_ value: AnyObject?) -> [AXUIElement] {
  guard let list = value as? [AnyObject] else { return [] }
  return list.filter { CFGetTypeID($0) == AXUIElementGetTypeID() }.map { $0 as! AXUIElement }
}

/// All that is needed of one element. Together, because every question goes to another process and back.
struct Element {
  static let attributes = [
    kAXRoleAttribute, kAXTitleAttribute, kAXDescriptionAttribute, kAXValueAttribute, kAXEnabledAttribute,
    kAXChildrenAttribute,
  ]
  let role: String
  let name: String
  let value: String
  let isEnabled: Bool
  let children: [AXUIElement]

  /// Nothing when the element has disappeared meanwhile.
  init?(_ element: AXUIElement) throws {
    var answer: CFArray?
    let error = AXUIElementCopyMultipleAttributeValues(
      element, Element.attributes as CFArray, AXCopyMultipleAttributeOptions(rawValue: 0), &answer)
    if error == .cannotComplete { throw Problem(text: "An element cannot be read, " + explain(error)) }
    // In the place of an attribute that is not there stands an error, which is not a string.
    guard error == .success, let values = answer as? [AnyObject], values.count == Element.attributes.count
    else { return nil }
    role = values[0] as? String ?? ""
    let title = clean(values[1] as? String ?? "")
    name = title.isEmpty ? clean(values[2] as? String ?? "") : title
    // With its spaces: it can be a part of a sentence.
    value = values[3] as? String ?? ""
    isEnabled = values[4] as? Bool ?? true
    children = elements(values[5])
  }
}

struct Found {
  let element: AXUIElement
  let role: String
  var name: String
  let isEnabled: Bool
  /// The text inside of a button repeats the name of the button.
  let isRepeated: Bool
}

final class Tree {
  static let buttons = [
    "AXButton", "AXRadioButton", "AXCheckBox", "AXLink", "AXMenuButton", "AXPopUpButton", "AXDisclosureTriangle",
  ]
  var found: [Found] = []
  var hasWindow = false
  /// A page with something on it.
  var hasPage = false
  private var count = 0
  private let end = Date().addingTimeInterval(15)

  init(pid: pid_t) throws {
    var windows: CFTypeRef?
    let app = AXUIElementCreateApplication(pid)
    let error = AXUIElementCopyAttributeValue(app, kAXWindowsAttribute as CFString, &windows)
    if error == .noValue { return }
    guard error == .success else { throw Problem(text: "The windows cannot be read, " + explain(error)) }
    let all = elements(windows)
    hasWindow = !all.isEmpty
    try visit(all, above: "", inPage: false, joinsText: false, depth: 0)
  }

  /// "above" is the name of the nearest element around these that has one.
  private func visit(_ children: [AXUIElement], above: String, inPage: Bool, joinsText: Bool, depth: Int) throws {
    // A sentence with a variable in it is several texts next to each other.
    var sentence = ""
    var first: AXUIElement?
    func endSentence() {
      if let first = first { add(first, "AXStaticText", sentence, true, above, inPage) }
      sentence = ""
      first = nil
    }
    for child in children {
      count += 1
      if count > 5000 || depth > 100 || Date() > end {
        throw Problem(text: "The window is too large to read: \(count) elements, depth \(depth)\n" + description)
      }
      guard let element = try Element(child) else { continue }
      if element.role == "AXStaticText" {
        if !joinsText { endSentence() }
        sentence += element.value.isEmpty ? element.name : element.value
        first = first ?? child
        continue
      }
      endSentence()
      let index = found.count
      let isButton = Tree.buttons.contains(element.role)
      if isButton || !element.name.isEmpty {
        add(child, element.role, element.name, element.isEnabled, above, inPage, evenEmpty: isButton)
      }
      let name = element.name.isEmpty ? above : element.name
      add(child, element.role, element.value, element.isEnabled, name, inPage)
      let isPage = element.role == "AXWebArea"
      try visit(
        element.children, above: name, inPage: inPage || isPage, joinsText: inPage && !isPage, depth: depth + 1)
      if isButton && element.name.isEmpty {
        found[index].name = clean(found[(index + 1)...].map { $0.name }.joined(separator: " "))
      }
    }
    endSentence()
  }

  private func add(
    _ element: AXUIElement, _ role: String, _ text: String, _ isEnabled: Bool, _ above: String, _ inPage: Bool,
    evenEmpty: Bool = false
  ) {
    let name = clean(text)
    if name.isEmpty && !evenEmpty { return }
    if inPage && !name.isEmpty { hasPage = true }
    found.append(
      Found(element: element, role: role, name: name, isEnabled: isEnabled, isRepeated: name.isEmpty || name == above))
  }

  var texts: String { return found.filter { !$0.isRepeated }.map { $0.name }.joined(separator: "\n") }
  var description: String {
    if !hasWindow { return "The app has no open window." }
    return found.map { "\($0.role) \"\($0.name)\"\($0.isEnabled ? "" : " (disabled)")" }.joined(separator: "\n")
  }
}

/// Asks again while the page is not there yet.
func readWindows(_ pid: pid_t) -> Tree {
  let start = Date()
  while true {
    let isLast = Date().timeIntervalSince(start) > 5
    do {
      let tree = try Tree(pid: pid)
      if tree.hasPage || !tree.hasWindow || isLast { return tree }
    } catch let problem as Problem {
      if isLast { fail(problem.text) }
    } catch {
      fail("\(error)")
    }
    usleep(200_000)
  }
}

let arguments = CommandLine.arguments
guard arguments.count >= 3, let pid = pid_t(arguments[2]), pid > 0, kill(pid, 0) == 0 else {
  fail("There is no process of the app: \(arguments.dropFirst())")
}
guard AXIsProcessTrusted() else {
  fail(
    "macOS does not let this program use accessibility. Allow it for the program that runs the test in System Settings, "
      + "Privacy & Security, Accessibility. A GitHub runner needs /opt/hca/hosted-compute-agent in its TCC.db.")
}
// On the element of the system it counts for all elements.
AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 5)
let tree = readWindows(pid)
if arguments[1] == "texts" {
  print(tree.texts)
} else if arguments[1] == "press", arguments.count == 4 {
  let wanted = clean(arguments[3])
  let named = tree.found.filter { Tree.buttons.contains($0.role) && $0.name == wanted }
  guard let button = named.first(where: { $0.isEnabled }) else {
    fail((named.isEmpty ? "There is no button" : "Disabled is the button") + " \"\(wanted)\". The window has:\n" + tree.description)
  }
  let error = AXUIElementPerformAction(button.element, kAXPressAction as CFString)
  // A button that ends the app can take the answer with it.
  if error != .success && kill(pid, 0) == 0 {
    fail("The button \"\(wanted)\" cannot be pressed, \(explain(error)). The window has:\n" + tree.description)
  }
} else {
  fail("Unknown arguments: \(arguments.dropFirst())")
}
`;

async function run(program: string, args: string[], timeout: number): Promise<string> {
  try {
    const options = { timeout, killSignal: "SIGKILL", maxBuffer: 16 * 1024 * 1024 } as const;
    return (await promisify(execFile)(program, args, options)).stdout;
  } catch (error) {
    const { killed, stderr = "" } = error as { killed?: boolean; stderr?: string };
    const reason = killed ? `had no result after ${timeout / 1000} s` : "failed";
    // The message of the error itself has the command, and the exit code or why it did not start.
    throw new Error(`${program} ${reason}: ${stderr.trim() || String(error)}`, { cause: error });
  }
}

const folder = mkdtempSync(join(tmpdir(), "window-"));
process.once("exit", () => rmSync(folder, { recursive: true, force: true }));
const program = join(folder, "accessibility");
writeFileSync(`${program}.swift`, source);
// Here and not at the first question: a new runner can need a minute for it, which would count as time of a test.
await run("xcrun", ["swiftc", "-swift-version", "5", "-o", program, `${program}.swift`], 300_000);

export const macos: Desktop = {
  texts: async (pid) => (await run(program, ["texts", String(pid)], 45_000)).trim(),
  async press(pid, name) {
    await run(program, ["press", String(pid), name], 45_000);
  },
  async screenshot(file) {
    const target = resolve(file);
    await run("/usr/sbin/screencapture", ["-x", "-t", "png", target], 30_000);
    // Without the right to record the screen it can end without a file and without an error.
    if (!statSync(target, { throwIfNoEntry: false })?.size)
      throw new Error(
        `screencapture wrote nothing to ${target}. It needs the right Screen Recording.`,
      );
  },
};
