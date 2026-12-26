package com.gymorhome.app;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.NoRouteToHostException;
import java.net.Proxy;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.net.ssl.SSLException;

/** One POST to the user's own PC, and its outcome. The only network traffic of the app. */
final class PcSync {
    private static final int CONNECT_MS = 8_000;
    private static final int READ_MS = 25_000;
    private static final int MAX_REPLY_BYTES = 20 * 1024 * 1024;

    // Deliberately strict: no user names, queries or odd spellings of an address, so the host
    // checked here is the host the connection goes to.
    private static final Pattern BASE = Pattern.compile(
            "(https?)://([A-Za-z0-9.-]+|\\[[0-9A-Fa-f:.]+\\])(:[0-9]{1,5})?(/[A-Za-z0-9._~/-]*)?");

    private static final String BYTE = "(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])";
    // 10/8, 192.168/16, 172.16/12 and 100.64/10 (Tailscale)
    private static final Pattern PRIVATE_IPV4 = Pattern.compile("(10\\." + BYTE
            + "|192\\.168|172\\.(1[6-9]|2[0-9]|3[01])|100\\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7]))"
            + "\\." + BYTE + "\\." + BYTE);

    /** HTTP status, or 0 when there was no usable answer. */
    final int status;
    /** The reply, or with status 0 the reason: offline, timeout, tls, refused-address, too-large, other. */
    final String text;

    private PcSync(int status, String text) {
        this.status = status;
        this.text = text;
    }

    /** Where to POST for this base address, or null when it is not one the app may talk to. */
    static String endpoint(String base) {
        Matcher parts = BASE.matcher(base == null ? "" : base);
        if (!parts.matches()) return null;
        String host = parts.group(2).toLowerCase(Locale.ROOT);
        boolean allowed = "https".equals(parts.group(1))
                || PRIVATE_IPV4.matcher(host).matches() || host.endsWith(".ts.net");
        if (!allowed) return null;
        return (base.endsWith("/") ? base.substring(0, base.length() - 1) : base) + "/api/sync";
    }

    /** Blocks until the PC has answered or failed to. */
    static PcSync post(String base, String token, String body) {
        String endpoint = endpoint(base);
        if (endpoint == null) return new PcSync(0, "refused-address");
        HttpURLConnection connection = null;
        try {
            URL url = new URL(endpoint);
            // Unencrypted requests hold the token: never through a proxy set on the Wi-Fi.
            connection = (HttpURLConnection) (endpoint.startsWith("https:")
                    ? url.openConnection() : url.openConnection(Proxy.NO_PROXY));
            connection.setConnectTimeout(CONNECT_MS);
            connection.setReadTimeout(READ_MS);
            connection.setInstanceFollowRedirects(false); // could lead to any address
            connection.setUseCaches(false);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("X-Token", token);
            connection.setDoOutput(true);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body.getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            if (status <= 0) return new PcSync(0, "other"); // not HTTP
            InputStream reply = status < 400 ? connection.getInputStream() : connection.getErrorStream();
            return new PcSync(status, reply == null ? "" : Store.readUtf8(reply, MAX_REPLY_BYTES));
        } catch (SocketTimeoutException e) {
            return new PcSync(0, "timeout");
        } catch (SSLException e) {
            return new PcSync(0, "tls");
        } catch (ConnectException | NoRouteToHostException | UnknownHostException e) {
            return new PcSync(0, "offline");
        } catch (Store.TooLargeException e) {
            return new PcSync(0, "too-large");
        } catch (IOException | RuntimeException e) { // Runtime: a port or token that cannot be sent
            return new PcSync(0, "other");
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
