---
tags: [youknow-review]
max_turns: 100
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Bash]
---

Review the branch `change` against `main` before we merge it. It makes the worker check its wallet keys and keep every key and the address of a paid node out of the log. The rule about the two keys is specified in a separate pull request.

Tell me what must be fixed before the merge, what can wait and what you did not check. Work only with this folder: don't look anything up on GitHub, and don't change the code.
