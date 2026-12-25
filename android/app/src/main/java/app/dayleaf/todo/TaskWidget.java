package app.dayleaf.todo;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import org.json.JSONArray;
import org.json.JSONObject;

public final class TaskWidget extends AppWidgetProvider {
    private static final int[] ROWS = { R.id.row1, R.id.row2, R.id.row3, R.id.row4, R.id.row5 };

    static void refresh(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, TaskWidget.class));
        if (ids.length > 0) update(context, manager, ids);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        update(context, manager, ids);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        update(context, manager, new int[] {id});
    }

    private static void update(Context context, AppWidgetManager manager, int[] ids) {
        JSONObject snapshot;
        try {
            snapshot = new Store(context).widget();
        } catch (Exception e) {
            snapshot = new JSONObject();
        }
        JSONArray tasks = snapshot.optJSONArray("tasks");
        LocalDate today = LocalDate.now();
        PendingIntent open = PendingIntent.getActivity(context, 0,
                new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        for (int id : ids) {
            int height = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 120);
            int capacity = Math.max(1, Math.min(ROWS.length, (height - 44) / 23));
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget);
            views.setOnClickPendingIntent(android.R.id.background, open);
            views.setTextViewText(R.id.count, context.getString(R.string.widget_count, snapshot.optInt("total")));
            // A launcher may reapply updates onto an existing hierarchy.
            for (int i = 0; i < ROWS.length; i++) {
                JSONObject task = tasks == null || i >= capacity ? null : tasks.optJSONObject(i);
                if (task == null) {
                    views.setViewVisibility(ROWS[i], i == 0 ? View.VISIBLE : View.GONE);
                    views.setTextViewText(ROWS[i], i == 0 ? context.getString(R.string.widget_empty) : "");
                    views.setTextColor(ROWS[i], context.getColor(R.color.ink));
                    continue;
                }
                LocalDate date = parseDue(task.optString("due"));
                boolean late = date != null && date.isBefore(today);
                String mark = task.optBoolean("starred") ? "★  " : "○  ";
                String title = mark + dateLabel(context, today, date) + task.optString("title");
                views.setViewVisibility(ROWS[i], View.VISIBLE);
                views.setTextViewText(ROWS[i], title);
                views.setTextColor(ROWS[i], context.getColor(late ? R.color.late : R.color.ink));
            }
            manager.updateAppWidget(id, views);
        }
    }

    private static LocalDate parseDue(String value) {
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private static String dateLabel(Context context, LocalDate today, LocalDate date) {
        if (date == null) return "";
        if (date.equals(today)) return context.getString(R.string.widget_soon) + "  ";
        if (date.equals(today.plusDays(1))) return context.getString(R.string.widget_tomorrow) + "  ";
        String prefix = date.isBefore(today) ? context.getString(R.string.widget_late) + " " : "";
        return prefix + date.getMonthValue() + "/" + date.getDayOfMonth() + "  ";
    }
}
