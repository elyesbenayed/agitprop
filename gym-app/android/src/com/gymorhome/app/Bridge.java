package com.gymorhome.app;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.webkit.JavascriptInterface;

import java.io.File;
import java.io.IOException;

/**
 * window.Native in the page. WebView calls these one after the other on its own
 * background thread, so anything touching the activity hops to the UI thread.
 */
final class Bridge {
    private static final int MAX_VIBRATION_MS = 5000;

    private final MainActivity activity;
    private final Context app;

    Bridge(MainActivity activity) {
        this.activity = activity;
        this.app = activity.getApplicationContext();
    }

    @JavascriptInterface
    public String load() {
        return Store.load(app.getFilesDir());
    }

    @JavascriptInterface
    public boolean save(String json) {
        return Store.save(app.getFilesDir(), json);
    }

    @JavascriptInterface
    public void keepAwake(final boolean on) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                activity.keepAwake(on);
            }
        });
    }

    @JavascriptInterface
    public void vibrate(int ms) {
        Vibrator vibrator = app.getSystemService(Vibrator.class);
        if (ms <= 0 || vibrator == null || !vibrator.hasVibrator()) return;
        VibrationEffect effect = VibrationEffect.createOneShot(
                Math.min(ms, MAX_VIBRATION_MS), VibrationEffect.DEFAULT_AMPLITUDE);
        if (ms < 100) {
            vibrator.vibrate(effect); // a tap: follows the phone's touch-vibration setting
        } else {
            // A signal such as "rest over": must be felt even with touch vibration off.
            vibrator.vibrate(effect, new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM).build());
        }
    }

    @JavascriptInterface
    public void scheduleRest(int seconds, String title, String text) {
        RestTimer.schedule(app, seconds, title, text);
    }

    @JavascriptInterface
    public void cancelRest() {
        RestTimer.cancel(app);
    }

    @JavascriptInterface
    public void askNotifications() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                activity.askNotifications();
            }
        });
    }

    @JavascriptInterface
    public void exportBackup(final String filename, String json) {
        // Parked on disk: it may be too big for saved state, and the activity can be
        // recreated while the file picker is open.
        boolean parked = false;
        try {
            if (json != null) {
                Store.write(pendingExport(app), json);
                parked = true;
            }
        } catch (IOException e) {
            // reported below
        }
        final boolean ready = parked;
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (ready) activity.pickExportTarget(filename);
                else MainActivity.callPage("onBackupExported", "false");
            }
        });
    }

    @JavascriptInterface
    public void importBackup() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                activity.pickImportSource();
            }
        });
    }

    @JavascriptInterface
    public void openUrl(final String url) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                activity.openUrl(url);
            }
        });
    }

    /** Answers with window.onSyncReply(id, status, text), see PcSync. */
    @JavascriptInterface
    public void sync(final String id, final String url, final String token, final String body) {
        new Thread("sync") {
            @Override public void run() {
                PcSync reply = PcSync.post(url, token, body);
                final String arguments = MainActivity.quote(id) + ", " + reply.status + ", "
                        + MainActivity.quote(reply.text);
                activity.runOnUiThread(new Runnable() {
                    @Override public void run() {
                        // Once the activity is gone, so is the page that asked. A new page has
                        // its own requests and must not take this answer for one of them.
                        if (!activity.isDestroyed()) MainActivity.callPage("onSyncReply", arguments);
                    }
                });
            }
        }.start();
    }

    /** The phone's model, such as "SM-S921B". */
    @JavascriptInterface
    public String device() {
        return Build.MODEL;
    }

    static File pendingExport(Context context) {
        return new File(context.getNoBackupFilesDir(), "pending-export.json");
    }
}
