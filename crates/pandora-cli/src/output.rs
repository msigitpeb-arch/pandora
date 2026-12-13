use serde_json::Value;

use crate::client::CliError;

pub fn print_json(val: &Value) -> Result<(), CliError> {
    let raw = serde_json::to_string(val).map_err(|e| CliError::Core(e.to_string()))?;
    println!("{raw}");
    Ok(())
}

pub fn print_table(headers: &[&str], rows: &[Vec<String>]) {
    if rows.is_empty() {
        println!("(kosong)");
        return;
    }
    let mut widths: Vec<usize> = headers.iter().map(|h| h.len()).collect();
    for row in rows {
        for (i, cell) in row.iter().enumerate() {
            if let Some(w) = widths.get_mut(i) {
                *w = (*w).max(cell.len());
            }
        }
    }
    print_row(
        &headers.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>(),
        &widths,
    );
    for row in rows {
        print_row(row, &widths);
    }
}

fn print_row(cols: &[String], widths: &[usize]) {
    let last = cols.len().saturating_sub(1);
    for (i, col) in cols.iter().enumerate() {
        if i == last {
            print!("{col}");
        } else {
            let w = widths.get(i).copied().unwrap_or(0);
            print!("{col:<w$}  ");
        }
    }
    println!();
}

pub fn str_field(val: &Value, key: &str) -> String {
    match val.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Null) | None => "-".to_owned(),
        Some(other) => other.to_string(),
    }
}

pub fn print_status(val: &Value) {
    println!(
        "version={} pid={} uptime={}s",
        str_field(val, "version"),
        str_field(val, "pid"),
        str_field(val, "uptime_secs")
    );
}

pub fn print_ok(label: &str) {
    println!("{label}");
}

pub fn print_projects(val: &Value) {
    let rows = val
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|p| {
                    vec![
                        str_field(p, "id"),
                        str_field(p, "name"),
                        str_field(p, "branch"),
                        str_field(p, "dirty"),
                        str_field(p, "path"),
                    ]
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    print_table(&["ID", "NAME", "BRANCH", "DIRTY", "PATH"], &rows);
}

pub fn print_orchs(val: &Value) {
    let rows = val
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|o| {
                    vec![
                        str_field(o, "id"),
                        str_field(o, "number"),
                        str_field(o, "slug"),
                        str_field(o, "agent"),
                        str_field(o, "pane_id"),
                        str_field(o, "branch"),
                    ]
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    print_table(&["ID", "NO", "SLUG", "AGENT", "PANE", "BRANCH"], &rows);
}

pub fn print_agents(val: &Value) {
    let rows = val
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|a| {
                    vec![
                        str_field(a, "id"),
                        str_field(a, "name"),
                        str_field(a, "installed"),
                        str_field(a, "version"),
                    ]
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    print_table(&["ID", "NAME", "INSTALLED", "VERSION"], &rows);
}

pub fn print_panes(val: &Value) {
    let rows = val
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|p| {
                    vec![
                        str_field(p, "id"),
                        format_pane_status(p.get("status")),
                        str_field(p, "command"),
                        str_field(p, "cwd"),
                    ]
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    print_table(&["ID", "STATUS", "COMMAND", "CWD"], &rows);
}

fn format_pane_status(status: Option<&Value>) -> String {
    match status {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Object(map)) => {
            if let Some(exited) = map.get("exited") {
                format!("exited({})", str_field(exited, "code"))
            } else {
                Value::Object(map.clone()).to_string()
            }
        }
        _ => "-".to_owned(),
    }
}

pub fn print_screen(val: &Value) {
    if let Some(lines) = val.get("lines").and_then(|v| v.as_array()) {
        for line in lines {
            println!("{}", line.as_str().unwrap_or_default());
        }
    }
}

pub fn print_tasks(val: &Value) {
    let rows = val
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|t| {
                    vec![
                        str_field(t, "id"),
                        str_field(t, "status"),
                        str_field(t, "agent"),
                        str_field(t, "title"),
                    ]
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    print_table(&["ID", "STATUS", "AGENT", "TITLE"], &rows);
}

pub fn print_inbox(val: &Value) {
    let rows = val
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|m| {
                    vec![
                        str_field(m, "id"),
                        str_field(m, "worker_id"),
                        str_field(m, "kind"),
                        str_field(m, "read"),
                        str_field(m, "body"),
                    ]
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    print_table(&["ID", "WORKER", "KIND", "READ", "BODY"], &rows);
}

pub fn print_notifications(val: &Value) {
    let rows = val
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|n| {
                    vec![
                        str_field(n, "id"),
                        str_field(n, "kind"),
                        str_field(n, "title"),
                        str_field(n, "action"),
                        str_field(n, "read"),
                    ]
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    print_table(&["ID", "KIND", "TITLE", "ACTION", "READ"], &rows);
}
