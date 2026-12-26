//! `.claude.json` of Claude Code. It holds much more than servers, so an edit replaces only the text of our entry.

use std::fmt;

use serde::de::{Deserializer, MapAccess, Visitor};
use serde_json::Value;
use serde_json::value::RawValue;

use crate::entry::{Entry, Place, Scope};
use crate::launch::{Launch, SERVER_NAME};

const SERVERS: &str = "mcpServers";
/// Settings of an entry that do not change what it starts.
const HARMLESS: [&str; 2] = ["timeout", "alwaysLoad"];

pub fn entries(text: &str) -> Option<Vec<Entry>> {
    // Duplicate keys make it unclear which value counts, and `Value` would hide them.
    let top = members(text)?;
    if let Some(servers) = top.iter().find(|member| member.key == SERVERS) {
        members(servers.value)?;
    }

    let settings: Value = serde_json::from_str(text).ok()?;
    let mut found = Vec::new();
    collect(&settings, &Scope::User, &mut found)?;
    if let Some(projects) = settings.get("projects") {
        for (path, project) in projects.as_object()? {
            collect(project, &Scope::Project(path.clone()), &mut found)?;
        }
    }
    Some(found)
}

fn collect(owner: &Value, scope: &Scope, found: &mut Vec<Entry>) -> Option<()> {
    let Some(servers) = owner.get(SERVERS) else {
        return Some(());
    };
    for (server, entry) in servers.as_object()? {
        let text = |key: &str| entry.get(key).and_then(Value::as_str).map(str::to_owned);
        let args = entry.get("args").and_then(Value::as_array);
        let variables = entry.get("env").and_then(Value::as_object);
        let altered = entry.as_object().is_none_or(|fields| {
            fields.iter().any(|(key, value)| match key.as_str() {
                "command" => !value.is_string(),
                "args" => !value
                    .as_array()
                    .is_some_and(|args| args.iter().all(Value::is_string)),
                "type" => value != "stdio",
                "env" => !value
                    .as_object()
                    .is_some_and(|variables| variables.is_empty()),
                key => !HARMLESS.contains(&key),
            })
        });
        found.push(Entry {
            place: Place {
                server: server.clone(),
                scope: scope.clone(),
            },
            command: text("command"),
            args: args
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect(),
            url: text("url"),
            variables: variables
                .into_iter()
                .flat_map(|variables| variables.keys().cloned())
                .collect(),
            altered,
            needs_update: entry.get("alwaysLoad").is_none(),
        });
    }
    Some(())
}

/// The settings with our entry added, or with the command and arguments of the existing one replaced.
pub fn with_entry(text: &str, launch: &Launch) -> Option<String> {
    let top = members(text)?;
    let Some(servers) = value_of(&top, SERVERS) else {
        let servers = format!("{{\n    \"{SERVER_NAME}\": {}\n  }}", new_entry(launch));
        return insert(text, &top, SERVERS, &servers, 1);
    };
    let inner = members(servers)?;
    let servers_after = match value_of(&inner, SERVER_NAME) {
        None => insert(servers, &inner, SERVER_NAME, &new_entry(launch), 2)?,
        Some(entry) => {
            let command = replace(
                entry,
                value_of(&members(entry)?, "command")?,
                &json(launch.command()),
            );
            let args = replace(
                &command,
                value_of(&members(&command)?, "args")?,
                &args(launch),
            );
            // Earlier registrations did not wait for a slow server. Keep an explicit user choice.
            let fields = members(&args)?;
            let updated = if value_of(&fields, "alwaysLoad").is_none() {
                insert(&args, &fields, "alwaysLoad", "true", 3)?
            } else {
                args
            };
            replace(servers, entry, &updated)
        }
    };
    Some(replace(text, servers, &servers_after))
}

