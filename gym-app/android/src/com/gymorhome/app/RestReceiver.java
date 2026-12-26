package com.gymorhome.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.provider.Settings;

/** Fired by the alarm when a rest is over. */
public final class RestReceiver extends BroadcastReceiver {
    // Sound, vibration and importance are fixed once a channel exists on the phone:
    // changing them here needs a new id.
    static final String CHANNEL = "rest";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (MainActivity.inForeground) return; // the page beeps by itself

        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(CHANNEL,
                context.getString(R.string.channel_rest), NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription(context.getString(R.string.channel_rest_description));
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] {0, 400, 200, 400});
        channel.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);

        // Same intent as the launcher icon, so singleTask brings the running app back.
        Intent open = new Intent(context, MainActivity.class)
                .setAction(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_LAUNCHER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent tap = PendingIntent.getActivity(context, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        manager.notify(RestTimer.NOTIFICATION_ID, new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(context.getColor(R.color.accent))
                .setContentTitle(intent.getStringExtra(RestTimer.EXTRA_TITLE))
                .setContentText(intent.getStringExtra(RestTimer.EXTRA_TEXT))
                .setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(tap)
                .setAutoCancel(true)
                .build());
    }
}
