use std::process::ExitCode;

#[derive(Debug, PartialEq, Eq)]
enum Command {
    Version,
    Usage,
}

fn parse_args<'a, I>(args: I) -> Command
where
    I: IntoIterator<Item = &'a str>,
{
    let mut iter = args.into_iter();
    let _program = iter.next();
    match (iter.next(), iter.next()) {
        (Some("--version"), None) => Command::Version,
        _ => Command::Usage,
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
    match parse_args(arg_refs) {
        Command::Version => {
            println!("pandora {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Command::Usage => {
            eprintln!("Usage: pandora --version");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_version_flag() {
        assert_eq!(parse_args(["pandora", "--version"]), Command::Version);
    }

    #[test]
    fn unknown_or_missing_args_return_usage() {
        assert_eq!(parse_args(["pandora"]), Command::Usage);
        assert_eq!(parse_args(["pandora", "--help"]), Command::Usage);
        assert_eq!(
            parse_args(["pandora", "--version", "extra"]),
            Command::Usage
        );
    }
}
