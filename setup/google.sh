#!/bin/bash
# Once: lets the games' release workflows upload to Google Play, with no key to keep.
# Paste it into https://shell.cloud.google.com, signed in as the Play Console's owner.
# Running it again is safe. To add a game, add its GitHub repository id to repos
# (gh api repos/creationix/<name> -q .id) and run it again.
set -euo pipefail
repos=(1452306151 1157379) # monkey-fist, conquest
project=${PROJECT:-creationix-store-releases}
pool=github

gcloud projects describe "$project" >/dev/null 2>&1 || gcloud projects create "$project" --name="Store releases"
gcloud config set project "$project" -q
gcloud services enable androidpublisher.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com
account="play-releases@$project.iam.gserviceaccount.com"
gcloud iam service-accounts describe "$account" >/dev/null 2>&1 || gcloud iam service-accounts create play-releases --display-name="Play releases"
gcloud iam workload-identity-pools describe "$pool" --location=global >/dev/null 2>&1 || gcloud iam workload-identity-pools create "$pool" --location=global
# Only creationix's repositories, by id, and only jobs in their "stores" environment.
gcloud iam workload-identity-pools providers describe actions --workload-identity-pool="$pool" --location=global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc actions --workload-identity-pool="$pool" --location=global \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping='google.subject=assertion.sub,attribute.place=assertion.repository_id+":"+assertion.environment' \
    --attribute-condition="assertion.repository_owner_id == '89353'"
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
for repo in "${repos[@]}"; do
  gcloud iam service-accounts add-iam-policy-binding "$account" --role=roles/iam.workloadIdentityUser --quiet >/dev/null \
    --member="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/attribute.place/$repo:stores"
done
echo
echo "Invite this address in Play Console > Users and permissions: $account"
echo "And send this back: projects/$number/locations/global/workloadIdentityPools/$pool/providers/actions"
