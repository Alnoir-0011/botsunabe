// コードポイントで切らないのは、ZWJ でつないだ絵文字や国旗、結合文字が途中で分かれるため
export function firstGrapheme(text: string): string | undefined {
  return new Intl.Segmenter().segment(text).containing(0)?.segment;
}
