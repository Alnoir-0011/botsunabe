variable "account_id" {
  description = "Cloudflare のアカウント ID"
  type        = string
}

variable "notification_email" {
  description = "通知の宛先。terraform.tfvars に書き、Git に入れない"
  type        = string
  sensitive   = true
}

variable "d1_primary_location_hint" {
  description = "D1 の主たる置き場所。作成後に変えると D1 の作り直しになるため、最初に決める"
  type        = string
  default     = "apac"
}

variable "budget_alert_dollars" {
  description = "アカウント全体の従量課金がこの額（米ドル）に達したときに通知する"
  type        = string
  default     = "10"
}
