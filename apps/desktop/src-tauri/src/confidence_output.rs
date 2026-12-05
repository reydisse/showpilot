//! Local output assignments belong to this computer, never the organization DB.
//! Several outputs can run at once: each connected display and each DeckLink
//! channel is its own output, keyed by its target, with its own window, look and
//! status. NDI can later share the clean output source with its own adapter.
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::sync::Mutex;
use tauri::Manager;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum OutputTarget {
    Monitor { id: String },
    Decklink { id: String, mode: u32 },
}
impl OutputTarget {
    /// One output per display and per DeckLink channel, whatever the format.
    pub fn key(&self) -> String {
        match self {
            OutputTarget::Monitor { id } => format!("monitor:{id}"),
            OutputTarget::Decklink { id, .. } => format!("decklink:{id}"),
        }
    }
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ActiveOutput {
    key: String,
    org_slug: String,
    label: String,
    target: OutputTarget,
    look: Option<String>,
    ready: bool,
}
#[derive(Default)]
pub struct OutputRuntime {
    active: Mutex<BTreeMap<String, ActiveOutput>>,
    /// Why an output stopped on its own (display unplugged, window closed), shown once.
    ended: Mutex<BTreeMap<String, String>>,
}

#[cfg(target_os = "macos")]
mod native {
    use super::*;
    use std::ffi::{c_char, c_void, CStr, CString};
    extern "C" {
        fn sp_decklink_inventory() -> *mut c_char;
        fn sp_decklink_status(key: *const c_char) -> *mut c_char;
        fn sp_decklink_start(key: *const c_char, mode: u32, window: *mut c_void);
        fn sp_decklink_stop(key: *const c_char);
        fn sp_decklink_stop_all();
        fn sp_decklink_free(value: *mut c_char);
    }
    unsafe fn read(value: *mut c_char) -> Result<Value, String> {
        if value.is_null() {
            return Err("Native video engine did not respond".into());
        }
        let result =
            serde_json::from_slice(CStr::from_ptr(value).to_bytes()).map_err(|e| e.to_string());
        sp_decklink_free(value);
        result
    }
    pub fn inventory() -> Result<Value, String> {
        unsafe { read(sp_decklink_inventory()) }
    }
    pub fn status(id: &str) -> Result<Value, String> {
        let key = CString::new(id).map_err(|_| "Invalid device identifier")?;
        unsafe { read(sp_decklink_status(key.as_ptr())) }
    }
    pub fn stop(id: &str) {
        if let Ok(key) = CString::new(id) {
            unsafe { sp_decklink_stop(key.as_ptr()) }
        }
    }
    pub fn stop_all() {
        unsafe { sp_decklink_stop_all() }
    }
    pub fn start(id: &str, mode: u32, window: &tauri::WebviewWindow) -> Result<(), String> {
        let key = CString::new(id).map_err(|_| "Invalid device identifier")?;
        let pointer = window.ns_window().map_err(|e| e.to_string())?;
        unsafe {
            sp_decklink_start(key.as_ptr(), mode, pointer);
        }
        Ok(())
    }
}
#[cfg(not(target_os = "macos"))]
mod native {
    use super::*;
    pub fn inventory() -> Result<Value, String> {
        Ok(json!({"devices":[],"error":"DeckLink output is available in ShowPilot for macOS."}))
    }
    pub fn status(_: &str) -> Result<Value, String> {
        Ok(json!({"state":"stopped","message":"Output disabled"}))
    }
    pub fn stop(_: &str) {}
    pub fn stop_all() {}
    pub fn start(_: &str, _: u32, _: &tauri::WebviewWindow) -> Result<(), String> {
        Err("DeckLink output requires macOS".into())
    }
}

fn require_operator(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Configure outputs from the main ShowPilot window".into());
    }
    let url = window.url().map_err(|e| e.to_string())?;
    let trusted = url.scheme() == "https"
        && matches!(
            url.host_str(),
            Some("app.showpilot.tech" | "showpilot.tech")
        );
    let local = cfg!(debug_assertions)
        && url.scheme() == "http"
        && matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    if !trusted && !local {
        return Err("Open your ShowPilot workspace to configure outputs".into());
    }
    Ok(())
}
fn monitor_id(monitor: &tauri::Monitor) -> String {
    format!(
        "{}:{}:{}",
        monitor.name().map(String::as_str).unwrap_or("Display"),
        monitor.position().x,
        monitor.position().y
    )
}
/// Look ids come from the org's Looks setting: lowercase letters, digits and dashes.
fn valid_look(look: &Option<String>) -> Result<(), String> {
    match look {
        Some(id)
            if id.is_empty()
                || id.len() > 40
                || !id
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') =>
        {
            Err("Invalid look".into())
        }
        _ => Ok(()),
    }
}
/// The display the output window loads: the clean screen, carrying its look.
fn output_path(org_slug: &str, look: &Option<String>) -> String {
    match look {
        Some(id) => format!("/timer/{org_slug}?output=clean&look={id}"),
        None => format!("/timer/{org_slug}?output=clean"),
    }
}

