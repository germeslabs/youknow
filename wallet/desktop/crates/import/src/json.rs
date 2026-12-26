//! A flat JSON object whose values are strings, which is all that a key file may be. A general parser would accept
//! repeated keys and leave copies of a secret in buffers that nobody clears.

use zeroize::Zeroizing;

use crate::Secret;

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct NotFlatObject;

type Parsed<T> = Result<T, NotFlatObject>;

/// Keeps repeated keys, so that the caller can refuse them. Keys are secrets too: a wrong file can hold anything.
pub(crate) fn string_fields(text: &str) -> Parsed<Vec<(Secret, Secret)>> {
    let mut reader = Reader { rest: text };
    let mut fields = Vec::new();
    reader.expect('{')?;
    if !reader.accepts('}') {
        loop {
            let key = reader.string()?;
            reader.expect(':')?;
            fields.push((key, reader.string()?));
            if !reader.accepts(',') {
                break;
            }
        }
        reader.expect('}')?;
    }
    reader.skip_space();
    if reader.rest.is_empty() {
        Ok(fields)
    } else {
        Err(NotFlatObject)
    }
}

struct Reader<'a> {
    rest: &'a str,
}

impl Reader<'_> {
    fn skip_space(&mut self) {
        self.rest = self.rest.trim_start_matches([' ', '\t', '\n', '\r']);
    }

    fn accepts(&mut self, wanted: char) -> bool {
        self.skip_space();
        match self.rest.strip_prefix(wanted) {
            Some(rest) => {
                self.rest = rest;
                true
            }
            None => false,
        }
    }

    fn expect(&mut self, wanted: char) -> Parsed<()> {
        if self.accepts(wanted) {
            Ok(())
        } else {
            Err(NotFlatObject)
        }
    }

    fn next(&mut self) -> Parsed<char> {
        let mut chars = self.rest.chars();
        let next = chars.next().ok_or(NotFlatObject)?;
        self.rest = chars.as_str();
        Ok(next)
    }

    fn string(&mut self) -> Parsed<Secret> {
        self.expect('"')?;
        // An escape is never shorter than what it stands for, so the buffer never grows and leaves no old copy behind.
        let mut bytes = Zeroizing::new(Vec::with_capacity(self.rest.len()));
        loop {
            let char = match self.next()? {
                '"' => return Ok(Secret::new(std::mem::take(&mut *bytes))),
                '\\' => self.escape()?,
                '\0'..='\x1f' => return Err(NotFlatObject),
                char => char,
            };
            bytes.extend_from_slice(char.encode_utf8(&mut [0; 4]).as_bytes());
        }
    }

    fn escape(&mut self) -> Parsed<char> {
        Ok(match self.next()? {
            char @ ('"' | '\\' | '/') => char,
            'b' => '\x08',
            'f' => '\x0c',
            'n' => '\n',
            'r' => '\r',
            't' => '\t',
            'u' => {
                let mut code = 0;
                for _ in 0..4 {
                    code = code * 16 + self.next()?.to_digit(16).ok_or(NotFlatObject)?;
                }
                // Fails for surrogate pairs. No credential has a character that needs them.
                char::from_u32(code).ok_or(NotFlatObject)?
            }
            _ => return Err(NotFlatObject),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str) -> Parsed<Vec<(String, String)>> {
        let text_of = |secret: Secret| String::from_utf8(secret.expose().to_vec()).unwrap();
        Ok(string_fields(text)?
            .into_iter()
            .map(|(key, value)| (text_of(key), text_of(value)))
            .collect())
    }

    #[test]
    fn reads_fields_in_order_and_keeps_repeated_keys() {
        let fields = read(" {\"a\" : \"1\\n\\u0032\\/\",\r\n\t\"\\u0061\":\"é\"} \n").unwrap();
        assert_eq!(
            fields,
            [("a".into(), "1\n2/".into()), ("a".into(), "é".into())]
        );
        assert_eq!(read("{}"), Ok(vec![]));
    }

    #[test]
    fn refuses_everything_else() {
        for text in [
            "",
            "[]",
            "\"a\"",
            "{",
            "{\"a\"}",
            "{\"a\":}",
            "{\"a\":1}",
            "{\"a\":null}",
            "{\"a\":{}}",
            "{\"a\":[\"b\"]}",
            "{\"a\":\"b\",}",
            "{\"a\":\"b\"}}",
            "{\"a\":\"b\"} {}",
            "{'a':'b'}",
            "{a:\"b\"}",
            "{\"a\":\"b\" \"c\":\"d\"}",
            "{\"a\":\"\\x\"}",
            "{\"a\":\"\\u12\"}",
            "{\"a\":\"\\u+123\"}",
            "{\"a\":\"\\ud83d\\ude00\"}",
            "{\"a\":\"line\nbreak\"}",
            "{\"a\":\"b",
            "// note\n{}",
        ] {
            assert_eq!(read(text), Err(NotFlatObject), "{text}");
        }
    }
}
