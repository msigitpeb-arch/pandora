pub fn parser_lines(parser: &vt100::Parser) -> Vec<String> {
    let screen = parser.screen();
    let (_, cols) = screen.size();
    screen
        .rows(0, cols)
        .map(|line| line.trim_end_matches(' ').to_owned())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parser_strips_ansi_and_trailing_spaces() {
        let mut parser = vt100::Parser::new(4, 20, 0);
        parser.process(b"\x1b[32mhello\x1b[0m   \r\n\x1b[1;31mworld\x1b[0m");
        let lines = parser_lines(&parser);
        assert_eq!(lines.len(), 4);
        assert_eq!(lines[0], "hello");
        assert_eq!(lines[1], "world");
        assert_eq!(lines[2], "");
        assert_eq!(lines[3], "");
    }

    #[test]
    fn resize_updates_parser_dimensions() {
        let mut parser = vt100::Parser::new(24, 80, 0);
        assert_eq!(parser.screen().size(), (24, 80));
        parser.set_size(40, 120);
        assert_eq!(parser.screen().size(), (40, 120));
        assert_eq!(parser_lines(&parser).len(), 40);
    }
}
