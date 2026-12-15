package com.lppl.tyhovdoma;

import java.util.Calendar;
import java.util.TimeZone;

final class ReminderClock {
    private ReminderClock() {}

    static long next(long now, TimeZone zone, int minute) {
        if (minute < 0 || minute >= 1440) throw new IllegalArgumentException("Invalid minute of day");
        Calendar date = Calendar.getInstance(zone);
        date.setTimeInMillis(now);
        setTime(date, minute);
        if (date.getTimeInMillis() <= now) {
            date.add(Calendar.DAY_OF_YEAR, 1);
            // Reapply the requested wall time rather than preserving a DST-gap adjustment.
            setTime(date, minute);
        }
        return date.getTimeInMillis();
    }

    private static void setTime(Calendar date, int minute) {
        date.set(Calendar.HOUR_OF_DAY, minute / 60);
        date.set(Calendar.MINUTE, minute % 60);
        date.set(Calendar.SECOND, 0);
        date.set(Calendar.MILLISECOND, 0);
    }

    static int dayKey(long timestamp, TimeZone zone) {
        Calendar date = Calendar.getInstance(zone);
        date.setTimeInMillis(timestamp);
        return date.get(Calendar.YEAR) * 1000 + date.get(Calendar.DAY_OF_YEAR);
    }

    static int messageIndex(long timestamp, TimeZone zone, int count) {
        Calendar date = Calendar.getInstance(zone);
        date.setTimeInMillis(timestamp);
        date.set(Calendar.HOUR_OF_DAY, 12);
        // Calendar date, not elapsed local hours: daylight-saving changes don't repeat the copy.
        long nominalDay = (date.getTimeInMillis() + zone.getOffset(timestamp)) / 86400000L;
        return (int) Math.floorMod(nominalDay, (long) count);
    }
}
