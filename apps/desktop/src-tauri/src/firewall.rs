//! The Windows firewall and the venue network (native apps M3.4).
//!
//! Windows asks whether to allow the app the first time it listens, and allows it only on the
//! network type it is on then (the spike's finding): a computer first allowed on a Public
//! network is blocked once the hall's Wi-Fi is Private, and phones find it but cannot reach
//! it. So the desktop reads the inbound rules, which needs no administrator rights, and says
//! when none covers it for the network it is on now. One administrator prompt then allows it
//! on every network type. A rule applies only to sockets that start listening after it, so
//! the interface starts the venue network's listener again afterwards.
//!
//! Which rules cover the app is decided by `coverage`, on every platform, so it is tested
//! everywhere; reading the rules and the prompt are Windows only.

use serde::Serialize;

/// The profile bits of Windows' firewall: Domain, Private and Public networks.
pub const PROFILE_DOMAIN: i32 = 1;
pub const PROFILE_PRIVATE: i32 = 2;
pub const PROFILE_PUBLIC: i32 = 4;
const PROTOCOL_TCP: i32 = 6;
const PROTOCOL_ANY: i32 = 256;

/// What the decision needs of one firewall rule.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Rule {
    /// The program it is for; none for a rule for every program, and for most Store apps'.
    pub application: Option<String>,
    pub inbound: bool,
    pub enabled: bool,
    pub allow: bool,
    /// The network types it applies to, as profile bits.
    pub profiles: i32,
    pub protocol: i32,
    /// `*`, empty, or a list of ports and ranges: `80,443,5000-5010`.
    pub local_ports: String,
    /// Only for a Windows service or a Store app, so never for this app, whatever its program.
    pub limited: bool,
}

/// Whether phones can reach this computer through the firewall on the networks it is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Coverage {
    /// Allowed, or the firewall is off for those networks.
    Allowed,
    /// A rule blocks it, as after Cancel in Windows' first prompt.
    Blocked,
    /// No rule allows it: Windows drops what phones send.
    NotAllowed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FirewallStatus {
    /// False on other systems, and when the rules could not be read.
    pub supported: bool,
    pub coverage: Option<Coverage>,
    /// The network types this computer is on now, as profile bits, so the interface notices
    /// a change of network.
    pub profiles: i32,
}

/// Expands `%NAME%` as Windows does in a rule's program, from `lookup`.
fn expand(path: &str, lookup: &dyn Fn(&str) -> Option<String>) -> String {
    let mut out = String::new();
    let mut rest = path;
    while let Some(start) = rest.find('%') {
        let Some(len) = rest[start + 1..].find('%') else {
            break;
        };
        let name = &rest[start + 1..start + 1 + len];
        out.push_str(&rest[..start]);
        match lookup(name) {
            Some(value) => out.push_str(&value),
            None => out.push_str(&rest[start..start + len + 2]),
        }
        rest = &rest[start + len + 2..];
    }
    out.push_str(rest);
    out
}

/// Windows paths compare without case, either slash.
fn same_program(rule: &str, exe: &str, lookup: &dyn Fn(&str) -> Option<String>) -> bool {
    let normal = |path: &str| path.replace('/', "\\").to_lowercase();
    normal(&expand(rule, lookup)) == normal(exe)
}

fn every_port(ports: &str) -> bool {
    matches!(ports.trim(), "" | "*")
}

fn covers_port(ports: &str, port: u16) -> bool {
    if every_port(ports) {
        return true;
    }
    ports.split(',').any(|part| {
        let part = part.trim();
        match part.split_once('-') {
            Some((low, high)) => match (low.trim().parse::<u16>(), high.trim().parse::<u16>()) {
                (Ok(low), Ok(high)) => (low..=high).contains(&port),
                _ => false,
            },
            None => part.parse::<u16>() == Ok(port),
        }
    })
}

