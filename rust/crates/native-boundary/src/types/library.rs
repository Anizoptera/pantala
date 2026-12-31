//! The one file that stands for a whole library. It joins every module the crate exports, so nobody
//! lists them by hand and forgets one.

use std::{
    collections::{BTreeMap, BTreeSet},
    fmt::Write as _,
    io,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        Mutex, OnceLock, PoisonError,
        atomic::{AtomicUsize, Ordering},
    },
};

use super::{
    Config, ExportError,
    export::{self, NOTE},
};

/// How the macro calls the test that exports a module, before the name of its file.
const TEST: &str = "export_service_";

/// The export tests of this program, as it lists them itself. So a run of a single test still writes
/// the whole file, and a module that went away is known without a trace of it.
fn tests() -> Result<&'static [String], ExportError> {
    static TESTS: OnceLock<Vec<String>> = OnceLock::new();
    if let Some(known) = TESTS.get() {
        return Ok(known);
    }
    let listed = Command::new(std::env::current_exe()?)
        .args(["--list", "--format", "terse"])
        .output()?;
    if !listed.status.success() {
        let said = String::from_utf8_lossy(&listed.stderr).into_owned();
        return Err(
            io::Error::other(format!("cannot list the tests of this crate: {said}")).into(),
        );
    }
    let tests = String::from_utf8_lossy(&listed.stdout)
        .lines()
        .filter_map(|line| line.strip_suffix(": test"))
        .filter(|test| {
            test.rsplit("::")
                .next()
                .is_some_and(|name| name.starts_with(TEST))
        })
        .map(str::to_owned)
        .collect();
    Ok(TESTS.get_or_init(|| tests))
}

/// What the file of one module holds for the file of the library.
struct Module {
    name: String,
    /// The type of its functions.
    functions: String,
    table: String,
}

impl Module {
    /// Another test may write the file later. Then it looks here again.
    fn read(cfg: &Config, name: &str) -> Result<Option<Self>, ExportError> {
        let text = match std::fs::read_to_string(file(cfg, name)) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            text => text?,
        };
        // The table comes last, and nothing before it can hold this line.
        let table = || {
            let (_, declared) = text.split_once(&format!("\nexport const {name}: "))?;
            let (table, value) = declared.split_once(" = ")?;
            let functions = table.split_once('<')?.1.strip_suffix('>')?;
            // Joined modules keep one instance, so where a call runs is settled for all.
            let table = value.trim_end().strip_suffix(';')?;
            Some(Self {
                name: name.to_owned(),
                functions: functions.to_owned(),
                table: table.replacen("stateless: true,\n", "", 1),
            })
        };
        // An older version wrote it, and its own test has not run yet.
        Ok(table())
    }

    /// The objects it exports. Streams have a class of their own, which no other module can name.
    fn classes(&self) -> BTreeSet<&str> {
        let named = self.table.split("on: \"").skip(1);
        named
            .filter_map(|rest| rest.split('"').next())
            .filter(|class| !class.ends_with("()"))
            .collect()
    }
}

fn file(cfg: &Config, name: &str) -> PathBuf {
    cfg.out_dir().join(format!("{name}.ts"))
}

fn refuse(reason: String) -> ExportError {
    ExportError::UnknownShape {
        ty: "the library",
        reasons: vec![reason],
    }
}