fn outputs_json(runtime: &OutputRuntime) -> Result<Vec<ActiveOutput>, String> {
    Ok(runtime
        .active
        .lock()
        .map_err(|_| "Output state unavailable")?
        .values()
        .cloned()
        .collect())
}

#[tauri::command]
pub async fn confidence_outputs(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    runtime: tauri::State<'_, OutputRuntime>,
) -> Result<Value, String> {
    require_operator(&window)?;
    let monitors: Vec<_> = app.available_monitors().map_err(|e| e.to_string())?.iter().map(|m| json!({
        "id": monitor_id(m), "name": m.name(), "width": m.size().width, "height": m.size().height,
    })).collect();
    let outputs = outputs_json(&runtime)?;
    // `active` keeps the single-output shape for older web versions.
    Ok(json!({
        "monitors": monitors,
        "decklink": native::inventory()?,
        "active": outputs.first(),
        "outputs": outputs,
        "multiOutput": true,
    }))
}

/// Stops an output and closes its window. Holds the lock only for the removal.
fn stop_output(app: &tauri::AppHandle, runtime: &OutputRuntime, key: &str) -> Result<(), String> {
    let removed = runtime
        .active
        .lock()
        .map_err(|_| "Output state unavailable")?
        .remove(key);
    if let Some(active) = removed {
        if let OutputTarget::Decklink { id, .. } = &active.target {
            native::stop(id);
        }
        if let Some(output) = app.get_webview_window(&active.label) {
            output.close().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Status for every output this computer runs, keyed by output key.
fn statuses(app: &tauri::AppHandle, runtime: &OutputRuntime) -> Result<Map<String, Value>, String> {
    let monitors: Vec<String> = app
        .available_monitors()
        .map_err(|e| e.to_string())?
        .iter()
        .map(monitor_id)
        .collect();
    let outputs = outputs_json(runtime)?;
    let mut result = Map::new();
    for active in outputs {
        let missing_window = app.get_webview_window(&active.label).is_none();
        let missing_monitor =
            matches!(&active.target, OutputTarget::Monitor { id } if !monitors.contains(id));
        if missing_window || missing_monitor {
            stop_output(app, runtime, &active.key)?;
            let message = if missing_monitor {
                "The assigned display was disconnected."
            } else {
                "The output window was closed."
            };
            runtime
                .ended
                .lock()
                .map_err(|_| "Output state unavailable")?
                .insert(active.key.clone(), message.into());
            continue;
        }
        let status = if !active.ready {
            json!({"state":"starting","message":"Loading the confidence screen…"})
        } else {
            match &active.target {
                OutputTarget::Monitor { .. } => {
                    json!({"state":"running","message":"Display output enabled"})
                }
                OutputTarget::Decklink { id, .. } => native::status(id)?,
            }
        };
        let mut status = status;
        status["orgSlug"] = json!(active.org_slug);
        status["look"] = json!(active.look);
        result.insert(active.key.clone(), status);
    }
    // An output that ended on its own reads as stopped with its reason, once.
    for (key, message) in std::mem::take(
        &mut *runtime
            .ended
            .lock()
            .map_err(|_| "Output state unavailable")?,
    ) {
        result
            .entry(key)
            .or_insert_with(|| json!({"state":"stopped","message":message}));
    }
    Ok(result)
}

#[tauri::command]
pub async fn screen_output_statuses(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    runtime: tauri::State<'_, OutputRuntime>,
) -> Result<Value, String> {
    require_operator(&window)?;
    Ok(Value::Object(statuses(&app, &runtime)?))
}

/// Legacy single-output status: the first running output, if any.
#[tauri::command]
pub async fn confidence_output_status(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    runtime: tauri::State<'_, OutputRuntime>,
) -> Result<Value, String> {
    require_operator(&window)?;
    let all = statuses(&app, &runtime)?;
    let first = outputs_json(&runtime)?.into_iter().next();
    Ok(match first {
        Some(active) => all
            .get(&active.key)
            .cloned()
            .unwrap_or(json!({"state":"stopped","message":"Output disabled"})),
        None => all
            .values()
            .next()
            .cloned()
            .unwrap_or(json!({"state":"stopped","message":"Output disabled"})),
    })
}

#[tauri::command]
pub async fn identify_confidence_monitor(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    id: String,
) -> Result<(), String> {
    require_operator(&window)?;
    let monitor = app
        .available_monitors()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|m| monitor_id(m) == id)
        .ok_or("This display is no longer connected")?;
    let label = format!(
        "identify-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_nanos()
    );
    let output = tauri::WebviewWindowBuilder::new(
        &app,
        label,
        tauri::WebviewUrl::App("identify-output.html".into()),
    )
    .title("Identify ShowPilot display")
    .decorations(false)
    .focused(false)
    .position(
        monitor.position().x as f64 / monitor.scale_factor(),
        monitor.position().y as f64 / monitor.scale_factor(),
    )
    .inner_size(
        monitor.size().width as f64 / monitor.scale_factor(),
        monitor.size().height as f64 / monitor.scale_factor(),
    )
    .fullscreen(true)
    .always_on_top(true)
    .build()
    .map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(4));
        let _ = output.close();
    });
    Ok(())
}

