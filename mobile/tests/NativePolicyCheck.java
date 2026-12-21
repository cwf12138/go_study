package app.daynest.personal;

import java.time.Instant;
import java.util.TimeZone;

public class NativePolicyCheck {
    public static void main(String[] args) throws Exception {
        for (String value : new String[]{"http://192.168.1.10:8080", "http://10.0.2.2:8080", "https://example.test"}) {
            if (!DaynestFilesPlugin.validServer(value).startsWith(value)) throw new AssertionError(value);
        }
        for (String value : new String[]{"http://127.0.0.1:8080", "http://localhost:8080", "http://8.8.8.8", "http://example.test", "http://010.0.0.1", "http://192.168.001.1", "http://192.168.1.1/secret", "http://user:pass@192.168.1.1", "http://192.168.1.1:70000", "file:///etc/passwd", "https://example.test?q=1"}) {
            boolean refused = false;
            try { DaynestFilesPlugin.validServer(value); } catch (Exception expected) { refused = true; }
            if (!refused) throw new AssertionError("accepted unsafe server " + value);
        }
        checkWorkHours();
        System.out.println("Native bridge source checks, server policy and work-hour scheduling passed.");
    }

    private static long localTime(String value) { return Instant.parse(value + "+08:00").toEpochMilli(); }

    private static void checkWorkHours() {
        TimeZone original = TimeZone.getDefault();
        TimeZone.setDefault(TimeZone.getTimeZone("Asia/Shanghai"));
        try {
            long friday = localTime("2026-12-04T18:05:00");
            long monday = localTime("2026-12-07T09:30:00");
            if (new GentleReminderSchedule("540-1080", true).nextFrom(friday, 30) != monday)
                throw new AssertionError("A reminder beyond Friday's work hours must wait for Monday");
            if (new GentleReminderSchedule("540-1080", false).nextFrom(friday, 30) != localTime("2026-12-05T09:30:00"))
                throw new AssertionError("Daily schedules include Saturday");
            GentleReminderSchedule split = new GentleReminderSchedule("540-720,810-1050", true);
            long ten = localTime("2026-12-07T10:00:00");
            if (split.nextFrom(localTime("2026-12-07T09:00:00"), 60) != ten ||
                split.nextFrom(ten + 35000, 60) != ten + 3600000 ||
                !split.sameWindow(ten + 7200000, ten + 7201000))
                throw new AssertionError("Fixed hourly slots including the closing minute");
            long beforeLunch = localTime("2026-12-07T11:30:00");
            if (split.nextFrom(localTime("2026-12-07T12:01:00"), 60) != localTime("2026-12-07T14:30:00"))
                throw new AssertionError("Lunch is excluded from the reminder interval");
            if (split.nextFrom(beforeLunch, 30) != localTime("2026-12-07T12:00:00"))
                throw new AssertionError("A full interval at closing must fire");
            if (split.sameWindow(beforeLunch, localTime("2026-12-07T12:15:00")))
                throw new AssertionError("A delayed notification cannot arrive during lunch");
            if (split.nextAfterMiss(beforeLunch, localTime("2026-12-07T13:45:00"), 60) != localTime("2026-12-07T14:30:00"))
                throw new AssertionError("Late delivery after lunch must preserve the next planned slot");
            if (split.nextAfterMiss(beforeLunch, localTime("2026-12-07T14:30:00"), 60) != localTime("2026-12-07T15:30:00"))
                throw new AssertionError("Recovery must advance beyond missed slots without sending a burst");
            if (split.nextFrom(localTime("2026-12-07T09:00:00"), 480) != 0)
                throw new AssertionError("An oversized interval must not spin");
            long afternoon = localTime("2026-12-07T15:40:00");
            if (split.latestDue(beforeLunch, afternoon, 60) != localTime("2026-12-07T15:30:00"))
                throw new AssertionError("Recover the latest afternoon slot after a missed morning alarm");
            if (split.latestDue(beforeLunch, beforeLunch-1, 60) != 0 ||
                split.latestDue(beforeLunch, beforeLunch+86400001L, 60) != 0)
                throw new AssertionError("No early or stale reminders");
            long fridayNight = localTime("2026-12-04T23:40:00");
            long saturdayMorning = localTime("2026-12-05T00:00:00");
            GentleReminderSchedule overnight = new GentleReminderSchedule("1320-420", true);
            if (overnight.nextFrom(fridayNight, 30) != saturdayMorning)
                throw new AssertionError("Friday's overnight window continues into Saturday");
            if (overnight.sameWindow(fridayNight, localTime("2026-12-07T23:40:00")))
                throw new AssertionError("A missed reminder must not spill into another work window");
            if (overnight.sameWindow(saturdayMorning, localTime("2026-12-05T07:00:00")))
                throw new AssertionError("A reminder at the closing time must be skipped");
        } finally { TimeZone.setDefault(original); }
    }
}
