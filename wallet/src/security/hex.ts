export type Hex = `0x${string}`;

/** Two spellings of the same bytes must compare as equal, and a tag must not hide behind capital letters. */
export const toLower = (text: string) => text.toLowerCase() as Hex;
export const isSameHex = (one: string, other: string) => toLower(one) === toLower(other);
