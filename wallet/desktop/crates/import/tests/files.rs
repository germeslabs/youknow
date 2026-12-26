//! What counts as a valid selection of files.

use base64ct::{Base64, Encoding};
use youknow_wallet_import::parse::{ImportError, buyer_file, portal_files};
use youknow_wallet_import::source::{MAX_FILE_BYTES, SourceError, read_selected_file};
use youknow_wallet_import::testing::{Marker, text};
use youknow_wallet_import::{ORIGINAL_FILES_WARNING, Secret};

fn key_file(content: &str) -> Result<(), ImportError> {
    portal_files(&text(content), &Marker::new(1).wallet_secret_file()).map(drop)
}

fn wallet_file(content: &str) -> Result<(), ImportError> {
    portal_files(&Marker::new(1).key_file(), &text(content)).map(drop)
}

fn buyer_lines(marker: &Marker) -> [String; 3] {
    [
        format!("CDP_KEY_ID={}", marker.key_id),
        format!("CDP_KEY_SECRET={}", marker.key_secret),
        format!("CDP_WALLET_SECRET={}", marker.wallet_secret),
    ]
}

const P256: &[u8] = &[0x2a, 0x86, 0x48, 0xce, 0x3d, 3, 1, 7];
/// The curve of Ethereum.
const SECP256K1: &[u8] = &[0x2b, 0x81, 4, 0, 0x0a];

/// One DER element. All of them are short here.
fn der(tag: u8, parts: &[&[u8]]) -> Vec<u8> {
    let content = parts.concat();
    let mut element = vec![tag, u8::try_from(content.len()).unwrap()];
    element.extend(content);
    element
}

/// The key `[7; 32]` as `openssl` writes it without the public half, first as SEC1 PEM, then as PKCS#8 in base64.
fn key_on(curve: &[u8]) -> (String, String) {
    let curve = der(6, &[curve]);
    let private = der(4, &[&[7; 32]]);
    let sec1 = der(0x30, &[&[2, 1, 1], &private, &der(0xa0, &[&curve])]);
    let body = Base64::encode_string(&sec1);
    let lines: Vec<&str> = body
        .as_bytes()
        .chunks(64)
        .map(|line| std::str::from_utf8(line).unwrap())
        .collect();
    let pem = format!(
        "-----BEGIN EC PRIVATE KEY-----\\n{}\\n-----END EC PRIVATE KEY-----\\n",
        lines.join("\\n")
    );

    let algorithm = der(
        0x30,
        &[&der(6, &[&[0x2a, 0x86, 0x48, 0xce, 0x3d, 2, 1]]), &curve],
    );
    let inner = der(4, &[&der(0x30, &[&[2, 1, 1], &private])]);
    (
        pem,
        Base64::encode_string(&der(0x30, &[&[2, 1, 0], &algorithm, &inner])),
    )
}

#[test]
fn reads_the_files_of_the_portal() {
    let marker = Marker::new(1);
    assert!(
        marker.is_same(&portal_files(&marker.key_file(), &marker.wallet_secret_file()).unwrap())
    );

    let owner = "organizations/01234567-89ab-cdef-0123-456789abcdef/apiKeys/01234567-89AB-cdef-0123-456789abcdef";
    let pem = marker.ecdsa_pem.replace('\n', "\\n");
    let older = format!("{{\r\n  \"name\": \"{owner}\",\r\n  \"privateKey\": \"{pem}\"\r\n}}\r\n");
    let secrets = portal_files(
        &text(&older),
        &text(&format!("{}\r\n", marker.wallet_secret)),
    )
    .unwrap();
    assert_eq!(secrets.api_key().key_id.expose(), owner.as_bytes());
    assert_eq!(
        secrets.api_key().key_secret.expose(),
        marker.ecdsa_pem.as_bytes()
    );
    assert_eq!(
        secrets.wallet_secret().expose(),
        marker.wallet_secret.as_bytes()
    );

    assert_eq!(
        key_file(&format!(
            r#"{{"secret":"{}","id":"{}"}}"#,
            marker.key_secret, marker.key_id
        )),
        Ok(())
    );
}

#[test]
fn reads_the_buyer_file_in_any_order() {
    let marker = Marker::new(1);
    let [id, secret, wallet] = buyer_lines(&marker);
    assert!(
        marker.is_same(&buyer_file(&text(&format!("{wallet}\r\n\r\n{id}\r\n{secret}"))).unwrap())
    );
    assert!(marker.is_same(&buyer_file(&text(&format!("{id}\n{secret}\n{wallet}\n"))).unwrap()));
}

