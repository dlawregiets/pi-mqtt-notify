export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
