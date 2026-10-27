# Infrastructure

Terraform for AI School, in `ap-south-1` (Mumbai), because the data is Indian
students' and it stays in India.

```bash
cd infra/dev
terraform init
terraform plan     # free, creates nothing, reads your account
terraform apply    # creates things that bill. A decision, not a step.
```

## This is the development shape, on purpose

The usual shape of this — private subnets behind a NAT Gateway, an Application
Load Balancer, RDS across two availability zones — costs about **$95 a month
in ap-south-1 before a single request reaches it**. Roughly $60 of that is the
NAT Gateway and the load balancer, and neither is in the free tier.

A development account with no school on it needs neither. So:

| | Here | Production ([`production/`](production/README.md)) |
| --- | --- | --- |
| Account | `415400464575` | A separate account; Terraform refuses this one |
| Subnets | Public, locked by security group | Private behind NAT (~$41/mo), database tier with no route out |
| Ingress | Task public IP | Load balancer with TLS (~$20/mo) |
| Database | `db.t3.micro`, single AZ — free tier | Multi-AZ, deletion-protected (~$26/mo + storage) |
| API tasks | **0 by default** | 2, one per zone |
| Monthly | **≈ $1** | **≈ $149** |

A development account and a production account should not be the same account
in any case. That is what makes this an honest split rather than a corner cut —
and it is why the production shape is its own root, `infra/production`, built
for a different account rather than a `TODO` here. It has not been applied;
its README has the cost line by line and the steps the owner takes first.

