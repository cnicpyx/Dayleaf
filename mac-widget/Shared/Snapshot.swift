import Foundation

struct PendingItem: Codable, Identifiable, Equatable {
    let id: String
    let title: String
    let due: String?
    let starred: Bool

    // A task is due on a calendar day, regardless of the device's time zone.
    func deadline(at now: Date, timeZone: TimeZone = .current) -> (text: String, overdue: Bool)? {
        guard let due, due.count == 10 else { return nil }
        let parts = due.split(separator: "-")
        guard parts.count == 3, let year = Int(parts[0]),
              let month = Int(parts[1]), let day = Int(parts[2]) else { return nil }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        let components = DateComponents(year: year, month: month, day: day)
        guard let date = calendar.date(from: components) else { return nil }
        let actual = calendar.dateComponents([.year, .month, .day], from: date)
        guard actual.year == year, actual.month == month, actual.day == day else { return nil }
        let offset = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: date).day
        switch offset {
        case 0: return ("今天", false)
        case 1: return ("明天", false)
        default: return ("\(month)/\(day)", date < now)
        }
    }
}

struct Snapshot: Codable, Equatable {
    let updatedAt: String
    let tasks: [PendingItem]
    let total: Int

    var timestamp: Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions.insert(.withFractionalSeconds)
        if let date = formatter.date(from: updatedAt) { return date }
        formatter.formatOptions.remove(.withFractionalSeconds)
        return formatter.date(from: updatedAt)
    }

    // Store only visible fields and a short preview in the widget's shared folder.
    static func load(_ url: URL) throws -> Snapshot {
        let attributes = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard attributes.isRegularFile == true, let bytes = attributes.fileSize, bytes <= 1_048_576 else {
            throw CocoaError(.fileReadCorruptFile)
        }
        let decoded = try JSONDecoder().decode(Snapshot.self, from: Data(contentsOf: url))
        guard decoded.total >= decoded.tasks.count, decoded.timestamp != nil else {
            throw CocoaError(.fileReadCorruptFile)
        }
        let visible = decoded.tasks.prefix(8).map { item in
            PendingItem(id: item.id, title: String(item.title.prefix(180)),
                        due: item.due, starred: item.starred)
        }
        return Snapshot(updatedAt: decoded.updatedAt, tasks: visible, total: decoded.total)
    }

    @discardableResult
    func publish(to target: URL) throws -> Bool {
        // Editing notes can update the source timestamp without changing any widget content.
        if let current = try? Snapshot.load(target), current.tasks == tasks, current.total == total {
            return false
        }
        let data = try JSONEncoder().encode(self)
        try data.write(to: target, options: .atomic)
        return true
    }
}

enum Dayleaf {
    static let widget = "DayleafPendingTasks"
    static let openURL = URL(string: "dayleaf-widget://open")
    static let filename = "widget.json"

    #if os(macOS)
    static var snapshotURL: URL? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "DayleafGroup") as? String,
              !group.hasPrefix(".") else { return nil }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?
            .appendingPathComponent(filename)
    }
    #endif
}
