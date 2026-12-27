//! Runs `wallet/tests/provider/stub-cdp.mjs` in place of the CLI. Needs Node 26 on the PATH: older ones do not know the
//! permission for the network.

use std::fs;
use std::path::PathBuf;

use serde_json::Value;
use sha2::{Digest, Sha256};
use tempfile::TempDir;
use youknow_wallet_coinbase::{ApiKey, Cli, Release};

pub const KEY: ApiKey<'_> = ApiKey {
    id: b"MARKER-KEY-ID",
    secret: b"MARKER-KEY-SECRET",
};
pub const LIST: &str = r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"cdp_evm_accounts_list","arguments":{}}}"#;

pub struct Installed {
    pub folder: TempDir,
    pub cli: Cli,
}

pub fn install(scenario: &Value) -> Installed {
    let folder = TempDir::new().unwrap();
    let mut release = Release {
        version: "2.0.182".into(),
        files: Default::default(),
    };
    fs::create_dir(folder.path().join("dist")).unwrap();
    for (name, content) in [
        ("package.json", r#"{"type":"module"}"#.to_owned()),
        (
            "dist/index.js",
            include_str!("../../../../../tests/provider/stub-cdp.mjs").to_owned(),
        ),
        ("dist/scenario.json", scenario.to_string()),
    ] {
        fs::write(folder.path().join(name), &content).unwrap();
        let hash = Sha256::digest(&content);
        let hash = hash.iter().map(|byte| format!("{byte:02x}")).collect();
        release.files.insert(name.into(), hash);
    }
    let mut cli = Cli::new(node(), folder.path().to_owned());
    cli.release = release;
    Installed { folder, cli }
}

fn node() -> PathBuf {
    let name = if cfg!(windows) { "node.exe" } else { "node" };
    std::env::split_paths(&std::env::var_os("PATH").unwrap())
        .map(|folder| folder.join(name))
        .find(|path| path.is_file())
        .expect("node is not on the PATH")
}
