# ShipFast — Docker and CI/CD Assignment

ShipFast is a shipment management demo using Vite, Nginx, Node.js/Express and PostgreSQL.

## Architecture
```mermaid
flowchart TD
 A[Push to main] --> B[GitHub Actions CI]
 B --> C[Build and tag both images with commit SHA]
 C --> D[Docker Hub]
 D --> E[CD on EC2 - planned]
 E --> F[Docker Compose]
 F --> G[Frontend Nginx]
 F --> H[Backend Express]
 F --> I[PostgreSQL]
 G -->|app network| H
 H -->|private data network| I
 I --> J[(Persistent volume)]
```

## Local setup — Windows
Start Docker Desktop, open the project in VS Code, and run:
```powershell
Copy-Item .env.example .env
```
Set a unique password in `.env`. Never commit it. If port 80 is unavailable, use the following frontend port mapping in Compose:
```yaml
ports:
  - "${FRONTEND_PORT:-80}:8080"
```
Set `FRONTEND_PORT=8080` in local `.env`.
```powershell
docker compose up -d --build --wait
docker compose ps
```
Open http://localhost:8080.

### Evidence — Task 1
**ShipFast Local host**
![Localhost](screenshot/LocalHost.png)



## Task 1 — Containerize the application
The backend uses a dependency stage and Node Alpine runtime with production dependencies. The frontend uses Vite to compile static assets and unprivileged Nginx to serve them. Dependency manifests are copied before source code to enable layer caching. Both application runtime users are non-root. Docker ignore files exclude local secrets and development artifacts.

```powershell
docker build -f backend/Dockerfile.single-stage -t shipfast-backend:single ./backend
docker build -f frontend/Dockerfile.single-stage -t shipfast-frontend:single ./frontend
docker build -t shipfast-backend:local ./backend
docker build -t shipfast-frontend:local ./frontend
docker images
docker run --rm --entrypoint id shipfast-backend:local
docker run --rm --entrypoint id shipfast-frontend:local
```

Reduction = (before − after) / before × 100. Measure cold and source-only rebuild durations using `Measure-Command { docker build -t shipfast-frontend:local ./frontend }`.

Cold build: TODO. Source-only rebuild: TODO.

### Question 1.1 — Why multi-stage builds?
Multi-stage builds separate build-time dependencies from runtime requirements. The frontend final image contains compiled assets and Nginx rather than the Vite toolchain. The backend copies production dependencies from a separate stage, leaving installation cache behind. The measured backend size changed from TODO to TODO, and frontend size from TODO to TODO. These figures demonstrate the actual benefit for each image.

**Remaining verification:** The starter backend Node Alpine image still includes npm and the starter uses npm install without a committed lockfile. Generate lockfiles, use npm ci and consider a runtime without npm. Audit final images for build tools and secrets before claiming strict compliance.



## Docker Compose
The stack contains frontend, backend and PostgreSQL. Only frontend publishes a host port. PostgreSQL uses an internal network and named volume. Backend waits for database health and checks connectivity before listening. All services have health checks. Credentials come from the ignored `.env` file.

```powershell
docker compose up -d --build --wait
docker compose ps
docker compose exec db psql -U shipfast -d shipfast -c "SELECT * FROM shipments;"
```

### Question 2.1 — What happens with down -v?
Create three sample shipments in a disposable local database. Run `docker compose down` followed by `docker compose up -d --wait` and verify records. Then run `docker compose down -v` followed by `docker compose up -d --wait` and verify again. Warning: the second test deletes database data.

| Test | Actual record count |
|---|---:|
| Before stopping | TODO |
| After normal down/up | TODO |
| After down -v/up | TODO |

Expected result: Normal down preserves the named volume. The -v flag removes the Compose-managed PostgreSQL volume, deleting its stored data. PostgreSQL initializes a fresh database on startup. In production this could destroy shipment and customer records. Normal deployments must preserve volumes, and backups with tested restores are essential.

### Evidence — Task 2
**Healthy services**

![Compose health](screenshot/compose-healthy.png)

**Sample shipments**

![Shipments](screenshot/shipfast.png)

**Data survives restart**

![Persistent data](screenshot/Shipment_records_after_restarting_containers.png)

**Volume removed**

![Volume removal](screenshot/Empty_database.png)

**Empty database**

![Empty database](screenshot/Empty_database.png)

