use axum::{
    body::Body,
    http::{header, StatusCode, Uri},
    response::{IntoResponse, Response},
};

include!(concat!(env!("OUT_DIR"), "/assets.rs"));

pub async fn frontend(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let path = if path.is_empty() { "index.html" } else { path };
    let bytes: &[u8] = match path {
        "LICENSE" => include_bytes!("../../LICENSE"),
        "THIRD_PARTY_LICENSES.md" => include_bytes!("../../THIRD_PARTY_LICENSES.md"),
        _ => match FRONTEND.iter().find(|(name, _)| *name == path) {
            Some((_, bytes)) => bytes,
            None => return StatusCode::NOT_FOUND.into_response(),
        },
    };
    let mime = mime_guess::from_path(path).first_or_text_plain();
    ([(header::CONTENT_TYPE, mime.as_ref())], Body::from(bytes)).into_response()
}
