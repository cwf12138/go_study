package app.daynest.personal;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

// Visible, user-enabled timer. The OS alarms remain independent of this process.
public final class GentleTimerService extends Service {
    private static final String CHANNEL = "daynest_timer_status";
    private static final int ID = 4510;
    private static volatile GentleTimerService active;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable tick = () -> GentleReminderReceiver.recover(this);
    private long displayed;

    static boolean running() { return active != null; }

    static void sync(Context context, boolean enabled) {
        Intent service = new Intent(context, GentleTimerService.class);
        if (!enabled) { context.stopService(service); return; }
        GentleTimerService timer = active;
        if (timer != null) {
            timer.handler.post(timer::refresh);
            return;
        }
        try {
            if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(service);
            else context.startService(service);
        } catch (IllegalStateException | SecurityException blocked) {
            // Background starts may be restricted. Retry when the activity resumes.
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        active = this;
        if (!refresh()) return START_NOT_STICKY;
        GentleReminderReceiver.recover(this);
        return START_STICKY;
    }

    private boolean refresh() {
        if (active != this) return false;
        handler.removeCallbacks(tick);
        long due = GentleReminderReceiver.nearest(GentleReminderReceiver.store(this));
        if (due <= 0 || !GentleReminderReceiver.permitted(this)) {
            stopSelf();
            return false;
        }
        if (due != displayed) {
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel channel = new NotificationChannel(CHANNEL, "计时状态", NotificationManager.IMPORTANCE_LOW);
                channel.setSound(null, null);
                channel.enableVibration(false);
                getSystemService(NotificationManager.class).createNotificationChannel(channel);
            }
            PendingIntent open = PendingIntent.getActivity(this, ID,
                new Intent(this, MainActivity.class).setAction(GentleReminderReceiver.OPEN), PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder card = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
            String time = new SimpleDateFormat("M月d日 HH:mm", Locale.CHINA).format(new Date(due));
            card.setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentTitle("轻提醒")
                .setContentText("下次提醒 · " + time).setContentIntent(open).setOngoing(true)
                .setOnlyAlertOnce(true).setLocalOnly(true).setShowWhen(false).setPriority(Notification.PRIORITY_LOW);
            try { startForeground(ID, card.build()); }
            catch (IllegalStateException | SecurityException blocked) { stopSelf(); return false; }
            displayed = due;
        }
        handler.postDelayed(tick, Math.max(100, due - System.currentTimeMillis()));
        return true;
    }

    @Override public void onDestroy() {
        active = null;
        handler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
