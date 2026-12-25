import SwiftUI
import WidgetKit

private struct Agenda: TimelineEntry {
    let date: Date
    let snapshot: Snapshot?
}

private struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Agenda {
        let now = Date()
        let tasks = [
            PendingItem(id: "1", title: "整理会议笔记", due: nil, starred: true),
            PendingItem(id: "2", title: "给窗边的花浇水", due: nil, starred: false),
            PendingItem(id: "3", title: "归还图书", due: nil, starred: false)
        ]
        return Agenda(date: now, snapshot: Snapshot(
            updatedAt: ISO8601DateFormatter().string(from: now), tasks: tasks, total: tasks.count
        ))
    }

    func getSnapshot(in context: Context, completion: @escaping (Agenda) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : current())
    }

    private func current() -> Agenda {
        let snapshot = Dayleaf.snapshotURL.flatMap { try? Snapshot.load($0) }
        return Agenda(date: Date(), snapshot: snapshot)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Agenda>) -> Void) {
        let entry = current()
        let nextCheck = entry.date.addingTimeInterval(3600)
        let midnight = Calendar.current.dateInterval(of: .day, for: entry.date)?.end ?? nextCheck
        completion(Timeline(entries: [entry], policy: .after(min(midnight, nextCheck))))
    }
}

private struct AgendaView: View {
    let entry: Agenda
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme

    private var green: Color {
        scheme == .dark ? Color(red: 0.64, green: 0.85, blue: 0.71)
                        : Color(red: 0.12, green: 0.34, blue: 0.26)
    }
    private var paper: Color {
        scheme == .dark ? Color(red: 0.10, green: 0.16, blue: 0.14)
                        : Color(red: 0.98, green: 0.97, blue: 0.94)
    }

    private func row(_ task: PendingItem) -> some View {
        HStack(spacing: 6) {
            Image(systemName: task.starred ? "star.fill" : "circle")
                .font(.system(size: 10, weight: .medium))
                .frame(width: 12)
                .foregroundStyle(green)
                .accessibilityLabel(task.starred ? "星标" : "待办")
            Text(verbatim: task.title)
                .font(.system(size: family == .systemSmall ? 12 : 14))
                .frame(maxWidth: .infinity, alignment: .leading)
                .lineLimit(1)
            if let due = task.deadline(at: entry.date) {
                Text(verbatim: due.text)
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(due.overdue ? Color.red : green)
                    .fixedSize()
                    .accessibilityLabel((due.overdue ? "已逾期 " : "目标日期 ") + due.text)
            }
        }
        .accessibilityElement(children: .combine)
        .privacySensitive()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: family == .systemLarge ? 12 : 7) {
            HStack {
                Text("页间").font(.headline)
                Spacer()
                if let snapshot = entry.snapshot {
                    Text("\(snapshot.total) 项待办")
                        .font(.caption.weight(.medium))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
            }
            .foregroundStyle(green)
            Divider()
            if let snapshot = entry.snapshot {
                if snapshot.total == 0 {
                    Text("已全部完成").font(.callout).foregroundStyle(.secondary)
                } else {
                    ForEach(snapshot.tasks.prefix(family == .systemLarge ? 8 : 3)) { task in
                        row(task)
                    }
                }
                Spacer(minLength: 0)
                if let date = snapshot.timestamp, family != .systemSmall {
                    HStack(spacing: 4) {
                        Text("待办更新于")
                        Text(date, style: .relative)
                        Text("前")
                    }
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                }
            } else {
                Text("打开菜单栏的页间小组件助手，检查数据目录。")
                    .font(.caption).foregroundStyle(.secondary)
                Spacer(minLength: 0)
            }
        }
        .containerBackground(for: .widget) { paper }
        .widgetURL(Dayleaf.openURL)
    }
}

@main
struct PendingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Dayleaf.widget, provider: Provider()) { entry in
            AgendaView(entry: entry)
        }
        .configurationDisplayName("页间 · 待办")
        .description("查看待办、星标和目标日期。点击打开页间。")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}
