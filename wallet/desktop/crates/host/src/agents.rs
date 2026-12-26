use crate::{
    channel::{Service, send_frames},
    operations::{Scope, ServiceRequest},
};
use serde_json::Value;
use std::sync::Arc;
use tokio::sync::Semaphore;
use tokio_util::sync::CancellationToken;
use youknow_wallet_ipc::{Listener, MAX_AGENT_FRAME, Name, Peer, read_frame};

const MAX_AGENTS: usize = 32;

/// Accepts agents also while the service starts. They are closed then, and the agent tries again with its next call.
pub async fn listen(listener: Listener, service: &Arc<Service>) {
    let places = Arc::new(Semaphore::new(MAX_AGENTS));
    loop {
        let peer = listener.accept().await;
        let Ok(place) = Arc::clone(&places).try_acquire_owned() else {
            continue;
        };
        let service = Arc::clone(service);
        tokio::spawn(async move {
            serve(peer, &service).await;
            drop(place);
        });
    }
}

/// Passes frames on in both directions. What they say is the business of the service.
async fn serve(peer: Peer, service: &Service) {
    let Some(channel) = service.channel() else {
        return;
    };
    let Ok(client) = service.native.platform.identify(&peer) else {
        return;
    };
    let connection_id = Name::random();
    let (mut incoming, outgoing) = peer.split();
    let closed = CancellationToken::new();
    let queue = channel.add_agent(&connection_id, client);
    let sending = tokio::spawn(send_frames(outgoing, queue, closed.clone().drop_guard()));

    let mut request = ServiceRequest::AgentOpened {
        connection_id: connection_id.clone(),
        client,
    };
    // One message at a time: an agent cannot send faster than the service reads.
    while channel.ask(request).await.is_ok() {
        let message = tokio::select! {
            biased;
            () = channel.closed.cancelled() => break,
            () = closed.cancelled() => break,
            message = read_frame(&mut incoming, MAX_AGENT_FRAME) => message,
        };
        let Ok(Value::Object(message)) = message else {
            break;
        };
        request = ServiceRequest::AgentMessage {
            connection_id: connection_id.clone(),
            message,
        };
    }

    drop(incoming);
    channel.remove_agent(&connection_id);
    service.native.approvals.withdraw(Scope::Connection {
        connection_id: connection_id.clone(),
    });
    // Also when the service has closed it, so that both forget it. After the end of the service it changes nothing.
    let _ = channel
        .ask(ServiceRequest::AgentClosed { connection_id })
        .await;
    // The last answers still go out.
    let _ = sending.await;
}
