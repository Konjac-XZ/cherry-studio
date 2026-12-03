---
name: cherry-remote-build
description: Check changes locally and synchronize a committed Cherry Studio revision via Git to MyServer-Windows for compilation and Windows packaging. Use when choosing validation commands, preparing a build, synchronizing source to the build machine, or diagnosing a remote build failure in this fork.
---

# Cherry Remote Build

The development checkout is `D:\GitHub\cherry-studio`. All application/package
builds, native rebuilds, Electron development compilation, and installer packaging
run on the SSH alias **MyServer-Windows**. Local work covers editing and checks.
This policy also applies when another repository skill suggests a local build or
launch. Test-runner source transforms are allowed as part of local checks.

## Check locally

Read `package.json` and the relevant configuration before choosing commands;
script bodies and hooks can change. Inspect the working tree first and preserve
unrelated edits. Choose checks that cover the changed behavior:

- Run `pnpm test:lint` for static lint and `pnpm exec oxfmt --check` with explicit
  changed paths for formatting. Apply fixes only to intended files and review
  the resulting diff.
- Use `pnpm exec vitest run --project main` or `--project renderer` with explicit
  affected test paths (and the appropriate project for other layers). Direct
  Vitest invocation avoids the `pretest` / `pretest:main` native-rebuild hooks.
- For non-emitting type checks, use the applicable `pnpm run typecheck:node`,
  `pnpm run typecheck:web`, `pnpm run typecheck:e2e`, or
  `pnpm --filter @cherrystudio/ai-core typecheck`. Verify they remain non-building.
- Run `pnpm i18n:check` for translation changes. Documentation-only changes use
  `pnpm docs:check`; skill changes additionally use `pnpm skills:check` and, when
  registrations change, `pnpm skills:sync` before checking.
- If dependencies need installing locally, use
  `pnpm install --frozen-lockfile --ignore-scripts` to avoid build hooks.

Do not run `pnpm lint`, aggregate `pnpm typecheck`, `pnpm build:check`, ordinary
`pnpm install`, `pnpm test`, `pnpm test:main`, `pnpm rebuild:*`, or
`pnpm dev` / `debug` / `start` locally: their current scripts invoke package or
native builds. All `build*` and `packages:build` commands belong on the server.
If a local check needs missing generated declarations or a native rebuild,
record that limitation and run that check remotely; do not generate the missing
artifacts locally or claim the check passed.

## Commit and synchronize through Git

1. Review `git diff`, `git diff --cached`, and `git diff --check` after local
   checks. Commit the intended changes using `git commit -S --signoff` with a
   specific Conventional Commit scope. Include unrelated work only when the
   user explicitly requests it. Verify the signature with the configured
   allowed-signers file and record the full source commit SHA.
2. Test `ssh -o BatchMode=yes -o ConnectTimeout=10 MyServer-Windows whoami`.
   Discover the remote identity, disk space, and checkout state. Reuse a suitable
   clean, idle checkout or create a dedicated checkout. Never reset, clean, or
   switch a dirty or actively building remote checkout.
3. Transfer Git objects, not an exported source tree or local `node_modules`.
   Prefer a Git bundle over batch-mode SCP when no suitable Git server is
   configured. A full `git bundle create <bundle-path> HEAD` bootstraps a new
   checkout. For subsequent transfers, exclude the verified remote commit with
   `git bundle create <bundle-path> HEAD ^<remote-commit>` when it is a known
   ancestor. Verify the bundle locally; fall back to a full bundle if its
   prerequisites cannot be satisfied. Skip transfer when both SHAs already match.
4. Compare the bundle's byte count and SHA-256 locally and remotely. On a new
   destination, clone the verified bundle. For an existing clean checkout, fetch
   its `HEAD` from the bundle and switch to the intended commit in detached mode.
   Verify `git rev-parse HEAD` equals the full source SHA and inspect
   `git status --porcelain` before building. GitHub pushes are unnecessary for
   this transfer and require their own task scope.

The previously verified server workspace is
`C:\Users\admin\source\repos\cherry-studio-build-20261016\repo`, with Corepack
pnpm shims in its sibling `tools` directory. These are discovery hints, not a
guarantee of current state. The prior host name was `DESKTOP-IMO09SE`; rediscover
it through the SSH alias. Use a fresh directory if the prior workspace is busy.
Keep transfer files and logs outside the source checkout.

