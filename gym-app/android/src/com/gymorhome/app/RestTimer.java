package com.gymorhome.app;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;

/** One alarm at a time, for the end of the current rest. */
final class RestTimer {
    static final int NOTIFICATION_ID = 1;
    static final String EXTRA_TITLE = "title";
    static final String EXTRA_TEXT = "text";

    private static final int MAX_SECONDS = 24 * 60 * 60;

    private RestTimer() {}

    static void schedule(Context context, int seconds, String title, String text) {
        cancel(context);
        if (seconds <= 0) return;
        Intent intent = new Intent(context, RestReceiver.class)
                .putExtra(EXTRA_TITLE, title)
                .putExtra(EXTRA_TEXT, text);
        PendingIntent alarm = PendingIntent.getBroadcast(context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long at = SystemClock.elapsedRealtime() + Math.min(seconds, MAX_SECONDS) * 1000L;
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        int type = AlarmManager.ELAPSED_REALTIME_WAKEUP;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()) {
            try {
                alarms.setExactAndAllowWhileIdle(type, at, alarm);
                return;
            } catch (SecurityException e) {
                // Permission withdrawn in between: fall through to the inexact alarm.
            }
        }
        alarms.setAndAllowWhileIdle(type, at, alarm);
    }

    static void cancel(Context context) {
        PendingIntent alarm = PendingIntent.getBroadcast(context, 0,
                new Intent(context, RestReceiver.class),
                PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE);
        if (alarm != null) {
            context.getSystemService(AlarmManager.class).cancel(alarm);
            alarm.cancel();
        }
        clearNotification(context);
    }

    static void clearNotification(Context context) {
        context.getSystemService(NotificationManager.class).cancel(NOTIFICATION_ID);
    }
}
