//! Changes that must happen as a whole. tauri-plugin-sql runs every statement of the page
//! by itself, so one that stops halfway would leave half of the data.
use serde_json::Value;
use sqlx::sqlite::SqliteConnectOptions;
use sqlx::{Pool, Sqlite};
use std::path::Path;
use tauri::Manager;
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

/// For a database that SQLite calls damaged: the page has put a copy into `<name>-new.db`, and
/// that takes its place. The damaged file is kept next to it, under the name that comes back.
/// Takes no path: `db` is one of Vellum's own two, `day` (today) only becomes part of the name.
#[tauri::command]
pub async fn replace_damaged(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    pools: tauri::State<'_, DbInstances>,
    db: String,
    day: String,
) -> Result<String, String> {
    if window.label() != "main" {
        return Err("Only the main window may change the data".into());
    }
    let name = match db.as_str() {
        "sqlite:productivity.db" => "productivity",
        "sqlite:productivity-dev.db" => "productivity-dev",
        _ => return Err("Not a database of Vellum".into()),
    };
    // An open file cannot be renamed. The page opens it again.
    for url in [db.clone(), format!("sqlite:{name}-new.db")] {
        if let Some(DbPool::Sqlite(pool)) = pools.0.write().await.remove(&url) {
            pool.close().await;
        }
    }
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    replace_file(&dir, name, &day).await
}

/// Every file of a database: what is left of the others would be applied to the next one with its name.
const PARTS: [&str; 4] = ["-journal", "-wal", "-shm", ""];

