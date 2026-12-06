package app.daynest.personal;

import android.app.AlarmManager;
import android.app.AppOpsManager;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.PowerManager;
import android.os.Process;

import java.util.Calendar;

public class GentleReminderReceiver extends BroadcastReceiver {
    static final String CHANNEL = "daynest_gentle";
    static final String OPEN = "app.daynest.personal.OPEN_GENTLE";
    private static final String ALARM = "app.daynest.personal.GENTLE_ALARM";
    private static final int ALARM_CODE = 4470;
    private static final long MINUTE = 60000;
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

    static boolean usageAllowed(Context context) {
        if (Build.VERSION.SDK_INT < 28) return false;
        AppOpsManager ops = context.getSystemService(AppOpsManager.class);
        return ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.getPackageName()) == AppOpsManager.MODE_ALLOWED;
    }

    static synchronized void configure(Context context, boolean enabled, boolean smart, int start, int end, int water, int move) {
        SharedPreferences prefs = store(context);
        boolean reset = !prefs.getBoolean("enabled", false) || (!enabled)
            || start != prefs.getInt("start", -1) || end != prefs.getInt("end", -1) || smart != prefs.getBoolean("smart", false);
        long now = System.currentTimeMillis();
        SharedPreferences.Editor editor = prefs.edit().putBoolean("enabled", enabled).putBoolean("smart", smart)
            .putInt("start", start).putInt("end", end).putInt("water", water).putInt("move", move);
        for (int i = 0; i < KINDS.length; i++) {
            String kind = KINDS[i];
            int interval = i == 0 ? water : move;
            long previous = prefs.getLong(kind + "_due", 0L);
            long next = !enabled || interval == 0 ? 0
                : reset || interval != prefs.getInt(kind, 0) || previous == 0
                    ? nextFrom(now, interval, start, end) : previous;
            editor.putLong(kind + "_due", next);
            if (!enabled || interval == 0) context.getSystemService(NotificationManager.class).cancel(notificationID(kind));
        }
        editor.apply();
        schedule(context);
    }

    static synchronized void adjust(Context context, String kind, int delayMinutes) {
        SharedPreferences prefs = store(context);
        int interval = prefs.getInt(kind, 0);
        if (!prefs.getBoolean("enabled", false) || interval == 0) return;
        long next = nextFrom(System.currentTimeMillis(), delayMinutes > 0 ? delayMinutes : interval,
            prefs.getInt("start", -1), prefs.getInt("end", -1));
        prefs.edit().putLong(kind + "_due", next).apply();
        context.getSystemService(NotificationManager.class).cancel(notificationID(kind));
        schedule(context);
    }

    static synchronized void stop(Context context) {
        configure(context, false, false, -1, -1, 0, 0);
    }

    static boolean inside(long instant, int start, int end) {
        if (start < 0) return true;
        Calendar day = Calendar.getInstance();
        day.setTimeInMillis(instant);
        int minute = day.get(Calendar.HOUR_OF_DAY) * 60 + day.get(Calendar.MINUTE);
        return start < end ? minute >= start && minute < end : minute >= start || minute < end;
    }

    static long windowOpening(long instant, int start) {
        Calendar day = Calendar.getInstance();
        day.setTimeInMillis(instant);
        int minute = day.get(Calendar.HOUR_OF_DAY) * 60 + day.get(Calendar.MINUTE);
        if (minute < start) day.add(Calendar.DATE, -1);
        day.set(Calendar.HOUR_OF_DAY, start / 60);
        day.set(Calendar.MINUTE, start % 60);
        day.set(Calendar.SECOND, 0);
        day.set(Calendar.MILLISECOND, 0);
        return day.getTimeInMillis();
    }

    static long nextFrom(long now, int interval, int start, int end) {
        if (start < 0) return now + interval * MINUTE;
        int duration = (end - start + 1440) % 1440;
        long candidate = now + interval * MINUTE;
        if (inside(now, start, end) && inside(candidate, start, end)
                && windowOpening(now, start) == windowOpening(candidate, start)) return candidate;
        Calendar opening = Calendar.getInstance();
        opening.setTimeInMillis(windowOpening(now, start));
        opening.add(Calendar.DATE, 1);
        return opening.getTimeInMillis() + (interval < duration ? interval * MINUTE : 0);
    }

    private static long nearest(SharedPreferences prefs) {
        long water = prefs.getLong("water_due", 0), move = prefs.getLong("move_due", 0);
        return water == 0 ? move : move == 0 ? water : Math.min(water, move);
    }

    private static void schedule(Context context) {
        SharedPreferences prefs = store(context);
        long next = nearest(prefs);
        Intent intent = new Intent(context, GentleReminderReceiver.class).setAction(ALARM).putExtra("at", next);
        PendingIntent pending = PendingIntent.getBroadcast(context, ALARM_CODE, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        AlarmManager alarm = context.getSystemService(AlarmManager.class);
        if (next == 0 || !prefs.getBoolean("enabled", false) || !permitted(context)
                || (prefs.getBoolean("smart", false) && !usageAllowed(context))) alarm.cancel(pending);
        else alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pending);
    }

    @Override public void onReceive(Context context, Intent intent) {
        receive(context, intent);
    }

    private static synchronized void receive(Context context, Intent intent) {
        SharedPreferences prefs = store(context);
        if (!prefs.getBoolean("enabled", false)) return;
        String action = intent.getAction();
        long now = System.currentTimeMillis();
        int start = prefs.getInt("start", -1), end = prefs.getInt("end", -1);
        boolean smart = prefs.getBoolean("smart", false);
        SharedPreferences.Editor editor = prefs.edit();

        if (!ALARM.equals(action)) {
            for (String kind : KINDS) {
                int interval = prefs.getInt(kind, 0);
                editor.putLong(kind + "_due", interval > 0 ? nextFrom(now, interval, start, end) : 0);
            }
            editor.apply();
            schedule(context);
            return;
        }
        if (intent.getLongExtra("at", -1L) != nearest(prefs)) return;
        if (!permitted(context) || (smart && !usageAllowed(context))) { schedule(context); return; }

        long activeSince = smart ? lastScreenTransition(context, now) : 0;
        for (String kind : KINDS) {
            long due = prefs.getLong(kind + "_due", 0L);
            int interval = prefs.getInt(kind, 0);
            if (due == 0 || due > now || interval == 0) continue;
            long next = nextFrom(now, interval, start, end);
            boolean validWindow = inside(now, start, end) && (start < 0 || windowOpening(now, start) == windowOpening(due, start));
            if (validWindow && smart && activeSince < 0) {
                next = nextFrom(now, Math.min(interval, 10), start, end);
            } else if (validWindow && smart && activeSince + interval * MINUTE > now) {
                long ready = activeSince + interval * MINUTE;
                if (inside(ready, start, end) && (start < 0 || windowOpening(now, start) == windowOpening(ready, start))) next = ready;
            } else if (validWindow) {
                post(context, kind);
            }
            editor.putLong(kind + "_due", next);
        }
        editor.apply();
        schedule(context);
    }

    // Only screen transitions are used. Package names and usage history are never saved.
    private static long lastScreenTransition(Context context, long now) {
        PowerManager power = context.getSystemService(PowerManager.class);
        KeyguardManager lock = context.getSystemService(KeyguardManager.class);
        if (!power.isInteractive() || lock.isKeyguardLocked() || Build.VERSION.SDK_INT < 28) return -1;
        try {
            UsageEvents events = context.getSystemService(UsageStatsManager.class).queryEvents(now - 181 * MINUTE, now);
            if (events == null) return -1;
            UsageEvents.Event event = new UsageEvents.Event();
            long latest = now - 181 * MINUTE;
            while (events.hasNextEvent()) {
                events.getNextEvent(event);
                int type = event.getEventType();
                if (type == UsageEvents.Event.SCREEN_INTERACTIVE || type == UsageEvents.Event.SCREEN_NON_INTERACTIVE
                        || type == UsageEvents.Event.KEYGUARD_HIDDEN || type == UsageEvents.Event.KEYGUARD_SHOWN) {
                    latest = Math.max(latest, event.getTimeStamp());
                }
            }
            return latest;
        } catch (RuntimeException ignored) { return -1; }
    }

    private static int notificationID(String kind) {
        return "water".equals(kind) ? 4471 : "move".equals(kind) ? 4472 : 4473;
    }

    static boolean post(Context context, String kind) {
        if (!permitted(context)) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "轻提醒", NotificationManager.IMPORTANCE_DEFAULT);
            channel.enableVibration(true);
            manager.createNotificationChannel(channel);
        }
        int id = notificationID(kind);
        Intent open = new Intent(context, MainActivity.class).setAction(OPEN);
        PendingIntent tap = PendingIntent.getActivity(context, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(context, CHANNEL) : new Notification.Builder(context);
        builder.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("轻提醒")
            .setContentText("water".equals(kind) ? "喝一点水" : "move".equals(kind) ? "起身活动一下" : "手环联动测试 · 喝一点水")
            .setContentIntent(tap).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setPriority(Notification.PRIORITY_DEFAULT).setDefaults(Notification.DEFAULT_VIBRATE);
        try { manager.notify(id, builder.build()); return true; }
        catch (SecurityException ignored) { return false; }
    }
}
