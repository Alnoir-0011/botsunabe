# Workers と Durable Objects の支出アラートと上限は、Terraform のリソースがないため
# cf billing spend-policies で設定する（README.md）。ここは、アカウント全体の従量課金の通知
resource "cloudflare_notification_policy" "budget" {
  account_id  = var.account_id
  name        = "botsunabe: 従量課金の予算アラート"
  description = "アカウント全体の従量課金が予算に達したときのメール"
  alert_type  = "billing_budget_alert"
  enabled     = true

  mechanisms = {
    email = [{ id = var.notification_email }]
  }

  filters = {
    total_spend_dollars = [var.budget_alert_dollars]
  }
}
