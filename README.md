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

### Question 1.1 — Why Multi-Stage Builds?

Although a single-stage Docker build can run an application successfully, it may include unnecessary build tools, development dependencies, source files and installation caches in the final production image. This can increase image size, storage consumption, deployment time and security risks.

In the ShipFast project, I used multi-stage Docker builds to separate the build environment from the runtime environment.

For the frontend, the first stage uses Node.js and Vite to compile the application. The second stage uses unprivileged Nginx and copies only the compiled static files. Therefore, Node.js, npm, Vite and development dependencies from the build stage are not required in the final frontend image.

For the backend, a separate dependency stage installs production dependencies. The runtime stage copies only the required application files and production dependencies, leaving the dependency installation cache behind. The backend runs as a non-root user.

**Image Size Comparison:**

| Application | Single-Stage Image | Multi-Stage Image | Size Reduction |
|---|---|---|---|
| Backend | 65.1 MB | 62.4 MB | 4.14% |
| Frontend | 87.4 MB | 21 MB | 75.97% |

**Advantages of multi-stage builds:**

- Smaller production Docker images when unnecessary layers and dependencies are excluded.
- Reduced security attack surface.
- Lower storage and network bandwidth consumption.
- Potentially faster image uploads, downloads and deployments.
- Clear separation between build and runtime environments.
- Easier maintenance of production images.

Docker layer caching also improves rebuild performance because dependency installation layers can be reused when only application source code changes.

**Conclusion:**

Multi-stage builds are not unnecessary complexity. They provide a practical way to create smaller, cleaner and more secure production images. The measured image sizes demonstrate the actual benefits of this approach in the ShipFast project.

**Practical Evidence:**

![Docker image size comparison](screenshot/docker_image.png)



**Remaining verification:** The starter backend Node Alpine image still includes npm and the starter uses npm install without a committed lockfile. Generate lockfiles, use npm ci and consider a runtime without npm. Audit final images for build tools and secrets before claiming strict compliance.



## Docker Compose
The stack contains frontend, backend and PostgreSQL. Only frontend publishes a host port. PostgreSQL uses an internal network and named volume. Backend waits for database health and checks connectivity before listening. All services have health checks. Credentials come from the ignored `.env` file.

```powershell
docker compose up -d --build --wait
docker compose ps
docker compose exec db psql -U shipfast -d shipfast -c "SELECT * FROM shipments;"
```

### Question 2.1 — What happens with `docker compose down -v`?

I tested database persistence in the ShipFast application by creating sample records in the database.

First, I executed `docker compose down` followed by `docker compose up -d`. The previously stored data remained available because Docker preserved the named database volume.

Next, I executed `docker compose down -v` and started the application again. This time, the previously stored data was lost because the `-v` flag removed the database volume along with the containers and Compose-managed network.

When the application restarted, Docker created a new database volume and initialized a fresh database.

In production, executing this command could result in serious data loss, including customer information, shipment records and transaction history.

Therefore, `docker compose down -v` should not be used during normal production deployments. Persistent volumes and regular database backups are essential to protect production data.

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
| Before optimization | 63s |
| Cache population run | 34s |
| After optimization (warm cache) | 48s |
| Time saved | 15s |
| Percentage reduction | 23.8% |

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