fn start_output(
    app: &tauri::AppHandle,
    runtime: &OutputRuntime,
    org_slug: String,
    target: OutputTarget,
    look: Option<String>,
) -> Result<(), String> {
    super::companion_window_spec(&org_slug, "timer")?;
    valid_look(&look)?;
    let key = target.key();
    // Changing a running output's look or format restarts only that output.
    stop_output(app, runtime, &key)?;
    let mut dimensions = (1280.0, 720.0);
    let mut video_size: Option<tauri::PhysicalSize<u32>> = None;
    let monitor = match &target {
        OutputTarget::Monitor { id } => Some(
            app.available_monitors()
                .map_err(|e| e.to_string())?
                .into_iter()
                .find(|m| monitor_id(m) == *id)
                .ok_or("This display is no longer connected")?,
        ),
        OutputTarget::Decklink { id, mode } => {
            let inventory = native::inventory()?;
            let found = inventory
                .get("devices")
                .and_then(Value::as_array)
                .and_then(|devices| {
                    devices
                        .iter()
                        .find(|d| d.get("id").and_then(Value::as_str) == Some(id))
                })
                .and_then(|device| device.get("modes"))
                .and_then(Value::as_array)
                .and_then(|modes| {
                    modes
                        .iter()
                        .find(|m| m.get("id").and_then(Value::as_u64) == Some(*mode as u64))
                })
                .ok_or("This DeckLink format is no longer available. Refresh outputs.")?;
            let width = found
                .get("width")
                .and_then(Value::as_f64)
                .ok_or("Invalid video width")?;
            let height = found
                .get("height")
                .and_then(Value::as_f64)
                .ok_or("Invalid video height")?;
            let scale = app
                .primary_monitor()
                .map_err(|e| e.to_string())?
                .map(|m| m.scale_factor())
                .unwrap_or(1.0);
            dimensions = (width / scale, height / scale);
            video_size = Some(tauri::PhysicalSize::new(width as u32, height as u32));
            None
        }
    };
    let label = format!(
        "confidence-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_nanos()
    );
    let url: tauri::Url = format!(
        "{}{}",
        super::companion_origin(),
        output_path(&org_slug, &look)
    )
    .parse()
    .map_err(|_| "Invalid confidence URL")?;
    let allowed = url.clone();
    let mut builder =
        tauri::WebviewWindowBuilder::new(app, &label, tauri::WebviewUrl::External(url))
            .title("ShowPilot Output")
            .inner_size(dimensions.0, dimensions.1)
            .decorations(false)
            .resizable(false)
            .focused(false)
            .background_color(tauri::window::Color(9, 10, 11, 255))
            .on_navigation(move |next| {
                next.origin() == allowed.origin()
                    && next.path() == allowed.path()
                    && next.query() == allowed.query()
            });
    if let Some(monitor) = &monitor {
        let factor = monitor.scale_factor();
        builder = builder
            .position(
                monitor.position().x as f64 / factor,
                monitor.position().y as f64 / factor,
            )
            .inner_size(
                monitor.size().width as f64 / factor,
                monitor.size().height as f64 / factor,
            )
            .fullscreen(true);
    }
    let output = builder.build().map_err(|e| e.to_string())?;
    if let Some(size) = video_size {
        if let Err(error) = output.set_size(size) {
            let _ = output.close();
            return Err(error.to_string());
        }
    }
    runtime
        .active
        .lock()
        .map_err(|_| "Output state unavailable")?
        .insert(
            key.clone(),
            ActiveOutput {
                key: key.clone(),
                org_slug,
                label: label.clone(),
                target,
                look,
                ready: false,
            },
        );
    // A failed page load must not leave a misleading permanent "starting" state.
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(30));
        let state = handle.state::<OutputRuntime>();
        let stalled = state
            .active
            .lock()
            .map(|guard| {
                guard
                    .get(&key)
                    .is_some_and(|active| active.label == label && !active.ready)
            })
            .unwrap_or(false);
        if stalled {
            let _ = stop_output(&handle, &state, &key);
            if let Ok(mut ended) = state.ended.lock() {
                ended.insert(
                    key,
                    "The output did not load. Check the connection and try again.".into(),
                );
            }
        }
    });
    Ok(())
}