async fn replace_file(dir: &Path, name: &str, day: &str) -> Result<String, String> {
    let shape = |(i, c): (usize, char)| {
        if i == 4 || i == 7 {
            c == '-'
        } else {
            c.is_ascii_digit()
        }
    };
    if day.len() != 10 || !day.chars().enumerate().all(shape) {
        return Err("Not a day".into());
    }
    let (old, new) = (format!("{name}.db"), format!("{name}-new.db"));
    if is_damaged(&dir.join(&new), false).await? {
        return Err("The new file is damaged too".into());
    }
    if !is_damaged(&dir.join(&old), true).await? {
        return Err("The file is not damaged".into());
    }
    let kept = (1..)
        .map(|n| match n {
            1 => format!("{name}-damaged-{day}.db"),
            n => format!("{name}-damaged-{day}-{n}.db"),
        })
        .find(|free| {
            PARTS
                .iter()
                .all(|part| !dir.join(format!("{free}{part}")).exists())
        })
        .unwrap();

    let mut moves: Vec<(String, String)> = PARTS
        .iter()
        .map(|part| (format!("{old}{part}"), format!("{kept}{part}")))
        .filter(|(from, _)| dir.join(from).exists())
        .collect();
    moves.push((new, old));
    let dir = dir.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        for (i, (from, to)) in moves.iter().enumerate() {
            if let Err(e) = rename(&dir.join(from), &dir.join(to)) {
                for (from, to) in moves[..i].iter().rev() {
                    let _ = rename(&dir.join(to), &dir.join(from));
                }
                return Err(e.to_string());
            }
        }
        Ok(kept)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// At the start: if Vellum ended between the last two renames above, the damaged file is put aside
/// already and the whole copy still has its other name. SQLite would make an empty database then.
pub fn finish_swap(dir: &Path, name: &str) {
    let (old, new) = (format!("{name}.db"), format!("{name}-new.db"));
    if dir.join(&old).exists() || !dir.join(&new).exists() {
        return;
    }
    let aside = format!("{name}-damaged-");
    let was_cut_off = std::fs::read_dir(dir).is_ok_and(|entries| {
        entries
            .flatten()
            .any(|e| e.file_name().to_string_lossy().starts_with(&aside))
    });
    if was_cut_off {
        let _ = std::fs::rename(dir.join(new), dir.join(old));
    }
}

/// SQLite lets go of its files a moment after the pool is closed, and takes its -wal and -shm away then.
fn rename(from: &Path, to: &Path) -> std::io::Result<()> {
    let helper = from.extension().is_some_and(|e| e != "db");
    for _ in 0..40 {
        match std::fs::rename(from, to) {
            Err(e) if helper && e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            done => return done,
        }
    }
    std::fs::rename(from, to)
}

/// Does SQLite itself call this file damaged? An error for any other reason is no answer.
async fn is_damaged(file: &Path, read_only: bool) -> Result<bool, String> {
    let check = async {
        // A file that is not there is an error. Read only, what is left in its -wal is not touched.
        let look = SqliteConnectOptions::new()
            .filename(file)
            .read_only(read_only);
        let pool = Pool::<Sqlite>::connect_with(look).await?;
        let found = sqlx::query_scalar::<_, String>("PRAGMA integrity_check(1)")
            .fetch_one(&pool)
            .await;
        pool.close().await;
        found
    };
    match check.await {
        Ok(found) => Ok(found != "ok"),
        Err(sqlx::Error::Database(e)) if is_damage(e.code().as_deref()) => Ok(true),
        Err(e) => Err(e.to_string()),
    }
}

/// SQLITE_CORRUPT or SQLITE_NOTADB, also as an extended code. The same as in src/store/db.ts.
fn is_damage(code: Option<&str>) -> bool {
    code.and_then(|c| c.parse::<i32>().ok())
        .is_some_and(|c| matches!(c & 255, 11 | 26))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::TempDir;
    use serde_json::json;
    use sqlx::sqlite::SqliteJournalMode;

    /// A database file with one tag and its task, open as the plugin opens it.
    async fn open(dir: &TempDir) -> Pool<Sqlite> {
        let file = SqliteConnectOptions::new()
            .filename(dir.0.join("test.db"))
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal);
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

    /// productivity-new.db in this folder, whole and closed, as the page leaves it.
    async fn fresh(dir: &TempDir) {
        open(dir).await.close().await;
        rename(&dir.0.join("test.db"), &dir.0.join("productivity-new.db")).unwrap();
    }

    fn files(dir: &TempDir) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(&dir.0)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    const DAY: &str = "2027-01-02";

    #[test]
    fn a_damaged_file_is_kept_under_another_name_with_all_that_belongs_to_it() {
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new("damaged");
            for round in ["", "-2", "-3"] {
                fresh(&dir).await;
                let junk = format!("no database {round}").repeat(99);
                std::fs::write(dir.0.join("productivity.db"), &junk).unwrap();
                std::fs::write(dir.0.join("productivity.db-wal"), "wal").unwrap();
                let name = replace_file(&dir.0, "productivity", DAY).await.unwrap();
                assert_eq!(name, format!("productivity-damaged-{DAY}{round}.db"));
                assert_eq!(std::fs::read_to_string(dir.0.join(&name)).unwrap(), junk);
                assert_eq!(
                    std::fs::read_to_string(dir.0.join(format!("{name}-wal"))).unwrap(),
                    "wal"
                );
                let pool = Pool::connect_with(
                    SqliteConnectOptions::new().filename(dir.0.join("productivity.db")),
                )
                .await
                .unwrap();
                assert_eq!(tasks(&pool).await.len(), 1);
                pool.close().await;
            }
            let names = files(&dir);
            let current: Vec<_> = names.iter().filter(|n| !n.contains("-damaged-")).collect();
            assert_eq!(current, ["productivity.db"], "{names:?}");
        });
    }

    #[test]
    fn a_file_that_is_not_damaged_stays_where_it_is() {
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new("healthy");
            let path = dir.0.join("productivity.db");
            fresh(&dir).await;
            std::fs::copy(dir.0.join("productivity-new.db"), &path).unwrap();
            assert!(replace_file(&dir.0, "productivity", DAY).await.is_err());
            let names = files(&dir);
            assert_eq!(names[..2], ["productivity-new.db", "productivity.db"]);
            assert!(!names.iter().any(|n| n.contains("damaged")), "{names:?}");
            // Nor is one that another program holds.
            let other = Pool::<Sqlite>::connect_with(SqliteConnectOptions::new().filename(&path))
                .await
                .unwrap();
            let mut held = other.acquire().await.unwrap();
            sqlx::query("BEGIN EXCLUSIVE")
                .execute(&mut *held)
                .await
                .unwrap();
            assert!(replace_file(&dir.0, "productivity", DAY).await.is_err());
            assert!(path.exists());
        });
    }

    #[test]
    fn a_damaged_file_stays_if_there_is_nothing_whole_to_put_in_its_place() {
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new("nothing-new");
            std::fs::write(dir.0.join("productivity.db"), "no database".repeat(99)).unwrap();
            assert!(replace_file(&dir.0, "productivity", DAY).await.is_err());
            assert_eq!(files(&dir), ["productivity.db"]);
            std::fs::write(dir.0.join("productivity-new.db"), "broken too".repeat(99)).unwrap();
            assert!(replace_file(&dir.0, "productivity", DAY).await.is_err());
            assert_eq!(files(&dir), ["productivity-new.db", "productivity.db"]);
        });
    }

    #[test]
    fn a_damaged_file_gets_its_name_back_if_the_new_one_cannot_be_renamed() {
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new("back");
            fresh(&dir).await;
            std::fs::write(dir.0.join("productivity.db"), "no database".repeat(99)).unwrap();
            let open = SqliteConnectOptions::new().filename(dir.0.join("productivity-new.db"));
            let in_use = Pool::<Sqlite>::connect_with(open).await.unwrap();
            assert!(replace_file(&dir.0, "productivity", DAY).await.is_err());
            let old = std::fs::read(dir.0.join("productivity.db")).unwrap();
            assert!(old.starts_with(b"no database"));
            assert!(!files(&dir).iter().any(|n| n.contains("damaged")));
            in_use.close().await;
        });
    }

    #[test]
    fn a_swap_that_was_cut_off_before_its_last_step_is_finished_at_the_next_start() {
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new("cut-off");
            let write = |name: &str, text: &str| std::fs::write(dir.0.join(name), text).unwrap();
            // Not one of these is a swap that was cut off.
            write("productivity-new.db", "copy");
            finish_swap(&dir.0, "productivity");
            assert_eq!(files(&dir), ["productivity-new.db"]);
            write("productivity-damaged-2027-01-02.db", "junk");
            write("productivity.db", "data");
            finish_swap(&dir.0, "productivity");
            let read = |name: &str| std::fs::read_to_string(dir.0.join(name)).unwrap();
            assert_eq!(read("productivity.db"), "data");
            // This one is.
            std::fs::remove_file(dir.0.join("productivity.db")).unwrap();
            finish_swap(&dir.0, "productivity");
            assert_eq!(
                files(&dir),
                ["productivity-damaged-2027-01-02.db", "productivity.db"]
            );
            assert_eq!(read("productivity.db"), "copy");
        });
    }

    #[test]
    fn a_day_is_never_a_path() {
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new("day");
            fresh(&dir).await;
            std::fs::write(dir.0.join("productivity.db"), "no database".repeat(99)).unwrap();
            for day in ["", "..\\..\\x", "2027-01-0/", "2027-01-021", "2027/01/02"] {
                assert!(replace_file(&dir.0, "productivity", day).await.is_err());
            }
            assert_eq!(files(&dir), ["productivity-new.db", "productivity.db"]);
        });
    }

    /// src/store/db.ts reads these numbers, and the version and columns, in this form.
    #[test]
    fn the_page_can_tell_a_damaged_file_and_the_version_of_a_whole_one() {
        use sqlx::{Row, TypeInfo, ValueRef};
        tauri::async_runtime::block_on(async {
            let dir = TempDir::new("codes");
            let pool = open(&dir).await;
            for sql in [
                "SELECT user_version FROM pragma_user_version",
                "SELECT name FROM pragma_table_info('Tasks')",
            ] {
                let row = sqlx::query(sql).fetch_one(&pool).await.unwrap();
                let kind = row.try_get_raw(0).unwrap().type_info().name().to_string();
                assert!(["INTEGER", "TEXT"].contains(&kind.as_str()), "{kind}");
            }
            for n in 0..200 {
                sqlx::query("INSERT INTO Tasks VALUES (?1, ?2, 1, 1)")
                    .bind(n + 2)
                    .bind("text ".repeat(50))
                    .execute(&pool)
                    .await
                    .unwrap();
            }
            pool.close().await;
            rename(&dir.0.join("test.db"), &dir.0.join("closed.db")).unwrap();
            let path = dir.0.join("closed.db");
            let mut bytes = std::fs::read(&path).unwrap();
            bytes[12288..].fill(7); // the first pages stay
            std::fs::write(&path, &bytes).unwrap();
            let read = |sql: &'static str| {
                let file = SqliteConnectOptions::new().filename(&path);
                async move {
                    let pool = Pool::<Sqlite>::connect_with(file).await?;
                    let rows = sqlx::query(sql).fetch_all(&pool).await;
                    pool.close().await;
                    rows.map(|r| r.len())
                }
            };
            let error = read("SELECT * FROM Tasks").await.unwrap_err().to_string();
            assert!(
                error.starts_with("error returned from database: (code: 11)"),
                "{error}"
            );
            std::fs::write(&path, "no database".repeat(999)).unwrap();
            let error = read("SELECT * FROM Tasks").await.unwrap_err().to_string();
            assert!(
                error.starts_with("error returned from database: (code: 26)"),
                "{error}"
            );
        });
    }
}
