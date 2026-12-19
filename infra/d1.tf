resource "cloudflare_d1_database" "botsunabe" {
  account_id            = var.account_id
  name                  = "botsunabe"
  primary_location_hint = var.d1_primary_location_hint

  # 作り直すと中のデータが全部消えるため、destroy と replace を止める
  lifecycle {
    prevent_destroy = true
  }
}
