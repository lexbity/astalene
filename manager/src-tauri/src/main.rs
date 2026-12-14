// astalene manager (Tauri v2): a thin shell over the platform CLI.
// One codebase with the CLI: every command spawns `node <platform>/bin/astalene.mjs`
// and relays its output - the doctor's JSON is the contract (config/env-doctor.mjs).
// Platform resolution order: AST_PLATFORM env -> adopted config (~/.config/
// astalene-manager/platform.json) -> compile-time dev fallback (the repo root,
// only valid for in-repo builds). If none resolve, the UI prompts to adopt a checkout.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::PathBuf;
use std::process::Command;
use serde_json::{json, Value};

fn config_dir() -> PathBuf {
    let base = std::env::var("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|_| {
        PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".config")
    });
    base.join("astalene-manager")
}

fn config_file() -> PathBuf {
    config_dir().join("platform.json")
}

fn valid_platform(p: &PathBuf) -> bool {
    p.join("bin").join("astalene.mjs").is_file()
}

// compile-time dev fallback: in-repo builds (cargo build inside manager/) resolve
// the repo root; packaged builds just won't find it and fall through to adoption
fn dev_platform() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize().unwrap_or_else(|_| PathBuf::from("/nonexistent"))
}

fn resolve(_app: &tauri::AppHandle) -> Value {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(p) = std::env::var("AST_PLATFORM") {
        candidates.push(PathBuf::from(p));
    }
    if let Ok(s) = fs::read_to_string(config_file()) {
        if let Some(p) = serde_json::from_str::<Value>(&s).ok()
            .and_then(|j| j.get("platform").and_then(|x| x.as_str()).map(String::from).map(PathBuf::from)) {
            candidates.push(p);
        }
    }
    candidates.push(dev_platform());
    let mut checked = Vec::new();
    let mut found = None;
    for c in &candidates {
        checked.push(c.display().to_string());
        if valid_platform(c) {
            found = Some(c.canonicalize().unwrap_or_else(|_| c.clone()));
            break;
        }
    }
    let version = found.as_ref().and_then(|p| fs::read_to_string(p.join("package.json")).ok())
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|j| j.get("version").and_then(|v| v.as_str()).map(String::from));
    json!({
        "platform": found.map(|p| p.display().to_string()),
        "version": version,
        "candidates": checked,
    })
}

fn cli(platform: &str, args: &[&str]) -> Result<String, String> {
    let root = PathBuf::from(platform).canonicalize()
        .map_err(|e| format!("platform path: {e}"))?;
    let cli = root.join("bin").join("astalene.mjs");
    let out = Command::new("node")
        .arg(&cli)
        .args(args)
        .current_dir(&root)
        .output()
        .map_err(|e| format!("failed to run node {}: {e}", cli.display()))?;
    let mut text = String::from_utf8_lossy(&out.stdout).to_string();
    let err = String::from_utf8_lossy(&out.stderr);
    if !err.is_empty() {
        text.push_str(&err);
    }
    if !out.status.success() {
        return Err(format!("exit {}: {}", out.status.code().unwrap_or(-1), text.trim()));
    }
    Ok(text)
}

#[tauri::command]
fn resolve_platform(app: tauri::AppHandle) -> Value {
    resolve(&app)
}

#[tauri::command]
fn adopt_platform(path: String) -> Result<Value, String> {
    let p = PathBuf::from(&path);
    if !valid_platform(&p) {
        return Err(format!("not a astalene platform (bin/astalene.mjs missing): {}", p.display()));
    }
    let p = p.canonicalize().map_err(|e| e.to_string())?;
    fs::create_dir_all(config_dir()).map_err(|e| e.to_string())?;
    fs::write(config_file(), serde_json::to_string_pretty(&json!({
        "platform": p.display().to_string(),
    })).unwrap()).map_err(|e| e.to_string())?;
    Ok(json!({ "platform": p.display().to_string() }))
}

#[tauri::command]
fn run_doctor(platform: String) -> Result<Value, String> {
    let text = cli(&platform, &["doctor", "--json"])?;
    serde_json::from_str(&text).map_err(|e| format!("doctor JSON parse failed: {e}\n{text}"))
}

