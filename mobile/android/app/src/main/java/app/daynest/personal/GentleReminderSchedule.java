package app.daynest.personal;

import java.util.Arrays;
import java.util.Calendar;
import java.util.Comparator;

final class GentleReminderSchedule {
    private static final long MINUTE = 60000L;
    private final int[][] periods;
    private final boolean weekdays;

    GentleReminderSchedule(String encoded, boolean weekdays) {
        this.weekdays = weekdays;
        String[] ranges = encoded.isEmpty() ? new String[0] : encoded.split(",", -1);
        if (ranges.length > 6) throw new IllegalArgumentException("Too many reminder periods");
        periods = new int[ranges.length][2];
        boolean[] occupied = new boolean[1440];
        for (int index = 0; index < ranges.length; index++) {
            if (!ranges[index].matches("[0-9]{1,4}-[0-9]{1,4}")) throw new IllegalArgumentException("Invalid period");
            String[] limits = ranges[index].split("-");
            int start = Integer.parseInt(limits[0]), end = Integer.parseInt(limits[1]);
            if (start >= 1440 || end >= 1440 || start == end) throw new IllegalArgumentException("Invalid period limits");
            for (int minute = start; minute != end; minute = (minute + 1) % 1440) {
                if (occupied[minute]) throw new IllegalArgumentException("Overlapping reminder periods");
                occupied[minute] = true;
            }
            periods[index][0] = start;
            periods[index][1] = end;
        }
        Arrays.sort(periods, Comparator.comparingInt(period -> period[0]));
    }

    private boolean allowedDay(Calendar day) {
        int weekday = day.get(Calendar.DAY_OF_WEEK);
        return !weekdays || (weekday != Calendar.SATURDAY && weekday != Calendar.SUNDAY);
    }

    private static Calendar localDay(long instant) {
        Calendar day = Calendar.getInstance();
        day.setTimeInMillis(instant);
        day.set(Calendar.HOUR_OF_DAY, 12);
        return day;
    }

    private static long atMinute(Calendar base, int minute, boolean tomorrow) {
        Calendar day = (Calendar) base.clone();
        if (tomorrow) day.add(Calendar.DATE, 1);
        day.set(Calendar.HOUR_OF_DAY, minute / 60);
        day.set(Calendar.MINUTE, minute % 60);
        day.set(Calendar.SECOND, 0);
        day.set(Calendar.MILLISECOND, 0);
        return day.getTimeInMillis();
    }

    boolean sameWindow(long due, long now) {
        if (periods.length == 0) return true;
        Calendar day = localDay(due);
        for (int i = 0; i < 2; i++, day.add(Calendar.DATE, -1)) {
            if (!allowedDay(day)) continue;
            for (int[] period : periods) {
                long start = atMinute(day, period[0], false);
                long end = atMinute(day, period[1], period[1] < period[0]);
                if (due == end && now >= due && now - due < MINUTE) return true;
                if (start <= due && due < end) return now >= due && now < end;
            }
        }
        return false;
    }

    long nextFrom(long now, int interval) {
        if (interval <= 0) return 0;
        long step = interval * MINUTE;
        if (periods.length == 0) return now + step;
        Calendar day = localDay(now);
        day.add(Calendar.DATE, -1);
        // Each window has its own origin. Never carry partial intervals over a break.
        for (int n = 0; n < 10; n++, day.add(Calendar.DATE, 1)) {
            if (!allowedDay(day)) continue;
            for (int[] period : periods) {
                long start = atMinute(day, period[0], false);
                long end = atMinute(day, period[1], period[1] < period[0]);
                long slot = start + (Math.max(0L, now - start) / step + 1) * step;
                if (slot <= end) return slot;
            }
        }
        return 0;
    }

    // A late wakeup can span lunch or a night. Only the most recent slot
    // in the current window is eligible, never the entire backlog.
    long latestDue(long due, long now, int interval) {
        if (interval <= 0 || due <= 0 || due > now || now - due > 24 * 60 * MINUTE) return 0;
        long next;
        while ((next = nextFrom(due, interval)) > 0 && next <= now) due = next;
        return due;
    }

    long nextAfterMiss(long due, long now, int interval) {
        long latest = latestDue(due, now, interval);
        return nextFrom(latest == 0 ? now : latest, interval);
    }
}
