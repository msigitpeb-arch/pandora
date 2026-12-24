use crate::commands::launch_browser;

const FORM_URL: &str =
    "https://github.com/msigitpeb-arch/pandora/issues/new?template=bug_report.yml";
/// Windows rejects longer URLs when it hands them to the browser.
const MAX_URL_BYTES: usize = 2048;
const MAX_TITLE_BYTES: usize = 300;
const MAX_VERSION_BYTES: usize = 60;
const CUT_NOTE: &str = "%0A...%20(cut%2C%20paste%20the%20copied%20report%20here)";

fn encode_char(ch: char) -> String {
    if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '.' | '_' | '~') {
        return ch.to_string();
    }
    let mut buf = [0u8; 4];
    ch.encode_utf8(&mut buf)
        .bytes()
        .map(|byte| format!("%{byte:02X}"))
        .collect()
}

fn encode_within(text: &str, budget: usize) -> (String, bool) {
    let mut encoded = String::new();
    for ch in text.chars() {
        let next = encode_char(ch);
        if encoded.len() + next.len() > budget {
            return (encoded, true);
        }
        encoded.push_str(&next);
    }
    (encoded, false)
}

fn issue_url(title: &str, version: &str, logs: &str) -> String {
    let (title, _) = encode_within(title, MAX_TITLE_BYTES);
    let (version, _) = encode_within(version, MAX_VERSION_BYTES);
    let mut url = format!("{FORM_URL}&title={title}&version={version}&logs=");
    let budget = MAX_URL_BYTES - url.len() - CUT_NOTE.len();
    let (logs, cut) = encode_within(logs, budget);
    url.push_str(&logs);
    if cut {
        url.push_str(CUT_NOTE);
    }
    url
}

/// Opens the prefilled bug form. The user reviews and submits it in the browser.
#[tauri::command]
pub async fn open_issue_report(title: String, version: String, logs: String) -> Result<(), String> {
    launch_browser(&issue_url(&title, &version, &logs))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_every_field_into_the_fixed_form() {
        let url = issue_url("a&b=c", "1.0.0-beta.4", "x y\n\"é\"");
        assert_eq!(
            url,
            format!("{FORM_URL}&title=a%26b%3Dc&version=1.0.0-beta.4&logs=x%20y%0A%22%C3%A9%22")
        );
    }

    #[test]
    fn cuts_long_reports_within_the_url_limit() {
        let long = "é&".repeat(5000);
        let url = issue_url(&long, &long, &long);
        assert!(url.len() <= MAX_URL_BYTES);
        assert!(url.ends_with(CUT_NOTE));
        assert!(url.contains("&logs=%C3%A9%26"));
    }
}
