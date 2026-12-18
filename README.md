# ShipFast – Docker, CI/CD and AWS EC2

A learning-ready shipment dashboard demonstrating a frontend, Node.js API and PostgreSQL database, containerized with Docker Compose and built/deployed with GitHub Actions.

## Architecture

```text
Developer push to main
        |
        v
GitHub Actions CI (Buildx + cache)
        |                         |
        v                         v
Docker Hub backend:<commit-sha>   Docker Hub frontend:<commit-sha>
        \                         /
         \                       /
          v                     v
           GitHub Actions CD (only after CI succeeds)
                         |
                         v SSH
                    AWS EC2
              docker compose pull
              docker compose up
                         |
            +------------+------------+
            |            |            |
         Nginx UI     Node API     PostgreSQL
         port 80      private       private
                         |
                  persistent volume
```

## Requirements

- Docker Desktop with Compose v2 (Windows/macOS/Linux)
- Git
- Docker Hub account
- GitHub repository
- For CD: an Ubuntu EC2 VM with Docker Engine and Compose plugin

## 1. Run locally on Windows

Open PowerShell in the repository root.

```powershell
Copy-Item .env.example .env
```

Edit `.env` and replace `POSTGRES_PASSWORD` with a long, unique local password. Do not commit `.env`.

Build and start:

```powershell
docker compose up -d --build
docker compose ps
docker compose logs -f
```

Open http://localhost in a browser. Create a shipment to verify that the API writes to PostgreSQL.

Useful checks:

```powershell
docker compose ps
docker compose logs backend
docker compose exec db psql -U shipfast -d shipfast -c "SELECT * FROM shipments;"
docker images
docker stats --no-stream
```

Stop without deleting database data:

```powershell
docker compose down
docker compose up -d
```

Delete the database volume (DESTRUCTIVE; resets data):

```powershell
docker compose down -v
docker compose up -d
```

## 2. Task 1 – Dockerfiles and image size

- Backend uses a dependency stage and a clean Node runtime stage.
- Frontend uses a Node/Vite build stage and an unprivileged Nginx runtime stage.
- Both runtime containers run as non-root users.
- `.dockerignore` prevents local dependencies, Git metadata and environment files entering build context.
- Docker layer caching keeps package installation separate from frequently changing source code.

Measure actual image sizes after building:

```powershell
docker images
docker image inspect shipfast-backend:local --format "{{.Size}}"
docker image inspect shipfast-frontend:local --format "{{.Size}}"
```

For a fair before/after comparison, build a deliberately simple single-stage baseline separately, record its size, then compare it with the multi-stage runtime image. Do not report example sizes as measurements; image size depends on platform, base-image updates and dependencies.

### Q1.1 – Why multi-stage builds?

Multi-stage builds keep compilers, package managers' caches and development dependencies in intermediate stages rather than shipping them in the runtime image. In this project, Vite, Node build dependencies and the frontend source are not included in the final Nginx image. The backend runtime copies only its production dependencies and server source. Record your measured single-stage and multi-stage sizes here: **Backend: [before] → [after]; Frontend: [before] → [after].**

## 3. Task 2 – Compose and data

- PostgreSQL has no published host port.
- The database is on an internal-only Docker network.
- Backend joins the app and data networks; frontend joins only app.
- PostgreSQL uses the named `postgres_data` volume.
- Backend waits for the database `service_healthy` condition.
- All three services define health checks.
- Compose reads secrets from the ignored local `.env` file.

### Q2.1 – `down -v`

`docker compose down -v` removes the named PostgreSQL volume, so the shipment rows are deleted. A subsequent `up` creates a fresh empty database. In production this is destructive and must not be part of normal deployment; backups and tested restore procedures are essential.

## 4. Task 3 – GitHub Actions CI

Create Docker Hub repositories named `shipfast-backend` and `shipfast-frontend`. Create a Docker Hub access token (not your account password).

In GitHub: **Repository → Settings → Secrets and variables → Actions → New repository secret**, add:

- `DOCKERHUB_USERNAME`
- `DOCKERHUB_TOKEN`

Push this repository to GitHub's `main` branch. The workflow builds and pushes both images tagged with the full commit SHA and `latest`. BuildKit GitHub Actions cache is enabled for both images.

### Q3.1 – Identify production commit

On EC2, inspect the running image tag:

```bash
docker inspect shipfast-backend-1 --format '{{.Config.Image}}'
docker inspect shipfast-frontend-1 --format '{{.Config.Image}}'
```

The tag is the Git commit SHA. Find the exact commit with:

```bash
git show --no-patch --oneline <commit-sha>
```

Alternatively, view the Docker Hub tag and compare it with the GitHub Actions run for that commit.

### Q3.2 – Faster pipeline

BuildKit layer caching is configured with `cache-from` and `cache-to` using GitHub Actions cache. Record the first cold run duration and a later warm-cache run duration from the Actions run summary. Use actual measured times in your report.

## 5. Task 4 – CD on EC2

### EC2 preparation