/// Starts (or restarts) one output with a look. Other outputs keep running.
#[tauri::command]
pub async fn start_screen_output(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    runtime: tauri::State<'_, OutputRuntime>,
    org_slug: String,
    target: OutputTarget,
    look: Option<String>,
) -> Result<(), String> {
    require_operator(&window)?;
    start_output(&app, &runtime, org_slug, target, look)
}

#[tauri::command]
pub async fn stop_screen_output(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    runtime: tauri::State<'_, OutputRuntime>,
    key: String,
) -> Result<(), String> {
    require_operator(&window)?;
    stop_output(&app, &runtime, &key)
}

/// Legacy: one output at a time, always the org's default stage look.
#[tauri::command]
pub async fn start_confidence_output(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    runtime: tauri::State<'_, OutputRuntime>,
    org_slug: String,
    target: OutputTarget,
) -> Result<(), String> {
    require_operator(&window)?;
    if !outputs_json(&runtime)?.is_empty() {
        return Err("Disable the current output before changing its assignment".into());
    }
    start_output(&app, &runtime, org_slug, target, None)
}

/// Legacy: stops every output.
#[tauri::command]
pub async fn stop_confidence_output(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    runtime: tauri::State<'_, OutputRuntime>,
) -> Result<(), String> {
    require_operator(&window)?;
    for active in outputs_json(&runtime)? {
        stop_output(&app, &runtime, &active.key)?;
    }
    Ok(())
}

