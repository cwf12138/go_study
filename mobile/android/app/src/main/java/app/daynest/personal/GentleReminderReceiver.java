package app.daynest.personal;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

public class GentleReminderReceiver extends BroadcastReceiver {
    static final String CHANNEL = "daynest_gentle";
    static final String OPEN = "app.daynest.personal.OPEN_GENTLE";
    private static final String ALARM = "app.daynest.personal.GENTLE_ALARM";
    private static final String BACKUP_ALARM = "app.daynest.personal.GENTLE_BACKUP_ALARM";
    private static final String TEST_ALARM = "app.daynest.personal.GENTLE_TEST_ALARM";
    private static final int ALARM_CODE = 4470;
    private static final int BACKUP_CODE = 4475;
    private static final long BACKUP_DELAY = 15 * 60000L;
    private static final int TEST_CODE = 4474;
    static final int TEST_DELAY_SECONDS = 15;
    private static final String[] KINDS = {"water", "move"};

    static SharedPreferences store(Context context) {
        return context.getSharedPreferences("daynest.gentle.android", Context.MODE_PRIVATE);
    }

    static boolean permitted(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static boolean exactAllowed(Context context) {
        return Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    private static String periods(SharedPreferences prefs) {
        int start = prefs.getInt("start", -1), end = prefs.getInt("end", -1);
        String legacy = start >= 0 && end >= 0 ? start + "-" + end : "";
        return prefs.getString("periods", legacy);
    }

    private static GentleReminderSchedule currentSchedule(SharedPreferences prefs) {
        return new GentleReminderSchedule(periods(prefs), prefs.getBoolean("weekdays", false));
    }

    static synchronized void configure(Context context, boolean enabled, boolean weekdays, String periods, int water, int move) {
        SharedPreferences prefs = store(context);
        GentleReminderSchedule hours = new GentleReminderSchedule(periods, weekdays);
        boolean reset = !prefs.getBoolean("enabled", false) || (!enabled)
            || !periods.equals(periods(prefs))
            || weekdays != prefs.getBoolean("weekdays", false) || prefs.getBoolean("smart", false);
        long now = System.currentTimeMillis();
        SharedPreferences.Editor editor = prefs.edit().putBoolean("enabled", enabled).putBoolean("weekdays", weekdays).remove("smart")
            .putString("periods", periods).remove("start").remove("end").putInt("water", water).putInt("move", move);
        for (int i = 0; i < KINDS.length; i++) {
            String kind = KINDS[i];
            int interval = i == 0 ? water : move;
            long previous = prefs.getLong(kind + "_due", 0L);
            long next = !enabled || interval == 0 ? 0
                : reset || interval != prefs.getInt(kind, 0) || previous == 0
                    ? hours.nextFrom(now, interval) : previous;
            editor.putLong(kind + "_due", next);
            if (!enabled || interval == 0) clearNotification(context, kind);
        }
        editor.apply();
        schedule(context);
    }

    static synchronized void adjust(Context context, String kind, int delayMinutes) {
        SharedPreferences prefs = store(context);
        int interval = prefs.getInt(kind, 0);
        if (!prefs.getBoolean("enabled", false) || interval == 0) return;
        long next = currentSchedule(prefs).nextFrom(System.currentTimeMillis(), delayMinutes > 0 ? delayMinutes : interval);
        prefs.edit().putLong(kind + "_due", next).apply();
        clearNotification(context, kind);
        schedule(context);
    }

    static synchronized void stop(Context context) {
        configure(context, false, false, "", 0, 0);
    }

    static long nearest(SharedPreferences prefs) {
        long water = prefs.getLong("water_due", 0), move = prefs.getLong("move_due", 0);
        return water == 0 ? move : move == 0 ? water : Math.min(water, move);
    }

    static synchronized void schedule(Context context) {
        SharedPreferences prefs = store(context);
        long next = nearest(prefs);
        Intent intent = new Intent(context, GentleReminderReceiver.class).setAction(ALARM).putExtra("at", next);
        PendingIntent pending = PendingIntent.getBroadcast(context, ALARM_CODE, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent backup = PendingIntent.getBroadcast(context, BACKUP_CODE,
            new Intent(context, GentleReminderReceiver.class).setAction(BACKUP_ALARM).putExtra("at", next),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        AlarmManager alarm = context.getSystemService(AlarmManager.class);
        if (next == 0 || !prefs.getBoolean("enabled", false) || !permitted(context)) {
            alarm.cancel(pending);
            alarm.cancel(backup);
        } else {
            long when = Math.max(next, System.currentTimeMillis() + 1000L);
            // Register a separate inexact alarm so canceling exact alarms does not remove the recovery path.
            boolean exact = scheduleExact(context, when, pending);
            alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, exact ? when + BACKUP_DELAY : when, backup);
            if (!exact) alarm.cancel(pending);
        }
    }

    private static boolean scheduleExact(Context context, long when, PendingIntent pending) {
        AlarmManager alarm = context.getSystemService(AlarmManager.class);
        if (exactAllowed(context)) {
            try { alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pending); return true; }
            catch (SecurityException ignored) { /* Permission changed while scheduling. */ }
        }
        return false;
    }

    static boolean test(Context context) {
        if (!permitted(context)) return false;
        Intent intent = new Intent(context, GentleReminderReceiver.class).setAction(TEST_ALARM);
        PendingIntent pending = PendingIntent.getBroadcast(context, TEST_CODE, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long when = System.currentTimeMillis() + TEST_DELAY_SECONDS * 1000L;
        if (!scheduleExact(context, when, pending))
            context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pending);
        return true;
    }

    @Override public void onReceive(Context context, Intent intent) {
        receive(context, intent);
    }

    private static synchronized void receive(Context context, Intent intent) {
        String action = intent.getAction();
        if (TEST_ALARM.equals(action)) { post(context, "test"); return; }
        SharedPreferences prefs = store(context);
        if (!prefs.getBoolean("enabled", false)) return;
        if (AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) { schedule(context); return; }
        long now = System.currentTimeMillis();
        GentleReminderSchedule hours = currentSchedule(prefs);
        SharedPreferences.Editor editor = prefs.edit();

        if (!ALARM.equals(action) && !BACKUP_ALARM.equals(action)) {
            boolean clockChanged = Intent.ACTION_TIME_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action);
            for (String kind : KINDS) {
                int interval = prefs.getInt(kind, 0);
                long previous = prefs.getLong(kind + "_due", 0L);
                editor.putLong(kind + "_due", interval == 0 ? 0L
                    : clockChanged || previous == 0 ? hours.nextFrom(now, interval) : previous);
            }
            editor.apply();
            schedule(context);
            return;
        }
        if (intent.getLongExtra("at", -1L) != nearest(prefs)) return;
        if (!permitted(context)) { schedule(context); return; }

        for (String kind : KINDS) {
            long due = prefs.getLong(kind + "_due", 0L);
            int interval = prefs.getInt(kind, 0);
            if (due == 0 || due > now || interval == 0) continue;
            if (hours.sameWindow(due, now) && post(context, kind)) {
                editor.putLong(kind + "_last_posted", now);
                editor.putLong(kind + "_due", hours.nextFrom(now, interval));
            } else {
                editor.putLong(kind + "_due", hours.nextAfterMiss(due, now, interval));
            }
        }
        editor.apply();
        schedule(context);
    }

    private static int notificationID(String kind) {
        return "water".equals(kind) ? 4471 : "move".equals(kind) ? 4472 : 4473;
    }

    private static void clearNotification(Context context, String kind) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        int id = notificationID(kind);
        manager.cancel(id);
        manager.cancel(id + 10);
    }

    static boolean post(Context context, String kind) {
        if (!permitted(context)) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "轻提醒", NotificationManager.IMPORTANCE_DEFAULT);
            channel.enableVibration(true);
            manager.createNotificationChannel(channel);
        }
        int base = notificationID(kind);
        SharedPreferences prefs = store(context);
        int previous = prefs.getInt(kind + "_notification", base);
        int id = previous == base ? base + 10 : base;
        Intent open = new Intent(context, MainActivity.class).setAction(OPEN);
        PendingIntent tap = PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, CHANNEL) : new Notification.Builder(context);
        builder.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("轻提醒")
            .setContentText("water".equals(kind) ? "喝一点水" : "move".equals(kind) ? "起来走走，也可以去接水或上洗手间。" : "手环联动测试 · 起来走一走")
            .setContentIntent(tap).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setPriority(Notification.PRIORITY_DEFAULT).setDefaults(Notification.DEFAULT_VIBRATE);
        try {
            manager.notify(id, builder.build());
            manager.cancel(previous);
            prefs.edit().putInt(kind + "_notification", id).apply();
            return true;
        }
        catch (SecurityException ignored) { return false; }
    }
}
