use reqwest::{Client, StatusCode, redirect::Policy};
use semver::Version;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::time::Duration;
use url::Url;

const REPOSITORY: &str = "mepurik/kadr";
const ASSET_NAME: &str = "Kadr.exe";
const MAX_SIZE: usize = 40 * 1024 * 1024;

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<GitHubAsset>,
}

#[derive(Deserialize)]
struct GitHubAsset {
    name: String,
    state: String,
    size: usize,
    digest: Option<String>,
}

pub struct Release {
    pub version: Version,
    tag: String,
    size: usize,
    digest: [u8; 32],
}

pub fn client() -> reqwest::Result<Client> {
    Client::builder()
        .https_only(true)
        .user_agent(concat!("Kadr-Updater/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(60))
        .redirect(Policy::custom(|redirect| {
            if redirect.previous().len() < 5
                && redirect.url().scheme() == "https"
                && matches!(
                    redirect.url().host_str(),
                    Some(
                        "github.com"
                            | "release-assets.githubusercontent.com"
                            | "objects.githubusercontent.com"
                            | "github-releases.githubusercontent.com"
                    )
                )
            {
                redirect.follow()
            } else {
                redirect.error("Unexpected update redirect")
            }
        }))
        .build()
}

pub async fn latest(client: &Client, current: &Version) -> Result<Option<Release>, String> {
    let url = format!("https://api.github.com/repos/{REPOSITORY}/releases/latest");
    let response = client
        .get(url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(network_error)?;
    if response.status() == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    let release = response
        .error_for_status()
        .map_err(network_error)?
        .json::<GitHubRelease>()
        .await
        .map_err(network_error)?;
    select(release, current)
}

fn select(release: GitHubRelease, current: &Version) -> Result<Option<Release>, String> {
    let version = Version::parse(
        release
            .tag_name
            .strip_prefix('v')
            .unwrap_or(&release.tag_name),
    )
    .map_err(|_| "У выпуска GitHub некорректный номер версии.")?;
    if release.draft || release.prerelease || !version.pre.is_empty() || &version <= current {
        return Ok(None);
    }
    let asset = release
        .assets
        .into_iter()
        .find(|asset| asset.name == ASSET_NAME && asset.state == "uploaded")
        .ok_or("В новом выпуске отсутствует Kadr.exe.")?;
    let hex = asset
        .digest
        .as_deref()
        .and_then(|value| value.strip_prefix("sha256:"))
        .filter(|value| value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .ok_or("В новом выпуске отсутствует контрольная сумма SHA-256.")?;
    let mut digest = [0; 32];
    for (index, byte) in digest.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[2 * index..2 * index + 2], 16)
            .expect("validated hexadecimal digest");
    }
    if !(1024..=MAX_SIZE).contains(&asset.size) {
        return Err("Размер обновления выходит за допустимые пределы.".into());
    }
    Ok(Some(Release {
        version,
        tag: release.tag_name,
        size: asset.size,
        digest,
    }))
}

pub async fn download(client: &Client, release: &Release) -> Result<Vec<u8>, String> {
    let mut url = Url::parse(&format!(
        "https://github.com/{REPOSITORY}/releases/download/"
    ))
    .expect("static GitHub URL");
    url.path_segments_mut()
        .expect("GitHub path")
        .pop_if_empty()
        .push(&release.tag)
        .push(ASSET_NAME);
    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(network_error)?
        .error_for_status()
        .map_err(network_error)?;
    if response
        .content_length()
        .is_some_and(|size| size != release.size as u64)
    {
        return Err("Размер загрузки отличается от размера выпуска.".into());
    }
    let mut executable = Vec::with_capacity(release.size);
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        if executable.len() + chunk.len() > release.size {
            return Err("Размер загрузки отличается от размера выпуска.".into());
        }
        executable.extend_from_slice(&chunk);
    }
    verify(release, &executable)?;
    Ok(executable)
}

fn verify(release: &Release, bytes: &[u8]) -> Result<(), String> {
    if bytes.len() != release.size || Sha256::digest(bytes)[..] != release.digest {
        return Err("Загруженное обновление не прошло проверку SHA-256.".into());
    }
    let header = bytes
        .get(60..64)
        .and_then(|value| value.try_into().ok())
        .map(u32::from_le_bytes)
        .and_then(|offset| bytes.get(offset as usize..))
        .and_then(|header| header.get(..6));
    if bytes.get(..2) != Some(b"MZ") || header != Some(b"PE\0\0\x64\x86") {
        return Err("Выпуск не содержит приложение Windows x64.".into());
    }
    Ok(())
}

fn network_error(error: reqwest::Error) -> String {
    if let Some(status) = error.status() {
        format!("GitHub вернул ошибку HTTP {}.", status.as_u16())
    } else {
        "Не удалось получить обновление с GitHub.".into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn metadata(tag: &str, digest: Option<String>) -> GitHubRelease {
        GitHubRelease {
            tag_name: tag.into(),
            draft: false,
            prerelease: false,
            assets: vec![GitHubAsset {
                name: ASSET_NAME.into(),
                state: "uploaded".into(),
                size: 1024,
                digest,
            }],
        }
    }

    #[test]
    fn stable_update_requires_strictly_newer_version_and_digest() {
        let version = Version::new(0, 4, 1);
        assert!(
            select(metadata("v0.4.1", None), &version)
                .unwrap()
                .is_none()
        );
        assert!(
            select(metadata("v0.4.0", None), &version)
                .unwrap()
                .is_none()
        );
        assert!(
            select(metadata("v0.4.2-rc.1", None), &version)
                .unwrap()
                .is_none()
        );
        assert!(select(metadata("v0.4.2", None), &version).is_err());
        assert!(
            select(
                metadata("v0.4.2", Some(format!("sha256:{}", "a".repeat(64)))),
                &version
            )
            .unwrap()
            .is_some()
        );
    }

    #[test]
    fn validates_binary_and_detects_tampering() {
        let mut bytes = vec![0u8; 1024];
        bytes[..2].copy_from_slice(b"MZ");
        bytes[60] = 128;
        bytes[128..134].copy_from_slice(b"PE\0\0\x64\x86");
        let hex: String = Sha256::digest(&bytes)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        let actual = format!("sha256:{hex}");
        let release = select(metadata("v0.4.2", Some(actual)), &Version::new(0, 4, 1))
            .unwrap()
            .unwrap();
        assert!(verify(&release, &bytes).is_ok());
        bytes[1023] = 1;
        assert!(verify(&release, &bytes).is_err());
    }
}
