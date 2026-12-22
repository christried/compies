#!/usr/bin/env bash
#
# Push's keys, per environment (#1086, release 0.34 "Push"). A guided script for the operator: it walks you
# through staging, then production. It prints no private value: the private key goes from a 0700 temp directory to your
# clipboard and nowhere else. Nothing is written to the repo.
#
#   scripts/push-setup.sh                 both environments: keys, Vercel, check
#   scripts/push-setup.sh staging         one environment only (or: production)
#   scripts/push-setup.sh --checks        only the check, for when 0.34 is on the environment (or: --checks staging)
#
# Where each variable lives (the repo-side lines are added by #672, not by this script):
#
#   VAPID_PUBLIC_KEY      Vercel: Production, and Preview limited to the branch `staging` (read at build time).
#                         Repo: .env.example, README (env table), nuxt.config.ts runtimeConfig.public.vapidPublicKey.
#   VAPID_PRIVATE_KEY     Vercel only (same two scopes), sensitive. Repo: .env.example, README (env table).
#   Not involved: GitHub Actions and the realtime Worker.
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
# STAGES: Push's keys (#1086). Helpers first, then run_wizard.
# ──────────────────────────────────────────────────────────────────────────

ISSUE_URL="https://github.com/christried/compies/issues/1086"
VERCEL_URL="https://vercel.com/dashboard"

WORK_DIR=""          # 0700 temp directory for the key files; wiped on exit
CLIP_USED=0          # set once a value was copied, so the clipboard is cleared at the end
BYPASS_VALUE=""      # staging's Protection Bypass secret, kept in memory for the check only
REPORT=()            # one line per environment and step, for the comment on #1086 (no values)
PAGE_BODY=""         # the HTML of /datenschutz, set by runs_push_release (only when it answered 200)

# The origins are the ones in realtime/wrangler.jsonc (ALLOWED_ORIGINS), public in the repo.
app_url() { case "$1" in staging) echo "https://staging.compies.christried.me" ;; *) echo "https://compies.christried.me" ;; esac; }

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
  printf '\n'
  say "The repo-side lines are added by the tickets that read the variables (#672), not by this script:"
  note "  .env.example, README (env table), nuxt.config.ts runtimeConfig.public.vapidPublicKey."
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
  if command -v curl >/dev/null 2>&1; then printf '  %s✓%s curl\n' "$GREEN" "$RESET"; else warn "curl is missing (the check needs it)"; missing=1; fi
  if (( missing )); then
    warn "Fix what is marked above, then run the script again."
    exit 1
  fi
  WORK_DIR=$(umask 077 && mktemp -d "${TMPDIR:-/tmp}/compies-push.XXXXXX")
  pause "Press Enter to continue"
}

