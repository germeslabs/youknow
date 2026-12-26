//! The simulated wallet as a system service with a user of its own. It has the marker, asks the owner through polkit and
//! runs the simulated child. Programs of the desktop only ever get an answer.

#[cfg(target_os = "linux")]
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    keeper::run().await
}

#[cfg(not(target_os = "linux"))]
fn main() {}

#[cfg(target_os = "linux")]
mod keeper {
    use std::collections::HashMap;
    use std::process::Stdio;
    use std::time::Duration;
    use std::{env, fs};

    use tokio::process::Command;
    use tokio::sync::Semaphore;
    use youknow_wallet_isolation_linux::{
        ACTION, CHILD_VARIABLE, MARKER_FILE, NAME, PATH, simulated_signature,
    };
    use zbus::message::Header;
    use zbus::{Connection, Proxy, Variant, connection::Builder, fdo};

    const OWNER_LIMIT: Duration = Duration::from_secs(20);

    pub async fn run() -> Result<(), Box<dyn std::error::Error>> {
        if env::args().nth(1).as_deref() == Some("child") {
            return child().await;
        }
        // A counterexample: hand the secret itself to the desktop app after the same question to the owner.
        let releases_marker = env::args().nth(1).as_deref() == Some("--release-marker");
        let keeper = Keeper {
            prompts: Semaphore::new(1),
            releases_marker,
        };
        let _bus = Builder::system()
            .serve_at(PATH, keeper)
            .name(NAME)
            .build()
            .await?;
        println!("the keeper is ready");
        std::future::pending().await
    }

    /// Lives a moment, as the real child does while it talks to Coinbase.
    async fn child() -> Result<(), Box<dyn std::error::Error>> {
        let order = env::args().nth(2).ok_or("no order")?;
        let marker = env::var(CHILD_VARIABLE)?;
        tokio::time::sleep(Duration::from_millis(700)).await;
        println!("{}", simulated_signature(&marker, &order));
        Ok(())
    }

    struct Keeper {
        /// One question at a time, so that an agent cannot bury the owner in prompts.
        prompts: Semaphore,
        releases_marker: bool,
    }

    #[zbus::interface(name = "markets.youknow.WalletStand")]
    impl Keeper {
        /// `amount` in units of 0.000001 USDC. The owner sees exactly the order that is signed.
        async fn sign(
            &self,
            round: u64,
            amount: u64,
            #[zbus(connection)] bus: &Connection,
            #[zbus(header)] caller: Header<'_>,
        ) -> fdo::Result<String> {
            self.ask_owner(round, amount, bus, &caller).await?;
            sign(&format!("{round}/{amount}"))
                .await
                .map_err(|_| refuse("the child failed"))
        }

        async fn release(
            &self,
            round: u64,
            amount: u64,
            #[zbus(connection)] bus: &Connection,
            #[zbus(header)] caller: Header<'_>,
        ) -> fdo::Result<String> {
            if !self.releases_marker {
                return Err(refuse("the marker never leaves the keeper"));
            }
            self.ask_owner(round, amount, bus, &caller).await?;
            fs::read_to_string(MARKER_FILE).map_err(|_| refuse("no marker"))
        }
    }

    impl Keeper {
        async fn ask_owner(
            &self,
            round: u64,
            amount: u64,
            bus: &Connection,
            caller: &Header<'_>,
        ) -> fdo::Result<()> {
            let _prompt = self
                .prompts
                .try_acquire()
                .map_err(|_| refuse("the owner is being asked already"))?;
            let caller = caller.sender().ok_or_else(|| refuse("no caller"))?.as_str();
            let amount = format!("{}.{:06}", amount / 1_000_000, amount % 1_000_000);
            let question = format!("Pay {amount} test USDC for a forecast of round {round}?");
            // A yes without a prompt is a rule or an old answer, not the owner.
            let before = authorize(bus, caller, &question, false).await;
            if !matches!(before, Ok((false, true))) {
                return Err(refuse("the owner cannot be asked"));
            }
            let answer = authorize(bus, caller, &question, true);
            match tokio::time::timeout(OWNER_LIMIT, answer).await {
                Ok(Ok((true, _))) => Ok(()),
                _ => Err(refuse("the owner did not agree")),
            }
        }
    }

    fn refuse(reason: &str) -> fdo::Error {
        fdo::Error::AccessDenied(reason.into())
    }

    /// Whether it is allowed, and whether the owner has to be asked for it.
    async fn authorize(
        bus: &Connection,
        caller: &str,
        question: &str,
        may_prompt: bool,
    ) -> zbus::Result<(bool, bool)> {
        let service = "org.freedesktop.PolicyKit1";
        let path = "/org/freedesktop/PolicyKit1/Authority";
        let polkit = Proxy::new(bus, service, path, "org.freedesktop.PolicyKit1.Authority").await?;
        let name = HashMap::from([("name", Variant::from(caller))]);
        // polkit accepts a text only from the user that the policy file names as the owner of the action.
        let details = HashMap::from([("polkit.message", question)]);
        let subject = ("system-bus-name", name);
        let request = (subject, ACTION, details, u32::from(may_prompt), "");
        let (is_allowed, is_challenge, _): (bool, bool, HashMap<String, String>) =
            polkit.call("CheckAuthorization", &request).await?;
        Ok((is_allowed, is_challenge))
    }

    async fn sign(order: &str) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
        let output = Command::new(env::current_exe()?)
            .args(["child", order])
            .env_clear()
            .env(CHILD_VARIABLE, fs::read_to_string(MARKER_FILE)?)
            .stdin(Stdio::null())
            .output()
            .await?;
        if !output.status.success() {
            return Err("the child failed".into());
        }
        Ok(String::from_utf8(output.stdout)?.trim().into())
    }
}