The production figure was quoted as $95 until the root was actually written.
The $95 left out the public IPv4 charge (about $11 for the NAT's address and
the load balancer's two), the load balancer's LCUs and the database storage.

## What it costs, item by item

Everything below assumes a new account inside its first twelve months.

| Resource | Cost |
| --- | --- |
| VPC, subnets, internet gateway, route tables | free |
| S3 gateway endpoint | free — this is why there is no NAT Gateway |
| S3 bucket (uploads) | free to 5 GB |
| ECR repository | free to 500 MB — see the note below |
| CloudWatch logs | free to 5 GB, 7-day retention here |
| RDS `db.t3.micro`, 20 GB, single AZ | free tier: 750 hours/month |
| Secrets Manager, two secrets (database, JWT keys) | **$0.80/month** |
| AWS Budgets | free for the first two |
| GitHub OIDC provider and role | free |
| ECS Fargate | **$0 while `api_desired_count = 0`**; ~$9/month per running task |
| Public IPv4, one per running task | **$0 while no task runs**; $3.65/month per running task |

**ECR will exceed its free 500 MB.** The image is around 450 MB, mostly the
OpenTelemetry auto-instrumentations and the Nest runtime, and the lifecycle
policy keeps two. Storage past the allowance is $0.10 per GB-month, so two
images is roughly **$0.04/month** — noted because "free to 500 MB" invites the
assumption that it is free, and it is not quite.

**The API runs zero tasks by default.** The cluster, the task definition and
the service all exist; nothing is running. Set `api_desired_count = 1` when you
want it up, and it is roughly $13/month per task while it is: about $9 for
Fargate and $3.65 for the public IPv4 address the task is given, since there is
no NAT Gateway to reach ECR through. AWS has charged for every public IPv4
address since 2024, and the address exists only while the task does. That one
variable is the difference between a bill and no bill, which is why it
defaults to the safe side rather than the useful one. One running task also
puts the month over the $10 default budget, so expect the alarm.

After twelve months the free tier ends and RDS becomes about $13/month. Put a
reminder somewhere; AWS will not.

## The budget alarm comes first

`terraform apply` creates the budget before anything else can bill. On
pay-as-you-go that is the difference between a surprise and a notification.

It needs an address to notify, and there is no sensible default, so it is a
required variable:

```bash
terraform apply -var 'alert_email=you@example.com'
```

Or put it in `dev/terraform.tfvars`, which is not committed.

## State lives in S3, not on a laptop

`terraform.tfstate` records everything that exists **and contains the database
password in plain text**. Three reasons it is not a local file: a laptop is one
disk, a laptop is one person, and a state file in a repository is a credential
in a repository.

The bucket is deliberately created outside Terraform — a backend cannot create
the bucket it is stored in. It was made once, by hand, with these four
commands, and they are recorded here so the next person can see exactly what it
is rather than finding a bucket nobody can account for:

```bash
aws s3api create-bucket --bucket ai-school-tfstate-415400464575 \
  --region ap-south-1 --create-bucket-configuration LocationConstraint=ap-south-1
aws s3api put-bucket-versioning --bucket ai-school-tfstate-415400464575 \
  --versioning-configuration Status=Enabled
aws s3api put-bucket-encryption --bucket ai-school-tfstate-415400464575 \
  --server-side-encryption-configuration '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
aws s3api put-public-access-block --bucket ai-school-tfstate-415400464575 \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
```

Versioning is the one that matters: a corrupted or truncated state file is
recoverable from the previous version, and without it, it is not.

Locking is the S3 lock file (`use_lockfile`), which Terraform 1.10 and later
support natively. No DynamoDB table, and nothing to pay for it.

## Credentials

Never in this repository, never in a variable, never in a commit.

Locally, a named profile:

```bash
aws configure --profile ai-school
$env:AWS_PROFILE = "ai-school"     # PowerShell
export AWS_PROFILE=ai-school       # bash
```

In CI, **OIDC** — GitHub proves who it is and AWS returns a short-lived token,
so no key is stored anywhere. An access key in a CI secret is a key that many
people can reach and nobody rotates. See the next section.

## Getting the image into ECR

`S1-INF-08` built the Dockerfile and the path to the registry. Two things are
needed once, after `apply`:

```bash
gh variable set AWS_ROLE_ARN   --body "$(terraform output -raw github_actions_role_arn)"
gh variable set ECR_REPOSITORY --body "$(terraform output -raw ecr_repository)"
```

Repository **variables**, not secrets, and deliberately. Neither value is
confidential: a role ARN is useless without a trust policy that accepts you,
and that policy names this repository's `main` branch and nothing else. Making
them secrets would only hide them from the workflow log, where knowing which
role a run assumed is the first thing you want when permissions misbehave.

Until they are set, CI still builds the image on every pull request and throws
it away — which is the check that matters. A pull request from a fork could not
push in any case: its OIDC `sub` claim does not match the trust policy.

**Pushing deploys nothing.** The service runs `api_desired_count` tasks, which
is 0.

## Running the migrations

They cannot run from a laptop or from CI. The database is not publicly
accessible and its security group admits the API's security group — not a CIDR,
not an office address. So migrations run as a one-off task in the same VPC,
from the same image, at the same commit:

```bash
terraform output -raw migrate_command    # prints the whole thing with ids filled in
```

It is not wired into a deployment. A migration that runs itself on every deploy
is a migration that runs during an incident, and the schema of a school's
records is not something to apply with nobody watching.

## Seeing it actually run

```bash
# 1. one task, about $9/month while it is up - so put it back afterwards
terraform apply -var 'api_desired_count=1'

# 2. what it is doing
aws logs tail /ecs/ai-school-dev/api --follow

# 3. back to nothing
terraform apply -var 'api_desired_count=0'
```

There is no load balancer and no DNS, so nothing reaches the task from outside:
the security group has no inbound rule at all. What you can see is the log
stream, which is the point — every line is JSON carrying `requestId` and
`traceId`, and `filter requestId = "..."` in Logs Insights joins a log line to
an `audit_event` row.

## Tearing it down

```bash
terraform destroy
```

Everything here is built to be destroyable: no deletion protection, no final
snapshot, no retained volumes. That is right for development and would be
wrong for production, where each of those three is a safety net rather than an
obstacle. `infra/production` inverts all three.
