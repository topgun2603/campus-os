/*
 * How GitHub Actions pushes an image without an access key existing anywhere.
 *
 * The alternative is an IAM user with a long-lived key pair in repository
 * secrets. That key is valid until somebody remembers to rotate it, it works
 * from anywhere on the internet, and a workflow edited by anyone with write
 * access can print it. OIDC replaces it with a token GitHub mints per run,
 * valid for minutes, that AWS trades for credentials only if the claims match
 * the conditions below.
 *
 * Nothing here costs anything. An OIDC provider and a role are free.
 */

resource "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"

  client_id_list = ["sts.amazonaws.com"]

  /*
   * The thumbprint AWS no longer checks.
   *
   * Since 2023 IAM validates GitHub's OIDC certificates against its own trust
   * store and ignores this list, but the API still requires it to be present
   * and non-empty. It is GitHub's intermediate CA thumbprint, and it is here
   * because the resource will not create without it - not because anything
   * depends on its value.
   */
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
     * The condition that makes this safe, and the one that is easy to get
     * wrong.
     *
     * `sub` identifies which repository and which ref is asking. Without it,
     * any GitHub Actions workflow in the world - in anybody's repository -
     * could assume this role, because they all present tokens from the same
     * issuer. That is the single most common mistake in an OIDC trust
     * policy.
     *
     * Restricted to the default branch as well as the repository: a pull
     * request from a fork runs with a different `sub`, so a contributor
     * cannot open a PR whose workflow pushes an image. The PR build in
     * ci.yml therefore builds without pushing, and needs no credentials at
     * all.
     */
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repository}:ref:refs/heads/main"]
    }
  }
}

resource "aws_iam_role" "github_actions" {
  name               = "${local.name}-github-actions"
  description        = "Assumed by GitHub Actions on main to push the API image to ECR."
  assume_role_policy = data.aws_iam_policy_document.github_assume.json

  # An hour is longer than any build here takes, and the credentials are
  # scoped to one repository's default branch.
  max_session_duration = 3600
}

/*
 * Push to one repository, and nothing else.
 *
 * Not ecr:* on "*". This role can write images into the API's repository and
 * cannot read a secret, start a task, touch the database or reach the state
 * bucket. Deploying is deliberately not in this list: pushing an image and
 * deciding to run it are different decisions, and the second one is still
 * made by a person.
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
    resources = [aws_ecr_repository.api.arn]
  }
}

resource "aws_iam_role_policy" "github_ecr" {
  name   = "push-api-image"
  role   = aws_iam_role.github_actions.id
  policy = data.aws_iam_policy_document.github_ecr.json
}

/* The outputs for this live in outputs.tf with the rest of them. */
