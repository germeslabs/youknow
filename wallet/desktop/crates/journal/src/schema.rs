use rusqlite::{Connection, TransactionBehavior};

use crate::error::{Error, Result};

/// "YKWJ". Tells our file from a database of another program.
const APPLICATION_ID: i64 = 0x594b_574a;

/// Migration `n` brings the schema from version `n` to `n + 1`. Never edit one that was released.
const MIGRATIONS: [&str; 1] = [include_str!("schema_v1.sql")];

fn pragma(connection: &Connection, name: &str) -> Result<i64> {
    Ok(connection.pragma_query_value(None, name, |row| row.get(0))?)
}

/// Brings the schema up to date. The version changes in the same transaction as the tables, so an interrupted
/// migration leaves the previous schema.
pub fn migrate(connection: &mut Connection, may_create: bool) -> Result<()> {
    let latest = MIGRATIONS.len() as i64;
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let version = pragma(&transaction, "user_version")?;
    let application = pragma(&transaction, "application_id")?;
    if version == 0 && application == 0 {
        let tables: i64 =
            transaction.query_row("SELECT count(*) FROM sqlite_schema", [], |row| row.get(0))?;
        if tables > 0 {
            return Err(Error::NotAJournal);
        }
        if !may_create {
            return Err(Error::Missing);
        }
    } else if application != APPLICATION_ID || version < 1 {
        return Err(Error::NotAJournal);
    }
    if version > latest {
        return Err(Error::NewerSchema(version));
    }
    if version < latest {
        for migration in &MIGRATIONS[version as usize..] {
            transaction.execute_batch(migration)?;
        }
        transaction.pragma_update(None, "application_id", APPLICATION_ID)?;
        transaction.pragma_update(None, "user_version", latest)?;
    }
    transaction.commit()?;
    Ok(())
}