/// Whether `rule` decides what happens to phones reaching `exe` on `port` over `profile`.
///
/// A rule with no program counts only when it names the port. Windows does not always give a
/// Store app's package, so its rule can read as one for every program and port (M3.7, E). A
/// real one of those is left out too: one that allows costs a warning its button clears, and
/// one that blocks is missed.
fn applies(
    rule: &Rule,
    exe: &str,
    profile: i32,
    port: u16,
    lookup: &dyn Fn(&str) -> Option<String>,
) -> bool {
    rule.enabled
        && rule.inbound
        && !rule.limited
        && rule.profiles & profile != 0
        && (rule.protocol == PROTOCOL_ANY || rule.protocol == PROTOCOL_TCP)
        && covers_port(&rule.local_ports, port)
        && match rule.application.as_deref().map(str::trim) {
            None | Some("") => !every_port(&rule.local_ports),
            Some(program) => same_program(program, exe, lookup),
        }
}

/// The firewall's word for `exe` listening on `port`, on the network types in `current`
/// where the firewall is on (`enabled`). A block rule wins over any allow rule, as in Windows.
pub fn coverage(
    rules: &[Rule],
    exe: &str,
    current: i32,
    enabled: i32,
    port: u16,
    lookup: &dyn Fn(&str) -> Option<String>,
) -> Coverage {
    let mut result = Coverage::Allowed;
    for profile in [PROFILE_DOMAIN, PROFILE_PRIVATE, PROFILE_PUBLIC] {
        if current & enabled & profile == 0 {
            continue;
        }
        let matching = || {
            rules
                .iter()
                .filter(|rule| applies(rule, exe, profile, port, lookup))
        };
        if matching().any(|rule| !rule.allow) {
            return Coverage::Blocked;
        }
        if !matching().any(|rule| rule.allow) {
            result = Coverage::NotAllowed;
        }
    }
    result
}

