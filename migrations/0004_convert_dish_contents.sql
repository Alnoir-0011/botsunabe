-- 記号の扱いは src/worker/pot/dish-contents.ts の buildDishContents と同じにする。contents が空の行だけを対象にするのは、何度実行しても結果が変わらないようにするため
WITH part AS (
  SELECT id, 1 AS section, 0 AS position, concept AS value FROM dish_record WHERE contents = ''
  UNION ALL
  SELECT d.id, 2, f.key, f.value FROM dish_record AS d, json_each(d.core_features) AS f WHERE d.contents = ''
  UNION ALL
  SELECT id, 3, 0, yami_point FROM dish_record WHERE contents = ''
), escaped AS (
  SELECT id, section, position,
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(value, char(13, 10), char(10)), char(13), char(10)), char(92), char(92, 92)), char(33), char(92, 33)), char(34), char(92, 34)), char(35), char(92, 35)), char(36), char(92, 36)), char(37), char(92, 37)), char(38), char(92, 38)), char(39), char(92, 39)), char(40), char(92, 40)), char(41), char(92, 41)), char(42), char(92, 42)), char(43), char(92, 43)), char(44), char(92, 44)), char(45), char(92, 45)), char(46), char(92, 46)), char(47), char(92, 47)), char(58), char(92, 58)), char(59), char(92, 59)), char(60), char(92, 60)), char(61), char(92, 61)), char(62), char(92, 62)), char(63), char(92, 63)), char(64), char(92, 64)), char(91), char(92, 91)), char(93), char(92, 93)), char(94), char(92, 94)), char(95), char(92, 95)), char(96), char(92, 96)), char(123), char(92, 123)), char(124), char(92, 124)), char(125), char(92, 125)), char(126), char(92, 126)), char(10), char(92, 10)) AS value
  FROM part
), built AS (
  SELECT id,
    '## 構想' || char(10, 10) || max(CASE WHEN section = 1 THEN value END)
    || char(10, 10) || '## 主な機能' || char(10, 10)
    || group_concat(CASE WHEN section = 2 THEN '- ' || value END, char(10))
    || char(10, 10) || '## 闇ポイント' || char(10, 10)
    || max(CASE WHEN section = 3 THEN value END) AS contents
  FROM (SELECT * FROM escaped ORDER BY id, section, position)
  GROUP BY id
)
UPDATE dish_record
SET contents = (SELECT built.contents FROM built WHERE built.id = dish_record.id)
WHERE contents = '';
