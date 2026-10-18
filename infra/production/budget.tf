/*
 * The budget alarm, first, as in dev and for the same reason: nothing in AWS
 * stops spending at a number, and this is the difference between a surprise
 * and a notification.
 *
 * It is per account. Dev's budget cannot see this account's spend, which is
 * one more thing that keeping them separate makes legible: each account's
 * bill, and each account's alarm, is about one thing.
 */
resource "aws_budgets_budget" "monthly" {
  name         = "${local.name}-monthly"
  budget_type  = "COST"
  limit_amount = tostring(var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.alert_email]
  }

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 100
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.alert_email]
  }
}