/// Write the file for the crate with `module`, a path such as `textlib::text_search`.
pub(super) fn export(cfg: &Config, module: &str) -> Result<(), ExportError> {
    let library = module.split("::").next().unwrap_or(module);
    // No Rust name has a hyphen, so no module and no type can want this file.
    let path = export::absolute(file(cfg, &format!("{}-library", library.replace('_', "-"))))?;
    // Two modules in different places can have one name, and then one file.
    let mut names = BTreeMap::<&str, &str>::new();
    for test in tests()? {
        let Some((place, name)) = test.rsplit_once(TEST) else {
            continue;
        };
        if let Some(other) = names.insert(name, place) {
            return Err(refuse(format!(
                "`{other}` and `{place}` both write `{name}.ts`. Rename one of the modules"
            )));
        }
    }
    // Of the tests that wait here only the last one works, and it finds the files of all the others.
    static CAME: AtomicUsize = AtomicUsize::new(0);
    static TURN: Mutex<()> = Mutex::new(());
    let mine = CAME.fetch_add(1, Ordering::SeqCst) + 1;
    let _turn = TURN.lock().unwrap_or_else(PoisonError::into_inner);
    if CAME.load(Ordering::SeqCst) != mine {
        return Ok(());
    }
    // A runner with a process per test writes this file from all of them at the same time. Each one
    // looks again after it wrote, so whoever comes last leaves a file with everything.
    for _ in 0..100 {
        let before = std::fs::read_to_string(&path).unwrap_or_default();
        remove_old_modules(cfg, &before, &names)?;
        let read = names.keys().map(|name| Module::read(cfg, name));
        let modules: Vec<_> = read
            .filter_map(Result::transpose)
            .collect::<Result<_, _>>()?;
        // An answer names only the class of an object, so two of one name cannot be told apart.
        let mut owners = BTreeMap::new();
        for module in &modules {
            for class in module.classes() {
                if let Some(other) = owners.insert(class, &module.name) {
                    return Err(refuse(format!(
                        "`{other}` and `{}` both export an object `{class}`. Rename one",
                        module.name
                    )));
                }
            }
        }
        let text = export::format_source(&path, print(cfg, &path, &modules)?)?;
        if text == before {
            return Ok(());
        }
        export::write_files(&[(path.clone(), text)])?;
    }
    Err(refuse(format!(
        "another program keeps changing `{}`. Give each build a folder of its own",
        path.display()
    )))
}

/// Delete the files of modules that an earlier run joined and this program no longer exports.
fn remove_old_modules(
    cfg: &Config,
    before: &str,
    names: &BTreeMap<&str, &str>,
) -> Result<(), ExportError> {
    let joined = before
        .lines()
        .filter_map(|line| line.trim_start().strip_prefix(MODULE));
    for name in joined.filter(|name| !names.contains_key(name)) {
        let file = file(cfg, name);
        if std::fs::read_to_string(&file).is_ok_and(|text| text.starts_with(NOTE)) {
            match std::fs::remove_file(&file) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error.into()),
                _ => {}
            }
        }
    }
    Ok(())
}

/// Stands before the table of each module, so that the next run knows what this one joined.
const MODULE: &str = "// Module ";

fn print(cfg: &Config, path: &Path, modules: &[Module]) -> Result<String, ExportError> {
    let mut out = format!(
        "{NOTE}import {{ connectLibrary, joinCalls }} from \"native-boundary/binding\";\n\
         import type {{ Binding, CallTable, PassedOver, ServiceBuilds }} from \"native-boundary/binding\";\n"
    );
    let (mut types, mut tables, mut joined) = (String::new(), String::new(), String::new());
    for (at, module) in modules.iter().enumerate() {
        let Module {
            name,
            functions,
            table,
        } = module;
        let from = export::import_path(cfg, path, &file(cfg, name))?;
        // The number keeps what the author named away from everything else in this file. Only types
        // come from elsewhere, so the file runs whatever its host thinks of endings in imports.
        writeln!(
            out,
            "import type {{ {functions} as T{at} }} from \"{from}\";"
        )?;
        writeln!(
            tables,
            "{MODULE}{name}\nconst m{at}: CallTable<T{at}> = {table};"
        )?;
        // The opened library keeps these two for itself.
        let group = match &**name {
            "close" | "then" => format!("{name}_"),
            _ => name.clone(),
        };
        writeln!(types, "readonly {group}: T{at};")?;
        writeln!(joined, "{group}: m{at},")?;
    }
    write!(
        out,
        "\n/** Every function of the library, by module. */\n\
         export type Library = {{\n{types}}};\n\n{tables}\n\
         /** The whole library, for `openService` and everything else that opens a service. */\n\
         export const library: CallTable<Library> = /* @__PURE__ */ joinCalls({{\n{joined}}});\n\n\
         /**\n * Name the files you ship and call the functions. The first call opens the library and takes the\n \
         * best build this host can run. It throws if none can, and says why for each. Pass a binding, such as\n \
         * `prefer(..)` gives, to decide the order yourself.\n */\n\
         export const connect = (builds: ServiceBuilds | Binding<Library>, passedOver?: PassedOver): Library =>\n\
         connectLibrary(library, builds, passedOver);\n"
    )?;
    Ok(out)
}
