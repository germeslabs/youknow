use crate::WINDOW;
use rfd::{AsyncFileDialog, AsyncMessageDialog};
use std::{path::PathBuf, pin::Pin};
use tauri::{AppHandle, Manager, Runtime};
use tokio::sync::oneshot;
use youknow_wallet_import::native::{Dialogs, Wanted};

/// The windows of the system in which the owner chooses key files. They are opened from here and not by a Tauri plugin,
/// so the page has no command for them.
pub struct SystemDialogs<R: Runtime>(pub AppHandle<R>);

impl<R: Runtime> Dialogs for SystemDialogs<R> {
    fn choose(&self, wanted: Wanted) -> Pin<Box<dyn Future<Output = Option<PathBuf>> + Send + '_>> {
        let (chosen, answer) = oneshot::channel();
        let app = self.0.clone();
        // macOS and GTK open a window only on this thread. Without an answer it counts as closed.
        let _ = self.0.run_on_main_thread(move || {
            let mut dialog = AsyncFileDialog::new().set_title(match wanted {
                Wanted::KeyFile => {
                    "Choose the Secret API Key file from Coinbase, or your buyer file"
                }
                Wanted::WalletSecretFile => "Choose the Wallet Secret file of the same project",
            });
            if let Some(window) = app.get_webview_window(WINDOW) {
                dialog = dialog.set_parent(&window);
            }
            let file = dialog.pick_file();
            tauri::async_runtime::spawn(async move {
                let _ = chosen.send(file.await.map(|file| file.path().to_owned()));
            });
        });
        Box::pin(async { answer.await.ok().flatten() })
    }

    fn tell(&self, text: String) {
        let app = self.0.clone();
        let _ = self.0.run_on_main_thread(move || {
            let mut dialog = AsyncMessageDialog::new()
                .set_title("YouKnow Wallet")
                .set_description(text);
            if let Some(window) = app.get_webview_window(WINDOW) {
                dialog = dialog.set_parent(&window);
            }
            tauri::async_runtime::spawn(dialog.show());
        });
    }
}
