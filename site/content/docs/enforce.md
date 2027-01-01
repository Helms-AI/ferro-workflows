# For a whole organization

The guard runs because a repository calls it. To make sure that every repository does, add a rule in GitHub.

1. Give each repository a property that says what kind it is.
2. Add a ruleset for `main` and `develop` in every repository with that property.
3. Let the ruleset ask for two checks: `ferro / workflow-policy-guard` and `ferro / verify`.

[The full commands](https://github.com/Helms-AI/ferro-workflows/blob/main/docs/org-enforcement.md) are in the repository. They change settings for the whole organization, so an owner has to read and run them.

GitHub’s own “required workflows” do this too, and need GitHub Enterprise Cloud.
