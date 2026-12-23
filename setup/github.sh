#!/bin/bash
# Once for each game: its "stores" environment, which only main and version tags may use.
#   setup/github.sh creationix/monkey-fist <identity provider> <service account> <ASC key id> <ASC issuer id>
# Then the App Store Connect key itself, from the file Apple gave:
#   gh secret set ASC_KEY --env stores -R creationix/monkey-fist < AuthKey_XXXX.p8
set -euo pipefail
repo=$1
gh api -X PUT "repos/$repo/environments/stores" --input - >/dev/null <<< '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}'
have=$(gh api "repos/$repo/environments/stores/deployment-branch-policies" -q '.branch_policies[].name')
grep -qx main <<< "$have" || gh api -X POST "repos/$repo/environments/stores/deployment-branch-policies" -f name=main -f type=branch >/dev/null
grep -qxF 'v*' <<< "$have" || gh api -X POST "repos/$repo/environments/stores/deployment-branch-policies" -f 'name=v*' -f type=tag >/dev/null
gh variable set PLAY_IDENTITY_PROVIDER --env stores -R "$repo" -b "$2"
gh variable set PLAY_SERVICE_ACCOUNT --env stores -R "$repo" -b "$3"
gh variable set ASC_KEY_ID --env stores -R "$repo" -b "$4"
gh variable set ASC_ISSUER_ID --env stores -R "$repo" -b "$5"
echo "$repo is ready but for ASC_KEY."
