use std::path::PathBuf;

use youknow_wallet_host::{
    Change as Shown, Client as HostClient, FoundClient, Offer, Place as ShownPlace, Registration,
    RegistrationProblem, Removal, Reply,
};
use youknow_wallet_ipc::{ErrorCode, Name};

use crate::{
    Access, Change, Client, Installation, Launch, Locations, Place, Plan, Problem, Registrations,
    Scope, find,
};

/// What the page "Agents" of the window and the deletion of a wallet work with. The app gives the places, so a test never
/// touches the settings of the person who runs it.
#[derive(Clone)]
pub struct ClientSettings {
    pub registrations: Registrations,
    pub locations: Locations,
    /// The installed server for agents.
    pub server: PathBuf,
    /// See [`Launch::new`].
    pub private: Vec<PathBuf>,
}

impl ClientSettings {
    fn look(&self, profile_id: &Name, launch_profile: &str) -> Vec<FoundClient> {
        Client::ALL
            .into_iter()
            .filter_map(|client| find(client, &self.locations))
            .map(|installation| {
                let offer = self.offer(&installation, profile_id, launch_profile);
                let (offer, removal) = match (offer, self.registrations.plan_removal(&installation))
                {
                    (offer, Ok(plan)) => (offer, plan.map(|plan| self.removal(plan))),
                    // The entry is ours with a change by hand, which says more than that the name is taken.
                    (Err(Problem::NameTaken(_)), Err(problem)) => (Err(problem), None),
                    (offer, Err(_)) => (offer, None),
                };
                FoundClient {
                    client: match installation.client {
                        Client::Codex => HostClient::Codex,
                        Client::ClaudeCode => HostClient::ClaudeCode,
                    },
                    offer: offer.map_err(shown),
                    removal,
                }
            })
            .collect()
    }

    fn removal(&self, plan: Plan) -> Removal {
        let registrations = self.registrations.clone();
        Removal {
            settings: plan.settings().display().to_string(),
            entry: plan.preview(),
            write: Box::new(move || registrations.unregister(plan).map_err(shown)),
        }
    }

    fn offer(
        &self,
        installation: &Installation,
        profile_id: &Name,
        launch_profile: &str,
    ) -> Result<Offer, Problem> {
        let private: Vec<_> = self.private.iter().map(PathBuf::as_path).collect();
        let launch = Launch::new(&self.server, launch_profile, &private)?;
        let plan = self.registrations.plan(installation, &launch)?;
        let (registrations, profile_id) = (self.registrations.clone(), profile_id.clone());
        Ok(Offer {
            settings: plan.settings().display().to_string(),
            change: match plan.change() {
                Change::Add => Shown::Add,
                Change::Update => Shown::Update,
                // A registration never removes.
                Change::Nothing | Change::Remove => Shown::Nothing,
            },
            entry: plan.preview(),
            direct_wallets: match plan.access() {
                Access::NoDirectAccessFound => Vec::new(),
                Access::PublicReadsOnly(places) => places.into_iter().map(place).collect(),
            },
            write: Box::new(move || registrations.register(&profile_id, plan).map_err(shown)),
        })
    }
}

fn place(place: Place) -> ShownPlace {
    ShownPlace {
        server: place.server,
        project: match place.scope {
            Scope::User => None,
            Scope::Project(folder) => Some(folder),
        },
    }
}

fn shown(problem: Problem) -> RegistrationProblem {
    RegistrationProblem {
        reason: problem.to_string(),
        places: match problem {
            Problem::NameTaken(one) | Problem::Altered(one) => vec![place(one)],
            Problem::AlreadyConnected(places) => places.into_iter().map(place).collect(),
            _ => Vec::new(),
        },
    }
}

impl Registration for ClientSettings {
    fn find<'a>(
        &'a self,
        profile_id: &'a Name,
        launch_profile: &'a str,
    ) -> Reply<'a, Vec<FoundClient>> {
        let (this, profile_id) = (self.clone(), profile_id.clone());
        let launch_profile = launch_profile.to_owned();
        // It starts the clients to ask for their version.
        Box::pin(async move {
            tokio::task::spawn_blocking(move || this.look(&profile_id, &launch_profile))
                .await
                .map_err(|_| ErrorCode::Internal)
        })
    }

    fn remove<'a>(&'a self, profile_id: &'a Name) -> Reply<'a, ()> {
        let (registrations, profile_id) = (self.registrations.clone(), profile_id.clone());
        Box::pin(async move {
            tokio::task::spawn_blocking(move || registrations.remove_all(&profile_id))
                .await
                .map_err(|_| ErrorCode::Internal)?
                // The wallet stays off and the owner can repeat it. Which file is in the way is not for the service.
                .map_err(|_| ErrorCode::DeletePending)
        })
    }
}
