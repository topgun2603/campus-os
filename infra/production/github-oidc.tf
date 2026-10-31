/*
 * How GitHub Actions pushes a production image without a key existing
 * anywhere - the same OIDC arrangement as infra/dev/github-oidc.tf, in this
 * account, with a narrower trust policy.
 *
 * An OIDC provider is per account, so this one is separate from dev's. That
 * is the point: dev's role cannot reach this account, and this role cannot
 * reach dev.
 */

resource "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"

  client_id_list = ["sts.amazonaws.com"]

  # Required by the API and no longer checked by IAM. See dev's note.
  thumbprint_list = ["6938fd4d98bab03faadb97b34396831e3780aea1"]
}

data "aws_iam_policy_document" "github_assume" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    /*
     * Pinned to a GitHub environment, not to a branch - and that is the
     * manual gate.
     *
     * When a job declares `environment: production`, GitHub issues its token
     * with sub = repo:<owner>/<repo>:environment:production, and only after
     * the environment's protection rules pass: its required reviewers have
     * approved, and the run is on a branch the environment allows. Dev's
     * role trusts refs/heads/main, which any push to main satisfies. This
     * one cannot be assumed by a job that a person has not approved, so a
     * merge alone never touches this account.
     *
     * The protection rules live in GitHub, not here. Until somebody creates
     * the environment with a required reviewer, the gate is not there - the
     * README lists it as an owner step for that reason.
     */
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repository}:environment:${var.github_environment}"]
    }
  }
}

resource "aws_iam_role" "github_actions" {
  name               = "${local.name}-github-actions"
  description        = "Assumed by the approved production-image workflow to push the API image to this account's ECR."
  assume_role_policy = data.aws_iam_policy_document.github_assume.json

  max_session_duration = 3600
}

/*
 * Push to one repository, and nothing else - dev's policy exactly. It cannot
 * read a secret, start a task, change the service or reach the state bucket.
 * Running a pushed image is `terraform apply -var api_image_tag=<sha>`, which
 * is a person's decision with a plan in front of them, not CI's.
 */
data "aws_iam_policy_document" "github_ecr" {
  statement {
    sid       = "AuthenticateToECR"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"] # This call takes no resource; AWS requires "*".
  }

  statement {
    sid = "PushToTheApiRepository"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:BatchGetImage",
      "ecr:CompleteLayerUpload",
      "ecr:GetDownloadUrlForLayer",
      "ecr:InitiateLayerUpload",
      "ecr:PutImage",
      "ecr:UploadLayerPart",
    ]
    # The LMS's two repositories too, once learn.tf has made them; the
    # learn-production-image workflow pushes there (S4-OPS-20).
    resources = concat(
      [aws_ecr_repository.api.arn],
      aws_ecr_repository.learn_api[*].arn,
      aws_ecr_repository.marketplace[*].arn,
    )
  }
}

resource "aws_iam_role_policy" "github_ecr" {
  name   = "push-api-image"
  role   = aws_iam_role.github_actions.id
  policy = data.aws_iam_policy_document.github_ecr.json
}
