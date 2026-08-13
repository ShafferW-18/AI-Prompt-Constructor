# Implementation Plan: Native Agent Skills

Build a neutral canonical skill, host wrappers, and a safe file installer in the existing CLI. Package integration templates in npm only.

## Constitution Check

All seven principles PASS: adapters delegate to the portable protocol, no credentials or telemetry are added, no nested model call occurs, installer decisions are pure/tested, and packaging is gated.
