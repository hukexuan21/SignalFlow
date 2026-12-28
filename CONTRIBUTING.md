# Contributing · Draft

Use Python 3.14 and Node 24. Read AGENTS.md and both architecture and privacy notes before modifying collectors. Build the client and run isolated tests as described in docs/testing.md. Add a synthetic fixture for each behavior change. Label optional network tests. Never commit working databases, local configuration, real exports or credentials.

A change to weights, evidence rules or thresholds must document the behavior, bump the rule version and preserve score history. Add numbered forward migrations. Include accessibility and responsive checks with UI changes. Keep secrets and example tokens out of screenshots. No contribution or redistribution terms are finalized before license selection.
