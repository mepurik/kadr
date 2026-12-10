mod exe_version;
mod install;
mod release;

use semver::Version;
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tokio::sync::Mutex;

const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

pub struct Updater {
    executable: Option<PathBuf>,
    client: reqwest::Client,
    current: Version,
    automatic: AtomicBool,
    status: Mutex<Phase>,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Command {
    Configure { enabled: bool },
    Check,
    Status,
}

#[derive(Clone, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
enum Phase {
    Idle,
    Checking,
    Current,
    Installed { version: String },
    Failed { message: String },
}

#[derive(Serialize)]
pub struct Status {
    current: String,
    supported: bool,
    #[serde(flatten)]
    phase: Phase,
}

impl Updater {
    pub fn new() -> Result<Arc<Self>, Box<dyn std::error::Error>> {
        let executable = std::env::current_exe().ok().filter(|path| {
            !cfg!(debug_assertions) && path.file_name().is_some_and(|name| name == "Kadr.exe")
        });
        if let Some(path) = &executable {
            install::clean_previous(path);
        }
        Ok(Arc::new(Self {
            executable,
            client: release::client()?,
            current: Version::parse(env!("CARGO_PKG_VERSION"))?,
            automatic: AtomicBool::new(false),
            status: Mutex::new(Phase::Idle),
        }))
    }

    pub fn start(self: &Arc<Self>, runtime: &tokio::runtime::Handle) {
        if self.executable.is_none() {
            return;
        }
        let updater = self.clone();
        runtime.spawn(async move {
            loop {
                tokio::time::sleep(CHECK_INTERVAL).await;
                if updater.automatic.load(Ordering::Acquire) {
                    updater.schedule(false).await;
                }
            }
        });
    }

    pub async fn execute(self: &Arc<Self>, command: Command) -> Status {
        if self.executable.is_some() {
            match command {
                Command::Configure { enabled } => {
                    let before = self.automatic.swap(enabled, Ordering::AcqRel);
                    if enabled && !before {
                        self.schedule(false).await;
                    }
                }
                Command::Check => self.schedule(true).await,
                Command::Status => {}
            }
        }
        Status {
            current: self.current.to_string(),
            supported: self.executable.is_some(),
            phase: self.status.lock().await.clone(),
        }
    }

    async fn schedule(self: &Arc<Self>, manual: bool) {
        {
            let mut status = self.status.lock().await;
            if matches!(*status, Phase::Checking | Phase::Installed { .. }) {
                return;
            }
            *status = Phase::Checking;
        }
        let updater = self.clone();
        tokio::spawn(async move {
            let phase = updater
                .update(manual)
                .await
                .unwrap_or_else(|message| Phase::Failed { message });
            *updater.status.lock().await = phase;
        });
    }

    async fn update(&self, manual: bool) -> Result<Phase, String> {
        let Some(release) = release::latest(&self.client, &self.current).await? else {
            return Ok(Phase::Current);
        };
        let image = release::download(&self.client, &release).await?;
        if !manual && !self.automatic.load(Ordering::Acquire) {
            return Ok(Phase::Idle);
        }
        let executable = self
            .executable
            .clone()
            .ok_or("Откройте приложение через Kadr.exe.")?;
        let version = release.version.clone();
        tokio::task::spawn_blocking(move || install::replace(&executable, &image, &version))
            .await
            .map_err(|_| "Не удалось запустить установку обновления.")?
            .map_err(|error| {
                if error.kind() == std::io::ErrorKind::InvalidData {
                    "Версия в загруженном Kadr.exe отличается от тега выпуска."
                } else {
                    "Не удалось заменить Kadr.exe. Проверьте права на запись в папку приложения."
                }
            })?;
        Ok(Phase::Installed {
            version: release.version.to_string(),
        })
    }
}