/// Called by the clean display only after its show data is available.
#[tauri::command]
pub async fn confidence_output_ready(
    window: tauri::WebviewWindow,
    runtime: tauri::State<'_, OutputRuntime>,
) -> Result<(), String> {
    let mut guard = runtime
        .active
        .lock()
        .map_err(|_| "Output state unavailable")?;
    let active = guard
        .values_mut()
        .find(|active| active.label == window.label())
        .ok_or("This is not an assigned output window")?;
    if active.ready {
        return Ok(());
    }
    if let OutputTarget::Decklink { id, mode } = &active.target {
        native::start(id, *mode, &window)?;
    }
    active.ready = true;
    Ok(())
}

#[tauri::command]
pub async fn close_confidence_output_window(
    window: tauri::WebviewWindow,
    runtime: tauri::State<'_, OutputRuntime>,
) -> Result<(), String> {
    let removed = {
        let mut guard = runtime
            .active
            .lock()
            .map_err(|_| "Output state unavailable")?;
        let key = guard
            .values()
            .find(|active| active.label == window.label())
            .map(|active| active.key.clone())
            .ok_or("This is not an assigned output window")?;
        guard.remove(&key)
    };
    if let Some(OutputTarget::Decklink { id, .. }) = removed.map(|active| active.target) {
        native::stop(&id);
    }
    window.close().map_err(|e| e.to_string())
}

pub fn window_closed(app: &tauri::AppHandle, label: &str) {
    let state = app.state::<OutputRuntime>();
    // Start/stop already owns cleanup when its own close emits this event.
    let removed = state.active.try_lock().ok().and_then(|mut guard| {
        let key = guard
            .values()
            .find(|active| active.label == label)?
            .key
            .clone();
        guard.remove(&key)
    });
    if let Some(active) = removed {
        if let OutputTarget::Decklink { id, .. } = &active.target {
            native::stop(id);
        }
        if let Ok(mut ended) = state.ended.try_lock() {
            ended.insert(active.key, "The output window was closed.".into());
        }
    }
}
pub fn shutdown() {
    native::stop_all();
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn targets_require_a_channel_and_real_mode() {
        assert!(
            serde_json::from_value::<OutputTarget>(json!({"kind":"decklink","id":"1:0"})).is_err()
        );
        assert!(serde_json::from_value::<OutputTarget>(
            json!({"kind":"decklink","id":"1:0","mode":-1})
        )
        .is_err());
        assert!(
            serde_json::from_value::<OutputTarget>(json!({"kind":"ndi","id":"camera"})).is_err()
        );
    }
    #[test]
    fn each_display_and_channel_is_its_own_output_whatever_the_format() {
        let sdi1 = OutputTarget::Decklink {
            id: "1:0".into(),
            mode: 1,
        };
        let sdi1_other_format = OutputTarget::Decklink {
            id: "1:0".into(),
            mode: 2,
        };
        let sdi2 = OutputTarget::Decklink {
            id: "1:1".into(),
            mode: 1,
        };
        let display = OutputTarget::Monitor {
            id: "Display 2:1920:0".into(),
        };
        assert_eq!(sdi1.key(), sdi1_other_format.key());
        assert_ne!(sdi1.key(), sdi2.key());
        assert_eq!(display.key(), "monitor:Display 2:1920:0");
    }
    #[test]
    fn outputs_carry_only_valid_look_ids() {
        assert!(valid_look(&None).is_ok());
        assert!(valid_look(&Some("look-abc123".into())).is_ok());
        assert!(valid_look(&Some("operator".into())).is_ok());
        for bad in ["", "Look", "look&view=operator", "../x", &"a".repeat(41)] {
            assert!(valid_look(&Some(bad.into())).is_err(), "{bad}");
        }
        assert_eq!(output_path("venue", &None), "/timer/venue?output=clean");
        assert_eq!(
            output_path("venue", &Some("look-abc".into())),
            "/timer/venue?output=clean&look=look-abc"
        );
    }
    #[test]
    fn installed_driver_inventory_is_read_only() {
        let inventory = native::inventory().unwrap();
        assert!(inventory["devices"].is_array());
        // No EnableVideoOutput, profile switch, or screen-capture request.
    }
}

pub fn diagnose_decklink() -> Result<Value, String> {
    native::inventory()
}
