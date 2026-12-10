use webview2_com::{
    Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT,
        COREWEBVIEW2_WEB_RESOURCE_CONTEXT_XML_HTTP_REQUEST,
        COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL, ICoreWebView2_22,
        ICoreWebView2HttpRequestHeaders,
    },
    WebResourceRequestedEventHandler, take_pwstr,
};
use windows_core::{HSTRING, Interface, PCWSTR, w};
use wry::{WebView, WebViewExtWindows};

const AD_HOSTS: &[&str] = &[
    "21wiz.com",
    "ad.moe.video",
    "adseedtech.com",
    "adstag0102.xyz",
    "bidster.net",
    "ipvertnet.com",
    "moviead55.ru",
    "snsv.ru",
    "surfy.space",
    "traffer.net",
    "traffmovie.com",
    "ufouxbwn.com",
    "xcec.ru",
    "adfinity.pro",
    "adfox.ru",
    "adform.net",
    "adriver.ru",
    "ads-twitter.com",
    "an.yandex.ru",
    "a.mts.ru",
    "aidata.io",
    "buzzoola.com",
    "doubleclick.net",
    "googleadservices.com",
    "googlesyndication.com",
    "mc.yandex.ru",
    "log.strm.yandex.ru",
    "mc.yandex.com",
    "oritooep.win",
    "popads.net",
    "propellerads.com",
    "serving-sys.com",
    "top-fwz1.mail.ru",
    "wrapper.bracdn.online",
    "weborama-tech.ru",
    "yandexadexchange.net",
];
const CHANNEL_PATHS: &[(&str, &str)] = &[
    ("yandex.ru", "/ads"),
    ("yandex.com", "/ads"),
    ("ya.ru", "/ads"),
    ("strm.yandex.net", "/vh-adfoxui-converted"),
    ("yastatic.net", "/partner-code-bundles"),
];
const TAG_NAMES: &[&str] = &["vast", "vmap", "vpaid"];
const KODIK_ASSET_HOSTS: &[&str] = &[
    "kodikplayer.com",
    "kodikres.com",
    "solodcdn.com",
    "cdn.jsdelivr.net",
    "fonts.googleapis.com",
    "fonts.gstatic.com",
    "www.gstatic.com",
];
const EMBED_RESOURCE_TYPES: &[COREWEBVIEW2_WEB_RESOURCE_CONTEXT] = &[
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_FETCH,
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_MEDIA,
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_SCRIPT,
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_XML_HTTP_REQUEST,
];

pub fn install(view: &WebView) -> windows_core::Result<()> {
    // Wry creates the native controller and keeps it on its owning UI thread.
    unsafe {
        let native = view.controller().CoreWebView2()?;
        let source_filter = native.cast::<ICoreWebView2_22>()?;

        for domain in AD_HOSTS {
            for authority in [domain.to_string(), format!("*.{domain}")] {
                source_filter.AddWebResourceRequestedFilterWithRequestSourceKinds(
                    &HSTRING::from(format!("*://{authority}/*")),
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                    COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
                )?;
            }
        }
        for (domain, path) in CHANNEL_PATHS {
            for authority in [domain.to_string(), format!("*.{domain}")] {
                source_filter.AddWebResourceRequestedFilterWithRequestSourceKinds(
                    &HSTRING::from(format!("*://{authority}{path}*")),
                    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                    COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
                )?;
            }
        }
        for tag in TAG_NAMES {
            source_filter.AddWebResourceRequestedFilterWithRequestSourceKinds(
                &HSTRING::from(format!("*://*/*{tag}*")),
                COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )?;
        }

        for context in EMBED_RESOURCE_TYPES {
            source_filter.AddWebResourceRequestedFilterWithRequestSourceKinds(
                w!("*://*/*"),
                *context,
                COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL,
            )?;
        }
        let environment = view.environment();
        native.add_WebResourceRequested(
            &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                let request = args.Request()?;
                let mut uri = Default::default();
                request.Uri(&mut uri)?;
                let Ok(url) = url::Url::parse(&take_pwstr(uri)) else {
                    return Ok(());
                };
                let host = url.host_str().unwrap_or_default();
                if host == "kadr.localhost" || !matches!(url.scheme(), "http" | "https") {
                    return Ok(());
                }
                let mut context = Default::default();
                args.ResourceContext(&mut context)?;
                let blocked = is_ad_request(&url)
                    || (EMBED_RESOURCE_TYPES.contains(&context)
                        && !matches_host(host, KODIK_ASSET_HOSTS)
                        && from_kodik(&request.Headers()?)?);
                if blocked {
                    let response = environment.CreateWebResourceResponse(
                        None,
                        204,
                        w!("No Content"),
                        w!("Access-Control-Allow-Origin: *\r\nCache-Control: no-store"),
                    )?;
                    args.SetResponse(&response)?;
                }
                Ok(())
            })),
            &mut 0,
        )?;
    }
    Ok(())
}

