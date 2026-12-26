//! Policy-as-code, RBAC, loop-breakers, and typed-action guards for the RIMORA
//! simulation (P0-6). Everything here is **pure** and driven by data (the threshold
//! values mirror what `config/policy.yaml` will hold later) so the breaker/router
//! behaviour is unit-testable without HTTP or an LLM — and tunable without recompiling.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

// ---------------------------------------------------------------------------
// Roles & actions (RBAC)
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Sponsor,
    Pmo,
    Designer,
    Coder,
    Qa,
    Ops,
    Approver,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    DraftCharter,
    DraftDesign,
    AuthorTests,
    EditCode,
    EditSealedTest,
    EditOntology,
    RunShell,
    ApproveGate,
    QueryContext,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RefusalCode {
    RoleNotPermitted,
    PathProtected,
    CommandNotAllowlisted,
}

impl RefusalCode {
    /// Stable machine-readable reason code (Peer Review B acceptance: "a deny returns
    /// a stable reason code"). Surfaced verbatim in HTTP error bodies.
    pub fn code(&self) -> &'static str {
        match self {
            RefusalCode::RoleNotPermitted => "role_not_permitted",
            RefusalCode::PathProtected => "path_protected",
            RefusalCode::CommandNotAllowlisted => "command_not_allowlisted",
        }
    }
}

/// Parse a role from an untrusted string (e.g. the `X-Role` transport header).
/// Identity claims arrive as text; this is the single admission gate into typed
/// `Role` values, so callers cannot accidentally invent a variant.
pub fn parse_role(raw: &str) -> Option<Role> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "sponsor" => Some(Role::Sponsor),
        "pmo" => Some(Role::Pmo),
        "designer" => Some(Role::Designer),
        "coder" => Some(Role::Coder),
        "qa" | "qa_lead" | "qa-lead" => Some(Role::Qa),
        "ops" => Some(Role::Ops),
        "approver" => Some(Role::Approver),
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// Authorizer (PolicyEng / `Authorizer.can()`)
// ---------------------------------------------------------------------------

#[derive(Clone, Debug)]
pub struct Authorizer {
    grants: HashMap<Role, Vec<Action>>,
}

impl Authorizer {
    pub fn new(grants: HashMap<Role, Vec<Action>>) -> Self {
        Self { grants }
    }

    pub fn can(&self, role: Role, action: Action) -> bool {
        self.grants
            .get(&role)
            .map(|a| a.contains(&action))
            .unwrap_or(false)
    }

    /// Returns a refusal reason instead of a bool (for ActionValidator surfaces).
    pub fn check(&self, role: Role, action: Action) -> Result<(), RefusalCode> {
        if self.can(role, action) {
            Ok(())
        } else {
            Err(RefusalCode::RoleNotPermitted)
        }
    }

    /// Default POC policy; later this is loaded from `config/policy.yaml`.
    pub fn default_policy() -> Self {
        use Action::*;
        use Role::*;
        let mut g = HashMap::new();
        g.insert(Sponsor, vec![DraftCharter, ApproveGate]);
        g.insert(Pmo, vec![DraftCharter, ApproveGate]);
        g.insert(Designer, vec![DraftDesign, AuthorTests, QueryContext]);
        g.insert(Coder, vec![EditCode, RunShell, QueryContext]);
        g.insert(Qa, vec![ApproveGate, QueryContext]);
        g.insert(Ops, vec![RunShell, ApproveGate]);
        g.insert(Approver, vec![ApproveGate]);
        Self::new(g)
    }
}

// ---------------------------------------------------------------------------
// Loop-breakers (T0b counters + routing)
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug)]
pub struct BreakerLimits {
    /// failures 1..=retry → Retry (continue / back to agent)
    pub retry: u32,
    /// failures retry+1..=supervisor → Supervisor
    pub supervisor: u32,
    // anything above `supervisor` → Hold
}

#[derive(Clone, Debug)]
pub struct BreakerConfig {
    pub coding: BreakerLimits,
    pub qa: BreakerLimits,
    pub defect: BreakerLimits,
    pub tuning: BreakerLimits,
    pub cr: BreakerLimits,
}