#[tauri::command]
fn run_setup(platform: String, dry_run: bool) -> Result<String, String> {
    let mut args = vec!["setup"];
    if dry_run {
        args.push("--dry-run");
    }
    cli(&platform, &args)
}

#[tauri::command]
fn run_agents(platform: String) -> Result<Value, String> {
    let text = cli(&platform, &["agents", "--json"])?;
    serde_json::from_str(&text).map_err(|e| format!("agents JSON parse failed: {e}\n{text}"))
}

#[tauri::command]
fn create_workspace(
    platform: String,
    dir: String,
    project: Option<String>,
    agents: Option<Vec<String>>,
    filmcraft_url: Option<String>,
    filmcraft_cmd: Option<String>,
    soundcraft_cmd: Option<String>,
    gridcraft_cmd: Option<String>,
) -> Result<String, String> {
    let mut args: Vec<String> = vec!["workspace".into(), dir];
    // explicit selection only when it differs from "all" (the CLI default)
    if let Some(list) = agents {
        if !list.is_empty() && list.len() < 5 {
            for a in list {
                args.push("--agent".into());
                args.push(a);
            }
        }
    }
    // stdio command wins over http url (both optional; discovery is the CLI default)
    if let Some(cmd) = filmcraft_cmd {
        if !cmd.is_empty() {
            args.push("--filmcraft-cmd".into());
            args.push(cmd);
        }
    } else if let Some(u) = filmcraft_url {
        if !u.is_empty() {
            args.push("--filmcraft-url".into());
            args.push(u);
        }
    }
    for (flag, value) in [("--soundcraft-cmd", soundcraft_cmd), ("--gridcraft-cmd", gridcraft_cmd)] {
        if let Some(cmd) = value {
            if !cmd.is_empty() {
                args.push(flag.into());
                args.push(cmd);
            }
        }
    }
    if let Some(p) = project {
        if !p.is_empty() {
            args.push("--project".into());
            args.push(p);
        }
    }
    cli(&platform, &args.iter().map(|s| s.as_str()).collect::<Vec<_>>())
}

/* ---- brand library (thin passthroughs, same rule as everything else) ---- */

#[tauri::command]
fn brand_list(platform: String, workspace: Option<String>) -> Result<Value, String> {
    let ws = workspace.filter(|w| !w.is_empty()); // outlive `args` (it borrows ws)
    let mut args = vec!["brand", "list", "--json"];
    if let Some(ws) = &ws {
        args.push("--ws");
        args.push(ws.as_str());
    }
    let text = cli(&platform, &args)?;
    serde_json::from_str(&text).map_err(|e| format!("brand list JSON parse failed: {e}\n{text}"))
}

#[tauri::command]
fn brand_init(platform: String, ws: String, name: String) -> Result<String, String> {
    cli(&platform, &["brand", "init", ws.as_str(), name.as_str()])
}

#[tauri::command]
fn style_adopt(
    platform: String,
    project: String,
    brand: String,
    workspace: Option<String>,
) -> Result<String, String> {
    let ws = workspace.filter(|w| !w.is_empty()); // outlive `args` (it borrows ws)
    let mut args: Vec<String> = vec!["style".into(), project, "adopt".into(), "--brand".into(), brand];
    if let Some(ws) = &ws {
        args.push("--ws".into());
        args.push(ws.clone());
    }
    cli(&platform, &args.iter().map(|s| s.as_str()).collect::<Vec<_>>())
}

/* ---- project inbox (thin shell: derive the view from the CLI + project files,
   decide ONLY through the CLI's --via manager channel) ---- */

// launch-time session token: the CLI's `--via manager` matches AST_MANAGER_TOKEN
// against this file (0600). Same evidence class as tty — a same-user desktop
// session pressing an explicit confirm is not crypto.
fn session_token_file() -> PathBuf {
    config_dir().join("session-token.json")
}

fn session_token() -> Option<String> {
    fs::read_to_string(session_token_file()).ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .and_then(|j| j.get("token").and_then(|t| t.as_str()).map(String::from))
}

