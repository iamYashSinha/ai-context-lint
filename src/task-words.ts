// Normalize before splitting so composed and decomposed accents compare equally.
export function taskWords(value: string): string[] {
  const tokens = value.normalize("NFC").match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? [];
  return tokens.flatMap(token => {
    const parts = token.split(/(?<=[\p{Ll}\p{N}])(?=\p{Lu})/u);
    // Keep a short compound intact if normal keyword filtering would erase it.
    if (parts.length > 1 && parts.every(part => part.length < 3)) return [token.toLowerCase()];
    return parts.map(part => part.toLowerCase());
  });
}
