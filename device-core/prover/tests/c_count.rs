//! `idc_count`, `idc_count_took` and `idc_feedback_device`, called the way an app calls them,
//! against spec/vectors/counts.json.

mod common;

use common::vectors;
use iamreal_device_core::{
    IDC_ERR_ARGUMENT, IDC_ERR_INPUT, IDC_OK, IdcBuf, idc_buf_free, idc_count, idc_count_device_id,
    idc_count_took, idc_feedback_device,
};
use serde_json::Value;

fn call(f: impl FnOnce(&mut IdcBuf) -> i32) -> Result<String, i32> {
    let mut out = IdcBuf {
        ptr: std::ptr::null_mut(),
        len: 0,
    };
    let code = f(&mut out);
    if code != IDC_OK {
        assert!(out.ptr.is_null() && out.len == 0, "no bytes with an error");
        return Err(code);
    }
    let bytes = unsafe { std::slice::from_raw_parts(out.ptr, out.len) }.to_vec();
    unsafe { idc_buf_free(&mut out) };
    Ok(String::from_utf8(bytes).unwrap())
}

fn count(json: &str) -> Result<String, i32> {
    call(|out| unsafe { idc_count(json.as_ptr(), json.len(), out) })
}

/// The members of a body, in its order.
fn members(body: &str) -> Vec<(String, String)> {
    // serde_json's map sorts; the order is read from the text, a member at a time.
    let mut rest = body
        .strip_prefix('{')
        .and_then(|b| b.strip_suffix('}'))
        .expect("an object");
    let mut members = Vec::new();
    while !rest.is_empty() {
        let mut stream = serde_json::Deserializer::from_str(rest).into_iter::<String>();
        let name = stream.next().unwrap().unwrap();
        let after = &rest[stream.byte_offset()..];
        let after = after.strip_prefix(':').expect("a colon");
        let mut stream = serde_json::Deserializer::from_str(after).into_iter::<String>();
        let value = stream.next().unwrap().unwrap();
        rest = &after[stream.byte_offset()..];
        rest = rest.strip_prefix(',').unwrap_or(rest);
        members.push((name, value));
    }
    members
}

/// The members of the table, in the one order a count is written in (spec/counts.md, "A count").
const ORDER: &[&str] = &[
    "client",
    "event",
    "page",
    "short_id",
    "source",
    "step",
    "reason",
    "action",
    "tap",
    "took",
    "visit_id",
    "device_id",
    "attempt_id",
    "browser",
    "os",
    "browser_version",
    "os_version",
    "app_version",
    "model",
    "reader",
];

/// Values of the phone's or the browser's system: one not in its format is left out of what is sent.
const FROM_THE_SYSTEM: &[&str] = &[
    "browser_version",
    "os_version",
    "app_version",
    "model",
    "reader",
];

#[test]
fn every_case_of_the_vectors() {
    let v = vectors("counts.json");
    let cases = v["cases"].as_array().unwrap();
    assert!(!cases.is_empty());
    for c in cases {
        let name = c["name"].as_str().unwrap();
        let came = c["count"].to_string();
        let sent = count(&came);
        if c["taken"].as_bool().unwrap() {
            // Sent as it came, member for member, in the order of the table.
            let sent = members(&sent.unwrap_or_else(|e| panic!("{name}: {e}")));
            let mut expected: Vec<(String, String)> = c["count"]
                .as_object()
                .unwrap()
                .iter()
                .map(|(n, v)| (n.clone(), v.as_str().unwrap().to_string()))
                .collect();
            expected.sort_by_key(|(n, _)| ORDER.iter().position(|o| o == n).unwrap());
            assert_eq!(sent, expected, "{name}");
            continue;
        }
        match sent {
            Err(code) => assert_eq!(code, IDC_ERR_INPUT, "{name}"),
            // A count dropped for a value of the system alone is sent without it.
            Ok(body) => {
                let sent = members(&body);
                let given = c["count"].as_object().unwrap();
                let left_out: Vec<&String> = given
                    .keys()
                    .filter(|k| !sent.iter().any(|(n, _)| n == *k))
                    .collect();
                assert!(!left_out.is_empty(), "{name}: dropped, and sent whole");
                assert!(
                    left_out
                        .iter()
                        .all(|k| FROM_THE_SYSTEM.contains(&k.as_str())),
                    "{name}: {left_out:?}"
                );
                for (n, v) in &sent {
                    assert_eq!(
                        given[n].as_str(),
                        Some(v.as_str()),
                        "{name}: {n} is sent as it came"
                    );
                }
            }
        }
    }
}

