import Foundation

func checkSnapshot() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: directory) }

    let input = directory.appendingPathComponent("input.json")
    let cache = directory.appendingPathComponent(Dayleaf.filename)
    let fixture = """
    {"updatedAt":"2026-12-31T16:10:01.123Z","tasks":[
        {"id":"a","title":"归还图书","due":"2026-12-31","starred":true},
        {"id":"b","title":"晨跑","due":null,"starred":false}
    ],"total":7, "unrelated":"private"}
    """
    try Data(fixture.utf8).write(to: input)
    let snapshot = try Snapshot.load(input)
    let timestamp = snapshot.timestamp!
    let first = snapshot.tasks.first!
    let east = TimeZone(secondsFromGMT: 8 * 3600)!
    let west = TimeZone(secondsFromGMT: -8 * 3600)!
    precondition(snapshot.total == 7 && snapshot.tasks.count == 2)
    precondition(first.starred && first.title == "归还图书")
    precondition(first.deadline(at: timestamp, timeZone: east)?.overdue == true)
    precondition(first.deadline(at: timestamp, timeZone: west)?.text == "今天")
    precondition(snapshot.tasks[1].deadline(at: timestamp) == nil)
    let changed = try snapshot.publish(to: cache)
    let timestampOnly = Snapshot(updatedAt: "2027-01-01T01:00:00Z", tasks: snapshot.tasks, total: snapshot.total)
    let changedAgain = try timestampOnly.publish(to: cache)
    let copy = try Snapshot.load(cache)
    let output = try String(contentsOf: cache, encoding: .utf8)
    precondition(changed && !changedAgain && copy == snapshot)
    precondition(!output.contains("private"))

    let leap = PendingItem(id: "c", title: "读书", due: "2028-02-29", starred: false)
    let midnight = ISO8601DateFormatter().date(from: "2028-02-28T02:00:00Z")!
    precondition(leap.deadline(at: midnight, timeZone: east)?.text == "明天")
    let invalid = PendingItem(id: "d", title: "读书", due: "2027-02-29", starred: false)
    precondition(invalid.deadline(at: midnight, timeZone: east) == nil)

    let earlier = Snapshot(updatedAt: "2025-01-01T18:30:00Z", tasks: [], total: 0)
    let cleared = try earlier.publish(to: cache)
    let empty = try Snapshot.load(cache)
    precondition(cleared && empty.tasks.isEmpty && empty.total == 0)
    let many = (1 ... 11).map {
        PendingItem(id: "\($0)", title: String(repeating: "书", count: 500), due: nil, starred: false)
    }
    try JSONEncoder().encode(Snapshot(updatedAt: earlier.updatedAt, tasks: many, total: 18)).write(to: input)
    let short = try Snapshot.load(input)
    precondition(short.total == 18 && short.tasks.count == 8)
    precondition(short.tasks.first?.title.count == 180)

    try Data("{}".utf8).write(to: input)
    precondition((try? Snapshot.load(input)) == nil)
    print("Dayleaf widget snapshot checks passed")
}

try checkSnapshot()