pub fn without_entry(text: &str) -> Option<String> {
    let top = members(text)?;
    let servers = value_of(&top, SERVERS)?;
    let inner = members(servers)?;
    let index = inner.iter().position(|member| member.key == SERVER_NAME)?;

    let end = |member: &Member| offset(servers, member.value) + member.value.len();
    let open = servers.find('{')? + 1;
    let (from, to) = if index > 0 {
        // With the comma before it.
        (end(&inner[index - 1]), end(&inner[index]))
    } else if let Some(next) = inner.get(1) {
        // With the comma after it, up to the next key. Only space and one comma stand between two members.
        let after = end(&inner[0]);
        let gap = servers[after..offset(servers, next.value)].find('"')?;
        let start = open + servers[open..].find('"')?;
        (start, after + gap)
    } else {
        (open, servers.rfind('}')?)
    };
    let mut servers_after = servers.to_owned();
    servers_after.replace_range(from..to, "");
    Some(replace(text, servers, &servers_after))
}

pub fn new_entry(launch: &Launch) -> String {
    // The same fields and order as `claude mcp add` writes, and `alwaysLoad`. Without it a session starts before a slow
    // server is ready, and `claude -p` can end without our tools. With it Claude Code waits up to 5 seconds.
    format!(
        "{{\n      \"type\": \"stdio\",\n      \"command\": {},\n      \"args\": {},\n      \"env\": {{}},\n      \"alwaysLoad\": true\n    }}",
        json(launch.command()),
        args(launch),
    )
}

fn args(launch: &Launch) -> String {
    let args = launch.args().map(|arg| format!("\n        {}", json(arg)));
    format!("[{}\n      ]", args.join(","))
}

/// Everything except our entry, to check that an edit did not touch it.
pub fn rest(text: &str) -> Option<Value> {
    let mut settings: Value = serde_json::from_str(text).ok()?;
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

struct Member<'a> {
    key: String,
    /// A part of the parsed text, so its address says where it stands.
    value: &'a str,
}

/// The members of a JSON object, or nothing if it is not one or repeats a key.
fn members(text: &str) -> Option<Vec<Member<'_>>> {
    struct Members;
    impl<'de> Visitor<'de> for Members {
        type Value = Vec<Member<'de>>;

        fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
            formatter.write_str("an object")
        }

        fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
            let mut members: Self::Value = Vec::new();
            while let Some((key, value)) = map.next_entry::<String, &'de RawValue>()? {
                if members.iter().any(|member| member.key == key) {
                    return Err(serde::de::Error::custom("repeated key"));
                }
                members.push(Member {
                    key,
                    value: value.get(),
                });
            }
            Ok(members)
        }
    }
    let mut json = serde_json::Deserializer::from_str(text);
    let members = json.deserialize_map(Members).ok()?;
    json.end().ok()?;
    Some(members)
}

fn value_of<'a>(members: &[Member<'a>], key: &str) -> Option<&'a str> {
    members
        .iter()
        .find(|member| member.key == key)
        .map(|member| member.value)
}

fn offset(text: &str, part: &str) -> usize {
    part.as_ptr() as usize - text.as_ptr() as usize
}

fn replace(text: &str, part: &str, with: &str) -> String {
    let start = offset(text, part);
    format!("{}{with}{}", &text[..start], &text[start + part.len()..])
}

/// Adds a member at the end of an object that stands `depth` levels deep.
fn insert(
    object: &str,
    members: &[Member],
    key: &str,
    value: &str,
    depth: usize,
) -> Option<String> {
    let pad = "  ".repeat(depth);
    let member = format!("\n{pad}{}: {value}", json(key));
    Some(match members.last() {
        Some(last) => {
            let end = offset(object, last.value) + last.value.len();
            format!("{},{member}{}", &object[..end], &object[end..])
        }
        None => {
            let open = object.find('{')?;
            let close = object.rfind('}')?;
            let outer = "  ".repeat(depth - 1);
            format!("{}{member}\n{outer}{}", &object[..=open], &object[close..])
        }
    })
}

fn json(text: &str) -> String {
    serde_json::to_string(text).expect("a string is always valid JSON")
}
