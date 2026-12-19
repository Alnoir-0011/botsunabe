// Terraform（infra/）で作った本番の D1 の ID に置き換える。ID は秘密ではないので Git に入れる。
// ローカル用の LOCAL_D1_ID と分けるのは、ローカルの DB とテストの設定を、本番の ID に巻き込まないため
export const UNPROVISIONED_D1_ID = "00000000-0000-4000-8000-000000000001";
export const PRODUCTION_D1_ID = UNPROVISIONED_D1_ID;
