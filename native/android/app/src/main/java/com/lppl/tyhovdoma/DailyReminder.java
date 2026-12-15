package com.lppl.tyhovdoma;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.TimeZone;

final class DailyReminder {
    static final String ACTION = "com.lppl.tyhovdoma.DAILY_REMINDER";
    static final String CHANNEL = "daily-reminders";
    static final int DEFAULT_MINUTE = 20 * 60;
    private static final String AT = "scheduledAt";
    private static final int ALARM_ID = 901;
    private static final int NOTICE_ID = 902;
    private static final int OPEN_ID = 903;
    private static final long MAX_LATENESS = 3 * 60 * 60 * 1000L;

    private DailyReminder() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("daily-reminder", Context.MODE_PRIVATE);
    }

    static boolean enabled(Context context) { return prefs(context).getBoolean("enabled", false); }
    static int minute(Context context) { return prefs(context).getInt("minute", DEFAULT_MINUTE); }

    static boolean allowed(Context context) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context,
                Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
            if (channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        return true;
    }

    static void configure(Context context, boolean enable, int minute) {
        prefs(context).edit().putBoolean("enabled", enable).putInt("minute", minute).apply();
        reschedule(context);
        if (!enable) NotificationManagerCompat.from(context).cancel(NOTICE_ID);
    }

    static void ensureScheduled(Context context) {
        if (enabled(context) && allowed(context) && findAlarm(context) == null) reschedule(context);
    }

    static void reschedule(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent old = findAlarm(context);
        if (old != null) {
            alarms.cancel(old);
            old.cancel();
        }
        if (!enabled(context) || !allowed(context)) {
            prefs(context).edit().remove(AT).apply();
            return;
        }
        TimeZone zone = TimeZone.getDefault();
        long now = System.currentTimeMillis();
        long next = ReminderClock.next(now, zone, minute(context));
        // A time-zone change or repeated clock hour cannot send a second reminder on this local date.
        if (ReminderClock.dayKey(next, zone) == prefs(context).getInt("lastDay", -1)) {
            next = ReminderClock.next(next, zone, minute(context));
        }
        PendingIntent pending = PendingIntent.getBroadcast(context, ALARM_ID,
                alarmIntent(context).putExtra(AT, next), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        prefs(context).edit().putLong(AT, next).apply();
        // Non-urgent by design: Android may delay delivery for Doze or other battery restrictions.
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pending);
    }

    private static Intent alarmIntent(Context context) {
        return new Intent(context, ReminderReceiver.class).setAction(ACTION);
    }

    private static PendingIntent findAlarm(Context context) {
        return PendingIntent.getBroadcast(context, ALARM_ID, alarmIntent(context),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_NO_CREATE);
    }

    static void deliver(Context context, Intent intent) {
        SharedPreferences state = prefs(context);
        long due = intent.getLongExtra(AT, -1);
        if (!enabled(context) || due < 0 || due != state.getLong(AT, -2)) return;
        long now = System.currentTimeMillis();
        TimeZone zone = TimeZone.getDefault();
        int today = ReminderClock.dayKey(now, zone);
        if (allowed(context) && now >= due && now - due <= MAX_LATENESS
                && today == ReminderClock.dayKey(due, zone) && today != state.getInt("lastDay", -1)) {
            if (notify(context, now, zone)) state.edit().putInt("lastDay", today).apply();
        }
        reschedule(context);
    }

    private static boolean notify(Context context, long now, TimeZone zone) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL,
                    context.getString(R.string.daily_reminder_channel), NotificationManager.IMPORTANCE_LOW);
            channel.setDescription(context.getString(R.string.daily_reminder_description));
            manager.createNotificationChannel(channel);
        }
        if (!allowed(context)) return false;
        String[] ideas = context.getResources().getStringArray(R.array.daily_reminder_ideas);
        String idea = ideas[ReminderClock.messageIndex(now, zone, ideas.length)];
        Intent entry = new Intent(context, MainActivity.class)
                .setAction(Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(context, OPEN_ID, entry,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            NotificationManagerCompat.from(context).notify(NOTICE_ID, new NotificationCompat.Builder(context, CHANNEL)
                    .setSmallIcon(R.drawable.ic_reminder)
                    .setContentTitle(context.getString(R.string.app_name))
                    .setContentText(idea).setStyle(new NotificationCompat.BigTextStyle().bigText(idea))
                    .setPriority(NotificationCompat.PRIORITY_LOW).setCategory(NotificationCompat.CATEGORY_REMINDER)
                    .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                    .setContentIntent(open).setAutoCancel(true).build());
            return true;
        } catch (SecurityException deniedWhilePosting) {
            return false;
        }
    }
}
