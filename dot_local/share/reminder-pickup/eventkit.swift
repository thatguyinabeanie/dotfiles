// reminder-pickup-eventkit: the only part of reminder-pickup that touches Apple Reminders.
//
// macOS ties the Reminders grant to this compiled binary's path and code hash, so every source change
// costs one new approval dialog. Keep this file small and stable; logic belongs in reminder-pickup.
// It can read incomplete reminders and add new ones. It has no code path that edits, completes or deletes.
//
// Usage:
//   reminder-pickup-eventkit status   print the authorization status; never asks for access
//   reminder-pickup-eventkit read     JSON of lists and incomplete reminders (asks for access once if undecided)
//   reminder-pickup-eventkit add      read {"list_id","title","notes","due"} on stdin, create it, print {"id"}
// Exit: 0 ok, 2 bad input, 3 no Reminders access, 4 save failed.
import EventKit
import Foundation

let notesPrefix = "Added by your assistant"
let store = EKEventStore()

func fail(_ code: Int32, _ msg: String) -> Never {
    FileHandle.standardError.write("reminder-pickup-eventkit: \(msg)\n".data(using: .utf8)!)
    exit(code)
}

// macOS asks for (and checks) Reminders access on behalf of the "responsible" process. Under launchd that is
// job-catchup's Homebrew bash, not this binary (tccd log, 12/07/2026). Re-spawning this binary with the
// responsibility disclaimed makes it its own responsible process, so the one grant belongs to this binary
// however it is started. responsibility_spawnattrs_setdisclaim is a private libSystem call.
@_silgen_name("responsibility_spawnattrs_setdisclaim")
func responsibility_spawnattrs_setdisclaim(_ attr: UnsafeMutablePointer<posix_spawnattr_t?>, _ disclaim: Int32) -> Int32

func runDisclaimed() -> Never {
    setenv("REMINDER_PICKUP_DISCLAIMED", "1", 1)
    var attr: posix_spawnattr_t? = nil
    posix_spawnattr_init(&attr)
    _ = responsibility_spawnattrs_setdisclaim(&attr, 1)
    guard let path = Bundle.main.executablePath else { fail(4, "cannot find own path") }
    var argv: [UnsafeMutablePointer<CChar>?] = CommandLine.arguments.map { strdup($0) } + [nil]
    var pid: pid_t = 0
    let rc = posix_spawn(&pid, path, nil, &attr, &argv, environ)
    guard rc == 0 else { fail(4, "could not re-spawn (error \(rc))") }
    var status: Int32 = 0
    while waitpid(pid, &status, 0) == -1 && errno == EINTR {}
    exit(status & 0x7f == 0 ? (status >> 8) & 0xff : 4)
}

if getenv("REMINDER_PICKUP_DISCLAIMED") == nil { runDisclaimed() }

func emit(_ obj: Any) {
    let data = try! JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys])
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write("\n".data(using: .utf8)!)
}

func statusName(_ s: EKAuthorizationStatus) -> String {
    switch s {
    case .notDetermined: return "notDetermined"
    case .restricted: return "restricted"
    case .denied: return "denied"
    case .fullAccess: return "fullAccess"
    case .writeOnly: return "writeOnly"
    @unknown default: return "unknown"
    }
}

func ensureAccess() {
    let status = EKEventStore.authorizationStatus(for: .reminder)
    if status == .fullAccess { return }
    guard status == .notDetermined else { fail(3, "no Reminders access (\(statusName(status)))") }
    let done = DispatchSemaphore(value: 0)
    var granted = false
    store.requestFullAccessToReminders { ok, _ in granted = ok; done.signal() }
    if done.wait(timeout: .now() + 60) == .timedOut { fail(3, "no answer to the Reminders access dialog within 60s") }
    if !granted { fail(3, "Reminders access was not granted") }
}

func dueString(_ c: DateComponents?) -> Any {
    guard let c = c, let y = c.year, let m = c.month, let d = c.day else { return NSNull() }
    if let h = c.hour {
        return String(format: "%04d-%02d-%02dT%02d:%02d", y, m, d, h, c.minute ?? 0)
    }
    return String(format: "%04d-%02d-%02d", y, m, d)
}

func read() {
    ensureAccess()
    let iso = ISO8601DateFormatter()
    let lists = store.calendars(for: .reminder).map {
        ["id": $0.calendarIdentifier, "title": $0.title, "writable": $0.allowsContentModifications] as [String: Any]
    }
    var items: [[String: Any]] = []
    let done = DispatchSemaphore(value: 0)
    let predicate = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: nil)
    store.fetchReminders(matching: predicate) { rs in
        for r in rs ?? [] {
            items.append([
                "id": r.calendarItemIdentifier,
                "list_id": r.calendar.calendarIdentifier,
                "title": r.title ?? "",
                "notes": r.notes ?? "",
                "due": dueString(r.dueDateComponents),
                "created": r.creationDate.map { iso.string(from: $0) } ?? NSNull(),
            ])
        }
        done.signal()
    }
    if done.wait(timeout: .now() + 60) == .timedOut { fail(4, "fetching reminders timed out") }
    emit([
        "default_list_id": store.defaultCalendarForNewReminders()?.calendarIdentifier ?? "",
        "lists": lists,
        "reminders": items,
    ])
}

func add() {
    let input = FileHandle.standardInput.readDataToEndOfFile()
    guard let obj = try? JSONSerialization.jsonObject(with: input) as? [String: Any],
          let listId = obj["list_id"] as? String,
          let title = obj["title"] as? String,
          let notes = obj["notes"] as? String
    else { fail(2, "add needs JSON with list_id, title and notes") }
    let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !cleanTitle.isEmpty, cleanTitle.count <= 200 else { fail(2, "title must be 1 to 200 characters") }
    guard notes.hasPrefix(notesPrefix) else { fail(2, "notes must start with \"\(notesPrefix)\"") }
    ensureAccess()
    guard let list = store.calendar(withIdentifier: listId), list.allowsContentModifications else {
        fail(2, "unknown or read-only list")
    }
    let r = EKReminder(eventStore: store)
    r.calendar = list
    r.title = cleanTitle
    r.notes = notes
    if let due = obj["due"] as? String {
        let parts = due.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { fail(2, "due must be YYYY-MM-DD") }
        r.dueDateComponents = DateComponents(calendar: .current, year: parts[0], month: parts[1], day: parts[2])
    }
    do { try store.save(r, commit: true) } catch { fail(4, "save failed: \(error.localizedDescription)") }
    emit(["id": r.calendarItemIdentifier])
}

switch CommandLine.arguments.dropFirst().first {
case "status": print(statusName(EKEventStore.authorizationStatus(for: .reminder)))
case "read": read()
case "add": add()
default: fail(2, "usage: reminder-pickup-eventkit status|read|add")
}
