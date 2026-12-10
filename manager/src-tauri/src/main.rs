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

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            resolve_platform, adopt_platform, run_doctor, run_setup, create_workspace, run_agents,
            brand_list, brand_init, style_adopt
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