## Task 3 — CI pipeline: Build & Ship
The workflow `.github/workflows/ci.yml` runs on pushes to main, builds both images using Docker Buildx and publishes full commit SHA tags and OCI revision labels. GitHub Actions secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` authenticate the registry login. Never print credentials. Keep the combined starter CI/CD workflow disabled until Task 4 is configured.

### Question 3.1 — Identify the production Git commit
Each image is tagged using `${{ github.sha }}`. On EC2, run:
```bash
docker ps --format 'table {{.Names}}\t{{.Image}}'
docker inspect shipfast-backend-1 --format '{{.Config.Image}}'
docker inspect shipfast-backend-1 --format '{{index .Config.Labels "org.opencontainers.image.revision"}}'
```
The SHA identifies the corresponding GitHub commit and supports troubleshooting and rollback. Commit tags should never be overwritten; digests offer stronger immutability.


### Question 3.2 — Pipeline optimization
Docker BuildKit caching saves reusable layers in GitHub Actions cache storage. Separate scopes are used for backend and frontend.

Backend:
```yaml
cache-from: type=gha,scope=backend
cache-to: type=gha,mode=max,scope=backend
```
Frontend:
```yaml
cache-from: type=gha,scope=frontend
cache-to: type=gha,mode=max,scope=frontend
```
Measure a source-only change without caching, populate the cache, then measure a comparable source-only change with a warm cache. Verify CACHED messages in the logs.

| Measurement | Actual duration |
|---|---:|
| Before optimization | TODO |
| Cache population run | TODO |
| After optimization (warm cache) | TODO |
| Time saved | TODO |
| Percentage reduction | TODO |

Time saved = before − after. Percentage reduction = (before − after) / before × 100. Use seconds for both durations. Report actual results even if caching does not improve total time.

### Evidence — Task 3
**Successful CI pipeline**

![CI success](screenshot/CI_Green.png)

**Backend Docker Hub tags**

![Backend tags](screenshot/shipfast-backend.png)

**Frontend Docker Hub tags**

![Frontend tags](screenshot/shipfast-frontend.png)

**Git commit SHA**

![Commit SHA](screenshot/git-log.png)

**Cache hits**

![Cache hits](screenshot/CI_Pipeline_Duration.png)

## Task 4 — CD deployment 
Planned: deploy only after CI succeeds, pull commit-tagged images on EC2, restart without building, verify application health through frontend and API, fail visibly if unhealthy and restore the previous working release. Review the starter deployment script before use, including rollback on Compose startup failure.

### Question 4.1 — Intentional failure and rollback
TODO: Record broken SHA, failed pipeline, production impact, previous working SHA, rollback commands and verified recovery. Test on a disposable deployment.

### Question 4.2 — Build once, deploy the same image everywhere
Building once ensures that the same image artifact produced by CI is deployed to EC2.  
ShipFast images are identified by their Git commit SHA.  
Building again on EC2 could resolve different dependency or base-image versions.  
Pulling prebuilt images avoids requiring application build tools on the server.  
Versioned artifacts make deployment and rollback more repeatable.

### Evidence — Task 4 (pending)
**Successful CI/CD**

![CI/CD success](evidence/task4/cicd-success.png)

**Application via EC2 public IP**

![EC2 application](evidence/task4/ec2-application.png)

**EC2 containers and image sizes**

![Docker ps](evidence/task4/docker-ps.png)

![Docker images](evidence/task4/docker-images.png)

**Production commit identification**

![Production commit](evidence/task4/production-commit.png)

**Failed pipeline and recovery**

![Failed pipeline](evidence/task4/failed-pipeline.png)

![Rollback success](evidence/task4/rollback-success.png)

## Task 5 — CTO reflection (pending; maximum one page)
| Metric | Old VM | Container deployment |
|---|---:|---:|
| Deployment time | TODO | TODO |
| Memory usage | TODO | TODO |
| CPU under comparable load | TODO | TODO |
| Disk usage | TODO | TODO |

Collect real measurements using timed deployments, `docker stats --no-stream`, `free -h` and `df -h`. If old VM measurements are unavailable, disclose this and measure a comparable baseline if possible.

TODO: Write the CTO report with measured results, remaining risks (single-instance failure, database loss, registry outages, deployment errors), and one next improvement (automated database backups with restore tests).

![Resource usage](evidence/task5/resource-usage.png)




