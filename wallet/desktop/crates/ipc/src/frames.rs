use serde::Serialize;
use serde_json::Value;
use tokio::io::{AsyncRead, AsyncReadExt};

/// Of the channel to an agent, as in `wallet/src/ipc/frames.ts`.
pub const MAX_AGENT_FRAME: usize = 64 * 1024;
/// Of the channel to the wallet service, as in `wallet/src/ipc/host/protocol.ts`.
pub const MAX_HOST_FRAME: usize = 4 * 1024 * 1024;

/// After any of these the connection has to be closed: the place of the next frame is unknown.
#[derive(Debug, thiserror::Error)]
pub enum FrameError {
    #[error("the frame has a wrong length")]
    Length,
    /// Without the original error, which quotes the text.
    #[error("the frame is not JSON")]
    Json,
    #[error("the connection is closed")]
    Closed,
}

/// The length of the text in 4 bytes, big-endian, and then JSON in UTF-8.
pub fn encode_frame(message: &impl Serialize, limit: usize) -> Result<Vec<u8>, FrameError> {
    let mut frame = vec![0; 4];
    serde_json::to_writer(&mut frame, message).map_err(|_| FrameError::Json)?;
    let length = frame.len() - 4;
    if length > limit {
        return Err(FrameError::Length);
    }
    let length = u32::try_from(length).map_err(|_| FrameError::Length)?;
    frame[..4].copy_from_slice(&length.to_be_bytes());
    Ok(frame)
}

pub async fn read_frame(
    source: &mut (impl AsyncRead + Unpin),
    limit: usize,
) -> Result<Value, FrameError> {
    let length = source.read_u32().await.map_err(|_| FrameError::Closed)?;
    let length = usize::try_from(length).map_err(|_| FrameError::Length)?;
    // Checked before the text arrives, so that nobody can make us reserve gigabytes.
    if length == 0 || length > limit {
        return Err(FrameError::Length);
    }
    let mut text = vec![0; length];
    source
        .read_exact(&mut text)
        .await
        .map_err(|_| FrameError::Closed)?;
    serde_json::from_slice(&text).map_err(|_| FrameError::Json)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    async fn read(bytes: &[u8]) -> Result<Value, FrameError> {
        read_frame(&mut &bytes[..], MAX_AGENT_FRAME).await
    }

    #[tokio::test]
    async fn reads_what_it_writes() {
        let message = json!({ "text": "прогноз" });
        assert_eq!(
            read(&encode_frame(&message, MAX_AGENT_FRAME).unwrap())
                .await
                .unwrap(),
            message
        );
    }

    #[tokio::test]
    async fn refuses_wrong_lengths_before_the_text_arrives() {
        assert!(matches!(read(&[0, 0, 0, 0]).await, Err(FrameError::Length)));
        assert!(matches!(read(&[0, 1, 0, 1]).await, Err(FrameError::Length)));
        assert!(matches!(
            read(&[255, 255, 255, 255]).await,
            Err(FrameError::Length)
        ));
    }

    #[tokio::test]
    async fn refuses_cut_and_broken_text() {
        assert!(matches!(
            read(&[0, 0, 0, 9, b'{']).await,
            Err(FrameError::Closed)
        ));
        assert!(matches!(
            read(&[0, 0, 0, 1, b'{']).await,
            Err(FrameError::Json)
        ));
        assert!(matches!(
            read(&[0, 0, 0, 3, b'"', 0xff, b'"']).await,
            Err(FrameError::Json)
        ));
    }

    #[test]
    fn does_not_write_more_than_the_other_side_reads() {
        assert!(encode_frame(&"x".repeat(MAX_AGENT_FRAME - 2), MAX_AGENT_FRAME).is_ok());
        assert!(matches!(
            encode_frame(&"x".repeat(MAX_AGENT_FRAME - 1), MAX_AGENT_FRAME),
            Err(FrameError::Length)
        ));
    }
}
