#!/usr/bin/env bash
# Redeploy DEV from origin/develop: the API (dev.api.cral.co.ke) and the
# three portals (dev.cral.co.ke, dev.merchant.cral.co.ke,
# dev.admin.cral.co.ke). Lives on the VPS as ~/redeploy-dev.sh (this file
# is the tracked copy). Run by hand, or by ~/auto-deploy-dev.sh when
# develop moves. Production (/srv/cral, ~/redeploy.sh) is never touched.
#
# Each portal builds into dist-next and is swapped in only once all three
# have built, so a failed build leaves the last good sites in place.
set -euo pipefail
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
cd /srv/cral-dev

echo "[1/5] pull develop"
git fetch origin
git checkout develop
git reset --hard origin/develop

echo "[2/5] install + build api and portals"
npm ci
npm run build -w apps/api
API=https://dev.api.cral.co.ke
build() { # app, then VAR=value pairs
  local app=$1; shift
  rm -rf "apps/$app/dist-next"
  env "$@" npm run build -w "apps/$app" -- --outDir dist-next --emptyOutDir
}
build customer VITE_API_URL=$API VITE_MERCHANT_APP_URL=https://dev.merchant.cral.co.ke
build merchant VITE_API_URL=$API VITE_CUSTOMER_APP_URL=https://dev.cral.co.ke
build admin VITE_API_URL=https://dev.admin.cral.co.ke/api

echo "[3/5] migrate cral_dev"
set -a; . /srv/cral-dev/.env; set +a
npm run migrate -w apps/api

echo "[4/5] restart cral-api-dev"
sudo systemctl restart cral-api-dev
sleep 5
curl -fsS -m 10 http://127.0.0.1:4200/readyz && echo

echo "[5/5] swap in the portals"
for app in customer merchant admin; do
  rm -rf "apps/$app/dist-prev"
  [ -d "apps/$app/dist" ] && mv "apps/$app/dist" "apps/$app/dist-prev"
  mv "apps/$app/dist-next" "apps/$app/dist"
  rm -rf "apps/$app/dist-prev"
done
echo "OK - dev redeploy complete"
