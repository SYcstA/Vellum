//! Changes that must happen as a whole. tauri-plugin-sql runs every statement of the page
//! by itself, so one that stops halfway would leave half of the data.
use serde_json::Value;
use sqlx::{Pool, Sqlite};
use tauri_plugin_sql::{DbInstances, DbPool};

/// A statement and its values.
type Statement = (String, Vec<Value>);

/// Runs all statements or, if one fails or Vellum ends before the last, none of them.
/// `db` is the address the page opened the database with. Only for the main window: it
/// makes the changes for all others, which may not write to the database either.
#[tauri::command]
pub async fn run_transaction(
    window: tauri::WebviewWindow,
    pools: tauri::State<'_, DbInstances>,
    db: String,
    statements: Vec<Statement>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window may change the data".into());
    }
    let pool = match pools.0.read().await.get(&db) {
        Some(DbPool::Sqlite(pool)) => pool.clone(),
        None => return Err("The database is not open".into()),
    };
    all_or_nothing(&pool, statements)
        .await
        .map_err(|e| e.to_string())
}

async fn all_or_nothing(pool: &Pool<Sqlite>, statements: Vec<Statement>) -> sqlx::Result<()> {
    // Taken back when it is dropped before the commit, also by SQLite at the next start.
    let mut change = pool.begin().await?;
    for (sql, values) in &statements {
        let mut query = sqlx::query(sql);
        for value in values {
            query = match value {
                Value::Null => query.bind(None::<String>),
                Value::Number(n) if n.is_i64() => query.bind(n.as_i64()),
                Value::Number(n) => query.bind(n.as_f64()),
                Value::String(text) => query.bind(text),
                other => query.bind(other.to_string()),
            };
        }
        query.execute(&mut *change).await?;
    }
    change.commit().await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::TempDir;
    use serde_json::json;
    use sqlx::sqlite::SqliteConnectOptions;

    /// A database file with one tag and its task, open as the plugin opens it.
    async fn open(dir: &TempDir) -> Pool<Sqlite> {
        let file = SqliteConnectOptions::new()
            .filename(dir.0.join("test.db"))
            .create_if_missing(true);
        let pool = Pool::connect_with(file).await.unwrap();
        for sql in [
            "CREATE TABLE Tags (ID INTEGER PRIMARY KEY, Name TEXT NOT NULL UNIQUE)",
            "CREATE TABLE Tasks (ID INTEGER PRIMARY KEY, Title TEXT, Place INTEGER, Tag INTEGER NOT NULL REFERENCES Tags(ID))",
            "INSERT INTO Tags VALUES (1, 'Old')",
            "INSERT INTO Tasks VALUES (1, 'Old task', 7, 1)",
        ] {
            sqlx::query(sql).execute(&pool).await.unwrap();
        }
        pool
    }

    async fn tasks(pool: &Pool<Sqlite>) -> Vec<(i64, String, Option<i64>)> {
        sqlx::query_as("SELECT ID, Title, Place FROM Tasks ORDER BY ID")
            .fetch_all(pool)
            .await
            .unwrap()
    }

    /// In the form in which the page sends it (src/store/db.ts).
    fn replacement(tag_of_second_task: i64) -> Vec<Statement> {
        let task = "INSERT INTO Tasks VALUES (?1, ?2, ?3, ?4)";
        serde_json::from_value(json!([
            ["DELETE FROM Tasks", []],
            ["DELETE FROM Tags", []],
            ["INSERT INTO Tags VALUES (?1, ?2)", [5, "New"]],
            [task, [2, "New task", null, 5]],
            [task, [3, "Second", 4, tag_of_second_task]],
        ]))
        .unwrap()
    }

    #[test]
    fn a_change_that_fails_at_the_end_leaves_everything_as_it_was() {
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new("undo");
            let pool = open(&dir).await;
            // There is no tag 9.
            assert!(all_or_nothing(&pool, replacement(9)).await.is_err());
            assert_eq!(tasks(&pool).await, [(1, "Old task".into(), Some(7))]);
            pool.close().await;
        });
    }

    #[test]
    fn a_whole_change_is_stored_with_its_values() {
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new("change");
            let pool = open(&dir).await;
            all_or_nothing(&pool, replacement(5)).await.unwrap();
            assert_eq!(
                tasks(&pool).await,
                [(2, "New task".into(), None), (3, "Second".into(), Some(4))]
            );
            pool.close().await;
        });
    }
}
