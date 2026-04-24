#!/bin/sh
# Run this from the project root (fitness-bet-mvp) to fix npm install errors.
# Usage: ./scripts/clean-install.sh   OR   sh scripts/clean-install.sh

cd "$(dirname "$0")/.." || exit 1
echo "Removing node_modules and package-lock.json..."
rm -rf node_modules package-lock.json
echo "Running npm install (using .npmrc legacy-peer-deps=true)..."
npm install
echo "Done."