impl BreakerConfig {
    pub fn default_config() -> Self {
        // Chart defaults: "1-2: agent | 3: supervisor | 4+: hold"
        let lim = BreakerLimits {
            retry: 2,
            supervisor: 3,
        };
        Self {
            coding: lim,
            qa: lim,
            defect: lim,
            tuning: lim,
            cr: lim,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BreakerRouting {
    Retry,
    Supervisor,
    Hold,
}

/// Given the number of failures so far, decide the next routing.
pub fn breaker_routing(failures: u32, limits: &BreakerLimits) -> BreakerRouting {
    if failures <= limits.retry {
        BreakerRouting::Retry
    } else if failures <= limits.supervisor {
        BreakerRouting::Supervisor
    } else {
        BreakerRouting::Hold
    }
}

// ---------------------------------------------------------------------------
// Defect classifier (code | ontology | design | contract | harness/flake)
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DefectClass {
    Code,
    Ontology,
    Design,
    Contract,
    HarnessFlake,
}

pub fn classify_defect(kind: &str) -> DefectClass {
    match kind.to_ascii_lowercase().as_str() {
        "code" => DefectClass::Code,
        "ontology" | "ont" => DefectClass::Ontology,
        "design" => DefectClass::Design,
        "contract" => DefectClass::Contract,
        _ => DefectClass::HarnessFlake,
    }
}

/// Target node per the chart's DefectBreaker routing table.
pub fn defect_route(class: DefectClass) -> &'static str {
    match class {
        DefectClass::Code => "PH04",
        DefectClass::Ontology => "OntologyEvo",
        DefectClass::Design => "PH03",
        DefectClass::Contract => "Gate2",
        DefectClass::HarnessFlake => "QaLead",
    }
}

// ---------------------------------------------------------------------------
// Typed-action guards (MutationPolicy vs CmdPolicy — kept distinct per chart)
// ---------------------------------------------------------------------------

/// MutationPolicy: Coder may not edit sealed tests or ontology files.
pub fn mutation_allowed(path: &str) -> Result<(), RefusalCode> {
    let p = path.to_ascii_lowercase();
    let sealed = p.contains("sealed");
    let ontology = p.contains("ontology") && p.ends_with(".yaml");
    if sealed || ontology {
        Err(RefusalCode::PathProtected)
    } else {
        Ok(())
    }
}

/// CmdPolicy / Shell policy-as-code: allowlist of shell base commands.
pub fn shell_allowed(command: &str) -> Result<(), RefusalCode> {
    const ALLOWED: &[&str] = &["cargo", "git", "ls", "cat", "test", "rustc"];
    let base = command.split_whitespace().next().unwrap_or("");
    if ALLOWED.contains(&base) {
        Ok(())
    } else {
        Err(RefusalCode::CommandNotAllowlisted)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn authorizer_enforces_role() {
        let auth = Authorizer::default_policy();
        assert!(auth.can(Role::Coder, Action::EditCode));
        assert!(!auth.can(Role::Coder, Action::EditSealedTest));
        assert!(auth.can(Role::Approver, Action::ApproveGate));
        assert!(!auth.can(Role::Coder, Action::ApproveGate));
        assert!(!auth.can(Role::Designer, Action::EditOntology));
    }

    #[test]
    fn authorizer_check_returns_refusal_code() {
        let auth = Authorizer::default_policy();
        assert_eq!(
            auth.check(Role::Coder, Action::ApproveGate),
            Err(RefusalCode::RoleNotPermitted)
        );
        assert_eq!(auth.check(Role::Approver, Action::ApproveGate), Ok(()));
    }

    #[test]
    fn breaker_routing_thresholds() {
        let cfg = BreakerConfig::default_config();
        assert_eq!(breaker_routing(0, &cfg.coding), BreakerRouting::Retry);
        assert_eq!(breaker_routing(1, &cfg.coding), BreakerRouting::Retry);
        assert_eq!(breaker_routing(2, &cfg.coding), BreakerRouting::Retry);
        assert_eq!(breaker_routing(3, &cfg.coding), BreakerRouting::Supervisor);
        assert_eq!(breaker_routing(4, &cfg.coding), BreakerRouting::Hold);
        assert_eq!(breaker_routing(9, &cfg.qa), BreakerRouting::Hold);
    }

    #[test]
    fn defect_classifier_routes() {
        assert_eq!(classify_defect("code"), DefectClass::Code);
        assert_eq!(classify_defect("Ontology"), DefectClass::Ontology);
        assert_eq!(classify_defect("design"), DefectClass::Design);
        assert_eq!(classify_defect("contract"), DefectClass::Contract);
        assert_eq!(classify_defect("mysterious"), DefectClass::HarnessFlake);
        assert_eq!(defect_route(DefectClass::Code), "PH04");
        assert_eq!(defect_route(DefectClass::Ontology), "OntologyEvo");
        assert_eq!(defect_route(DefectClass::Design), "PH03");
        assert_eq!(defect_route(DefectClass::Contract), "Gate2");
        assert_eq!(defect_route(DefectClass::HarnessFlake), "QaLead");
    }

    #[test]
    fn mutation_policy_blocks_sealed_and_ontology() {
        assert_eq!(
            mutation_allowed("src/tests/sealed_login.rs"),
            Err(RefusalCode::PathProtected)
        );
        assert_eq!(
            mutation_allowed("config/ontology/v1.yaml"),
            Err(RefusalCode::PathProtected)
        );
        assert_eq!(mutation_allowed("src/lib.rs"), Ok(()));
    }

    #[test]
    fn shell_policy_allowlist() {
        assert_eq!(shell_allowed("cargo test"), Ok(()));
        assert_eq!(shell_allowed("git status"), Ok(()));
        assert_eq!(
            shell_allowed("rm -rf /"),
            Err(RefusalCode::CommandNotAllowlisted)
        );
    }

    #[test]
    fn refusal_codes_are_stable_and_role_parsing_is_closed() {
        assert_eq!(RefusalCode::RoleNotPermitted.code(), "role_not_permitted");
        assert_eq!(parse_role("Sponsor"), Some(Role::Sponsor));
        assert_eq!(parse_role("  qa_lead "), Some(Role::Qa));
        assert_eq!(parse_role("root"), None);
        assert_eq!(parse_role(""), None);
    }

    #[test]
    fn authorizer_can_be_customised() {
        let mut g = HashMap::new();
        g.insert(Role::Coder, vec![Action::EditCode]);
        let a = Authorizer::new(g);
        assert!(a.can(Role::Coder, Action::EditCode));
        assert!(!a.can(Role::Coder, Action::ApproveGate));
        assert_eq!(
            a.check(Role::Coder, Action::ApproveGate),
            Err(RefusalCode::RoleNotPermitted)
        );
    }
}