# keys ENV makes the key pair in WORK_DIR/ENV. Returns 1 when the operator keeps the old ones.
stage_keys() {
  local env="$1" dir pub
  stage "$env: make the keys"
  dir="$WORK_DIR/$env"; (umask 077 && mkdir -p "$dir")
  say "One VAPID key pair, made on this machine, only for $env."
  say "The private half goes to a file in a private temp directory (wiped when the script ends) and is never printed."
  printf '\n'
  warn "If $env already has push keys in Vercel from an earlier run, new ones make every registered device there"
  warn "register again. Answer n to keep the old ones: this environment's setup is skipped, the check still runs."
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
  chmod 600 "$dir"/*.txt
  if [[ ${#pub} -ne 87 || "$(wc -c < "$dir/vapid-private.txt" | tr -d ' ')" -ne 43 ]]; then
    warn "the key pair has an unexpected size (public ${#pub} chars, want 87). Stopping."
    exit 1
  fi
  printf -v "PUBLIC_KEY_$env" '%s' "$pub"
  printf '  %s✓ made%s the key pair for %s\n' "$GREEN" "$RESET" "$env"
  say "Public key (public, safe to see): $pub"
  pause "Press Enter to continue"
}

stage_vercel() {
  local env="$1" dir="$WORK_DIR/$1" name scope
  stage "$env: the two variables in Vercel"
  if [[ "$env" == staging ]]; then scope="Preview only, limited to the git branch  staging"; else scope="Production only"; fi
  say "Scope for both: $scope"
  open_url "$VERCEL_URL"
  step "Open the compies project → Settings → Environment Variables → Add New."
  step "Environments: $scope. (Like the R2 variables, README.)"
  printf '\n'
  for name in VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY; do
    case "$name" in
      VAPID_PUBLIC_KEY)     copy_value "$name" "$dir/vapid-public.txt" ;;
      VAPID_PRIVATE_KEY)    copy_value "$name" "$dir/vapid-private.txt" ;;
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

stage_checks() {
  local env="$1" url pub pubvar page rc=0
  url=$(app_url "$env")
  stage "$env: the check"
  say "$url"
  say "It needs 0.34 on $env: the key on the page arrives with #672."
  # Staging sends a request without the bypass secret to the Vercel login (302), so nothing can be learned from the page without it.
  if [[ "$env" == staging && -z "$BYPASS_VALUE" ]]; then
    ask_secret BYPASS_VALUE "Staging's Protection Bypass secret (hidden; Enter to skip, then the check means nothing):" || true
  fi
  runs_push_release "$env" || rc=$?
  case "$rc" in
    0) printf '  %s✓%s the page of %s names vapidPublicKey: it runs 0.34\n' "$GREEN" "$RESET" "$env" ;;
    1) warn "$env does not run 0.34 yet: its page ($url/datenschutz) has no vapidPublicKey."
       [[ "$env" == production ]] && warn "0.34 reaches production only with the Release PR from staging into main."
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

  # The page carries the public key (the /datenschutz page fetched above; public, unlike the home page).
  step "The page carries the public key"
  page="$PAGE_BODY"
  if [[ -n "$pub" && "$page" == *"$pub"* ]]; then
    printf '     %s✓%s the page source holds this environment'"'"'s public key\n' "$GREEN" "$RESET"
    REPORT+=("$env: the page carries the public key: ok")
  elif [[ "$page" == *vapidPublicKey* ]]; then
    warn "   the page names vapidPublicKey but not this key: redeploy after setting the variable"
    REPORT+=("$env: the page carries the public key: FAILED, key differs or empty")
  else
    warn "   not found in the HTML (behind a login? no key?). By hand: view-source of $url/datenschutz, search vapidPublicKey"
    REPORT+=("$env: the page carries the public key: not confirmed")
  fi
  pause "Press Enter to continue"
}

stage_confirm() {
  local line
  stage "Confirm on #1086, without a value"
  say "Post this on the issue. It names no value:"
  printf '\n'
  note "  Push keys, ${ENVS[*]}:"
  for line in ${REPORT[@]+"${REPORT[@]}"}; do note "  - $line"; done
  printf '\n'
  open_url "$ISSUE_URL"
  step "Paste it as a comment (edit the lines to what you actually did)."
  step "Never paste a key, a secret or a bypass value into the issue, a commit or a log."
  pause "Posted? Press Enter to finish"
}

usage() {
  say "Usage: scripts/push-setup.sh [--checks] [staging|production]"
  say "  no argument: both environments, staging first; --checks: only the check; an environment name: only that one"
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

  # tools + one confirm stage, plus per environment: keys, Vercel, check.
  TOTAL_STAGES=2
  (( SETUP )) && TOTAL_STAGES=$((TOTAL_STAGES + 1))
  local e
  for e in "${ENVS[@]}"; do
    TOTAL_STAGES=$((TOTAL_STAGES + 1))
    if (( SETUP )); then
      TOTAL_STAGES=$((TOTAL_STAGES + 2))
    fi
  done

  if (( SETUP )); then banner "Push: the keys (#1086)"; else banner "Push: the check (#1086)"; fi
  (( SETUP )) && stage_places
  stage_tools

  for e in "${ENVS[@]}"; do
    if (( SETUP )); then
      if stage_keys "$e"; then
        REPORT+=("$e: its own key pair, set in Vercel")
        stage_vercel "$e"
      else
        # Old keys kept: the Vercel stage is not shown.
        _STAGE_INDEX=$((_STAGE_INDEX + 1))
        REPORT+=("$e: kept the existing keys")
      fi
    fi
    stage_checks "$e"
  done

  stage_confirm
  finish
}

run_wizard "$@"; exit
