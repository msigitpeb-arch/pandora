use std::path::Path;

pub(crate) fn relativize_tool_title(title: &str, worktree: &Path) -> String {
    let wt = normalize_worktree(worktree);
    if wt.is_empty() || wt == "/" {
        return title.to_owned();
    }
    let has_drive = is_drive_prefix(&wt);
    let mut out = String::with_capacity(title.len());
    let mut i = 0;
    while i < title.len() {
        if let Some((after_sep, token_end)) = match_wt_at(&title[i..], &wt, has_drive) {
            let rel = &title[i + after_sep..i + token_end];
            out.push_str(&rel.replace('\\', "/"));
            i += token_end;
        } else if let Some(ch) = title[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out
}

fn normalize_worktree(worktree: &Path) -> String {
    let raw = worktree.to_string_lossy().replace('\\', "/");
    let stripped = raw.strip_prefix("//?/").unwrap_or(&raw);
    if stripped.len() > 1 {
        stripped.trim_end_matches('/').to_owned()
    } else {
        stripped.to_owned()
    }
}

fn is_drive_prefix(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':'
}

fn match_wt_at(rest: &str, wt: &str, has_drive: bool) -> Option<(usize, usize)> {
    let mut offset = 0;
    if rest.len() >= 8 && rest[..8].eq_ignore_ascii_case("file:///") {
        offset = 8;
    } else if has_drive && (rest.starts_with('/') || rest.starts_with('\\')) {
        offset = 1;
    }
    let after_prefix = &rest[offset..];
    if after_prefix.len() <= wt.len() {
        return None;
    }
    if !matches_path_prefix(after_prefix, wt, has_drive) {
        return None;
    }
    let sep = after_prefix.as_bytes()[wt.len()];
    if sep != b'/' && sep != b'\\' {
        return None;
    }
    let after_sep = offset + wt.len() + 1;
    let token_end = find_token_end(rest, after_sep);
    Some((after_sep, token_end))
}

fn matches_path_prefix(haystack: &str, wt: &str, case_insensitive: bool) -> bool {
    let mut h = haystack.bytes();
    for w in wt.bytes() {
        let Some(c) = h.next() else {
            return false;
        };
        let norm_c = if c == b'\\' { b'/' } else { c };
        let eq = if case_insensitive {
            norm_c.eq_ignore_ascii_case(&w)
        } else {
            norm_c == w
        };
        if !eq {
            return false;
        }
    }
    true
}

fn find_token_end(s: &str, start: usize) -> usize {
    let mut end = start;
    for (idx, ch) in s[start..].char_indices() {
        if ch.is_whitespace() || matches!(ch, '"' | '\'' | ')' | ']') {
            break;
        }
        end = start + idx + ch.len_utf8();
    }
    end
}
