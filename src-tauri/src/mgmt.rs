// BeinStudio management modules (sud-ai idea, rebuilt for Bein216).
// Local JSON storage only — no server, no API keys, no internet required
// except the optional live jackpot read from bein216.com.
// If a JSON file is missing we start empty (agents are seeded with the 4
// real Nabeul agents); if it is corrupt we keep a .bak copy, start empty
// and tell the user — never crash.
// Commercial numbers (registrations, deposits, sales) are NEVER invented:
// counters() returns None for them until HYDRA supplies them.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

fn home_dir() -> PathBuf {
    std::env::var("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("~"))
}

fn workspace() -> PathBuf {
    home_dir().join("workspace")
}

fn bein_dir() -> PathBuf {
    workspace().join("bein216")
}

fn mgmt_dir() -> PathBuf {
    bein_dir().join("beinstudio").join("mgmt")
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn new_id(prefix: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{prefix}-{nanos}")
}

// ---------- records ----------

#[derive(Serialize, Deserialize, Clone)]
pub struct Agent {
    pub id: String,
    pub name: String,
    pub governorate: String,
    pub payments: String,
    pub channels: String,
    pub status: String,
    pub verified: String,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Player {
    pub id: String,
    pub name: String,
    pub governorate: String,
    pub agent: String,
    pub note: String,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Order {
    pub id: String,
    pub kind: String,
    pub price_tnd: u32,
    pub min_deposit_tnd: u32,
    pub agent: String,
    pub status: String,
    pub note: String,
    pub created_unix: u64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct FinanceEntry {
    pub id: String,
    pub kind: String,
    pub amount_tnd: f64,
    pub agent: String,
    pub note: String,
    pub created_unix: u64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct TrackingEntry {
    pub id: String,
    pub date: String,
    pub slot: String,
    pub posters: String,
    pub status: String,
    pub note: String,
}

#[derive(Serialize)]
pub struct ListResult<T: Serialize> {
    pub items: Vec<T>,
    pub note: Option<String>,
}

#[derive(Serialize)]
pub struct FinanceSummary {
    pub deposits: f64,
    pub withdrawals: f64,
    pub cashback: f64,
    pub entries: usize,
}

#[derive(Serialize)]
pub struct Counters {
    pub page_followers: u32,
    pub ig_followers: u32,
    pub threads_followers: u32,
    pub group_members: u32,
    pub matches_total: u32,
    pub posters_verified: u32,
    pub target_fb_min: u32,
    pub target_fb_max: u32,
    pub target_ig_min: u32,
    pub target_ig_max: u32,
    pub target_agent_sales_day: u32,
    // Commercial numbers: None = not supplied by HYDRA yet (never invented).
    pub registrations: Option<u32>,
    pub deposits_total: Option<f64>,
    pub agent_sales_day: Option<f64>,
    pub active_players: Option<u32>,
}

#[derive(Serialize)]
pub struct Jackpot {
    pub ultimate: f64,
    pub vip: f64,
    pub plus: f64,
    pub basic: f64,
    pub fetched_unix: u64,
}

#[derive(Serialize)]
pub struct MgmtInfo {
    pub mgmt_dir: String,
    pub reports_dir: String,
    pub trial_review: String,
    pub day8_report: String,
    pub posters_dir: String,
}

// ---------- JSON store helpers ----------

fn parse_list<T>(text: &str) -> Result<Vec<T>, String>
where
    T: for<'de> serde::Deserialize<'de>,
{
    serde_json::from_str(text).map_err(|e| e.to_string())
}

fn load_list<T>(file: &str) -> (Vec<T>, Option<String>)
where
    T: for<'de> serde::Deserialize<'de>,
{
    let path = mgmt_dir().join(file);
    match fs::read_to_string(&path) {
        Err(_) => (Vec::new(), None),
        Ok(text) => match parse_list::<T>(&text) {
            Ok(v) => (v, None),
            Err(_) => {
                let _ = fs::copy(&path, mgmt_dir().join(format!("{file}.bak")));
                (
                    Vec::new(),
                    Some(format!(
                        "الملف {file} كان تالف — بدينا من صفر، والنسخة التالفة محفوظة {file}.bak"
                    )),
                )
            }
        },
    }
}

fn save_list<T: Serialize>(file: &str, items: &[T]) -> Result<(), String> {
    let dir = mgmt_dir();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(items).map_err(|e| e.to_string())?;
    fs::write(dir.join(file), text).map_err(|e| e.to_string())
}

fn seed_agents() -> Vec<Agent> {
    vec![
        Agent {
            id: "agent-admincapbon".into(),
            name: "AdminCapBon".into(),
            governorate: "Nabeul".into(),
            payments: "D17 / cash".into(),
            channels: "WhatsApp / Telegram".into(),
            status: "active".into(),
            verified: "02/12/2026".into(),
        },
        Agent {
            id: "agent-lionshop".into(),
            name: "LionShop".into(),
            governorate: "Nabeul".into(),
            payments: "D17 / cash".into(),
            channels: "WhatsApp / Telegram".into(),
            status: "active".into(),
            verified: "02/12/2026".into(),
        },
        Agent {
            id: "agent-birlshop".into(),
            name: "BirLShop".into(),
            governorate: "Nabeul".into(),
            payments: "cash".into(),
            channels: "WhatsApp".into(),
            status: "active".into(),
            verified: "02/12/2026".into(),
        },
        Agent {
            id: "agent-djappashop".into(),
            name: "DjappaShop".into(),
            governorate: "Nabeul".into(),
            payments: "D17 / izi/wafa cash / cash".into(),
            channels: "WhatsApp / Telegram".into(),
            status: "active".into(),
            verified: "02/12/2026".into(),
        },
    ]
}

/// Real Bein216 prices (no commission). Partner / VIP are special terms:
/// price 0 means "شروط خاصة" in the UI.
fn price_for(kind: &str) -> Option<(u32, u32)> {
    match kind {
        "Shop" => Some((450, 1000)),
        "Admin" => Some((400, 3000)),
        "Super Admin" => Some((350, 5000)),
        "Partner" => Some((0, 0)),
        "VIP" => Some((0, 0)),
        _ => None,
    }
}

// ---------- commands: agents ----------

#[tauri::command]
pub fn agents_list() -> ListResult<Agent> {
    let path = mgmt_dir().join("agents.json");
    if !path.exists() {
        let items = seed_agents();
        let _ = save_list("agents.json", &items);
        return ListResult {
            items,
            note: Some("سجل الوكلاء الأربعة (نابل) تم إنشاؤه من البيانات الحقيقية.".into()),
        };
    }
    let (items, note) = load_list::<Agent>("agents.json");
    ListResult { items, note }
}

#[tauri::command]
pub fn agent_add(mut agent: Agent) -> Result<ListResult<Agent>, String> {
    if agent.name.trim().is_empty() {
        return Err("اسم الوكيل فارغ.".into());
    }
    if agent.id.trim().is_empty() {
        agent.id = new_id("agent");
    }
    if agent.status.trim().is_empty() {
        agent.status = "active".into();
    }
    if agent.governorate.trim().is_empty() {
        agent.governorate = "Nabeul".into();
    }
    let (mut items, _) = load_list::<Agent>("agents.json");
    if items.iter().any(|a| a.id == agent.id) {
        return Err("وكيل بنفس المعرف موجود.".into());
    }
    items.push(agent);
    save_list("agents.json", &items)?;
    Ok(ListResult { items, note: None })
}

#[tauri::command]
pub fn agent_set_status(id: String, status: String) -> Result<ListResult<Agent>, String> {
    if status != "active" && status != "frozen" {
        return Err("الحالة لازم تكون active أو frozen.".into());
    }
    let (mut items, _) = load_list::<Agent>("agents.json");
    match items.iter_mut().find(|a| a.id == id) {
        Some(a) => a.status = status,
        None => return Err("الوكيل موش موجود.".into()),
    }
    save_list("agents.json", &items)?;
    Ok(ListResult { items, note: None })
}

// ---------- commands: players ----------

#[tauri::command]
pub fn players_list() -> ListResult<Player> {
    let (items, note) = load_list::<Player>("players.json");
    ListResult { items, note }
}

#[tauri::command]
pub fn player_add(mut player: Player) -> Result<ListResult<Player>, String> {
    if player.name.trim().is_empty() {
        return Err("اسم اللاعب فارغ.".into());
    }
    if player.governorate.trim().is_empty() {
        return Err("الولاية فارغة — اللاعب يتربط بوكيله الأقرب حسب الولاية.".into());
    }
    if player.id.trim().is_empty() {
        player.id = new_id("player");
    }
    let (mut items, _) = load_list::<Player>("players.json");
    items.push(player);
    save_list("players.json", &items)?;
    Ok(ListResult { items, note: None })
}

// ---------- commands: orders ----------

#[tauri::command]
pub fn orders_list() -> ListResult<Order> {
    let (items, note) = load_list::<Order>("orders.json");
    ListResult { items, note }
}

#[tauri::command]
pub fn order_add(kind: String, agent: String, note: String) -> Result<ListResult<Order>, String> {
    let kind = kind.trim();
    let (price, min) = price_for(kind).ok_or("نوع الحساب غير معروف.")?;
    let (mut items, _) = load_list::<Order>("orders.json");
    items.push(Order {
        id: new_id("order"),
        kind: kind.to_string(),
        price_tnd: price,
        min_deposit_tnd: min,
        agent,
        status: "new".into(),
        note,
        created_unix: now_unix(),
    });
    save_list("orders.json", &items)?;
    Ok(ListResult { items, note: None })
}

// ---------- commands: finance ----------

#[tauri::command]
pub fn finance_list() -> ListResult<FinanceEntry> {
    let (items, note) = load_list::<FinanceEntry>("finance.json");
    ListResult { items, note }
}

#[tauri::command]
pub fn finance_add(
    kind: String,
    amount_tnd: f64,
    agent: String,
    note: String,
) -> Result<ListResult<FinanceEntry>, String> {
    if !["deposit", "withdrawal", "cashback"].contains(&kind.as_str()) {
        return Err("نوع العملية لازم يكون deposit أو withdrawal أو cashback.".into());
    }
    if !(amount_tnd > 0.0) || !amount_tnd.is_finite() {
        return Err("المبلغ لازم يكون أكبر من صفر.".into());
    }
    let (mut items, _) = load_list::<FinanceEntry>("finance.json");
    items.push(FinanceEntry {
        id: new_id("fin"),
        kind,
        amount_tnd,
        agent,
        note,
        created_unix: now_unix(),
    });
    save_list("finance.json", &items)?;
    Ok(ListResult { items, note: None })
}

#[tauri::command]
pub fn finance_summary() -> FinanceSummary {
    let (items, _) = load_list::<FinanceEntry>("finance.json");
    let mut s = FinanceSummary {
        deposits: 0.0,
        withdrawals: 0.0,
        cashback: 0.0,
        entries: items.len(),
    };
    for e in &items {
        match e.kind.as_str() {
            "deposit" => s.deposits += e.amount_tnd,
            "withdrawal" => s.withdrawals += e.amount_tnd,
            "cashback" => s.cashback += e.amount_tnd,
            _ => {}
        }
    }
    s
}

// ---------- commands: counters ----------

#[tauri::command]
pub fn counters() -> Counters {
    Counters {
        page_followers: 26,
        ig_followers: 4,
        threads_followers: 2,
        group_members: 16,
        matches_total: 78,
        posters_verified: 57,
        target_fb_min: 10000,
        target_fb_max: 30000,
        target_ig_min: 5000,
        target_ig_max: 20000,
        target_agent_sales_day: 5000,
        // Commercial numbers: None until HYDRA supplies them. Never invented.
        registrations: None,
        deposits_total: None,
        agent_sales_day: None,
        active_players: None,
    }
}

// ---------- commands: tracking ----------

#[tauri::command]
pub fn tracking_list() -> ListResult<TrackingEntry> {
    let (items, note) = load_list::<TrackingEntry>("tracking.json");
    ListResult { items, note }
}

#[tauri::command]
pub fn tracking_add(mut entry: TrackingEntry) -> Result<ListResult<TrackingEntry>, String> {
    if entry.date.trim().is_empty() {
        return Err("التاريخ فارغ.".into());
    }
    if entry.slot.trim().is_empty() {
        return Err("الحصة فارغة.".into());
    }
    if entry.id.trim().is_empty() {
        entry.id = new_id("track");
    }
    if entry.status.trim().is_empty() {
        entry.status = "todo".into();
    }
    let (mut items, _) = load_list::<TrackingEntry>("tracking.json");
    items.push(entry);
    save_list("tracking.json", &items)?;
    Ok(ListResult { items, note: None })
}

// ---------- commands: jackpot (live read, never stored) ----------

/// Parse one tier from the Next.js flight payload embedded in the homepage:
/// {"levels":[{"name":"Ultimate","amount":914.65},...]} — the quotes are
/// backslash-escaped in the raw HTML.
fn parse_jackpot_flight(html: &str, name: &str) -> Option<f64> {
    let needle = format!("\\\"name\\\":\\\"{name}\\\",\\\"amount\\\":");
    let i = html.find(&needle)? + needle.len();
    let rest = &html[i..];
    let end = rest.find(|c: char| !(c.is_ascii_digit() || c == '.'))?;
    rest[..end].parse::<f64>().ok()
}

/// Fallback: the server-rendered jackpot section shows
/// `>Ultimate</p> ... <span class="truncate tabular-nums">914.65</span>`.
fn parse_jackpot_rendered(html: &str, name: &str) -> Option<f64> {
    let needle = format!(">{name}</p>");
    let i = html.find(&needle)? + needle.len();
    let rest = &html[i..];
    let j = rest.find("tabular-nums\">")? + "tabular-nums\">".len();
    let num = &rest[j..];
    let end = num.find(|c: char| !(c.is_ascii_digit() || c == '.'))?;
    num[..end].parse::<f64>().ok()
}

fn parse_jackpot_tier(html: &str, name: &str) -> Option<f64> {
    parse_jackpot_flight(html, name).or_else(|| parse_jackpot_rendered(html, name))
}

#[tauri::command]
pub fn jackpot_live() -> Result<Jackpot, String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36")
        .build()
        .map_err(|e| e.to_string())?;
    let html = client
        .get("https://bein216.com/")
        .send()
        .map_err(|e| format!("ما نجمتش نوصّل لـ bein216.com: {e}"))?
        .text()
        .map_err(|e| e.to_string())?;
    match (
        parse_jackpot_tier(&html, "Ultimate"),
        parse_jackpot_tier(&html, "VIP"),
        parse_jackpot_tier(&html, "Plus"),
        parse_jackpot_tier(&html, "Basic"),
    ) {
        (Some(ultimate), Some(vip), Some(plus), Some(basic)) => Ok(Jackpot {
            ultimate,
            vip,
            plus,
            basic,
            fetched_unix: now_unix(),
        }),
        _ => Err(
            "الجاكبوت موش ظاهر في صفحة bein216.com توة — افتح الموقع واقراه من غادي."
                .into(),
        ),
    }
}

// ---------- commands: paths ----------

#[tauri::command]
pub fn mgmt_info() -> MgmtInfo {
    MgmtInfo {
        mgmt_dir: mgmt_dir().to_string_lossy().into_owned(),
        reports_dir: workspace()
            .join("goals/bein216-empire-strategy/files")
            .to_string_lossy()
            .into_owned(),
        trial_review: workspace()
            .join("goals/bein216-empire-strategy/files/trial-review-2026-12-02-to-08.md")
            .to_string_lossy()
            .into_owned(),
        day8_report: workspace()
            .join("goals/bein216-empire-strategy/files/day-8-report-2026-12-08.md")
            .to_string_lossy()
            .into_owned(),
        posters_dir: bein_dir().join("posters-gemini").to_string_lossy().into_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seed_agents_are_the_four_real_nabeul_agents() {
        let agents = seed_agents();
        assert_eq!(agents.len(), 4);
        let names: Vec<&str> = agents.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, ["AdminCapBon", "LionShop", "BirLShop", "DjappaShop"]);
        assert!(agents.iter().all(|a| a.governorate == "Nabeul"));
        assert!(agents.iter().all(|a| a.status == "active"));
        assert!(agents.iter().all(|a| a.verified == "02/12/2026"));
    }

    #[test]
    fn price_for_matches_the_real_price_list() {
        assert_eq!(price_for("Shop"), Some((450, 1000)));
        assert_eq!(price_for("Admin"), Some((400, 3000)));
        assert_eq!(price_for("Super Admin"), Some((350, 5000)));
        assert_eq!(price_for("Partner"), Some((0, 0)));
        assert_eq!(price_for("VIP"), Some((0, 0)));
        assert_eq!(price_for("Gold"), None);
    }

    #[test]
    fn parse_list_rejects_corrupt_json() {
        let bad: Result<Vec<Agent>, String> = parse_list("{not json");
        assert!(bad.is_err());
        let ok: Vec<Agent> = parse_list("[]").unwrap();
        assert!(ok.is_empty());
    }

    #[test]
    fn jackpot_flight_payload_parses() {
        let sample = r#"[\"$L19\",null,{\"levels\":[{\"name\":\"Ultimate\",\"amount\":914.65},{\"name\":\"VIP\",\"amount\":321.81},{\"name\":\"Plus\",\"amount\":138.61},{\"name\":\"Basic\",\"amount\":59.39}]}"#;
        assert_eq!(parse_jackpot_tier(sample, "Ultimate"), Some(914.65));
        assert_eq!(parse_jackpot_tier(sample, "VIP"), Some(321.81));
        assert_eq!(parse_jackpot_tier(sample, "Plus"), Some(138.61));
        assert_eq!(parse_jackpot_tier(sample, "Basic"), Some(59.39));
        assert_eq!(parse_jackpot_tier(sample, "Mega"), None);
    }

    #[test]
    fn jackpot_rendered_section_parses() {
        let sample = r#"<p class="truncate" style="color:#4fc3f7">Ultimate</p><div><span class="truncate tabular-nums">914.65</span><span>د.ت</span></div>"#;
        assert_eq!(parse_jackpot_tier(sample, "Ultimate"), Some(914.65));
    }

    #[test]
    fn store_round_trip_in_temp_home() {
        let tmp = std::env::temp_dir().join(format!("beinstudio-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        std::env::set_var("HOME", &tmp);
        // First agents_list seeds the 4 real Nabeul agents.
        let list = agents_list();
        assert_eq!(list.items.len(), 4);
        assert!(list.note.is_some());
        // Add + freeze an agent.
        let added = agent_add(Agent {
            id: "".into(),
            name: "TestShop".into(),
            governorate: "Tunis".into(),
            payments: "cash".into(),
            channels: "WhatsApp".into(),
            status: "".into(),
            verified: "".into(),
        })
        .unwrap();
        assert_eq!(added.items.len(), 5);
        let frozen = agent_set_status(added.items[4].id.clone(), "frozen".into()).unwrap();
        assert_eq!(frozen.items[4].status, "frozen");
        assert!(agent_set_status("nope".into(), "frozen".into()).is_err());
        // Order prices come from the real price list, never from the caller.
        let orders = order_add("Super Admin".into(), "AdminCapBon".into(), "test".into()).unwrap();
        assert_eq!(orders.items[0].price_tnd, 350);
        assert_eq!(orders.items[0].min_deposit_tnd, 5000);
        assert!(order_add("Gold".into(), "".into(), "".into()).is_err());
        // Finance validation + summary.
        let fin = finance_add("deposit".into(), 1000.0, "AdminCapBon".into(), "".into()).unwrap();
        assert_eq!(fin.items.len(), 1);
        assert!(finance_add("deposit".into(), -5.0, "".into(), "".into()).is_err());
        assert!(finance_add("bogus".into(), 10.0, "".into(), "".into()).is_err());
        let sum = finance_summary();
        assert_eq!(sum.deposits, 1000.0);
        assert_eq!(sum.entries, 1);
        // Corrupt JSON: empty + note + .bak kept.
        fs::write(mgmt_dir().join("players.json"), "{corrupt").unwrap();
        let p = players_list();
        assert!(p.items.is_empty());
        assert!(p.note.is_some());
        assert!(mgmt_dir().join("players.json.bak").exists());
        // Counters never invent commercial numbers.
        let c = counters();
        assert_eq!(c.page_followers, 26);
        assert_eq!(c.registrations, None);
        assert_eq!(c.deposits_total, None);
        std::env::remove_var("HOME");
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn finance_summary_math() {
        let entries = vec![
            FinanceEntry {
                id: "x".into(),
                kind: "deposit".into(),
                amount_tnd: 1000.0,
                agent: "a".into(),
                note: "".into(),
                created_unix: 0,
            },
            FinanceEntry {
                id: "y".into(),
                kind: "cashback".into(),
                amount_tnd: 50.0,
                agent: "a".into(),
                note: "".into(),
                created_unix: 0,
            },
        ];
        let mut s = FinanceSummary {
            deposits: 0.0,
            withdrawals: 0.0,
            cashback: 0.0,
            entries: entries.len(),
        };
        for e in &entries {
            match e.kind.as_str() {
                "deposit" => s.deposits += e.amount_tnd,
                "withdrawal" => s.withdrawals += e.amount_tnd,
                "cashback" => s.cashback += e.amount_tnd,
                _ => {}
            }
        }
        assert_eq!(s.deposits, 1000.0);
        assert_eq!(s.cashback, 50.0);
        assert_eq!(s.withdrawals, 0.0);
    }
}
