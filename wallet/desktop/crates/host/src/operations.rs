//! The messages of `wallet/src/ipc/host/protocol.ts`. `wallet/tests/vectors/host-v1.json` keeps both sides equal.

use crate::{credential::has_credential, native::Client};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use youknow_wallet_ipc::{Address, Binding, Name, ProfileState, RequestId, WireError};

pub const HOST_VERSION: u32 = 1;

/// One wallet of the store. Each import makes the next generation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProfileKey {
    pub installation_id: Name,
    pub profile_id: Name,
    pub generation: std::num::NonZeroU32,
}

/// What the service asks for.
#[derive(Debug, PartialEq, Eq, Deserialize)]
#[serde(
    tag = "op",
    content = "payload",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum HostRequest {
    PublishView {
        view: Map<String, Value>,
    },
    ShowWindow {
        view: WindowView,
    },
    Readiness {
        connection_id: Name,
    },
    CredentialState {
        profile_id: Name,
    },
    ImportCredentials {
        profile_id: Name,
    },
    CommitCredentials {
        profile: ProfileKey,
        address: Address,
    },
    EraseCredentials {
        profile: ProfileKey,
    },
    RemoveBindings {
        profile_id: Name,
    },
    /// Read by `Approvals`, which knows every field that the owner is shown.
    RequestApproval(Value),
    WithdrawApprovals(Scope),
    OpenCdp(CdpPurpose),
    CdpExchange {
        cdp_id: CdpId,
        message: Value,
    },
    CloseCdp {
        cdp_id: CdpId,
    },
    AgentSend {
        connection_id: Name,
        message: Map<String, Value>,
    },
    AgentClose {
        connection_id: Name,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WindowView {
    Setup,
    Settings,
}

/// Whose approvals become void.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(
    tag = "scope",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Scope {
    Request { request_id: RequestId },
    Connection { connection_id: Name },
    Profile { profile_id: Name },
    All {},
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "purpose", rename_all = "snake_case", deny_unknown_fields)]
pub enum CdpPurpose {
    ReadAccount {
        profile: ProfileKey,
    },
    /// The whole request once more. It has to equal the approved one.
    Sign {
        request: Value,
    },
}

/// Of one running CLI.
pub type CdpId = RequestId;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialState {
    pub active: Option<StoredProfile>,
    pub staged: Option<ProfileKey>,
    /// The store works, but a part of the active set is missing or damaged. An import replaces it, `erase` deletes it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub is_damaged: bool,
    /// Parts of another import could not be deleted. Nothing uses them, and every call of `state` tries again.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub has_leftovers: bool,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StoredProfile {
    pub profile: ProfileKey,
    pub address: Address,
}

/// What the host tells the service or asks it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(Deserialize))]
#[serde(
    tag = "op",
    content = "payload",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
#[cfg_attr(test, serde(deny_unknown_fields))]
pub enum ServiceRequest {
    Start {
        installation_id: Name,
    },
    AgentOpened {
        connection_id: Name,
        client: Option<Client>,
    },
    AgentMessage {
        connection_id: Name,
        message: Map<String, Value>,
    },
    AgentClosed {
        connection_id: Name,
    },
    Invalidate {
        profile_id: Name,
        reason: InvalidateReason,
    },
    WindowAction {
        profile_id: Name,
        generation: u32,
        action: WindowAction,
    },
    Stop {},
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InvalidateReason {
    Locked,
    UserChanged,
    ProfileChanged,
}

/// A button of the page. None of them is a consent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum WindowAction {
    Import {},
    ChooseAddress { address: Address },
    Reconnect {},
    Disconnect {},
    Delete {},
}

/// What the service has answered.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(untagged)]
pub enum Answer {
    State(StateAnswer),
    Done(Nothing),
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StateAnswer {
    pub state: ProfileState,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Nothing {}

pub enum Incoming {
    Request {
        id: RequestId,
        op: Value,
        request: HostRequest,
    },
    Answer {
        id: RequestId,
        op: String,
        answer: Result<Answer, WireError>,
    },
}

/// `None` for anything that is not exactly a message of this protocol and of this start of the service.
pub fn read(message: Value, binding: &Binding) -> Option<Incoming> {
    let Value::Object(mut fields) = message else {
        return None;
    };
    if fields.remove("v")? != HOST_VERSION || fields.remove("binding")? != binding.as_str() {
        return None;
    }
    let id = serde_json::from_value(fields.remove("id")?).ok()?;
    if let Some(is_ok) = fields.remove("ok") {
        let Value::String(op) = fields.remove("op")? else {
            return None;
        };
        let value = fields.remove(if is_ok.as_bool()? { "result" } else { "error" })?;
        if !fields.is_empty() {
            return None;
        }
        let answer = if is_ok == true {
            Ok(serde_json::from_value(value).ok()?)
        } else {
            Err(serde_json::from_value(value).ok()?)
        };
        return Some(Incoming::Answer { id, op, answer });
    }
    let op = fields.get("op")?.clone();
    let request = serde_json::from_value(Value::Object(fields)).ok()?;
    if let HostRequest::CdpExchange { message, .. } = &request
        && (message["jsonrpc"] != "2.0" || has_credential(message))
    {
        return None;
    }
    Some(Incoming::Request { id, op, request })
}

pub fn write_request(id: &RequestId, binding: &Binding, request: &ServiceRequest) -> Value {
    let mut message = json!(request);
    message["v"] = json!(HOST_VERSION);
    message["id"] = json!(id);
    message["binding"] = json!(binding);
    message
}

pub fn write_answer(
    id: &RequestId,
    binding: &Binding,
    op: &Value,
    answer: Result<Value, WireError>,
) -> Value {
    let head = json!({ "v": HOST_VERSION, "id": id, "binding": binding, "op": op });
    let (is_ok, name, value) = match answer {
        Ok(result) => (true, "result", result),
        Err(error) => (false, "error", json!(error)),
    };
    let mut message = head;
    message["ok"] = json!(is_ok);
    message[name] = value;
    message
}