fn is_ad_request(url: &url::Url) -> bool {
    let host = url.host_str().unwrap_or_default();
    if host == "kadr.localhost" || !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    let path = url.path();
    matches_host(host, AD_HOSTS)
        || CHANNEL_PATHS.iter().any(|(domain, prefix)| {
            matches_host(host, &[*domain])
                && path
                    .strip_prefix(prefix)
                    .is_some_and(|suffix| suffix.is_empty() || suffix.starts_with('/'))
        })
        || url
            .path_segments()
            .is_some_and(|mut segments| segments.any(is_ad_tag))
}

fn matches_host(host: &str, domains: &[&str]) -> bool {
    domains.iter().any(|domain| {
        host == *domain
            || host
                .strip_suffix(domain)
                .is_some_and(|label| label.ends_with('.'))
    })
}

fn from_kodik(headers: &ICoreWebView2HttpRequestHeaders) -> windows_core::Result<bool> {
    for name in [w!("Origin"), w!("Referer")] {
        if kodik_origin(&header(headers, name)?) {
            return Ok(true);
        }
    }
    Ok(false)
}

fn kodik_origin(header: &str) -> bool {
    url::Url::parse(header)
        .ok()
        .and_then(|url| {
            url.host_str()
                .map(|host| matches_host(host, &["kodikplayer.com"]))
        })
        .unwrap_or(false)
}

fn header(headers: &ICoreWebView2HttpRequestHeaders, name: PCWSTR) -> windows_core::Result<String> {
    // Strings returned by WebView2 are allocated with CoTaskMemAlloc.
    let mut present = false.into();
    unsafe {
        headers.Contains(name, &mut present)?;
        if !present.as_bool() {
            return Ok(String::new());
        }
        let mut value = Default::default();
        headers.GetHeader(name, &mut value)?;
        Ok(take_pwstr(value))
    }
}

fn is_ad_tag(segment: &str) -> bool {
    let (name, extension) = segment.split_once('.').unwrap_or((segment, ""));
    TAG_NAMES.contains(&name) && matches!(extension, "" | "xml" | "json" | "php" | "js")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_ad_hosts_and_tag_endpoints() {
        for url in [
            "https://exchange.buzzoola.com/ad/request",
            "https://logger.21wiz.com/logger",
            "https://a.snsv.ru/vast/42",
            "https://pet.umwiba.com/vast/otm/manifest.xml",
            "https://any.example/api/vmap.xml?zone=123",
            "https://yandex.ru/ads/example",
            "https://ya.ru/ads/adfox/123",
            "https://strm-rad-25.strm.yandex.net/vh-adfoxui-converted/vod-content/ad.mp4",
        ] {
            assert!(is_ad_request(&url::Url::parse(url).unwrap()), "{url}");
        }
    }

    #[test]
    fn preserves_provider_assets_and_unrelated_paths() {
        for url in [
            "https://p14.solodcdn.com/s/playlist.m3u8",
            "https://p14.solodcdn.com/s/240.ts",
            "https://kodikplayer.com/assets/player.js",
            "https://static.yani.tv/posters/full/123.jpg",
            "https://kadr.localhost/api/title/vast",
            "https://buzzoola.com.example/videos",
            "https://cdn.example/media/vast.mp4",
            "https://yandex.ru/adsorption/index",
            "https://ok6-13.vkuser.net/?video=episode",
            "https://strm-rad-25.strm.yandex.net/ordinary-media/video.mp4",
        ] {
            assert!(!is_ad_request(&url::Url::parse(url).unwrap()), "{url}");
        }
    }

    #[test]
    fn scopes_embed_origin_and_allows_its_media_delivery() {
        assert!(kodik_origin("https://kodikplayer.com/season/123"));
        assert!(!kodik_origin("https://not-kodikplayer.com/"));
        assert!(!kodik_origin("null"));
        assert!(matches_host("p14.solodcdn.com", KODIK_ASSET_HOSTS));
        assert!(matches_host("ls.kodikres.com", KODIK_ASSET_HOSTS));
        assert!(!matches_host("moviead55.ru", KODIK_ASSET_HOSTS));
    }
}
