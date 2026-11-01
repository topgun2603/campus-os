# Production

The production shape that `infra/dev` deliberately left out: private subnets
behind a NAT Gateway, a load balancer with TLS, and Postgres across two
availability zones. All of it in `ap-south-1`, in **a separate AWS account
from development**, so a mistake in one cannot bill or break the other.

**Nothing here has been applied.** The production account does not exist
yet. Applying this is a deliberate decision for the owner to make, out loud,
the first time a real school's data is going to live in this system — and not
an hour before, because from the moment it is applied it bills about $149 a
month whether or not anybody uses it.

## What it creates

| Tier | Resources |
| --- | --- |
| Account guard | Provider pinned to `aws_account_id` with `allowed_account_ids`; refuses the development account by id; region validated as `ap-south-1` |
| Budget | AWS Budgets alarm at 80% actual / 100% forecast of `monthly_budget_usd` (default $175) |
| Network | VPC `10.30.0.0/16` across 2 zones (3 allowed); per zone a public, a private and a database subnet; internet gateway; **one NAT Gateway** (or one per zone); private route tables via NAT; a database route table with no route out; S3 gateway endpoint |
| Ingress | Internet-facing ALB in the public subnets; HTTP 80 → 301 to HTTPS; HTTPS 443 with an ACM certificate for `api_domain` (TLS 1.2/1.3 policy); target group on `/healthz`; deletion protection on. Route 53 validation and alias records only if `route53_zone_id` is given |
| Security groups | `alb` (443/80 from the internet, egress only to the API on 3000) → `api` (3000 from the ALB only) → `db` (5432 from the API only; no CIDR anywhere), and `redis` (6379 from the API only; no CIDR) |
| API | ECR repository (immutable tags, scan on push, keeps 10 images); ECS cluster; Fargate service in the private subnets, no public IPs, 2 tasks, circuit breaker with rollback; task definition pinned to `api_image_tag` (a commit sha); execution and task roles split as in dev |
| Chat Redis | ElastiCache for Redis 7.1 replication group `cache.t4g.micro` × 2 (primary + replica in another zone, failover), private subnets, encrypted in transit and at rest, auth token, no snapshots (pub/sub holds nothing). `REDIS_URL` (`rediss://`) is injected into the API from `ai-school-production/redis`; it carries chat events between API tasks (S3-OPS-05). One node (`redis_node_count = 1`) halves the cost and drops live delivery for a few seconds when the node is replaced; REST catch-up loses nothing either way |
| Migrations | One-off Fargate task definition (`bootstrap`), same image and sha as the API, run by hand in the private subnets |
| Database | RDS PostgreSQL 16, **Multi-AZ**, `db.t3.micro`, gp3 20 GB autoscaling to 100 GB, encrypted, not publicly accessible, deletion protection, final snapshot, 14-day backups, changes held for the Sunday window, Postgres logs to CloudWatch; `prevent_destroy` in Terraform as well |
| Secrets | Secrets Manager: `ai-school-production/database` (master `url` for migrations, `app_url` for the API — the RLS-subject role) and `ai-school-production/jwt` (a new Ed25519 pair, not dev's), and `ai-school-production/mux` (the five Mux credentials, created empty and filled by hand; empty means video answers 503). 30-day recovery window. Injected by ECS at launch; no output carries a secret |
| Storage | Uploads bucket: public access blocked, versioned, encrypted, TLS-only bucket policy, old versions expire at 90 days, `prevent_destroy` |
| CI | GitHub OIDC provider and a role that can push to this account's ECR only, trusted **only for the `production` GitHub environment** |
| Logs | CloudWatch log groups for the API, migrations and Postgres, 90-day retention |

Everything is tagged `Project`, `Environment=production`, `ManagedBy`,
`Repository` — the same four tags as dev, so Cost Explorer reads the same way
in both accounts.

## What it costs

ap-south-1 list prices, a month, at a single school's traffic. `terraform
output monthly_cost_note` recomputes the headline from the variables actually
applied.

| Resource | Monthly | Note |
| --- | --- | --- |
| NAT Gateway × 1 | **$41** | $0.056/hour, before any data |
| Public IPv4 addresses × 3 | **$11** | $0.005/hour each: the NAT's Elastic IP and one per zone for the ALB |
| Application Load Balancer | **~$20** | $17.45 for the hours plus LCUs |
| RDS `db.t3.micro` Multi-AZ | **$26** | primary + synchronous standby |
| RDS storage, 20 GB gp3 Multi-AZ | **~$6** | |
| Fargate, 2 × 0.25 vCPU / 0.5 GB | **~$18** | ~$9 per task |
| ElastiCache `cache.t4g.micro` × 2 | **~$24** | primary + replica; $12 with `redis_node_count = 1` |
| Secrets Manager × 3 | $1.20 | |
| CloudWatch Logs | ~$1 | ingestion dominates; 90-day retention |
| ECR, ~10 images × 450 MB | ~$0.45 | |
| NAT data processing | <$1 | $0.056/GB; image layers bypass it via the S3 endpoint |
| VPC, subnets, S3 endpoint, ACM, budgets, OIDC | free | |
| Automated backups | free | up to the size of the database |
| **Total** | **≈ $149** | |

**That is more than the $95 the backlog item quotes**, and the difference is
worth naming rather than smoothing over. The $95 counted the NAT Gateway, the
load balancer's hours, Multi-AZ RDS and the tasks. It left out the public IPv4
charge AWS introduced in 2024 (about $11 here), the load balancer's LCUs and
the database storage. The budget defaults to $175 for that reason, and the Redis added by `S3-OPS-05` (owner question D28 put it at $15-25) took the expected bill from about $125 to about $149.

**One NAT Gateway or two.** `nat_gateway_per_az = true` adds a gateway in the
second zone: **+$41 and +$3.65 for its address, about $170 in all.** With
one, losing its zone leaves the other zone's tasks serving requests — inbound
traffic never goes through NAT — but unable to pull an image, read a secret
at launch or ship logs until the zone returns. Running tasks survive;
replacing them does not. One is right while an outage is an inconvenience
rather than a broken contract. The day an uptime commitment is signed, flip
it.

Interface endpoints for ECR, Logs and Secrets Manager would take the rest of
that traffic off NAT, at about $8 per service per zone — more than they would
save at this traffic.

## Before anything: the owner's one-time steps

None of these can be done from this repository, and each is a decision, not
a step.

### 1. Create the production account

A new AWS account, separate from development (`415400464575`). Preferably as
a member of an AWS Organization created from the development account, which
gives consolidated billing and a role to assume into it; a standalone sign-up
works too.

- MFA on the root user, and the root user then left alone.
- An administrator identity for day-to-day use (IAM Identity Center, or an
  IAM user with MFA).
- A named profile for it locally:

```bash
aws configure --profile ai-school-production     # or: aws configure sso
export AWS_PROFILE=ai-school-production           # bash
$env:AWS_PROFILE = "ai-school-production"         # PowerShell
aws sts get-caller-identity                       # must print the production account id
```

If you reach the account by assuming a role instead, set `assume_role_arn`
in `terraform.tfvars` and keep the profile pointed at the account you assume
from. Either way, `allowed_account_ids` makes Terraform refuse to run if the
identity it ends up with is not `aws_account_id`.

### 2. Make the state bucket, in the production account

The same four commands that made dev's, with the production account id. The
state holds the master database password, which is why it lives in this
account and nowhere a development credential can reach.

```bash
ACCOUNT=<production-account-id>
aws s3api create-bucket --bucket ai-school-tfstate-$ACCOUNT \
  --region ap-south-1 --create-bucket-configuration LocationConstraint=ap-south-1
aws s3api put-bucket-versioning --bucket ai-school-tfstate-$ACCOUNT \
  --versioning-configuration Status=Enabled
aws s3api put-bucket-encryption --bucket ai-school-tfstate-$ACCOUNT \
  --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
aws s3api put-public-access-block --bucket ai-school-tfstate-$ACCOUNT \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
```

### 3. Fill in the two local files

```bash
cd infra/production
cp backend.hcl.example backend.hcl                 # the bucket name
cp terraform.tfvars.example terraform.tfvars       # account id, email, domain
terraform init -backend-config=backend.hcl
```

Neither file is committed (`infra/.gitignore`). Choose `api_domain` — the
hostname the apps will call — and decide where its DNS lives: a Route 53
hosted zone in this account (set `route53_zone_id`) or anywhere else.

### 4. Plan, which is free

```bash
terraform plan
```

Read it. It should show roughly 70 resources to add and nothing in any other
account — it cannot, because the provider refuses any other account.

### 5. The first apply — the decision

From here it bills. Apply with `api_desired_count = 0` (the example file's
value), because the ECR repository is created empty and there is no image to
run yet.

**With Route 53** it is one command:

```bash
terraform apply
```

**Without Route 53**, the certificate has to be validated before the HTTPS
listener can exist, so it is two:

```bash
# a. the budget first, and the certificate on its own
terraform apply -target=aws_budgets_budget.monthly -target=aws_acm_certificate.api
terraform state show aws_acm_certificate.api       # domain_validation_options: the CNAME
# b. add that CNAME at your DNS provider, and leave it there for good -
#    ACM checks it again at every renewal
# c. everything else; this waits until ACM reports ISSUED
terraform apply
```

### 6. The manual gate in GitHub

In the repository's **Settings → Environments**, create `production`:

- **Required reviewers**: the owner. This is the gate. The production IAM
  role trusts only tokens issued to this environment, and GitHub issues them
  only after a reviewer approves the run.
- **Deployment branches**: `main` only.

Create the environment *before* setting the variables below. GitHub creates
an environment it has not seen, with no protection at all, the first time a
job names it.

Then:

```bash
gh variable set PRODUCTION_AWS_ROLE_ARN   --body "$(terraform output -raw github_actions_role_arn)"
gh variable set PRODUCTION_ECR_REPOSITORY --body "$(terraform output -raw ecr_repository)"
```

### 7. The first image, the schema, and then traffic

```bash
# a. Actions → "Production image" → Run workflow on main → approve.
#    It pushes <repo>:<sha> and deploys nothing.

# b. Point the task definitions at that sha (still 0 tasks)
terraform apply -var api_image_tag=<sha>

# c. Create the app role and apply migrations, from inside the VPC
$(terraform output -raw migrate_command)
aws logs tail /ecs/ai-school-production/migrate --follow

# d. Two tasks behind the load balancer
terraform apply -var api_image_tag=<sha> -var api_desired_count=2
```

Set `api_image_tag` and `api_desired_count` in `terraform.tfvars` once they
are settled, so that a later plan does not propose to undo them.

Without Route 53, add a CNAME from `api_domain` to `terraform output -raw
alb_dns_name`. Then `curl https://<api_domain>/healthz` should answer `ok`.

## Deploying, after that

1. Run **Production image** on `main`, and approve it.
2. If the commit has migrations, they must work against the build already
   running — two tasks of it are serving schools while they run.
3. `terraform apply -var api_image_tag=<new sha>` — the plan shows exactly
   which sha replaces which. ECS starts the new tasks, waits for them to pass
   `/healthz`, then drains the old; if the new ones never become healthy, the
   circuit breaker puts the old task definition back.
4. Run `migrate_command` if needed.

Rolling back is the same apply with the previous sha. ECR keeps ten.

**The API's keep-alive must stay above the load balancer's `idle_timeout`
(120 s, in `load-balancer.tf`).** `services/api/src/server-timeouts.ts` sets
`keepAliveTimeout` to 125 s and `headersTimeout` to 126 s; if the API closes
an idle connection first, the ALB reuses a dead socket and callers see
intermittent 502s. Raise `idle_timeout` and those must rise with it -
`services/api/test/server-timeouts.test.mjs` reads `idle_timeout` from
`load-balancer.tf` and fails until they do.

CI never applies this root. It runs `terraform validate` and `terraform
test` (against mock providers, so with no account and no credentials) on
every pull request, and nothing else.

## The LMS, on its own (`learn.tf`)

The LMS is a separate product on the same core (ADR-0025): `learn-api` and
the marketplace site run as their own ECS services and images, so an LMS
release never touches the school API and the reverse. Nothing of it exists
until `learn_domain` is set; the school product runs alone without it.

| Name | Serves | Service |
| --- | --- | --- |
| `learn_domain` | the marketplace site | `marketplace`, port 3200 |
| `api.<learn_domain>` | learn-api (the Learn app and the site call it) | `learn-api`, port 3001 |
| `api_domain` | the school API, unchanged | `api` |

Both LMS names share one certificate and the existing load balancer, which
routes by host - no second ALB. learn-api runs in the API's security group,
because it uses the same database and Redis. The site has its own group and
no database path: it calls learn-api by its public name, like any client. Once
learn-api is deployed, the school API gets `LMS_ON_LEARN_API=true` and stops
registering the LMS routes (S4-API-30).

**Launching it** (owner, after the school product is up):

1. Set `learn_domain` (and `learn_route53_zone_id` if its DNS is in Route 53),
   `learn_api_desired_count = 0`, `marketplace_desired_count = 0`, and any
   placeholder shas. Apply: this makes the repositories, the certificate, the
   routing, the alarms and the dashboard. Without Route 53, add the two
   `learn_acm_validation_records` CNAMEs first, as for the API.
2. Confirm the SNS subscription email the alert address receives, or the LMS
   alarms fire into nothing.
3. Set `PRODUCTION_LEARN_API_ECR_REPOSITORY` and
   `PRODUCTION_MARKETPLACE_ECR_REPOSITORY` from `learn_ecr_repositories`, run
   **LMS production images** on `main`, and approve it.
4. Apply with both shas and the counts back at 2. Without Route 53, point both
   names at `alb_dns_name`.
5. `curl https://api.<learn_domain>/healthz` answers `ok`; the site opens.
6. Point the Learn app's builds at `https://api.<learn_domain>` (`API_BASE_URL`).

**Deploying an LMS release** is the same as the API's, with the LMS's own
variables: run **LMS production images**, then `terraform apply -var
learn_api_image_tag=<sha> -var marketplace_image_tag=<sha>`. The school API's
sha is not in that plan.

**What it adds a month:** four of the smallest Fargate tasks (two of each),
about $38; six alarms, $0.60. The certificate, the listener rules, the SNS
topic and the dashboard are free. The ALB's LCUs rise with LMS traffic.

A white-label customer's own domain (S4-PUB-24) needs its own certificate on
this listener. That is a step per customer, not part of this root yet.

## Known gaps — before the first school

- **No alarms on the school API beyond the budget** (the LMS has its own, `learn.tf`). Unhealthy targets, ALB 5xx, RDS CPU and
  free storage should page somebody. About $0.10 per alarm.
- **No autoscaling.** Two tasks, fixed. The exam-result and fee-due-date
  spikes in the blueprint are date-certain and roughly 50× normal; until a
  scaling policy exists, raise `api_desired_count` ahead of them. How far to
  raise it is what the k6 model in `load/` is for - run it against dev at the
  number of schools expected, never here.
- **No WAF, no ALB access logs, no VPC flow logs.** Each costs money and
  none is free to leave out forever.
- **The passwords are in the state**, as in dev. `database.tf` records why
  that was kept, and the state bucket is in this account for that reason.
- **AWS-managed encryption keys.** A customer-managed KMS key is $1/month
  and requires a snapshot-and-restore to adopt later, so decide before data
  lands.

## Tearing it down

It is built not to be. Deletion protection on the database and the load
balancer, `prevent_destroy` on the database and the uploads bucket, and a
final snapshot if the database is ever deleted anyway. Removing production
is a sequence of deliberate edits, not `terraform destroy`.