#[test]
fn an_app_with_a_model_or_a_version_not_in_its_format_sends_the_rest() {
    let d = "0123456789abcdef0123456789abcdef";
    let body = format!(
        r#"{{"model":"Alice’s iPhone","os_version":"18.1.1","app_version":"dev","attempt_id":"{d}","device_id":"{d}","step":"read","event":"step","client":"ios"}}"#
    );
    assert_eq!(
        count(&body).as_deref(),
        Ok(format!(r#"{{"client":"ios","event":"step","step":"read","device_id":"{d}","attempt_id":"{d}","os_version":"18.1.1"}}"#).as_str())
    );
}

#[test]
fn what_is_not_an_object_of_strings_is_not_a_count() {
    let d = "0123456789abcdef0123456789abcdef";
    for body in [
        "".to_string(),
        "[]".to_string(),
        "null".to_string(),
        r#"{"client":"ios""#.to_string(),
        format!(
            r#"{{"client":"ios","event":"action","action":"tap_dropped","tap":2,"device_id":"{d}","attempt_id":"{d}"}}"#
        ),
        // A key twice.
        format!(
            r#"{{"client":"ios","event":"step","step":"read","step":"done","device_id":"{d}","attempt_id":"{d}"}}"#
        ),
    ] {
        assert_eq!(count(&body), Err(IDC_ERR_INPUT), "{body}");
    }
    assert_eq!(
        unsafe { idc_count(std::ptr::null(), 1, std::ptr::null_mut()) },
        IDC_ERR_ARGUMENT
    );
}

#[test]
fn every_duration_of_the_vectors() {
    let v: Value = vectors("counts.json");
    let durations = v["durations_of"].as_array().unwrap();
    assert!(!durations.is_empty());
    for d in durations {
        // A time below 0 is no duration, and no u64.
        let Some(code) = d["took"].as_str() else {
            assert!(d["ms"].as_f64().unwrap() < 0.0, "{d}");
            continue;
        };
        // Whole milliseconds: a fraction dropped stays in its duration, as each starts on a whole one.
        let ms = d["ms"].as_f64().unwrap().floor() as u64;
        assert_eq!(
            call(|out| unsafe { idc_count_took(ms, out) }).as_deref(),
            Ok(code),
            "{ms} ms"
        );
    }
    assert_eq!(
        unsafe { idc_count_took(1, std::ptr::null_mut()) },
        IDC_ERR_ARGUMENT
    );
}

#[test]
fn every_device_id_of_the_vectors() {
    let v: Value = vectors("counts.json");
    let cases = v["device_ids"].as_array().unwrap();
    assert!(!cases.is_empty());
    for d in cases {
        let name = d["name"].as_str().unwrap();
        let stored = d["stored"].as_str().map(str::as_bytes);
        let random: Vec<u8> = (0..16)
            .map(|i| {
                u8::from_str_radix(&d["random"].as_str().unwrap()[2 * i..2 * i + 2], 16).unwrap()
            })
            .collect();
        let now = d["now"].as_i64().unwrap();
        let body = call(|out| unsafe {
            idc_count_device_id(
                stored.map_or(std::ptr::null(), <[u8]>::as_ptr),
                stored.map_or(0, <[u8]>::len),
                now,
                random.as_ptr(),
                random.len(),
                out,
            )
        })
        .unwrap_or_else(|e| panic!("{name}: {e}"));
        let got: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(got["device_id"], d["device_id"], "{name}");
        assert_eq!(got["store"], d["store"], "{name}");
    }
    // Not 16 random bytes; a clock the core does not take.
    let r = [7u8; 16];
    assert_eq!(
        call(|out| unsafe {
            idc_count_device_id(std::ptr::null(), 0, 1_800_000_000, r.as_ptr(), 15, out)
        }),
        Err(IDC_ERR_ARGUMENT)
    );
    assert_eq!(
        call(|out| unsafe { idc_count_device_id(std::ptr::null(), 0, 0, r.as_ptr(), 16, out) }),
        Err(IDC_ERR_INPUT)
    );
}

fn feedback_device(json: &str) -> Result<String, i32> {
    call(|out| unsafe { idc_feedback_device(json.as_ptr(), json.len(), out) })
}

/// A feedback's device fields are what a count of the same app sends of
/// them: every app's count the vectors take, its client, versions and model
/// kept as they are, in the order of the table.
#[test]
fn a_feedbacks_device_is_what_the_count_sends() {
    let v = vectors("counts.json");
    let mut checked = 0;
    for c in v["cases"].as_array().unwrap() {
        let name = c["name"].as_str().unwrap();
        // An app's count the vectors take (some cases are not even an object).
        let Some(given) = c["count"].as_object() else {
            continue;
        };
        let client = given.get("client").and_then(Value::as_str);
        if !matches!(client, Some("android" | "ios")) || !c["taken"].as_bool().unwrap() {
            continue;
        }
        let device: serde_json::Map<String, Value> = given
            .iter()
            .filter(|(n, _)| ["client", "os_version", "app_version", "model"].contains(&n.as_str()))
            .map(|(n, v)| (n.clone(), v.clone()))
            .collect();
        let mut expected: Vec<(String, String)> = device
            .iter()
            .map(|(n, v)| (n.clone(), v.as_str().unwrap().to_string()))
            .collect();
        expected.sort_by_key(|(n, _)| ORDER.iter().position(|o| o == n).unwrap());
        let sent = feedback_device(&Value::Object(device).to_string())
            .unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(members(&sent), expected, "{name}");
        checked += 1;
    }
    assert!(checked > 0);
}

/// The build number, which a count does not carry (docs/api/feedback.md,
/// "A build number"): 1 to 7 decimal digits, after the app's version; one
/// that is anything else is left out, and the rest is kept.
#[test]
fn a_feedbacks_device_carries_the_build_number() {
    let sent = feedback_device(
        r#"{"app_build":"1000042","model":"iPhone15,2","client":"ios","app_version":"2026.11.30"}"#,
    );
    assert_eq!(
        sent.as_deref(),
        Ok(
            r#"{"client":"ios","app_version":"2026.11.30","app_build":"1000042","model":"iPhone15,2"}"#
        )
    );
    let sent = feedback_device(r#"{"client":"android","app_build":"2000000"}"#);
    assert_eq!(
        sent.as_deref(),
        Ok(r#"{"client":"android","app_build":"2000000"}"#)
    );
    for wrong in ["12345678", "1.0", "", "-1", "1e6", " 1", "１２"] {
        let device =
            serde_json::json!({ "client": "android", "app_build": wrong, "os_version": "14" });
        let sent = feedback_device(&device.to_string());
        assert_eq!(
            sent.as_deref(),
            Ok(r#"{"client":"android","os_version":"14"}"#),
            "{wrong}"
        );
    }
}

#[test]
fn a_feedbacks_device_leaves_out_what_is_not_in_its_format() {
    let sent = feedback_device(
        r#"{"model":"Alice's iPhone","app_version":"dev","os_version":"18.1 beta","client":"ios"}"#,
    );
    assert_eq!(sent.as_deref(), Ok(r#"{"client":"ios"}"#));
    let sent = feedback_device(
        r#"{"client":"android","app_version":"2026.11.21","os_version":"14","model":"SM-S918B"}"#,
    );
    assert_eq!(
        sent.as_deref(),
        Ok(
            r#"{"client":"android","os_version":"14","app_version":"2026.11.21","model":"SM-S918B"}"#
        )
    );
    for wrong in [
        r#"{"client":"web"}"#,
        r#"{"os_version":"18.1"}"#,
        r#"{"client":"ios","device_id":"0123456789abcdef0123456789abcdef"}"#,
        r#"{"client":"ios","os":"ios"}"#,
        r#"{"client":"ios","model":1}"#,
        r#"{"client":"ios","client":"ios"}"#,
        r#"["ios"]"#,
    ] {
        assert_eq!(feedback_device(wrong), Err(IDC_ERR_INPUT), "{wrong}");
    }
    assert_eq!(
        unsafe { idc_feedback_device(std::ptr::null(), 1, std::ptr::null_mut()) },
        IDC_ERR_ARGUMENT
    );
}
