# 値は .secrets/production.env の PRODUCTION_D1_ID に写す
output "d1_database_id" {
  value = cloudflare_d1_database.botsunabe.id
}
