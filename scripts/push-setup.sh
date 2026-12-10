#!/usr/bin/env bash
#
# Push's keys and secrets, per environment (#1086, release 0.34 "Push"). A guided script for the operator: it walks you
# through staging, then production. It prints no private value: keys and secrets go from a 0700 temp directory to your
# clipboard, to `wrangler secret put` through stdin, and nowhere else. Nothing is written to the repo.
#
#   scripts/push-setup.sh                 both environments: keys, Vercel, Worker secrets, checks
#   scripts/push-setup.sh staging         one environment only (or: production)
#   scripts/push-setup.sh --checks        only the checks, for when 0.34 is on the environment (or: --checks staging)
#
# Where each variable lives (the repo-side lines are added by #672 and #1088, not by this script):
#
#   VAPID_PUBLIC_KEY      Vercel: Production, and Preview limited to the branch `staging` (read at build time).
#                         Repo: .env.example, README (env table), nuxt.config.ts runtimeConfig.public.vapidPublicKey.
#   VAPID_PRIVATE_KEY     Vercel only (same two scopes), sensitive. Repo: .env.example, README (env table).
#   PUSH_REMINDER_SECRET  Vercel (same two scopes) and a Worker secret per Worker, the same value on both sides.
#                         Repo: .env.example, README (env table and Realtime section), realtime/.dev.vars.example,
#                         realtime/src/env.d.ts, realtime/vitest.config.ts (miniflare bindings), the secrets list in the
#                         header comment of realtime/wrangler.jsonc.
#   VERCEL_PROTECTION_BYPASS  Worker secret of the staging Worker only (staging sits behind Vercel Authentication).
#                         Repo: realtime/src/env.d.ts (optional), the secrets list in realtime/wrangler.jsonc, README.
#   APP_URL               Not a secret and not set here: a committed `vars` entry per environment in
#                         realtime/wrangler.jsonc (#1088), plus realtime/src/env.d.ts, realtime/vitest.config.ts and README.
#   Not involved: GitHub Actions (ci.yml runs without secrets; realtime-deploy.yml has only the Cloudflare token).
#
# Push stays off until the variables are set, so the order of the stages does not matter for a build (decision 1 of 0.34).
#
# shellcheck disable=SC1087,SC2329
# (The wizard library trips both in code that stays as the template has it; cleanup is called by the EXIT trap.)
#
# Everything above the "STAGES" marker is the wizard library (template of the /wizard skill): do not hand-edit it.

set -euo pipefail

# ──────────────────────────────────────────────────────────────────────────
# Wizard library: delightful, consistent UX, identical across every wizard.
# ──────────────────────────────────────────────────────────────────────────

if [[ -t 1 ]] && command -v tput >/dev/null 2>&1 && [[ "$(tput colors 2>/dev/null || echo 0)" -ge 8 ]]; then
  BOLD=$(tput bold); DIM=$(tput dim); RESET=$(tput sgr0)
  BLUE=$(tput setaf 4); GREEN=$(tput setaf 2); YELLOW=$(tput setaf 3)
else
  BOLD=""; DIM=""; RESET=""; BLUE=""; GREEN=""; YELLOW=""
fi

# Author sets this at the top of the stages section.
TOTAL_STAGES=0

_STAGE_INDEX=0
ENV_FILE="${ENV_FILE:-.env}"
WRITTEN_ENV=()    # KEYs written to ENV_FILE this run
WRITTEN_SECRET=() # secret NAMEs set this run
SKIPPED=()        # things we couldn't do (e.g. gh missing)

# _clear wipes the terminal so only the current step is on screen. No-op when
# output isn't a terminal, so piped logs stay readable.
_clear() {
  [[ -t 1 ]] || return 0
  if command -v tput >/dev/null 2>&1 && tput clear 2>/dev/null; then return 0; fi
  printf '\033[2J\033[3J\033[H'
}

# banner "Title" shows the opening frame: what this wizard does.
banner() {
  _clear
  printf '\n%s%s  %s%s\n' "$BOLD" "$BLUE" "$1" "$RESET"
  printf '%s  %s stages%s\n\n' "$DIM" "$TOTAL_STAGES" "$RESET"
  printf '%s  You drive the browser; this wizard tells you exactly what to do and\n' "$DIM"
  printf '  captures the values you copy back. Stop any time with Ctrl-C and re-run\n'
  printf '  later, since it remembers values already saved.%s\n' "$RESET"
  pause "Ready to start?"
}

# stage "Name" clears the screen, then announces a stage and shows progress.
# Clearing keeps only the current step on screen.
stage() {
  _clear
  _STAGE_INDEX=$((_STAGE_INDEX + 1))
  printf '\n%s%s▸ Stage %s/%s · %s%s\n' \
    "$BOLD" "$BLUE" "$_STAGE_INDEX" "$TOTAL_STAGES" "$1" "$RESET"
}

