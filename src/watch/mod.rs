mod channel;
mod invite;
mod playback;

use channel::Channel;
use playback::{Clock, Playback};
use serde::{Deserialize, Serialize};
use std::{
    net::Ipv4Addr,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};
use tokio::{
    net::{TcpListener, TcpStream},
    sync::{Mutex, watch},
    task::{JoinHandle, JoinSet},
    time::{interval, sleep, timeout},
};

const PORT: u16 = 41786;
const MAX_CONNECTIONS: usize = 16;
const TICK: Duration = Duration::from_millis(650);
const DEADLINE: Duration = Duration::from_secs(7);

#[derive(Default)]
pub struct Rooms {
    session: Mutex<Option<Session>>,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Command {
    Host { address: String, password: String },
    Join { code: String, password: String },
    Publish { state: Option<Playback> },
    Status,
    Leave,
}

#[derive(Serialize)]
pub struct Status {
    role: &'static str,
    address: Option<Ipv4Addr>,
    code: Option<String>,
    guests: usize,
    playback: Option<Playback>,
    disconnected: bool,
}

enum Session {
    Host {
        code: String,
        playback: watch::Sender<Option<Arc<Clock>>>,
        guests: Arc<AtomicUsize>,
        worker: JoinHandle<()>,
    },
    Guest {
        playback: watch::Receiver<Option<Playback>>,
        worker: JoinHandle<()>,
    },
}

impl Session {
    fn worker(&mut self) -> &mut JoinHandle<()> {
        match self {
            Self::Host { worker, .. } | Self::Guest { worker, .. } => worker,
        }
    }

    async fn stop(&mut self) {
        let worker = self.worker();
        worker.abort();
        let _ = worker.await;
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.worker().abort();
    }
}

impl Rooms {
    pub async fn execute(&self, command: Command) -> Result<Status, String> {
        let mut session = self.session.lock().await;
        let suggest_address = matches!(command, Command::Status);
        match command {
            Command::Host { address, password } => {
                if session.is_some() {
                    return Err("Сначала выйдите из текущей комнаты.".into());
                }
                check_password(&password)?;
                let address = address
                    .trim()
                    .parse::<Ipv4Addr>()
                    .ok()
                    .filter(|ip| invite::usable(*ip))
                    .ok_or("Введите IPv4-адрес, доступный гостям.")?;
                let mut entropy = [0; 4];
                getrandom::fill(&mut entropy).map_err(|_| "Не удалось создать код.")?;
                let code = invite::encode(address, u32::from_ne_bytes(entropy));
                let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, PORT))
                    .await
                    .map_err(|_| "Не удалось запустить комнату. Проверьте порт TCP 41786.")?;
                let (playback, receiver) = watch::channel(None);
                let guests = Arc::new(AtomicUsize::new(0));
                let worker = tokio::spawn(host(
                    listener,
                    code.clone(),
                    password,
                    receiver,
                    guests.clone(),
                ));
                *session = Some(Session::Host {
                    code,
                    playback,
                    guests,
                    worker,
                });
            }
            Command::Join { code, password } => {
                if session.is_some() {
                    return Err("Сначала выйдите из текущей комнаты.".into());
                }
                check_password(&password)?;
                let (code, address) = invite::decode(&code).ok_or("Введите код из 10 символов.")?;
                let channel = timeout(DEADLINE, async {
                    let stream = TcpStream::connect((address, PORT))
                        .await
                        .map_err(|_| "Не удалось подключиться к компьютеру ведущего.")?;
                    Channel::authenticate(stream, &code, &password, false)
                        .await
                        .map_err(|_| "Комната закрыта либо код или пароль не подошёл.")
                })
                .await
                .map_err(|_| "Ведущий не ответил. Проверьте адрес, сеть и порт TCP 41786.")??;
                let (sender, playback) = watch::channel(None);
                let worker = tokio::spawn(follow(channel, sender));
                *session = Some(Session::Guest { playback, worker });
            }
            Command::Publish { state } => {
                let Some(Session::Host { playback, .. }) = &*session else {
                    return Err("Только ведущий управляет комнатой.".into());
                };
                if state.as_ref().is_some_and(|state| !state.valid()) {
                    return Err("Некорректное состояние просмотра.".into());
                }
                playback.send_replace(state.map(|state| Arc::new(Clock::new(state))));
            }
            Command::Status => {}
            Command::Leave => {
                if let Some(mut previous) = session.take() {
                    previous.stop().await;
                }
            }
        }
        Ok(status(session.as_ref(), suggest_address))
    }
}

