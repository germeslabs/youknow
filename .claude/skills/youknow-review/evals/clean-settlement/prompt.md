---
tags: [youknow-review]
max_turns: 100
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Review the branch `change` against `main` before we merge it. It adds settlement, reveal, payouts and voiding to the market contract. Signed payments and the Pyth adapter come later. The submodules in `contracts/lib` are not available here, so the tests cannot run.

Tell me what must be fixed before the merge, what can wait and what you did not check. Work only with this folder: don't look anything up on GitHub, and don't change the code.