# say "..." prints a plain instruction line.
say()  { printf '  %s\n' "$1"; }
# step "..." is a numbered-feeling action the human takes in the browser.
step() { printf '  %s•%s %s\n' "$BLUE" "$RESET" "$1"; }
note() { printf '  %s%s%s\n' "$DIM" "$1" "$RESET"; }
warn() { printf '  %s⚠ %s%s\n' "$YELLOW" "$1" "$RESET"; }

# open_url URL opens it in the human's browser, cross-platform incl. WSL.
open_url() {
  local url="$1"
  printf '  %s↗ opening%s %s\n' "$GREEN" "$RESET" "$url"
  { if   command -v wslview     >/dev/null 2>&1; then wslview "$url"
    elif command -v explorer.exe >/dev/null 2>&1; then explorer.exe "$url"
    elif command -v xdg-open    >/dev/null 2>&1; then xdg-open "$url"
    elif command -v open        >/dev/null 2>&1; then open "$url"
    else false; fi
  } >/dev/null 2>&1 || warn "couldn't open a browser, so visit it manually: $url"
}

# pause "msg" waits for the human to confirm they've done the manual part.
pause() {
  printf '  %s%s%s ' "$DIM" "${1:-Press Enter to continue}" "$RESET"
  read -r _ || true
}

# confirm "question" is a y/N gate; returns success on yes.
confirm() {
  local reply=""
  printf '  %s? %s [y/N] ' "$YELLOW" "$1"
  read -r reply || true
  [[ "$reply" =~ ^[Yy] ]]
}

