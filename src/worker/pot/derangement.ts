// 並べ替えを組み立てて選ぶのでなく、全部を並べて1つ選ぶのは、どの並べ替えも同じ確率にするため。
// シャッフルして自分に当たったらやり直す方法は、やり直しの回数が不定になり、乱数の使い方が読みにくい。
// 人数は最大4人（9通り）なので、全部を並べても小さい
function listDerangements(size: number): number[][] {
  const results: number[][] = [];
  const current: number[] = [];
  const used = new Set<number>();
  const place = (drawer: number) => {
    if (drawer === size) {
      results.push([...current]);
      return;
    }
    for (let drawee = 0; drawee < size; drawee++) {
      if (drawee === drawer || used.has(drawee)) {
        continue;
      }
      current.push(drawee);
      used.add(drawee);
      place(drawer + 1);
      used.delete(drawee);
      current.pop();
    }
  };
  place(0);
  return results;
}

export function pickDerangement(
  size: number,
  randomInt: (maxExclusive: number) => number,
): number[] {
  if (!Number.isInteger(size) || size < 2) {
    throw new RangeError("size must be an integer of 2 or more");
  }
  const all = listDerangements(size);
  const picked = all[randomInt(all.length)];
  if (!picked) {
    throw new RangeError("randomInt returned a value out of range");
  }
  return picked;
}