/// The interface asks whether phones can reach this computer (M3.4).
#[tauri::command(async)]
pub fn firewall_status() -> FirewallStatus {
    #[cfg(target_os = "windows")]
    {
        match windows_firewall::read() {
            Ok(read) => {
                let lookup = |name: &str| std::env::var(name).ok();
                FirewallStatus {
                    supported: true,
                    coverage: Some(coverage(
                        &read.rules,
                        &read.exe,
                        read.current,
                        read.enabled,
                        crate::lan::LAN_PORT,
                        &lookup,
                    )),
                    profiles: read.current,
                }
            }
            Err(error) => {
                eprintln!("[firewall] Could not read the rules: {error}");
                FirewallStatus {
                    supported: false,
                    coverage: None,
                    profiles: 0,
                }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    FirewallStatus {
        supported: false,
        coverage: None,
        profiles: 0,
    }
}

/// Allows this app on every network type, after one administrator prompt; false when the
/// operator said no to it. Its earlier inbound rules go first, as a block rule would win.
#[tauri::command(async)]
pub fn firewall_allow() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        windows_firewall::allow()
    }
    #[cfg(not(target_os = "windows"))]
    Err("not-windows".into())
}

#[cfg(target_os = "windows")]
mod windows_firewall {
    use super::Rule;
    use windows::core::{Interface, HSTRING, PCWSTR};
    use windows::Win32::Foundation::{CloseHandle, ERROR_CANCELLED, WAIT_OBJECT_0};
    use windows::Win32::NetworkManagement::WindowsFirewall::{
        INetFwPolicy2, INetFwRule, INetFwRule3, NetFwPolicy2, NET_FW_ACTION_ALLOW,
        NET_FW_PROFILE_TYPE2, NET_FW_RULE_DIR_IN,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_MULTITHREADED,
    };
    use windows::Win32::System::Ole::IEnumVARIANT;
    use windows::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject, INFINITE};
    use windows::Win32::System::Variant::{VariantClear, VARIANT, VT_DISPATCH};
    use windows::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    };
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

    pub struct Read {
        pub rules: Vec<Rule>,
        pub exe: String,
        pub current: i32,
        pub enabled: i32,
    }

    fn exe() -> Result<String, String> {
        std::env::current_exe()
            .map(|path| path.to_string_lossy().into_owned())
            .map_err(|e| e.to_string())
    }

    /// COM for this thread, released when dropped; a thread already set up is left as it is.
    struct Com(bool);

    impl Com {
        fn new() -> Self {
            Com(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok())
        }
    }

    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() };
            }
        }
    }

    fn rule(rule: &INetFwRule) -> windows::core::Result<Rule> {
        unsafe {
            let application = rule.ApplicationName().ok().map(|name| name.to_string());
            let service = rule.ServiceName().is_ok_and(|name| !name.is_empty());
            let store_app = rule
                .cast::<INetFwRule3>()
                .and_then(|rule| rule.LocalAppPackageId())
                .is_ok_and(|package| !package.is_empty());
            Ok(Rule {
                application: application.filter(|name| !name.is_empty()),
                inbound: rule.Direction()? == NET_FW_RULE_DIR_IN,
                enabled: rule.Enabled()?.as_bool(),
                allow: rule.Action()? == NET_FW_ACTION_ALLOW,
                profiles: rule.Profiles()?,
                protocol: rule.Protocol()?,
                local_ports: rule
                    .LocalPorts()
                    .map(|ports| ports.to_string())
                    .unwrap_or_default(),
                limited: service || store_app,
            })
        }
    }

    pub fn read() -> Result<Read, String> {
        let _com = Com::new();
        let err = |e: windows::core::Error| e.message();
        unsafe {
            let policy: INetFwPolicy2 =
                CoCreateInstance(&NetFwPolicy2, None, CLSCTX_INPROC_SERVER).map_err(err)?;
            let current = policy.CurrentProfileTypes().map_err(err)?;
            let mut enabled = 0;
            for profile in [
                super::PROFILE_DOMAIN,
                super::PROFILE_PRIVATE,
                super::PROFILE_PUBLIC,
            ] {
                if policy
                    .get_FirewallEnabled(NET_FW_PROFILE_TYPE2(profile))
                    .map_err(err)?
                    .as_bool()
                {
                    enabled |= profile;
                }
            }
            let items: IEnumVARIANT = policy
                .Rules()
                .map_err(err)?
                ._NewEnum()
                .map_err(err)?
                .cast()
                .map_err(err)?;
            let mut rules = Vec::new();
            loop {
                let mut slot = [VARIANT::default()];
                let mut fetched = 0u32;
                let _ = items.Next(&mut slot, &mut fetched);
                if fetched == 0 {
                    break;
                }
                let value = &slot[0].Anonymous.Anonymous;
                if value.vt == VT_DISPATCH {
                    if let Some(dispatch) = value.Anonymous.pdispVal.as_ref() {
                        if let Ok(each) = dispatch.cast::<INetFwRule>() {
                            if let Ok(read) = rule(&each) {
                                rules.push(read);
                            }
                        }
                    }
                }
                let _ = VariantClear(&mut slot[0]);
            }
            Ok(Read {
                rules,
                exe: exe()?,
                current,
                enabled,
            })
        }
    }

    pub fn allow() -> Result<bool, String> {
        let exe = exe()?;
        // netsh takes the program in quotes; a path never holds a quote.
        let commands = format!(
            "/c netsh advfirewall firewall delete rule name=all dir=in program=\"{exe}\" & \
             netsh advfirewall firewall add rule name=\"Worship Q\" dir=in action=allow \
             program=\"{exe}\" enable=yes profile=any"
        );
        let verb = HSTRING::from("runas");
        let file = HSTRING::from("cmd.exe");
        let parameters = HSTRING::from(commands);
        let mut info = SHELLEXECUTEINFOW {
            cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
            lpVerb: PCWSTR(verb.as_ptr()),
            lpFile: PCWSTR(file.as_ptr()),
            lpParameters: PCWSTR(parameters.as_ptr()),
            nShow: SW_HIDE.0,
            ..Default::default()
        };
        let _com = Com::new();
        unsafe {
            if let Err(error) = ShellExecuteExW(&mut info) {
                // No to the administrator prompt.
                if error.code() == ERROR_CANCELLED.to_hresult() {
                    return Ok(false);
                }
                return Err(error.message());
            }
            if info.hProcess.is_invalid() {
                return Err("no-process".into());
            }
            let waited = WaitForSingleObject(info.hProcess, INFINITE);
            let mut code = 1u32;
            let _ = GetExitCodeProcess(info.hProcess, &mut code);
            let _ = CloseHandle(info.hProcess);
            if waited != WAIT_OBJECT_0 {
                return Err("not-finished".into());
            }
            // The last command's exit code is cmd's: whether the rule was added.
            if code == 0 {
                Ok(true)
            } else {
                Err(format!("netsh-{code}"))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXE: &str = r"C:\Program Files\Worship Q\worship-q.exe";
    const PORT: u16 = 47_311;
    const ALL: i32 = 0x7FFF_FFFF;

    fn lookup(name: &str) -> Option<String> {
        (name.eq_ignore_ascii_case("ProgramFiles")).then(|| r"C:\Program Files".to_string())
    }

    /// What Windows' first prompt adds for the network type it was asked on.
    fn prompted(allow: bool, profiles: i32, protocol: i32) -> Rule {
        Rule {
            application: Some(EXE.to_string()),
            inbound: true,
            enabled: true,
            allow,
            profiles,
            protocol,
            local_ports: "*".into(),
            limited: false,
        }
    }

    fn check(rules: &[Rule], current: i32) -> Coverage {
        coverage(rules, EXE, current, ALL, PORT, &lookup)
    }

    #[test]
    fn allowed_on_the_network_type_it_was_first_allowed_on() {
        // The prompt adds a TCP and a UDP rule.
        let rules = [
            prompted(true, PROFILE_PUBLIC, PROTOCOL_TCP),
            prompted(true, PROFILE_PUBLIC, 17),
        ];
        assert_eq!(check(&rules, PROFILE_PUBLIC), Coverage::Allowed);
        // Then the hall's Wi-Fi is a Private network: no rule allows it there.
        assert_eq!(check(&rules, PROFILE_PRIVATE), Coverage::NotAllowed);
    }

    #[test]
    fn a_block_rule_wins_as_after_cancel() {
        let rules = [
            prompted(false, PROFILE_PRIVATE, PROTOCOL_TCP),
            prompted(true, ALL, PROTOCOL_ANY),
        ];
        assert_eq!(check(&rules, PROFILE_PRIVATE), Coverage::Blocked);
        assert_eq!(check(&rules, PROFILE_PUBLIC), Coverage::Allowed);
    }

    #[test]
    fn the_rule_the_button_adds_covers_every_network_type() {
        let rules = [prompted(true, ALL, PROTOCOL_ANY)];
        for profile in [PROFILE_DOMAIN, PROFILE_PRIVATE, PROFILE_PUBLIC] {
            assert_eq!(check(&rules, profile), Coverage::Allowed);
        }
    }

    #[test]
    fn only_rules_that_apply_count() {
        let other = Rule {
            application: Some(r"C:\Other\app.exe".into()),
            ..prompted(true, ALL, PROTOCOL_ANY)
        };
        let disabled = Rule {
            enabled: false,
            ..prompted(true, ALL, PROTOCOL_ANY)
        };
        let outbound = Rule {
            inbound: false,
            ..prompted(true, ALL, PROTOCOL_ANY)
        };
        let udp = prompted(true, ALL, 17);
        let other_port = Rule {
            local_ports: "80,443".into(),
            ..prompted(true, ALL, PROTOCOL_TCP)
        };
        let rules = [other, disabled, outbound, udp, other_port];
        assert_eq!(check(&rules, PROFILE_PRIVATE), Coverage::NotAllowed);
        // Nor does a block rule for another program.
        let blocks_other = Rule {
            application: Some(r"C:\Other\app.exe".into()),
            ..prompted(false, ALL, PROTOCOL_ANY)
        };
        assert_eq!(
            check(&[blocks_other], PROFILE_PRIVATE),
            Coverage::NotAllowed
        );
    }

    #[test]
    fn a_port_rule_for_every_program_counts() {
        let rule = Rule {
            application: None,
            local_ports: "47000-47999".into(),
            ..prompted(true, ALL, PROTOCOL_TCP)
        };
        assert_eq!(check(&[rule], PROFILE_PRIVATE), Coverage::Allowed);
    }

    /// Windows has many: a Store app's rule names its package, and a service's its service,
    /// often with no program (M3.7, E).
    #[test]
    fn a_rule_for_a_store_app_or_a_service_does_not_count() {
        let store_app = |allow| Rule {
            application: None,
            limited: true,
            ..prompted(allow, ALL, PROTOCOL_ANY)
        };
        assert_eq!(
            check(&[store_app(true)], PROFILE_PRIVATE),
            Coverage::NotAllowed
        );
        // Nor does one that blocks, beside a rule that allows this app.
        let rules = [store_app(false), prompted(true, ALL, PROTOCOL_ANY)];
        assert_eq!(check(&rules, PROFILE_PRIVATE), Coverage::Allowed);
    }

    /// As read on a Windows 11 PC (M3.7, E): most Store apps' rules give no package, service,
    /// program or port, so nothing read tells them from a rule for every program.
    #[test]
    fn a_rule_with_no_program_or_port_does_not_count() {
        let unmarked = |allow| Rule {
            application: None,
            local_ports: String::new(),
            ..prompted(allow, ALL, PROTOCOL_ANY)
        };
        let public_only = [
            prompted(true, PROFILE_PUBLIC, 17),
            prompted(true, PROFILE_PUBLIC, PROTOCOL_TCP),
            unmarked(true),
        ];
        assert_eq!(check(&public_only, PROFILE_PRIVATE), Coverage::NotAllowed);
        assert_eq!(check(&public_only, PROFILE_PUBLIC), Coverage::Allowed);
        // Nor does one that blocks, beside a rule that allows this app.
        let rules = [unmarked(false), prompted(true, ALL, PROTOCOL_ANY)];
        assert_eq!(check(&rules, PROFILE_PRIVATE), Coverage::Allowed);
    }

    #[test]
    fn programs_compare_as_windows_does() {
        let rule = Rule {
            application: Some(r"%ProgramFiles%/WORSHIP Q/Worship-Q.EXE".into()),
            ..prompted(true, ALL, PROTOCOL_ANY)
        };
        assert_eq!(check(&[rule], PROFILE_PRIVATE), Coverage::Allowed);
    }

    #[test]
    fn nothing_to_allow_where_the_firewall_is_off() {
        let rules = [prompted(true, PROFILE_PUBLIC, PROTOCOL_TCP)];
        let off_on_private = ALL & !PROFILE_PRIVATE;
        assert_eq!(
            coverage(&rules, EXE, PROFILE_PRIVATE, off_on_private, PORT, &lookup),
            Coverage::Allowed
        );
        // On two networks at once, each must be covered.
        assert_eq!(
            check(&rules, PROFILE_PRIVATE | PROFILE_PUBLIC),
            Coverage::NotAllowed
        );
    }

    #[test]
    fn reads_port_lists() {
        assert!(covers_port("", PORT));
        assert!(covers_port("*", PORT));
        assert!(covers_port("80, 47311", PORT));
        assert!(covers_port("47000-47400", PORT));
        assert!(!covers_port("47312-47400,80", PORT));
        assert!(!covers_port("RPC", PORT));
    }
}
