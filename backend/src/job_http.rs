use crate::{common::*, App};
use axum::{
    body::{Body, Bytes},
    extract::{Path, RawQuery, State},
    http::{HeaderMap, StatusCode},
    response::{
        sse::{Event, KeepAlive},
        IntoResponse, Response, Sse,
    },
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{convert::Infallible, time::Duration};
pub async fn create(State(a): State<App>, b: Bytes) -> R<Response> {
    let req = parse(b)?;
    let j = a.jobs.create(req)?;
    let url = format!("/v1/jobs/{}", j["jobId"].as_str().unwrap());
    Ok((StatusCode::ACCEPTED, [("location", url)], Json(j)).into_response())
}
pub async fn get(State(a): State<App>, Path(id): Path<String>) -> R<Json<Value>> {
    Ok(Json(a.jobs.get(&id)?))
}
pub async fn list(State(a): State<App>, RawQuery(q): RawQuery) -> R<Json<Value>> {
    Ok(Json(a.jobs.list(&Query::new(q, &["cursor", "limit"])?)?))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Action {
    action: String,
}
pub async fn action(
    State(a): State<App>,
    Path(id): Path<String>,
    b: Bytes,
) -> R<impl IntoResponse> {
    let req: Action = parse(b)?;
    Ok((StatusCode::ACCEPTED, Json(a.jobs.action(&id, &req.action)?)))
}
fn kind(q: &Query) -> R<String> {
    let k = q.0.get("kind").map(String::as_str).unwrap_or("match");
    if ["match", "unknown"].contains(&k) {
        Ok(k.into())
    } else {
        Err(invalid("kind"))
    }
}
pub async fn results(
    State(a): State<App>,
    Path(id): Path<String>,
    RawQuery(q): RawQuery,
) -> R<Json<Value>> {
    let q = Query::new(q, &["kind", "cursor", "limit"])?;
    let k = kind(&q)?;
    let scope = json!(["results", id, k]).to_string();
    let water = a.jobs.water(&id)?;
    let (after, hi) = if let Some(s) = q.0.get("cursor") {
        let v = decode_cursor(s, &scope, 2)?;
        if v[0] > v[1] || v[1] > water {
            return Err(invalid("cursor"));
        }
        (v[0], v[1])
    } else {
        (0, water)
    };
    let limit = q.limit()?;
    let mut rows = a.jobs.page(&id, &k, after, hi, limit + 1)?;
    let next = if rows.len() > limit {
        rows.pop();
        Some(cursor(
            &scope,
            &[
                count(rows.last().unwrap()["seq"].as_str().unwrap(), "seq")?,
                hi,
            ],
        ))
    } else {
        None
    };
    Ok(Json(
        json!({"items":rows,"nextCursor":next,"snapshotSeq":hi.to_string()}),
    ))
}
pub async fn export(
    State(a): State<App>,
    Path(id): Path<String>,
    RawQuery(q): RawQuery,
) -> R<Response> {
    let q = Query::new(q, &["kind", "format", "snapshotSeq"])?;
    let k = kind(&q)?;
    let fmt = q.get("format")?;
    if !["ndjson", "csv"].contains(&fmt) {
        return Err(invalid("format"));
    }
    let hi = count(q.get("snapshotSeq")?, "snapshotSeq")?;
    if hi > a.jobs.water(&id)? {
        return Err(invalid("snapshotSeq"));
    }
    let csv = fmt == "csv";
    let filename = format!("attachment; filename=\"{id}-{k}.{fmt}\"");
    let stream = async_stream::try_stream! {
        if csv{yield Bytes::from_static(b"seq,seed,kind,profileId,rulesHash,witnessesJson\r\n");}
        let mut after=0;
        while after<hi{
            let rows=a.jobs.page(&id,&k,after,hi,100).map_err(std::io::Error::other)?;
            if rows.is_empty(){break}
            let mut buf=String::new();
            for row in rows{after=row["seq"].as_str().unwrap().parse::<u128>().unwrap();
                if csv{
                    let mut fields=["seq","seed","kind","profileId","rulesHash"].iter().map(|key|row[key].as_str().unwrap().to_string()).collect::<Vec<_>>();
                    fields.push(row["witnesses"].to_string());
                    buf.push_str(&fields.iter().map(|f|format!("\"{}\"",f.replace('"',"\"\""))).collect::<Vec<_>>().join(","));buf.push_str("\r\n");
                }else{buf.push_str(&row.to_string());buf.push('\n');}
            }yield Bytes::from(buf);
        }
    };
    fn typed(
        s: impl futures_core::Stream<Item = Result<Bytes, std::io::Error>> + Send + 'static,
    ) -> Body {
        Body::from_stream(s)
    }
    Ok((
        [
            ("content-disposition", filename.as_str()),
            (
                "content-type",
                if csv {
                    "text/csv; charset=utf-8"
                } else {
                    "application/x-ndjson"
                },
            ),
        ],
        typed(stream),
    )
        .into_response())
}
pub async fn events(
    State(a): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> R<Response> {
    let j = a.jobs.get(&id)?;
    let mut after = count(j["lastEventId"].as_str().unwrap(), "lastEventId")?;
    let initial = headers.get("last-event-id").is_none();
    if let Some(h) = headers.get("last-event-id") {
        after = count(
            h.to_str().map_err(|_| invalid("Last-Event-ID"))?,
            "Last-Event-ID",
        )?;
    }
    let mut page = a.jobs.events(&id, after)?;
    let stream = async_stream::stream! {
        if initial{yield Ok::<_,Infallible>(Event::default().id(after.to_string()).event("state").data(j.to_string()));}
        loop{
            for (n,k,data) in page.drain(..){after=n;yield Ok(Event::default().id(n.to_string()).event(k).data(data));}
            let wake = a.jobs.notify.notified();
            tokio::pin!(wake);
            wake.as_mut().enable();
            if a.jobs.is_closing(){break;}
            match a.jobs.events(&id,after){Ok(v)=>page=v,Err(_)=>break}
            if page.is_empty(){
                wake.await;
            }
        }
    };
    Ok(Sse::new(stream)
        .keep_alive(
            KeepAlive::new()
                .interval(Duration::from_secs(15))
                .text("heartbeat"),
        )
        .into_response())
}
