//! `config.toml` of Codex. People edit it by hand, so comments, order and layout stay.

use serde_json::Value;
use toml_edit::{Array, Decor, DocumentMut, InlineTable, Item, Table, TableLike, value};

use crate::entry::{Entry, Place, Scope};
use crate::launch::{Launch, SERVER_NAME};

const SERVERS: &str = "mcp_servers";
/// Settings of an entry that do not change what it starts.
const HARMLESS: [&str; 9] = [
    "enabled",
    "required",
    "startup_timeout_sec",
    "startup_timeout_ms",
    "tool_timeout_sec",
    "enabled_tools",
    "disabled_tools",
    "default_tools_approval_mode",
    "tools",
];

pub fn entries(text: &str) -> Option<Vec<Entry>> {
    let document: DocumentMut = text.parse().ok()?;
    let Some(servers) = document.get(SERVERS) else {
        return Some(Vec::new());
    };
    let entries = servers.as_table_like()?.iter().map(|(server, entry)| {
        let text = |key: &str| entry.get(key).and_then(Item::as_str).map(str::to_owned);
        let names = |key: &str| {
            entry
                .get(key)
                .and_then(Item::as_table_like)
                .into_iter()
                .flat_map(|table| table.iter().map(|(name, _)| name.to_owned()))
                .collect::<Vec<_>>()
        };
        let strings = |key: &str| {
            entry
                .get(key)
                .and_then(Item::as_array)
                .into_iter()
                .flatten()
                .filter_map(|item| item.as_str().map(str::to_owned))
                .collect::<Vec<_>>()
        };
        let altered = entry.as_table_like().is_none_or(|fields| {
            fields.iter().any(|(key, field)| match key {
                "command" => !field.is_str(),
                "args" => !field
                    .as_array()
                    .is_some_and(|args| args.iter().all(toml_edit::Value::is_str)),
                key => !HARMLESS.contains(&key),
            })
        });
        Entry {
            place: Place {
                server: server.to_owned(),
                scope: Scope::User,
            },
            command: text("command"),
            args: strings("args"),
            url: text("url"),
            variables: [names("env"), strings("env_vars")].concat(),
            altered,
            needs_update: false,
        }
    });
    Some(entries.collect())
}

/// The settings with our entry added, or with the command and arguments of the existing one replaced.
pub fn with_entry(text: &str, launch: &Launch) -> Option<String> {
    let mut document: DocumentMut = text.parse().ok()?;
    if !document.contains_key(SERVERS) {
        let mut servers = Table::new();
        // Without this the file gets an extra empty `[mcp_servers]`.
        servers.set_implicit(true);
        document.insert(SERVERS, Item::Table(servers));
    }
    let servers = document.get_mut(SERVERS)?;
    let inline = servers.is_inline_table();
    let servers = servers.as_table_like_mut()?;
    if let Some(entry) = servers.get_mut(SERVER_NAME) {
        fill(entry.as_table_like_mut()?, launch);
    } else if inline {
        let mut entry = InlineTable::new();
        fill(&mut entry, launch);
        servers.insert(SERVER_NAME, value(entry));
    } else {
        servers.insert(SERVER_NAME, Item::Table(new_table(launch)));
    }
    Some(document.to_string())
}

pub fn without_entry(text: &str) -> Option<String> {
    let mut document: DocumentMut = text.parse().ok()?;
    let servers = document.get_mut(SERVERS)?.as_table_like_mut()?;
    let index = servers.iter().position(|(name, _)| name == SERVER_NAME)?;
    let mut comments = String::new();
    if let Some(key) = servers.key(SERVER_NAME) {
        keep_comments(key.leaf_decor(), &mut comments);
    }
    let entry = servers.remove(SERVER_NAME)?;
    comments_of(&entry, &mut comments);
    if comments.is_empty() {
        return Some(document.to_string());
    }

    // For the parser a comment belongs to what follows it, so the ones above and in our entry would go with it. They can be
    // anything, such as another server that the user switched off. Now they belong to what comes next.
    let position = entry.as_table().and_then(Table::position);
    if let Some(position) = position {
        if let Some(next) = next_table(document.as_table_mut(), position) {
            prepend(next.decor_mut(), &comments);
            return Some(document.to_string());
        }
    } else {
        let servers = document.get_mut(SERVERS)?.as_table_like_mut()?;
        let next = servers
            .iter()
            .skip(index)
            .find(|(_, item)| item.is_value())
            .map(|(name, _)| name.to_owned());
        if let Some(mut key) = next.and_then(|name| servers.key_mut(&name)) {
            prepend(key.leaf_decor_mut(), &comments);
            return Some(document.to_string());
        }
        let position = document
            .get(SERVERS)
            .and_then(Item::as_table)
            .and_then(Table::position);
        if let Some(next) =
            position.and_then(|position| next_table(document.as_table_mut(), position))
        {
            prepend(next.decor_mut(), &comments);
            return Some(document.to_string());
        }
    }
    let trailing = document.trailing().as_str().unwrap_or_default();
    let trailing = format!("{comments}{trailing}");
    document.set_trailing(trailing);
    Some(document.to_string())
}