## Build on MyServer-Windows

Use the [remote x64 dispatcher](../../../scripts/build-win-x64-remote.ps1) from the
development checkout for routine test installers. Pass `-OutputDirectory` with an
existing local folder to download the installer. Its delivery report measures
dispatch, Git synchronization, remote build, transfer, and local SHA-256
verification. The worker reuses verified components and matching test installers
in its locked checkout. Pass `-Rebuild` to rerun build stages while keeping the
normal package-manager caches.

Check the committed `package.json` engine and `packageManager` values remotely.
Use the pinned pnpm version; do not upgrade dependencies to make a build pass.
If pnpm is absent from PATH, use Corepack to create shims in a task-owned tools
directory (`corepack enable --install-directory <tools-path>`) and prepend that
directory to the remote process PATH so nested `pnpm` commands resolve.

Run `pnpm install --frozen-lockfile` remotely, allowing the repository's install
hooks. Keep the configured architectures intact. Reuse dependency caches for
later builds. If a network failure is transient, retry once using the cache and
a longer fetch timeout where appropriate; otherwise retain the logs and report
the failed stage.

For routine x64 package verification, use `pnpm run build:win:x64:test`. It
compiles the application, rebuilds Electron native dependencies, creates an NSIS
installer, and verifies workspace and packaged `better-sqlite3` ABI compatibility.
It produces an **unsigned test build** and excludes `resources/binaries` and
Claude Agent SDK payloads. Use the current complete-build script when a complete
distribution is requested; never describe test-mode output as a complete release.
Documentation-only changes stop after local checks and Git synchronization.

Run long jobs directly over a maintained SSH session or a verified remote job
mechanism. A process started by `Start-Process` can die when the Windows SSH
session closes; a returned PID alone does not prove a durable job.

### Preserve the native exit status

Windows PowerShell can turn ordinary native stderr into `NativeCommandError`
under `$ErrorActionPreference = 'Stop'`. Perform native stdout/stderr redirection
inside `cmd.exe`, then immediately save `$LASTEXITCODE`. For example, this script
is **for execution on MyServer-Windows only**; supply paths and identity verified
through SSH, and ensure the tools directory is on the remote PATH first:

```powershell
param(
  [Parameter(Mandatory)][string]$Repository,
  [Parameter(Mandatory)][string]$LogDirectory,
  [Parameter(Mandatory)][string]$ExpectedCommit,
  [Parameter(Mandatory)][string]$ExpectedComputerName
)
$ErrorActionPreference = 'Stop'
if ($env:COMPUTERNAME -ne $ExpectedComputerName) { throw 'Wrong build host' }
Set-Location -LiteralPath $Repository
if ((git rev-parse HEAD) -ne $ExpectedCommit) { throw 'Wrong revision' }
if (@(git status --porcelain).Count) { throw 'Checkout has uncommitted changes' }
New-Item -ItemType Directory -Force -Path $LogDirectory | Out-Null
$env:CI = '1'
& cmd.exe /d /c "pnpm install --frozen-lockfile > `"$LogDirectory\install.log`" 2>&1"
$installExit = $LASTEXITCODE
if ($installExit -ne 0) { exit $installExit }
& cmd.exe /d /c "pnpm run build:win:x64:test > `"$LogDirectory\build.log`" 2>&1"
$buildExit = $LASTEXITCODE
@{ commit = $ExpectedCommit; exitCode = $buildExit } |
  ConvertTo-Json | Set-Content -LiteralPath "$LogDirectory\result.json"
exit $buildExit
```

Poll the real job state and log while it runs. An existing installer is not proof
of success. If source changes are needed, fix and check them locally, commit,
then synchronize the new revision through Git before retrying. Do not accumulate
uncommitted source fixes on the server.

## Verify and report

Report the exact source SHA, local checks and their limitations, remote checkout,
build command, and real exit status. For successful x64 test builds, confirm both
ABI verification messages and the packaged application's PE machine `0x8664`.
Record installer name, bytes, SHA-256, and Authenticode status. Preserve build
logs and inspect remote Git status after the build.

Distinguish compilation/packaging from installation or interactive GUI testing;
report the latter only when actually performed. Leave useful remote dependency
caches and artifacts available for the next build. Do not copy generated outputs
back into the development checkout; download requested deliverables separately.