fn ensure_session_token() {
    use std::io::Read;
    let mut bytes = [0u8; 32];
    if fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut bytes)).is_err() {
        // /dev/urandom missing is not a Linux reality; fall back to time+pid
        let n = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos()).unwrap_or(0) ^ (std::process::id() as u128);
        bytes = n.to_le_bytes()[..32].try_into().unwrap();
    }
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    let started = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs()).unwrap_or(0);
    let _ = fs::create_dir_all(config_dir());
    match fs::File::create(session_token_file()) {
        Ok(f) => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = f.set_permissions(fs::Permissions::from_mode(0o600));
            }
            let _ = serde_json::to_writer_pretty(f, &json!({ "token": token, "started": started }));
        }
        Err(_) => (),
    }
}

fn cli_with_token(platform: &str, args: &[&str]) -> Result<String, String> {
    let token = session_token().ok_or("no manager session token - restart the manager")?;
    let root = PathBuf::from(platform).canonicalize().map_err(|e| format!("platform path: {e}"))?;
    let cli = root.join("bin").join("astalene.mjs");
    let out = Command::new("node")
        .arg(&cli).args(args)
        .current_dir(&root)
        .env("AST_MANAGER_TOKEN", token)
        .output()
        .map_err(|e| format!("failed to run node {}: {e}", cli.display()))?;
    let mut text = String::from_utf8_lossy(&out.stdout).to_string();
    let err = String::from_utf8_lossy(&out.stderr);
    if !err.is_empty() { text.push_str(&err); }
    if !out.status.success() {
        return Err(format!("exit {}: {}", out.status.code().unwrap_or(-1), text.trim()));
    }
    Ok(text)
}

fn read_json_file(p: &PathBuf) -> Option<Value> {
    fs::read_to_string(p).ok().and_then(|s| serde_json::from_str(&s).ok())
}

fn ledger_events(project: &PathBuf) -> Vec<Value> {
    fs::read_to_string(project.join("plan/json/gates.log.jsonl")).unwrap_or_default()
        .lines().filter(|l| !l.trim().is_empty())
        .filter_map(|l| serde_json::from_str(l).ok()).collect()
}

const STAGES: [&str; 5] = ["brief", "concept", "board", "look", "final"];

fn packet_details(project: &PathBuf, name: &str) -> Option<Value> {
    let dir = project.join("plan/packets").join(name);
    let pj = read_json_file(&dir.join("packet.json"))?;
    let primer = fs::read_to_string(dir.join("primer.md")).ok();
    let sheet = ["sheet.jpg", "concepts/sheet.jpg", "stills/sheet.jpg"].iter()
        .map(|f| dir.join(f)).find(|p| p.is_file())
        .map(|p| format!("plan/packets/{name}/{}", p.file_name().unwrap().to_string_lossy()));
    let diff = if dir.join("diff.jpg").is_file() { Some(format!("plan/packets/{name}/diff.jpg")) } else { None };
    Some(json!({
        "packet_json": pj,
        "primer": primer,
        "sheet": sheet,
        "diff": diff,
    }))
}

#[tauri::command]
fn list_projects(platform: String, ws: String) -> Result<Value, String> {
    let _ = platform;
    let root = PathBuf::from(&ws).canonicalize().map_err(|e| format!("workspace: {e}"))?;
    let mut projects = Vec::new();
    let base = if root.join("projects").is_dir() { root.join("projects") } else { root.clone() };
    let mut subs: Vec<_> = fs::read_dir(&base).map_err(|e| e.to_string())?
        .filter_map(|e| e.ok()).map(|e| e.path()).collect();
    subs.sort();
    for p in subs {
        if p.join("plan/json/timeline.json").is_file() {
            projects.push(json!({
                "slug": p.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
                "dir": p.display().to_string(),
            }));
        }
    }
    Ok(json!({ "projects": projects }))
}

