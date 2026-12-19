export const siteName = "没鍋";

export function pageHead(title: string) {
  return { meta: [{ title: `${title} - ${siteName}` }] };
}
