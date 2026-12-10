use chacha20poly1305::{ChaCha20Poly1305, KeyInit, Nonce, aead::Aead};
use spake2::{Ed25519Group, Identity, Password, Spake2};
use std::io;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
};

type Cipher = ChaCha20Poly1305;
const GUEST: u8 = 0;
const HOST: u8 = 1;
const HANDSHAKE: &[u8] = b"Kadr watch v1";
const MAX_FRAME: usize = 2048;

pub struct Channel {
    socket: TcpStream,
    cipher: Cipher,
    outbound: u64,
    inbound: u64,
    role: u8,
}

impl Channel {
    pub async fn authenticate(
        mut socket: TcpStream,
        code: &str,
        password: &str,
        host: bool,
    ) -> io::Result<Self> {
        socket.set_nodelay(true)?;
        let identity_guest = Identity::new(b"Kadr guest v1");
        let identity_host = Identity::new(format!("Kadr room v1 {code}").as_bytes());
        let password = Password::new(password.as_bytes());
        let (exchange, outbound) = if host {
            Spake2::<Ed25519Group>::start_b(&password, &identity_guest, &identity_host)
        } else {
            Spake2::<Ed25519Group>::start_a(&password, &identity_guest, &identity_host)
        };
        socket.write_all(&outbound).await?;
        let mut inbound = [0; 33];
        socket.read_exact(&mut inbound).await?;
        let key = exchange.finish(&inbound).map_err(|_| bad_data())?;
        let cipher = Cipher::new_from_slice(&key).map_err(|_| bad_data())?;
        let mut channel = Self {
            socket,
            cipher,
            outbound: 0,
            inbound: 0,
            role: if host { HOST } else { GUEST },
        };
        if host {
            if channel.receive().await? != HANDSHAKE {
                return Err(bad_data());
            }
            channel.send(HANDSHAKE).await?;
        } else {
            channel.send(HANDSHAKE).await?;
            if channel.receive().await? != HANDSHAKE {
                return Err(bad_data());
            }
        }
        Ok(channel)
    }

    pub async fn send(&mut self, data: &[u8]) -> io::Result<()> {
        let nonce = next_nonce(self.role, &mut self.outbound)?;
        let packet = self.cipher.encrypt(&nonce, data).map_err(|_| bad_data())?;
        if packet.len() > MAX_FRAME {
            return Err(bad_data());
        }
        self.socket.write_u16(packet.len() as u16).await?;
        self.socket.write_all(&packet).await
    }

    pub async fn receive(&mut self) -> io::Result<Vec<u8>> {
        let length = usize::from(self.socket.read_u16().await?);
        if !(16..=MAX_FRAME).contains(&length) {
            return Err(bad_data());
        }
        let mut packet = vec![0; length];
        self.socket.read_exact(&mut packet).await?;
        let nonce = next_nonce(self.role ^ 1, &mut self.inbound)?;
        self.cipher
            .decrypt(&nonce, packet.as_ref())
            .map_err(|_| bad_data())
    }

    pub async fn closed(&mut self) {
        let _ = self.socket.read_u8().await;
    }
}

fn next_nonce(role: u8, counter: &mut u64) -> io::Result<Nonce> {
    let mut bytes = [0; 12];
    bytes[0] = role;
    bytes[4..].copy_from_slice(&counter.to_be_bytes());
    *counter = counter.checked_add(1).ok_or_else(bad_data)?;
    Ok(bytes.into())
}

fn bad_data() -> io::Error {
    io::ErrorKind::InvalidData.into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::{net::TcpListener, time::timeout};

    #[tokio::test]
    async fn encrypted_playback_and_bad_invitation() -> io::Result<()> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let address = listener.local_addr()?;
        let peer = tokio::spawn(async move {
            let (socket, _) = listener.accept().await?;
            let mut channel =
                Channel::authenticate(socket, "0123456789", "correct pass", true).await?;
            channel.send(b"paused at 68.5").await?;
            let (socket, _) = listener.accept().await?;
            assert!(
                Channel::authenticate(socket, "0123456789", "correct pass", true)
                    .await
                    .is_err()
            );
            Ok::<_, io::Error>(())
        });
        let stream = TcpStream::connect(address).await?;
        let mut channel =
            Channel::authenticate(stream, "0123456789", "correct pass", false).await?;
        assert_eq!(channel.receive().await?, b"paused at 68.5");
        let stream = TcpStream::connect(address).await?;
        assert!(
            Channel::authenticate(stream, "0123456789", "wrong pass", false)
                .await
                .is_err()
        );
        timeout(std::time::Duration::from_secs(3), peer).await???;
        Ok(())
    }
}
