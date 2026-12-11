package org.patchatlas.hisab;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.*;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;
import java.io.*;
import java.nio.charset.StandardCharsets;

public class Main extends Activity {
    private ValueCallback<Uri[]> upload;
    private Uri capture;
    private String statement;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        WebView view = new WebView(this);
        setContentView(view);
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setDomStorageEnabled(true);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);
        view.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView web, WebResourceRequest req) {
                WebResourceResponse local = loader.shouldInterceptRequest(req.getUrl());
                return local != null ? local : new WebResourceResponse("text/plain","UTF-8",
                    404,"Unavailable",null,new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView web, WebResourceRequest req) { return true; }
        });
        view.addJavascriptInterface(new Object() {
            // shortcut: the whole backup crosses the bridge as one string, fine for a household ledger; stream it if backups reach hundreds of MB.
            @JavascriptInterface public void saveFile(String name, String text) {
                runOnUiThread(() -> {
                    statement = text;
                    Intent target = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(name.endsWith(".json") ? "application/json" : "text/plain").putExtra(Intent.EXTRA_TITLE,name);
                    startActivityForResult(target,2);
                });
            }
        },"HisabAndroid");
        view.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView web, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (upload != null) upload.onReceiveValue(null);
                upload = callback;
                if (!String.join(",", params.getAcceptTypes()).contains("image")) {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"),1);
                    return true;
                }
                Intent gallery = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
                Intent chooser = Intent.createChooser(gallery,"Choose a bill");
                File dir = new File(getCacheDir(),"camera");
                dir.mkdirs();
                capture = FileProvider.getUriForFile(Main.this,"org.patchatlas.hisab.files",new File(dir,"bill.jpg"));
                Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT,capture)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS,new Intent[]{camera});
                startActivityForResult(chooser,1);
                return true;
            }
        });
        view.loadUrl("https://appassets.androidplatform.net/assets/index.html");
    }
    @Override protected void onActivityResult(int code,int result,Intent data) {
        super.onActivityResult(code,result,data);
        if(code==1 && upload!=null) {
            Uri chosen = data!=null && data.getData()!=null ? data.getData() : capture;
            upload.onReceiveValue(result==RESULT_OK && chosen!=null ? new Uri[]{chosen} : null);
            upload=null;
        }
        if(code==2 && result==RESULT_OK && data!=null && data.getData()!=null && statement!=null) {
            try(OutputStream stream=getContentResolver().openOutputStream(data.getData())) {
                if(stream!=null) stream.write(statement.getBytes(StandardCharsets.UTF_8));
            } catch(IOException problem) {Toast.makeText(this,"Could not save the file",Toast.LENGTH_LONG).show();}
        }
        statement=null;
    }
}