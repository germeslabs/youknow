use crate::launch::{Launch, SERVER_NAME};

/// Where a server is registered. For the window of the owner: a project path is private.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Place {
    pub server: String,
    pub scope: Scope,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Scope {
    /// All projects of the user. This is where YouKnow is registered.
    User,
    /// One project in the settings file of Claude Code. It wins over the user scope there.
    Project(String),
}

/// A server in the settings of a client. It has no `Debug` on purpose: arguments and addresses can contain keys.
pub(crate) struct Entry {
    pub place: Place,
    pub command: Option<String>,
    pub args: Vec<String>,
    pub url: Option<String>,
    /// Only the names of the variables, their values are never kept.
    pub variables: Vec<String>,
    /// Something besides the command and its arguments changes what is started, or we do not know that it does not.
    pub altered: bool,
    /// A default added after this entry was registered. It does not change the identity of the launch.
    pub needs_update: bool,
}

pub(crate) enum Kind {
    /// Starts exactly this launch.
    Launches,
    /// Another connection to the market, local or remote.
    OtherYouKnow,
    /// Gives the agent the wallet itself, past the checks of the local service.
    DirectCdp,
    Unrelated,
}

impl Entry {
    pub fn is_ours_by_name(&self) -> bool {
        self.place.server == SERVER_NAME && self.place.scope == Scope::User
    }

    pub fn starts(&self, launch: &Launch) -> bool {
        !self.altered
            && self.command.as_deref() == Some(launch.command())
            && self.args == launch.args()
    }

    /// Still our program for this profile, whatever else was added.
    pub fn reaches(&self, launch: &Launch) -> bool {
        self.command.as_deref() == Some(launch.command())
            && launch
                .args()
                .iter()
                .all(|arg| self.args.iter().any(|given| given == arg))
    }

    pub fn kind(&self, launch: &Launch) -> Kind {
        if self.starts(launch) {
            Kind::Launches
        } else if self.is_direct_cdp() {
            Kind::DirectCdp
        } else if self.is_youknow(launch) {
            Kind::OtherYouKnow
        } else {
            Kind::Unrelated
        }
    }

    fn words(&self) -> impl Iterator<Item = String> {
        self.command
            .iter()
            .chain(&self.args)
            .chain(&self.url)
            .map(|word| word.to_lowercase())
    }

    fn is_youknow(&self, launch: &Launch) -> bool {
        // A project entry with our name hides ours in that project, whatever it starts.
        self.place.server == SERVER_NAME
            || self.command.as_deref().map(stem) == Some(stem(launch.command()))
            || self.words().any(|word| word.contains("youknow.markets"))
    }

    fn is_direct_cdp(&self) -> bool {
        // `cdp mcp`, also inside `sh -c "cdp mcp"`. Without `mcp`, `cdp` is often the DevTools protocol of Chrome.
        let words = self.words().collect::<Vec<_>>();
        let parts = || words.iter().flat_map(|word| word.split_whitespace());
        words.iter().any(|word| {
            word.contains("@coinbase/cdp")
                || word.contains("cdp-cli")
                || word.contains("cdp.coinbase.com")
        }) || (words
            .iter()
            .map(String::as_str)
            .chain(parts())
            .any(|part| stem(part) == "cdp")
            && parts().any(|part| part == "mcp"))
            || self.variables.iter().any(|name| {
                ["CDP_API_KEY", "CDP_KEY", "CDP_WALLET_SECRET"]
                    .iter()
                    .any(|prefix| name.to_uppercase().starts_with(prefix))
            })
    }
}

/// The name of a program without its folder and extension. Both separators count on every system.
fn stem(command: &str) -> String {
    let name = command.rsplit(['/', '\\']).next().unwrap_or(command);
    let name = name.to_lowercase();
    [".exe", ".cmd", ".bat", ".ps1"]
        .iter()
        .find_map(|extension| name.strip_suffix(extension))
        .unwrap_or(&name)
        .to_owned()
}
