package com.gymorhome.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;

/** The training log on disk, plus the small file helpers the backup code shares. */
final class Store {
    private static final String NAME = "data.json";

    private static boolean unreadable;

    private Store() {}

    static final class TooLargeException extends IOException {
        private static final long serialVersionUID = 1;
    }

    /** Saved JSON, or "" when nothing has been saved yet. */
    static synchronized String load(File dir) {
        File file = new File(dir, NAME);
        if (!file.exists()) return "";
        try {
            String text = readUtf8(new FileInputStream(file), Integer.MAX_VALUE);
            unreadable = false;
            return text;
        } catch (IOException e) {
            // Remember to keep the old file when the page saves over it.
            unreadable = true;
            return salvage(file);
        }
    }

    /**
     * A damaged file, read as well as possible. The page then either copes with it or tells
     * the user; an empty answer would look like a new, empty training log.
     */
    private static String salvage(File file) {
        try {
            return new String(readBytes(new FileInputStream(file), Integer.MAX_VALUE),
                    StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "";
        }
    }

    /** Never leaves a half-written file: the old content stays until the new one is on disk. */
    static synchronized boolean save(File dir, String json) {
        if (json == null || json.isEmpty()) return false;
        File file = new File(dir, NAME);
        try {
            if (unreadable && file.exists()) {
                File kept = new File(dir, "data-unreadable-" + System.currentTimeMillis() + ".json");
                if (!file.renameTo(kept)) return false;
            }
            unreadable = false;
            write(file, json);
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    // Not android.util.AtomicFile: that one only logs a failed fsync or rename,
    // and save() has to report the truth.
    static void write(File file, String text) throws IOException {
        File temp = new File(file.getPath() + ".tmp");
        try {
            try (FileOutputStream out = new FileOutputStream(temp)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            }
            if (!temp.renameTo(file)) throw new IOException("rename failed");
        } finally {
            temp.delete(); // no-op after a successful rename
        }
    }

    /** Reads and closes the stream. Throws when it is over the limit or not valid UTF-8. */
    static String readUtf8(InputStream source, int limit) throws IOException {
        String text = StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(readBytes(source, limit)))
                .toString();
        return text.startsWith("\uFEFF") ? text.substring(1) : text;
    }

    private static byte[] readBytes(InputStream source, int limit) throws IOException {
        try (InputStream in = source) {
            if (in == null) throw new IOException("no stream");
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[64 * 1024];
            int n;
            while ((n = in.read(buffer)) != -1) {
                if (n > limit - bytes.size()) throw new TooLargeException();
                bytes.write(buffer, 0, n);
            }
            return bytes.toByteArray();
        }
    }
}
