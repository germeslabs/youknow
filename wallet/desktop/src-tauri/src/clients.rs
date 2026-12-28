use serde::Serialize;
use std::sync::{Mutex, PoisonError};
use youknow_wallet_host::{Change, Client, Place, Registration, RegistrationProblem};
use youknow_wallet_ipc::{ErrorCode, Name, RequestId};

type Write = Box<dyn FnOnce() -> Result<(), RegistrationProblem> + Send>;

/// The changes that the page shows now. The page gets an id for each one, so it can choose a change but not make one.
#[derive(Default)]
pub struct Offers(Mutex<Vec<(RequestId, Write)>>);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShownClient {
    client: Client,
    #[serde(flatten)]
    found: Found,
    /// Null when there is no entry of ours to remove.
    removal: Option<ShownRemoval>,
}

#[derive(Debug, Serialize)]
struct ShownRemoval {
    id: RequestId,
    settings: String,
    entry: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
enum Found {
    #[serde(rename_all = "camelCase")]
    Offer {
        id: RequestId,
        settings: String,
        change: Change,
        entry: String,
        direct_wallets: Vec<Place>,
    },
    Problem(RegistrationProblem),
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Written {
    Done,
    /// The page showed an older offer, or this one was already used.
    Stale,
    Problem(RegistrationProblem),
}

impl Offers {
    /// Every offer from before is void.
    pub async fn renew(
        &self,
        registration: &dyn Registration,
        profile_id: &Name,
        launch_profile: &str,
    ) -> Result<Vec<ShownClient>, ErrorCode> {
        self.replace(Vec::new());
        let clients = registration.find(profile_id, launch_profile).await?;
        let mut offers = Vec::new();
        let shown = clients
            .into_iter()
            .map(|one| ShownClient {
                client: one.client,
                found: match one.offer {
                    Ok(offer) => {
                        let id = RequestId::random();
                        offers.push((id.clone(), offer.write));
                        Found::Offer {
                            id,
                            settings: offer.settings,
                            change: offer.change,
                            entry: offer.entry,
                            direct_wallets: offer.direct_wallets,
                        }
                    }
                    Err(problem) => Found::Problem(problem),
                },
                removal: one.removal.map(|removal| {
                    let id = RequestId::random();
                    offers.push((id.clone(), removal.write));
                    ShownRemoval {
                        id,
                        settings: removal.settings,
                        entry: removal.entry,
                    }
                }),
            })
            .collect();
        self.replace(offers);
        Ok(shown)
    }

    /// Works once for each offer. Another client may still be connected with its own.
    pub async fn write(&self, id: &RequestId) -> Result<Written, ErrorCode> {
        let Some(write) = self.take(id) else {
            return Ok(Written::Stale);
        };
        // It can wait for a client that is writing its own settings.
        match tokio::task::spawn_blocking(write).await {
            Ok(Ok(())) => Ok(Written::Done),
            Ok(Err(problem)) => Ok(Written::Problem(problem)),
            Err(_) => Err(ErrorCode::Internal),
        }
    }

