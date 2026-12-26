//! `youknow-wallet-agent --profile <value>`: what W17 registers in Codex and Claude Code.
//!
//! It runs `runtime/agent.js` with the Node of the same installation. Nothing else on the computer decides what runs: no
//! `PATH`, no `NODE_OPTIONS` or other variable of the client, no global Node. The arguments go to the script, which
//! accepts only `--profile`. Stdin and stdout belong to MCP, so this program writes only to stderr.

use std::{
    env, io,
    path::{Path, PathBuf},
    process::{Command, ExitCode},
};

/// The only variables that the server gets: where the home folder is, and what Windows needs to open a connection.
const PASSED_ON: [&str; 3] = ["HOME", "USERPROFILE", "SystemRoot"];

fn main() -> ExitCode {
    match runtime().and_then(|runtime| run(server(&runtime))) {
        Ok(code) => code,
        Err(error) => {
            eprintln!("YouKnow Wallet is not installed correctly: {error}");
            ExitCode::FAILURE
        }
    }
}

/// Where Tauri puts `runtime/`, seen from this program. The same as `resource_dir()` in the app.
fn runtime() -> io::Result<PathBuf> {
    // Without links, so that a link to this program does not lead to another folder.
    let program = env::current_exe()?.canonicalize()?;
    let folder = program
        .parent()
        .ok_or_else(|| io::Error::other("it has no folder"))?;
    let resources = if cfg!(target_os = "macos") {
        "../Resources"
    } else if cfg!(windows) {
        "."
    } else {
        "../lib/YouKnow Wallet"
    };
    let runtime = folder.join(resources).join("runtime").canonicalize()?;
    Ok(plain(runtime))
}

/// Windows returns `\\?\C:\...`, which Node does not match with its own paths.
fn plain(path: PathBuf) -> PathBuf {
    match path.to_str().and_then(|text| text.strip_prefix(r"\\?\")) {
        Some(rest) if rest.as_bytes().get(1) == Some(&b':') => PathBuf::from(rest),
        _ => path,
    }
}

fn server(runtime: &Path) -> Command {
    let mut command = Command::new(runtime.join(if cfg!(windows) { "node.exe" } else { "node" }));
    command
        // Node lets the server use the network and read its own files. It cannot read another file, write one or start a
        // program. A second lock behind the import boundaries of `tooling/boundaries.ts`.
        .args([
            "--permission",
            "--allow-net",
            "--disable-warning=ExperimentalWarning",
            // Otherwise another program can open the debugger of Node with a signal.
            "--disable-sigusr1",
        ])
        .arg({
            let mut allowed = std::ffi::OsString::from("--allow-fs-read=");
            allowed.push(runtime);
            allowed
        })
        .arg(runtime.join("agent.js"))
        .args(env::args_os().skip(1))
        .current_dir(runtime)
        .env_clear()
        .envs(
            PASSED_ON
                .iter()
                .filter_map(|name| Some((name, env::var_os(name)?))),
        );
    command
}

/// This process becomes the server, so the client stops the server itself.
#[cfg(unix)]
fn run(mut command: Command) -> io::Result<ExitCode> {
    use std::os::unix::process::CommandExt;
    Err(command.exec())
}

/// Windows cannot replace a process. The job ends the server together with this program, also when a client or the
/// installer kills it.
#[cfg(windows)]
fn run(mut command: Command) -> io::Result<ExitCode> {
    let mut limits = win32job::ExtendedLimitInfo::new();
    limits.limit_kill_on_job_close();
    let job = win32job::Job::create_with_limit_info(&limits).map_err(io::Error::other)?;
    job.assign_current_process().map_err(io::Error::other)?;
    // Closing the job ends this process at once, before it can show an error or pass on a code. So Windows closes it at the
    // end of the process.
    std::mem::forget(job);
    let status = command.status()?;
    Ok(ExitCode::from(
        status
            .code()
            .and_then(|code| u8::try_from(code).ok())
            .unwrap_or(1),
    ))
}
