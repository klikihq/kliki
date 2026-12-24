#!/usr/bin/env bash
# macOS asks a person before a program may see the screen or press the mouse. GitHub's
# machines have nobody to ask, so this answers for them. It refuses to run anywhere else.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo 'Only for GitHub Actions.' >&2; exit 1; }

app="$(cd "$(dirname "$0")/.." && node -p 'require("electron")')"
bundle="$(plutil -extract CFBundleIdentifier raw "$(dirname "$app")/../Info.plist")"
for file in "$HOME/Library/Application Support/com.apple.TCC/TCC.db" '/Library/Application Support/com.apple.TCC/TCC.db'; do
  for service in kTCCServiceScreenCapture kTCCServiceAccessibility kTCCServicePostEvent kTCCServiceListenEvent kTCCServiceMicrophone; do
    for client in "0|$bundle" "1|$app" '1|/bin/bash' '1|/usr/local/opt/runner/provisioner/provisioner'; do
      sudo sqlite3 "$file" "INSERT OR REPLACE INTO access
        (service, client, client_type, auth_value, auth_reason, auth_version, indirect_object_identifier, flags)
        VALUES ('$service', '${client#*|}', ${client%%|*}, 2, 0, 1, 'UNUSED', 0);" || echo "Not allowed: $service ${client#*|}"
    done
  done
done
sudo killall tccd || true