/// The comments above each line of an entry. The one behind a value is about that value and goes with it.
fn comments_of(item: &Item, comments: &mut String) {
    let Some(table) = item.as_table() else {
        return;
    };
    keep_comments(table.decor(), comments);
    for (name, item) in table {
        if let Some(key) = table.key(name) {
            keep_comments(key.leaf_decor(), comments);
        }
        comments_of(item, comments);
    }
}

/// Without the blank lines after the last comment. A place without comments adds nothing.
fn keep_comments(decor: &Decor, comments: &mut String) {
    let above = decor.prefix().and_then(|prefix| prefix.as_str());
    for (index, _) in above.unwrap_or_default().rmatch_indices('#').take(1) {
        let above = above.unwrap_or_default();
        let end = above[index..]
            .find('\n')
            .map_or(above.len(), |end| index + end);
        comments.push_str(&above[..end]);
        comments.push('\n');
    }
}

fn prepend(decor: &mut Decor, comments: &str) {
    let above = decor.prefix().and_then(|prefix| prefix.as_str());
    let above = format!("{comments}{}", above.unwrap_or_default());
    decor.set_prefix(above);
}

/// The table whose header is the first one below this place in the file.
fn next_table(table: &mut Table, after: isize) -> Option<&mut Table> {
    fn first(table: &Table, after: isize) -> Option<isize> {
        let below = table.iter().flat_map(|(_, item)| -> Vec<&Table> {
            match item {
                Item::Table(table) => vec![table],
                Item::ArrayOfTables(tables) => tables.iter().collect(),
                _ => Vec::new(),
            }
        });
        below
            .flat_map(|table| {
                // A table without a header of its own has no place for a comment.
                let own = table.position().filter(|position| {
                    *position > after && !table.is_implicit() && !table.is_dotted()
                });
                [own, first(table, after)]
            })
            .flatten()
            .min()
    }
    fn at(table: &mut Table, position: isize) -> Option<&mut Table> {
        for (_, item) in table.iter_mut() {
            let below: Vec<&mut Table> = match item {
                Item::Table(table) => vec![table],
                Item::ArrayOfTables(tables) => tables.iter_mut().collect(),
                _ => Vec::new(),
            };
            for table in below {
                if table.position() == Some(position) && !table.is_implicit() && !table.is_dotted()
                {
                    return Some(table);
                }
                if let Some(found) = at(table, position) {
                    return Some(found);
                }
            }
        }
        None
    }
    let position = first(table, after)?;
    at(table, position)
}

pub fn new_entry(launch: &Launch) -> String {
    format!("[{SERVERS}.{SERVER_NAME}]\n{}", new_table(launch))
}

/// Everything except our entry, to check that an edit did not touch it.
pub fn rest(text: &str) -> Option<Value> {
    let mut settings: Value = toml_edit::de::from_str(text).ok()?;
    let fields = settings.as_object_mut()?;
    if let Some(servers) = fields.get_mut(SERVERS) {
        let servers = servers.as_object_mut()?;
        servers.remove(SERVER_NAME);
        if servers.is_empty() {
            fields.remove(SERVERS);
        }
    }
    Some(settings)
}

fn new_table(launch: &Launch) -> Table {
    let mut table = Table::new();
    fill(&mut table, launch);
    table
}

/// Not `required`, although Codex would then wait for a slow server: it would not start at all with a broken one, or after
/// the app was removed.
fn fill(entry: &mut dyn TableLike, launch: &Launch) {
    set(entry, "command", launch.command().into());
    set(entry, "args", Array::from_iter(launch.args()).into());
}

/// Replaces only the value, a comment behind it stays.
fn set(entry: &mut dyn TableLike, key: &str, mut new: toml_edit::Value) {
    if let Some(old) = entry.get(key).and_then(Item::as_value) {
        *new.decor_mut() = old.decor().clone();
    }
    entry.insert(key, Item::Value(new));
}