#[test]
fn refuses_repeated_unknown_and_missing_fields() {
    let Marker {
        key_id, key_secret, ..
    } = Marker::new(1);
    let id = format!(r#""id":"{key_id}""#);
    let secret = format!(r#""privateKey":"{key_secret}""#);
    for (fields, expected) in [
        (format!("{id},{id},{secret}"), ImportError::DuplicateField),
        // The same field under its other name, or written with an escape.
        (
            format!(r#"{id},"name":"{key_id}",{secret}"#),
            ImportError::DuplicateField,
        ),
        (
            format!(r#"{id},"\u0069d":"{key_id}",{secret}"#),
            ImportError::DuplicateField,
        ),
        (
            format!(r#"{id},{secret},"secret":"{key_secret}""#),
            ImportError::DuplicateField,
        ),
        (
            format!(r#"{id},{secret},"role":"admin""#),
            ImportError::UnknownField,
        ),
        (
            format!(r#"{id},{secret},"Id":"{key_id}""#),
            ImportError::UnknownField,
        ),
        (
            format!(r#"{id},{secret},"walletSecret":"x""#),
            ImportError::UnknownField,
        ),
        (
            format!(r#"{id},{secret},"permissions":["export"]"#),
            ImportError::Format,
        ),
        (id.clone(), ImportError::MissingField),
        (secret.clone(), ImportError::MissingField),
        (format!(r#""id":"",{secret}"#), ImportError::MissingField),
        (String::new(), ImportError::MissingField),
    ] {
        assert_eq!(
            key_file(&format!("{{{fields}}}")),
            Err(expected),
            "{fields}"
        );
    }
    assert_eq!(wallet_file(""), Err(ImportError::MissingField));

    let [id, secret, wallet] = buyer_lines(&Marker::new(1));
    for (lines, expected) in [
        (format!("{id}\n{secret}"), ImportError::MissingField),
        (
            format!("{id}\n{secret}\nCDP_WALLET_SECRET="),
            ImportError::MissingField,
        ),
        (
            format!("{id}\n{id}\n{secret}\n{wallet}"),
            ImportError::DuplicateField,
        ),
        (
            format!("{id}\n{secret}\n{wallet}\nCDP_ADMIN_KEY=x"),
            ImportError::UnknownField,
        ),
        (
            format!("{id}\n{secret}\n{wallet}\nSELLER_CDP_KEY_ID=x"),
            ImportError::UnknownField,
        ),
    ] {
        assert_eq!(
            buyer_file(&text(&lines)).map(drop),
            Err(expected),
            "{lines}"
        );
    }
}

#[test]
fn never_interprets_shell_syntax() {
    let [id, secret, wallet] = buyer_lines(&Marker::new(1));
    let with_id = |line: &str| buyer_file(&text(&format!("{line}\n{secret}\n{wallet}"))).map(drop);
    let value = &id["CDP_KEY_ID=".len()..];
    assert_eq!(
        with_id(&format!("export {id}")),
        Err(ImportError::UnknownField)
    );
    assert_eq!(with_id(&format!(" {id}")), Err(ImportError::UnknownField));
    assert_eq!(with_id(&format!("# note\n{id}")), Err(ImportError::Format));
    for changed in [
        format!("\"{value}\""),
        format!("'{value}'"),
        format!(" {value}"),
        format!("{value} "),
        format!("{value} # id"),
        "$(cat id)".into(),
        "`cat id`".into(),
        "${CDP_KEY_ID}".into(),
        "$HOME".into(),
    ] {
        assert_eq!(
            with_id(&format!("CDP_KEY_ID={changed}")),
            Err(ImportError::KeyId),
            "{changed}"
        );
    }
}

#[test]
fn refuses_other_encodings_and_large_input() {
    let marker = Marker::new(1);
    let key = marker.key_file();
    let mut with_mark = vec![0xef, 0xbb, 0xbf];
    with_mark.extend(key.expose());
    let wide: Vec<u8> = key.expose().iter().flat_map(|&byte| [byte, 0]).collect();
    for bytes in [
        with_mark,
        wide,
        vec![0xff, 0xfe],
        b"{\"id\":\"\xff\"}".to_vec(),
    ] {
        let result = portal_files(&Secret::new(bytes), &marker.wallet_secret_file());
        assert_eq!(result.map(drop), Err(ImportError::Encoding));
    }
    assert_eq!(
        key_file(&" ".repeat(MAX_FILE_BYTES + 1)),
        Err(ImportError::TooLarge)
    );
    assert_eq!(
        wallet_file(&"A".repeat(MAX_FILE_BYTES + 1)),
        Err(ImportError::TooLarge)
    );
}

#[test]
fn refuses_damaged_credentials() {
    let marker = Marker::new(1);
    let with =
        |id: &str, secret: &str| key_file(&format!(r#"{{"id":"{id}","privateKey":"{secret}"}}"#));
    for id in [
        "buyer",
        "01234567-1111-4222-8333-44444444444",
        "01234567_1111_4222_8333_444444444444",
        "organizations/a/apiKeys/b",
    ] {
        assert_eq!(
            with(id, &marker.key_secret),
            Err(ImportError::KeyId),
            "{id}"
        );
    }
    let secret = &marker.key_secret;
    // The public half of the first key does not belong to the private half of the second.
    let other = Base64::decode_vec(&Marker::new(2).key_secret).unwrap();
    let mut mixed = Base64::decode_vec(secret).unwrap();
    mixed[..32].copy_from_slice(&other[..32]);
    for damaged in [
        secret[..80].to_owned(),
        secret.trim_end_matches('=').to_owned(),
        format!("{secret} "),
        format!("{}\\n{}", &secret[..40], &secret[40..]),
        Base64::encode_string(&mixed),
        marker
            .ecdsa_pem
            .replace('\n', "\\n")
            .replacen("AQEE", "AQEF", 1),
        marker.ecdsa_pem.replace('\n', " "),
    ] {
        assert_eq!(
            with(&marker.key_id, &damaged),
            Err(ImportError::KeySecret),
            "{damaged}"
        );
    }
    let wallet = &marker.wallet_secret;
    for damaged in [
        wallet[..100].to_owned(),
        format!(" {wallet}"),
        format!("{wallet}\n\n"),
        "not a secret".to_owned(),
    ] {
        assert_eq!(
            wallet_file(&damaged),
            Err(ImportError::WalletSecret),
            "{damaged}"
        );
    }
}

#[test]
fn refuses_credentials_of_another_kind() {
    let marker = Marker::new(1);
    let secret = |value: &str| {
        key_file(&format!(
            r#"{{"id":"{}","privateKey":"{value}"}}"#,
            marker.key_id
        ))
    };
    let private_key = "0x".to_owned() + &"ab".repeat(32);
    let phrase = "test ".repeat(11) + "junk";
    for value in [private_key.as_str(), &private_key[2..], &phrase] {
        assert_eq!(secret(value), Err(ImportError::WalletKeyOrPhrase));
        assert_eq!(key_file(value), Err(ImportError::WalletKeyOrPhrase));
        assert_eq!(wallet_file(value), Err(ImportError::WalletKeyOrPhrase));
        assert_eq!(
            buyer_file(&text(value)).map(drop),
            Err(ImportError::WalletKeyOrPhrase)
        );
    }

    let swapped = portal_files(&marker.wallet_secret_file(), &marker.key_file());
    assert_eq!(swapped.map(drop), Err(ImportError::Swapped));
    assert_eq!(secret(&marker.wallet_secret), Err(ImportError::Swapped));
    assert_eq!(wallet_file(&marker.key_secret), Err(ImportError::Swapped));

    let (pem, pkcs8) = key_on(P256);
    assert_eq!(
        (secret(&pem), wallet_file(&pkcs8)),
        (Ok(()), Ok(())),
        "the same bytes on the right curve"
    );
    let (pem, pkcs8) = key_on(SECP256K1);
    assert_eq!(
        (secret(&pem), wallet_file(&pkcs8)),
        (Err(ImportError::KeySecret), Err(ImportError::WalletSecret))
    );
}

#[test]
fn reads_a_selected_file_without_changing_it() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("marker-file-name.json");
    let content = Marker::new(1).key_file();
    std::fs::write(&path, content.expose()).unwrap();
    let before = std::fs::metadata(&path).unwrap().modified().unwrap();
    assert_eq!(
        read_selected_file(&path).unwrap().expose(),
        content.expose()
    );
    assert_eq!(std::fs::read(&path).unwrap(), content.expose());
    assert_eq!(
        std::fs::metadata(&path).unwrap().modified().unwrap(),
        before
    );
    assert!(ORIGINAL_FILES_WARNING.contains("backups"));

    std::fs::write(&path, vec![b' '; MAX_FILE_BYTES]).unwrap();
    assert_eq!(
        read_selected_file(&path).unwrap().expose().len(),
        MAX_FILE_BYTES
    );
    std::fs::write(&path, vec![b' '; MAX_FILE_BYTES + 1]).unwrap();
    assert_eq!(
        read_selected_file(&path).map(drop),
        Err(SourceError::TooLarge)
    );
    assert_eq!(
        read_selected_file(folder.path()).map(drop),
        Err(SourceError::NotAFile)
    );
    let missing = read_selected_file(&folder.path().join("marker-file-name-2.json")).unwrap_err();
    assert_eq!(missing, SourceError::Unreadable);
    assert!(!format!("{missing} {missing:?}").contains("marker"));
}

#[cfg(unix)]
#[test]
fn does_not_wait_for_a_named_pipe() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("pipe");
    assert!(
        std::process::Command::new("mkfifo")
            .arg(&path)
            .status()
            .unwrap()
            .success()
    );
    assert_eq!(
        read_selected_file(&path).map(drop),
        Err(SourceError::NotAFile)
    );
}
