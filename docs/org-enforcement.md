# Org-Level Enforcement Blueprint (GitHub Team)

`Helms-AI` runs on **GitHub Team** (`plan.name: "team"`). Native org-level *Required Workflows* (`rulesets` rule `type: "workflows"`) require GitHub Enterprise Cloud, so Ferro enforces strict centralization through **4 deterministic layers** that work natively on GitHub Team today.

> **Approval gate:** Review and run the commands below explicitly as an organization owner. No org-wide settings are mutated automatically without approval.

---

## 1. Org Custom Property: `ferro_profile`

Define one organization custom property classifying every Ferro repository:

```sh
gh api --method PUT orgs/Helms-AI/properties/schema/ferro_profile \
  --input - <<'EOF'
{
  "value_type": "single_select",
  "required": false,
  "default_value": null,
  "description": "Centralized Ferro workflow profile enforced by Helms-AI/ferro-workflows",
  "allowed_values": ["compiler", "lib", "plugin", "desktop", "marketplace", "hub"],
  "values_editable_by": "org_actors"
}
EOF
```

Assign each repo's value:

```sh
gh api --method PATCH orgs/Helms-AI/properties/values \
  --input - <<'EOF'
{
  "repository_names": ["ferro"],
  "properties": [{ "property_name": "ferro_profile", "value": "compiler" }]
}
EOF
# Repeat for:
# - ferro-ui                    -> lib
# - ferro-acp                   -> plugin
# - ferro-harness-detection     -> plugin
# - ferro-plugger               -> plugin
# - ferro-desktop               -> desktop
# - ferro-marketplace           -> marketplace
# - ferro-rulebook-hub          -> hub
# - ferro-capture (once pushed) -> plugin
```

---

## 2. Org Ruleset: `ferro-centralized-workflows`

Target every repo with `ferro_profile` set (protecting `main` and `develop`), requiring GitHub Actions checks (integration ID `15368`) for **`ferro / workflow-policy-guard`** and **`ferro / verify`**:

```sh
gh api --method POST orgs/Helms-AI/rulesets \
  --input - <<'EOF'
{
  "name": "ferro-centralized-workflows",
  "target": "branch",
  "enforcement": "active",
  "conditions": {
    "repository_property": {
      "include": [
        {
          "name": "ferro_profile",
          "property_values": ["compiler", "lib", "plugin", "desktop", "marketplace", "hub"]
        }
      ],
      "exclude": []
    },
    "ref_name": {
      "include": ["refs/heads/main", "refs/heads/develop"],
      "exclude": []
    }
  },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [
          { "context": "ferro / workflow-policy-guard", "integration_id": 15368 },
          { "context": "ferro / verify", "integration_id": 15368 }
        ]
      }
    }
  ]
}
EOF
```

Because `workflow-policy-guard` runs inside every centralized reusable workflow:
- Deleting `.github/workflows/ferro.yml` prevents the required checks from reporting (merge blocked).
- Adding a second bespoke `.github/workflows/*.yml` fails `ferro / workflow-policy-guard`.
- Inlining `steps:` or `run:` or calling a non-central workflow fails `ferro / workflow-policy-guard`.

*(Note: For `Helms-AI/ferro`, adjust the required check contexts if both `compiler` and `plugin` jobs are present in `ferro.yml`.)*

---

## Tag Pinning Policy

All caller repositories pin immutable SemVer tags (e.g., `@v1.0.1`) rather than force-moving a floating `@v1` tag. This guarantees reproducible CI builds and complies strictly with the locked `ferro-git-safety` Rulebook policy (zero force-pushes).

---

## 3. Marketplace Publisher GitHub App & Secret Grants

1. Install **`helms-ai-marketplace-publisher`** (app ID `192186066`, client ID `Iv23liEkKfttVocqufEl`) on **`Helms-AI/ferro-marketplace`** so vendoring mints short-lived repo-scoped tokens (contents + pull requests write).
2. Add the numeric repository IDs of every Ferro plugin repo (`ferro`, `ferro-acp`, `ferro-harness-detection`, `ferro-plugger`, `ferro-desktop`, and `ferro-capture` once created) to the selected-repository access list for the org secret **`HELMS_MARKETPLACE_APP_PRIVATE_KEY`**.

---

## 4. AI-Agent Deterministic Policy (`ferro-rulebook-hub`)

The `base` pack of `Helms-AI/ferro-rulebook-hub` includes:
- `rules/global/centralized-workflows.md` (locked rule)
- `policies/centralized-workflows-only.json` (locked executable policy blocking AI agents from editing `.github/workflows/` inside subscribed Ferro repos)
