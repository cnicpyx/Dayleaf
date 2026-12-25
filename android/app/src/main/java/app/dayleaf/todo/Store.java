package app.dayleaf.todo;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

final class Store {
    private static final int MAX_IMAGE = 6 * 1024 * 1024;
    private static final String KEY_NAME = "dayleaf.settings";
    private final File root;

    Store(Context context) {
        root = context.getNoBackupFilesDir();
    }

    // Serialize AtomicFile access across the bridge and home-screen widget.
    private static synchronized byte[] read(File file) throws IOException {
        try {
            return new AtomicFile(file).readFully();
        } catch (FileNotFoundException e) {
            if (file.exists()) throw e;
            return null;
        }
    }

    private static synchronized void write(File file, byte[] bytes) throws IOException {
        AtomicFile out = new AtomicFile(file);
        FileOutputStream stream = out.startWrite();
        try {
            stream.write(bytes);
            out.finishWrite(stream);
        } catch (IOException e) {
            out.failWrite(stream);
            throw e;
        }
    }

    JSONObject load() throws Exception {
        byte[] db = read(new File(root, "data.json"));
        byte[] sealed = read(new File(root, "settings.bin"));
        return new JSONObject()
                .put("data", db == null ? JSONObject.NULL : new String(db, StandardCharsets.UTF_8))
                .put("settings", sealed == null ? JSONObject.NULL : decrypt(sealed));
    }

    void save(String data, String widget) throws IOException {
        write(new File(root, "data.json"), data.getBytes(StandardCharsets.UTF_8));
        write(new File(root, "widget.json"), widget.getBytes(StandardCharsets.UTF_8));
    }

    JSONObject widget() throws Exception {
        byte[] bytes = read(new File(root, "widget.json"));
        return bytes == null ? new JSONObject() : new JSONObject(new String(bytes, StandardCharsets.UTF_8));
    }

    static File imageFile(File root, String path) throws IOException {
        int split = path.lastIndexOf('/');
        if (split < 1 || split > 160 || !path.substring(split + 1).matches(
                "[0-9a-f-]{36}\\.(png|jpe?g|gif|webp|avif)")) {
            throw new IOException("图片文件名无效");
        }
        for (String part : path.substring(0, split).split("/", -1)) {
            if (!part.matches("[\\p{L}\\p{N}_ -][\\p{L}\\p{N}_. -]*") || part.endsWith(".") || part.endsWith(" ")) {
                throw new IOException("图片目录无效");
            }
        }
        File result = new File(root, path).getCanonicalFile();
        if (!result.getPath().startsWith(root.getCanonicalPath() + File.separator)) {
            throw new IOException("图片路径越界");
        }
        return result;
    }

    void saveImage(String path, String base64) throws IOException {
        File file = imageFile(root, path);
        if (base64.length() > MAX_IMAGE / 3 * 4) throw new IOException("图片超过 6 MiB");
        byte[] bytes = Base64.getDecoder().decode(base64);
        if (bytes.length == 0) throw new IOException("图片为空");
        if (!file.getParentFile().isDirectory() && !file.getParentFile().mkdirs()) {
            throw new IOException("无法创建图片目录");
        }
        write(file, bytes);
    }

    String loadImage(String path) throws IOException {
        byte[] bytes = read(imageFile(root, path));
        return bytes == null ? null : Base64.getEncoder().encodeToString(bytes);
    }

    private SecretKey settingsKey() throws GeneralSecurityException, IOException {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (keys.containsAlias(KEY_NAME)) return (SecretKey) keys.getKey(KEY_NAME, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_NAME,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }

    void saveSettings(String settings) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, settingsKey());
        byte[] encrypted = cipher.doFinal(settings.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        if (iv.length != 12) throw new GeneralSecurityException("无法加密本地设置");
        write(new File(root, "settings.bin"), ByteBuffer.allocate(iv.length + encrypted.length)
                .put(iv).put(encrypted).array());
    }

    private String decrypt(byte[] sealed) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, settingsKey(), new GCMParameterSpec(128, sealed, 0, 12));
        return new String(cipher.doFinal(sealed, 12, sealed.length - 12), StandardCharsets.UTF_8);
    }
}
