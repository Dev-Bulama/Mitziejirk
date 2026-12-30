#!/bin/sh
# Makes the ZIP to upload to cPanel from the last commit. Leaves out tests, screenshots and planning notes.
set -e
cd "$(dirname "$0")/.."
mkdir -p storage
git archive --format=zip -o storage/mitzies-site.zip HEAD . ':!screenshots' ':!assets-source' ':!docs' ':!tests' ':!CLAUDE.md' ':!OWNER-QUESTIONS.md'
echo "storage/mitzies-site.zip is ready"
