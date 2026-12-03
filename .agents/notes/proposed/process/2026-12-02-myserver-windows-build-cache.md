# Agent Note: Incremental MyServer-Windows test installer builds

Status: proposed

English | [中文](2026-12-02-myserver-windows-build-cache.zh.md)

## Problem

A small application change can trigger fresh workspace compilation, type checks, Electron bundling, native compilation, and installer packaging on MyServer-Windows. A faster pack step can also increase the time needed to transfer the installer.

## Proposal

Reuse independently verified build outputs in the locked remote checkout. Key each reusable stage by its source, configuration, toolchain, and build environment inputs. Keep a fresh-build option and measure installer settings through local download and SHA-256 verification.

## Alternatives considered

- Compare exact-revision installer reuse with caches that also help after a small source change.
- Compare installer compression levels on identical inputs and include download time in the comparison.

## Acceptance criteria

- AC1 — Timed runs cover local dispatch, remote build, installer delivery, and local verification. (verification: MyServer-Windows benchmark)
- AC2 — A renderer-only edit reuses unaffected build outputs, and source or output changes invalidate their affected caches. (verification: MyServer-Windows incremental runs)
- AC3 — The installer retains x64 and packaged SQLite verification, and a fresh GPT-6.2 Astra reviewer approves the final implementation and evidence. (verification: packaged artifact and independent review)

## Risks

An incomplete key can preserve stale output. Validate output integrity and exercise edits and corrupted output. Installer compression trades packaging time against transfer time.
