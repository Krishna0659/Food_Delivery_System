#!/usr/bin/env bash
# Match the official image manifest from the verified Linux CI build.
set -euo pipefail
tag=$1
digest=$2
for registry in public.ecr.aws/docker/library mirror.gcr.io/library docker.io/library; do
  image="$registry/${tag%%:*}@$digest"
  if docker pull "$image"; then
    docker tag "$image" "$tag"
    exit 0
  fi
done
echo "Could not fetch the pinned manifest for $tag" >&2
exit 1