fn status(session: Option<&Session>, suggest_address: bool) -> Status {
    let mut status = Status {
        role: "idle",
        address: None,
        code: None,
        guests: 0,
        playback: None,
        disconnected: false,
    };
    match session {
        Some(Session::Host {
            code,
            playback,
            guests,
            worker,
        }) => {
            status.role = "host";
            status.code = Some(code.clone());
            status.guests = guests.load(Ordering::Relaxed);
            status.playback = playback.borrow().as_ref().map(|state| state.snapshot());
            status.disconnected = worker.is_finished();
        }
        Some(Session::Guest { playback, worker }) => {
            status.role = "guest";
            status.playback = playback.borrow().clone();
            status.disconnected = worker.is_finished();
        }
        None if suggest_address => {
            status.address = invite::default_address();
        }
        None => {}
    }
    status
}

fn check_password(value: &str) -> Result<(), String> {
    if value.trim().chars().count() < 6 || value.len() > 128 {
        return Err("Пароль должен содержать минимум 6 символов и занимать до 128 байт.".into());
    }
    Ok(())
}

async fn host(
    listener: TcpListener,
    code: String,
    password: String,
    playback: watch::Receiver<Option<Arc<Clock>>>,
    guests: Arc<AtomicUsize>,
) {
    let mut connections = JoinSet::new();
    loop {
        tokio::select! {
            _ = connections.join_next(), if !connections.is_empty() => {}
            incoming = listener.accept(), if connections.len() < MAX_CONNECTIONS => {
                let Ok((socket, _)) = incoming else { break; };
                let (code, password, state, guests) = (code.clone(), password.clone(), playback.clone(), guests.clone());
                connections.spawn(async move {
                    match timeout(DEADLINE, Channel::authenticate(socket, &code, &password, true)).await {
                        Ok(Ok(channel)) => serve_guest(channel, state, guests).await,
                        _ => sleep(Duration::from_secs(1)).await,
                    }
                });
            }
        }
    }
}

struct GuestCount(Arc<AtomicUsize>);

impl Drop for GuestCount {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

async fn serve_guest(
    mut channel: Channel,
    playback: watch::Receiver<Option<Arc<Clock>>>,
    guests: Arc<AtomicUsize>,
) {
    guests.fetch_add(1, Ordering::Relaxed);
    let _count = GuestCount(guests);
    let mut ticks = interval(TICK);
    loop {
        tokio::select! {
            _ = channel.closed() => { break; }
            _ = ticks.tick() => {
                let state = playback.borrow().as_ref().map(|state| state.snapshot());
                let Ok(bytes) = serde_json::to_vec(&state) else { break; };
                if !matches!(timeout(DEADLINE, channel.send(&bytes)).await, Ok(Ok(()))) { break; }
            }
        }
    }
}

async fn follow(mut channel: Channel, playback: watch::Sender<Option<Playback>>) {
    while let Ok(Ok(bytes)) = timeout(DEADLINE, channel.receive()).await {
        let Ok(state) = serde_json::from_slice::<Option<Playback>>(&bytes) else {
            break;
        };
        if state.as_ref().is_some_and(|value| !value.valid()) {
            break;
        }
        playback.send_replace(state);
    }
    playback.send_replace(None);
}