Use a supported Ubuntu LTS EC2 instance. Configure its security group to allow:
- TCP 22 from your own public IP only.
- TCP 80 from the internet.
- Do not open PostgreSQL 5432 or backend 3000.

Install Docker Engine and the Compose plugin using Docker's official Ubuntu installation instructions. Create a deployment user with Docker permissions and SSH access. Restrict the private SSH key and do not commit it.

### Prepare the server

Create `/opt/shipfast`, copy `docker-compose.yml` and `scripts/deploy.sh` there, and make the script executable:

```bash
sudo mkdir -p /opt/shipfast/scripts
sudo chown -R "$USER":"$USER" /opt/shipfast
chmod +x /opt/shipfast/scripts/deploy.sh
```

Create `/opt/shipfast/.env` on EC2 with these values (use a unique strong password; do not put it in Git):

```dotenv
POSTGRES_DB=shipfast
POSTGRES_USER=shipfast
POSTGRES_PASSWORD=REPLACE_WITH_LONG_RANDOM_SECRET
BACKEND_IMAGE=YOUR_DOCKERHUB_USERNAME/shipfast-backend
FRONTEND_IMAGE=YOUR_DOCKERHUB_USERNAME/shipfast-frontend
IMAGE_TAG=initial
```

Authenticate the EC2 deployment user to Docker Hub once using `docker login` and a Docker Hub access token. Prefer a read-only token. Do not put the token in shell history or the repository.

Add GitHub Actions secrets:

- `EC2_HOST` – EC2 public DNS name or IP
- `EC2_USER` – SSH deployment username
- `EC2_SSH_PRIVATE_KEY` – private key text
- `DOCKERHUB_USERNAME`
- `DOCKERHUB_TOKEN`

The workflow uses SSH to run `scripts/deploy.sh`. It pulls images; it does not build on EC2. The script waits for health checks and restores the previous image tag if the new release does not become healthy.

**Important first deployment:** Set `IMAGE_TAG` to an existing tag in Docker Hub before the first deploy, or deploy through workflow dispatch with a valid tag. Ensure the Compose file and script exist on EC2 before enabling CD. The SSH action assumes the deployment files are already installed on the server.

### Q4.1 – Break and rollback test

Use a test commit that causes the backend to fail startup. Verify that the CD step fails and that the deployment script restores the previous tag. Do this on a test instance first, not on a production service. Save screenshots of the failed workflow and the healthy restored containers.

To manually redeploy an earlier commit, use **Actions → ShipFast CI and CD → Run workflow**, and enter the old full SHA in `deploy_tag`. This workflow-dispatch path deploys an already-published image and does not rebuild it.

### Q4.2 – Build once, deploy the same image

Building once means the exact artifact tested in CI is the artifact deployed to EC2.  
If the backend image tagged `a81bc92` passes CI, EC2 pulls that same tag.  
Building on EC2 could produce a different image because dependencies or base images may have changed.  
It also requires compilers and build tools on the production server.  
Immutable commit tags make releases traceable and rollbacks repeatable.

## 6. Task 5 – VM vs container report

Fill this section only after measuring your real VM and container deployment:

| Measure | Previous VM deployment | Container deployment |
|---|---:|---:|
| Deployment duration | [measure] | [measure] |
| Idle memory usage | [measure] | [measure] |
| CPU usage under same test | [measure] | [measure] |
| Disk usage | [measure] | [measure] |

Commands to collect server data:

```bash
date
docker ps
docker stats --no-stream
free -h
df -h
uptime
```

### CTO summary (complete with your measurements)

ShipFast has moved from a manually managed application deployment to an image-based container workflow. GitHub Actions builds versioned frontend and backend images, publishes them to Docker Hub, and deploys those same artifacts to EC2. Compose health checks, a private database network and a persistent volume improve service coordination and data handling. The measured deployment time changed from **[VM time]** to **[container time]**. The measured memory and disk figures are **[insert real values]**. Remaining risks include EC2 single-instance failure, database volume loss without backups, compromised registry/SSH credentials, and application bugs that pass basic health checks. With one more week, I would add automated database backups with restore tests, TLS via a reverse proxy, and a staging environment.

## 7. Evidence checklist

- [ ] Green CI/CD run in GitHub Actions
- [ ] Failed intentional deployment run
- [ ] Docker Hub backend and frontend commit tags
- [ ] Application open using EC2 public IP
- [ ] `docker ps` on EC2
- [ ] `docker images` showing image sizes
- [ ] Before/after image size measurements
- [ ] Before/after pipeline duration measurements
- [ ] EC2 resource measurements
- [ ] README answers and architecture diagram
- [ ] No secrets in Git, screenshots or recording

## Security reminders

Never commit `.env`, Docker Hub tokens, AWS private keys, or passwords. Rotate any credential accidentally exposed. Use least-privilege AWS security groups and Docker Hub read-only credentials on EC2. This sample is an educational starting point; before production, add TLS, backups, vulnerability scanning, pinned base-image digests, stronger deployment concurrency controls, and a staging environment.
