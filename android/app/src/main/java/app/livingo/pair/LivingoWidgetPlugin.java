package app.livingo.pair;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "LivingoWidget")
public class LivingoWidgetPlugin extends Plugin {
    @PluginMethod
    public void update(PluginCall call) {
        String streak = call.getString("streak", "0");
        String turn = call.getString("turn", "Open Livingo");
        JSObject data = call.getData();
        long millis = data == null ? 0L : (long) data.optDouble("deadline", 0d);
        getContext()
            .getSharedPreferences(LivingoWidgetProvider.PREFS, android.content.Context.MODE_PRIVATE)
            .edit()
            .putString("streak", streak)
            .putString("turn", turn)
            .putLong("deadline", millis)
            .apply();
        LivingoWidgetProvider.updateAll(getContext());
        WidgetRefreshWorker.ensure(getContext());
        call.resolve();
    }
}
