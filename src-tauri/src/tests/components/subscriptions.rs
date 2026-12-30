use crate::{
    components::subscriptions::{
        domain::{EVIDENCE_MAX_BYTES, sniff_evidence_mime, validate_currency, validate_money},
        online::OnlineSubscriptions,
    },
    platform::{config::APIConfig, http::APITransport, secrets::Secret},
    shared_kernel::id::{OperationContext, OperationId},
};
use serde_json::json;
use std::{
    io::{Read, Write},
    net::TcpListener,
    thread,
    time::{Duration, Instant},
};

const ACCOUNT: &str = "019a1234-0000-7000-8000-000000000001";
const USER: &str = "019a1234-0000-7000-8000-000000000002";
const DEVICE: &str = "019a1234-0000-7000-8000-000000000003";
const REPORT: &str = "019a1234-0000-7000-8000-000000000050";
const OP_ID: &str = "019a1234-0000-7000-8000-000000000070";

fn scope() -> OperationContext {
    serde_json::from_value(json!({
        "accountId": ACCOUNT,
        "userId": USER,
        "deviceId": DEVICE,
        "permissionEpoch": 1
    }))
    .unwrap()
}

fn serve(responses: Vec<(u16, &'static str, Vec<u8>)>) -> (APIConfig, thread::JoinHandle<Vec<Vec<u8>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let config = APIConfig::parse(&format!("http://{}/", listener.local_addr().unwrap())).unwrap();
    let handle = thread::spawn(move || {
        let mut requests = Vec::new();
        for (status, content_type, body) in responses {
            let deadline = Instant::now() + Duration::from_secs(5);
            let mut stream = loop {
                match listener.accept() {
                    Ok((stream, _)) => break stream,
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        if Instant::now() > deadline {
                            return requests;
                        }
                        thread::sleep(Duration::from_millis(5));
                    }
                    Err(_) => return requests,
                }
            };
            let _ = stream.set_nonblocking(false);
            let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
            let mut buf = Vec::with_capacity(4096);
            let mut chunk = [0u8; 4096];
            let mut header_end = None;
            let mut content_length = 0usize;
            loop {
                match stream.read(&mut chunk) {
                    Ok(0) => break,
                    Ok(n) => {
                        buf.extend_from_slice(&chunk[..n]);
                        if header_end.is_none()
                            && let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n")
                        {
                            let end = pos + 4;
                            header_end = Some(end);
                            let headers = String::from_utf8_lossy(&buf[..end]);
                            for line in headers.lines() {
                                if let Some(val) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                                    content_length = val.trim().parse().unwrap_or(0);
                                }
                            }
                        }
                        if let Some(end) = header_end
                            && buf.len() >= end + content_length
                        {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
            requests.push(buf);
            let reason = match status {
                200 => "OK",
                201 => "Created",
                204 => "No Content",
                _ => "Error",
            };
            let head = format!(
                "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(&body);
        }
        requests
    });
    (config, handle)
}

#[test]
fn sniff_evidence_mime_enforces_magic_bytes_and_6mib_cap() {
    assert_eq!(
        sniff_evidence_mime(b"\x89PNG\r\n\x1a\nrest").unwrap(),
        ("image/png", "png")
    );
    assert_eq!(
        sniff_evidence_mime(&[0xFF, 0xD8, 0xFF, 0xE0]).unwrap(),
        ("image/jpeg", "jpg")
    );
    assert_eq!(
        sniff_evidence_mime(b"RIFF1234WEBPxxxx").unwrap(),
        ("image/webp", "webp")
    );
    assert_eq!(
        sniff_evidence_mime(b"%PDF-1.7\n").unwrap(),
        ("application/pdf", "pdf")
    );
    assert_eq!(
        sniff_evidence_mime(b"not an image").unwrap_err().code,
        "UNSUPPORTED_MEDIA_TYPE"
    );
    let mut oversized = b"%PDF-1.7".to_vec();
    oversized.resize(EVIDENCE_MAX_BYTES + 1, 0);
    assert_eq!(
        sniff_evidence_mime(&oversized).unwrap_err().code,
        "PAYLOAD_TOO_LARGE"
    );
    assert_eq!(validate_money("150,5").unwrap(), "150.50");
    assert_eq!(validate_money("9999999999.99").unwrap(), "9999999999.99");
    assert!(validate_money("10000000000.00").is_err());
    assert!(validate_money("0").is_err());
    assert_eq!(validate_currency("USD").unwrap(), "USD");
    assert_eq!(validate_currency("VES").unwrap(), "VES");
    assert!(validate_currency("EUR").is_err());
}

#[test]
fn subscriptions_online_reports_use_money_objects_and_parse_granted_period() {
    let report_json = json!({
        "reportId": REPORT,
        "planCode": "small_practice",
        "periodicity": "days_30",
        "status": "approved",
        "declared": {
            "paidOn": "2026-12-30",
            "amount": { "amount": "1200.00", "currency": "VES" },
            "method": "Pago Móvil",
            "referenceLast4": "1234",
            "note": "Prueba"
        },
        "evidence": null,
        "previousReportId": null,
        "createdAt": "2026-12-30T10:00:00Z",
        "version": 2
    });
    let detail_json = json!({
        "reportId": REPORT,
        "planCode": "small_practice",
        "periodicity": "days_30",
        "status": "approved",
        "declared": {
            "paidOn": "2026-12-30",
            "amount": { "amount": "30.00", "currency": "USD" },
            "method": "Zelle",
            "referenceLast4": null,
            "note": null
        },
        "evidence": null,
        "previousReportId": null,
        "review": {
            "decision": "approved",
            "reason": null,
            "grantedPeriod": {
                "sequence": 1,
                "startsAt": "2026-12-30T00:00:00Z",
                "endsAt": "2027-01-29T00:00:00Z",
                "periodicity": "days_30"
            },
            "decidedAt": "2026-12-30T12:00:00Z"
        },
        "createdAt": "2026-12-30T10:00:00Z",
        "version": 2
    });
    let page_json = json!({ "items": [report_json.clone()], "total": 1 });
    let (config, handle) = serve(vec![
        (201, "application/json", serde_json::to_vec(&report_json).unwrap()),
        (200, "application/json", serde_json::to_vec(&page_json).unwrap()),
        (200, "application/json", serde_json::to_vec(&detail_json).unwrap()),
    ]);
    let http = APITransport::new(config).unwrap();
    let token = Secret::new("tok".into()).unwrap();
    let op_id = OperationId::try_from(OP_ID.to_owned()).unwrap();
    let client = OnlineSubscriptions {
        http: &http,
        token: &token,
        scope: &scope(),
    };
    let rt = tokio::runtime::Runtime::new().unwrap();
    let created = rt
        .block_on(client.submit_report(
            &op_id,
            "small_practice",
            "days_30",
            "2026-12-30",
            "1200,00",
            "VES",
            "Pago Móvil",
            Some("1234"),
            Some("Prueba"),
            None,
        ))
        .unwrap();
    assert_eq!(created.declared.amount.amount, "1200.00");
    assert_eq!(created.declared.amount.currency, "VES");

    let list = rt.block_on(client.list_reports(1, 25, None)).unwrap();
    assert_eq!(list.items.len(), 1);
    assert_eq!(list.items[0].declared.amount.currency, "VES");

    let detail = rt.block_on(client.get_report(REPORT)).unwrap();
    assert_eq!(detail.declared.amount.amount, "30.00");
    assert_eq!(detail.declared.amount.currency, "USD");
    assert_eq!(
        detail
            .review
            .unwrap()
            .granted_period
            .unwrap()
            .sequence,
        1
    );

    let reqs = handle.join().unwrap();
    let raw = String::from_utf8_lossy(&reqs[0]);
    let body_idx = raw.find("\r\n\r\n").unwrap() + 4;
    let payload: serde_json::Value = serde_json::from_str(&raw[body_idx..]).unwrap();
    assert_eq!(
        payload["declaredAmount"],
        json!({ "amount": "1200.00", "currency": "VES" })
    );
}

#[test]
fn subscriptions_online_handles_status_quote_and_empty_201_evidence_upload() {
    let sub_body = json!({
        "plan": { "code": "independent", "name": "Independiente" },
        "planVersion": {
            "version": 1,
            "seatLimit": 2,
            "price30DUsd": "15.00",
            "priceYearUsd": "150.00",
            "currency": "USD"
        },
        "status": "active",
        "currentPeriod": {
            "startsAt": "2026-12-01T00:00:00Z",
            "endsAt": "2026-12-31T00:00:00Z",
            "periodicity": "days_30"
        },
        "graceEndsAt": null,
        "seats": { "used": 1, "limit": 2 },
        "subscriptionVersion": 3,
        "updatedAt": "2026-12-01T00:00:00Z"
    });
    let quote_body = json!({
        "quoteId": REPORT,
        "planCode": "small_practice",
        "planVersion": 1,
        "periodicity": "days_30",
        "amountUsd": "30.00",
        "bcvRate": "40.000000",
        "bcvRateDate": "2026-12-30",
        "bcvRateSource": "BCV",
        "bcvRateFetchedAt": "2026-12-30T10:00:00Z",
        "amountVes": "1200.00",
        "quotedAt": "2026-12-30T10:00:00Z",
        "roundingRule": "ROUND_HALF_UP"
    });
    let (config, handle) = serve(vec![
        (200, "application/json", serde_json::to_vec(&sub_body).unwrap()),
        (201, "application/json", serde_json::to_vec(&quote_body).unwrap()),
        (201, "application/json", Vec::new()),
    ]);
    let http = APITransport::new(config).unwrap();
    let token = Secret::new("tok".into()).unwrap();
    let op_id = OperationId::try_from(OP_ID.to_owned()).unwrap();
    let client = OnlineSubscriptions {
        http: &http,
        token: &token,
        scope: &scope(),
    };
    let rt = tokio::runtime::Runtime::new().unwrap();
    let status = rt.block_on(client.get_status()).unwrap();
    assert_eq!(status.plan.code, "independent");
    assert_eq!(status.subscription_version, 3);
    let quote = rt
        .block_on(client.create_quote(&op_id, "small_practice", "days_30"))
        .unwrap();
    assert_eq!(quote.amount_ves, "1200.00");
    rt.block_on(client.upload_report_evidence(
        REPORT,
        "captura.png",
        b"\x89PNG\r\n\x1a\nbody".to_vec(),
    ))
    .unwrap();
    let reqs = handle.join().unwrap();
    assert_eq!(reqs.len(), 3);
    let upload_raw = String::from_utf8_lossy(&reqs[2]);
    assert!(upload_raw.contains("POST /v1/accounts/"), "{upload_raw}");
    assert!(upload_raw.contains(&format!("/subscription/reports/{REPORT}/evidence")), "{upload_raw}");
    assert!(upload_raw.contains("name=\"file\""), "{upload_raw}");
}
