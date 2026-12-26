package com.gymorhome.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

// No lambdas in this project: dx does not desugar them and Android has no LambdaMetafactory.
public final class MainActivity extends Activity {
    static final String PAGE = "file:///android_asset/index.html";

    static final int REQUEST_EXPORT = 1;
    static final int REQUEST_IMPORT = 2;
    private static final int REQUEST_NOTIFICATIONS = 3;

    private static final int MAX_IMPORT_BYTES = 20 * 1024 * 1024;
    private static final long CRASH_LOOP_MS = 10_000;

    /** Read by RestReceiver, in the same process. */
    static volatile boolean inForeground;

    // Results that arrive while the page is still loading, or while the activity is being
    // recreated, wait here for the next loaded page. UI thread only, like the rest below.
    private static final List<String> waiting = new ArrayList<>();
    private static MainActivity current;
    static boolean askedForNotifications;
    private static long lastRendererLoss = -CRASH_LOOP_MS;

    private WebView web;
    private boolean pageReady;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        current = this;
        web = createWebView();
        setContentView(web);
        applyColours();
        // The page beeps on the media stream; Samsung phones can point the volume keys elsewhere.
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        // A recreated activity gets its first intent again, and so does one reopened from the
        // recent apps: that link has been dealt with.
        boolean replayed = state != null
                || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (!replayed) takeLinkCode(getIntent());
        web.loadUrl(PAGE);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeLinkCode(intent);
    }

    /** gymorhome://link, opened from the PC's "Link this phone" page. The page asks before linking. */
    private static void takeLinkCode(Intent intent) {
        if (!Intent.ACTION_VIEW.equals(intent.getAction())) return;
        String code = intent.getStringExtra("code");
        if (code != null) callPage("onLinkCode", quote(code));
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private WebView createWebView() {
        WebView view = new WebView(this);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false); // file:///android_asset/ keeps working
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true); // the page stays offline, only PcSync goes out
        // Web fonts are CORS requests, which WebView can refuse between file: URLs, assets
        // included. Safe here: only our own page runs, and file access is off.
        settings.setAllowFileAccessFromFileURLs(true);
        view.setWebViewClient(new PageClient());
        view.setWebChromeClient(new WebChromeClient()); // makes confirm() and alert() work
        view.addJavascriptInterface(new Bridge(this), "Native");
        return view;
    }

    @Override
    protected void onResume() {
        super.onResume();
        inForeground = true;
        RestTimer.clearNotification(this);
        if (web != null) web.onResume();
        if (pageReady) evaluate(call("onNativeResume", ""), null);
    }

    @Override
    protected void onPause() {
        inForeground = false;
        if (pageReady) evaluate(call("onNativePause", ""), null);
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (current == this) current = null;
        dropWebView();
        super.onDestroy();
    }

    private void dropWebView() {
        pageReady = false;
        if (web == null) return;
        ViewGroup parent = (ViewGroup) web.getParent();
        if (parent != null) parent.removeView(web);
        web.destroy();
        web = null;
    }

    @Override
    @SuppressWarnings("deprecation") // predictive back is switched off in the manifest
    public void onBackPressed() {
        if (!pageReady) {
            moveTaskToBack(true);
            return;
        }
        evaluate("!!(window.onNativeBack && window.onNativeBack())", new ValueCallback<String>() {
            @Override public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) moveTaskToBack(true);
            }
        });
    }

    // ---- colours -----------------------------------------------------------

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        // The activity survives a light/dark switch, but its theme keeps the old values until
        // told otherwise, and WebView takes prefers-color-scheme from the theme.
        getTheme().applyStyle(R.style.AppTheme, true);
        applyColours();
        if (web != null) web.dispatchConfigurationChanged(config);
    }

    @SuppressWarnings("deprecation") // the replacements need API 30
    private void applyColours() {
        int colour = getColor(R.color.window);
        boolean night = (getResources().getConfiguration().uiMode
                & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        getWindow().setBackgroundDrawableResource(R.color.window);
        getWindow().setStatusBarColor(colour);
        getWindow().setNavigationBarColor(colour);
        getWindow().getDecorView().setSystemUiVisibility(night ? 0
                : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (web != null) web.setBackgroundColor(colour);
    }

    // ---- called by Bridge, on the UI thread -----------------------------------

    void keepAwake(boolean on) {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    void askNotifications() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) return;
        // The page may ask before every rest. Once refused, each request would still pause and
        // resume the app for a moment, so ask once per app run.
        if (askedForNotifications) return;
        askedForNotifications = true;
        requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS},
                REQUEST_NOTIFICATIONS);
    }

    void pickExportTarget(String filename) {
        String name = filename == null ? "" : filename.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-").trim();
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/json")
                .putExtra(Intent.EXTRA_TITLE, name.isEmpty() ? "gym-or-home-backup.json" : name);
        try {
            startActivityForResult(intent, REQUEST_EXPORT);
        } catch (ActivityNotFoundException e) {
            callPage("onBackupExported", "false");
        }
    }

    void pickImportSource() {
        // Any type: many file providers do not label .json files as application/json,
        // and the picker would then grey out the user's own backup.
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*");
        try {
            startActivityForResult(intent, REQUEST_IMPORT);
        } catch (ActivityNotFoundException e) {
            callPage("onBackupImported", "null");
        }
    }

    void openUrl(String url) {
        Uri uri = Uri.parse(url == null ? "" : url);
        if (!"https".equalsIgnoreCase(uri.getScheme())) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri.normalizeScheme())
                    .addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException | SecurityException e) {
            // No browser, or one that may not be opened: nothing useful to do.
        }
    }

    // ---- backup files -------------------------------------------------------

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != REQUEST_EXPORT && request != REQUEST_IMPORT) return;
        final boolean export = request == REQUEST_EXPORT;
        final Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        final Context app = getApplicationContext();
        if (uri == null) { // cancelled
            if (export) Bridge.pendingExport(app).delete();
            return;
        }
        // The chosen file can live in a cloud provider, so not on the UI thread.
        new Thread("backup") {
            @Override public void run() {
                final String function = export ? "onBackupExported" : "onBackupImported";
                final String argument = export ? String.valueOf(writeBackup(app, uri))
                        : quote(readBackup(app, uri));
                new Handler(Looper.getMainLooper()).post(new Runnable() {
                    @Override public void run() {
                        callPage(function, argument);
                    }
                });
            }
        }.start();
    }

    // RuntimeException too: document providers throw SecurityException, IllegalStateException...
    private static boolean writeBackup(Context app, Uri uri) {
        File pending = Bridge.pendingExport(app);
        try {
            byte[] bytes = Store.readUtf8(new FileInputStream(pending), Integer.MAX_VALUE)
                    .getBytes(StandardCharsets.UTF_8);
            try (OutputStream out = openTruncated(app.getContentResolver(), uri)) {
                if (out == null) return false;
                out.write(bytes);
            }
            return true;
        } catch (IOException | RuntimeException e) {
            return false;
        } finally {
            pending.delete();
        }
    }

    private static OutputStream openTruncated(ContentResolver resolver, Uri uri) throws IOException {
        try {
            return resolver.openOutputStream(uri, "wt"); // so a longer old file leaves no tail
        } catch (FileNotFoundException | RuntimeException e) {
            return resolver.openOutputStream(uri, "w"); // some providers only know "w"
        }
    }

    private static String readBackup(Context app, Uri uri) {
        try {
            return Store.readUtf8(app.getContentResolver().openInputStream(uri), MAX_IMPORT_BYTES);
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    // ---- talking to the page --------------------------------------------------

    /** Calls window.function(argument) now, or as soon as a page is loaded. UI thread only. */
    static void callPage(String function, String argument) {
        String script = call(function, argument);
        if (current != null && current.pageReady) current.evaluate(script, null);
        else waiting.add(script);
    }

    private static String call(String function, String argument) {
        return "window." + function + " && window." + function + "(" + argument + ")";
    }

    private void evaluate(String script, ValueCallback<String> callback) {
        web.evaluateJavascript(script, callback);
    }

    /** A JavaScript string literal, or null. */
    static String quote(String text) {
        if (text == null) return "null";
        StringBuilder out = new StringBuilder(text.length() + text.length() / 8 + 2).append('"');
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c < 0x20 || c == 0x2028 || c == 0x2029) {
                out.append("\\u");
                for (int shift = 12; shift >= 0; shift -= 4) {
                    out.append(Character.forDigit((c >> shift) & 0xF, 16));
                }
            } else out.append(c);
        }
        return out.append('"').toString();
    }

    private final class PageClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            int end = url.indexOf('#');
            return !PAGE.equals(end < 0 ? url : url.substring(0, end)); // true blocks it
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap icon) {
            pageReady = false;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (view != web) return;
            pageReady = true;
            List<String> scripts = new ArrayList<>(waiting);
            waiting.clear();
            for (String script : scripts) evaluate(script, null);
        }

        // Usually the system reclaiming memory in the background. Returning false would kill the app.
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != web) return true;
            dropWebView();
            long now = SystemClock.elapsedRealtime();
            boolean looping = now - lastRendererLoss < CRASH_LOOP_MS;
            lastRendererLoss = now;
            if (looping) finish();
            else recreate();
            return true;
        }
    }
}