#[tauri::command]
fn gates_inbox(platform: String, project: String) -> Result<Value, String> {
    let dir = PathBuf::from(&project).canonicalize().map_err(|e| format!("project: {e}"))?;
    // authoritative derived state + findings come from the CLI (thin-shell rule);
    // the ledger, packets and IR are read for display only - decisions stay CLI-side
    let status_text = cli(&platform, &["status", &dir.display().to_string(), "--json"])?;
    let status_env: Value = serde_json::from_str(&status_text)
        .map_err(|e| format!("status JSON parse failed: {e}\n{status_text}"))?;

    let mut items: Vec<Value> = Vec::new();
    let events = ledger_events(&dir);
    // per-stage latest event decides unread vs archive (mirrors gates-lib derive)
    let mut latest: std::collections::HashMap<String, Value> = std::collections::HashMap::new();
    for e in &events {
        if let Some(s) = e.get("stage").and_then(|s| s.as_str()) {
            latest.insert(s.to_string(), e.clone());
        }
    }
    for stage in STAGES {
        if let Some(e) = latest.get(stage) {
            let event = e.get("event").and_then(|v| v.as_str()).unwrap_or("");
            let packet = e.get("packet").and_then(|v| v.as_str()).unwrap_or("");
            let by = e.get("by").and_then(|v| v.as_str()).unwrap_or("");
            let at = e.get("at").and_then(|v| v.as_str()).unwrap_or("");
            if event == "request" {
                let details = if packet.is_empty() { None } else { packet_details(&dir, packet) };
                items.push(json!({
                    "kind": "gate", "stage": stage, "packet": packet, "from": by, "at": at,
                    "unread": true, "details": details,
                }));
            } else if event == "approve" || event == "reject" {
                items.push(json!({
                    "kind": "gate", "stage": stage, "packet": packet, "from": by, "at": at,
                    "unread": false, "decision": event,
                    "origin": e.get("origin").and_then(|v| v.as_str()).unwrap_or(""),
                    "note": e.get("note").and_then(|v| v.as_str()).unwrap_or(""),
                }));
            }
        }
    }
    // gen rows: done IR generation items with fetched outputs (asset-centric mail)
    if let Some(tl) = read_json_file(&dir.join("plan/json/timeline.json")) {
        if let Some(gen) = tl.get("generation").and_then(|g| g.get("items")).and_then(|i| i.as_array()) {
            for it in gen {
                let status = it.get("status").and_then(|s| s.as_str()).unwrap_or("");
                let out = it.get("out").and_then(|o| o.as_str());
                if status == "done" && out.is_some() {
                    items.push(json!({
                        "kind": "gen", "id": it.get("id").and_then(|v| v.as_str()).unwrap_or(""),
                        "workflow": it.get("workflow").and_then(|v| v.as_str()).unwrap_or(""),
                        "seed": it.get("seed").cloned().unwrap_or(json!(null)),
                        "out": out, "unread": true,
                    }));
                }
            }
        }
    }
    // finding mail: instrument + section findings from status (gates states are
    // already rows above - drop status.gate to avoid duplicates)
    if let Some(findings) = status_env.get("findings").and_then(|f| f.as_array()) {
        for f in findings {
            let code = f.get("code").and_then(|c| c.as_str()).unwrap_or("");
            if code == "status.gate" { continue; }
            items.push(json!({
                "kind": "finding", "code": code,
                "severity": f.get("severity").cloned().unwrap_or(json!("info")),
                "message": f.get("message").cloned().unwrap_or(json!("")),
                "fix": f.get("fix").cloned().unwrap_or(json!("")),
                "unread": true,
            }));
        }
    }
    items.reverse(); // newest first (events were oldest-first)
    let unread = items.iter().filter(|i| i.get("unread") == Some(&json!(true))).count();
    Ok(json!({ "project": dir.display().to_string(), "items": items, "unread": unread }))
}