# _existing KEY: current value of KEY in ENV_FILE, if any, with write_env's single
# quotes or a plain dotenv double-quoted value undone.
_existing() {
  [[ -f "$ENV_FILE" ]] || return 1
  local line value sq="'\\''"; line=$(grep -E "^${1}=" "$ENV_FILE" | tail -n1) || return 1
  value="${line#*=}"
  if [[ "$value" == \'*\' ]]; then value="${value:1:${#value}-2}"; value="${value//"$sq"/\'}"
  elif [[ "$value" == \"*\" ]]; then
    value="${value:1:${#value}-2}"
    [[ "$value" == *[\\\$\"]* ]] && return 1   # escapes, $ or ": can't decode safely; ask again
  fi
  printf '%s' "$value"
}

# ask KEY "Prompt" reads a value into $KEY. Offers the existing .env value as
# a default on re-runs (Enter keeps it). Visible input (non-secret), edited
# with Readline. Fails at EOF with no input.
ask() {
  local key="$1" prompt="$2" current input s=$'\001' e=$'\002' p rc=0
  current=$(_existing "$key" || true)
  # Readline needs the colour codes wrapped in \001..\002 to place the cursor.
  p="  $s$BOLD$e$prompt$s$RESET$e "
  [[ -n "$current" ]] && p+="$s$DIM$e[Enter keeps current]$s$RESET$e "
  read -e -r -p "$p" input || rc=1
  if (( rc )) && [[ -z "$input" ]]; then return 1; fi
  [[ -z "$input" && -n "$current" ]] && input="$current"
  printf -v "$key" '%s' "$input"
}

# ask_secret KEY "Prompt" is like ask, but input is hidden.
ask_secret() {
  local key="$1" prompt="$2" current input rc=0
  current=$(_existing "$key" || true)
  if [[ -n "$current" ]]; then
    printf '  %s%s%s %s[Enter keeps current]%s ' "$BOLD" "$prompt" "$RESET" "$DIM" "$RESET"
  else
    printf '  %s%s%s ' "$BOLD" "$prompt" "$RESET"
  fi
  read -rs input || rc=1
  printf '\n'
  if (( rc )) && [[ -z "$input" ]]; then return 1; fi
  [[ -z "$input" && -n "$current" ]] && input="$current"
  printf -v "$key" '%s' "$input"
}

# write_env KEY VALUE upserts KEY='VALUE' into ENV_FILE (replaces any existing
# line) and sets $KEY. Idempotent. Creates ENV_FILE at mode 0600; writes through
# a symlink and keeps an existing file's mode.
write_env() {
  local key="$1" value="$2" tmp sq="'\\''"
  [[ -e "$ENV_FILE" ]] || (umask 077 && : > "$ENV_FILE")
  tmp=$(mktemp)
  grep -vE "^${key}=" "$ENV_FILE" > "$tmp" || true
  printf "%s='%s'\n" "$key" "${value//\'/$sq}" >> "$tmp"
  cat "$tmp" > "$ENV_FILE"
  rm -f "$tmp"
  printf -v "$key" '%s' "$value"
  WRITTEN_ENV+=("$key")
  printf '  %s✓ wrote%s %s → %s\n' "$GREEN" "$RESET" "$key" "$ENV_FILE"
}

# set_secret NAME VALUE sets a GitHub Actions repo secret via gh. Falls back
# to a warning (and records it) if gh is unavailable or unauthenticated.
set_secret() {
  local name="$1" value="$2"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if printf '%s' "$value" | gh secret set "$name" >/dev/null 2>&1; then
      WRITTEN_SECRET+=("$name")
      printf '  %s✓ set%s GitHub secret %s\n' "$GREEN" "$RESET" "$name"
      return
    fi
  fi
  SKIPPED+=("GitHub secret $name (set it manually: gh secret set $name)")
  warn "skipped GitHub secret $name: gh not ready; set it later"
}

# set_var NAME VALUE sets a GitHub Actions repo variable (non-secret).
set_var() {
  local name="$1" value="$2"
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    if gh variable set "$name" --body "$value" >/dev/null 2>&1; then
      printf '  %s✓ set%s GitHub variable %s\n' "$GREEN" "$RESET" "$name"
      return
    fi
  fi
  SKIPPED+=("GitHub variable $name")
  warn "skipped GitHub variable $name, gh not ready; set it later"
}

# finish clears, then shows a closing summary of everything configured.
finish() {
  _clear
  printf '\n%s%s  ✓ Setup complete%s\n' "$BOLD" "$GREEN" "$RESET"
  (( ${#WRITTEN_ENV[@]} ))    && note "wrote ${#WRITTEN_ENV[@]} value(s) to $ENV_FILE: ${WRITTEN_ENV[*]}"
  (( ${#WRITTEN_SECRET[@]} )) && note "set ${#WRITTEN_SECRET[@]} GitHub secret(s): ${WRITTEN_SECRET[*]}"
  if (( ${#SKIPPED[@]} )); then
    printf '\n'; warn "still to do by hand:"
    for s in "${SKIPPED[@]}"; do note "  - $s"; done
  fi
  printf '\n'
}


# ──────────────────────────────────────────────────────────────────────────
# STAGES: Push's keys and secrets (#1086). Helpers first, then run_wizard.
# ──────────────────────────────────────────────────────────────────────────

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ISSUE_URL="https://github.com/christried/compies/issues/1086"
VERCEL_URL="https://vercel.com/dashboard"

WORK_DIR=""          # 0700 temp directory for the key files; wiped on exit
WRANGLER_MODE=""     # local | npx, set by ensure_wrangler
WR_ARGV=()           # the command that runs wrangler, set by ensure_wrangler
CLIP_USED=0          # set once a value was copied, so the clipboard is cleared at the end
BYPASS_VALUE=""      # staging's Protection Bypass secret, kept in memory for the checks only
REPORT=()            # one line per environment and step, for the comment on #1086 (no values)
PAGE_BODY=""         # the HTML of /datenschutz, set by runs_push_release (only when it answered 200)

# The origins are the ones in realtime/wrangler.jsonc (ALLOWED_ORIGINS), public in the repo.
app_url() { case "$1" in staging) echo "https://staging.compies.christried.me" ;; *) echo "https://compies.christried.me" ;; esac; }
worker_name() { case "$1" in staging) echo "compies-rt-staging" ;; *) echo "compies-rt" ;; esac; }

wipe() {
  local f="$1"
  [[ -f "$f" ]] || return 0
  if command -v shred >/dev/null 2>&1; then shred -u "$f" 2>/dev/null || rm -f "$f"; else rm -f "$f"; fi
}

clip_set() {
  if   command -v pbcopy   >/dev/null 2>&1; then pbcopy
  elif command -v clip.exe >/dev/null 2>&1; then clip.exe
  elif command -v wl-copy  >/dev/null 2>&1; then wl-copy
  elif command -v xclip    >/dev/null 2>&1; then xclip -selection clipboard
  elif command -v xsel     >/dev/null 2>&1; then xsel --clipboard --input
  else return 1; fi
}
clip_available() {
  command -v pbcopy >/dev/null 2>&1 || command -v clip.exe >/dev/null 2>&1 || command -v wl-copy >/dev/null 2>&1 \
    || command -v xclip >/dev/null 2>&1 || command -v xsel >/dev/null 2>&1
}
clip_clear() {
  (( CLIP_USED )) || return 0
  printf ' ' | clip_set >/dev/null 2>&1 || true
}

cleanup() {
  clip_clear
  if [[ -n "$WORK_DIR" && -d "$WORK_DIR" ]]; then
    local f
    for f in "$WORK_DIR"/*/*; do wipe "$f"; done
    rm -rf "$WORK_DIR"
  fi
}
trap cleanup EXIT

# copy_value NAME FILE puts the file's content on the clipboard without printing it. With no clipboard tool it names the
# file (a 0600 file in a 0700 directory) to open in an editor.
copy_value() {
  local name="$1" file="$2"
  if clip_available && clip_set < "$file" >/dev/null 2>&1; then
    CLIP_USED=1
    printf '  %s✓ copied%s the value of %s to your clipboard\n' "$GREEN" "$RESET" "$name"
  else
    warn "no clipboard tool found. Open this file in an editor and copy its whole content: $file"
  fi
}

ensure_wrangler() {
  local version
  [[ -n "$WRANGLER_MODE" ]] && return 0
  if [[ ! -x "$REPO_ROOT/realtime/node_modules/.bin/wrangler" ]] && command -v pnpm >/dev/null 2>&1 \
     && confirm "wrangler is not installed in realtime/. Run 'pnpm --dir realtime install --frozen-lockfile'?"; then
    pnpm --dir "$REPO_ROOT/realtime" install --frozen-lockfile
  fi
  if [[ -x "$REPO_ROOT/realtime/node_modules/.bin/wrangler" ]]; then
    WRANGLER_MODE=local; WR_ARGV=(./node_modules/.bin/wrangler); return 0
  fi
  command -v npx >/dev/null 2>&1 || { warn "need pnpm or npx to run wrangler"; return 1; }
  # The version the Worker pins in realtime/package.json.
  version=$(sed -n 's/.*"wrangler": "\([^"]*\)".*/\1/p' "$REPO_ROOT/realtime/package.json" | head -n1)
  WRANGLER_MODE=npx; WR_ARGV=(npx --yes "wrangler@${version:-latest}")
}

# wrangler ARGS... runs wrangler from realtime/, so it finds wrangler.jsonc.
wrangler() {
  ( cd "$REPO_ROOT/realtime" && "${WR_ARGV[@]}" "$@" )
}

# worker_secret_put ENV NAME FILE sets a Worker secret from a file through stdin: the value is never printed.
worker_secret_put() {
  wrangler secret put "$2" --env "$1" < "$3"
}

# require_wrangler_login makes sure wrangler can reach the Cloudflare account (login, or CLOUDFLARE_API_TOKEN).
require_wrangler_login() {
  ensure_wrangler || return 1
  if wrangler whoami >/dev/null 2>&1; then return 0; fi
  say "wrangler is not signed in to Cloudflare."
  confirm "Run 'wrangler login' (opens the browser)?" || return 1
  wrangler login
  wrangler whoami >/dev/null 2>&1
}

# curl_env ENV CURL_ARGS... is curl against the environment. Staging sits behind Vercel Authentication, so with the
# Protection Bypass secret known the header goes in through a config on stdin, not on the command line.
curl_env() {
  local env="$1"; shift
  if [[ "$env" == staging && -n "$BYPASS_VALUE" ]]; then
    printf 'header = "x-vercel-protection-bypass: %s"\n' "$BYPASS_VALUE" | curl -K - "$@"
  else
    curl "$@"
  fi
}

# runs_push_release ENV tells by the page whether the environment runs 0.34. /datenschutz is public (no sign-in; the
# home page answers 302 to /anmelden). Nuxt serializes runtimeConfig.public into every page, and from 0.34 on that holds
# vapidPublicKey, even with an empty value; realtimeUrl is a public key every version has. Sets PAGE_BODY.
# Returns 0: runs 0.34. 1: does not run it yet. 2: cannot tell (not HTTP 200, fetch failed, neither marker).
# Call it as  rc=0; runs_push_release "$env" || rc=$?  (the script runs under set -e).
runs_push_release() {
  local env="$1" out
  PAGE_BODY=""
  out=$(curl_env "$env" -sS --max-time 25 -w $'\n%{http_code}' "$(app_url "$env")/datenschutz" 2>/dev/null) || return 2
  [[ "${out##*$'\n'}" == 200 ]] || return 2
  PAGE_BODY="${out%$'\n'*}"
  [[ "$PAGE_BODY" == *vapidPublicKey* ]] && return 0
  [[ "$PAGE_BODY" == *realtimeUrl* ]] && return 1
  return 2
}

# ── Stages ────────────────────────────────────────────────────────────────

stage_places() {
  stage "What this sets, and where each variable lives"
  say "Per environment, staging first, then production. Push stays off until the values are set, so you can"
  say "do this before or after 0.34 is deployed. This script adds nothing to the repo."
  printf '\n'
  step "VAPID_PUBLIC_KEY       Vercel (Production; Preview for branch staging). Read at build time."
  step "VAPID_PRIVATE_KEY      Vercel only (same scopes), sensitive."
  step "PUSH_REMINDER_SECRET   Vercel (same scopes) and the Worker's secret, the same value on both sides."
  step "VERCEL_PROTECTION_BYPASS  The staging Worker's secret only (staging is behind Vercel Authentication)."
  step "APP_URL                Not set here: a committed var per environment in realtime/wrangler.jsonc (#1088)."
  printf '\n'
  say "The repo-side lines are added by the tickets that read the variables (#672, #1088), not by this script:"
  note "  .env.example, README (env table, Realtime section), nuxt.config.ts runtimeConfig.public.vapidPublicKey,"
  note "  realtime/.dev.vars.example, realtime/src/env.d.ts, realtime/vitest.config.ts, realtime/wrangler.jsonc"
  note "  (header comment listing the secrets, and the APP_URL var). GitHub Actions needs none of them."
  printf '\n'
  warn "A new key pair replaces the old one: devices registered with the old public key must register again."
  pause "Press Enter to continue"
}

stage_tools() {
  local missing=0
  stage "Check your tools"
  if (( SETUP )); then
    if command -v node >/dev/null 2>&1 && [[ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 20 ]]; then
      printf '  %s✓%s node %s\n' "$GREEN" "$RESET" "$(node -v)"
    else
      warn "Node 20 or newer is needed to make the key pair (crypto.subtle). The repo's .nvmrc names the version."; missing=1
    fi
    if clip_available; then
      printf '  %s✓%s clipboard tool found: values go to your clipboard, never to the screen\n' "$GREEN" "$RESET"
    else
      warn "no clipboard tool (pbcopy, clip.exe, wl-copy, xclip, xsel). The script will name a 0600 file to copy from instead."
    fi
  fi
  if command -v curl >/dev/null 2>&1; then printf '  %s✓%s curl\n' "$GREEN" "$RESET"; else warn "curl is missing (the checks need it)"; missing=1; fi
  if ensure_wrangler; then printf '  %s✓%s wrangler (%s)\n' "$GREEN" "$RESET" "$WRANGLER_MODE"; else missing=1; fi
  if (( missing )); then
    warn "Fix what is marked above, then run the script again."
    exit 1
  fi
  WORK_DIR=$(umask 077 && mktemp -d "${TMPDIR:-/tmp}/compies-push.XXXXXX")
  pause "Press Enter to continue"
}

# keys ENV makes the key pair and the reminder secret in WORK_DIR/ENV. Returns 1 when the operator keeps the old ones.
stage_keys() {
  local env="$1" dir pub
  stage "$env: make the keys"
  dir="$WORK_DIR/$env"; (umask 077 && mkdir -p "$dir")
  say "One VAPID key pair and one reminder secret, made on this machine, only for $env."
  say "The private half and the secret go to files in a private temp directory (wiped when the script ends)"
  say "and are never printed."
  printf '\n'
  warn "If $env already has push keys in Vercel from an earlier run, new ones make every registered device there"
  warn "register again. Answer n to keep the old ones: this environment's setup is skipped, the checks still run."
  confirm "Make a new pair for $env?" || return 1
  pub=$(cd "$dir" && node --input-type=module -e '
    import { writeFileSync } from "node:fs"
    const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])
    const pub = Buffer.from(await crypto.subtle.exportKey("raw", k.publicKey)).toString("base64url")
    const { d } = await crypto.subtle.exportKey("jwk", k.privateKey)
    writeFileSync("vapid-private.txt", d, { mode: 0o600 })
    process.stdout.write(pub)
  ')
  printf '%s' "$pub" > "$dir/vapid-public.txt"
  node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64"))' > "$dir/push-reminder-secret.txt"
  chmod 600 "$dir"/*.txt
  if [[ ${#pub} -ne 87 || "$(wc -c < "$dir/vapid-private.txt" | tr -d ' ')" -ne 43 ]]; then
    warn "the key pair has an unexpected size (public ${#pub} chars, want 87). Stopping."
    exit 1
  fi
  printf -v "PUBLIC_KEY_$env" '%s' "$pub"
  printf '  %s✓ made%s the key pair and the reminder secret for %s\n' "$GREEN" "$RESET" "$env"
  say "Public key (public, safe to see): $pub"
  pause "Press Enter to continue"
}

stage_vercel() {
  local env="$1" dir="$WORK_DIR/$1" name scope
  stage "$env: the three variables in Vercel"
  if [[ "$env" == staging ]]; then scope="Preview only, limited to the git branch  staging"; else scope="Production only"; fi
  say "Scope for all three: $scope"
  open_url "$VERCEL_URL"
  step "Open the compies project → Settings → Environment Variables → Add New."
  step "Environments: $scope. (Like the R2 variables, README.)"
  printf '\n'
  for name in VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY PUSH_REMINDER_SECRET; do
    case "$name" in
      VAPID_PUBLIC_KEY)     copy_value "$name" "$dir/vapid-public.txt" ;;
      VAPID_PRIVATE_KEY)    copy_value "$name" "$dir/vapid-private.txt" ;;
      PUSH_REMINDER_SECRET) copy_value "$name" "$dir/push-reminder-secret.txt" ;;
    esac
    step "Key  $name , paste the value."
    [[ "$name" == VAPID_PUBLIC_KEY ]] || step "Switch on 'Sensitive' for it, so it cannot be read back."
    pause "Saved $name? Press Enter for the next one"
    clip_clear
    printf '\n'
  done
  wipe "$dir/vapid-private.txt"
  note "The private half is deleted from this machine now: Vercel holds the only copy."
  printf '\n'
  say "Redeploy, so the build reads the public key (only matters when 0.34 is already on $env; otherwise the next"
  say "deploy of the branch picks the values up):"
  if [[ "$env" == staging ]]; then
    step "Deployments → the latest deployment of branch staging → ⋯ → Redeploy."
  else
    step "Deployments → the current Production deployment → ⋯ → Redeploy."
  fi
  pause "Redeployed, or nothing to redeploy yet? Press Enter"
}

stage_worker_secret() {
  local env="$1" dir="$WORK_DIR/$1"
  stage "$env: the Worker's secret PUSH_REMINDER_SECRET"
  say "Same value as in Vercel, set on the Worker $(worker_name "$env") through stdin (nothing is printed)."
  if require_wrangler_login && confirm "Set PUSH_REMINDER_SECRET on $(worker_name "$env") now?"; then
    worker_secret_put "$env" PUSH_REMINDER_SECRET "$dir/push-reminder-secret.txt"
    REPORT+=("$env: PUSH_REMINDER_SECRET set on Vercel and as Worker secret")
  else
    SKIPPED+=("Worker secret on $env: from realtime/, run  wrangler secret put PUSH_REMINDER_SECRET --env $env  and paste the value you set in Vercel (the temp file is already wiped; set a new value in both places)")
    REPORT+=("$env: PUSH_REMINDER_SECRET set on Vercel; Worker secret still to do")
  fi
  wipe "$dir/push-reminder-secret.txt"
  pause "Press Enter to continue"
}

stage_bypass() {
  stage "staging: let the Worker through Vercel Authentication"
  say "Staging sits behind Vercel Authentication, which answers the Worker's call with a 401 unless it carries the"
  say "project's 'Protection Bypass for Automation' secret. The Worker sends it when VERCEL_PROTECTION_BYPASS is set."
  open_url "$VERCEL_URL"
  step "compies project → Settings → Deployment Protection → Protection Bypass for Automation."
  step "No secret there yet: Add Secret (Vercel makes one). Copy the secret's value."
  ask_secret BYPASS_VALUE "Paste the Protection Bypass secret (hidden):"
  if [[ -z "$BYPASS_VALUE" ]]; then
    warn "Nothing entered: skipped."
    SKIPPED+=("staging: VERCEL_PROTECTION_BYPASS (Vercel → Deployment Protection → Protection Bypass for Automation, then  wrangler secret put VERCEL_PROTECTION_BYPASS --env staging  from realtime/)")
    REPORT+=("staging: Protection Bypass secret not set on the Worker yet")
  elif require_wrangler_login && confirm "Set VERCEL_PROTECTION_BYPASS on $(worker_name staging) now?"; then
    printf '%s' "$BYPASS_VALUE" | wrangler secret put VERCEL_PROTECTION_BYPASS --env staging
    REPORT+=("staging: VERCEL_PROTECTION_BYPASS set as Worker secret")
  else
    SKIPPED+=("staging: wrangler secret put VERCEL_PROTECTION_BYPASS --env staging (from realtime/)")
    REPORT+=("staging: Protection Bypass secret not set on the Worker yet")
  fi
  pause "Press Enter to continue"
}

stage_checks() {
  local env="$1" url pub pubvar code page tail_limit rc=0
  url=$(app_url "$env")
  stage "$env: the checks"
  say "$url"
  say "These need 0.34 on $env: the route POST /api/push/reminders arrives with #1088, the key on the page with #672."
  # Staging sends a request without the bypass secret to the Vercel login (302), so nothing can be learned from the page without it.
  if [[ "$env" == staging && -z "$BYPASS_VALUE" ]]; then
    ask_secret BYPASS_VALUE "Staging's Protection Bypass secret (hidden; Enter to skip, then the HTTP checks mean nothing):" || true
  fi
  runs_push_release "$env" || rc=$?
  case "$rc" in
    0) printf '  %s✓%s the page of %s names vapidPublicKey: it runs 0.34\n' "$GREEN" "$RESET" "$env" ;;
    1) warn "$env does not run 0.34 yet: its page ($url/datenschutz) has no vapidPublicKey."
       [[ "$env" == production ]] && warn "0.34 reaches production, the app and the Worker's timer alike, only with the Release PR from staging into main."
       warn "Skipped. Once 0.34 is on $env, run:  scripts/push-setup.sh --checks $env"
       SKIPPED+=("checks on $env: run  scripts/push-setup.sh --checks $env  once 0.34 is deployed there")
       REPORT+=("$env: checks still to run (not on 0.34 yet)")
       return 0 ;;
    *) note "Could not tell by the page ($url/datenschutz) whether $env runs 0.34."
       if ! confirm "Is 0.34 deployed on $env, with the variables set before that deploy?"; then
         warn "Skipped. Once 0.34 is on $env, run:  scripts/push-setup.sh --checks $env"
         SKIPPED+=("checks on $env: run  scripts/push-setup.sh --checks $env  once 0.34 is deployed there")
         REPORT+=("$env: checks still to run (not on 0.34 yet)")
         return 0
       fi ;;
  esac
  pubvar="PUBLIC_KEY_$env"; pub="${!pubvar:-}"
  if [[ -z "$pub" ]]; then ask pub "Public key of $env (public; Enter to skip that check):" || pub=""; fi
  printf '\n'

  # 1. The page carries the public key (the /datenschutz page fetched above; public, unlike the home page).
  step "1. The page carries the public key"
  page="$PAGE_BODY"
  if [[ -n "$pub" && "$page" == *"$pub"* ]]; then
    printf '     %s✓%s the page source holds this environment'"'"'s public key\n' "$GREEN" "$RESET"
    REPORT+=("$env: check 1 (page carries the public key): ok")
  elif [[ "$page" == *vapidPublicKey* ]]; then
    warn "   the page names vapidPublicKey but not this key: redeploy after setting the variable"
    REPORT+=("$env: check 1 (page carries the public key): FAILED, key differs or empty")
  else
    warn "   not found in the HTML (behind a login? no key?). By hand: view-source of $url/datenschutz, search vapidPublicKey"
    REPORT+=("$env: check 1 (page carries the public key): not confirmed")
  fi

  # 2. The reminder route refuses an unsigned call.
  step "2. The reminder route refuses a call without the secret"
  code=$(curl_env "$env" -sS -o /dev/null -w '%{http_code}' --max-time 25 -X POST "$url/api/push/reminders" 2>/dev/null || true)
  if [[ "$env" == staging && -z "$BYPASS_VALUE" ]]; then
    warn "   without the bypass secret Vercel Authentication answers first (HTTP ${code:-none}): nothing learned"
    REPORT+=("$env: check 2 (unsigned call refused): not run, no bypass secret")
  else
    case "$code" in
      401|403) printf '     %s✓%s refused with HTTP %s\n' "$GREEN" "$RESET" "$code"
               REPORT+=("$env: check 2 (unsigned call refused): ok, HTTP $code") ;;
      404)     warn "   HTTP 404: refused, or the route is not on $env yet. Check 3 settles it"
               REPORT+=("$env: check 2 (unsigned call refused): HTTP 404") ;;
      2??)     warn "   HTTP $code: THE ROUTE ANSWERED A CALL WITHOUT THE SECRET. Do not leave this: tell the agent on #1086"
               REPORT+=("$env: check 2 (unsigned call refused): FAILED, HTTP $code") ;;
      *)       warn "   HTTP ${code:-none}: not a clear refusal; look at the Vercel logs for POST /api/push/reminders"
               REPORT+=("$env: check 2 (unsigned call refused): unclear, HTTP ${code:-none}") ;;
    esac
  fi

  # 3. The Worker's timer calls the app (ADR 0013, amendment of 2026-12-10: it calls only when a reminder is due, so the check wakes it).
  step "3. A wake makes the Worker's timer call the app, and wrangler tail shows the call go through"
  say "   Sends $(worker_name "$env") a wake for now, signed with its ROOM_INTERNAL_SECRET (the same value as in Vercel), and tails it for up to"
  say "   2 minutes. It works when 'The reminder call went through' shows; 'The reminder call was answered with HTTP' or 'The reminder call failed' means not."
  local worker_url="" internal="" ts body sig
  if confirm "Wake the timer and start the tail now?" && require_wrangler_login \
    && ask worker_url "The Worker's address on $env (REALTIME_URL in Vercel, https://….workers.dev):" && [[ -n "$worker_url" ]] \
    && ask_secret internal "ROOM_INTERNAL_SECRET of $env (hidden):" && [[ -n "$internal" ]]; then
    tail_limit=$(command -v timeout || command -v gtimeout || true)
    trap ':' INT   # Ctrl-C ends the tail, not the script
    if [[ -n "$tail_limit" ]]; then
      ( cd "$REPO_ROOT/realtime" && "$tail_limit" 120 "${WR_ARGV[@]}" tail --env "$env" ) &
    else
      ( cd "$REPO_ROOT/realtime" && "${WR_ARGV[@]}" tail --env "$env" ) &
    fi
    sleep 8   # the tail connects before the wake goes out
    ts=$(( $(date +%s) * 1000 )); body="{\"at\":$ts}"
    # The secret goes to node over stdin, never as an argument. The signature is signRoomCall's (shared/room-auth.ts): HMAC-SHA256, hex, of "timestamp.body".
    sig=$(printf '%s\n%s' "$internal" "$ts.$body" | node -e '
      const [secret, ...rest] = require("node:fs").readFileSync(0, "utf8").split("\n")
      process.stdout.write(require("node:crypto").createHmac("sha256", secret).update(rest.join("\n")).digest("hex"))')
    internal=""
    code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 25 -X POST "${worker_url%/}/reminders" \
      -H "x-room-timestamp: $ts" -H "x-room-signature: $sig" -H 'content-type: application/json' --data "$body" 2>/dev/null || true)
    if [[ "$code" == 204 ]]; then note "The Worker took the wake (HTTP 204); its call shows in the tail."
    else warn "The Worker answered the wake with HTTP ${code:-none}: 401 is a wrong secret, 404 a Worker without the timer (deploy it first)."; fi
    wait || true
    trap - INT
    printf '\n'
    if confirm "Did 'The reminder call went through' show up?"; then
      REPORT+=("$env: check 3 (the Worker's timer calls the app): ok")
    else
      warn "Not confirmed. Typical causes: the Worker is not deployed with its timer, PUSH_REMINDER_SECRET differs between Vercel and the Worker, staging's bypass secret is missing."
      SKIPPED+=("$env: check 3, the Worker's timer, did not show a call that went through")
      REPORT+=("$env: check 3 (the Worker's timer calls the app): NOT confirmed")
    fi
  else
    SKIPPED+=("$env: check 3, from the repo: scripts/push-setup.sh --checks $env (wakes the Worker's timer and tails it)")
    REPORT+=("$env: check 3 (the Worker's timer calls the app): not run")
  fi
  pause "Press Enter to continue"
}

stage_confirm() {
  local line
  stage "Confirm on #1086, without a value"
  say "Post this on the issue. It names no value:"
  printf '\n'
  note "  Push keys and secrets, ${ENVS[*]}:"
  for line in ${REPORT[@]+"${REPORT[@]}"}; do note "  - $line"; done
  printf '\n'
  open_url "$ISSUE_URL"
  step "Paste it as a comment (edit the lines to what you actually did)."
  step "Never paste a key, a secret or a bypass value into the issue, a commit or a log."
  pause "Posted? Press Enter to finish"
}

usage() {
  say "Usage: scripts/push-setup.sh [--checks] [staging|production]"
  say "  no argument: both environments, staging first; --checks: only the checks; an environment name: only that one"
}

run_wizard() {
  ENV_FILE=/dev/null   # nothing is read from or written to a .env here
  SETUP=1
  ENVS=()
  local arg
  for arg in "$@"; do
    case "$arg" in
      --checks) SETUP=0 ;;
      staging|production) ENVS+=("$arg") ;;
      -h|--help) usage; exit 0 ;;
      *) usage; exit 2 ;;
    esac
  done
  (( ${#ENVS[@]} )) || ENVS=(staging production)

  # tools + one confirm stage, plus per environment: keys, Vercel, Worker secret, (staging: bypass), checks.
  TOTAL_STAGES=2
  (( SETUP )) && TOTAL_STAGES=$((TOTAL_STAGES + 1))
  local e
  for e in "${ENVS[@]}"; do
    TOTAL_STAGES=$((TOTAL_STAGES + 1))
    if (( SETUP )); then
      TOTAL_STAGES=$((TOTAL_STAGES + 3))
      [[ "$e" == staging ]] && TOTAL_STAGES=$((TOTAL_STAGES + 1))
    fi
  done

  if (( SETUP )); then banner "Push: keys and secrets (#1086)"; else banner "Push: the checks (#1086)"; fi
  (( SETUP )) && stage_places
  stage_tools

  for e in "${ENVS[@]}"; do
    if (( SETUP )); then
      if stage_keys "$e"; then
        REPORT+=("$e: its own key pair and reminder secret, set in Vercel")
        stage_vercel "$e"
        stage_worker_secret "$e"
        [[ "$e" == staging ]] && stage_bypass
      else
        # Old keys kept: the three setup stages are not shown.
        _STAGE_INDEX=$((_STAGE_INDEX + 2))
        [[ "$e" == staging ]] && _STAGE_INDEX=$((_STAGE_INDEX + 1))
        REPORT+=("$e: kept the existing keys")
      fi
    fi
    stage_checks "$e"
  done

  stage_confirm
  finish
}

run_wizard "$@"; exit