    fn replace(&self, offers: Vec<(RequestId, Write)>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = offers;
    }
    fn take(&self, id: &RequestId) -> Option<Write> {
        let mut offers = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let index = offers.iter().position(|(other, _)| other == id)?;
        Some(offers.swap_remove(index).1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    use std::sync::{Arc, Mutex};
    use youknow_wallet_host::{FoundClient, NoRegistration, Offer, Removal, Reply};

    /// Codex can be connected, Claude Code is in the way.
    #[derive(Default)]
    struct Fake {
        written: Arc<Mutex<Vec<String>>>,
        problem: Option<RegistrationProblem>,
    }
    impl Registration for Fake {
        fn find<'a>(&'a self, _: &'a Name, launch: &'a str) -> Reply<'a, Vec<FoundClient>> {
            let entry = format!("--profile {launch}");
            let (written, text, problem) =
                (self.written.clone(), entry.clone(), self.problem.clone());
            let offer = Offer {
                settings: "/home/a/.codex/config.toml".into(),
                change: Change::Add,
                entry,
                direct_wallets: vec![Place {
                    server: "cdp".into(),
                    project: None,
                }],
                write: Box::new(move || match problem {
                    Some(problem) => Err(problem),
                    None => {
                        written.lock().unwrap().push(text);
                        Ok(())
                    }
                }),
            };
            let removed = self.written.clone();
            let removal = Removal {
                settings: "/home/a/.claude.json".into(),
                entry: "--profile old".into(),
                write: Box::new(move || {
                    removed.lock().unwrap().push("removed".into());
                    Ok(())
                }),
            };
            let codex = FoundClient {
                client: Client::Codex,
                offer: Ok(offer),
                removal: None,
            };
            let claude = FoundClient {
                client: Client::ClaudeCode,
                offer: Err(taken()),
                removal: Some(removal),
            };
            Box::pin(async { Ok(vec![codex, claude]) })
        }
        fn remove<'a>(&'a self, _: &'a Name) -> Reply<'a, ()> {
            Box::pin(async { Ok(()) })
        }
    }
    fn taken() -> RegistrationProblem {
        RegistrationProblem {
            reason: "the name is taken".into(),
            places: vec![Place {
                server: "youknow".into(),
                project: Some("/home/a/shop".into()),
            }],
        }
    }
    async fn shown(offers: &Offers, fake: &Fake) -> (Value, RequestId) {
        let buyer = Name::try_from("buyer".to_owned()).unwrap();
        let clients = offers.renew(fake, &buyer, "a-buyer").await.unwrap();
        let shown = serde_json::to_value(clients).unwrap();
        let id = serde_json::from_value(shown[0]["offer"]["id"].clone()).unwrap();
        (shown, id)
    }

    #[tokio::test]
    async fn writes_only_the_offer_that_was_chosen_and_only_once() {
        let (offers, fake) = (Offers::default(), Fake::default());
        let (page, id) = shown(&offers, &fake).await;
        // `tests/desktop/clients.test.tsx` reads the same answer.
        assert_eq!(
            page,
            json!([
                { "client": "codex", "offer": {
                    "id": id.as_str(),
                    "settings": "/home/a/.codex/config.toml",
                    "change": "add",
                    "entry": "--profile a-buyer",
                    "directWallets": [{ "server": "cdp", "project": null }],
                }, "removal": null },
                { "client": "claude-code", "problem": {
                    "reason": "the name is taken",
                    "places": [{ "server": "youknow", "project": "/home/a/shop" }],
                }, "removal": {
                    "id": page[1]["removal"]["id"],
                    "settings": "/home/a/.claude.json",
                    "entry": "--profile old",
                } },
            ])
        );
        assert!(fake.written.lock().unwrap().is_empty());

        assert_eq!(offers.write(&RequestId::random()).await, Ok(Written::Stale));
        assert_eq!(offers.write(&id).await, Ok(Written::Done));
        assert_eq!(offers.write(&id).await, Ok(Written::Stale));
        assert_eq!(*fake.written.lock().unwrap(), ["--profile a-buyer"]);

        let removal = serde_json::from_value(page[1]["removal"]["id"].clone()).unwrap();
        assert_eq!(offers.write(&removal).await, Ok(Written::Done));
        assert_eq!(offers.write(&removal).await, Ok(Written::Stale));
        assert_eq!(fake.written.lock().unwrap()[1], "removed");
    }

    #[tokio::test]
    async fn an_offer_ends_with_the_next_look() {
        let (offers, fake) = (Offers::default(), Fake::default());
        let (_, old) = shown(&offers, &fake).await;
        shown(&offers, &fake).await;
        assert_eq!(offers.write(&old).await, Ok(Written::Stale));
        assert!(fake.written.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn the_page_hears_why_it_did_not_work() {
        let offers = Offers::default();
        let fake = Fake {
            problem: Some(taken()),
            ..Fake::default()
        };
        let (_, id) = shown(&offers, &fake).await;
        let written = offers.write(&id).await.unwrap();
        assert_eq!(written, Written::Problem(taken()));
        assert_eq!(
            serde_json::to_value(&written).unwrap()["problem"]["reason"],
            "the name is taken"
        );
        assert_eq!(serde_json::to_value(Written::Done).unwrap(), "done");
    }

    #[tokio::test]
    async fn a_build_without_registration_does_not_say_that_there_is_no_client() {
        let buyer = Name::try_from("buyer".to_owned()).unwrap();
        let answer = Offers::default().renew(&NoRegistration, &buyer, "a").await;
        assert_eq!(answer.unwrap_err(), ErrorCode::Internal);
    }
}