#[tauri::command]
fn gates_decide(
    platform: String, project: String, action: String,
    stage: Option<String>, packet: Option<String>,
    note: Option<String>, batch: Option<String>, picked: Option<String>,
) -> Result<String, String> {
    let dir = PathBuf::from(&project).canonicalize().map_err(|e| format!("project: {e}"))?;
    let ds = dir.display().to_string();
    let mut args: Vec<String> = vec!["gates".into(), ds];
    match action.as_str() {
        "approve" => {
            let stage = stage.as_deref().ok_or("approve needs a stage")?;
            args.push("approve".into()); args.push(stage.into());
            if let Some(p) = packet { if !p.is_empty() { args.push("--packet".into()); args.push(p); } }
            args.push("--via".into()); args.push("manager".into());
            if let Some(n) = note { if !n.is_empty() { args.push("--note".into()); args.push(n); } }
        }
        "reject" => {
            let stage = stage.as_deref().ok_or("reject needs a stage")?;
            let note = note.filter(|n| !n.is_empty()).ok_or("a note is required - it drives the revision")?;
            args.push("reject".into()); args.push(stage.into());
            if let Some(p) = packet { if !p.is_empty() { args.push("--packet".into()); args.push(p); } }
            args.push("--note".into()); args.push(note);
            args.push("--via".into()); args.push("manager".into());
        }
        "pick" => {
            let batch = batch.as_deref().ok_or("pick needs a batch id")?;
            let picked = picked.as_deref().filter(|p| !p.is_empty()).ok_or("pick needs picked ids")?;
            args.push("pick".into());
            args.push("--batch".into()); args.push(batch.into());
            args.push("--picked".into()); args.push(picked.into());
            args.push("--via".into()); args.push("manager".into());
            if let Some(n) = note { if !n.is_empty() { args.push("--note".into()); args.push(n); } }
        }
        _ => return Err(format!("unknown action {action}")),
    }
    cli_with_token(&platform, &args.iter().map(|s| s.as_str()).collect::<Vec<_>>())
}

// reveal a project-relative path in the system file manager, confined to the
// project dir: the manager only ever opens paths its own inbox surfaced
#[tauri::command]
fn reveal_path(platform: String, project: String, rel: String) -> Result<String, String> {
    let _ = platform;
    let base = PathBuf::from(&project).canonicalize().map_err(|e| format!("project: {e}"))?;
    let target = base.join(&rel).canonicalize().map_err(|e| format!("path {}: {e}", rel))?;
    if !target.starts_with(&base) {
        return Err(format!("path escapes the project: {rel}"));
    }
    let uri = format!("file://{}", target.display());
    let dbus = Command::new("dbus-send")
        .args(["--session", "--dest=org.freedesktop.FileManager1", "--type=method_call",
            "/org/freedesktop/FileManager1", "org.freedesktop.FileManager1.ShowItems",
            &format!("array:string:{uri}"), "string:"])
        .output();
    match dbus {
        Ok(o) if o.status.success() => Ok(format!("revealed {}", rel)),
        _ => {
            let parent = target.parent().unwrap_or(&target).display().to_string();
            Command::new("xdg-open").arg(&parent).output()
                .map(|_| format!("opened {}", parent))
                .map_err(|e| format!("no file manager: {e}"))
        }
    }
}

// images for the reader pane: confined to the project dir, image extensions only,
// returned as a data URL (no asset-protocol scope widening)
#[tauri::command]
fn read_asset(platform: String, project: String, rel: String) -> Result<String, String> {
    let _ = platform;
    let base = PathBuf::from(&project).canonicalize().map_err(|e| format!("project: {e}"))?;
    let target = base.join(&rel).canonicalize().map_err(|e| format!("path {}: {e}", rel))?;
    if !target.starts_with(&base) {
        return Err(format!("path escapes the project: {rel}"));
    }
    let ext = target.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg", "png" => "image/png", "webp" => "image/webp", "gif" => "image/gif",
        _ => return Err(format!("not a displayable image: {rel}")),
    };
    let bytes = fs::read(&target).map_err(|e| e.to_string())?;
    if bytes.len() > 12 * 1024 * 1024 {
        return Err(format!("asset too large to display: {rel}"));
    }
    const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        out.push(CHARS[(n >> 18) as usize & 63] as char);
        out.push(CHARS[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { CHARS[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { CHARS[n as usize & 63] as char } else { '=' });
    }
    Ok(format!("data:{mime};base64,{out}"))
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            resolve_platform, adopt_platform, run_doctor, run_setup, create_workspace, run_agents,
            brand_list, brand_init, style_adopt,
            list_projects, gates_inbox, gates_decide, reveal_path, read_asset
        ])
        .setup(|_app| { ensure_session_token(); Ok(()) })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
