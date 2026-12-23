#!/bin/bash
# Once, for every app: lets this repository's workflow upload to Google Play, with no key to keep.
# Paste it into https://shell.cloud.google.com, signed in as the Play Console's owner.
# Running it again is safe. A new project's permissions take a few minutes: if it's refused, wait and run it again.
set -euo pipefail
project=${PROJECT:-creationix-store-releases}
gcloud projects describe "$project" >/dev/null 2>&1 || gcloud projects create "$project" --name="Store releases"
gcloud config set project "$project" -q
gcloud services enable androidpublisher.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com
account="play-releases@$project.iam.gserviceaccount.com"
gcloud iam service-accounts describe "$account" >/dev/null 2>&1 || gcloud iam service-accounts create play-releases --display-name="Play releases"
gcloud iam workload-identity-pools describe github --location=global >/dev/null 2>&1 || gcloud iam workload-identity-pools create github --location=global
# Only creationix's repositories (by the account's id), and only while they run stores.yml at v1. A workflow of an
# app's own can't use it, so a new app needs nothing here.
workflow=creationix/store-release/.github/workflows/stores.yml@refs/tags/v1
gcloud iam workload-identity-pools providers describe actions --workload-identity-pool=github --location=global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc actions --workload-identity-pool=github --location=global \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping='google.subject=assertion.sub,attribute.workflow=assertion.job_workflow_ref' \
    --attribute-condition="assertion.repository_owner_id == '89353' && assertion.job_workflow_ref == '$workflow'"
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
gcloud iam service-accounts add-iam-policy-binding "$account" --role=roles/iam.workloadIdentityUser --quiet >/dev/null \
  --member="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/github/attribute.workflow/$workflow"
echo
echo "PLAY_IDENTITY_PROVIDER=projects/$number/locations/global/workloadIdentityPools/github/providers/actions"
echo "PLAY_SERVICE_ACCOUNT=$account"
