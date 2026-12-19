# 値は scripts/production-d1.ts に写す。D1 の ID は秘密ではない
output "d1_database_id" {
  value = cloudflare_d1_database.botsunabe.id
}
