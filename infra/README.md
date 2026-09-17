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

| | Here | Production (`S1-INF-06`) |
| --- | --- | --- |
| Subnets | Public, locked by security group | Private behind NAT (~$41/mo) |
| Ingress | Task public IP | Load balancer with TLS (~$18/mo) |
| Database | `db.t4g.micro`, single AZ — free tier | Multi-AZ (~$26/mo) |
| API tasks | **0 by default** | 2+ |
| Monthly | **≈ $1** | **≈ $95** |

A development account and a production account should not be the same account
in any case. That is what makes this an honest split rather than a corner cut —
and it is why the production shape is its own item rather than a `TODO` here.

## What it costs, item by item

Everything below assumes a new account inside its first twelve months.

| Resource | Cost |
| --- | --- |
| VPC, subnets, internet gateway, route tables | free |
| S3 gateway endpoint | free — this is why there is no NAT Gateway |
| S3 bucket (uploads) | free to 5 GB |
| ECR repository | free to 500 MB |
| CloudWatch logs | free to 5 GB, 7-day retention here |
| RDS `db.t4g.micro`, 20 GB, single AZ | free tier: 750 hours/month |
| Secrets Manager, one secret | **$0.40/month** |
| AWS Budgets | free for the first two |
| ECS Fargate | **$0 while `api_desired_count = 0`** |

**The API runs zero tasks by default.** The cluster, the task definition and
the service all exist; nothing is running. Set `api_desired_count = 1` when you
want it up, and it is roughly $9/month while it is. That one variable is the
difference between a bill and no bill, which is why it defaults to the safe
side rather than the useful one.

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
so no key is stored anywhere. That arrives with the pipeline work; an access
key in a CI secret is a key that many people can reach and nobody rotates.

## Tearing it down

```bash
terraform destroy
```

Everything here is built to be destroyable: no deletion protection, no final
snapshot, no retained volumes. That is right for development and would be
wrong for production, where each of those three is a safety net rather than an
obstacle. `S1-INF-06` inverts all three.
