const uint32Range = 2 ** 32;

// 乱数を差し込めるようにするのは、偏りを確かめるテストで、棄却される値を決め打ちで流すため
export function createRandomInt(nextUint32: () => number) {
  return (maxExclusive: number): number => {
    if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > uint32Range) {
      throw new RangeError("maxExclusive must be an integer between 1 and 2^32");
    }
    // 剰余をそのまま使わないのは、2^32 が割り切れないと、小さい値ほど出やすくなり、割り当てに偏りが出るため
    const limit = uint32Range - (uint32Range % maxExclusive);
    for (;;) {
      const value = nextUint32();
      if (value < limit) {
        return value % maxExclusive;
      }
    }
  };
}

// Math.random を使わないのは、予測できる乱数だと、誰が誰の手札から引くかを先読みできるため
const nextCryptoUint32 = () =>
  new DataView(crypto.getRandomValues(new Uint8Array(4)).buffer).getUint32(0);

export const randomInt = createRandomInt(nextCryptoUint32);
