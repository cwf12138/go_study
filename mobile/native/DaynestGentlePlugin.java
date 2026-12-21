package app.daynest.personal;

import android.Manifest;
import android.app.ActivityManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name = "DaynestGentle", permissions = {
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public class DaynestGentlePlugin extends Plugin {
    private boolean openPending;

    @Override public void load() { readOpen(getActivity().getIntent()); }

    @Override protected void handleOnResume() { GentleReminderReceiver.recover(getContext()); }

    @Override protected void handleOnNewIntent(Intent intent) {
        if (readOpen(intent)) notifyListeners("opened", new JSObject(), true);
    }

    private synchronized boolean readOpen(Intent intent) {
        if (intent == null || !GentleReminderReceiver.OPEN.equals(intent.getAction())) return false;
        intent.setAction(null);
        openPending = true;
        return true;
    }

    @PluginMethod public synchronized void takeOpen(PluginCall call) {
        call.resolve(new JSObject().put("open", openPending));
        openPending = false;
    }

    @PluginMethod public void status(PluginCall call) {
        SharedPreferences data = GentleReminderReceiver.store(getContext());
        long due = GentleReminderReceiver.nearest(data);
        if (due > 0 && due <= System.currentTimeMillis() && data.getBoolean("enabled", false)) {
            try { GentleReminderReceiver.recover(getContext()); }
            catch (RuntimeException ex) { call.reject("提醒调度失败，请重试"); return; }
        }
        call.resolve(new JSObject()
            .put("timerRunning", GentleTimerService.running())
            .put("lastWakeup", data.getLong("last_wakeup", 0))
            .put("failedAt", data.getLong("move_failed_at", 0))
            .put("permitted", GentleReminderReceiver.permitted(getContext()))
            .put("exact", GentleReminderReceiver.exactAllowed(getContext()))
            .put("scheduled", data.getBoolean("enabled", false) && GentleReminderReceiver.nearest(data) > 0 && GentleReminderReceiver.permitted(getContext()))
            .put("missedAt", data.getLong("move_missed_at", 0))
            .put("testDue", data.getLong("test_due", 0))
            .put("testPosted", data.getLong("test_posted", 0))
            .put("testExact", data.getBoolean("test_exact", false))
            .put("backgroundRestricted", Build.VERSION.SDK_INT >= 28
                && getContext().getSystemService(ActivityManager.class).isBackgroundRestricted())
            .put("lastPosted", Math.max(data.getLong("water_last_posted", 0), data.getLong("move_last_posted", 0)))
            .put("waterDue", data.getLong("water_due", 0))
            .put("moveDue", data.getLong("move_due", 0)));
    }

    @PluginMethod public void configure(PluginCall call) {
        String periods = call.getString("periods", "");
        int water = call.getInt("water", 0), move = call.getInt("move", 0);
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled"));
        if (!validInterval(water) || !validInterval(move) || (enabled && water == 0 && move == 0)) {
            call.reject("轻提醒时段或间隔无效。");
            return;
        }
        try {
            GentleReminderReceiver.configure(getContext(), enabled, Boolean.TRUE.equals(call.getBoolean("weekdays")), periods, water, move);
            status(call);
        } catch (RuntimeException error) { call.reject("无法安排手机轻提醒。"); }
    }

    private static boolean validInterval(int value) {
        return value == 0 || value >= 5 && value <= 480;
    }

    @PluginMethod public void adjust(PluginCall call) {
        String kind = call.getString("kind", "");
        int delay = call.getInt("delay", 0);
        if ((!kind.equals("water") && !kind.equals("move")) || !validInterval(delay)) {
            call.reject("轻提醒操作无效。");
            return;
        }
        try { GentleReminderReceiver.adjust(getContext(), kind, delay); status(call); }
        catch (RuntimeException error) { call.reject("暂时无法调整手机轻提醒。"); }
    }

    @PluginMethod public void stop(PluginCall call) {
        try { GentleReminderReceiver.stop(getContext()); status(call); }
        catch (RuntimeException error) { call.reject("暂时无法关闭手机轻提醒。"); }
    }

    @PluginMethod public void requestNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED)
            requestPermissionForAlias("notifications", call, "notificationResult");
        else status(call);
    }

    @PermissionCallback private void notificationResult(PluginCall call) { status(call); }

    @PluginMethod public void notificationSettings(PluginCall call) {
        Intent intent = Build.VERSION.SDK_INT >= 26
            ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName())
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + getContext().getPackageName()));
        openSettings(call, intent);
    }

    @PluginMethod public void appSettings(PluginCall call) {
        openSettings(call, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            android.net.Uri.parse("package:" + getContext().getPackageName())));
    }

    @PluginMethod public void exactSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < 31) { status(call); return; }
        openSettings(call, new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
            android.net.Uri.parse("package:" + getContext().getPackageName())));
    }

    private void openSettings(PluginCall call, Intent intent) {
        try { getActivity().startActivity(intent); call.resolve(); }
        catch (RuntimeException error) { call.reject("请在系统设置中打开对应权限。"); }
    }

    @PluginMethod public void test(PluginCall call) {
        try {
            if (GentleReminderReceiver.test(getContext())) status(call);
            else call.reject("请先允许 Daynest 发送系统通知。");
        } catch (RuntimeException error) { call.reject("暂时无法安排锁屏测试。"); }
    }
}
