package app.livingo.pair;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

public class LivingoWidgetProvider extends AppWidgetProvider {
    static final String PREFS = "livingo_widget";

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String formatRemaining(long ms) {
        long minutes = Math.max(0, Math.round(ms / 60000.0));
        long hours = minutes / 60;
        long rest = minutes % 60;
        if (hours <= 0) return rest + "m left";
        return hours + "h " + rest + "m left";
    }

    static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName widgets = new ComponentName(context, LivingoWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(widgets);
        for (int id : ids) updateOne(context, manager, id);
    }

    static void updateOne(Context context, AppWidgetManager manager, int id) {
        SharedPreferences stored = prefs(context);
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_livingo);
        views.setTextViewText(R.id.widget_count, stored.getString("streak", "0"));
        views.setTextViewText(R.id.widget_turn, stored.getString("turn", "Open Livingo"));
        long deadline = stored.getLong("deadline", 0L);
        if (deadline <= 0) {
            views.setTextViewText(R.id.widget_left, "");
        } else {
            long left = deadline - System.currentTimeMillis();
            views.setTextViewText(R.id.widget_left, left <= 0 ? "The day just closed" : formatRemaining(left));
        }
        Intent open = new Intent(context, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending = PendingIntent.getActivity(
            context,
            0,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_root, pending);
        manager.updateAppWidget(id, views);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) updateOne(context, manager, id);
        WidgetRefreshWorker.ensure(context);
    }
}
