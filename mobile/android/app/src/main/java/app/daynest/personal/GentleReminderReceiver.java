package app.daynest.personal;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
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
    private static final String FUTURE = "app.daynest.personal.GENTLE_FUTURE";
    private static final int FUTURE_CODE = 4490;
    private static final int FUTURE_COUNT = 3;
    private static final int ALARM_CODE = 4470;
    private static final int BACKUP_CODE = 4475;
    private static final int RECOVERY_JOB = 4476;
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
        boolean reset = !prefs.getBoolean("fixed_slots", false) || !prefs.getBoolean("enabled", false) || (!enabled)
            || !periods.equals(periods(prefs))
            || weekdays != prefs.getBoolean("weekdays", false) || prefs.getBoolean("smart", false);
        long now = System.currentTimeMillis();
        SharedPreferences.Editor editor = prefs.edit().putBoolean("fixed_slots", true).putBoolean("enabled", enabled).putBoolean("weekdays", weekdays).remove("smart")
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
        recover(context);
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

    // On return from a suspended process, handle a missed alarm before rearming it.
    static synchronized void recover(Context context) {
        SharedPreferences prefs = store(context);
        long due = nearest(prefs);
        if (prefs.getBoolean("enabled", false) && due > 0 && due <= System.currentTimeMillis() && permitted(context)) {
            receive(context, new Intent(ALARM).putExtra("at", due));
        } else {
            schedule(context);
        }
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
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (next == 0 || !prefs.getBoolean("enabled", false) || !permitted(context)) {
            futureAlarms(context, 0);
            alarm.cancel(pending);
            alarm.cancel(backup);
            jobs.cancel(RECOVERY_JOB);
            GentleTimerService.sync(context, false);
        } else {
            GentleTimerService.sync(context, true);
            long when = Math.max(next, System.currentTimeMillis() + 1000L);
            // Register a separate inexact alarm so canceling exact alarms does not remove the recovery path.
            boolean exact = scheduleExact(context, when, pending);
            alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, exact ? when + BACKUP_DELAY : when, backup);
            if (!exact) alarm.cancel(pending);
            futureAlarms(context, next);
            // Independent one-shot recovery if the system defers or removes the alarm.
            long delay = Math.max(0, next - System.currentTimeMillis());
            try {
                jobs.schedule(new JobInfo.Builder(RECOVERY_JOB, new ComponentName(context, Recovery.class))
                    .setMinimumLatency(delay + (exact ? BACKUP_DELAY : 0))
                    .setOverrideDeadline(delay + BACKUP_DELAY + 60000L)
                    .build());
            } catch (IllegalStateException ignored) { /* AlarmManager is still armed. */ }
        }
    }

    // Independent wakeups keep the next slots alive if the first broadcast
    // is deferred. Reuse the same request codes on edits and cancel on pause.
    private static void futureAlarms(Context context, long due) {
        SharedPreferences prefs = store(context);
        AlarmManager alarm = context.getSystemService(AlarmManager.class);
        GentleReminderSchedule hours = currentSchedule(prefs);
        int interval = prefs.getInt("move", 0);
        long slot = prefs.getLong("move_due", 0);
        for (int i = 0; i < FUTURE_COUNT; i++) {
            boolean active = due > 0 && interval > 0 && slot > 0;
            if (active) slot = hours.nextFrom(slot, interval);
            active = active && slot > 0;
            PendingIntent future = PendingIntent.getBroadcast(context, FUTURE_CODE + i,
                new Intent(context, GentleReminderReceiver.class).setAction(FUTURE).putExtra("at", slot),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            if (!active) alarm.cancel(future);
            else if (!scheduleExact(context, slot, future))
                alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, slot, future);
        }
    }

    public static class Recovery extends JobService {
        @Override public boolean onStartJob(JobParameters params) {
            synchronized (GentleReminderReceiver.class) {
                long due = nearest(store(this));
                if (due > 0) receive(this, new Intent(ALARM).putExtra("at", due));
            }
            return false;
        }

        @Override public boolean onStopJob(JobParameters params) { return true; }
    }

    private static boolean scheduleExact(Context context, long when, PendingIntent pending) {
        AlarmManager alarm = context.getSystemService(AlarmManager.class);
        if (exactAllowed(context)) {
            try { alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pending); return true; }
            catch (SecurityException ignored) { /* Permission changed while scheduling. */ }
        }
        return false;
    }

    static synchronized boolean test(Context context) {
        if (!permitted(context)) return false;
        Intent intent = new Intent(context, GentleReminderReceiver.class).setAction(TEST_ALARM);
        PendingIntent pending = PendingIntent.getBroadcast(context, TEST_CODE, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long when = System.currentTimeMillis() + TEST_DELAY_SECONDS * 1000L;
        boolean exact = scheduleExact(context, when, pending);
        if (!exact)
            context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pending);
        store(context).edit().putLong("test_due", when).putBoolean("test_exact", exact).apply();
        return true;
    }

    @Override public void onReceive(Context context, Intent intent) {
        receive(context, intent);
    }

    private static synchronized void receive(Context context, Intent intent) {
        String action = intent.getAction();
        SharedPreferences prefs = store(context);
        if (TEST_ALARM.equals(action)) {
            boolean sent = post(context, "test");
            prefs.edit().remove("test_due").putLong("test_posted", sent ? System.currentTimeMillis() : -1L).apply();
            return;
        }
        if (!prefs.getBoolean("enabled", false)) return;
        if (FUTURE.equals(action)) {
            long now = System.currentTimeMillis();
            long due = nearest(prefs);
            if (due > 0 && due <= now && intent.getLongExtra("at", Long.MAX_VALUE) <= now)
                recover(context);
            return;
        }
        if (AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) { schedule(context); return; }
        long now = System.currentTimeMillis();
        GentleReminderSchedule hours = currentSchedule(prefs);
        SharedPreferences.Editor editor = prefs.edit();

        if (!ALARM.equals(action) && !BACKUP_ALARM.equals(action)) {
            boolean clockChanged = !prefs.getBoolean("fixed_slots", false) || Intent.ACTION_TIME_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action);
            editor.putBoolean("fixed_slots", true);
            for (String kind : KINDS) {
                int interval = prefs.getInt(kind, 0);
                long previous = prefs.getLong(kind + "_due", 0L);
                editor.putLong(kind + "_due", interval == 0 ? 0L
                    : clockChanged || previous == 0 ? hours.nextFrom(now, interval) : previous);
            }
            editor.apply();
            recover(context);
            return;
        }
        if (intent.getLongExtra("at", -1L) != nearest(prefs)) return;
        editor.putLong("last_wakeup", now);
        if (!permitted(context)) { schedule(context); return; }

        for (String kind : KINDS) {
            long due = prefs.getLong(kind + "_due", 0L);
            int interval = prefs.getInt(kind, 0);
            if (due == 0 || due > now || interval == 0) continue;
            long latest = hours.latestDue(due, now, interval);
            if (latest != due || !hours.sameWindow(due, now)) editor.putLong(kind + "_missed_at", due);
            if (latest > 0 && hours.sameWindow(latest, now)) {
                if (post(context, kind)) editor.putLong(kind + "_last_posted", now);
                else editor.putLong(kind + "_failed_at", now);
            }
            editor.putLong(kind + "_due", hours.nextFrom(latest == 0 ? now : latest, interval));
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
            .setContentText("water".equals(kind) ? "喝一点水" : "move".equals(kind) ? new java.text.SimpleDateFormat("HH:mm · 到提醒时间了", java.util.Locale.CHINA).format(new java.util.Date()) : "轻提醒测试")
            .setOnlyAlertOnce(false).setCategory(Notification.CATEGORY_REMINDER).setLocalOnly(false)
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
