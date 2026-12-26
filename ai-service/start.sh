#!/usr/bin/env bash
# One command to start the API and its local model on this machine: ./start.sh
# Safe to run again (after `git pull`, or after editing .env): it rebuilds and restarts only what changed.
# Stop it with: docker compose down      (add `-v` to also delete the model and the database)
set -euo pipefail
cd "$(dirname "$0")"

die() { echo "ERROR: $*" >&2; exit 1; }
val() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
rand() { head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

command -v docker >/dev/null || die "Docker is not installed: https://docs.docker.com/engine/install/ubuntu/"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is missing: sudo apt-get install docker-compose-plugin"
docker info >/dev/null 2>&1 || die "Cannot reach Docker. Is it running? Is your user in the docker group? (sudo usermod -aG docker \$USER, then log in again)"

OLLAMA_IMAGE=$(sed -n 's/^ *image: *\(ollama\/ollama:.*\)$/\1/p' docker-compose.yml | head -1)
echo "Checking that Docker can use the GPU..."
docker run --rm --gpus all --entrypoint nvidia-smi "$OLLAMA_IMAGE" -L \
  || die "Docker cannot see the GPU. Install the NVIDIA Container Toolkit (the commands are in README.md, section 'Run it on a server with Docker'), then run ./start.sh again."

if [ ! -f .env ]; then
  sed -e "s/change-me-too/$(rand)/" -e "s/change-me/$(rand)/g" .env.example > .env  # one random password for the API's login, another for the database admin
  echo "Created .env with random database passwords."
fi
case "$(val DATABASE_URL)" in *@db:*) export COMPOSE_PROFILES=localdb ;; esac  # the bundled Postgres only when DATABASE_URL points at it

docker compose up -d --build
echo "Downloading the model, first run only, about 5 GB (progress: docker compose logs -f model)"
MODEL=$(docker compose ps -aq model)
while [ "$(docker inspect -f '{{.State.Status}}' "$MODEL")" != exited ]; do printf .; sleep 5; done
echo
[ "$(docker inspect -f '{{.State.ExitCode}}' "$MODEL")" = 0 ] || die "The model download failed: docker compose logs model"

PORT=${API_PORT:-$(val API_PORT)}
for _ in $(seq 1 60); do curl -sf "localhost:${PORT:-8000}/health" >/dev/null && break; sleep 2; done
curl -sf "localhost:${PORT:-8000}/health" >/dev/null || die "The API did not become healthy: docker compose logs api"

if [ "$(val AI_BACKEND)" = "ollama" ] || [ -z "$(val AI_BACKEND)" ]; then
  echo "Loading the model onto the GPU (this also proves the API can reach it)..."
  docker compose exec -T api python -c "
import httpx, os
httpx.post(os.environ['OLLAMA_URL'] + '/api/generate', timeout=600, json={'model': os.environ['OLLAMA_MODEL'], 'prompt': 'ok', 'stream': False,
           'options': {'num_ctx': int(os.environ['OLLAMA_NUM_CTX'])}}).raise_for_status()" || die "The API could not use the model: docker compose logs api ollama"
  docker compose exec -T ollama ollama ps
fi

echo
echo "Ready on this machine: http://localhost:${PORT:-8000}/docs   (from outside: tailscale funnel --bg ${PORT:-8000})"
[ -n "$(val SUPABASE_JWT_SECRET)$(val SUPABASE_URL)" ] || echo "Nobody can sign in yet: put SUPABASE_JWT_SECRET (or SUPABASE_URL) and APP_ORIGIN in .env, then run ./start.sh again."
