/// A PNG snapshot of the whole editor UI, rendered by the webview itself.
/// Unlike OS screenshots this works while the window is covered or on another Space,
/// so an agent (or a developer tool) can always see what the user sees.
#[tauri::command]
async fn ui_snapshot(window: tauri::WebviewWindow) -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        use base64::Engine;
        let (tx, rx) = std::sync::mpsc::channel::<Result<Vec<u8>, String>>();
        window
            .with_webview(move |wv| unsafe {
                use objc2::MainThreadMarker;
                use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
                use objc2_foundation::{NSDictionary, NSError};
                use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};

                let webview: &WKWebView = &*(wv.inner() as *const WKWebView);
                let Some(mtm) = MainThreadMarker::new() else {
                    let _ = tx.send(Err("not on the main thread".into()));
                    return;
                };
                let config = WKSnapshotConfiguration::new(mtm);
                let handler = block2::RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
                    let result = if image.is_null() {
                        Err(if error.is_null() {
                            "snapshot failed".to_string()
                        } else {
                            (*error).localizedDescription().to_string()
                        })
                    } else {
                        (*image)
                            .TIFFRepresentation()
                            .and_then(|tiff| NSBitmapImageRep::imageRepWithData(&tiff))
                            .and_then(|rep| rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()))
                            .map(|png| png.to_vec())
                            .ok_or_else(|| "could not encode the snapshot as PNG".to_string())
                    };
                    let _ = tx.send(result);
                });
                webview.takeSnapshotWithConfiguration_completionHandler(Some(&config), &handler);
            })
            .map_err(|e| e.to_string())?;
        let bytes = tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(std::time::Duration::from_secs(10)))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|_| "snapshot timed out".to_string())??;
        Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = window;
        Err("UI snapshots are only implemented on macOS".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![ui_snapshot])
        .run(tauri::generate_context!())
        .expect("error while running Glasshouse Studio");
}
