/*
 * The budget alarm, and it is first in this file for the same reason it is
 * first in the README.
 *
 * On pay-as-you-go there is no ceiling. Nothing in AWS stops at a number; the
 * only thing that happens when spending runs away is that the bill arrives.
 * This is the difference between a surprise and a notification, and it is free
 * for the first two budgets.
 *
 * Two thresholds, because they answer different questions. 80% of actual spend
 * says "you have nearly used the month"; 100% of forecast says "at this rate
 * you will go over", which arrives days earlier and is the one that lets
 * somebody act.
 */
resource "aws_budgets_budget" "monthly" {
  name         = "${var.project}-${var.environment}-monthly"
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
