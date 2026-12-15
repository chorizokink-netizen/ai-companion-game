package com.lppl.tyhovdoma;

import org.junit.Test;
import java.time.Instant;
import java.util.TimeZone;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;

public class ReminderClockTest {
    private static long at(String time) { return Instant.parse(time).toEpochMilli(); }
    private static final TimeZone UTC = TimeZone.getTimeZone("UTC");
    private static final TimeZone WARSAW = TimeZone.getTimeZone("Europe/Warsaw");

    @Test public void choosesTodayOrTomorrowAtTheSameLocalTime() {
        assertEquals(at("2026-02-01T20:00:00Z"), ReminderClock.next(at("2026-02-01T19:58:00Z"), UTC, 1200));
        assertEquals(at("2026-02-02T20:00:00Z"), ReminderClock.next(at("2026-02-01T20:00:00Z"), UTC, 1200));
    }
    @Test public void aSpringGapDoesNotMoveTheNextReminders() {
        long spring = ReminderClock.next(at("2026-03-29T00:00:00Z"), WARSAW, 150);
        assertEquals(at("2026-03-29T01:30:00Z"), spring);
        assertEquals(at("2026-03-30T00:30:00Z"), ReminderClock.next(spring, WARSAW, 150));
    }
    @Test public void repeatedAutumnHourIsStillTheSameDay() {
        long first = at("2026-10-25T00:30:00Z"), second = at("2026-10-25T01:30:00Z");
        assertEquals(ReminderClock.dayKey(first, WARSAW), ReminderClock.dayKey(second, WARSAW));
        assertEquals(ReminderClock.messageIndex(first, WARSAW, 5), ReminderClock.messageIndex(second, WARSAW, 5));
        assertNotEquals(ReminderClock.messageIndex(first, WARSAW, 5),
                ReminderClock.messageIndex(at("2026-10-26T01:30:00Z"), WARSAW, 5));
    }
}
